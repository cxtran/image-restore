const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const formats=['mp3','wav','flac','m4a','opus'];
const bitrates=[128,192,256,320];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
function youtubeUrl(value) {
  if(typeof value!=='string'||value.length>2048)throw fail('Enter a YouTube or YouTube Music URL.');
  let u;try{u=new URL(value);}catch(_){throw fail('Enter a valid URL.');}
  if(u.protocol!=='https:'||u.port||u.username||u.password||!['youtube.com','www.youtube.com','music.youtube.com','youtu.be'].includes(u.hostname))throw fail('Only HTTPS YouTube and YouTube Music URLs are supported.');
  const list=u.searchParams.get('list');
  if(u.pathname==='/playlist'&&list&&/^[A-Za-z0-9_-]{10,100}$/.test(list))return `https://www.youtube.com/playlist?list=${list}`;
  const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|live)\/([A-Za-z0-9_-]+)$/)?.[1];
  if(!/^[A-Za-z0-9_-]{11}$/.test(id||''))throw fail('Use a video link or a /playlist?list= link.');
  return `https://www.youtube.com/watch?v=${id}`;
}
function config(body) {
  if(body.consent!==true)throw fail('Confirm that you have permission to download this content.');
  const url=youtubeUrl(body.url),kind=body.kind==='inspect'?'inspect':'download';
  if(body.kind&&!['inspect','download'].includes(body.kind))throw fail('Invalid job type.');
  const format=body.format||'mp3',bitrate=Number(body.bitrate??192);
  if(!formats.includes(format)||!bitrates.includes(bitrate))throw fail('Choose a supported format and bitrate.');
  return {url,kind,format,bitrate,consent_at:new Date().toISOString()};
}
module.exports={fail,formats,bitrates,uuid,youtubeUrl,config};
