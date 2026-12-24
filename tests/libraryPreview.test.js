const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),sharp=require('sharp');
const {createLibraryPreviewController}=require('../controllers/libraryPreviewController');
test('library previews retain portrait and landscape edges, enforce ownership and support cache validation',async()=>{
  const uploads=await fs.mkdtemp(path.join(os.tmpdir(),'library-preview-'));
  try{
    const response=()=>({code:200,headers:{},status(code){this.code=code;return this;},set(k,v){this.headers[k]=v;return this;},type(value){this.mime=value;return this;},send(buffer){this.buffer=buffer;return this;},end(){return this;},json(body){this.body=body;return this;}});
    for(const [width,height] of [[1200,2400],[2400,1200]]){
      await sharp({create:{width,height,channels:3,background:'#f00'}}).composite([{input:await sharp({create:{width:width-200,height:height-200,channels:3,background:'#00f'}}).png().toBuffer(),left:100,top:100}]).png().toFile(path.join(uploads,'photo.png'));
      let owned=true;
      const handler=createLibraryPreviewController({uploads,db:{query:async(sql,args)=>{
        if(sql.includes('FROM images')){assert.deepEqual(args,[1,9]);return [owned?[{original_path:'/uploads/photo.png',current_path:'/uploads/photo.png'}]:[]];}
        assert.deepEqual(args,[1,2]);return [[{file_path:'/uploads/photo.png'}]];
      }}});
      const req={params:{id:'1'},user:{id:9},query:{version:'2'},headers:{}};const res=response();await handler(req,res);assert.equal(res.code,200);
      const meta=await sharp(res.buffer).metadata();assert.ok(meta.width<=960&&meta.height<=960);assert.equal(meta.width/meta.height,width/height);
      const pixel=await sharp(res.buffer).extract({left:0,top:0,width:1,height:1}).raw().toBuffer();assert.ok(pixel[0]>200&&pixel[2]<50,'Outer red border must survive thumbnail generation');
      const cached=response();await handler({...req,headers:{'if-none-match':res.headers.ETag}},cached);assert.equal(cached.code,304);
      owned=false;const denied=response();await handler(req,denied);assert.equal(denied.code,404);assert.equal(denied.buffer,undefined);
    }
  }finally{await fs.rm(uploads,{recursive:true,force:true});}
});
