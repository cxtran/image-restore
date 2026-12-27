function buildSceneCycle(scenes,durations,settings){
 if(!scenes.length||scenes.length!==durations.length||durations.some(d=>!Number.isFinite(d)||d<=0||d>30))throw new Error('An animated scene has an invalid duration.');
 const {fps,width,height}=settings,args=[],filters=[],clips=[];
 scenes.forEach((scene,i)=>{const rate=scene.motion?.playback_rate||1,frames=Math.max(1,Math.round(durations[i]/rate*fps));args.push('-i',scene.path);const crop=scene.frame_crop?`crop=${scene.frame_crop.width}:${scene.frame_crop.height}:${scene.frame_crop.x}:${scene.frame_crop.y},`:'';filters.push(`[${i}:v]${crop}setpts=(PTS-STARTPTS)/${rate},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},tpad=stop_mode=clone:stop=2,trim=end_frame=${frames},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[c${i}]`);clips.push({scene:i+1,frames,seconds:frames/fps});});
 filters.push(clips.map((_,i)=>`[c${i}]`).join('')+`concat=n=${clips.length}:v=1:a=0[cycle]`);
 return {args,graph:filters.join(';'),clips,seconds:clips.reduce((sum,c)=>sum+c.seconds,0)};
}
function sceneCycleTimeline(clips,seconds,opening=0){
 const timeline=[];let time=opening,index=0;while(time<seconds-.0001){const clip=clips[index%clips.length],end=Math.min(seconds,time+clip.seconds);timeline.push({scene:clip.scene,cycle:Math.floor(index/clips.length)+1,start:Math.round(time*1000)/1000,end:Math.round(end*1000)/1000,truncated:end-time<clip.seconds-.001});time=end;index++;if(index>10000)throw new Error('Invalid scene cycle.');}
 return {mode:'ordered-cycle',order:clips.map(c=>c.scene),opening_seconds:opening,cycle_seconds:clips.reduce((n,c)=>n+c.seconds,0),song_seconds:seconds,timeline};
}
module.exports={buildSceneCycle,sceneCycleTimeline};
