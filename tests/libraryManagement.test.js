const test = require('node:test');
const assert = require('node:assert/strict');
const {createLibraryActionsController} = require('../controllers/libraryActionsController');
const response = () => ({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;},setHeader(){},type(){return this;},send(body){this.body=body;return this;}});
test('Recently deleted count includes only the signed-in user’s deleted photos',async()=>{
  const controller=createLibraryActionsController({owned:{},db:{query:async(sql,args)=>{
    assert.match(sql,/WHERE user_id = \? AND deleted_at IS NOT NULL/);
    assert.deepEqual(args,[9]); return [[{count:'3'}]];
  }}}),res=response();
  await controller.trashCount({user:{id:9}},res);
  assert.equal(res.code,200);assert.deepEqual(res.body,{count:3});
});
function fixture(rows, album = {id:8}) {
  const calls=[]; const connection={beginTransaction:async()=>calls.push('begin'),commit:async()=>calls.push('commit'),rollback:async()=>calls.push('rollback'),release:()=>calls.push('release'),query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith('SELECT id, deleted_at') ? [rows] : sql.startsWith('SELECT id FROM albums') ? [[album].filter(Boolean)] : [{}];}};
  return {calls,controller:createLibraryActionsController({db:{getConnection:async()=>connection},owned:{get:async()=>{throw new Error('Unused');}}})};
}
test('bulk trash is owner-scoped, transactional and unshares every saved version',async()=>{
  const {calls,controller}=fixture([{id:1},{id:2}]),res=response();
  await controller.bulk({user:{id:9},body:{ids:[1,2],action:'trash'}},res);
  assert.equal(res.code,200);assert.deepEqual(res.body.updated,[1,2]);
  assert.ok(calls.some(call=>call.sql?.includes('FOR UPDATE')&&call.args[0]===9));
  assert.ok(calls.some(call=>call.sql?.includes('deleted_at = NOW()')));
  assert.ok(calls.some(call=>call.sql?.includes('UPDATE image_versions SET is_shared = 0')));
  assert.ok(calls.includes('commit'));assert.equal(calls.at(-1),'release');
});
test('bulk changes roll back if any photo or destination album is not owned',async()=>{
  for(const [rows,album,action]of[[[{id:1}],null,'favorite'],[[{id:1},{id:2}],null,'move']]){
    const{calls,controller}=fixture(rows,album),res=response();
    await controller.bulk({user:{id:9},body:{ids:[1,2],action,album_id:8}},res);
    assert.equal(res.code,404);assert.ok(calls.includes('rollback'));assert.ok(!calls.includes('commit'));
  }
});
test('trash recovery works and changing trashed photos is rejected',async()=>{
  const{calls,controller}=fixture([{id:1,deleted_at:'2026-12-23'}]);
  const invalid=response();await controller.bulk({user:{id:9},body:{ids:[1],action:'favorite'}},invalid);assert.equal(invalid.code,409);
  const restored=response();await controller.bulk({user:{id:9},body:{ids:[1],action:'restore'}},restored);assert.equal(restored.code,200);assert.ok(calls.some(call=>call.sql?.includes('deleted_at = NULL')));
});
test('bulk selection validation and archive filenames are bounded',async()=>{
  const controller=createLibraryActionsController({db:{},owned:{get:async(user,id)=>{assert.equal(user,9);return{name:'photo.png',bytes:Buffer.from('image')};}}});
  for(const ids of [[],['1'],Array.from({length:101},(_,i)=>i+1)]){const res=response();await controller.bulk({user:{id:9},body:{ids,action:'trash'}},res);assert.equal(res.code,422);}
  const zip=response();await controller.download({user:{id:9},body:{ids:[1,2]}},zip);assert.equal(zip.body.readUInt32LE(0),0x04034b50);assert.ok(zip.body.includes(Buffer.from('photo-1.png')));
});
test('permanent deletion requires an owned trashed record',async()=>{
  let deleted=false;const controller=createLibraryActionsController({db:{query:async()=>[[{id:1,deleted_at:null}]]},owned:{},deleteImage:async()=>{deleted=true;}}),res=response();
  await controller.permanent({user:{id:9},params:{id:1}},res);assert.equal(res.code,404);assert.equal(deleted,false);
});
