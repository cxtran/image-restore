const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {createRemixSeparationController}=require('../controllers/remixSeparationController');
const response=()=>({code:200,query:{},set(){return this;},type(){return this;},attachment(){return this;},sendFile(file){this.file=file;return this;},status(n){this.code=n;return this;},json(body){this.body=body;return this;}});
for(const selected of ['demucs','bs-roformer']) test(selected+': vocal separation is private, persistent and idempotent; both stems remain downloadable when explicitly used',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'transcribe-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const projectId='11111111-1111-4111-a111-111111111111',file='22222222-2222-4222-a222-222222222222.audio';
  const project={id:projectId,user_id:1,config_json:{lyrics:'My carefully edited words',tracks:{source:{file,name:'Song.mp3',extension:'mp3'}}}};
  await fs.mkdir(path.join(directory,projectId));await fs.writeFile(path.join(directory,projectId,file),'upload fixture');
  const rows=new Map();let submitted=[],mode='running';
  async function query(sql,args=[]){
    if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===projectId&&args[1]===1?[structuredClone(project)]:[])]];
    if(sql.startsWith('UPDATE audio_remix_projects')){project.config_json.tracks[args[0].split('.').pop()]=JSON.parse(args[1]);return [{affectedRows:1}];}
    if(sql.startsWith('SELECT id FROM users'))return [[{id:1}]];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(r=>r.user_id===args[0]&&['pending','queued'].includes(r.state)).length}]];
    if(sql.startsWith('SELECT (SELECT COUNT'))return [[{count:0}]];
    if(sql.startsWith('SELECT')){
      let result=[...rows.values()];if(sql.includes('request_key'))result=result.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);else if(sql.includes('project_id ='))result=result.filter(r=>r.project_id===args[0]&&r.user_id===args[1]).reverse().slice(0,1);else result=result.filter(r=>r.id===args[0]&&r.user_id===args[1]);return [result.map(r=>({...r}))];
    }
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_slot:args[4],source_file:args[5],source_name:args[6],model:args[7],created_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){const id=sql.includes("state = 'queued',")?args[0]:args[1],row=rows.get(id);if(sql.includes("state = 'queued',")){if(row.state!=='pending')return [{affectedRows:0}];row.state='queued';row.submitted_at=new Date();}else if(sql.includes("state = 'done'")){row.state='done';row.result_json=args[0];}else{row.state='failed';row.error=args[0];}return [{affectedRows:1}];}
    throw new Error(sql);
  }
  const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
  const api={get:async url=>{
    if(url.startsWith('/object_info'))return {data:Object.fromEntries(['PhotoStudioSeparateVocals','PhotoStudioSeparateVocalsBSRoformer'].map(name=>[name,{input:{required:{audio:['AUDIO']}},output:['AUDIO','AUDIO']}]))};
    if(url==='/queue')return {data:{queue_running:submitted.map(r=>[0,r.prompt_id]),queue_pending:[]}};
    if(url==='/view')return {data:Buffer.concat([Buffer.from('ID3'),Buffer.alloc(200)])};
    const id=url.split('/').pop();return {data:mode==='running'?{}:{[id]:{status:{completed:true},outputs:{'3':{audio:[{filename:'vocals_00001_.mp3',subfolder:`studio-separate-${id}`,type:'output'}]},'4':{audio:[{filename:'instrumental_00001_.mp3',subfolder:mode==='invalid'?'../wrong':`studio-separate-${id}`,type:'output'}]}}}}};
  },post:async(url,body)=>{if(url==='/history')return {data:{}};if(url==='/upload/image')return {data:{name:`studio-separate-${[...rows.keys()].at(-1)}.mp3`,type:'input',subfolder:''}};submitted.push(body);return {data:{prompt_id:body.prompt_id}};}};
  const controller=createRemixSeparationController({db,client:api,directory});
  const invoke=async(action,body={},user=1)=>{const r=response();await controller[action]({params:{id:projectId,job:[...rows.keys()].at(-1),kind:body.kind||'vocals'},query:{},user:{id:user},body},r);return r;};
  const request={request_key:'33333333-3333-4333-a333-333333333333',language:'vi',source_slot:'auto',model:selected};
  const modelList=response();await controller.models({},modelList);assert.deepEqual(modelList.body.models.map(m=>m.available),[true,true]);
  assert.equal((await invoke('start',request,2)).code,404);assert.equal(submitted.length,0);
  const originalGet=api.get;
  api.get=async url=>url.startsWith('/object_info')?{data:{}}:originalGet(url);
  const unavailable=await invoke('start',request);assert.equal(unavailable.code,503);assert.match(unavailable.body.message,/not installed or unavailable/);assert.equal(rows.size,0);assert.equal(submitted.length,0);
  api.get=originalGet;
  assert.equal((await invoke('start',request)).code,202);assert.equal(submitted[0].prompt['2'].class_type,selected==='demucs'?'PhotoStudioSeparateVocals':'PhotoStudioSeparateVocalsBSRoformer');
  assert.equal((await invoke('start',{...request,model:selected==='demucs'?'bs-roformer':'demucs'})).code,409);
  assert.equal((await invoke('start',{...request,model:'unknown'})).code,422);
  assert.equal((await invoke('start',request)).code,200);assert.equal(submitted.length,1);
  assert.equal((await invoke('start',{...request,request_key:'44444444-4444-4444-a444-444444444444'})).code,429);
  assert.equal((await invoke('status',{},2)).code,404);
  mode='done';let result=(await invoke('status')).body.separation;assert.equal(result.state,'done');assert.equal(result.model,selected);assert.ok(result.result.vocals.url.endsWith('/vocals'));assert.ok(result.result.instrumental.url.endsWith('/instrumental'));
  assert.equal((await invoke('file',{},2)).code,404);assert.ok((await invoke('file')).file.startsWith(directory));
  const sourceBytes=await fs.readFile(path.join(directory,projectId,file));assert.equal(sourceBytes.toString(),'upload fixture');
  assert.equal((await invoke('use')).code,200);const used=project.config_json.tracks.vocals;assert.equal(used.extension,'mp3');assert.ok((await fs.readFile(path.join(directory,projectId,used.file))).length>128);
  assert.equal((await invoke('use')).code,409);assert.equal((await invoke('use',{replace:true})).code,200);assert.equal((await invoke('use',{kind:'instrumental'})).code,200);assert.ok(project.config_json.tracks.backing);
  assert.ok((await invoke('file')).file.endsWith('-vocals.mp3'));assert.equal(project.config_json.lyrics,'My carefully edited words');
  assert.equal(result.source_matches_current,true);project.config_json.tracks.source.file='55555555-5555-4555-a555-555555555555.audio';assert.equal((await invoke('status')).body.separation.source_matches_current,false);assert.equal((await invoke('use',{replace:true})).code,409);
  assert.equal((await invoke('start',{...request,request_key:'bad'})).code,422);
  project.config_json.tracks.source.file=file;mode='running';assert.equal((await invoke('start',{request_key:'66666666-6666-4666-a666-666666666666'})).code,202);mode='invalid';assert.equal((await invoke('status')).body.separation.state,'failed');assert.equal((await invoke('file')).code,404);
});
