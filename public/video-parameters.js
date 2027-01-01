(function(root){
  'use strict';
  const creative={lens:'Camera lens',aperture:'Aperture',lighting:'Lighting',palette:'Color palette',camera_movement:'Camera movement',motion_strength:'Motion strength',mood:'Mood'};
  const durations=[2,3,5,6,8,10,15,20,30,60],rates=[12,16,24,25,30,60],resolutions=['native','720p','1080p','1440p','2160p'];
  function error(message){throw Object.assign(new Error(message),{status:400});}
  function resolve(prompt,input={},nativeFps=16){
    if(!input||typeof input!=='object'||Array.isArray(input))error('Choose valid video parameters.');
    const defaults={aspect_ratio:input.aspect_ratio??'16:9',seconds:Number(input.seconds??3),resolution:input.resolution??'native',frame_rate:String(input.frame_rate??'native')};
    for(const key of Object.keys(creative)){
      if(input[key]!==undefined&&typeof input[key]!=='string')error('Video parameter descriptions must be text.');
      defaults[key]=(input[key]||'').trim();if(defaults[key].length>240)error('Keep each video parameter under 240 characters.');
    }
    if(!['auto','16:9','9:16','1:1'].includes(defaults.aspect_ratio)||!durations.includes(defaults.seconds)||!resolutions.includes(defaults.resolution)||(defaults.frame_rate!=='native'&&!rates.includes(Number(defaults.frame_rate))))error('Choose a supported frame, duration, resolution and frame rate.');
    const values={...defaults},overrides=[];
    const set=(key,value)=>{values[key]=value;if(!overrides.includes(key))overrides.push(key);};
    const text=String(prompt||'');
    const aliases={'camera lens':'lens',lens:'lens','focal length':'lens',aperture:'aperture',lighting:'lighting','color palette':'palette','colour palette':'palette',palette:'palette','camera movement':'camera_movement','camera motion':'camera_movement','motion strength':'motion_strength',mood:'mood'};
    const labels=[...Object.keys(aliases),'aspect ratio','resolution','frame rate','fps','video duration','duration','video length'].join('|');
    const matches=[...text.matchAll(new RegExp(`\\b(${labels})\\s*[:=]\\s*`,'gi'))];
    for(let i=0;i<matches.length;i++){
      const match=matches[i];if(!aliases[match[1].toLowerCase()])continue;const value=text.slice(match.index+match[0].length,matches[i+1]?.index??text.length).split(/[;|\n]/)[0].replace(/[\s,;.]+$/,'').trim();
      if(value)set(aliases[match[1].toLowerCase()],value.slice(0,240));
    }
    if(!overrides.includes('lens')){const m=text.match(/\b(\d{1,3}(?:\.\d+)?)\s*mm\b/i);if(m)set('lens',m[1]+'mm');}
    if(!overrides.includes('aperture')){const m=text.match(/\bf\s*\/\s*(\d{1,2}(?:\.\d+)?)/i);if(m)set('aperture','f/'+m[1]);}
    const natural={camera_movement:/\b(?:static camera|locked[- ]off camera|(?:slow\s+)?(?:backward|forward) tracking|(?:slow\s+)?(?:pan|tilt) (?:left|right|up|down)|dolly (?:in|out)|orbiting camera|handheld camera)\b/i,lighting:/\b(?:warm afternoon sunlight|cool moonlight|soft studio lighting|golden[- ]hour (?:light|sunlight)|overcast daylight|neon lighting)\b/i,mood:/\b(?:romantic|nostalgic|peaceful|ominous|joyful|melancholic|horror|tense|dreamlike)\b/gi};
    for(const [key,pattern]of Object.entries(natural))if(!overrides.includes(key)){const found=text.match(pattern);if(found)set(key,found.join(', '));}
    // If prose clearly supplies a lighting/camera direction, omit the competing
    // form default even when it is not one of the short preset phrases above.
    for(const [key,pattern]of Object.entries({lighting:/\b(?:lighting|sunlight|moonlight|daylight|candlelight|backlit|sunset|sunrise)\b/i,camera_movement:/\bcamera\b[^.!?\n;]{0,80}\b(?:move\w*|pan\w*|tilt\w*|track\w*|dolly|orbit\w*|zoom\w*|crane)\b/i})){
      if(!overrides.includes(key)){const sentence=text.split(/[.!?\n;]/).find(part=>pattern.test(part));if(sentence)set(key,sentence.trim().slice(0,240));}
    }
    const ratio=text.match(/\b(?:aspect\s*ratio|frame|format)\s*[:=]\s*(\d+\s*:\s*\d+)/i)||text.match(/\b(16:9|9:16|1:1|4:3|3:4|21:9)\b/);
    if(ratio)set('aspect_ratio',ratio[1].replace(/\s/g,''));
    if(/\b(?:aspect\s*ratio|frame)\s*[:=]\s*(?:auto|match photo)\b/i.test(text))set('aspect_ratio','auto');
    const resolutionLabel=text.match(/\b(?:resolution|export(?: resolution)?)\s*[:=]\s*(native|\d{3,4}p|\d+k|uhd|full hd|fhd|qhd|hd)\b/i);
    const size=text.match(/\b(?:resolution|export(?: resolution)?)\s*[:=]\s*(\d{3,4})\s*[x×]\s*(\d{3,4})\b/i)||(!resolutionLabel?text.match(/\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/i):null);
    if(size){
      const w=Number(size[1]),h=Number(size[2]),short=Math.min(w,h),long=Math.max(w,h);
      const resolution=({720:'720p',1080:'1080p',1440:'1440p',2160:'2160p'})[short];
      if(!resolution||(w!==h&&long!==({720:1280,1080:1920,1440:2560,2160:3840})[short]))error('Prompt resolution must be a supported 720p, 1080p, 1440p or 2160p landscape, portrait or square size.');
      const aspect=w===h?'1:1':w>h?'16:9':'9:16';
      if(ratio&&values.aspect_ratio!==aspect)error('The prompt aspect ratio and resolution dimensions conflict.');
      set('resolution',resolution);if(!ratio)set('aspect_ratio',aspect);
    }else{
      const m=resolutionLabel||text.match(/\b(\d{3,4}p)\b/i)||text.match(/\b(?:in\s+)(\d+k)\b/i)||text.match(/\b(\d+k)\s+(?:video|resolution|output|export)\b/i);
      if(m)set('resolution',({'4k':'2160p',uhd:'2160p','full hd':'1080p',fhd:'1080p',qhd:'1440p',hd:'720p'})[m[1].toLowerCase()]||m[1].toLowerCase());
    }
    const fps=text.match(/\b(?:fps|frame\s*rate)\s*[:=]\s*(\d+(?:\.\d+)?)/i)||text.match(/\b(\d+(?:\.\d+)?)\s*(?:fps|frames?\s*per\s*second)\b/i);
    if(fps)set('frame_rate',fps[1]);
    if(/\b(?:fps|frame\s*rate)\s*[:=]\s*native\b/i.test(text))set('frame_rate','native');
    if(/\b(?:resolution|export)\s*[:=]\s*native\b/i.test(text))set('resolution','native');
    const duration=text.match(/\b(?:video\s*duration|duration|video\s*length|length)\s*[:=]\s*(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*(?:seconds?|secs?|s)\b/i)||text.match(/\b(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*[- ]?\s*(?:seconds?|secs?)\s*(?:long\s+)?(?:video|clip)\b/i);
    if(duration){if(duration[2]&&Number(duration[1])>Number(duration[2]))error('The duration range must end at or above its start.');set('seconds',Number(duration[2]||duration[1]));}
    if(!['auto','16:9','9:16','1:1'].includes(values.aspect_ratio))error('Prompt aspect ratio must be 16:9, 9:16 or 1:1.');
    if(!durations.includes(values.seconds))error('Prompt duration must be one of: '+durations.join(', ')+' seconds. For a range, its upper end is used.');
    if(!resolutions.includes(values.resolution))error('Prompt export resolution must be native, 720p, 1080p, 1440p or 2160p (4K).');
    const outputFps=values.frame_rate==='native'?nativeFps:Number(values.frame_rate);
    if(!rates.includes(outputFps))error('Prompt frame rate must be 12, 16, 24, 25, 30 or 60 FPS.');
    const directions=Object.keys(creative).filter(key=>values[key]&&!overrides.includes(key)).map(key=>`${creative[key]}: ${values[key]}.`);
    const generationPrompt=directions.length?`Scene prompt (takes priority):\n${text.trim()}\n\nAdditional visual defaults only where the scene prompt does not specify otherwise:\n${directions.join('\n')}`:text.trim();
    return {defaults,values,overrides,output_fps:outputFps,generation_prompt:generationPrompt};
  }
  function exportSize(width,height,resolution){
    if(resolution==='native')return [width,height];
    const short=Number(resolution.slice(0,-1)),long=({720:1280,1080:1920,1440:2560,2160:3840})[short];
    if(!long)error('Choose a supported export resolution.');
    const maxW=width===height?short:width>height?long:short,maxH=width===height?short:width>height?short:long,scale=Math.min(maxW/width,maxH/height);
    return [Math.max(2,Math.round(width*scale/2)*2),Math.max(2,Math.round(height*scale/2)*2)];
  }
  const api={creative,durations,rates,resolutions,resolve,exportSize};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PhotokiaVideoParameters=api;
})(typeof window==='object'?window:globalThis);
