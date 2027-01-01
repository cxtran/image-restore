const fs=require('fs');
const {models,installedModels}=require('../utils/aceStepModels');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
(async()=>{
  const base=(process.env.COMFYUI_URL||'https://comfyui.photokia.com').replace(/\/$/,'');
  const response=await fetch(base+'/object_info',{signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error('ComfyUI schema HTTP '+response.status);
  const info=await response.json(),installed=installedModels(info),errors=[];
  const id='11111111-1111-4111-a111-111111111111';
  if(process.argv.includes('--require-xl'))for(const model of models)if(!installed.some(item=>item.id===model.id))errors.push('Missing engine: '+model.id);
  for(const model of installed)for(const mode of ['cover','accompaniment','voice-only']){
    const graph=buildArrangementWorkflow({model:model.id,mode,workflow_version:mode==='voice-only'?9:8,language:'vi',voice_choice:mode==='voice-only'?'ai:clear-tenor':'auto',cleanup:'preserve',seconds:20,change:'balanced',brief:'Schema validation only',lyrics:'User-supplied text placeholder',seed:1,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.wav`,backingAudio:`studio-arrange-${id}-backing.wav`},id);
    for(const [nodeId,node]of Object.entries(graph)){
      const label=model.id+'/'+mode+'/'+nodeId+' '+node.class_type,schema=info[node.class_type];
      if(!schema){errors.push(label+': missing node');continue;}
      for(const [field,def]of Object.entries(schema.input?.required||{}))if(!(field in node.inputs)&&!Object.hasOwn(def[1]||{},'default'))errors.push(label+': missing '+field);
      for(const [field,value]of Object.entries(node.inputs)){
        const def=schema.input?.required?.[field]||schema.input?.optional?.[field];
        if(!def){errors.push(label+': unknown input '+field);continue;}
        if(Array.isArray(value)&&value.length===2&&typeof value[0]==='string'&&Number.isInteger(value[1])){
          const source=graph[value[0]],output=source&&info[source.class_type]?.output?.[value[1]];
          if(!source||!output)errors.push(label+': invalid link '+field);
          else if(typeof def[0]==='string'&&!['*','COMBO'].includes(def[0])&&output!==def[0])errors.push(label+': link type '+field+' '+output+' vs '+def[0]);
        }else{
          const options=Array.isArray(def[0])?def[0]:def[1]?.options;
          // Job-specific input audio is uploaded immediately before submission.
          if(Array.isArray(options)&&!options.includes(value)&&!(node.class_type==='LoadAudio'&&field==='audio'))errors.push(label+': unsupported '+field);
          if(typeof value==='number'&&((def[1]?.min!==undefined&&value<def[1].min)||(def[1]?.max!==undefined&&value>def[1].max)))errors.push(label+': out of range '+field);
        }
      }
    }
  }
  const report={time:new Date().toISOString(),installed:installed.map(({id,name})=>({id,name})),errors,execution:'Schema inspection only; no music generated'};
  fs.mkdirSync('data/audio-template-audit-20261228',{recursive:true});
  fs.writeFileSync('data/audio-template-audit-20261228/deployment-schema-check.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));if(errors.length)process.exitCode=1;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
