const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createGenerationController}=require('../controllers/generationController');
const {installedGenerationModels,schemaAcceptsGraph}=require('../utils/generationModelInventory');
const {buildGenerationWorkflow}=require('../utils/generationWorkflow');
const schemas=require('./fixtures/generation-object-info.json');
const res=()=>({code:200,status(code){this.code=code;return this},json(body){this.body=body;return this}});
test('curated inventory excludes legacy checkpoints and validates connected nodes and reference capabilities',()=>{
 const models=installedGenerationModels(schemas);assert.equal(models.some(m=>m.id==='sd3-quality'),false);
 assert.ok(models.every(m=>!['sdxl','realistic-vision','majicmix','beautiful-realistic','detail-asian','japanese-realistic','dreamshaper','protogen'].includes(m.id)));
 assert.equal(models.find(m=>m.id==='klein').supports_reference,true);assert.equal(models.find(m=>m.id==='z-image').supports_reference,false);
 const missing=structuredClone(schemas);delete missing.ReferenceLatent;
 assert.equal(installedGenerationModels(missing).find(m=>m.id==='klein').supports_reference,false,'Text generation still works without the editing-only node');
 const bad=structuredClone(schemas);bad.CLIPLoader.output=['IMAGE'];
 assert.equal(installedGenerationModels(bad).some(m=>m.id==='z-image'),false,'An installed file with a wrong output type is not usable');
 const combo=structuredClone(schemas),choices=combo.UNETLoader.input.required.unet_name[0];combo.UNETLoader.input.required.unet_name=['COMBO',{options:choices}];
 assert.equal(installedGenerationModels(combo).some(m=>m.id==='z-image'),true);
});
test('SD3 and full Qwen use dedicated latents and release sampling profiles',()=>{
 const settings={prompt:'A ceramic bottle on a table',width:1024,height:1024,seed:48217};
 const sd=buildGenerationWorkflow({...settings,model:'sd3-quality'},'test');assert.equal(sd['12'].class_type,'EmptySD3LatentImage');assert.equal(sd['17'].inputs.scheduler,'sgm_uniform');assert.equal(sd['17'].inputs.sampler_name,'euler');assert.equal(sd['17'].inputs.steps,20);assert.deepEqual(sd['18'].inputs.vae,['3',2]);assert.equal(schemaAcceptsGraph(sd,schemas),true);
 const full=buildGenerationWorkflow({...settings,model:'qwen-quality'},'test');assert.equal(full['17'].inputs.steps,50);assert.equal(full['17'].inputs.cfg,4);assert.equal(schemaAcceptsGraph(full,schemas),true);
 const balanced=buildGenerationWorkflow({...settings,model:'qwen'},'test');assert.equal(balanced['17'].inputs.steps,20);
});
test('retired, unsupported reference and missing workflow requests do not reach upload or sampling',async()=>{
 for(const body of [{model:'sd3-quality'},{model:'realistic-vision'},{model:'sdxl'},{model:'z-image',reference_image_id:7},{model:'ovis',reference_image_id:7},{model:'qwen-quality',reference_image_id:7}]){
  let writes=0;const c=createGenerationController({db:{query:async()=>[[]]},client:{get:async url=>({data:{[url.split('/').pop()]:schemas[url.split('/').pop()]}}),post:async()=>{writes++;throw Error('Must not submit')}},ownedImages:{get:async()=>{writes++;throw Error('Must not access photos')}}}),response=res();
  await c.start({user:{id:9},body:{prompt:'An original image',request_key:crypto.randomUUID(),...body}},response);assert.equal(response.code,400);assert.equal(writes,0);
 }
});
test('idempotent requests for completed legacy jobs still return their original image',async()=>{
 let queried=0;const row={id:crypto.randomUUID(),user_id:9,state:'saved',image_id:12,config_json:{prompt:'An original portrait',model:'realistic-vision'}};
 const c=createGenerationController({db:{query:async()=>{queried++;return [[row]]}},client:{post:async()=>{throw Error('Must not submit')}}}),response=res();
 await c.start({user:{id:9},body:{prompt:'An original portrait',model:'realistic-vision',request_key:crypto.randomUUID()}},response);assert.equal(response.code,200);assert.equal(response.body.image_id,12);assert.equal(queried,1);
});


test('new full Qwen requests persist the correct native dimensions and sampling profile',async()=>{
 let stored,submitted;
 const c=createGenerationController({db:{query:async(sql,args)=>{if(sql.includes('request_key ='))return [[]];if(sql.includes('COUNT(*)'))return [[{count:0}]];if(sql.startsWith('INSERT')){stored={id:args[0],user_id:9,state:'queued',config_json:args[3]};return [{}]}return [[stored]];}},client:{get:async url=>({data:{[url.split('/').pop()]:schemas[url.split('/').pop()]}}),post:async(_,body)=>{submitted=body.prompt;return {data:{}};}}}),response=res();
 await c.start({user:{id:9},body:{prompt:'A clean studio product image',model:'qwen-quality',request_key:crypto.randomUUID()}},response);
 assert.equal(response.code,202);assert.equal(response.body.sampling_profile,'qwen-full-50');assert.equal(response.body.width,1328);assert.equal(response.body.height,1328);assert.equal(submitted['17'].inputs.steps,50);
});

test('a missing computational node blocks submission even when the model weight exists',async()=>{
 let submitted=false;const c=createGenerationController({db:{query:async()=>[[]]},client:{get:async url=>{const type=url.split('/').pop();return {data:{[type]:type==='KSampler'?undefined:schemas[type]}}},post:async()=>{submitted=true;}}}),response=res();
 await c.start({user:{id:9},body:{prompt:'A product photograph',model:'z-image',request_key:crypto.randomUUID()}},response);assert.equal(response.code,400);assert.equal(submitted,false);
});
