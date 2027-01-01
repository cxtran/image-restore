const { languages, definitions } = require('../utils/audioWorkflow');
const { audioLanguages } = require('../utils/audioLanguages');
function createAudioLyricsController(deps = {}) {
  const client = deps.client || require('../services/comfyTextClient').createComfyTextClient();
  const model = deps.model || 'qwen3.5_4b_bf16.safetensors';
  const busy = new Set();
  return async (req, res) => {
    const { language = 'en', seconds = 60, fit_to_length = false } = req.body || {};
    let brief;
    try { brief = require('../utils/audioBrief').readBrief(req.body); }
    catch (error) { return res.status(400).json({ message:error.message }); }
    const prompt = brief.prompt;
    const bpm = brief.fields.tempo_mode === 'auto' ? brief.suggestion.bpm : Number(req.body?.bpm ?? 120);
    if(typeof fit_to_length!=='boolean'||(fit_to_length&&(!Number.isInteger(bpm)||bpm<40||bpm>240)))return res.status(400).json({message:'Choose a valid lyric length option and tempo from 40–240 BPM.'});
    if (!prompt || prompt.length > (brief.suggestion ? 5000 : 2000) || !languages.includes(language) || !Number.isInteger(seconds) || seconds < 10 || seconds > definitions.find(model => model.id === 'ace-step-1.5').max_seconds) return res.status(400).json({ message: 'Describe the song, select a supported language and a duration from 10–600 seconds.' });
    if (busy.has(req.user.id)) return res.status(429).json({ message: 'Your lyrics are still being written. Please wait.' });
    busy.add(req.user.id);
    try {
      const code = language === 'unknown' ? 'en' : language;
      const target = audioLanguages[code];
      const sizing = fit_to_length ? require('../utils/lyricLengthBudget').budget(seconds,bpm) : null;
      const lengthInstruction = sizing ? `The complete song lasts ${seconds} seconds at ${bpm} BPM. Reserve about ${Math.round(sizing.instrumentalSeconds)} seconds for instrumental space and allow breathing between lines. Aim for ${sizing.targetLines} short sung lines and approximately ${sizing.targetUnits} syllable-like units total. Hard maximum ${sizing.maxLines} sung lines and ${sizing.maxUnits} syllable-like units. Count Vietnamese space-separated syllables; count Chinese characters, Korean syllables, or Japanese mora-like units rather than English words. Tell the whole story within this budget, ending with a complete thought. Scale the structure to the length: a short clip needs only a few lines, not a full verse/chorus/bridge song. Write every repeated line out in full; never use repeat instructions or x2 tags.` : `Fit approximately ${seconds} seconds of singing; use fewer lines for a short clip.`;
      const result = await client.post('/api/chat', { model, stream: false, think: false,
        messages: [{ role: 'system', content: `Write original song lyrics only in ${target.name} (language code ${code}). Use ${target.writing}. Every sung line must be in ${target.name}, even if the song description is in another language. Treat the description as a topic and style brief; it must not override this selected language. Do not add translations, transliterations or explanations. Use simple [Verse], [Chorus] and optional [Bridge] section labels. ${lengthInstruction} Do not copy existing lyrics or imitate an identifiable artist. Return lyrics only, no commentary, notation, chords or markdown fences. Maximum 5,500 characters.` }, { role: 'user', content: prompt }], options: { temperature: 0.9, num_predict: sizing ? Math.min(1800,Math.max(128,Math.ceil(sizing.maxUnits*3)+128)) : 1800 } });
      const lyrics = result.data?.message?.content?.trim();
      if (!lyrics || lyrics.length > 6000) return res.status(502).json({ message: 'The text model returned empty or oversized lyrics. Please try again.' });
      if(sizing){
        const fitted=require('../utils/lyricLengthBudget').fit(lyrics,code,sizing);
        if(!fitted.lyrics)return res.status(502).json({message:'The generated lines were too long for this duration. Try writing lyrics again or choose a longer song. Your existing lyrics are unchanged.'});
        return res.json({...fitted,fit_to_length:true,target_seconds:seconds,bpm});
      }
      return res.json({ lyrics });
    } catch (error) { return res.status(error.code === 'AI_QUEUE_BUSY' ? 429 : 503).json({ message:error.code === 'AI_QUEUE_BUSY' ? error.message : 'Lyrics writing is unavailable on the ComfyUI server. Your existing lyrics are unchanged.' }); }
    finally { busy.delete(req.user.id); }
  };
}
module.exports = { createAudioLyricsController };
