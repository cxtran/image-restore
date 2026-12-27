const sharp=require('sharp'),path=require('path');
const {wrap}=require('./karaoke');
const escape=text=>String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
async function createCover(settings,source,destination){
  const w=settings.width,h=settings.height,scale=h/1080,left=Math.round(w*.065),maxWidth=Math.round(w*.48),layers=[];
  const gradient=Buffer.from(`<svg width="${w}" height="${h}"><defs><linearGradient id="shade"><stop stop-color="#07101e" stop-opacity=".9"/><stop offset=".52" stop-color="#07101e" stop-opacity=".55"/><stop offset=".8" stop-color="#07101e" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#shade)"/></svg>`);layers.push({input:gradient});
  async function text(value,y,size,color,serif=false,maxHeight=h*.32){
    if(!value)return 0;
    let image=await sharp({text:{text:`<span foreground="${color}">${escape(value)}</span>`,font:serif?`Source Serif 4 ${size}`:`${process.platform==='win32'?'Arial':'DejaVu Sans'} ${size}`,fontfile:serif?path.join(__dirname,'../public/fonts/source-serif-4/SourceSerif4-Regular.ttf'):undefined,dpi:72,rgba:true,width:maxWidth,align:'left'}}).png().toBuffer();
    image=await sharp(image).resize({width:maxWidth,height:Math.round(maxHeight),fit:'inside',withoutEnlargement:true}).toBuffer();const meta=await sharp(image).metadata();layers.push({input:image,left,top:Math.round(y)});return meta.height;
  }
  await text('K A R A O K E',h*.13,Math.round(24*scale),'#e1c28a');
  const titleHeight=await text(wrap(settings.title||'Karaoke',20).join('\n'),h*.22,Math.round(108*scale),'#ffe0a0',true,h*.35);
  let y=Math.max(h*.59,h*.22+titleHeight+h*.04);
  for(const [label,value]of [['Composer',settings.cover_composer],['Performer',settings.cover_performer]])if(value){y+=await text(`${label}: ${value}`,y,Math.round(30*scale),'#f6eee0',true,h*.065)+h*.018;}
  if(settings.cover_subtitle)await text(settings.cover_subtitle,Math.max(h*.79,y+h*.02),Math.round(32*scale),'#f6eee0',true,h*.12);
  await sharp(source).resize(w,h,{fit:'cover'}).composite(layers).jpeg({quality:94}).toFile(destination);
}
function coverDuration(settings){return Math.max(0,Math.min(6,settings.seconds,(settings.cues[0]?.start||0)-.5));}
function coverScenes(scenes,cover,duration){if(duration<1)return scenes;return [{path:cover,start:0,end:duration},...scenes.filter(scene=>scene.end>duration).map((scene,index)=>({...scene,start:index?scene.start:duration}))];}
module.exports={createCover,coverDuration,coverScenes};
