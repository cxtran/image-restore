const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('crypto');
const {remixBrief}=require('../utils/remixBrief');
const {createRemixController}=require('../controllers/remixController');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
const request={name:'Original user project',content:'Keep the existing words and express the homecoming gently.',style_prompt:'Vietnamese bolero with nylon guitar',style_id:'bolero',instrument_mode:'custom',instruments:['piano','nylon-guitar'],lyrics:'Reviewed words supplied by the user',arrangement:{mode:'cover',language:'vi',change:'balanced',vocal_db:0,backing_db:0}};
test('cover projects persist independent style, content and instruments without changing lyrics',async()=>{
  let row;
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT COUNT'))return [[{count:0}]];
    if(sql.startsWith('INSERT')){row={id:args[0],user_id:args[1],name:args[2],config_json:JSON.parse(args[3])};return [{}];}
    if(sql.startsWith('SELECT *'))return [[row]];
    if(sql.startsWith('UPDATE')){row.config_json={...row.config_json,...JSON.parse(args[1])};return [{}];}
    throw Error(sql);
  }};
  const c=createRemixController({db}),res=()=>({code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}});
  let r=res();await c.create({body:request,user:{id:1}},r);assert.equal(r.code,201);
  assert.equal(r.body.content,request.content);assert.equal(r.body.style_prompt,request.style_prompt);assert.deepEqual(r.body.instruments,['nylon-guitar','piano']);assert.equal(r.body.lyrics,request.lyrics);
  r=res();await c.update({params:{id:row.id},body:{...request,style_id:'french-pop',style_prompt:'French pop with gentle keys'},user:{id:1}},r);
  assert.equal(r.body.content,request.content);assert.equal(r.body.lyrics,request.lyrics);assert.match(r.body.brief,/Main instrument selection:/);
});
test('new cover direction reaches source-guided windows while source timing and harmony remain authoritative',()=>{
  const direction=remixBrief(request),id=crypto.randomUUID();
  const graph=buildArrangementWorkflow({workflow_version:8,mode:'cover',language:'vi',seconds:20,brief:direction.brief,lyrics:request.lyrics,change:'balanced',cleanup:'preserve',vocal_db:0,backing_db:0,seed:1,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`},id);
  const texts=Object.values(graph).filter(node=>node.class_type==='PhotoStudioCoverText');
  assert.equal(texts.length,1);assert.match(texts[0].inputs.description,/Main instrument selection: Nylon-string guitar, Acoustic piano/);
  assert.match(texts[0].inputs.description,/Do not reharmonize or transpose/);assert.equal(texts[0].inputs.seconds,20);assert.equal(texts[0].inputs.lyrics,request.lyrics);
  assert.throws(()=>remixBrief({...request,instruments:[]}),{status:422});
  assert.equal(remixBrief({brief:'Older mixed direction'}).brief,'Older mixed direction');
});
