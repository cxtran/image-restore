const fs=require('fs/promises');
const path=require('path');
const {runProcessor}=require('./youtubeAudioWorker');
const {config:validate,uuid}=require('../utils/youtubeAudio');
function createRemoteAudioWorker({origin,token,root='/tmp/creative-audio',processor=runProcessor,fetcher=fetch}={}) {
  const base=new URL('/internal/youtube-audio-worker/',origin);
  if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Remote worker requires HTTPS.');
  if(!token||token.length<32)throw Error('Remote worker credential is missing.');
  let stopping=false,controller;
  async function request(route,body,{signal,method='POST',binary=false,lease}={}) {
    const response=await fetcher(new URL(route,base),{method,redirect:'error',headers:{authorization:`Bearer ${token}`,'content-type':binary?'application/octet-stream':'application/json',...(lease?{'x-worker-lease':lease}:{})},body:binary?body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});
    if(!response.ok)throw Object.assign(Error(`Coordinator returned HTTP ${response.status}.`),{status:response.status});
    return response.json();
  }
  async function process(job) {
    if(!uuid(job.id)||!uuid(job.token))throw Error('Coordinator returned an invalid lease.');
    const c=validate({...job.config,consent:true}),work=path.join(root,job.id);
    await fs.rm(work,{recursive:true,force:true});await fs.mkdir(work,{recursive:true,mode:0o700});controller=new AbortController();
    let progress={stage:'starting',percent:0},monitoring,finished=false;
    const heartbeat=()=>{
      if(monitoring||finished)return monitoring;
      monitoring=(async()=>{try{const state=await request(`${job.id}/heartbeat`,{token:job.token,progress});if(state.state!=='running'||stopping)controller.abort();}catch(_){controller.abort();}finally{monitoring=null;}})();return monitoring;
    };
    const timer=setInterval(heartbeat,3000);
    try {
      const result=await processor(c,work,{signal:controller.signal,onProgress:p=>{progress=p;},timeout:0});
      if(!Array.isArray(result.items)||!result.items.length)throw Error('Invalid processor output.');
      if(c.kind==='download')for(let index=0;index<result.items.length;index++){
        const item=result.items[index];if(item.file!==`${index}.${c.format}`)throw Error('Invalid output file.');
        const file=path.join(work,item.file),stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size<=0)throw Error('Invalid output file.');item.bytes=stat.size;
        progress={stage:'transferring',index,total:result.items.length,percent:0};
        const handle=await fs.open(file,'r');
        try {for(let offset=0;offset<stat.size;){
          if(controller.signal.aborted)throw Error('Processing cancelled.');
          const chunk=Buffer.alloc(Math.min(4*1024*1024,stat.size-offset)),{bytesRead}=await handle.read(chunk,0,chunk.length,offset);if(!bytesRead)throw Error('Incomplete output file.');
          const uploaded=await request(`${job.id}/files/${index}?offset=${offset}`,chunk.subarray(0,bytesRead),{method:'PUT',binary:true,lease:job.token,signal:controller.signal});
          if(uploaded.bytes!==offset+bytesRead)throw Error('Incomplete artifact transfer.');offset+=bytesRead;progress.percent=100*offset/stat.size;
        }}finally{await handle.close();}
      }
      await heartbeat();if(controller.signal.aborted)throw Error('Processing cancelled.');
      finished=true;clearInterval(timer);if(monitoring)await monitoring;
      await request(`${job.id}/complete`,{token:job.token,items:result.items});
    }catch(e){finished=true;clearInterval(timer);if(monitoring)await monitoring;await request(`${job.id}/fail`,{token:job.token,error:e.status?'Could not transfer finished audio from Polaris. Retry this task.':String(e.message).slice(0,500)}).catch(()=>{});}
    finally{finished=true;clearInterval(timer);await fs.rm(work,{recursive:true,force:true});controller=null;}
  }
  async function start() {
    await fs.mkdir(root,{recursive:true,mode:0o700});
    // This private scratch volume belongs only to this singleton worker.
    for(const entry of await fs.readdir(root))if(uuid(entry))await fs.rm(path.join(root,entry),{recursive:true,force:true});
    if(processor===runProcessor)await processor({kind:'check'},root,{timeout:30000});
    while(!stopping){try{const {job}=await request('claim',{});if(job)await process(job);else await new Promise(r=>setTimeout(r,2000));}catch(e){console.error('Creative worker coordinator unavailable:',e.status||e.name);await new Promise(r=>setTimeout(r,3000));}}
  }
  return {start,process,stop(){stopping=true;controller?.abort();}};
}
module.exports={createRemoteAudioWorker};
