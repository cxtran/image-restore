const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {createRemixTranscriptionController}=require('../controllers/remixTranscriptionController');
const response=()=>({code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}});
test('lyrics extraction is owner-scoped, persistent, idempotent and never overwrites the arrangement lyrics',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'transcribe-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const projectId='11111111-1111-4111-a111-111111111111',file='22222222-2222-4222-a222-222222222222.audio';
  const project={id:projectId,user_id:1,config_json:{lyrics:'My carefully edited words',tracks:{source:{file,name:'Song.mp3',extension:'mp3'}}}};
  await fs.mkdir(path.join(directory,projectId));await fs.writeFile(path.join(directory,projectId,file),'upload fixture');
  const rows=new Map();let submitted=[],mode='running',extraModels=false;
  async function query(sql,args=[]){
    if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===projectId&&args[1]===1?[structuredClone(project)]:[])]];
    if(sql.startsWith('SELECT id FROM users'))return [[{id:1}]];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(r=>r.user_id===args[0]&&['pending','queued'].includes(r.state)).length}]];
    if(sql.startsWith('SELECT')){
      let result=[...rows.values()];if(sql.includes('request_key'))result=result.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);else if(sql.includes('project_id ='))result=result.filter(r=>r.project_id===args[0]&&r.user_id===args[1]).reverse().slice(0,1);else result=result.filter(r=>r.id===args[0]&&r.user_id===args[1]);return [result.map(r=>({...r}))];
    }
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_slot:args[4],source_file:args[5],source_name:args[6],language:args[7],model:args[8],created_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){const id=sql.includes("state = 'queued',")?args[0]:args[1],row=rows.get(id);if(sql.includes("state = 'queued',")){if(row.state!=='pending')return [{affectedRows:0}];row.state='queued';row.submitted_at=new Date();}else if(sql.includes("state = 'done'")){row.state='done';row.result_json=args[0];}else{row.state='failed';row.error=args[0];}return [{affectedRows:1}];}
    throw new Error(sql);
  }
  const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
  const api={get:async url=>{
    if(url.startsWith('/object_info'))return {data:{PhotoStudioTranscribeLyrics:extraModels?{input:{optional:{model:[['whisper-medium','vietlyrics-large-v2','qwen3-asr-1.7b']]}}}:{}}};
    if(url==='/queue')return {data:{queue_running:submitted.map(r=>[0,r.prompt_id]),queue_pending:[]}};
    const id=url.split('/').pop();return {data:mode==='running'?{}:{[id]:mode==='error'?{status:{status_str:'error'}}:{status:{completed:true},outputs:{'3':{text:[JSON.stringify({lyrics:mode==='empty'?'':'Xin chào quê hương',timing:[...rows.values()].at(-1)?.model==='qwen3-asr-1.7b'?'chunk':'segment',language:'vi',duration:20,segments:[{start:0,end:2,text:'Xin chào quê hương',review:false}]})]}}}}};
  },post:async(url,body)=>{if(url==='/history')return {data:{}};if(url==='/upload/image')return {data:{name:`studio-transcribe-${[...rows.keys()].at(-1)}.mp3`,type:'input',subfolder:''}};submitted.push(body);return {data:{prompt_id:body.prompt_id}};}};
  const controller=createRemixTranscriptionController({db,client:api,directory});
  const invoke=async(action,body={},user=1)=>{const r=response();await controller[action]({params:{id:projectId},user:{id:user},body},r);return r;};
  const request={request_key:'33333333-3333-4333-a333-333333333333',language:'vi',source_slot:'auto'};
  project.config_json.tracks.source.seconds=315;project.config_json.tracks.vocals={file:'77777777-7777-4777-a777-777777777777.audio',seconds:389};assert.equal((await invoke('start',{...request,source_slot:'vocals'})).code,422);
  assert.equal((await invoke('start',request,2)).code,404);assert.equal(submitted.length,0);
  assert.equal((await invoke('start',request)).code,202);assert.equal(submitted[0].prompt['2'].inputs.language,'vi');
  assert.equal((await invoke('start',request)).code,200);assert.equal(submitted.length,1);
  assert.equal((await invoke('start',{...request,request_key:'44444444-4444-4444-a444-444444444444'})).code,429);
  assert.equal((await invoke('status',{},2)).code,404);
  mode='done';let result=(await invoke('status')).body.transcription;assert.equal(result.state,'done');assert.equal(result.result.lyrics,'Xin chào quê hương');assert.equal(project.config_json.lyrics,'My carefully edited words');
  assert.equal(result.source_matches_current,true);project.config_json.tracks.source.file='55555555-5555-4555-a555-555555555555.audio';assert.equal((await invoke('status')).body.transcription.source_matches_current,false);
  assert.equal((await invoke('start',{...request,request_key:'bad'})).code,422);
  project.config_json.tracks.source.file=file;
  assert.equal((await invoke('start',{...request,model:'unknown-model'})).code,422);
  assert.equal((await invoke('start',{...request,model:'vietlyrics-large-v2',language:'en'})).code,422);
  assert.equal((await invoke('start',{...request,model:'vietlyrics-large-v2'})).code,409);
  const viet={...request,request_key:'66666666-6666-4666-a666-666666666666',model:'vietlyrics-large-v2',language:'auto'};
  assert.equal((await invoke('start',viet)).code,503);extraModels=true;mode='running';
  assert.equal((await invoke('start',viet)).code,202);assert.equal(submitted.at(-1).prompt['2'].inputs.model,'vietlyrics-large-v2');assert.equal(submitted.at(-1).prompt['2'].inputs.language,'vi');assert.equal((await invoke('start',viet)).code,200);
  mode='done';result=(await invoke('status')).body.transcription;assert.equal(result.model,'vietlyrics-large-v2');assert.equal(result.result.timing,'segment');assert.equal(project.config_json.lyrics,'My carefully edited words');
  const qwen={...request,request_key:'77777777-7777-4777-a777-777777777777',model:'qwen3-asr-1.7b'};mode='running';assert.equal((await invoke('start',qwen)).code,202);assert.equal(submitted.at(-1).prompt['2'].inputs.model,'qwen3-asr-1.7b');mode='done';result=(await invoke('status')).body.transcription;assert.equal(result.model,'qwen3-asr-1.7b');assert.equal(result.result.timing,'chunk');assert.equal(result.result.model,'qwen3-asr-1.7b');

});
