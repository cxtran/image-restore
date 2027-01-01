require('dotenv').config();
const fs=require('fs'),{videoModels,buildVideoWorkflow,installedVideoModels,videoWorkflowVariants}=require('../utils/videoWorkflow');
(async()=>{
 const base=(process.env.COMFYUI_URL||'https://comfyui.photokia.com').replace(/\/$/,''),graphs=videoModels.filter(m=>!m.retired).flatMap(model=>videoWorkflowVariants(model).map(variant=>({model:model.id,graph:buildVideoWorkflow({model:model.id,prompt:'Read-only schema validation',width:512,height:288,frames:33,seed:1,...variant},'schema-check')})));
 const types=[...new Set(graphs.flatMap(item=>Object.values(item.graph).map(node=>node.class_type)))],info={},errors=[];
 await Promise.all(types.map(async type=>{const response=await fetch(base+'/object_info/'+type,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error(type+' HTTP '+response.status);info[type]=(await response.json())[type];}));
 for(const {model,graph}of graphs)for(const [id,node]of Object.entries(graph)){
  const schema=info[node.class_type];if(!schema){errors.push(model+': missing node '+node.class_type);continue;}
  for(const [key,field]of Object.entries(schema.input?.required||{}))if(!(key in node.inputs)&&!Object.hasOwn(field?.[1]||{},'default'))errors.push(model+': missing '+node.class_type+'.'+key);
  for(const [key,value]of Object.entries(node.inputs)){
   const field=schema.input?.required?.[key]||schema.input?.optional?.[key];if(!field)continue;
   if(Array.isArray(value)&&typeof value[0]==='string'){
    const upstream=graph[value[0]],outputs=info[upstream?.class_type]?.output;if(!upstream||!outputs?.[value[1]])errors.push(model+': invalid link '+id+'.'+key);
    else if(typeof field[0]==='string'&&!['*','COMBO','COMFY_DYNAMICCOMBO_V3'].includes(field[0])&&outputs[value[1]]!==field[0])errors.push(model+': link type mismatch '+id+'.'+key);
   }else{
    if((node.class_type==='LoadImage'&&key==='image')||(node.class_type==='LoadVideo'&&key==='file'))continue; // Placeholder only; no image is uploaded or sampled.
    const values=Array.isArray(field[0])?field[0]:field[1]?.options,options=values?.map(item=>typeof item==='object'?item.key:item);
    if(options&&!options.includes(value))errors.push(model+': invalid '+node.class_type+'.'+key);
   }
  }
 }
 const models=installedVideoModels(info).map(({id,name,mode,experimental})=>({id,name,mode,experimental}));
 const report={checked_at:new Date().toISOString(),models,errors};fs.writeFileSync('data/expanded-video-schema-check.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(errors.length||models.length!==videoModels.filter(m=>!m.retired).length)process.exitCode=1;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
