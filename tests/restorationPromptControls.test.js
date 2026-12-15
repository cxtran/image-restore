const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkflow, identityGuard, editingGuard } = require('../utils/comfyuiWorkflow');

for (const model of ['klein', 'qwen']) {
  test(`${model}: user negative prompt reaches both conditioning and guidance-one instructions`, () => {
    const graph = buildWorkflow('source.png', { model, prompt: 'Repair the scan.', negativePrompt: 'blur, text overlays', useGuidance: false });
    const positive = graph['6'].inputs.text ?? graph['6'].inputs.prompt;
    const negative = graph['7'].inputs.text ?? graph['7'].inputs.prompt;
    assert.match(positive, /Repair the scan/);
    assert.match(positive, /User negative prompt.*blur, text overlays/);
    assert.equal(negative, 'blur, text overlays');
    assert.ok(!positive.includes(identityGuard));
    const defaults = buildWorkflow('source.png', { model });
    assert.equal((defaults['6'].inputs.text ?? defaults['6'].inputs.prompt).includes(identityGuard),model==='qwen');
  });
}

for (const model of ['klein', 'qwen']) {
  test(`${model}: explicit edits override preservation defaults without changing sampler settings`, () => {
    const graph = buildWorkflow('source.png', {model, prompt:'Change the jacket to blue.', userEdits:true});
    const text = graph['6'].inputs.text ?? graph['6'].inputs.prompt;
    assert.match(text, /Change the jacket to blue/);
    assert.equal(text.endsWith(editingGuard),model==='qwen');
    assert.ok(!text.includes(identityGuard));
    assert.equal(model === 'klein' ? graph['14'].inputs.cfg : graph['12'].inputs.cfg, 1);
  });
}
