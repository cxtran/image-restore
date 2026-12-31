const crypto = require('crypto');
const fail = message => Object.assign(new Error(message), { status: 422 });
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const text = (value, limit = 2000) => {
  if (typeof value !== 'string' || value.length > limit) throw fail(`Text must be within ${limit} characters.`);
  return value.normalize('NFC').trim();
};
const number = (value, min, max) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw fail('A setting is outside its supported range.');
  return value;
};
const choice = (value, values) => { if (!values.includes(value)) throw fail('Choose a supported setting.'); return value; };
function emptyProject(name) {
  return { name: text(name, 120) || 'Untitled music video', description: '', direction: '', soundtrack: null, vocals: null, instrumental: null,
    characters: [], scenes: [], lyrics: [], sections: [], timeline: [], settings: { fps: 24, ratio: '16:9', height: 720, subtitles: false } };
}
const optionalId = value => { if (value === null || value === '') return null; if (!uuid(value)) throw fail('Invalid asset reference.'); return value; };
function validateProject(input, duration = 600) {
  if (!input || typeof input !== 'object') throw fail('Project data is required.');
  const p = emptyProject(input.name);
  p.description = text(input.description ?? '', 4000); p.direction = text(input.direction ?? '', 4000);
  for (const slot of ['soundtrack', 'vocals', 'instrumental']) p[slot] = optionalId(input[slot] ?? null);
  function items(key, limit, map) {
    if (!Array.isArray(input[key]) || input[key].length > limit) throw fail(`Too many or invalid ${key}.`);
    const result = input[key].map(map);
    if (result.some(v => v.id) && new Set(result.map(v => v.id)).size !== result.length) throw fail(`Duplicate ${key} IDs.`);
    return result;
  }
  p.characters = items('characters', 30, c => {
    if (!uuid(c.id) || !Array.isArray(c.references) || c.references.length > 12) throw fail('Invalid character.');
    return { id: c.id, name: text(c.name, 80), description: text(c.description ?? ''), identity: text(c.identity ?? ''), clothing: text(c.clothing ?? ''),
      prompt: text(c.prompt ?? ''), negative: text(c.negative ?? ''), references: c.references.map(optionalId) };
  });
  p.scenes = items('scenes', 300, s => {
    if (!uuid(s.id)) throw fail('Invalid scene ID.');
    const start = number(s.start, 0, duration), end = number(s.end, 0, duration);
    if (end <= start) throw fail('Scene end must follow its start.');
    const character = optionalId(s.character ?? null);
    if (character && !p.characters.some(c => c.id === character)) throw fail('Choose a character in this project.');
    return { id: s.id, name: text(s.name ?? 'Scene', 120), start, end, type: choice(s.type, ['singing', 'cinematic', 'scenery', 'draft']),
      character, reference: optionalId(s.reference ?? null), prompt: text(s.prompt ?? ''), negative: text(s.negative ?? ''),
      camera: text(s.camera ?? 'Static camera', 120), lighting: text(s.lighting ?? '', 160), emotion: text(s.emotion ?? '', 160),
      location: text(s.location ?? '', 200), image_prompt: text(s.image_prompt ?? ''), quality: choice(s.quality ?? 'standard', ['draft','standard','cinematic']),
      transition: choice(s.transition ?? 'cut', ['cut', 'dissolve', 'black', 'white', 'blur']), selected_job: optionalId(s.selected_job ?? null) };
  });
  p.lyrics = items('lyrics', 1200, l => {
    const start = number(l.start, 0, duration), end = number(l.end, 0, duration);
    if (end <= start) throw fail('Check lyric timestamps.');
    return { start, end, text: text(l.text, 1000) };
  });
  p.sections = items('sections', 100, s => {
    const start = number(s.start, 0, duration), end = number(s.end, 0, duration);
    if (end <= start) throw fail('Check musical section timestamps.');
    return { start, end, name: text(s.name, 120) };
  });
  p.timeline = items('timeline', 600, c => {
    if (!uuid(c.id) || !uuid(c.job)) throw fail('Choose a generated clip.');
    return { id: c.id, job: c.job, start: number(c.start, 0, duration), in: number(c.in ?? 0, 0, 600), duration: number(c.duration, .04, duration),
      track: choice(c.track ?? 'video', ['video','overlay']), transition: choice(c.transition ?? 'cut', ['cut','dissolve','black','white','blur']) };
  });
  const s = input.settings || p.settings;
  p.settings = { fps: choice(s.fps, [16,24,25,30]), ratio: choice(s.ratio, ['16:9','9:16','1:1','4:5','21:9']), height: choice(s.height, [720,1080,1440,2160]), subtitles: s.subtitles === true };
  return p;
}
function parseLyrics(raw, duration, format = 'lrc') {
  raw = text(raw.replace(/^\uFEFF/, ''), 100000).replace(/\r/g, '');
  const stamp = v => v.split(':').reduce((n, s) => n * 60 + Number(s.replace(',', '.')), 0);
  const cues = [];
  if (['srt','vtt'].includes(format)) {
    for (const block of raw.split(/\n\s*\n/)) {
      const lines = block.split('\n'), index = lines.findIndex(l => l.includes('-->'));
      if (index < 0) continue;
      const parts = lines[index].split(/\s+-->\s+/);
      cues.push({ start: stamp(parts[0].trim()), end: stamp(parts[1].trim().split(/\s/)[0]), text: lines.slice(index + 1).join('\n').replace(/<[^>]*>/g, '') });
    }
  } else if (format === 'lrc') {
    for (const line of raw.split('\n')) {
      const words = line.replace(/\[\d+:\d+(?:\.\d+)?\]/g, '').trim();
      for (const match of line.matchAll(/\[(\d+:\d+(?:\.\d+)?)\]/g)) if (words) cues.push({ start: stamp(match[1]), text: words });
    }
    cues.sort((a,b) => a.start-b.start);
    cues.forEach((c,i) => { c.end = cues[i+1]?.start ?? duration; });
  } else throw fail('Add timestamps using LRC, SRT or VTT. Plain text can be entered manually with timings.');
  if (!cues.length || cues.length > 1200 || cues.some(c => !Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < 0 || c.end <= c.start || c.end > duration + .05 || !c.text || c.text.length > 1000)) throw fail('Check lyric timestamps against the song duration.');
  return cues.map(c => ({ ...c, end: Math.min(duration,c.end) }));
}
function planStoryboard(project, duration, mode = 'phrases') {
  number(duration, 1, 600);
  const boundaries = new Set([0, duration]);
  if (mode === 'phrases' && project.lyrics.length) for (const cue of project.lyrics) { boundaries.add(cue.start); boundaries.add(cue.end); }
  else for (let t = 0, i = 0; t < duration;) { t = Math.min(duration, t + [4, 3, 5, 4][i++ % 4]); boundaries.add(t); }
  const sorted = [...boundaries].filter(t => t >= 0 && t <= duration).sort((a,b) => a-b), scenes = [];
  for (let i=0;i<sorted.length-1;i++) {
    const gap = sorted[i+1]-sorted[i], count = Math.ceil(gap/5);
    for(let j=0;j<count;j++) {
      const start=sorted[i]+gap*j/count,end=sorted[i]+gap*(j+1)/count;
      if(end-start<.1) continue;
      const singing = !!project.characters.length && project.lyrics.some(c=>c.start<=start&&c.end>start);
      scenes.push({id:crypto.randomUUID(),name:`Scene ${scenes.length+1}`,start,end,type:singing?'singing':'scenery',character:singing?project.characters[0].id:null,
        reference:null,prompt:project.direction||'Photorealistic cinematic scenery, natural motion',negative:'',camera:'Slow push-in',quality:'standard',transition:'cut',selected_job:null});
    }
  }
  if(scenes.length>300) throw fail('The plan exceeds 300 scenes. Use longer lyric phrases.');
  return scenes;
}
function parseDirectorResult(raw,scenes) {
  let result;try {result=JSON.parse(String(raw).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim());}catch(_){throw fail('The director returned incomplete JSON. The current storyboard is unchanged.');}
  if(!Array.isArray(result.scenes)||result.scenes.length!==scenes.length)throw fail('The director did not return all requested scenes. The current storyboard is unchanged.');
  return scenes.map((s,i)=>{const r=result.scenes[i];if(r.index!==i+1)throw fail('The director changed the scene order. The current storyboard is unchanged.');
    return {...s,prompt:text(r.prompt),image_prompt:text(r.image_prompt??r.prompt),camera:text(r.camera,120),lighting:text(r.lighting,160),emotion:text(r.emotion,160),location:text(r.location,200)};
  });
}
module.exports = { uuid, fail, text, number, choice, emptyProject, validateProject, parseLyrics, planStoryboard, parseDirectorResult };
