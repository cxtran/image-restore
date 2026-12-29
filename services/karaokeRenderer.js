const {GenerationCancelled,throwIfCancelled}=require('../utils/generationCancellation');
const fs=require('fs/promises'),path=require('path'),{spawn,execFile}=require('child_process'),{promisify}=require('util');
const {karaokeAss,karaokeSrt,splitTimedCues}=require('../utils/karaoke');
const {createCover,coverDuration,coverScenes}=require('../utils/karaokeCover');
const {blackBorderCrop}=require('../utils/karaokeVideoFraming');
const {buildSceneCycle,sceneCycleTimeline}=require('../utils/karaokeSceneCycle');
const {productionCacheKey}=require('../utils/karaokeProduction');
const {preparationEnd}=require('../utils/karaokeVideoOptions');
const {splitAlignedCues}=require('../utils/karaokePhrases');
const {estimateWordTiming}=require('../utils/karaokeWordTiming');
const {layoutStageCues,karaokeStageAss}=require('../utils/karaokeStage');
function createKaraokeRenderer(deps={}){
  const execute=deps.execute||promisify(execFile),launch=deps.spawn||spawn;
  async function probe(file,options={}){return JSON.parse((await execute(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe',...(options.uploaded?['-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm']:[]),'-show_entries','format=duration:stream=codec_type,codec_name,width,height,r_frame_rate','-of','json',file],{windowsHide:true,timeout:20000,maxBuffer:1024*1024,signal:options.signal,killSignal:'SIGKILL'})).stdout);}
  async function ffmpeg(args,cwd,seconds,progress,signal){
    throwIfCancelled(signal);
    return new Promise((resolve,reject)=>{
      const child=launch(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-hide_banner','-v','error','-y','-progress','pipe:1','-nostats',...args],{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});let errors='',pending='',settled=false,cancelError=null;
      const cancel=()=>{cancelError=new GenerationCancelled();child.kill('SIGKILL');};signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
      const timer=setTimeout(()=>{cancelError=new Error('Karaoke rendering exceeded 30 minutes.');child.kill('SIGKILL');},30*60*1000);timer.unref?.();
      function finish(error){if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve();}
      child.stdout.on('data',data=>{if(signal?.aborted)return;pending+=data.toString();const lines=pending.split('\n');pending=lines.pop();for(const line of lines){const match=/^out_time_us=(\d+)/.exec(line);if(match)progress?.(Math.min(1,Number(match[1])/1000000/seconds));}});
      child.stderr.on('data',data=>{errors=(errors+data.toString()).slice(-6000);});child.on('error',finish);child.on('close',code=>finish(cancelError||(code===0?null:new Error('FFmpeg could not render this karaoke video: '+errors.slice(-500)))));
    });
  }
  return {probe,async render(settings,inputs,directory,progress=()=>{},control={}){
    const signal=control.signal;throwIfCancelled(signal);const notify=progress;progress=(...args)=>{throwIfCancelled(signal);return notify(...args);};
    const encode=(args,cwd,seconds,report)=>ffmpeg(args,cwd,seconds,report,signal),inspect=file=>probe(file,{signal});
    await fs.mkdir(directory,{recursive:true});
    if(settings.creation_mode==='automatic'){
      const automatic=await (deps.ai||require('./karaokeAI').createKaraokeAI()).prepareAutomatic(settings,inputs,path.join(path.dirname(directory),'automatic-inputs'),progress,control);
      settings=automatic.settings;inputs=automatic.inputs;
      await fs.writeFile(path.join(directory,'effective-settings.json'),JSON.stringify(settings),'utf8');
      const report=progress;progress=(value,detail)=>report(18+value*.82,detail);
    }
    for(const file of [inputs.source,inputs.backing]){const meta=await inspect(file);if(!meta.streams?.some(s=>s.codec_type==='audio')||Math.abs(Number(meta.format?.duration)-settings.seconds)>.5)throw new Error('The source and instrumental must both match the full song duration.');}
    const needsAI=settings.word_timing==='aligned'||settings.video_style==='dynamic';
    const cache=settings.production_version===1?path.join(path.dirname(path.dirname(path.dirname(directory))),'production',productionCacheKey(settings)):path.join(path.dirname(directory),'ai');
    const prepared=needsAI?await (deps.ai||require('./karaokeAI').createKaraokeAI()).prepare(settings,inputs,cache,progress,control):settings;
    const production={stage:settings.production_stage||'export',scenes:[],preview_start:settings.preview_start||0,preview_seconds:Math.min(15,settings.seconds-(settings.preview_start||0))};
    const assets={};
    for(const scene of prepared.storyboard||[]){const index=scene.index;try{await fs.copyFile(scene.path,path.join(directory,`scene-${index}.jpg`));assets['scene_'+index]=`scene-${index}.jpg`;production.scenes.push({index,start:scene.start,end:scene.end,description:scene.description,revision:scene.revision,thumbnail:'scene_'+index});}catch(error){if(error.code!=='ENOENT')throw error;}}
    if(prepared.song_context)production.brief=prepared.song_context;
    await fs.writeFile(path.join(directory,'production.json'),JSON.stringify(production),'utf8');
    if(settings.production_stage==='storyboard'){
      await fs.writeFile(path.join(directory,'storyboard.json'),JSON.stringify(production.scenes),'utf8');
      progress(100,{phase:'storyboard-ready',label:'Storyboard ready for review',estimated:false});return {...assets,storyboard:'storyboard.json',production:'production.json'};
    }
    if(settings.production_stage==='sample'){
      const scene=prepared.scenes?.[0];if(scene?.media!=='video')throw new Error('Choose animated AI scenes before generating a sample.');
      const meta=await inspect(scene.path),rate=scene.motion?.playback_rate||1,duration=Math.min(8,Number(meta.format.duration)/rate);
      await encode(['-i',scene.path,'-an','-vf',`setpts=(PTS-STARTPTS)/${rate},scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=${settings.fps},format=yuv420p`,'-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','20','-movflags','+faststart',path.join(directory,'sample.mp4')],directory,duration,value=>progress(80+value*20,{phase:'sample',label:'Preparing silent animation sample',estimated:false}));
      const checked=await inspect(path.join(directory,'sample.mp4'));if(checked.streams.some(stream=>stream.codec_type==='audio')||!checked.streams.some(stream=>stream.codec_type==='video'))throw new Error('The animation sample failed its media checks.');
      return {...assets,sample:'sample.mp4',production:'production.json'};
    }
    if(settings.video_style==='uploaded'){if(!inputs.video)throw new Error('Upload a background video first.');prepared.scenes=[{path:inputs.video,start:0,end:settings.seconds,media:'video',motion:{cycle:true,playback_rate:1}}];}
    const preview=settings.production_stage==='preview',previewStart=preview?Number(settings.preview_start)||0:0,outputSeconds=preview?Math.min(15,settings.seconds-previewStart):settings.seconds;
    if(settings.video_style==='dynamic'&&settings.scene_motion==='animated'&&(!prepared.scenes?.length||prepared.scenes.some(scene=>scene.media!=='video')))throw new Error('Animated mode requires moving AI clips for every scene. Static camera-only scenes are not used as a fallback.');
    const timedSettings={...prepared,cues:prepared.word_timing==='aligned'?splitAlignedCues(prepared.cues):estimateWordTiming(splitTimedCues(prepared.cues))};
    await fs.writeFile(path.join(directory,'word-timing.json'),JSON.stringify({method:prepared.method||'line-only',review_words:prepared.review_words||0,alignment_strategy:prepared.alignment_strategy||null,opening_alignment:prepared.opening_alignment||null,review_lines:prepared.review_lines||[],cues:timedSettings.cues}),'utf8');
    if(prepared.scenes)for(const [index,scene]of prepared.scenes.entries()){if(scene.media==='video'&&scene.motion?.interpolate){const smooth=path.join(directory,'motion-smooth-'+index+'.mp4'),rate=scene.motion.playback_rate||1,duration=scene.motion.frames/scene.motion.native_fps/rate;await encode(['-i',scene.path,'-an','-vf',`setpts=(PTS-STARTPTS)/${rate},minterpolate=fps=${settings.fps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1,format=yuv420p`,'-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','20',smooth],directory,duration,()=>progress(preparationEnd(settings),{phase:'motion-smoothing',label:'Smoothing motion for scene '+(index+1)+' of '+prepared.scenes.length,scene:index+1,scene_count:prepared.scenes.length,estimated:true}));scene.path=smooth;scene.motion={...scene.motion,source_playback_rate:rate,playback_rate:1,interpolated:true};}}
    if(settings.scene_motion==='animated'&&prepared.scenes)for(const [index,scene]of prepared.scenes.entries()){
      const meta=await inspect(scene.path),video=meta.streams?.find(s=>s.codec_type==='video'),duration=Number(meta.format?.duration),crops=[];
      progress(preparationEnd(settings),{phase:'scene-framing',label:'Checking scene framing '+(index+1)+' of '+prepared.scenes.length,estimated:false});
      if(video&&duration>0)for(const time of [Math.min(.15,duration/4),duration/2,Math.max(0,duration-.2)]){const result=await execute(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-ss',String(time),'-i',scene.path,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{encoding:'buffer',windowsHide:true,timeout:30000,maxBuffer:16*1024*1024,signal,killSignal:'SIGKILL'});crops.push(blackBorderCrop(result.stdout,video.width,video.height));}
      if(crops.length===3&&crops.every(Boolean)){const top=Math.min(...crops.map(c=>c.y)),bottom=Math.min(...crops.map(c=>video.height-c.y-c.height));scene.frame_crop={x:0,y:top,width:video.width,height:Math.floor((video.height-top-bottom)/2)*2};}
    }
    if(prepared.song_context)await fs.writeFile(path.join(directory,'song-brief.json'),JSON.stringify(prepared.song_context),'utf8');
    if(prepared.scenes)await fs.writeFile(path.join(directory,'storyboard.json'),JSON.stringify(prepared.scenes.map(({path:local,...scene})=>scene)),'utf8');
    let cover=null;if(prepared.cover){cover=path.join(directory,'cover.jpg');await createCover(settings,prepared.cover.path,cover);timedSettings.cover_duration=coverDuration(timedSettings);}
    let cycle=null;
    if(settings.scene_motion==='animated'&&settings.scene_playback!=='story'&&prepared.scenes?.length&&prepared.scenes.every(scene=>scene.media==='video')){
      const durations=[];for(const scene of prepared.scenes){const meta=await inspect(scene.path);if(!meta.streams?.some(s=>s.codec_type==='video'))throw new Error('An AI scene has no video frames.');durations.push(Number(meta.format.duration));}
      const plan=buildSceneCycle(prepared.scenes,durations,settings);cycle=path.join(directory,'scene-cycle.mp4');
      await encode([...plan.args,'-filter_complex',plan.graph,'-map','[cycle]','-an','-c:v','libx264','-preset','veryfast','-crf','18','-profile:v','main','-level:v','4.0','-pix_fmt','yuv420p','-r',String(settings.fps),'-movflags','+faststart',cycle],directory,plan.seconds,value=>progress(preparationEnd(settings)+value*2,{phase:'scene-cycle',label:'Assembling scenes in order',stage_percent:Math.round(value*100),estimated:false}));
      const opening=cover&&timedSettings.cover_duration>=1?timedSettings.cover_duration:0;await fs.writeFile(path.join(directory,'scene-playback.json'),JSON.stringify(sceneCycleTimeline(plan.clips,settings.seconds,opening)),'utf8');
    }
    const report=value=>progress(needsAI?preparationEnd(settings)+(100-preparationEnd(settings))*value/100:value,{phase:value<75?'encoding':value<90?'original-voice':value<98?'switchable-audio':'checking',label:value<75?'Rendering the karaoke video':value<90?'Preparing original-voice version':value<98?'Preparing switchable audio':'Checking exported files',stage_percent:Math.round(value<75?value/75*100:value<90?(value-75)/15*100:value<98?(value-90)/8*100:(value-98)/2*100),estimated:false});
    const lounge=['lounge','dynamic','uploaded'].includes(settings.video_style),captions=lounge?karaokeStageAss(timedSettings,await layoutStageCues(timedSettings)):karaokeAss(timedSettings);
    if(lounge){await fs.mkdir(path.join(directory,'fonts'),{recursive:true});await fs.copyFile(path.join(__dirname,'../public/fonts/source-serif-4/SourceSerif4-Regular.ttf'),path.join(directory,'fonts/SourceSerif4-Regular.ttf'));}
    await fs.writeFile(path.join(directory,'lyrics.ass'),captions,'utf8');await fs.writeFile(path.join(directory,'lyrics.srt'),karaokeSrt(timedSettings),'utf8');
    const off=path.join(directory,'vocals-off.mp4'),on=path.join(directory,'vocals-on.mp4'),dual=path.join(directory,'switchable.mp4');
    const opening=cover&&timedSettings.cover_duration>=1?timedSettings.cover_duration:0,scenes=cycle?[...(opening?[{path:cover,start:0,end:opening}]:[]),{path:cycle,start:opening,end:settings.seconds,media:'video',motion:{playback_rate:1,cycle:true}}]:prepared.scenes?(cover?coverScenes(prepared.scenes,cover,timedSettings.cover_duration):prepared.scenes):null,backgrounds=scenes?sceneBackgrounds(scenes,settings):null;
    const videoInput=backgrounds?backgrounds.args:lounge?['-loop','1','-framerate',String(settings.fps),'-i',path.join(__dirname,'../public/media/karaoke/lounge-v1.jpg')]:['-f','lavfi','-i',`color=c=0x101827:s=${settings.width}x${settings.height}:r=${settings.fps}:d=${settings.seconds}`];
    const audioIndex=scenes?scenes.length:1,base=backgrounds?backgrounds.graph:`[0:v]scale=${settings.width}:${settings.height}:force_original_aspect_ratio=increase,crop=${settings.width}:${settings.height},setsar=1[background]`,waveWidth=Math.round(settings.width*.32/2)*2,waveHeight=Math.round(settings.height*.035/2)*2;
    const subtitleFilter=lounge?'ass=filename=lyrics.ass:fontsdir=fonts':'ass=filename=lyrics.ass';
    const graph=settings.waveform?`${base};[${audioIndex}:a]asplit=2[music][waveaudio];[waveaudio]showwaves=s=${waveWidth}x${waveHeight}:mode=cline:rate=${settings.fps}:colors=0xc9b6e8:scale=sqrt:draw=full,format=rgba[wave];[background][wave]overlay=(W-w)/2:H-h-${Math.round(settings.height*.035)}:shortest=1,${subtitleFilter}[video]`:`${base};[background]${subtitleFilter}[video]`;
    await encode([...videoInput,'-i',inputs.backing,'-filter_complex',graph,'-map','[video]','-map',settings.waveform?'[music]':`${audioIndex}:a:0`,...(previewStart?['-ss',String(previewStart)]:[]),'-t',String(outputSeconds),'-c:v','libx264','-preset','veryfast','-crf','23','-profile:v','main','-level:v','4.0','-pix_fmt','yuv420p','-r',String(settings.fps),'-g',String(settings.fps*2),'-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart',off],directory,outputSeconds,value=>report(Math.round(value*75)));
    await encode(['-i',off,...(previewStart?['-ss',String(previewStart)]:[]),'-i',inputs.source,'-map','0:v:0','-map','1:a:0','-t',String(outputSeconds),'-c:v','copy','-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart',on],directory,outputSeconds,value=>report(75+Math.round(value*15)));
    await encode(['-i',off,'-i',on,'-map','0:v:0','-map','0:a:0','-map','1:a:0','-c','copy','-metadata:s:a:0','title=Karaoke - vocals off','-metadata:s:a:0','handler_name=Karaoke - vocals off','-metadata:s:a:1','title=Original song - vocals on','-metadata:s:a:1','handler_name=Original song - vocals on','-disposition:a:0','default','-disposition:a:1','0','-movflags','+faststart',dual],directory,outputSeconds,value=>report(90+Math.round(value*8)));
    for(const [file,audios]of [[off,1],[on,1],[dual,2]]){const meta=await inspect(file),video=meta.streams?.find(s=>s.codec_type==='video');if(video?.codec_name!=='h264'||video.width!==settings.width||video.height!==settings.height||Math.abs(Number(video.r_frame_rate?.split('/')[0])/Number(video.r_frame_rate?.split('/')[1])-settings.fps)>.01||meta.streams.some(s=>s.codec_type==='audio'&&s.codec_name!=='aac')||meta.streams.filter(s=>s.codec_type==='audio').length!==audios||Math.abs(Number(meta.format?.duration)-outputSeconds)>.5)throw new Error('The exported karaoke video failed its media checks.');}
    report(100);return {...assets,production:'production.json',off:'vocals-off.mp4',on:'vocals-on.mp4',switchable:'switchable.mp4',lyrics:'lyrics.srt',timing:'word-timing.json',...(prepared.scenes?{storyboard:'storyboard.json'}:{}),...(prepared.song_context?{brief:'song-brief.json'}:{}),...(cover?{cover:'cover.jpg'}:{}),...(cycle?{playback:'scene-playback.json'}:{})};
  }};
}
function sceneBackgrounds(scenes,settings){
  const {fps,width,height,seconds}=settings,protectedPeople=scenes.some(scene=>scene.media==='video'),fade=protectedPeople?0:Math.round(.8*fps)/fps,starts=scenes.map((scene,i)=>i?Math.max(0,Math.round((scene.start-fade/2)*fps)/fps):0),args=[],filters=[];
  scenes.forEach((scene,i)=>{const end=i===scenes.length-1?seconds:starts[i+1]+fade,duration=end-starts[i];const rate=scene.media==='video'?scene.motion?.playback_rate||1:1;if(scene.media==='video')args.push('-stream_loop','-1','-t',String(duration*rate),'-i',scene.path);else args.push('-loop','1','-framerate',String(fps),'-t',String(duration),'-i',scene.path);filters.push(`[${i}:v]setpts=(PTS-STARTPTS)/${rate},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[b${i}]`);});
  if(protectedPeople){filters.push(scenes.map((_,i)=>`[b${i}]`).join('')+`concat=n=${scenes.length}:v=1:a=0[background]`);return {args,graph:filters.join(';')};}
  let previous='b0';
  for(let i=1;i<scenes.length;i++){const next=i===scenes.length-1?'background':'blend'+i;filters.push(`[${previous}][b${i}]xfade=transition=fade:duration=${fade}:offset=${starts[i]}[${next}]`);previous=next;}
  if(scenes.length===1)filters.push('[b0]null[background]');
  return {args,graph:filters.join(';')};
}
module.exports={createKaraokeRenderer,sceneBackgrounds};
