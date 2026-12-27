// Reflow existing lyric text only; split times within a source cue are estimates.
((root,factory)=>{if(typeof module==='object'&&module.exports)module.exports=factory();else root.PhotokiaKaraokeLines=factory();})(typeof window==='undefined'?globalThis:window,()=>{
  const normalize=text=>String(text||'').normalize('NFC').replace(/\r\n?/g,'\n').trim();
  function splitLyricText(text){
    const output=[];
    for(const paragraph of normalize(text).split(/\n+/u)){
      const sentences=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('vi',{granularity:'sentence'}).segment(paragraph)].map(item=>item.segment):paragraph.split(/(?<=[.!?。！？])\s+/u);
      for(const sentence of sentences){
        let line='',count=0;
        const flush=()=>{if(line)output.push(line);line='';count=0;};
        for(const word of sentence.trim().split(/\s+/u).filter(Boolean)){
          const pieces=Array.from(word).join('').match(/.{1,52}/gu)||[];
          for(const piece of pieces){
            if(line&&(Array.from(line+' '+piece).length>52||count>=12))flush();
            line+=(line?' ':'')+piece;count++;
            if(count>=5&&/[,;:，；：]$/u.test(piece))flush();
          }
        }
        flush();
      }
    }
    return output;
  }
  function splitTimedCues(cues){
    return cues.flatMap(cue=>{
      const lines=splitLyricText(cue.text);if(lines.length<=1)return [{...cue,text:lines[0]||''}];
      const weights=lines.map(line=>line.split(/\s+/u).length),total=weights.reduce((sum,n)=>sum+n,0),duration=Number(cue.end)-Number(cue.start);let cumulative=0,start=Number(cue.start);
      return lines.map((text,index)=>{cumulative+=weights[index];const end=index===lines.length-1?Number(cue.end):Math.round((Number(cue.start)+duration*cumulative/total)*1000)/1000,result={start,end,text};start=end;return result;});
    });
  }
  return Object.freeze({splitLyricText,splitTimedCues});
});
