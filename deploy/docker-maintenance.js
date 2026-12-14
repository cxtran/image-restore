// Optional internal helper. No shell commands or arbitrary Docker API proxying.
const http=require('node:http');
const crypto=require('node:crypto');
const DAY=86400000;
function createDockerMaintenance({token,engine=engineRequest,now=Date.now}={}) {
  if (typeof token!=='string'||token.length<32) throw new Error('A maintenance token of at least 32 characters is required.');
  const plans=new Map(); let cleaning=false;
  async function eligible() {
    const images=await engine('GET',`/images/json?filters=${encodeURIComponent(JSON.stringify({dangling:['true']}))}`);
    return images.filter(image=>/^sha256:[a-f0-9]{64}$/.test(image.Id)&&image.Created*1000<now()-DAY&&
      (!image.RepoTags?.length||image.RepoTags.every(tag=>tag==='<none>:<none>')));
  }
  return http.createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    const expected=Buffer.from(`Bearer ${token}`),provided=Buffer.from(req.headers.authorization||'');
    if (provided.length!==expected.length||!crypto.timingSafeEqual(provided,expected)) return send(401,{message:'Unauthorized'});
    try {
      if (req.method==='GET'&&req.url==='/scan') {
        for (const [id,plan] of plans) if(plan.expires<=now())plans.delete(id);
        if(plans.size>=50)return send(429,{message:'Too many scans'});
        const images=await eligible(),id=crypto.randomUUID();plans.set(id,{expires:now()+10*60000,ids:images.map(image=>image.Id)});
        return send(200,{token:id,images:images.map(image=>({id:image.Id,created:image.Created}))});
      }
      if(req.method==='POST'&&req.url==='/clean') {
        if(cleaning)return send(409,{message:'Cleanup already running'});
        const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>2048)return send(413,{message:'Request too large'});chunks.push(chunk);}
        let body;try{body=JSON.parse(Buffer.concat(chunks));}catch(_){return send(400,{message:'Invalid JSON'});}
        const plan=plans.get(body.token);if(!plan||plan.expires<=now())return send(409,{message:'Scan expired'});
        plans.delete(body.token);cleaning=true;
        try {
          const current=new Set((await eligible()).map(image=>image.Id));let deleted=0,skipped=0;const failed=[];
          for(const id of plan.ids){if(!current.has(id)){skipped++;continue;}try{
            // Docker also refuses deletion when a container references the image.
            await engine('DELETE',`/images/${id}?force=false&noprune=true`);deleted++;
          }catch(error){if([404,409].includes(error.status))skipped++;else failed.push(id);}}
          return send(200,{deleted,skipped,failed});
        } finally {cleaning=false;}
      }
      return send(404,{message:'Not found'});
    }catch(error){return send(502,{message:'Docker operation failed'});}
  });
}
function engineRequest(method,pathname){return new Promise((resolve,reject)=>{
  const request=http.request({socketPath:'/var/run/docker.sock',path:pathname,method,timeout:30000},response=>{
    const parts=[];let size=0;response.on('data',chunk=>{size+=chunk.length;if(size>10*1024*1024){response.destroy();reject(new Error('Docker response too large'));}else parts.push(chunk);});
    response.on('error',reject);response.on('end',()=>{if(response.statusCode<200||response.statusCode>=300)return reject(Object.assign(new Error('Docker rejected request'),{status:response.statusCode}));try{resolve(JSON.parse(Buffer.concat(parts).toString()||'null'));}catch(error){reject(error);}});
  });request.on('timeout',()=>request.destroy(new Error('Docker timeout')));request.on('error',reject);request.end();
});}
if(require.main===module)createDockerMaintenance({token:process.env.DOCKER_MAINTENANCE_TOKEN}).listen(4088,'0.0.0.0');
module.exports={createDockerMaintenance};
