(function (root) {
  'use strict';
  function estimate(lyrics, bpm = 120, language = 'en') {
    const tempo = Number(bpm);
    if (!Number.isFinite(tempo) || tempo < 40 || tempo > 240) return null;
    const lines = String(lyrics || '').split(/\r?\n/);
    let beats = 0, sungLines = 0, repeat = 1;
    for (const raw of lines) {
      const line = raw.trim();
      if (/^\[[^\]]+\]$/.test(line)) {
        const times = line.match(/(?:x|×|repeat\s*)(\d+)/i);
        repeat = times ? Math.max(1, Number(times[1])) : 1;
        continue;
      }
      const text = line.replace(/\[[^\]]*\]/g, '').replace(/[^\p{L}\p{M}\s'-]/gu, ' ').trim();
      if (!text) continue;
      const words = text.split(/\s+/);
      let units;
      if (['zh','ja','ko'].includes(language)) {
        units = [...text.replace(/[\s'-]/g, '')].length * (language === 'ja' ? 1.5 : 1);
      } else if (language === 'vi') units = words.length;
      else if (['hi','ar'].includes(language)) units = words.reduce((sum, word) => sum + Math.max(1, [...word].length / 2), 0);
      else units = words.reduce((sum, word) => sum + Math.max(1, (word.normalize('NFD').replace(/\p{M}/gu, '').match(/[aeiouy]+/gi) || []).length), 0);
      // Allow two bars per line, slower phrasing, breathing, and instrumental space.
      beats += Math.max(8, units * 1.25) * repeat;
      sungLines += repeat;
    }
    if (!sungLines) return null;
    return Math.max(30, Math.ceil(((beats * 1.2 + 32) * 60 / tempo + 12) / 5) * 5);
  }
  const api = { estimate };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhotokiaAudioDuration = api;
})(typeof window === 'object' ? window : globalThis);
