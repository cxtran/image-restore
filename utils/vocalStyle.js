const choices = {
  vocal_range: { auto:'Automatic', low_male:'Low male vocals', high_male:'High male vocals', low_female:'Low female vocals', high_female:'High female vocals', neutral:'Androgynous vocals' },
  vocal_tone: { auto:'Automatic', warm:'Warm, rounded vocal tone', airy:'Airy, soft vocal tone', clear:'Clear, bright vocal tone', husky:'Slightly husky vocal tone', rich:'Rich, resonant vocal tone' },
  vocal_delivery: { auto:'Automatic', gentle:'Gentle, intimate vocal delivery', expressive:'Expressive, emotional vocal delivery', powerful:'Powerful, confident vocal delivery', conversational:'Natural, conversational vocal delivery' }
};
function validateVocalStyle(body) {
  if (body.kind !== 'song') return {};
  const result = {};
  for (const [field, options] of Object.entries(choices)) {
    const value = body[field] ?? 'auto';
    if (typeof value !== 'string' || !Object.hasOwn(options,value)) throw Object.assign(new Error('Choose a supported vocal range, tone and delivery.'), {status:400});
    if (value !== 'auto') result[field] = value;
  }
  return result;
}
function vocalInstructions(settings) {
  if (settings.kind !== 'song') return '';
  return Object.entries(choices).filter(([field])=>settings[field] && settings[field] !== 'auto').map(([field,options])=>options[settings[field]]).filter(Boolean).join(', ');
}
module.exports = {choices,validateVocalStyle,vocalInstructions};
