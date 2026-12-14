const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkflow, identityGuard } = require('../utils/comfyuiWorkflow');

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
    assert.ok((defaults['6'].inputs.text ?? defaults['6'].inputs.prompt).includes(identityGuard));
  });
}
