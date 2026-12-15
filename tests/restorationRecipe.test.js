const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const sharp = require('sharp');
const { createRestorationController } = require('../controllers/restorationController');
const { buildWorkflow } = require('../utils/comfyuiWorkflow');

for (const keepPreview of [false, true]) {
  test(`saved ${keepPreview ? 'preview' : 'final'} recipe survives session loss and replays private prompts, source and seed`, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'restore-recipe-'));
    t.after(() => fs.rm(root, { recursive:true, force:true, maxRetries:5, retryDelay:100 }));
    const uploads = path.join(root,'uploads'); await fs.mkdir(uploads);
    const bytes = await sharp({ create:{width:64,height:96,channels:3,background:'#ad947c'} }).png().toBuffer();
    const file = path.join(uploads,'source.png'); await fs.writeFile(file,bytes);
    let current = '/uploads/source.png', saved, lastSettings;
    const db = { query: async (sql,args) => {
      if (sql.includes('JOIN images')) return [args[0] === 7 && args[1] === 42 && args[2] === 2 && saved ? [{version_num:2,operations_json:JSON.stringify(saved)}] : []];
      if (sql.includes('AS count')) return [[{count:1}]];
      if (sql.startsWith('SELECT original_path')) return [args[0] === 7 && args[1] === 42 ? [{photo:'/uploads/source.png', current_path:current}] : []];
      return [[]];
    } };
    const generation = {positive_prompt:'Exact recorded restoration instructions.',negative_prompt:'blur, watermarks',workflow:{sampler:{steps:4,cfg:1}}};
    const comfy = {
      available:async()=>true,
      start:async (_input,settings)=>{lastSettings=settings;return {id:crypto.randomUUID(),remote:{generation}};},
      status:async()=>({state:'done',progress:100}),
      download:async()=>({status:200,data:Readable.from(bytes)}),
      cleanup:async()=>{}, cancel:async()=>{}
    };
    const deps = {db,uploads,comfy,historyRoot:path.join(root,'history'),originals:{preserve:async()=>{},remove:async()=>{}},
      persistVersion:async(name,imageId,userId,sourcePhoto,settings)=>{
        assert.equal(imageId,7); assert.equal(userId,42);
        saved=JSON.parse(JSON.stringify({...settings,source_photo:sourcePhoto})); current=`/uploads/${name}`;
        return [{affectedRows:1}];
      }};
    let controller = createRestorationController(deps);
    assert.equal(controller.history,undefined);
    assert.equal(controller.historyImage,undefined);
    assert.equal(controller.restoreVersion,undefined);
    async function call(action,body={},user=42,versionNum) {
      const req={user:{id:user},params:{id:'7',versionNum},body};
      const res={statusCode:200,set(){return this;},status(code){this.statusCode=code;return this;},json(data){this.body=data;return this;}};
      await controller[action](req,res); return res;
    }
    const settings={backend:'comfyui',ai_model:'klein',ai_quality:'high',ai_output_size:1536,ai_seed:876543,
      ai_prompt:'Restore natural detail.',ai_negative_prompt:'blur, watermarks',ai_use_guidance:false,
      ai_color_mode:'color',ai_aspect_ratio:'4:5',ai_allow_composition:true,ai_reduce_wrinkles:false};
    const preview=await call('start',{...settings,mode:'preview',batch_count:5,batch_index:3});
    assert.equal(preview.statusCode,200);
    assert.equal((await call('finalize',{jobId:preview.body.jobId})).statusCode,200);
    let jobId=preview.body.jobId;
    if (!keepPreview) {
      const full=await call('render',{jobId}); assert.equal(full.statusCode,200); jobId=full.body.jobId;
      assert.equal((await call('finalize',{jobId})).statusCode,200);
    }
    assert.equal((await call('commit',{jobId,keep_preview:keepPreview})).statusCode,200);
    assert.ok(!(await fs.readdir(deps.historyRoot)).includes('42'),'Saving a library version must not create a separate history archive');
    assert.equal(saved.ai_prompt,settings.ai_prompt); assert.equal(saved.ai_negative_prompt,settings.ai_negative_prompt);
    assert.equal(saved.ai_seed,876543); assert.equal(saved.ai_aspect_ratio,'4:5');
    assert.equal(saved.generation_recipe.seed,876543); assert.equal(saved.generation_recipe.batch_count,5);
    assert.equal(saved.generation_recipe.selected_index,3);
    assert.equal(saved.generation_recipe.save_mode,keepPreview?'preview':'final');
    assert.equal(saved.generation_recipe.generation.positive_prompt,generation.positive_prompt);
    assert.deepEqual(saved.generation_recipe.generation.workflow,generation.workflow);
    // No prior jobs or session files are needed to load a durable database recipe.
    controller=createRestorationController({...deps,historyRoot:path.join(root,'fresh-history')});
    const loaded=await call('savedSettings',{},42,'2'); assert.equal(loaded.statusCode,200);
    assert.equal(loaded.body.source_photo,'source.png'); assert.equal(loaded.body.settings.ai_seed,876543);
    assert.equal((await call('savedSettings',{},99,'2')).statusCode,404);
    assert.equal((await call('start',{saved_version:2,mode:'preview'},99)).statusCode,404);
    const replay=await call('start',{saved_version:2,mode:'preview',ai_prompt:'Do not use this tampered prompt',ai_seed:1});
    assert.equal(replay.statusCode,200); assert.equal(lastSettings.ai_seed,876543);
    assert.equal(lastSettings.ai_prompt,settings.ai_prompt);
    assert.equal(lastSettings._effective_positive_prompt,generation.positive_prompt);
    const graph=buildWorkflow('new-upload.png',{effectivePrompt:lastSettings._effective_positive_prompt,negativePrompt:lastSettings.ai_negative_prompt});
    assert.equal(graph['6'].inputs.text,generation.positive_prompt);
    await fs.writeFile(file,await sharp(bytes).modulate({brightness:1.1}).png().toBuffer());
    assert.equal((await call('start',{saved_version:2,mode:'preview',request_key:'changed-source'})).statusCode,409);
  });
}
