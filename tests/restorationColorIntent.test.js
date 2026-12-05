const test = require('node:test');
const assert = require('node:assert/strict');
const { requestsColorization } = require('../utils/restorationIntent');
const { resolveColorMode } = require('../utils/restorationColor');

test('punctuated color instructions enable colorization of monochrome input', async () => {
  for (const prompt of [
    'Restore this photo and add natural, realistic color. Use neutral daylight lighting and balanced brightness.',
    'Add natural, realistic colour.',
    'Add some natural, realistic colors.',
    'Add color to this photo.'
  ]) {
    assert.equal(requestsColorization(prompt), true, prompt);
    assert.equal(await resolveColorMode(null, prompt, false), 'colorize', prompt);
  }
  for (const prompt of [
    'Do not add natural, realistic color.',
    "Don't add natural, realistic colour.",
    'Without natural, realistic color.',
    'Restore this photo.',
    'Preserve original colors.',
    'Make this photo look modern.'
  ]) {
    assert.equal(requestsColorization(prompt), false, prompt);
    assert.equal(await resolveColorMode(null, prompt, false), 'monochrome', prompt);
  }
});
