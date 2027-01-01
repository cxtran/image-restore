const {GenerationCancelled,throwIfCancelled}=require('./generationCancellation');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const sharp = require('sharp');

function run(binary, args, { timeout = 120000, maxOutput = 32 * 1024 * 1024,signal } = {}) {
  throwIfCancelled(signal);return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const cancel=()=>{failure=new GenerationCancelled();child.kill('SIGKILL');};signal?.addEventListener('abort',cancel,{once:true});
    const chunks = []; let bytes = 0, errors = '', failure;
    const timer = setTimeout(() => { failure = new Error('Video processing timed out'); child.kill('SIGKILL'); }, timeout);
    child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > maxOutput) { failure = new Error('Video processor output exceeded its limit'); child.kill('SIGKILL'); } else chunks.push(chunk); });
    child.stderr.on('data', chunk => { errors = (errors + chunk.toString()).slice(-12000); });
    child.on('error', error => { clearTimeout(timer);signal?.removeEventListener('abort',cancel); reject(error); });
    child.on('close', code => { clearTimeout(timer);signal?.removeEventListener('abort',cancel); if (failure || code !== 0) reject(failure || new Error(`Video processor failed: ${errors || code}`)); else resolve(Buffer.concat(chunks)); });
  });
}

async function prepareVideoReference(bytes, width, height) {
  const rotated = await sharp(bytes, { limitInputPixels: 40000000 }).rotate().toBuffer();
  const background = await sharp(rotated).resize(width, height, { fit: 'cover' }).blur(24).png().toBuffer();
  const foreground = await sharp(rotated).resize(width, height, { fit: 'inside' }).png().toBuffer();
  return sharp(background).composite([{ input: foreground, gravity: 'centre' }]).png().toBuffer();
}

function createVideoMedia(options = {}) {
  const ffmpeg = options.ffmpeg || process.env.FFMPEG_BIN || 'ffmpeg';
  const ffprobe = options.ffprobe || process.env.FFPROBE_BIN || 'ffprobe';
  let availability;
  async function ensureAvailable() {
    if (!availability) availability = Promise.all([run(ffmpeg, ['-version']), run(ffprobe, ['-version'])]).catch(error => { availability = null; throw error; });
    await availability;
  }
  async function inspect(file) {
    const result = JSON.parse((await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=width,height,avg_frame_rate,nb_frames,nb_read_frames:stream_side_data=rotation:format=duration', '-of', 'json', file])).toString());
    const stream = result.streams?.[0];
    if (!stream) throw new Error('No video stream was returned');
    const [numerator, denominator] = String(stream.avg_frame_rate).split('/').map(Number);
    const rotation = Number(stream.side_data_list?.find(data => data.rotation !== undefined)?.rotation || 0);
    const rotated = Math.abs(rotation) % 180 === 90;
    return { width: rotated ? stream.height : stream.width, height: rotated ? stream.width : stream.height,
      fps: numerator / denominator, frames: Number(stream.nb_frames) || Number(stream.nb_read_frames), duration: Number(result.format?.duration) };
  }
  async function lastFrame(file, known) {
    const info = known || await inspect(file);
    if (!Number.isSafeInteger(info.frames) || info.frames < 1) throw new Error('Unable to locate the final video frame');
    return frameAt(file,info.frames-1,info);
  }
  async function frameAt(file, index, known) {
    const info=known||await inspect(file);
    if(!Number.isSafeInteger(index)||index<0||!Number.isSafeInteger(info.frames)||index>=info.frames)throw new Error('Unable to locate the video continuation frame');
    return run(ffmpeg, ['-v', 'error', '-nostdin', '-i', file, '-vf', `select=eq(n\\,${index})`, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1']);
  }
  async function prepareControl(input,output,settings,control={}) {
    const {width,height,fps,frames}=settings;
    if(![width,height,fps,frames].every(Number.isSafeInteger)||width<16||height<16||width>1280||height>1280||fps<1||fps>30||frames<1||frames>151)throw new Error('Invalid motion-guide dimensions or length');
    await run(ffmpeg,['-v','error','-nostdin','-y','-i',input,'-map','0:v:0','-t','6','-vf',`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps},tpad=stop_mode=clone:stop_duration=6`,'-frames:v',String(frames),'-an','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-map_metadata','-1','-movflags','+faststart',output],{timeout:120000,signal:control.signal});
  }
  async function assemble(files, settings, output,control={}) {
    if (!files.length) throw new Error('No video sections to assemble');
    const { width, height, fps, target_frames: targetFrames, transition_frames: overlap } = settings;
    const canvasWidth=settings.assembly_width||width,canvasHeight=settings.assembly_height||height;
    const outputFps=settings.output_fps||fps,outputFrames=Math.round(targetFrames/fps*outputFps);
    const args = ['-v', 'error', '-nostdin', '-y']; files.forEach(file => args.push('-i', file));
    const filters = [];
    files.forEach((_file, index) => {
      // Fill the actual export canvas without cropping the subject or inheriting
      // a portrait rotation tag. The tiny native/export aspect difference is
      // filled with a blurred background rather than stretching the image.
      filters.push(`[${index}:v]split=2[b${index}][f${index}]`);
      filters.push(`[b${index}]scale=${canvasWidth}:${canvasHeight}:force_original_aspect_ratio=increase,crop=${canvasWidth}:${canvasHeight},gblur=sigma=24[bg${index}]`);
      filters.push(`[f${index}]scale=${canvasWidth}:${canvasHeight}:force_original_aspect_ratio=decrease[fg${index}]`);
      // Normalize decoded frame timestamps from the planned frame index. A
      // slightly short MP4 final-packet duration must not make fps discard a
      // valid terminal frame before a join (observed on FFmpeg 5.1).
      filters.push(`[bg${index}][fg${index}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p,trim=start_frame=${index ? 1 : 0}:end_frame=${settings.segments[index].frames},settb=1/${fps},setpts=N[v${index}]`);
    });
    let current = 'v0', frames = settings.segments[0].frames;
    for (let index = 1; index < files.length; index++) {
      const next = `join${index}`, offset = (frames - overlap) / fps;
      filters.push(`[${current}][v${index}]xfade=transition=fade:duration=${overlap / fps}:offset=${offset}[${next}]`);
      frames += settings.segments[index].frames - 1 - overlap; current = next;
    }
    filters.push(`[${current}]trim=end_frame=${targetFrames},setpts=PTS-STARTPTS,scale=${width}:${height}:flags=lanczos,fps=${outputFps}[export]`);current='export';
    args.push('-filter_complex_threads', '1', '-filter_complex', filters.join(';'), '-map', `[${current}]`, '-an', '-frames:v', String(outputFrames), '-r', String(outputFps),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-map_metadata', '-1', '-metadata:s:v:0', 'rotate=0', output);
    await run(ffmpeg, args, { timeout: 600000,signal:control.signal });
    const actual = await inspect(output);
    if (actual.width !== width || actual.height !== height || actual.frames !== outputFrames || Math.abs(actual.fps - outputFps) > 0.01) throw Object.assign(new Error(`Video export mismatch: expected ${width}x${height}, ${outputFrames} frames at ${outputFps} FPS; received ${actual.width}x${actual.height}, ${actual.frames} frames at ${actual.fps} FPS`),{code:'VIDEO_EXPORT_MISMATCH'});
    if ((await fs.stat(output)).size > 512 * 1024 * 1024) throw new Error('Video exceeds storage limit');
    return actual;
  }
  return { ensureAvailable, inspect, lastFrame, frameAt, assemble, prepareControl };
}

module.exports = { createVideoMedia, prepareVideoReference, run };
