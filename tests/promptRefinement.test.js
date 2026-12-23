const test = require('node:test');
const assert = require('node:assert/strict');
const { improvePrompt, regeneratePrompt, regenerateNegativePrompt } = require('../public/prompt-refinement');

test('refinement preserves the request and tailors details to its subject', () => {
  const original = 'Portrait of a woman wearing a blue coat, no jewelry';
  const result = improvePrompt(original);
  assert.ok(result.changed);
  assert.ok(result.prompt.startsWith(original));
  assert.match(result.prompt, /natural skin texture/);
  assert.match(improvePrompt('A glass product bottle').prompt, /controlled reflections/);
  assert.match(improvePrompt('A mountain lake').prompt, /sense of depth/);
});

test('explicit style and lighting avoid conflicting photographic guidance', () => {
  const result = improvePrompt('Anime portrait of a woman, flat shading, neon lighting, centered composition');
  assert.doesNotMatch(result.prompt, /natural skin|believable|tonal transitions|intentional framing/);
  assert.ok(result.prompt.startsWith('Anime portrait'));
});

test('refinement respects the length limit without truncating the original', () => {
  const original = 'x'.repeat(1999);
  assert.deepEqual(improvePrompt(original), { prompt:original, changed:false, reason:'length_limit' });
  assert.throws(() => improvePrompt(''), /Enter a prompt/);
  assert.throws(() => improvePrompt('x'.repeat(2001)), /Enter a prompt/);
});

test('a detailed prompt is distinguished from one at the length limit', () => {
  const original = 'A centered portrait with natural skin texture and soft lighting.';
  assert.deepEqual(improvePrompt(original), { prompt:original, changed:false, reason:'already_detailed' });
});

test('regeneration varies detailed prompts without accumulating previous suggestions', () => {
  const original = 'A centered portrait with natural skin texture and soft lighting.';
  const suggestions = Array.from({ length:8 }, (_, index) => regeneratePrompt(original, index).prompt);
  assert.equal(new Set(suggestions).size, 8);
  for (const prompt of suggestions) {
    assert.ok(prompt.startsWith(original));
    assert.ok(prompt.length <= 2000);
    assert.doesNotMatch(prompt, /\.\./);
  }
  assert.ok(regeneratePrompt(original, 1000).changed);
  assert.equal(regeneratePrompt('x'.repeat(1999), 0).reason, 'length_limit');
});

test('negative regeneration preserves exclusions and supports empty and long prompts', () => {
  const original = 'text, watermarks, oversaturated colors';
  const variations = Array.from({length:8}, (_, index) => regenerateNegativePrompt(original, index).prompt);
  assert.equal(new Set(variations).size, 8);
  for (const prompt of variations) { assert.ok(prompt.startsWith(original)); assert.ok(prompt.length <= 2000); }
  assert.ok(regenerateNegativePrompt('').changed);
  assert.equal(regenerateNegativePrompt('x'.repeat(2000)).reason, 'length_limit');
  assert.throws(() => regenerateNegativePrompt('x'.repeat(2001)), /2,000/);
});
