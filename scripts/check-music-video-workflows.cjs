// Read-only by default. --generate submits bounded smoke tests to the existing local worker.
// No songs, model downloads, API providers or changes to installed workflows are involved.
require('dotenv').config({quiet:true});
const fs=require('fs/promises'),path=require('path'),crypto=require('crypto');
const {buildMusicVideoWorkflow,validateGraph,capabilities}=require('../utils/musicVideoWorkflow');
const {createMusicVideoMedia}=require('../services/musicVideoMedia');
const {run}=require('../utils/videoMedia');
const base=(process.env.COMFYUI_URL||'https://comfyui.photokia.com').replace(/\/$/,''),directory=path.resolve('data/music-video-smoke');
const client=require('axios').create({baseURL:base,timeout:30000});
async function main(){
  await fs.mkdir(directory,{recursive:true});const info=(await client.get('/object_info')).data;
  const report={checked_at:new Date().toISOString(),capabilities:capabilities(info),tests:[]};
  const reportFile=path.join(directory,process.argv.includes('--generate')?'report.json':'inventory.json');
  await fs.writeFile(reportFile,JSON.stringify(report,null,2));console.log(JSON.stringify(report.capabilities.map(m=>({type:m.type,available:m.available,missing:m.missing}))));
  if(!process.argv.includes('--generate'))return;
  const initial=(await client.get('/queue')).data;if(initial.queue_running?.length||initial.queue_pending?.length)throw new Error('The worker is busy. Run the smoke test when it is idle.');
  async function upload(file){const form=new(require('form-data'))();form.append('image',await fs.readFile(file),{filename:path.basename(file)});form.append('overwrite','false');return (await client.post('/upload/image',form,{headers:form.getHeaders()})).data.name;}
  async function test(type,inputs={}){
    const id=crypto.randomUUID(),settings={type,width:256,height:256,frames:17,seed:427,steps:4,cfg:type==='singing'?6:3.5,shift:5,fps:type==='draft'?24:16,start:0,seconds:1,prompt:type==='character'?'Photorealistic portrait of an adult woman, neutral background, natural window light, front facing':type==='singing'?'An adult woman speaking naturally, subtle head motion, static camera':'A quiet lake, natural light, gentle ripples, static camera',negative_prompt:''};
    const graph=buildMusicVideoWorkflow(settings,id,inputs);
    // Tiny image is sufficient for connectivity testing; production character references use 768×768.
    if(type==='character')Object.assign(graph['12'].inputs,{width:256,height:256});
    const missing=validateGraph(graph,info);if(missing.length)throw new Error(missing.join('; '));
    const record={type,id,state:'reserved',settings,started_at:new Date().toISOString()};report.tests.push(record);await fs.writeFile(reportFile,JSON.stringify(report,null,2));
    const result=(await client.post('/prompt',{prompt:graph,prompt_id:id,client_id:id})).data;if(result.prompt_id!==id)throw new Error('Worker did not retain test job ID');
    record.state='queued';await fs.writeFile(reportFile,JSON.stringify(report,null,2));console.log(type+' submitted');
    const deadline=Date.now()+30*60*1000;
    while(Date.now()<deadline){const history=(await client.get('/history/'+id)).data[id];
      if(history?.status?.status_str==='error'){record.state='failed';record.errors=history.status.messages;await fs.writeFile(reportFile,JSON.stringify(report,null,2));console.log(type+' failed');return null;}
      if(history?.status?.completed){const out=history.outputs['19'],file=[...(out.images||[]),...(out.videos||[]),...(out.gifs||[])].find(f=>/\.(png|mp4)$/.test(f.filename));
        if(!file)throw new Error('Missing output');const local=path.join(directory,type+path.extname(file.filename)),bytes=(await client.get('/view',{params:file,responseType:'arraybuffer',timeout:180000})).data;await fs.writeFile(local,bytes);
        record.state='completed';record.finished_at=new Date().toISOString();if(type!=='character')record.media=await createMusicVideoMedia().inspect(local);await fs.writeFile(reportFile,JSON.stringify(report,null,2));console.log(type+' completed');return local;
      }
      await new Promise(r=>setTimeout(r,2000));
    }throw new Error('Test timed out; check the recorded prompt ID before retrying.');
  }
  const image=await test('character');if(!image)throw new Error('Reference image smoke test failed');const ref=await upload(image);
  // Silence tests audio decoding and conditioning only; it cannot verify lip-sync or singing quality.
  const audio=path.join(directory,'silence.wav');await run(process.env.FFMPEG_BIN||'ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','anullsrc=r=44100:cl=mono','-t','2',audio]);
  const sound=await upload(audio);
  for(const type of ['draft','cinematic','scenery','singing'])await test(type,{image:['cinematic','singing'].includes(type)?ref:undefined,audio:sound});
  report.note='Low-resolution four-step connectivity smoke tests. Silent S2V input does not verify lip synchronization, singing quality or production quality.';
  await fs.writeFile(reportFile,JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
