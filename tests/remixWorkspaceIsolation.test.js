const test=require('node:test'),assert=require('node:assert/strict');
const {createRemixController}=require('../controllers/remixController');
test('covers and karaoke keep separate project lists and immutable workspace ownership',async()=>{
  const rows=new Map();
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT COUNT'))return [[{count:rows.size}]];
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],name:args[2],config_json:JSON.parse(args[3])});return [{}];}
    if(sql.startsWith('SELECT *')&&sql.includes('id = ? AND user_id'))return [[...rows.values()].filter(row=>row.id===args[0]&&row.user_id===args[1])];
    if(sql.startsWith('SELECT *')){assert.match(sql,/COALESCE\(JSON_UNQUOTE\(JSON_EXTRACT/);return [[...rows.values()].filter(row=>row.user_id===args[0]&&(row.config_json.workspace||'covers')===args[1])];}
    if(sql.startsWith('UPDATE')){const row=rows.get(args[2]);row.name=args[0];Object.assign(row.config_json,JSON.parse(args[1]));return [{}];}
    throw Error(sql);
  }};
  const controller=createRemixController({db});
  const invoke=async(action,{body={},query={},params={},user=1}={})=>{const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await controller[action]({body,query,params,user:{id:user}},res);return res;};
  const cover=(await invoke('create',{body:{name:'Cover song'}})).body;
  const karaoke=(await invoke('create',{body:{name:'Karaoke song',workspace:'karaoke'}})).body;
  assert.notEqual(cover.id,karaoke.id);assert.equal(cover.workspace,'covers');assert.equal(karaoke.workspace,'karaoke');
  assert.deepEqual((await invoke('list')).body.map(p=>p.id),[cover.id]);
  assert.deepEqual((await invoke('list',{query:{workspace:'karaoke'}})).body.map(p=>p.id),[karaoke.id]);
  assert.deepEqual((await invoke('list',{query:{workspace:'karaoke'},user:2})).body,[]);
  assert.equal((await invoke('update',{params:{id:cover.id},body:{name:'Wrong workspace',workspace:'karaoke'}})).code,409);
  await invoke('update',{params:{id:karaoke.id},body:{name:'Renamed karaoke',lyrics:'Karaoke words'}});
  assert.equal(rows.get(karaoke.id).config_json.workspace,'karaoke');assert.equal(rows.get(cover.id).config_json.lyrics,'');
  delete rows.get(cover.id).config_json.workspace;
  assert.deepEqual((await invoke('list')).body.map(p=>p.id),[cover.id]);
  assert.deepEqual((await invoke('list',{query:{workspace:'karaoke'}})).body.map(p=>p.id),[karaoke.id]);
  assert.equal((await invoke('list',{query:{workspace:'invalid'}})).code,422);
});
