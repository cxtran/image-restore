const fs=require('fs/promises');
const path=require('path');
const {run}=require('../utils/videoMedia');
const {fail}=require('../utils/musicVideoProject');
function createMusicVideoMedia(options={}) {
  const ffmpeg=options.ffmpeg||process.env.FFMPEG_BIN||'ffmpeg',ffprobe=options.ffprobe||process.env.FFPROBE_BIN||'ffprobe';
  const execute=options.run||run;
  const safeInput=['-protocol_whitelist','file,pipe'];
  async function inspect(file) {
    const data=JSON.parse((await execute(ffprobe,['-v','error',...safeInput,'-show_entries','format=duration:stream=codec_type,codec_name,sample_rate,channels,width,height,avg_frame_rate:stream_disposition=attached_pic','-of','json',file],{timeout:30000})).toString());
    return {...data,duration:Number(data.format?.duration)};
  }
  async function audio(file) {
    const meta=await inspect(file),stream=meta.streams?.find(s=>s.codec_type==='audio');
    if(!stream||meta.streams.some(s=>s.codec_type==='video'&&!s.disposition?.attached_pic)||!Number.isFinite(meta.duration)||meta.duration<1||meta.duration>600) throw fail('Upload audio only, between 1 second and 10 minutes.');
    const pcm=await execute(ffmpeg,['-v','error','-nostdin',...safeInput,'-i',file,'-vn','-ac','1','-ar','8000','-f','f32le','pipe:1'],{timeout:120000,maxOutput:20*1024*1024});
    const count=Math.floor(pcm.length/4),window=80,energies=[],peaks=[];
    for(let i=0;i<count;i+=window) {let sum=0,peak=0;for(let j=i;j<Math.min(count,i+window);j++){const v=Math.abs(pcm.readFloatLE(j*4));sum+=v*v;peak=Math.max(peak,v);} energies.push(Math.sqrt(sum/window));peaks.push(peak);}
    const waveform=[];const stride=Math.max(1,Math.ceil(peaks.length/1600));
    for(let i=0;i<peaks.length;i+=stride)waveform.push(Number(Math.max(...peaks.slice(i,i+stride)).toFixed(4)));
    const silence=[];let silent=null;
    for(let i=0;i<=energies.length;i++) {if(i<energies.length&&energies[i]<.003){silent??=i/100;}else if(silent!==null){if(i/100-silent>=.3)silence.push({start:silent,end:Math.min(meta.duration,i/100)});silent=null;}}
    // Simple onset autocorrelation. These are estimates, never vocal/verse classifications.
    const onset=energies.map((v,i)=>Math.max(0,v-(energies[i-1]||0))),scores=[];
    for(let lag=33;lag<=100;lag++){let score=0;for(let i=lag;i<onset.length;i++)score+=onset[i]*onset[i-lag];scores.push({lag,score});}
    scores.sort((a,b)=>b.score-a.score);const best=scores[0],bpm=best?.score>.001?Math.round(6000/best.lag):null;
    const beats=[];if(bpm){const interval=60/bpm;let phase=0,max=0;for(let i=0;i<Math.min(onset.length,Math.round(interval*100));i++){let score=0;for(let j=i;j<onset.length;j+=Math.round(interval*100))score+=onset[j];if(score>max){max=score;phase=i/100;}}for(let t=phase;t<meta.duration;t+=interval)beats.push(Number(t.toFixed(3)));}
    return {duration:meta.duration,sample_rate:Number(stream.sample_rate),channels:stream.channels,waveform,peak:Math.max(0,...waveform),silence,bpm,beats,beat_detection:'estimated onset autocorrelation; review manually',sections:[],vocal_sections:null};
  }
  async function fitAudio(file,output,seconds) {
    await execute(ffmpeg,['-v','error','-nostdin','-y',...safeInput,'-i',file,'-af','apad','-t',String(seconds),'-c:a','pcm_s16le',output],{timeout:180000});
    const actual=await inspect(output);if(Math.abs(actual.duration-seconds)>.025)throw new Error('Separated audio timing mismatch');
  }
  async function compose({project,clips,audio,output,format='h264',work,signal}) {
    const fps=project.settings.fps,height=project.settings.height,ratio=project.settings.ratio.split(':').map(Number),width=Math.round(height*ratio[0]/ratio[1]/2)*2;
    const soundtrack=await inspect(audio),duration=soundtrack.duration;
    if(!Number.isFinite(duration)||duration<=0||duration>600||!clips.length)throw fail('Add generated scenes and a valid soundtrack before export.');
    const targetFrames=Math.ceil(duration*fps),args=['-v','error','-nostdin','-y','-f','lavfi','-i',`color=c=black:s=${width}x${height}:r=${fps}:d=${targetFrames/fps}`];
    for(const clip of clips) args.push(...safeInput,'-i',clip.file);
    args.push(...safeInput,'-i',audio);
    const filters=[];let current='0:v';
    for(let i=0;i<clips.length;i++) {
      const c=clips[i],start=Math.round(c.start*fps)/fps,len=Math.round(c.duration*fps)/fps;
      if(start>=duration || start+len>duration+1/fps || len<=0)throw fail('Clip timing exceeds the soundtrack.');
      const transition=c.transition||'cut',fade=Math.min(.3,len/3),following=clips.slice(i+1).find(n=>(n.track||'video')===(c.track||'video')&&Math.abs(n.start-(c.start+c.duration))<1/fps);
      // Hold the outgoing frame under the incoming alpha fade. Timeline positions and master duration never move.
      const overhang=following?.transition==='dissolve'?Math.min(.3,following.duration/3):0;
      filters.push(`[${i+1}:v]fps=${fps},trim=start=${c.in}:duration=${len},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=${overhang},format=yuva420p${transition==='dissolve'?`,fade=t=in:st=0:d=${fade}:alpha=1`:['black','white'].includes(transition)?`,fade=t=in:st=0:d=${fade}:color=${transition}`:transition==='blur'?',gblur=sigma=1':''},setpts=PTS+${start}/TB[clip${i}]`);
      filters.push(`[${current}][clip${i}]overlay=eof_action=pass:enable='gte(t,${start})*lt(t,${start+len+overhang})'[layer${i}]`);current=`layer${i}`;
    }
    filters.push(`[${current}]format=yuv420p[out]`);
    let subtitleIndex=null;
    if(project.settings.subtitles && project.lyrics.length && format!=='webm') {
      const stamp=t=>{const ms=Math.round(t*1000);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
      const subtitle=path.join(work,'lyrics.srt');await fs.writeFile(subtitle,project.lyrics.map((l,i)=>`${i+1}\n${stamp(l.start)} --> ${stamp(l.end)}\n${l.text.replace(/\r/g,'').replace(/\n\s*\n/g,'\n')}\n`).join('\n'),'utf8');
      subtitleIndex=clips.length+2;args.push('-i',subtitle);
    }
    args.push('-filter_complex_threads','1','-filter_complex',filters.join(';'),'-map','[out]','-map',`${clips.length+1}:a:0`);
    if(subtitleIndex!==null)args.push('-map',`${subtitleIndex}:s:0`,'-c:s','mov_text');
    const codec={h264:'libx264',h265:'libx265',webm:'libvpx-vp9'}[format];
    if(!codec)throw fail('Choose H.264, H.265 or WebM.');
    args.push('-c:v',codec,...(format==='webm'?['-deadline','good','-cpu-used','4','-crf','30','-b:v','0']:['-preset','veryfast','-crf','20']),'-c:a',format==='webm'?'libopus':'aac','-b:a','192k','-af',`apad,atrim=duration=${duration},asetpts=PTS-STARTPTS`,'-t',String(duration),'-r',String(fps));
    if(format!=='webm')args.push('-movflags','+faststart');
    args.push('-map_metadata','-1',output);
    await execute(ffmpeg,args,{timeout:60*60*1000,maxOutput:1024*1024,signal});
    const actual=await inspect(output);
    if(Math.abs(actual.duration-duration)>Math.max(.1,1/fps))throw new Error('Export timing differs from the soundtrack');
    return {duration:actual.duration,width,height,fps,format};
  }
  async function available(){await Promise.all([execute(ffmpeg,['-version']),execute(ffprobe,['-version'])]);return true;}
  async function formats(){const encoders=(await execute(ffmpeg,['-hide_banner','-encoders'])).toString();return Object.entries({h264:'libx264',h265:'libx265',webm:'libvpx-vp9'}).filter(([key,codec])=>new RegExp('\\b'+codec+'\\b').test(encoders)&&new RegExp('\\b'+(key==='webm'?'libopus':'aac')+'\\b').test(encoders)).map(([key])=>key);}
  return {inspect,audio,fitAudio,compose,available,formats};
}
module.exports={createMusicVideoMedia};
