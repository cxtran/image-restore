// Music is generated only by the user's selected ACE-Step 1.5 model.
// All custom nodes below only fit, crossfade and mix existing audio samples.
const node=(class_type,inputs)=>({class_type,inputs});
function buildArrangementWorkflow(s,id){
  if(!/^[a-f0-9-]{36}$/i.test(id)||!Number.isFinite(s.seconds)||s.seconds<1||s.seconds>600||!['subtle','balanced','bold'].includes(s.change))throw new Error('Invalid arrangement settings');
  for(const name of [s.vocalsAudio,s.backingAudio])if(!/^studio-arrange-[a-f0-9-]{36}-(vocals|backing)\.(wav|mp3|m4a|ogg|flac)$/.test(name))throw new Error('Invalid arrangement input');
  const clarity=s.workflow_version===4,mastered=clarity||s.workflow_version===3,revised=mastered||s.workflow_version===2;
  if(revised&&!['preserve','remove-vocals'].includes(s.cleanup))throw new Error('Invalid backing cleanup');
  const graph={
    '1':node('UNETLoader',{unet_name:'acestep_v1.5_turbo.safetensors',weight_dtype:'default'}),
    '2':node('DualCLIPLoader',{clip_name1:'qwen_0.6b_ace15.safetensors',clip_name2:'qwen_1.7b_ace15.safetensors',type:'ace',device:'default'}),
    '3':node('VAELoader',{vae_name:'ace_1.5_vae.safetensors'}),
    '4':node('ModelSamplingAuraFlow',{model:['1',0],shift:3}),
    '5':node('LoadAudio',{audio:s.backingAudio}),'6':node('LoadAudio',{audio:s.vocalsAudio}),
    '7':node('PhotoStudioArrangementMetadata',{audio:['5',0]})
  };
  // Overlapping bounded windows avoid asking a 16 GB GPU to sample a full long song.
  const overlap=2,count=Math.max(1,Math.ceil((s.seconds-overlap)/58)),stride=(s.seconds-overlap)/count;
  let last,next=20;
  const add=(type,inputs)=>{const id=String(next++);graph[id]=node(type,inputs);return [id,0];};
  for(let i=0;i<count;i++){
    const duration=count===1?s.seconds:stride+overlap,start=count===1?0:i*stride;
    const audio=add('TrimAudioDuration',{audio:['5',0],start_index:start,duration});
    const latent=add('VAEEncodeAudio',{audio,vae:['3',0]});
    const position=count===1?'Complete song':i===0?'Opening section':i===count-1?'Closing section':'Middle section, not a new intro or ending';
    const direction=clarity?{subtle:'Make restrained instrumentation changes; stay close to the recorded arrangement.',balanced:'Change instrumentation to the requested style while retaining the recorded groove and harmonic progression.',bold:'Reinterpret instrumentation strongly in the requested style while following the recorded harmonic and rhythmic structure.'}[s.change]:'';
    const positive=add('PhotoStudioArrangementText',{clip:['2',0],metadata:['7',0],description:`${s.brief}\n${position}, section ${i+1} of ${count}. Instrumental accompaniment only, no singing, no voices. Follow the source harmony, pulse and musical structure.${direction?' '+direction:''}`,seed:s.seed+i,seconds:duration});
    const conditioned=add('ReferenceTimbreAudio',{conditioning:positive,latent});
    const negative=add('ConditioningZeroOut',{conditioning:positive});
    // Turbo cover conditioning retains the source through ReferenceTimbreAudio.
    // Use its full eight-step schedule rather than partially denoising the
    // separated recording, which can retain the source's separation artifacts.
    const denoise=clarity?1:(revised?{subtle:.25,balanced:.45,bold:.7}:{subtle:.35,balanced:.65,bold:1})[s.change];
    const sample=add('KSampler',{model:['4',0],seed:s.seed+i,steps:clarity?8:16,cfg:1,sampler_name:'euler',scheduler:'simple',positive:conditioned,negative,latent_image:latent,denoise});
    const decoded=add('VAEDecodeAudio',{samples:sample,vae:['3',0]});
    const fitted=add('PhotoStudioFitAudio',{audio:decoded,seconds:duration});
    last=last?add('PhotoStudioCrossfadeAudio',{audio1:last,audio2:fitted,seconds:overlap}):fitted;
  }
  // A second source-separation pass can erase instruments and introduce watery
  // artifacts. Keep the model output intact unless the user hears vocal bleed.
  const clean=!revised||s.cleanup==='remove-vocals'?[add('PhotoStudioSeparateVocals',{audio:last})[0],1]:last;
  const mastering=clarity?{mode:'transparent'}:{};
  const backing=mastered?add('PhotoStudioArrangementMaster',{audio:clean,target_lufs:-16,...mastering}):clean;
  const vocals=mastered?add('PhotoStudioArrangementMaster',{audio:['6',0],target_lufs:-16,...mastering}):['6',0];
  const mixed=add('PhotoStudioArrangementMix',{vocals,backing,seconds:s.seconds,vocal_db:s.vocal_db,backing_db:s.backing_db,...(mastered?{preserve_rate:true}:{})});
  const song=mastered?add('PhotoStudioArrangementMaster',{audio:mixed,target_lufs:-16,...mastering}):mixed;
  graph['10']=node('SaveAudioMP3',{audio:song,filename_prefix:`studio-arrange-${id}/song`,quality:'320k'});
  graph['11']=node('SaveAudioMP3',{audio:backing,filename_prefix:`studio-arrange-${id}/backing`,quality:'320k'});
  if(mastered){
    graph['12']=node('SaveAudio',{audio:song,filename_prefix:`studio-arrange-${id}/song_lossless`});
    graph['13']=node('SaveAudio',{audio:backing,filename_prefix:`studio-arrange-${id}/backing_lossless`});
  }
  return graph;
}
module.exports={buildArrangementWorkflow};
