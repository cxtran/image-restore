const test = require('node:test');
const assert = require('node:assert/strict');
const { basicRequest } = require('../utils/enhancementMode');
test('Basic excludes Advanced sizing, face repair, filters and AI edits at the server boundary',()=>{
  const advanced = { backend:'jetson', target_width:4000, resize_enabled:true, face_strength:1, deblur_strength:1, repair_mask:'mask', post_filter:'bilateral', cv_denoise_h:15, cv_auto:true, cv_auto_strength:0.2 };
  const standard=basicRequest({...advanced,enhancement_mode:'basic'});
  assert.deepEqual(Object.keys(standard).sort(),['backend','action','cv_auto','cv_auto_strength','format','cv_sharpen'].sort());
  const ai=basicRequest({...advanced,backend:'comfyui',enhancement_mode:'basic',ai_model:'qwen',ai_prompt:'change face',ai_output_size:1536,ai_allow_composition:true});
  assert.equal(ai.ai_model,'qwen');assert.equal(ai.ai_prompt,undefined);assert.equal(ai.ai_output_size,undefined);assert.equal(ai.ai_allow_composition,undefined);assert.equal(ai.ai_reduce_wrinkles,false);
  assert.equal(basicRequest(advanced),advanced);
});
