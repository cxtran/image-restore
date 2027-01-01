const {normalizeLyrics}=require('./coverLyrics');
const {splitTimedCues}=require('../public/karaoke-lines');
const {estimateWordTiming}=require('./karaokeWordTiming');
const {backgrounds}=require('./karaokeCasting');
const {styles:sceneStyles}=require('./karaokeSceneStyle');
const {productionSettings}=require('./karaokeProduction');
const {karaokeVideoModels}=require('./karaokeVideoOptions');
const fail=message=>Object.assign(new Error(message),{status:422});
function karaokeSettings(body,seconds){
  if(body.cover_enabled!==undefined&&typeof body.cover_enabled!=='boolean')throw fail('Choose whether to include an opening cover.');
  const coverFields={};for(const key of ['cover_composer','cover_performer','cover_subtitle']){const value=body[key]??'';if(typeof value!=='string'||value.length>160)throw fail('Keep cover credits and subtitle within 160 characters.');coverFields[key]=normalizeLyrics(value).replace(/\s+/gu,' ');}
  if(body.protect_faces!==undefined&&typeof body.protect_faces!=='boolean')throw fail('Choose whether to protect human faces.');
  const sceneVideoModel=body.scene_video_model||'wan22-5b';if(!karaokeVideoModels.some(m=>!m.retired&&m.id===sceneVideoModel))throw fail('Choose a compatible AI video model.');
  const sceneMotion=body.scene_motion===undefined?'still':body.scene_motion;if(!['still','animated'].includes(sceneMotion))throw fail('Choose still-image scenes or AI animated scenes.');
  const sceneStyle=body.scene_style===undefined?'cinematic':body.scene_style,sceneDirection=body.scene_direction===undefined?'':body.scene_direction;
  if(typeof sceneStyle!=='string'||!sceneStyles.some(style=>style.id===sceneStyle)||typeof sceneDirection!=='string'||sceneDirection.length>800)throw fail('Choose a scene style and keep custom scene direction within 800 characters.');
  const characterBackground=body.character_background===undefined?'auto':body.character_background;
  if(typeof characterBackground!=='string'||!Object.hasOwn(backgrounds,characterBackground))throw fail('Choose a supported character ethnicity / background.');
  const videoStyle=body.video_style||'dynamic',wordTiming=body.word_timing||'aligned',language=body.language||'vi',sceneCount=Number(body.scene_count||6),sceneModel=body.scene_model||'klein';
  if(!['aligned','line'].includes(wordTiming)||!['vi','en','es','fr','de','it','pt','ja','ko','zh','hi','ar'].includes(language)||![3,4,6,8].includes(sceneCount)||!['klein','z-image','sdxl'].includes(sceneModel))throw fail('Choose a supported lyric language, alignment mode and AI scene settings.');
  if(!['dynamic','lounge','plain','uploaded'].includes(videoStyle)||body.waveform!==undefined&&typeof body.waveform!=='boolean')throw fail('Choose an AI scenes, lounge or plain karaoke style and a valid waveform setting.');
  if(body.show_next!==undefined&&typeof body.show_next!=='boolean')throw fail('Choose whether to show the next lyric.');
  const title=typeof body.title==='string'?normalizeLyrics(body.title).replace(/\s+/gu,' '):'',height=Number(body.height||1080),fps=Number(body.fps||24),offset=Number(body.offset||0);
  if(!Number.isFinite(seconds)||seconds<1||seconds>600||title.length>120||![720,1080].includes(height)||![6,12,16,24,30].includes(fps)||!Number.isFinite(offset)||Math.abs(offset)>30)throw fail('Choose 720p or 1080p, 6, 12, 16, 24 or 30 fps, and a lyric offset between −30 and 30 seconds.');
  if(body.creation_mode==='automatic'&&body.cues===undefined)body={...body,cues:[]};
  if(!Array.isArray(body.cues)||(!body.cues.length&&body.creation_mode!=='automatic')||body.cues.length>1200)throw fail('Add between 1 and 1,200 timed lyric lines.');
  let previous=0,total=0;
  const cues=body.cues.map((cue,index)=>{
    const start=Number(cue.start)+offset,end=Number(cue.end)+offset,text=typeof cue.text==='string'?normalizeLyrics(cue.text):'';
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>seconds+.05||start<previous-.005||!text||text.length>500)throw fail(`Check lyric line ${index+1}: use non-overlapping times inside the song and up to 500 characters.`);
    previous=end;total+=text.length;return {start,end:Math.min(seconds,end),text};
  });
  if(total>30000)throw fail('Keep the lyrics within 30,000 characters.');
  const displayCues=splitTimedCues(cues);
  if(displayCues.length>1200||displayCues.some(cue=>cue.end<=cue.start))throw fail('Check the timings for the short lyric lines before exporting.');
  return {...productionSettings(body,sceneCount,seconds),title,height,width:height*16/9,fps,seconds,cues:displayCues,offset,video_style:videoStyle,waveform:body.waveform===true,presentation_version:15,protect_faces:body.protect_faces!==false,scene_video_model:sceneVideoModel,scene_planning_version:2,scene_motion:sceneMotion,cover_enabled:body.cover_enabled!==false,...coverFields,scene_style:sceneStyle,scene_direction:normalizeLyrics(sceneDirection),character_background:characterBackground,show_next:body.show_next===true,line_mode:body.show_next===true?'rolling':'single',word_timing:wordTiming,language,scene_count:sceneCount,scene_model:sceneModel,line_timing_estimated:body.line_timing_estimated===true||displayCues.length!==cues.length};
}
const stamp=(seconds,ass=false)=>{
  const units=Math.round(seconds*(ass?100:1000)),base=ass?100:1000,fraction=String(units%base).padStart(ass?2:3,'0'),whole=Math.floor(units/base);
  return `${ass?Math.floor(whole/3600):String(Math.floor(whole/3600)).padStart(2,'0')}:${String(Math.floor(whole/60)%60).padStart(2,'0')}:${String(whole%60).padStart(2,'0')}${ass?'.':','}${fraction}`;
};
function wrap(text,limit=42){
  const lines=[];
  for(const paragraph of text.split('\n')){
    let line='';for(const word of paragraph.split(/\s+/u)){
      const chunks=Array.from(word).join('').match(new RegExp(`.{1,${limit}}`,'gu'))||[];
      for(const chunk of chunks){if(line&&Array.from(line+' '+chunk).length>limit){lines.push(line);line='';}line+=(line?' ':'')+chunk;}
    }
    if(line)lines.push(line);
  }
  return lines;
}
const assText=text=>normalizeLyrics(text).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/\\/g,'＼').replace(/\{/g,'﹛').replace(/\}/g,'﹜');
function karaokeAss(settings,font=process.platform==='win32'?'Arial':'DejaVu Sans'){
  const {width:w,height:h}=settings,scale=h/1080,fontSize=Math.round(66*scale),margin=Math.round(w*.08),x=Math.round(w/2),y=Math.round(h*(settings.show_next===true?.75:settings.waveform===true?.83:.88)),below=Math.round(h*.88),above=Math.round(h*.62);
  const style=(name,primary,secondary)=>`Style: ${name},${font},${fontSize},${primary},${secondary},&H000B101B,&H000B101B,-1,0,0,0,100,100,0,0,1,3,1,5,${margin},${margin},0,1\n`;
  const header=`[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Title,${font},${Math.round(36*scale)},&H00E8E8E8,&H00E8E8E8,&H00101827,&H00101827,0,0,0,0,100,100,0,0,1,2,0,8,${margin},${margin},${Math.round(h*.11)},1\n`+
    style('Current','&H004FDFFF','&H00F0F0F0')+style('Next','&H007D8B9E','&H007D8B9E')+style('Previous','&H00808B9B','&H00808B9B')+'\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  const event=(start,end,style,text,layer=0)=>end>start?`Dialogue: ${layer},${stamp(start,true)},${stamp(end,true)},${style},,0,0,0,,${text}\n`:'';
  let events=event(0,settings.seconds,'Title',assText(settings.title||'Karaoke'));
  const cues=splitTimedCues(settings.cues);
  cues.forEach((cue,index)=>{
    const words=cue.words||estimateWordTiming([cue])[0].words,lines=wrap(assText(cue.text),36),size=Math.min(fontSize,Math.max(Math.round(26*scale),Math.floor(h*.18/Math.max(1,lines.length)))),motion=Math.min(240,Math.round((cue.end-cue.start)*500));
    // ASS karaoke tags use cumulative centiseconds. Round absolute boundaries
    // rather than each duration to prevent drift over many short words.
    let previous=Math.round(cue.start*100),count=0;
    let active=words[0].start>cue.start?`{\\k${Math.round(words[0].start*100)-previous}}\u200b`:'';
    previous=Math.round(words[0].start*100);
    words.forEach((word,i)=>{const text=assText(word.text),separator=i?(count+1+Array.from(text).length>36?'\\N':' '):'';count=separator==='\\N'?Array.from(text).length:count+(i?1:0)+Array.from(text).length;const start=Math.round(word.start*100),end=Math.round(word.end*100);active+=separator;if(start>previous)active+=`{\\k${start-previous}}\u200b`;active+=word.aligned===false?`{\\1c&HFFFFFF&\\2c&HFFFFFF&\\k${Math.max(0,end-start)}}`:`{\\1c&H4FDFFF&\\2c&HF0F0F0&\\kf${Math.max(0,end-start)}}`;active+=text;previous=end;});
    if(settings.word_timing==='line')active=lines.join('\\N');
    const position=settings.show_next===true?`\\move(${x},${below},${x},${y},0,${motion})`:`\\pos(${x},${y})\\fad(${Math.min(120,motion)},${Math.min(120,motion)})`;
    events+=event(cue.start,cue.end,'Current',`{\\fs${size}${position}}`+active,1);
    const previewStart=index?cues[index-1].start+Math.min(.25,(cues[index-1].end-cues[index-1].start)/2):Math.max(0,cue.start-4);
    if(settings.show_next===true)events+=event(previewStart,cue.start,'Next',`{\\fs${size}\\pos(${x},${below})\\fad(150,0)}`+lines.join('\\N'));
    const fadeEnd=Math.min(settings.seconds,cue.end+.6);
    if(settings.show_next===true)events+=event(cue.end,fadeEnd,'Previous',`{\\fs${size}\\move(${x},${y},${x},${above},0,${motion})\\fad(0,${Math.round((fadeEnd-cue.end)*1000)})}`+lines.join('\\N'));
  });
  return header+events;
}
const karaokeSrt=settings=>splitTimedCues(settings.cues).filter(cue=>cue.end>cue.start).map((cue,i)=>`${i+1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');
module.exports={karaokeSettings,karaokeAss,karaokeSrt,wrap,splitTimedCues,assText,stamp};
