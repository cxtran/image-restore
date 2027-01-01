function units(text, language) {
  const clean=String(text).replace(/\[[^\]]*\]/g,'').replace(/[^\p{L}\p{M}\s'-]/gu,' ').trim();
  if(!clean)return 0;
  const words=clean.split(/\s+/);
  if(['zh','ja','ko'].includes(language))return [...clean.replace(/[\s'-]/g,'')].length*(language==='ja'?1.5:1);
  if(language==='vi')return words.length;
  if(['hi','ar'].includes(language))return words.reduce((sum,word)=>sum+Math.max(1,[...word].length/2),0);
  return words.reduce((sum,word)=>sum+Math.max(1,(word.normalize('NFD').replace(/\p{M}/gu,'').match(/[aeiouy]+/gi)||[]).length),0);
}
function budget(seconds,bpm) {
  const instrumentalSeconds=Math.min(20,seconds*.2);
  const availableBeats=(seconds-instrumentalSeconds)*bpm/60/1.2;
  const minimumLineBeats=seconds<30?4:8;
  const maxUnits=Math.max(1,Math.floor(availableBeats/1.25));
  const maxLines=Math.max(1,Math.floor(availableBeats/minimumLineBeats));
  return {seconds,bpm,instrumentalSeconds,availableBeats,minimumLineBeats,maxUnits,maxLines,targetUnits:Math.max(1,Math.floor(maxUnits*.85)),targetLines:Math.max(1,Math.min(maxLines,Math.round(maxUnits*.85/8)))};
}
function fit(lyrics,language,limit) {
  const output=[];let beats=0,count=0,pending=[],trimmed=false;
  for(const raw of lyrics.split(/\r?\n/)){
    const line=raw.trim();
    if(!line){if(output.length)pending.push('');continue;}
    if(/^\[[^\]]+\]$/.test(line)){
      // Do not accept a hidden repeated section the budget cannot account for.
      if(/(?:\bx\s*\d|×\s*\d|repeat)/i.test(line)){trimmed=true;break;}
      pending.push(line);continue;
    }
    const amount=units(line,language);if(!amount)continue;
    const cost=Math.max(limit.minimumLineBeats,amount*1.25);
    if(count>=limit.maxLines||beats+cost>limit.availableBeats){trimmed=true;break;}
    output.push(...pending,line);pending=[];beats+=cost;count++;
  }
  const text=output.join('\n').trim();
  return {lyrics:text,trimmed,sungLines:count,estimatedSeconds:Math.ceil(beats*1.2*60/limit.bpm+limit.instrumentalSeconds)};
}
module.exports={budget,fit};
