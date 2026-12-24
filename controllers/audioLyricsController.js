const { languages } = require('../utils/audioWorkflow');
function createAudioLyricsController(deps = {}) {
  const client = deps.client || require('../services/comfyTextClient').createComfyTextClient();
  const model = deps.model || 'qwen3.5_4b_bf16.safetensors';
  const busy = new Set();
  return async (req, res) => {
    const { prompt, language = 'en', seconds = 60 } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000 || !languages.includes(language) || !Number.isInteger(seconds) || seconds < 10 || seconds > 180) return res.status(400).json({ message: 'Describe the song, select a supported language and a duration from 10–180 seconds.' });
    if (busy.has(req.user.id)) return res.status(429).json({ message: 'Your lyrics are still being written. Please wait.' });
    busy.add(req.user.id);
    try {
      const result = await client.post('/api/chat', { model, stream: false, think: false,
        messages: [{ role: 'system', content: `Write original song lyrics only. Use language code ${language === 'unknown' ? 'en' : language}, with simple [Verse], [Chorus] and optional [Bridge] section labels. Fit approximately ${seconds} seconds of singing; use fewer lines for a short clip. Do not copy existing lyrics or imitate an identifiable artist. Return lyrics only, no commentary, notation, chords or markdown fences. Maximum 5,500 characters.` }, { role: 'user', content: prompt }], options: { temperature: 0.9, num_predict: 1800 } });
      const lyrics = result.data?.message?.content?.trim();
      if (!lyrics || lyrics.length > 6000) return res.status(502).json({ message: 'The text model returned empty or oversized lyrics. Please try again.' });
      return res.json({ lyrics });
    } catch (error) { return res.status(error.code === 'AI_QUEUE_BUSY' ? 429 : 503).json({ message:error.code === 'AI_QUEUE_BUSY' ? error.message : 'Lyrics writing is unavailable on the ComfyUI server. Your existing lyrics are unchanged.' }); }
    finally { busy.delete(req.user.id); }
  };
}
module.exports = { createAudioLyricsController };
