// Music is generated only by the user's selected ACE-Step 1.5 model.
// All custom nodes below only fit, crossfade and mix existing audio samples.
const coverLyrics=require('./coverLyrics');
const node=(class_type,inputs)=>({class_type,inputs});
function buildArrangementWorkflow(s,id){
  const engine=require('./aceStepModels').modelFor(s.model);
  if(!/^[a-f0-9-]{36}$/i.test(id)||!Number.isFinite(s.seconds)||s.seconds<1||s.seconds>600||!['subtle','balanced','bold'].includes(s.change))throw new Error('Invalid arrangement settings');
  for(const name of [s.vocalsAudio,s.backingAudio])if(!/^studio-arrange-[a-f0-9-]{36}-(vocals|backing)\.(wav|mp3|m4a|ogg|flac)$/.test(name))throw new Error('Invalid arrangement input');
  const voiceOnly=s.mode==='voice-only', cover=s.mode==='cover'||voiceOnly;
  if(voiceOnly&&s.workflow_version!==9)throw new Error('Voice-only jobs require workflow version 9');
  const voiceChoice=cover?require('../public/cover-voices').validate(s.voice_choice):'auto';
  if(voiceOnly&&voiceChoice==='auto')throw new Error('Choose an explicit voice for voice-only mode');
  const voiceInstruction=require('../public/cover-voices').instructions(voiceChoice);
  if(s.referenceAudio&&(!cover||!/^studio-voice-[a-f0-9-]{36}\.wav$/.test(s.referenceAudio)))throw new Error('Invalid cover voice reference');
  if(cover&&voiceChoice.startsWith('reference:')&&!s.referenceAudio)throw new Error('Missing cover voice reference');
  const lyricTimed=cover&&[8,9].includes(s.workflow_version);
  const styleGuided=[7,8,9].includes(s.workflow_version);
  const languageGuided=styleGuided||s.workflow_version===6;
  const language=cover?require('../public/cover-voices').validateLanguage(s.language):'unknown';
  const languageDirection=languageGuided&&cover?(language==='unknown'?'Keep the original sung language. Do not translate.':`Sing only in ${require('../public/cover-voices').languages[language]}. Use the supplied lyrics verbatim; do not translate or invent words. Voice references supply tone only, not words or language.`):'';
  const harmony=languageGuided||s.workflow_version===5;
  const diction=lyricTimed&&language==='vi'?'Native Vietnamese diction: retain all written accents and tone marks, articulate each supplied syllable clearly, and favor intelligible words over added ad-libs. Do not romanize, translate or replace words with humming.':'';
  const clarity=harmony||cover||s.workflow_version===4,mastered=clarity||s.workflow_version===3,revised=mastered||s.workflow_version===2;
  if(revised&&!['preserve','remove-vocals'].includes(s.cleanup))throw new Error('Invalid backing cleanup');
  const graph={
    '1':node('UNETLoader',{unet_name:engine.unet,weight_dtype:'default'}),
    '2':node('DualCLIPLoader',{clip_name1:'qwen_0.6b_ace15.safetensors',clip_name2:engine.encoder,type:'ace',device:'default'}),
    '3':node('VAELoader',{vae_name:'ace_1.5_vae.safetensors'}),
    '4':node('ModelSamplingAuraFlow',{model:['1',0],shift:3}),
    '5':node('LoadAudio',{audio:s.backingAudio}),'6':node('LoadAudio',{audio:s.vocalsAudio}),
    '7':node('PhotoStudioArrangementMetadata',{audio:[voiceOnly?'6':'5',0]})
  };
  // Overlapping bounded windows avoid asking a 16 GB GPU to sample a full long song.
  const overlap=2,legacyCount=Math.max(1,Math.ceil((s.seconds-overlap)/58)),stride=(s.seconds-overlap)/legacyCount;
  const windows=lyricTimed?(coverLyrics.coverWindows(s.seconds,s.lyrics,s.lyrics_segments)||coverLyrics.estimatedLineWindows(s.seconds,s.lyrics)):Array.from({length:legacyCount},(_,i)=>({start:legacyCount===1?0:i*stride,seconds:legacyCount===1?s.seconds:stride+overlap,overlap}));
  const count=windows.length;
  // Approximate lyric allocation; the reference, rather than text timestamps, guides timing.
  const lyricWords=(s.lyrics||'').match(/\S+\s*/g)||[];
  let last,next=20;
  const add=(type,inputs)=>{const id=String(next++);graph[id]=node(type,inputs);return [id,0];};
  // The source latent still anchors chords/timing when timbre comes from another voice.
  const voiceLatent=s.referenceAudio?add('VAEEncodeAudio',{audio:add('LoadAudio',{audio:s.referenceAudio}),vae:['3',0]}):null;
  for(let i=0;i<count;i++){
    const window=windows[i],duration=window.seconds,start=window.start;
    const audio=add('TrimAudioDuration',{audio:[voiceOnly?'6':'5',0],start_index:start,duration});
    const latent=add('VAEEncodeAudio',{audio,vae:['3',0]});
    // A single whole-song key can contradict later modulations.
    const metadata=harmony?add('PhotoStudioArrangementMetadata',{audio}):['7',0];
    const position=count===1?'Complete song':i===0?'Opening section':i===count-1?'Closing section':'Middle section, not a new intro or ending';
    const direction=voiceOnly?'Follow the source vocal melody and phrase timing. Change vocal tone only; do not introduce new words or ad-libs.':harmony?'Preserve the source chord progression, bass root movement and chord-change timing. Do not reharmonize or transpose. Change instrumentation and texture within that harmony.':clarity?{subtle:'Make restrained instrumentation changes; stay close to the recorded arrangement.',balanced:'Change instrumentation to the requested style while retaining the recorded groove and harmonic progression.',bold:'Reinterpret instrumentation strongly in the requested style while following the recorded harmonic and rhythmic structure.'}[s.change]:'';
    const styleDirection=!voiceOnly&&styleGuided?{subtle:'Use restrained instrumentation changes and retain the source groove.',balanced:'Make the requested style audible through clear instrumentation changes and rhythmic accents.',bold:'Rebuild the accompaniment groove and instrumentation in the requested style. Avoid copying the source drum and guitar patterns when they conflict with that style. Keep the source tempo and chord-change timeline.'}[s.change]:'';
    const positive=add(cover?'PhotoStudioCoverText':'PhotoStudioArrangementText',{clip:['2',0],metadata,description:cover?`${s.brief}${diction?'\n'+diction:''}${lyricTimed&&!window.lyrics?'\nThis source interval is instrumental. No singing in this interval.':''}${languageDirection?'\n'+languageDirection:''}${voiceInstruction?'\nVocal style: '+voiceInstruction+'.':voiceLatent?'\nUse the supplied voice reference for vocal tone; retain the source song melody and words.':''}\n${position}, section ${i+1} of ${count}. ${voiceOnly?(window.lyrics?'Re-perform the supplied vocal in the selected voice. Only the new vocal is used; the original instrumental recording is retained.':'Keep this source interval instrumental with no singing.'):lyricTimed&&!window.lyrics?'Reinterpret this instrumental interval without singing.':'Reinterpret this song with a newly performed vocal and instrumental arrangement.'} ${voiceOnly?'Follow the source vocal melody, words and phrase timing. The instrumental is retained unchanged.':styleGuided?'Follow the source melody, sung language, chords and section timing; adapt the accompaniment rhythm to the requested style.':'Follow the source song melody, sung language, harmony, pulse and structure.'} ${direction}${styleDirection?' '+styleDirection:''}`:`${s.brief}\n${position}, section ${i+1} of ${count}. Instrumental accompaniment only, no singing, no voices. ${styleGuided?'Follow the source chords and section timing; adapt the accompaniment rhythm to the requested style.':'Follow the source harmony, pulse and musical structure.'}${styleDirection?' '+styleDirection:''}${direction?' '+direction:''}`,...(cover&&languageGuided?{language}:{}),...(cover?{lyrics:lyricTimed?(window.lyrics||'[Instrumental]'):lyricWords.slice(Math.floor(i*lyricWords.length/count),Math.floor((i+1)*lyricWords.length/count)).join('').trim()}:{}),seed:s.seed+i,seconds:duration});
    const conditioned=add('ReferenceTimbreAudio',{conditioning:positive,latent:voiceLatent||latent});
    const negative=add('ConditioningZeroOut',{conditioning:positive});
    // Partial source-latent denoising constrains the harmonic timeline beyond
    // timbre conditioning alone. Lower strengths trade style change for fidelity.
    // Keep old job schedules unchanged so persisted requests remain reproducible.
    const denoise=styleGuided?{subtle:.2,balanced:.35,bold:.7}[s.change]:harmony?{subtle:.2,balanced:.35,bold:.5}[s.change]:clarity?1:(revised?{subtle:.25,balanced:.45,bold:.7}:{subtle:.35,balanced:.65,bold:1})[s.change];
    const sample=add('KSampler',{model:['4',0],seed:s.seed+i,steps:engine.id==='ace-step-1.5'?(harmony?16:clarity?8:16):engine.steps,cfg:engine.cfg,sampler_name:'euler',scheduler:'simple',positive:conditioned,negative,latent_image:latent,denoise});
    const decoded=add('VAEDecodeAudio',{samples:sample,vae:['3',0]});
    const fitted=add('PhotoStudioFitAudio',{audio:decoded,seconds:duration});
    last=last?add('PhotoStudioCrossfadeAudio',{audio1:last,audio2:fitted,seconds:window.overlap}):fitted;
  }
  if(voiceOnly){
    const generatedVocal=add('PhotoStudioSeparateVocals',{audio:last});
    // Only the new vocal enters the mix. The retained instrumental is never
    // regenerated, source-separated again, or replaced by the model's backing.
    const backing=['5',0];
    const mixed=add('PhotoStudioArrangementMix',{vocals:[generatedVocal[0],0],backing,seconds:s.seconds,vocal_db:s.vocal_db,backing_db:s.backing_db,preserve_rate:true});
    const song=add('PhotoStudioArrangementMaster',{audio:mixed,target_lufs:-16,mode:'transparent'});
    for(const [key,type,audio,prefix] of [['10','SaveAudioMP3',song,'song'],['11','SaveAudioMP3',backing,'backing'],['12','SaveAudio',song,'song_lossless'],['13','SaveAudio',backing,'backing_lossless']])graph[key]=node(type,{audio,filename_prefix:`studio-arrange-${id}/${prefix}`,...(type==='SaveAudioMP3'?{quality:'320k'}:{})});
    return graph;
  }
  if(cover){
    const song=add('PhotoStudioArrangementMaster',{audio:last,target_lufs:-16,mode:'transparent'});
    const separated=add('PhotoStudioSeparateVocals',{audio:song});
    const backing=add('PhotoStudioArrangementMaster',{audio:[separated[0],1],target_lufs:-16,mode:'transparent'});
    for(const [key,type,audio,prefix] of [['10','SaveAudioMP3',song,'song'],['11','SaveAudioMP3',backing,'backing'],['12','SaveAudio',song,'song_lossless'],['13','SaveAudio',backing,'backing_lossless']])graph[key]=node(type,{audio,filename_prefix:`studio-arrange-${id}/${prefix}`,...(type==='SaveAudioMP3'?{quality:'320k'}:{})});
    return graph;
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
