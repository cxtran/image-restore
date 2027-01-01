const definitions=require('../public/generation-models');
const {buildGenerationWorkflow}=require('./generationWorkflow');
function generationVariants(model){return [undefined,...(model.supports_reference===false?[]:['inventory.png'])];}
function schemaAcceptsGraph(graph,info){
 return Object.values(graph).every(node=>{
  const schema=info[node.class_type];if(!schema)return false;
  for(const [key,field]of Object.entries(schema.input?.required||{}))if(!(key in node.inputs)&&!Object.hasOwn(field?.[1]||{},'default'))return false;
  return Object.entries(node.inputs).every(([key,value])=>{
   const field=schema.input?.required?.[key]||schema.input?.optional?.[key];if(!field)return false;
   if(Array.isArray(value)){
    const source=graph[value[0]],output=info[source?.class_type]?.output?.[value[1]];
    return !!source&&!!output&&(typeof field[0]!=='string'||['*','COMBO','COMFY_DYNAMICCOMBO_V3'].includes(field[0])||output===field[0]);
   }
   if(node.class_type==='LoadImage'&&key==='image')return true;
   const list=Array.isArray(field[0])?field[0]:field[1]?.options,options=list?.map(option=>typeof option==='object'?option.key:option);
   return !options||options.includes(value);
  });
 });
}
function generationInventoryGraphs(){return definitions.filter(m=>!m.retired).flatMap(model=>generationVariants(model).map(referenceImage=>({model,reference:!!referenceImage,graph:buildGenerationWorkflow({prompt:'Read-only model inventory',model:model.id,width:1024,height:1024,seed:1,referenceImage},'inventory')})));}
function installedGenerationModels(info){
 const graphs=generationInventoryGraphs();return definitions.filter(m=>!m.retired).flatMap(model=>{
  const text=graphs.find(g=>g.model.id===model.id&&!g.reference);if(!text||!schemaAcceptsGraph(text.graph,info))return [];
  const reference=graphs.find(g=>g.model.id===model.id&&g.reference);
  return [{id:model.id,name:model.name,group:model.group,description:model.description,quality_role:model.quality_role||'',supports_reference:!!reference&&schemaAcceptsGraph(reference.graph,info),recommended:!!model.recommended,steps:model.steps,...(model.audit?{audit:model.audit}:{}),evidence:model.evidence||'Official workflow · installed dependencies checked'}];
 });
}
module.exports={generationVariants,generationInventoryGraphs,installedGenerationModels,schemaAcceptsGraph};
