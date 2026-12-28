const test=require('node:test'),assert=require('node:assert/strict');
const {createRemixKaraokeController}=require('../controllers/remixKaraokeController');
const id='11111111-1111-4111-a111-111111111111',source='22222222-2222-4222-a222-222222222222.audio',backing='33333333-3333-4333-a333-333333333333-instrumental.mp3';
test('preview-first approvals require completed, matching, owner-scoped stage receipts',async()=>{
 const rows=new Map(),project={id,user_id:1,config_json:{tracks:{source:{file:source,seconds:20}}}};
 const query=async(sql,args=[])=>{
  if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===id&&args[1]===1?[project]:[])]];
  if(sql.includes('FROM audio_remix_separations'))return [[{result_json:{instrumental:{file:backing}}}]];
  if(sql.includes('FROM audio_remix_transcriptions'))return [[]];
  if(sql.startsWith('SELECT id FROM'))return [[{id:1}]];
  if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(row=>['pending','running'].includes(row.state)).length}]];
  if(sql.startsWith('SELECT')){let list=[...rows.values()];if(sql.includes('request_key'))list=list.filter(row=>row.user_id===args[0]&&row.request_key===args[1]);else list=list.filter(row=>row.id===args[0]&&row.user_id===args[1]);return [list];}
  if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_file:args[4],config_json:args[5]});return [{affectedRows:1}];}throw Error(sql);
 };
 const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})},controller=createRemixKaraokeController({db,renderer:{}});
 let serial=0;const base={production_version:1,video_style:'dynamic',scene_motion:'animated',fps:24,scene_count:3,cues:[{start:1,end:5,text:'Reviewed fixture words.'}]};
 async function start(extra={}){const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await controller.start({params:{id},user:{id:1},body:{...base,...extra,request_key:'44444444-4444-4444-a444-'+String(++serial).padStart(12,'0')}},res);return res;}
 function finish(response){const row=rows.get(response.body.karaoke.id);row.state='done';row.result_json={directory:'55555555-5555-4555-a555-555555555555',files:{}};return row.id;}
 assert.equal((await start({production_stage:'sample'})).code,422);
 const board=await start({production_stage:'storyboard'});assert.equal(board.code,202);const storyboard_job=finish(board);
 const approved={storyboard_job,storyboard_approved:true};
 assert.equal((await start({...approved,production_stage:'sample',title:'Different visual concept'})).code,409);
 const sample=await start({...approved,production_stage:'sample'});assert.equal(sample.code,202);const sample_job=finish(sample);
 assert.equal((await start({...approved,production_stage:'preview'})).code,422);
 const preview=await start({...approved,sample_job,sample_approved:true,production_stage:'preview'});assert.equal(preview.code,202);const preview_job=finish(preview);
 assert.equal((await start({production_stage:'export'})).code,422);
 assert.equal((await start({preview_job,preview_approved:true,production_stage:'export',height:720})).code,409);
 const result=await start({preview_job,preview_approved:true,production_stage:'export'});assert.equal(result.code,202);finish(result);
 const original=rows.get(preview_job);original.user_id=2;assert.equal((await start({preview_job,preview_approved:true,production_stage:'export'})).code,404);
});

test('uploaded background videos remain private immutable inputs and invalid or unowned uploads are cleaned up',async t=>{
 const fs=require('fs/promises'),path=require('path'),os=require('os'),root=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-upload-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 let stored=null;const db={query:async(sql,args)=>{if(sql.includes('FROM audio_remix_projects'))return [[...(args[1]===1?[{id,user_id:1,config_json:{tracks:{}}}]:[])]];if(sql.startsWith('UPDATE')){stored=JSON.parse(args[0]);return [{affectedRows:1}];}throw Error(sql);}};
 const renderer={probe:async(file,options)=>{assert.equal(options.uploaded,true);return {format:{duration:4},streams:[{codec_type:'video',codec_name:'h264',width:1280,height:720}]};}};
 const controller=createRemixKaraokeController({db,renderer,directory:root});
 async function upload(user){const incoming=path.join(root,'incoming-'+user);await fs.writeFile(incoming,'local uploaded file');const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await controller.videoUpload({params:{id},user:{id:user},file:{path:incoming}},res);return {res,incoming};}
 const own=await upload(1);assert.equal(own.res.code,201);assert.match(stored.file,/^[a-f0-9-]{36}\.background\.video$/);assert.equal(await fs.readFile(path.join(root,id,stored.file),'utf8'),'local uploaded file');assert.equal(own.res.body.background_video.file,undefined);
 const other=await upload(2);assert.equal(other.res.code,404);await assert.rejects(fs.access(other.incoming));
 renderer.probe=async()=>({format:{duration:4},streams:[{codec_type:'audio'}]});const invalid=await upload(1);assert.equal(invalid.res.code,422);await assert.rejects(fs.access(invalid.incoming));
});
