const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../db'),controller=require('../controllers/slideshowController');
test('slideshow cover changes are owner-scoped and accept only slideshow photos or preset covers',async()=>{
  const original=db.query;let writes=[],exists=true;
  try{
    db.query=async(sql,args)=>{
      if(sql.startsWith('SELECT')){assert.deepEqual(args,[7,9]);assert.match(sql,/user_id = \?/);return [exists?[{config_json:JSON.stringify({slides:[{path:'/uploads/one.png',thumbnail_path:'/uploads/thumb-one.png'}]})}]:[]];}
      assert.match(sql,/JSON_SET\(config_json/);assert.match(sql,/JSON_EXTRACT\(\?, '\$'\)/);assert.doesNotMatch(sql,/CAST\(\? AS JSON\)/);assert.match(sql,/user_id = \?/);writes.push(args);return [{affectedRows:1}];
    };
    async function request(body){const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await controller.updateSlideshowCover({params:{id:'7'},user:{id:9},body},res);return res;}
    for(const mode of ['auto','sample']){const res=await request({mode});assert.equal(res.code,200);assert.deepEqual(JSON.parse(writes.at(-1)[0]),{mode});}
    assert.equal((await request({mode:'photo',path:'/uploads/one.png'})).code,200);assert.equal(JSON.parse(writes.at(-1)[0]).thumbnail_path,'/uploads/thumb-one.png');
    const before=writes.length;assert.equal((await request({mode:'photo',path:'/uploads/other.png'})).code,400);assert.equal((await request({mode:'bad'})).code,400);exists=false;assert.equal((await request({mode:'sample'})).code,404);assert.equal(writes.length,before);
  }finally{db.query=original;}
});
