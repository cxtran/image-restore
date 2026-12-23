const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../db'),controller=require('../controllers/slideshowController');
test('slideshow cards expose only their owner’s cover preview and tolerate missing or malformed covers',async()=>{
  const original=db.query;
  try{
    db.query=async(sql,args)=>{
      assert.match(sql,/WHERE user_id = \?/);assert.deepEqual(args,[9]);
      assert.match(sql,/\$\.slides\[0\]/);
      return [[
        {id:1,name:'Lake',slide_count:2,cover_json:JSON.stringify({path:'/uploads/lake.png',thumbnail_path:'/uploads/thumb-lake.png',caption:'Not needed in listing'})},
        {id:2,name:'Old show',cover_json:null},
        {id:3,name:'Broken cover',cover_json:'invalid'}
      ]];
    };
    const res={json(body){this.body=body;return this;},status(code){throw new Error(`Unexpected ${code}`);}};
    await controller.listPrivateSlideshows({user:{id:9}},res);
    assert.deepEqual(res.body[0].cover,{path:'/uploads/lake.png',thumbnail_path:'/uploads/thumb-lake.png'});
    assert.equal(res.body[0].slide_count,2);assert.equal(res.body[1].cover,null);assert.equal(res.body[2].cover,null);
  }finally{db.query=original;}
});
