// Opt-in live text-model audit. Generates lyrics only; no music jobs are submitted.
const fs = require('fs/promises');
const { createAudioLyricsController } = require('../controllers/audioLyricsController');
const { audioLanguages } = require('../utils/audioLanguages');
(async () => {
  const handler = createAudioLyricsController();
  const results = [];
  for (const language of [...Object.keys(audioLanguages), 'unknown']) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ user: { id: 'language-audit' }, body: { language, seconds: 10,
      prompt: 'Write four short original lines about watching the sunrise after rain. Gentle, hopeful mood.' } }, res);
    results.push({ language, status: res.code, ...res.body });
    console.log(JSON.stringify(results[results.length - 1]));
    await fs.mkdir('data', { recursive: true });
    await fs.writeFile('data/lyrics-language-audit.json', JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2));
    if (res.code !== 200) throw new Error(`Audit stopped: ${language} returned ${res.code}.`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
