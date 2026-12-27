const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path'),sharp=require('sharp');
const {createRemixKaraokeController}=require('../controllers/remixKaraokeController');
test('character references validate image bytes, remain owner scoped, and retain immutable files after removal',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-reference-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const id='11111111-1111-4111-a111-111111111111',project={id,user_id:7,config_json:{tracks:{}}};
 const db={query:async(sql,args)=>{if(sql.startsWith('SELECT'))return [[...(args[0]===id&&args[1]===7?[project]:[])]];if(sql.includes('JSON_SET'))project.config_json.karaoke_character_reference=JSON.parse(args[0]);else if(sql.includes('JSON_REMOVE'))delete project.config_json.karaoke_character_reference;else throw Error(sql);return [{affectedRows:1}];}};
 const controller=createRemixKaraokeController({db,directory:root,renderer:{}}),image=await sharp({create:{width:220,height:300,channels:3,background:'#a68870'}}).png().toBuffer();
 const invoke=async(action,buffer=image,user=7,reference)=>{const res={code:200,status(n){this.code=n;return this},json(body){this.body=body;return this},set(){return this},type(){return this},sendFile(file){this.file=file;return this}};await controller[action]({params:{id,reference},user:{id:user},file:{buffer}},res);return res;};
 assert.equal((await invoke('referenceUpload',image,8)).code,404);assert.equal((await invoke('referenceUpload',Buffer.from('<svg/>'))).code,422);
 const upload=await invoke('referenceUpload');assert.equal(upload.code,201);const reference=upload.body.character_reference;assert.match(reference.url,/\/karaoke\/reference\//);const file=project.config_json.karaoke_character_reference.file;assert.equal((await sharp(path.join(root,id,file)).metadata()).format,'jpeg');
 assert.equal((await invoke('referenceFile',image,8,reference.id)).code,404);assert.equal((await invoke('referenceFile',image,7,'../escape')).code,404);assert.equal((await invoke('referenceFile',image,7,reference.id)).file,path.join(root,id,file));
 await invoke('referenceRemove');assert.equal(project.config_json.karaoke_character_reference,undefined);await fs.access(path.join(root,id,file));
});
