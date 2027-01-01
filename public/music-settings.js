(function(root) {
  'use strict';
  // Starting points, not a claim that a genre or subject has one correct key.
  const profiles = {
    'vietnamese-poetic-acoustic':[72,60,90,'A minor'], 'french-pop':[94,76,112,'A minor'],
    chanson:[78,60,96,'A minor'], 'latin-pop':[100,88,120,'C major'],
    'bossa-nova':[80,64,100,'C major'], salsa:[170,140,200,'C major'],
    bachata:[120,100,140,'A minor'], reggaeton:[92,80,108,'A minor'],
    rnb:[82,64,104,'A minor'], soul:[90,70,112,'C major'], country:[96,72,124,'G major'],
    reggae:[76,60,96,'C major'], disco:[116,104,128,'C major'], classical:[80,60,110,'C major'],
    pop:[110,88,130,'C major'], ballad:[72,60,88,'A minor'], acoustic:[84,64,108,'C major'],
    jazz:[90,65,120,'C major'], rock:[120,96,150,'E minor'], electronic:[120,90,145,'A minor'],
    bolero:[70,60,80,'A minor'], cinematic:[76,60,100,'D minor'], lofi:[75,60,90,'C major']
  };
  function compose(style, content, instrumentMode='style', instruments=[]) {
    const equipment=typeof module==='object'&&module.exports?require('./audio-instruments'):root.PhotokiaAudioInstruments;
    return [style && `Musical style: ${style.trim()}`, content && `Song content: ${content.trim()}`,equipment?.instruction(instrumentMode,instruments)].filter(Boolean).join('\n\n');
  }
  function suggest(styleId, style, content) {
    const original=String(content||'').toLowerCase();
    const text=original.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d');
    const description=String(style||'').toLowerCase();
    const profile=profiles[styleId] || (/bolero/i.test(description)?profiles.bolero:/ballad|gentle|slow/i.test(description)?profiles.ballad:/dance|energetic|fast/i.test(description)?profiles.disco:[100,60,140,'C major']);
    const sad=/\b(sad|grief|loss|heartbreak|melanchol\w*|lonely|buon|co don|chia ly|chia tay|noi nho|mat mat|triste\w*|chagrin|deuil|solitude|soledad|traurig\w*|verlust|einsam\w*|solitudine|saudade)\b/.test(text)||/悲伤|悲傷|失恋|失戀|离别|離別|孤独|孤獨|悲し|寂し|슬픔|이별|외로움|दुख|विरह|उदास|حزن|حزين|فراق/.test(original);
    const bright=/\b(joy\w*|happy|celebrat\w*|hope\w*|wedding|vui|hanh phuc|hy vong|hi vong|dam cuoi|heureu\w*|espoir|mariage|alegr\w*|feliz|esperanza|boda|freude|hoffnung|hochzeit|felice|speranza|casamento)\b/.test(text)||/快乐|快樂|幸福|希望|婚礼|婚禮|喜び|結婚|행복|희망|결혼|खुशी|आशा|शादी|فرح|سعيد|أمل|زفاف/.test(original);
    const energetic=/\b(energetic|party|dance|exciting|soi dong|nhay|tung bung|danse|fiesta|baile|tanz|festa|danca)\b/.test(text)||/舞蹈|跳舞|ダンス|춤|नृत्य|رقص/.test(original);
    const gentle=/\b(quiet|gentle|lullaby|calm\w*|tender|nhe nhang|ru ngu|em diu|douce\w*|berceuse|suave|nana|sanft|wiegenlied|dolce|ninna)\b/.test(text)||/温柔|溫柔|摇篮|搖籃|優しい|子守唄|부드러운|자장가|लोरी|هادئ/.test(original);
    let bpm=profile[0]+(energetic?8:gentle?-6:0);
    bpm=Math.max(profile[1],Math.min(profile[2],bpm));
    const explicitBpm=(String(content||'')+' '+description).match(/\b(\d{2,3})\s*bpm\b/i);
    if(explicitBpm)bpm=Math.max(40,Math.min(240,Number(explicitBpm[1])));
    let key=sad?'A minor':bright?'C major':profile[3];
    const explicitKey=(String(content||'')+' '+description).match(/\b([A-G])\s+(major|minor)\b/i);
    if(explicitKey)key=explicitKey[1].toUpperCase()+' '+explicitKey[2].toLowerCase();
    return {bpm,key};
  }
  const api={compose,suggest,styleIds:Object.keys(profiles)};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PhotokiaMusicSettings=api;
})(typeof window==='object'?window:globalThis);
