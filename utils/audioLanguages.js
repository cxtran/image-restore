// Names and writing systems make the lyrics instruction explicit for the text model.
const audioLanguages = Object.freeze({
  en: { name: 'English', writing: 'Latin script' },
  vi: { name: 'Vietnamese', writing: 'Vietnamese script with correct diacritics; do not omit tone marks' },
  es: { name: 'Spanish', writing: 'Latin script with correct accents' },
  fr: { name: 'French', writing: 'Latin script with correct accents' },
  de: { name: 'German', writing: 'Latin script with correct umlauts and spelling' },
  it: { name: 'Italian', writing: 'Latin script with correct accents' },
  pt: { name: 'Portuguese', writing: 'Latin script with correct accents' },
  ja: { name: 'Japanese', writing: 'natural Japanese using kanji and kana, not romaji' },
  ko: { name: 'Korean', writing: 'Hangul, not romanized Korean' },
  zh: { name: 'Mandarin Chinese', writing: 'Chinese characters, not pinyin' },
  hi: { name: 'Hindi', writing: 'Devanagari, not romanized Hindi' },
  ar: { name: 'Arabic', writing: 'Arabic script, not romanized Arabic' }
});
module.exports = { audioLanguages };
