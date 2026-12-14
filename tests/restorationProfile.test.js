const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveProfile, profileInstructions } = require('../utils/restorationProfile');

test('original-photo default uses available gender without age or custom appearance', () => {
  const profile = resolveProfile({}, { age: 89, gender: 'Male', birthPlace: 'Hue' });
  assert.deepEqual(profile, { mode: 'off', gender: 'Male' });
  assert.match(profileInstructions(profile), /User-provided subject gender: "Male"/);
  assert.doesNotMatch(profileInstructions(profile), /89|Hue/);
  assert.deepEqual(resolveProfile({}, { gender: '' }), { mode: 'off' });
  assert.equal(resolveProfile({ ai_profile_mode: 'override', ai_profile: { gender: '', age: '', birthPlace: '' } }, { gender: 'Female' }).gender, 'Female');
  assert.equal(profileInstructions({ mode: 'off', age: 89, appearance: 'beard' }), '');
});

test('confirmed appearance alone is valid context, stays scoped to custom mode and is bounded', () => {
  const body = { ai_profile_mode: 'override', ai_profile: { gender: '', age: '', birthPlace: '', appearance: '  Long chin beard.\nPlain headwear.  ' } };
  const profile = resolveProfile(body);
  assert.equal(profile.appearance, 'Long chin beard.\nPlain headwear.');
  assert.match(profileInstructions(profile), /"confirmedAppearance":"Long chin beard/);
  assert.doesNotMatch(profileInstructions({ ...profile, mode: 'memorial' }), /Long chin beard/);
  for (const appearance of [{}, 'x'.repeat(1001), '\0']) {
    assert.throws(() => resolveProfile({ ...body, ai_profile: { ...body.ai_profile, appearance } }), { status: 422 });
  }
  assert.equal(resolveProfile({ ...body, ai_profile: { gender: '', age: '', birthPlace: '' } }).appearance, '', 'Older saved profiles remain valid');
});
