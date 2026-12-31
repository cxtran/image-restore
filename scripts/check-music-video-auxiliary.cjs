// Explicit live tests using a locally supplied speech WAV. Never downloads model weights.
require('dotenv').config({quiet:true});
const fs=require('fs/promises'),path=require('path'),crypto=require('crypto');
const {buildMusicVideoWorkflow,validateGraph}=require('../utils/musicVideoWorkflow');
const {parseDirectorResult}=require('../utils/musicVideoProject');
const {createMusicVideoMedia}=require('../services/musicVideoMedia');
async function main(){
 const source=process.argv[2];if(!source)throw new Error('Pass a local speech WAV to test separation and transcription.');
 const api=require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:30000}),info=(await api.get('/object_info')).data,root=path.resolve('data/music-video-smoke');await fs.mkdir(root,{recursive:true});
 const q=(await api.get('/queue')).data;if(q.queue_running?.length||q.queue_pending?.length)throw new Error('Worker busy. Retry when idle.');
 const form=new(require('form-data'))();form.append('image',await fs.readFile(source),{filename:'music-video-aux-'+crypto.randomUUID()+'.wav'});form.append('overwrite','false');const audio=(await api.post('/upload/image',form,{headers:form.getHeaders()})).data.name;
 const scenes=[{id:crypto.randomUUID(),name:'A window',start:0,end:3,type:'cinematic',character:null,reference:null,prompt:'Rain by a window',camera:'Static camera',quality:'standard',transition:'cut'}];
 const report={checked_at:new Date().toISOString(),tests:[]},file=path.join(root,'auxiliary-report.json');
 for(const type of ['separation','transcription','planner']){
  const id=crypto.randomUUID(),settings={type,language:'en',model:'whisper-medium',scenes,prompt:JSON.stringify({direction:'A nostalgic cinematic memory of rain by an old wooden window. No singing.',scenes:[{index:1,start:0,end:3}],schema:{scenes:[{index:1,prompt:'short motion description',image_prompt:'short photo description',camera:'camera',lighting:'lighting',emotion:'emotion',location:'location'}]}})},graph=buildMusicVideoWorkflow(settings,id,{audio});
  const errors=validateGraph(graph,info);if(errors.length)throw new Error(errors.join('; '));
  const record={type,id,state:'reserved',started_at:new Date().toISOString()};report.tests.push(record);await fs.writeFile(file,JSON.stringify(report,null,2));
  const response=(await api.post('/prompt',{prompt:graph,prompt_id:id,client_id:id})).data;if(response.prompt_id!==id)throw new Error('Unexpected prompt ID');console.log(type+' submitted');
  const end=Date.now()+20*60*1000;let done=false;
  while(Date.now()<end){const h=(await api.get('/history/'+id)).data[id];if(h?.status?.status_str==='error'){record.state='failed';record.errors=h.status.messages;done=true;break;}
   if(h?.status?.completed){record.state='completed';record.finished_at=new Date().toISOString();
    if(type==='planner')record.result=parseDirectorResult((h.outputs['19']?.text||[]).join('\n'),scenes);
    else if(type==='transcription'){record.result=JSON.parse(h.outputs['19'].text.join('\n'));if(!record.result.segments?.length)throw new Error('Speech transcription returned no timed segments');}
    else {record.outputs={};for(const[k,n]of [['vocals','3'],['instrumental','19']]){const out=h.outputs[n].audio[0],local=path.join(root,'speech-'+k+path.extname(out.filename));await fs.writeFile(local,(await api.get('/view',{params:out,responseType:'arraybuffer'})).data);record.outputs[k]=await createMusicVideoMedia().inspect(local);}}
    done=true;break;}
   await new Promise(r=>setTimeout(r,2000));
  }
  if(!done)record.state='timed-out';await fs.writeFile(file,JSON.stringify(report,null,2));console.log(type+' '+record.state);
 }
 if(report.tests.some(t=>t.state!=='completed'))process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
