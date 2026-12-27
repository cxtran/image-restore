// Preserve user-supplied words; these helpers do not transcribe or invent lyrics.
const normalizeLyrics=value=>String(value||'').normalize('NFC').replace(/\r\n?/g,'\n').replace(/\u200B/g,' ').replace(/\uFEFF/g,'').trim();
const compact=value=>normalizeLyrics(value).replace(/\s+/gu,' ');
function similarLine(a,b){
  a=compact(a);b=compact(b);if(a===b)return true;
  if(!a.length||!b.length||a.length>1000||b.length>1000)return false;
  // Permit small reviewed corrections (including tone marks) on the same line.
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,previous[j]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));previous=next;}
  return previous[b.length]<=Math.max(a.length,b.length)*.2;
}
function transcriptLyrics(lyrics,result,seconds){
  if(!result||!Array.isArray(result.segments)||!result.segments.length||result.segments.length>1200)return null;
  const segments=[];let end=0;
  for(const segment of result.segments){
    const start=Number(segment.start),finish=Number(segment.end),text=normalizeLyrics(segment.text);
    if(!text)continue;
    if(!Number.isFinite(start)||!Number.isFinite(finish)||start<0||finish<=start||finish>seconds+.4||finish-start>60||start>=seconds||Math.min(seconds,finish)<=Math.max(end,start)||start<end-.05)return null;
    segments.push({start:Math.max(end,start),end:Math.min(seconds,finish),text});end=finish;
  }
  if(!segments.length)return null;
  if(compact(lyrics)!==compact(segments.map(s=>s.text).join('\n'))){
    const lines=normalizeLyrics(lyrics).split('\n').map(line=>line.trim()).filter(Boolean);
    if(lines.length!==segments.length||!lines.every((line,i)=>similarLine(line,segments[i].text)))return null;
    segments.forEach((segment,i)=>{segment.text=lines[i];});
  }
  return {segments,timing:result.timing==='chunk'?'transcript-windows':'transcript-segments'};
}
function coverWindows(seconds,lyrics,segments){
  if(seconds<=60)return [{start:0,seconds,overlap:0,lyrics:normalizeLyrics(lyrics)}];
  if(!segments?.length)return null;
  const windows=[];let start=0;
  while(start<seconds-1e-6){
    const limit=Math.min(seconds,start+60);let finish=limit;
    if(limit<seconds){
      const edges=segments.flatMap(s=>[s.start,s.end]).filter(t=>t>=start+1&&t<=limit);
      if(edges.length)finish=Math.max(...edges);
      // Prefer a phrase boundary or an actual silence over a split sung phrase.
      for(let i=0;i<segments.length-1;i++){
        const left=segments[i].end,right=segments[i+1].start;
        if(right-left>=.1&&left>=start+30&&left<=limit)finish=Math.min(limit,(left+right)/2);
      }
    }
    const text=segments.filter(s=>(s.start+s.end)/2>=start&&(s.start+s.end)/2<finish).map(s=>s.text).join('\n');
    windows.push({start,seconds:finish-start,overlap:0,lyrics:text});start=finish;
  }
  return windows;
}
function estimatedLineWindows(seconds,lyrics){
  const count=Math.ceil(seconds/60),duration=seconds/count,lines=normalizeLyrics(lyrics).split('\n').map(s=>s.trim()).filter(Boolean);
  // Untimed manual lyrics keep complete lines; no syllable/word-count slicing.
  return Array.from({length:count},(_,i)=>({start:i*duration,seconds:duration,overlap:0,lyrics:lines.slice(Math.floor(i*lines.length/count),Math.floor((i+1)*lines.length/count)).join('\n')}));
}
module.exports={normalizeLyrics,transcriptLyrics,coverWindows,estimatedLineWindows};
