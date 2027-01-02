const fs=require('fs/promises');
const path=require('path');
const {spawn}=require('child_process');
const {formats}=require('../utils/youtubeAudio');
const parse=v=>typeof v==='string'?JSON.parse(v):v;
function killTree(child) {
  if(!child.pid)return;
  if(process.platform==='win32')spawn('taskkill',['/pid',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',shell:false});
  else {try{process.kill(-child.pid,'SIGKILL');}catch(_){}}
}
function runProcessor(config,work,{signal,onProgress=()=>{},script=path.resolve(__dirname,'../deploy/youtube-audio/processor.py'),python=process.env.YOUTUBE_AUDIO_PYTHON||'python3',timeout=0}={}) {
  return new Promise((resolve,reject)=>{
    const env={};for(const key of ['PATH','Path','SYSTEMROOT','SystemRoot','TEMP','TMP','LANG','LC_ALL','SSL_CERT_FILE','SSL_CERT_DIR','FFMPEG_BIN'])if(process.env[key])env[key]=process.env[key];
    const child=spawn(python,['-I',script],{cwd:work,env,shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:['pipe','pipe','pipe']});
    let pending='',result,failure;
    const stop=()=>{failure=new Error('Processing cancelled.');killTree(child);};
    const timer=timeout>0?setTimeout(()=>{failure=new Error('Processing timed out.');killTree(child);},timeout):null;
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(config));
    child.stderr.resume();
    child.stdout.on('data',chunk=>{
      pending+=chunk.toString();let end;
      while((end=pending.indexOf('\n'))>=0){const line=pending.slice(0,end);pending=pending.slice(end+1);try{const msg=JSON.parse(line);if(msg.event==='progress')onProgress(msg);else if(msg.event==='result')result=msg;else if(msg.event==='error')failure=Object.assign(new Error(msg.message),{code:typeof msg.code==='string'&&/^[A-Z_]{1,64}$/.test(msg.code)?msg.code:'PROCESSOR_ERROR',stage:typeof msg.stage==='string'&&/^[a-z]{1,20}$/.test(msg.stage)?msg.stage:'unknown',exception:typeof msg.exception==='string'&&/^[A-Za-z]{1,64}$/.test(msg.exception)?msg.exception:'Error'});}catch(_){failure=new Error('Invalid worker response.');killTree(child);}}
    });
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);};
    child.on('error',()=>{cleanup();reject(new Error('Audio worker could not start. Check Python and dependencies.'));});
    child.on('close',code=>{cleanup();if(failure||code!==0||!result)reject(failure||new Error('Audio processing failed.'));else resolve(result);});
  });
}
function createYoutubeAudioWorker(service,{processor=runProcessor}={}) {
  let stopping=false,controller;
  async function cleanup(conn) {
    // Remove crash leftovers and deleted-account files. Only the singleton worker calls this between jobs.
    for(const e of await fs.readdir(service.root,{withFileTypes:true})) {
      if(!e.isDirectory()||!require('../utils/youtubeAudio').uuid(e.name))continue;
      const [[row]]=await conn.query('SELECT state FROM youtube_audio_jobs WHERE id = ?',[e.name]);
      if(!row||row.state!=='done')await fs.rm(service.directory(e.name),{recursive:true,force:true});
    }
    await fs.rm(path.join(service.root,'.work'),{recursive:true,force:true});
  }
  async function processJob(conn,row) {
    const config=parse(row.config_json),work=path.join(service.root,'.work',row.id);
    await fs.mkdir(work,{recursive:true,mode:0o700});controller=new AbortController();
    let progress={stage:'starting',percent:0},monitoring=false,monitorError;
    const monitor=async()=>{
      if(monitoring)return;monitoring=true;
      try {
        const [[current]]=await conn.query('SELECT state FROM youtube_audio_jobs WHERE id = ?',[row.id]);
        if(current?.state!=='running'||stopping)controller.abort();
        await conn.query("UPDATE youtube_audio_jobs SET progress_json = ? WHERE id = ? AND state = 'running'",[JSON.stringify(progress),row.id]);
        await fs.writeFile(path.join(service.root,'.worker-heartbeat'),String(Date.now()));
      }catch(e){monitorError=e;controller.abort();}finally{monitoring=false;}
    };
    const timer=setInterval(()=>void monitor(),1000);
    try {
      const result=await processor(config,work,{signal:controller.signal,onProgress:p=>{progress=p;},timeout:0});
      clearInterval(timer);while(monitoring)await new Promise(r=>setTimeout(r,20));
      if(monitorError||controller.signal.aborted)throw monitorError||new Error('Cancelled.');
      if(!Array.isArray(result.items)||!result.items.length)throw new Error('Invalid audio result.');
      let stored=0;
      if(config.kind==='download') {
        for(let i=0;i<result.items.length;i++) {
          const item=result.items[i];if(item.file!==`${i}.${config.format}`||!formats.includes(config.format))throw new Error('Invalid audio file.');
          const stat=await fs.lstat(path.join(work,item.file));if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Invalid audio output.');stored+=stat.size;
        }
        // Only finished audio leaves temporary storage.
        await fs.mkdir(service.directory(row.id),{recursive:true,mode:0o700});
        for(const item of result.items)await fs.rename(path.join(work,item.file),path.join(service.directory(row.id),item.file));
      }
      const [updated]=await conn.query("UPDATE youtube_audio_jobs SET state = 'done', result_json = ?, stored_bytes = ?, reserved_bytes = 0, progress_json = ? WHERE id = ? AND state = 'running'",[JSON.stringify({items:result.items}),stored,JSON.stringify({stage:'done',percent:100}),row.id]);
      if(!updated.affectedRows)throw new Error('Cancelled.');
    }catch(e) {
      console.error('YouTube audio job failed:',JSON.stringify({job:row.id,code:e.code||'WORKER_ERROR',stage:e.stage||progress.stage,exception:e.exception||e.name}));
      await fs.rm(service.directory(row.id),{recursive:true,force:true});
      await conn.query("UPDATE youtube_audio_jobs SET state = IF(state = 'cancelling','cancelled','failed'), error = ?, reserved_bytes = 0, stored_bytes = 0 WHERE id = ? AND state IN ('running','cancelling')",[monitorError?'Worker stopped or lost access to job storage.':String(e.message).slice(0,500),row.id]);
    }finally{clearInterval(timer);while(monitoring)await new Promise(r=>setTimeout(r,20));await fs.rm(work,{recursive:true,force:true});controller=null;}
  }
  async function start() {
    const conn=await service.db.getConnection();let locked=false;
    try {
      const [[lock]]=await conn.query("SELECT GET_LOCK('photokia-youtube-audio-worker',0) AS acquired");
      if(!lock.acquired)throw new Error('Another YouTube audio worker is already running.');locked=true;
      await fs.mkdir(service.root,{recursive:true,mode:0o700});
      if(processor===runProcessor)await processor({kind:'check'},service.root,{timeout:30000});
      await conn.query("UPDATE youtube_audio_jobs SET state = IF(state = 'cancelling','cancelled','failed'), reserved_bytes = 0, error = 'Worker restarted. Retry this job.' WHERE state IN ('running','cancelling')");
      await cleanup(conn);let lastCleanup=Date.now();
      while(!stopping) {
        await fs.writeFile(path.join(service.root,'.worker-heartbeat'),String(Date.now()));
        const [[row]]=await conn.query("SELECT * FROM youtube_audio_jobs WHERE state = 'queued' ORDER BY created_at,id LIMIT 1");
        if(row){const [claim]=await conn.query("UPDATE youtube_audio_jobs SET state = 'running' WHERE id = ? AND state = 'queued'",[row.id]);if(claim.affectedRows)await processJob(conn,row);}
        else await new Promise(r=>setTimeout(r,1000));
        if(Date.now()-lastCleanup>3600000){await cleanup(conn);lastCleanup=Date.now();}
      }
    }finally{if(locked)await conn.query("SELECT RELEASE_LOCK('photokia-youtube-audio-worker')").catch(()=>{});conn.release();}
  }
  return {start,stop(){stopping=true;controller?.abort();},processJob,cleanup};
}
module.exports={createYoutubeAudioWorker,runProcessor};
