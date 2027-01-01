const musicSettings = require('../public/music-settings');
function readBrief(body = {}) {
  const structured = body.content !== undefined || body.style_prompt !== undefined || body.instrument_mode !== undefined || body.instruments !== undefined;
  if (!structured) return { prompt: typeof body.prompt === 'string' ? body.prompt.trim() : '', fields: {} };
  const content = body.content ?? (body.style_prompt===undefined&&typeof body.prompt==='string'?body.prompt:''), style = body.style_prompt ?? '';
  const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
  if (typeof content !== 'string' || typeof style !== 'string' || content.length > 2000 || style.length > 2000) invalid('Keep song content and musical style under 2,000 characters each.');
  const styleId = body.style_id ?? '';
  if (!['', 'custom', ...musicSettings.styleIds].includes(styleId)) invalid('Choose a supported style or Custom style.');
  const tempoMode = body.tempo_mode ?? 'auto', keyMode = body.key_mode ?? 'auto';
  if (![tempoMode, keyMode].every(mode => ['auto', 'manual'].includes(mode))) invalid('Choose automatic or manual tempo and key.');
  let equipment={};
  if(body.instrument_mode!==undefined||body.instruments!==undefined){
    try{equipment=require('../public/audio-instruments').normalize(body.instrument_mode,body.instruments);}
    catch(error){invalid(error.message);}
  }
  return {
    prompt: musicSettings.compose(style.trim(), content.trim(),equipment.instrument_mode,equipment.instruments),
    fields: { content: content.trim(), style_prompt: style.trim(), style_id: styleId, tempo_mode: tempoMode, key_mode: keyMode,...equipment },
    suggestion: musicSettings.suggest(styleId, style, content)
  };
}
module.exports = { readBrief };
