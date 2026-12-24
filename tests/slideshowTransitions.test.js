const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../db'),controller=require('../controllers/slideshowController'),{effects}=require('../public/slideshow-transitions');
test('every transition and its duration survive saving and public playback',async()=>{
  const original=db.query;let saved;
  const response=()=>({code:200,status(code){this.code=code;return this;},set(){return this;},json(body){this.body=body;return this;}});
  try{
    db.query=async(sql,args)=>{
      if(sql.startsWith('INSERT')){saved=JSON.parse(args[2]);return [{insertId:7}];}
      return [[{name:'Test show',config_json:JSON.stringify(saved)}]];
    };
    for(const [effect] of effects){
      const created=response();await controller.createPrivateSlideshow({user:{id:9},body:{config:{slides:[{path:'/uploads/test.png'}],effect,transitionDuration:1000,speedSeconds:8,fitMode:'fill',keepFraming:false,repeatMode:'count',repeatCount:3}}},created);assert.equal(created.code,201);assert.equal(saved.effect,effect);assert.equal(saved.transitionDuration,1000);assert.equal(saved.fitMode,'fill');assert.equal(saved.keepFraming,false);assert.equal(saved.repeatMode,'count');assert.equal(saved.repeatCount,3);
      const playback=response();await controller.getPublicSlideshow({params:{id:7}},playback);assert.equal(playback.body.config.effect,effect);assert.equal(playback.body.config.transitionDuration,1000);
    }
    const fallback=response();await controller.createPrivateSlideshow({user:{id:9},body:{config:{slides:[{path:'/uploads/test.png'}],effect:'invalid',transitionDuration:99999}}},fallback);assert.equal(saved.effect,'fade');assert.equal(saved.transitionDuration,2000);
  }finally{db.query=original;}
});
