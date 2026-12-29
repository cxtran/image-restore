const crypto=require('crypto');
const fail=message=>Object.assign(new Error(message),{status:422});
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function productionSettings(body,count,seconds){
 const creationMode=body.creation_mode||'manual';if(!['manual','automatic'].includes(creationMode))throw fail('Choose Automatic or Manual karaoke creation.');
 if(creationMode==='automatic'&&body.production_stage&&body.production_stage!=='export')throw fail('Automatic mode creates a complete karaoke export.');
 const stage=body.production_stage||'export';if(!['storyboard','sample','preview','export'].includes(stage))throw fail('Choose a storyboard, sample, preview or export stage.');
 const playback=body.scene_playback||'cycle';if(!['cycle','story'].includes(playback))throw fail('Choose ordered cycling or lyric-section playback.');
 const index=Number(body.sample_scene??0);if(!Number.isInteger(index)||index<0||index>=count)throw fail('Choose a scene for the sample animation.');
 const start=Number(body.preview_start??0);if(!Number.isFinite(start)||start<0||start>Math.max(0,seconds-1))throw fail('Choose a preview position inside the song.');
 const edits=body.scene_edits||[];if(!Array.isArray(edits)||edits.length>count)throw fail('Invalid storyboard edits.');
 const seen=new Set();const sceneEdits=edits.map(edit=>{if(!Number.isInteger(edit?.index)||edit.index<0||edit.index>=count||seen.has(edit.index)||typeof edit.description!=='string'||edit.description.trim().length<15||edit.description.length>1500||!Number.isInteger(edit.revision)||edit.revision<0||edit.revision>10000)throw fail('Use a unique scene, a 15–1,500 character description and a valid revision.');seen.add(edit.index);return {index:edit.index,description:edit.description.normalize('NFC').trim(),revision:edit.revision};}).sort((a,b)=>a.index-b.index);
 const receipts={};for(const key of ['storyboard_job','sample_job','preview_job']){if(body[key]!=null&&!uuid(body[key]))throw fail('Invalid saved preview approval.');receipts[key]=body[key]||null;}
 for(const key of ['storyboard_approved','sample_approved','preview_approved'])if(body[key]!==undefined&&typeof body[key]!=='boolean')throw fail('Invalid preview approval.');
 if(body.production_version!==undefined&&body.production_version!==1)throw fail('Unsupported karaoke production version.');
 return {...(creationMode==='automatic'?{creation_mode:creationMode}:{}),production_version:body.production_version||0,production_stage:stage,scene_playback:playback,sample_scene:index,preview_start:start,scene_edits:sceneEdits,...receipts,storyboard_approved:body.storyboard_approved===true,sample_approved:body.sample_approved===true,preview_approved:body.preview_approved===true};
}
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;}
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const transient=new Set(['production_stage','production_version','sample_scene','preview_start','storyboard_job','sample_job','preview_job','storyboard_approved','sample_approved','preview_approved']);
const productionRecipe=settings=>hash(Object.fromEntries(Object.entries(settings).filter(([key])=>!transient.has(key))));
const productionCacheKey=settings=>hash(Object.fromEntries(['title','language','cues','offset','scene_count','scene_style','scene_direction','character_background','scene_model','reference_character','height','width','inputs'].map(key=>[key,settings[key]])));
function sceneRevision(scene,index,edits=[]){const edit=edits.find(item=>item.index===index),description=edit?.description||scene.description,revision=edit?.revision||0;return {...scene,index,description,revision,asset_key:hash({description,revision}).slice(0,20)};}
module.exports={productionSettings,productionRecipe,productionCacheKey,sceneRevision};
