const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkflow } = require('../utils/comfyuiWorkflow');
const lotus = require('../utils/lotusComfyuiWorkflow');
test('imported restoration preset uses the frozen Lotus workflow for both models and current remains the default', () => {
  for (const model of ['klein', 'qwen']) {
    const options = { model, prompt: 'Restore photographic damage.', negativePrompt: 'blur', seed: 712, megapixels: 0.75 };
    assert.deepEqual(buildWorkflow('source.png', options), buildWorkflow('source.png', { ...options, preset: 'current' }));
    assert.deepEqual(buildWorkflow('source.png', { ...options, preset: 'lotus' }), lotus.buildWorkflow('source.png', options));
    const imported = buildWorkflow('source.png', { ...options, preset: 'lotus' });
    assert.match(imported['6'].inputs.text || imported['6'].inputs.prompt, /Identity preservation/);
    if (model === 'qwen') assert.equal(imported['7'].inputs.prompt, '');
    else assert.equal(imported['7'].class_type, 'ConditioningZeroOut');
  }
});
