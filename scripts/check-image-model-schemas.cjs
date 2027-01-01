require('dotenv').config({quiet:true});
const fs=require('fs');
const models=require('../public/generation-models');
const {generationInventoryGraphs,installedGenerationModels,schemaAcceptsGraph}=require('../utils/generationModelInventory');
(async()=>{
 const base=(process.env.COMFYUI_URL||'https://comfyui.photokia.com').replace(/\/$/,''),graphs=generationInventoryGraphs(),types=[...new Set(graphs.flatMap(({graph})=>Object.values(graph).map(n=>n.class_type)))];
 const entries=await Promise.all(types.map(async type=>{const r=await fetch(base+'/object_info/'+type,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error(type+' HTTP '+r.status);return [type,(await r.json())[type]];})),info=Object.fromEntries(entries);
 const errors=graphs.filter(({graph})=>!schemaAcceptsGraph(graph,info)).map(({model,reference})=>model.id+(reference?' reference':' text')+': missing or incompatible nodes, fields, assets or links');
 const available=installedGenerationModels(info),report={checked_at:new Date().toISOString(),model_count:available.length,workflow_paths:graphs.length,retired:models.filter(m=>m.retired).map(m=>m.id),models:available.map(m=>({id:m.id,supports_reference:m.supports_reference,steps:m.steps,evidence:m.evidence})),errors};
 fs.mkdirSync('data/image-model-audit',{recursive:true});fs.writeFileSync('data/image-model-audit/app-schema-check.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(errors.length||available.length!==models.filter(m=>!m.retired).length)process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=1;});
