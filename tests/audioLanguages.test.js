const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { audioLanguages } = require('../utils/audioLanguages');
const { languages } = require('../utils/audioWorkflow');
const { createAudioLyricsController } = require('../controllers/audioLyricsController');

test('every displayed vocal language has an explicit lyrics instruction and native writing system', async () => {
  const html = fs.readFileSync(require.resolve('../public/audio.html'), 'utf8');
  const select = html.match(/<select id="audioLanguage">([\s\S]*?)<\/select>/)[1];
  const options = [...select.matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(options, languages);
  for (const language of languages) {
    let sent;
    const handler = createAudioLyricsController({ client: { post: async (_url, body) => {
      sent = body; return { data: { message: { content: 'Mocked original lyrics' } } };
    } } });
    const res = { status(code) { throw Error(`Unexpected status ${code}`); }, json() {} };
    await handler({ user: { id: 1 }, body: { prompt: 'A hopeful sunrise', language, seconds: 240 } }, res);
    const target = audioLanguages[language === 'unknown' ? 'en' : language];
    assert.ok(sent.messages[0].content.includes(target.name));
    assert.ok(sent.messages[0].content.includes(target.writing));
    assert.match(sent.messages[0].content, /must not override this selected language/);
  }
});
