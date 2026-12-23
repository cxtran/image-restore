const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../db');
const controller=require('../controllers/imageController');
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('active and deleted library lists expose favorites and per-version search metadata',async()=>{
  const original=db.query;
  try {
    for(const trash of[false,true]){
      db.query=async(sql,args)=>{
        assert.deepEqual(args,[9]);assert.ok(sql.includes(trash?'i.deleted_at IS NOT NULL':'i.deleted_at IS NULL'));
        assert.match(sql,/\$\.generation\.prompt/);assert.match(sql,/\$\.ai_prompt/);
        return[[{id:1,original_name:'Photo',is_favorite:1,deleted_at:trash?'2026-12-23':null,original_path:'/uploads/test.png',current_path:'/uploads/result.png',version_num:2,version_id:4,file_path:'/uploads/result.png',version_is_generated:0,generation_prompt:'Silver mountain clouds',generation_model:'klein'}]];
      };
      const res=response();await controller.listMyImages({user:{id:9},query:trash?{trash:'1'}:{}},res);
      assert.equal(res.code,200);assert.equal(res.body[0].is_favorite,true);assert.equal(!!res.body[0].deleted_at,trash);
      assert.equal(res.body[0].versions[0].prompt,'Silver mountain clouds');assert.equal(res.body[0].versions[0].model,'klein');
    }
  } finally { db.query=original; }
});
test('the shared feed excludes recently deleted images',async()=>{
  const original=db.query;
  try{db.query=async sql=>{assert.match(sql,/i\.deleted_at IS NULL/);return[[]];};const res=response();await controller.listSharedImages({},res);assert.deepEqual(res.body,[]);}
  finally{db.query=original;}
});
