// Activity-based estimates, not linguistic forced alignment. All times use the
// original recording's clock, so the same captions fit both exported mixes.
function estimateWordTiming(cues,pcm,sampleRate=8000){
  const step=.02,frame=Math.round(sampleRate*step),energy=[];
  if(pcm)for(let offset=0;offset<pcm.length/2;offset+=frame){let sum=0,n=0;for(let i=offset;i<Math.min(offset+frame,pcm.length/2);i++){const value=pcm.readInt16LE(i*2)/32768;sum+=value*value;n++;}energy.push(Math.sqrt(sum/Math.max(1,n)));}
  return cues.map(cue=>{
    const tokens=cue.text.trim().split(/\s+/u),weights=tokens.map(word=>Math.max(1,Math.min(3,(word.normalize('NFD').replace(/\p{M}/gu,'').match(/[aeiouy]+/gi)||[]).length)));
    let start=cue.start,end=cue.end,bins=[];
    if(energy.length){
      const first=Math.ceil(start/step),last=Math.min(energy.length,Math.floor(end/step)),window=energy.slice(first,last),peak=Math.max(0,...window),sorted=[...window].sort((a,b)=>a-b),threshold=Math.max(.002,peak*.12,Math.min(peak*.35,(sorted[Math.floor(sorted.length*.15)]||0)*2));
      const active=window.map(value=>value>=threshold&&peak>.004);
      const a=active.indexOf(true),b=active.lastIndexOf(true);
      if(a>=0&&b>a){start=Math.max(cue.start,(first+a)*step);end=Math.min(cue.end,(first+b+1)*step);bins=active.slice(a,b+1).map(on=>on?1:.04);}
    }
    const total=weights.reduce((a,b)=>a+b,0),mass=bins.reduce((a,b)=>a+b,0);let used=0,previous=start;
    const words=tokens.map((text,index)=>{
      used+=weights[index];let boundary=start+(end-start)*used/total;
      if(bins.length&&index<tokens.length-1){const target=mass*used/total;let sum=0,i=0;for(;i<bins.length;i++){if(sum+bins[i]>=target)break;sum+=bins[i];}boundary=start+(i+(target-sum)/(bins[i]||1))*step;}
      boundary=index===tokens.length-1?end:Math.max(previous,Math.min(end,boundary));const word={text,start:previous,end:boundary};previous=boundary;return word;
    });
    return {...cue,words,word_timing:bins.length?'vocal-activity-estimate':'phrase-estimate'};
  });
}
module.exports={estimateWordTiming};
