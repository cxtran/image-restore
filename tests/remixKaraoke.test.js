const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os');
const {createRemixKaraokeController}=require('../controllers/remixKaraokeController');
const id='11111111-1111-4111-a111-111111111111',source='22222222-2222-4222-a222-222222222222.audio',backing='33333333-3333-4333-a333-333333333333-instrumental.mp3',vocals='33333333-3333-4333-a333-333333333333-vocals.mp3';
test('karaoke jobs are owner scoped, snapshot edited cues, deduplicate and publish only the claimed render attempt',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-jobs-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,id));await fs.writeFile(path.join(root,id,source),'source fixture');await fs.writeFile(path.join(root,id,backing),'backing fixture');await fs.writeFile(path.join(root,id,vocals),'vocal fixture');
  const reference='88888888-8888-4888-a888-888888888888.reference.jpg';await fs.writeFile(path.join(root,id,reference),'reference fixture');
  const project={id,user_id:1,name:'Karaoke test',config_json:{karaoke_character_reference:{id:'88888888-8888-4888-a888-888888888888',file:reference},tracks:{source:{file:source,seconds:10},vocals:{file:'77777777-7777-4777-a777-777777777777.audio',seconds:20}}}},rows=new Map();let haveBacking=true,rendered=0;
  const query=async(sql,args=[])=>{
    if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===id&&args[1]===1?[structuredClone(project)]:[])]];
    if(sql.includes('FROM audio_remix_separations'))return [[...(haveBacking?[{result_json:{instrumental:{file:backing},vocals:{file:vocals}}}]:[])]];
    if(sql.includes('FROM audio_remix_transcriptions'))return [[{id,source_slot:'source',source_file:source,model:'vietlyrics-large-v2',result_json:{language:'vi',timing:'segment',segments:[{start:1,end:5,text:'Tiếng Việt có dấu.'}]}},{id,source_slot:'vocals',source_file:project.config_json.tracks.vocals.file,model:'vietlyrics-large-v2',result_json:{duration:20,language:'vi',segments:[{start:0,end:20,text:'Wrong recording'}]}}]];
    if(sql.startsWith('SELECT id FROM'))return [[{id:1}]];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(r=>r.user_id===args[0]&&['pending','running'].includes(r.state)).length}]];
    if(sql.startsWith('SELECT')){let list=[...rows.values()];if(sql.includes('request_key'))list=list.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);else if(sql.includes('project_id'))list=list.filter(r=>r.project_id===args[0]&&r.user_id===args[1]).reverse().slice(0,1);else list=list.filter(r=>r.id===args[0]&&r.user_id===args[1]);return [list.map(r=>({...r}))];}
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_file:args[4],config_json:args[5],progress:0});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){
      if(sql.includes("SET state = 'running'")){const row=rows.get(args[1]);if(row.state!=='pending'&&!row.expired)return [{affectedRows:0}];row.expired=false;row.state='running';row.run_token=args[0];return [{affectedRows:1}];}
      const row=rows.get(args[1]);if(!row||row.run_token!==args[2]||row.state!=='running')return [{affectedRows:0}];if(sql.includes("SET state = 'done'")){row.state='done';row.result_json=args[0];row.progress=100;}else if(sql.includes("SET state = 'failed'")){row.state='failed';row.error=args[0];}else if(sql.includes('SET progress'))row.progress=args[0];return [{affectedRows:1}];
    }throw new Error(sql);
  };
  const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})},renderer={render:async(settings,inputs,directory,progress)=>{rendered++;assert.ok(inputs.source.endsWith(source));assert.ok(inputs.backing.endsWith(backing));assert.ok(inputs.vocals.endsWith(vocals));assert.ok(inputs.reference.endsWith(reference));assert.equal(settings.cues[0].text,'Đọc rõ từng âm.');await fs.mkdir(directory,{recursive:true});for(const file of ['vocals-off.mp4','vocals-on.mp4','switchable.mp4','lyrics.srt'])await fs.writeFile(path.join(directory,file),'render fixture');progress(80);return {off:'vocals-off.mp4',on:'vocals-on.mp4',switchable:'switchable.mp4',lyrics:'lyrics.srt'};}};
  const controller=createRemixKaraokeController({db,directory:root,renderer});
  const invoke=async(action,body={},user=1,kind='off')=>{const res={code:200,status(n){this.code=n;return this;},json(value){this.body=value;return this;},set(){return this;},type(){return this;},attachment(){return this;},sendFile(file){this.file=file;return this;}};await controller[action]({params:{id,job:[...rows.keys()].at(-1),kind},user:{id:user},body,query:{}},res);return res;};
  const prep=await invoke('prepare');assert.equal(prep.body.backing_ready,true);assert.equal(prep.body.transcripts.length,1);assert.equal(prep.body.transcripts[0].cues[0].text,'Tiếng Việt có dấu.');assert.equal((await invoke('prepare',{},2)).code,404);
  const body={reference_character:true,request_key:'44444444-4444-4444-a444-444444444444',title:'My karaoke',height:1080,fps:12,cues:[{start:1,end:5,text:'Đọc rõ từng âm.'}]};
  haveBacking=false;assert.equal((await invoke('start',body)).code,422);haveBacking=true;assert.equal((await invoke('start',{...body,cues:[{start:1,end:20,text:'Bad time'}]})).code,422);
  const started=await invoke('start',body);assert.equal(started.code,202);assert.equal((await invoke('start',body)).code,200);assert.equal(rows.size,1);assert.equal((await invoke('start',{...body,title:'Changed'})).code,409);
  assert.equal((await invoke('start',{...body,request_key:'55555555-5555-4555-a555-555555555555'})).code,429);
  delete project.config_json.karaoke_character_reference;
  const row=[...rows.values()][0];await Promise.all([controller.processJob({...row}),controller.processJob({...row})]);assert.equal(rendered,1);assert.equal((await invoke('status')).body.karaoke.state,'done');
  assert.equal((await invoke('file',{},2)).code,404);assert.equal((await invoke('file',{},1,'../source')).code,404);assert.ok((await invoke('file')).file.endsWith('vocals-off.mp4'));assert.ok((await invoke('file',{},1,'switchable')).file.endsWith('switchable.mp4'));
  row.state='running';row.run_token='expired-attempt';row.expired=true;const previousDirectory=JSON.parse(row.result_json).directory;await controller.processJob({...row});assert.equal(rendered,2);assert.equal(row.state,'done');assert.notEqual(JSON.parse(row.result_json).directory,previousDirectory);
  assert.equal(JSON.parse(row.config_json).cues[0].text,'Đọc rõ từng âm.');assert.equal((await fs.readFile(path.join(root,id,source))).toString(),'source fixture');
});
