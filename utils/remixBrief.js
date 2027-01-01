const musical=require('../public/music-settings');
const equipment=require('../public/audio-instruments');
function remixBrief(body={}) {
  const structured=['style_prompt','content','style_id','instrument_mode','instruments'].some(key=>body[key]!==undefined);
  if(!structured)return {brief:typeof body.brief==='string'?body.brief.trim():'',fields:{}};
  const style=body.style_prompt??'',content=body.content??'',id=body.style_id??'';
  const fail=message=>{throw Object.assign(new Error(message),{status:422});};
  if(typeof style!=='string'||typeof content!=='string'||style.length>2000||content.length>3000)fail('Keep musical style under 2,000 characters and content/direction under 3,000.');
  if(!['','custom',...musical.styleIds].includes(id))fail('Choose a supported style or Custom style.');
  let instruments;try{instruments=equipment.normalize(body.instrument_mode,body.instruments);}catch(error){fail(error.message);}
  return {brief:musical.compose(style.trim(),content.trim(),instruments.instrument_mode,instruments.instruments),fields:{style_prompt:style.trim(),content:content.trim(),style_id:id,...instruments}};
}
module.exports={remixBrief};
