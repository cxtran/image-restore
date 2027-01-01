const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),sharp=require('sharp');
const {createPhotoThumbnailController}=require('../controllers/photoThumbnailController');
test('missing thumbnails are resized without cropping and cannot escape uploads',async()=>{
  const uploads=await fs.mkdtemp(path.join(os.tmpdir(),'photo-thumb-'));
  try{
    await sharp({create:{width:2400,height:1200,channels:3,background:'#123456'}}).png().toFile(path.join(uploads,'photo.png'));
    const handler=createPhotoThumbnailController({uploads});
    const response=()=>({set(){},type(value){this.mime=value;return this;},send(value){this.buffer=value;return this;},sendStatus(code){this.code=code;return this;}});
    const res=response();await handler({params:{file:'photo.png'}},res);
    const meta=await sharp(res.buffer).metadata();assert.equal(meta.width,960);assert.equal(meta.height,480);assert.equal(meta.format,'webp');
    for(const file of ['../photo.png','..\\photo.png','.env','thumb-photo.png','missing.png']){
      const denied=response();await handler({params:{file}},denied);assert.equal(denied.code,404);assert.equal(denied.buffer,undefined);
    }
  }finally{await fs.rm(uploads,{recursive:true,force:true});}
});
