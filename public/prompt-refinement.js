(function (root) {
  'use strict';
  function improvePrompt(value) {
    const original = String(value || '').trim();
    if (!original || original.length > 2000) throw new Error('Enter a prompt between 1 and 2,000 characters.');
    const additions = [];
    const stylized = /\b(cartoon|anime|illustration|painting|watercolou?r|sketch|pixel art|abstract|stylized|3d render)\b/i.test(original);
    if (!/\b(composition|framing|close[ -]?up|wide[ -]?(?:shot|angle)|full[ -]?body|rule of thirds|cent(?:er|re)ed|symmetr|negative space|overhead|crop|silhouette)\b/i.test(original)) {
      additions.push('Use a clear focal point and intentional framing, keeping the requested subjects and their relationships easy to read.');
    }
    if (!/\b(light|lighting|lit|shadow|sun|sunset|sunrise|golden hour|neon|dark|night|flash|exposure|noir)\w*\b/i.test(original)) {
      additions.push('Keep lighting, shadows, and tonal transitions consistent with the described scene and visual style.');
    }
    if (!stylized && /\b(portrait|headshot|person|people|woman|man|girl|boy|couple|family)\b/i.test(original) && !/\b(skin|texture|facial|anatomy|proportions)\b/i.test(original)) {
      additions.push('Keep facial proportions believable and preserve natural skin texture and subtle detail.');
    } else if (/\b(product|bottle|jewel(?:ry|lery)|watch|cosmetic|packaging)\b/i.test(original) && !/\b(material|texture|reflection|surface)\w*\b/i.test(original)) {
      additions.push('Describe surfaces through accurate material texture, controlled reflections, and clearly defined edges.');
    } else if (/\b(landscape|mountain|forest|coast|lake|valley|cityscape)\b/i.test(original) && !/\b(depth|foreground|background|perspective|distance)\b/i.test(original)) {
      additions.push('Use coherent perspective and a clear sense of depth between near and distant elements.');
    } else if (!/\b(detail|texture|material|minimal|simple|blur|soft|dream|bokeh)\w*\b/i.test(original)) {
      additions.push('Use visual detail appropriate to the requested medium, with consistent textures and clean subject boundaries.');
    }
    let prompt = original;
    for (const addition of additions) {
      const separator = /[.!?。！？]$/.test(prompt) ? ' ' : '. ';
      if (prompt.length + separator.length + addition.length <= 2000) prompt += separator + addition;
    }
    const changed = prompt !== original;
    return { prompt, changed, reason: changed ? 'improved' : additions.length ? 'length_limit' : 'already_detailed' };
  }
  const variations = [
    'Give the requested subjects clear visual emphasis while retaining the specified framing and all scene details.',
    'Keep the scene visually coherent, with careful separation of overlapping forms and consistent perspective.',
    'Balance visual detail across the image so secondary elements support the requested main subject.',
    'Refine edges, shapes, and tonal transitions in a way that matches the requested medium and style.',
    'Keep spatial relationships readable and ensure every visible element follows the same visual treatment.',
    'Use deliberate visual hierarchy, with subtle supporting details that stay faithful to the brief.',
    'Preserve the described mood and make the requested colors and materials feel consistent throughout.',
    'Keep the overall image cohesive, preserving the requested atmosphere, subjects, and explicit constraints.'
  ];
  function regeneratePrompt(value, attempt = 0) {
    const original = String(value || '').trim();
    const refined = improvePrompt(original);
    const index = Math.abs(Math.trunc(Number(attempt) || 0)) % variations.length;
    // Always start from the user's brief, not the last generated suggestion.
    // Reserve room for a different direction before adding optional guidance.
    const direction = variations[index];
    const separator = /[.!?。！？]$/.test(original) ? ' ' : '. ';
    if (original.length + separator.length + direction.length > 2000) return { prompt:original, changed:false, reason:'length_limit' };
    const base = original + separator + direction;
    const extra = refined.prompt.slice(original.length).replace(/^[.\s]+/, '');
    const guidance = extra ? ` ${extra}` : '';
    const prompt = base.length + guidance.length <= 2000 ? base + guidance : base;
    return { prompt, changed:true, reason:'improved' };
  }
  function regenerateNegativePrompt(value, attempt = 0) {
    const original = String(value || '').trim();
    if (original.length > 2000) throw new Error('Negative prompts must be 2,000 characters or fewer.');
    const directions = [
      'unintended compression artifacts, corrupted textures, accidental duplicate elements',
      'unwanted image artifacts, broken edges, inconsistent perspective',
      'accidental visual glitches, unintended subject duplication, incoherent geometry',
      'corrupted fine detail, stray edge artifacts, unintended overlapping objects',
      'unwanted pixel blocks, inconsistent material rendering, accidental compositing seams',
      'unintended repeated patterns, broken object boundaries, corrupted image regions',
      'accidental distortions, inconsistent spatial relationships, unwanted rendering artifacts',
      'unintended visual clutter, corrupted surface detail, accidental duplicate outlines'
    ];
    const index = Math.abs(Math.trunc(Number(attempt) || 0)) % directions.length;
    const separator = original ? /[,;.!?]$/.test(original) ? ' ' : ', ' : '';
    const prompt = original + separator + directions[index];
    if (prompt.length > 2000) return { prompt:original, changed:false, reason:'length_limit' };
    return { prompt, changed:prompt !== original, reason:'improved' };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { improvePrompt, regeneratePrompt, regenerateNegativePrompt };
  else root.PromptRefinement = { improvePrompt, regeneratePrompt, regenerateNegativePrompt };
})(typeof window === 'undefined' ? globalThis : window);
