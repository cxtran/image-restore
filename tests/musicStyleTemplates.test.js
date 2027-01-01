const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const { validate } = require('../controllers/audioController');
const { buildAudioWorkflow } = require('../utils/audioWorkflow');

test('Vietnamese bolero preset keeps slow tempo and rhythm detail through the audio workflow', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/music-templates.js'), 'utf8'), context);
  const templates = context.window.PhotokiaMusicTemplates;
  const bolero = templates.styles.find(style => style.id === 'bolero');
  assert.equal(bolero.bpm, 70);
  const settings = validate({kind:'song',prompt:templates.songPrompt(bolero),lyrics:'Original test lyrics',language:'vi',seconds:60,bpm:bolero.bpm,request_key:crypto.randomUUID()});
  assert.ok(settings.prompt.length <= 2000);
  const graph = buildAudioWorkflow({...settings,seed:1},crypto.randomUUID());
  assert.equal(graph['4'].inputs.bpm,70);
  assert.equal(graph['4'].inputs.timesignature,'4');
  assert.match(graph['4'].inputs.tags,/syncopated treble chord plucks/);
  assert.match(graph['4'].inputs.tags,/light cross-stick drums and soft maracas/);
  assert.match(graph['4'].inputs.tags,/without a big pop build/);
  assert.match(templates.arrangementPrompt(bolero),/original song's timing/);
});
