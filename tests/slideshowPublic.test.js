const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const db=require('../db');
test('direct slideshow playback works without login while management endpoints still require authentication',async()=>{
  const original=db.query,app=express();app.use(express.json());app.use('/api/slideshow',require('../routes/slideshow'));
  const config={slides:[{path:'/uploads/example.png',name:'Lake',caption:'Morning',owner:'private-account',image_id:42,version_num:2}],music:[{name:'My soundtrack',audio_id:'11111111-1111-4111-a111-111111111111',url:'/api/audio/listen/'+'a'.repeat(64)}]};
  db.query=async(sql,args)=>{assert.match(sql,/SELECT name, config_json/);assert.deepEqual(args,[7]);return [[{name:'My show',config_json:JSON.stringify(config)}]];};
  const server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});
  const base=`http://127.0.0.1:${server.address().port}/api/slideshow`;
  try{
    const response=await fetch(base+'/view/7');assert.equal(response.status,200);const data=await response.json();assert.equal(data.config.name,'My show');assert.equal(data.config.slides[0].path,'/uploads/example.png');assert.equal(data.config.slides[0].owner,undefined);assert.equal(data.config.slides[0].image_id,undefined);assert.equal(data.user_id,undefined);assert.equal(data.config.music[0].audio_id,undefined);assert.equal(data.config.music[0].url,config.music[0].url);
    for(const [method,url] of [['GET','/private/7'],['PUT','/private/7'],['DELETE','/private/7'],['POST','/private/7/cover'],['GET','/private/7/email'],['POST','/private/7/email']]){const res=await fetch(base+url,{method});assert.equal(res.status,401,method+' '+url);}
    assert.equal((await fetch(base+'/view/bad')).status,400);
    db.query=async()=>[[]];assert.equal((await fetch(base+'/view/7')).status,404);
  }finally{db.query=original;await new Promise(resolve=>server.close(resolve));}
});
