// These percentages measure work inside a named stage, never time remaining.
function createArrangementProgress(graph={}) {
  const samplers=Object.entries(graph).filter(([,node])=>node.class_type==='KSampler')
    .map(([id],index)=>({id,index}));
  const observed=new Map();
  let active=null,current=null;
  const processing=label=>({progress:null,progress_scope:'processing',progress_label:label,status:label});
  return {
    state:()=>current,
    event(type,data={}) {
      if(type==='connection_lost'){current=processing('Waiting for live progress updates');return;}
      if(type==='execution_start'){current=processing('Preparing audio models');return;}
      if(type==='execution_cached'){
        return;
      }
      if(type==='executing'){
        const next=data.node==null?null:String(data.node);
        if(next===active)return;
        active=next;
        const kind=graph[active]?.class_type;
        if(kind==='KSampler')current=processing('Starting the next audio generation section');
        else current=processing(kind==='PhotoStudioSeparateVocals'?'Separating vocals':kind==='PhotoStudioArrangementMaster'?'Mastering audio':kind==='PhotoStudioArrangementMix'?'Mixing vocals and backing':kind==='SaveAudio'||kind==='SaveAudioMP3'?'Exporting audio files':kind==='VAEDecodeAudio'||kind==='PhotoStudioFitAudio'||kind==='PhotoStudioCrossfadeAudio'?'Rendering and joining audio':active?'Preparing source audio':'Audio processing finished; preparing downloads');
        return;
      }
      if(type!=='progress'||!Number.isFinite(data.value)||!Number.isFinite(data.max)||data.max<=0)return;
      const sampler=samplers.find(node=>node.id===String(data.node??active));
      if(!sampler||sampler.id!==active)return;
      const fraction=Math.max(0,Math.min(1,data.value/data.max));
      if(fraction<(observed.get(sampler.id)||0))return;
      observed.set(sampler.id,fraction);
      const percent=Math.floor(100*fraction);
      current={progress:percent,progress_scope:'generation',progress_label:'Generating audio',
        status:`Generating audio · section ${sampler.index+1}/${samplers.length} · ${Math.min(data.value,data.max)}/${data.max} steps · ${percent}% of this section`};
    }
  };
}

function fileProgress({kind,index,count,loaded=0,total=null,checking=false}) {
  const label={song:'MP3 song',backing:'MP3 backing',song_flac:'lossless song',backing_flac:'lossless backing'}[kind]||'audio';
  total=Number.isFinite(total)&&total>0?total:null;
  loaded=Number.isFinite(loaded)?Math.max(0,total?Math.min(total,loaded):loaded):0;
  const percent=total?Math.floor(100*loaded/total):null;
  const format=bytes=>bytes>=1000000?`${(bytes/1000000).toFixed(1)} MB`:`${Math.round(bytes/1000)} KB`;
  const progress_label=(checking?'Checking ':'Downloading ')+label;
  return {phase:'saving',progress:checking?null:percent,progress_scope:checking?'validation':'transfer',progress_label,
    transfer:{file_index:index+1,file_count:count,completed_files:index,loaded_bytes:loaded,total_bytes:total},
    status:`${progress_label} · file ${index+1}/${count}`+(checking?'':total?` · ${format(loaded)} / ${format(total)} (${percent}% of this file)`:loaded?` · ${format(loaded)} received`:' · waiting for file size')};
}
module.exports={createArrangementProgress,fileProgress};
