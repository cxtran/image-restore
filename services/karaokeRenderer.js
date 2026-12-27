const fs=require('fs/promises'),path=require('path'),{spawn,execFile}=require('child_process'),{promisify}=require('util');
const {karaokeAss,karaokeSrt,splitTimedCues}=require('../utils/karaoke');
const {createCover,coverDuration,coverScenes}=require('../utils/karaokeCover');
const {splitAlignedCues}=require('../utils/karaokePhrases');
const {estimateWordTiming}=require('../utils/karaokeWordTiming');
const {layoutStageCues,karaokeStageAss}=require('../utils/karaokeStage');
function createKaraokeRenderer(deps={}){
  const execute=deps.execute||promisify(execFile),launch=deps.spawn||spawn;
  async function probe(file){return JSON.parse((await execute(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration:stream=codec_type,codec_name,width,height,r_frame_rate','-of','json',file],{windowsHide:true,timeout:20000,maxBuffer:1024*1024})).stdout);}
  async function ffmpeg(args,cwd,seconds,progress){
    return new Promise((resolve,reject)=>{
      const child=launch(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-hide_banner','-v','error','-y','-progress','pipe:1','-nostats',...args],{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});let errors='',pending='',settled=false;
      const timer=setTimeout(()=>{child.kill();finish(new Error('Karaoke rendering exceeded 30 minutes.'));},30*60*1000);timer.unref?.();
      function finish(error){if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve();}
      child.stdout.on('data',data=>{pending+=data.toString();const lines=pending.split('\n');pending=lines.pop();for(const line of lines){const match=/^out_time_us=(\d+)/.exec(line);if(match)progress?.(Math.min(1,Number(match[1])/1000000/seconds));}});
      child.stderr.on('data',data=>{errors=(errors+data.toString()).slice(-6000);});child.on('error',finish);child.on('close',code=>finish(code===0?null:new Error('FFmpeg could not render this karaoke video: '+errors.slice(-500))));
    });
  }
  return {probe,async render(settings,inputs,directory,progress=()=>{}){
    await fs.mkdir(directory,{recursive:true});
    for(const file of [inputs.source,inputs.backing]){const meta=await probe(file);if(!meta.streams?.some(s=>s.codec_type==='audio')||Math.abs(Number(meta.format?.duration)-settings.seconds)>.5)throw new Error('The source and instrumental must both match the full song duration.');}
    const needsAI=settings.word_timing==='aligned'||settings.video_style==='dynamic';
    const prepared=needsAI?await (deps.ai||require('./karaokeAI').createKaraokeAI()).prepare(settings,inputs,path.join(path.dirname(directory),'ai'),progress):settings;
    const timedSettings={...prepared,cues:prepared.word_timing==='aligned'?splitAlignedCues(prepared.cues):estimateWordTiming(splitTimedCues(prepared.cues))};
    await fs.writeFile(path.join(directory,'word-timing.json'),JSON.stringify({method:prepared.method||'line-only',review_words:prepared.review_words||0,alignment_strategy:prepared.alignment_strategy||null,opening_alignment:prepared.opening_alignment||null,review_lines:prepared.review_lines||[],cues:timedSettings.cues}),'utf8');
    if(prepared.scenes)await fs.writeFile(path.join(directory,'storyboard.json'),JSON.stringify(prepared.scenes.map(({path:local,...scene})=>scene)),'utf8');
    let cover=null;if(prepared.cover){cover=path.join(directory,'cover.jpg');await createCover(settings,prepared.cover.path,cover);timedSettings.cover_duration=coverDuration(timedSettings);}
    const report=value=>progress(needsAI?45+Math.round(value*.55):value);
    const lounge=['lounge','dynamic'].includes(settings.video_style),captions=lounge?karaokeStageAss(timedSettings,await layoutStageCues(timedSettings)):karaokeAss(timedSettings);
    if(lounge){await fs.mkdir(path.join(directory,'fonts'),{recursive:true});await fs.copyFile(path.join(__dirname,'../public/fonts/source-serif-4/SourceSerif4-Regular.ttf'),path.join(directory,'fonts/SourceSerif4-Regular.ttf'));}
    await fs.writeFile(path.join(directory,'lyrics.ass'),captions,'utf8');await fs.writeFile(path.join(directory,'lyrics.srt'),karaokeSrt(timedSettings),'utf8');
    const off=path.join(directory,'vocals-off.mp4'),on=path.join(directory,'vocals-on.mp4'),dual=path.join(directory,'switchable.mp4');
    const scenes=prepared.scenes?(cover?coverScenes(prepared.scenes,cover,timedSettings.cover_duration):prepared.scenes):null,backgrounds=scenes?sceneBackgrounds(scenes,settings):null;
    const videoInput=backgrounds?backgrounds.args:lounge?['-loop','1','-framerate',String(settings.fps),'-i',path.join(__dirname,'../public/media/karaoke/lounge-v1.jpg')]:['-f','lavfi','-i',`color=c=0x101827:s=${settings.width}x${settings.height}:r=${settings.fps}:d=${settings.seconds}`];
    const audioIndex=scenes?scenes.length:1,base=backgrounds?backgrounds.graph:`[0:v]scale=${settings.width}:${settings.height}:force_original_aspect_ratio=increase,crop=${settings.width}:${settings.height},setsar=1[background]`,waveWidth=Math.round(settings.width*.32/2)*2,waveHeight=Math.round(settings.height*.035/2)*2;
    const subtitleFilter=lounge?'ass=filename=lyrics.ass:fontsdir=fonts':'ass=filename=lyrics.ass';
    const graph=settings.waveform?`${base};[${audioIndex}:a]asplit=2[music][waveaudio];[waveaudio]showwaves=s=${waveWidth}x${waveHeight}:mode=cline:rate=${settings.fps}:colors=0xc9b6e8:scale=sqrt:draw=full,format=rgba[wave];[background][wave]overlay=(W-w)/2:H-h-${Math.round(settings.height*.035)}:shortest=1,${subtitleFilter}[video]`:`${base};[background]${subtitleFilter}[video]`;
    await ffmpeg([...videoInput,'-i',inputs.backing,'-filter_complex',graph,'-map','[video]','-map',settings.waveform?'[music]':`${audioIndex}:a:0`,'-t',String(settings.seconds),'-c:v','libx264','-preset','veryfast','-crf','23','-profile:v','main','-level:v','4.0','-pix_fmt','yuv420p','-r',String(settings.fps),'-g',String(settings.fps*2),'-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart',off],directory,settings.seconds,value=>report(Math.round(value*75)));
    await ffmpeg(['-i',off,'-i',inputs.source,'-map','0:v:0','-map','1:a:0','-t',String(settings.seconds),'-c:v','copy','-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart',on],directory,settings.seconds,value=>report(75+Math.round(value*15)));
    await ffmpeg(['-i',off,'-i',on,'-map','0:v:0','-map','0:a:0','-map','1:a:0','-c','copy','-metadata:s:a:0','title=Karaoke - vocals off','-metadata:s:a:0','handler_name=Karaoke - vocals off','-metadata:s:a:1','title=Original song - vocals on','-metadata:s:a:1','handler_name=Original song - vocals on','-disposition:a:0','default','-disposition:a:1','0','-movflags','+faststart',dual],directory,settings.seconds,value=>report(90+Math.round(value*8)));
    for(const [file,audios]of [[off,1],[on,1],[dual,2]]){const meta=await probe(file),video=meta.streams?.find(s=>s.codec_type==='video');if(video?.codec_name!=='h264'||video.width!==settings.width||video.height!==settings.height||Math.abs(Number(video.r_frame_rate?.split('/')[0])/Number(video.r_frame_rate?.split('/')[1])-settings.fps)>.01||meta.streams.some(s=>s.codec_type==='audio'&&s.codec_name!=='aac')||meta.streams.filter(s=>s.codec_type==='audio').length!==audios||Math.abs(Number(meta.format?.duration)-settings.seconds)>.5)throw new Error('The exported karaoke video failed its media checks.');}
    report(100);return {off:'vocals-off.mp4',on:'vocals-on.mp4',switchable:'switchable.mp4',lyrics:'lyrics.srt',timing:'word-timing.json',...(prepared.scenes?{storyboard:'storyboard.json'}:{}),...(cover?{cover:'cover.jpg'}:{})};
  }};
}
function sceneBackgrounds(scenes,settings){
  const {fps,width,height,seconds}=settings,fade=Math.round(.8*fps)/fps,starts=scenes.map((scene,i)=>i?Math.max(0,Math.round((scene.start-fade/2)*fps)/fps):0),args=[],filters=[];
  scenes.forEach((scene,i)=>{const end=i===scenes.length-1?seconds:starts[i+1]+fade,duration=end-starts[i];args.push('-loop','1','-framerate',String(fps),'-t',String(duration),'-i',scene.path);filters.push(`[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[b${i}]`);});
  let previous='b0';
  for(let i=1;i<scenes.length;i++){const next=i===scenes.length-1?'background':'blend'+i;filters.push(`[${previous}][b${i}]xfade=transition=fade:duration=${fade}:offset=${starts[i]}[${next}]`);previous=next;}
  if(scenes.length===1)filters.push('[b0]null[background]');
  return {args,graph:filters.join(';')};
}
module.exports={createKaraokeRenderer,sceneBackgrounds};
