// Reflow verified words without estimating or moving any timestamp.
function splitAlignedCues(cues){
  return cues.flatMap(cue=>{
    if(cue.word_timing==='supplied-line-timing'||cue.word_timing==='unavailable')return [cue];
    if(!Array.isArray(cue.words)||cue.words.length<2)return [cue];
    const groups=[];let words=[];
    const flush=()=>{if(words.length){groups.push({...cue,text:words.map(w=>w.text).join(' '),start:words[0].start,end:words.at(-1).end,words});words=[];}};
    for(const word of cue.words){
      const elapsed=words.length?words.at(-1).end-words[0].start:0,gap=words.length?word.start-words.at(-1).end:0;
      // Prefer an actual vocal pause, then bound long phrases. Zero-duration
      // uncertain words stay attached to their neighbours for review.
      if(words.length&&words.at(-1).end>words[0].start&&word.end>word.start&&(words.length>=8||elapsed>=7||(words.length>=5&&gap>=.25)))flush();
      words.push(word);
    }
    flush();return groups;
  });
}
module.exports={splitAlignedCues};
