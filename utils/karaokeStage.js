const sharp=require('sharp');
const {assText,stamp,wrap}=require('./karaoke');

// Give each word its own ASS position. The highlighted copy uses the exact
// same position and font as the base word; no guessed substring offsets.
async function layoutStageCues(settings,font=process.platform==='win32'?'Arial':'DejaVu Sans'){
  const cache=new Map(),scale=settings.height/1080,maxWidth=settings.width*.82;
  async function measure(text,size){const key=size+':'+text;if(!cache.has(key))cache.set(key,sharp({text:{text:text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),font:`${font} Bold ${size}`,dpi:72}}).metadata().then(meta=>meta.width));return cache.get(key);}
  const layouts=[];
  for(const cue of settings.cues){
    const words=cue.words.map(word=>({...word,display:assText(word.text).toLocaleUpperCase('vi')}));let size=Math.round(64*scale),rows;
    for(;;){
      const widths=await Promise.all(words.map(word=>measure(word.display,size))),gap=Math.round(size*.32);rows=[[]];let used=0;
      words.forEach((word,i)=>{const width=widths[i];if(used&&used+gap+width>maxWidth){rows.push([]);used=0;}rows.at(-1).push({...word,width});used+=(used?gap:0)+width;});
      if((rows.length<=2&&widths.every(width=>width<=maxWidth))||size<=Math.round(20*scale))break;size-=2;
    }
    const lineHeight=Math.round(size*1.26),gap=Math.round(size*.32),positions=[];
    rows.forEach((row,index)=>{let x=(settings.width-row.reduce((sum,word)=>sum+word.width,0)-gap*(row.length-1))/2;const dy=(index-(rows.length-1)/2)*lineHeight;for(const word of row){positions.push({...word,x:Math.round(x),dy});x+=word.width+gap;}});
    layouts.push({...cue,size,positions});
  }
  return layouts;
}

function karaokeStageAss(settings,layouts,font=process.platform==='win32'?'Arial':'DejaVu Sans'){
  const {width:w,height:h,seconds}=settings,scale=h/1080,y=Math.round(h*(settings.show_next===true?.75:settings.waveform===true?.83:.88)),below=Math.round(h*.88),above=Math.round(h*.62),margin=Math.round(w*.08);
  const style=(name,size,color,border=1,outline='&H00100C12',bold=-1,alignment=4,family=font)=>`Style: ${name},${family},${size},${color},${color},${outline},${outline},${bold},0,0,0,100,100,0,0,${border},${Math.max(1,Math.round(3*scale))},1,${alignment},${margin},${margin},0,1\n`;
  let ass=`[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`+
    style('StageTitle',Math.round(66*scale),'&H00B8DDF6',1,'&H00100C12',0,7,'Source Serif 4')+style('StageLabel',Math.round(20*scale),'&H00C7B5D8',1,'&H00100C12',0,7)+
    style('Current',Math.round(64*scale),'&H00FFFFFF')+style('WordHighlight',Math.round(64*scale),'&H00FFFFFF',3,'&H00B52B79')+style('Next',Math.round(64*scale),'&H00B9AFBE')+style('Previous',Math.round(64*scale),'&H00988A9B')+
    '\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  function event(start,end,style,text,layer=1){if(end>start)ass+=`Dialogue: ${layer},${stamp(start,true)},${stamp(end,true)},${style},,0,0,0,,${text}\n`;}
  const title=wrap(assText(settings.title||'Karaoke'),24),titleSize=Math.min(Math.round(66*scale),Math.round(280*scale/title.length));
  event(settings.cover_duration||0,seconds,'StageTitle',`{\\pos(${margin},${Math.round(h*.12)})\\fs${titleSize}\\fad(500,400)}`+title.join('\\N'));
  event(settings.cover_duration||0,seconds,'StageLabel',`{\\pos(${margin},${Math.round(h*.075)})\\fsp${Math.round(4*scale)}\\fad(500,400)}K A R A O K E`);
  layouts.forEach((cue,index)=>{
    const motion=Math.min(260,Math.round((cue.end-cue.start)*500)),previewStart=index?layouts[index-1].start+Math.min(.27,(layouts[index-1].end-layouts[index-1].start)/2):Math.max(0,cue.start-4),fadeEnd=Math.min(seconds,cue.end+.55);
    for(const word of cue.positions){
      const move=settings.show_next===true?`\\move(${word.x},${below+word.dy},${word.x},${y+word.dy},0,${motion})`:`\\pos(${word.x},${y+word.dy})`,base=`{\\fs${cue.size}${move}${settings.show_next===true?'':`\\fad(${Math.min(120,motion)},${Math.min(120,motion)})`}}`;
      event(cue.start,cue.end,'Current',base+word.display,2);
      // The coloured box is visible only during this word's estimated interval.
      // Start the event on the cue clock so the roll position is identical.
      const start=Math.round((word.start-cue.start)*1000),end=Math.round((word.end-cue.start)*1000),duration=Math.round((cue.end-cue.start)*1000);
      if(settings.word_timing!=='line'&&word.aligned!==false)event(cue.start,cue.end,'WordHighlight',`{\\fs${cue.size}\\bord${Math.round(9*scale)}\\shad0${move}\\fade(255,0,255,${start},${start},${Math.min(duration,end)},${Math.min(duration,end)})}`+word.display,3);
      if(settings.show_next===true)event(previewStart,cue.start,'Next',`{\\fs${cue.size}\\pos(${word.x},${below+word.dy})\\alpha&H40&\\fad(180,0)}`+word.display);
      if(settings.show_next===true)event(cue.end,fadeEnd,'Previous',`{\\fs${cue.size}\\move(${word.x},${y+word.dy},${word.x},${above+word.dy},0,${motion})\\fad(0,${Math.round((fadeEnd-cue.end)*1000)})}`+word.display);
    }
  });
  return ass;
}
module.exports={layoutStageCues,karaokeStageAss};
