const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),express=require('express');
const {createYoutubeAudioRemoteRouter}=require('../routes/youtubeAudioRemote');
const {createRemoteAudioWorker}=require('../services/youtubeAudioRemoteWorker');
const {config}=require('../utils/youtubeAudio');
const token='test-only-worker-token-'.repeat(3),id=()=>crypto.randomUUID();
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'remote-audio-')),scratch=await fs.mkdtemp(path.join(os.tmpdir(),'remote-scratch-')),rows=new Map(),leases=new Map();
  let serial=Promise.resolve();
  async function query(sql,a=[]){
    if(sql.startsWith('UPDATE youtube_audio_jobs j JOIN')){for(const [key,l] of leases){const r=rows.get(key);if(l.expires<=Date.now()&&['running','cancelling'].includes(r.state)){r.state=r.state==='cancelling'?'cancelled':'failed';r.error='Disconnected';}}return [{}];}
    if(sql.startsWith("SELECT * FROM youtube_audio_jobs WHERE state = 'queued'"))return [[...rows.values()].filter(r=>r.state==='queued').slice(0,1)];
    if(sql.startsWith("UPDATE youtube_audio_jobs SET state = 'running'")){rows.get(a[0]).state='running';return [{affectedRows:1}];}
    if(sql.startsWith('REPLACE INTO')){leases.set(a[0],{token:a[1],expires:Date.now()+120000});return [{}];}
    if(sql.startsWith('SELECT j.*')){const r=rows.get(a[0]),l=leases.get(a[0]);return [[r].filter(()=>r&&l?.token===a[1]&&l.expires>Date.now())];}
    if(sql.startsWith('UPDATE youtube_audio_worker_leases')){leases.get(a[0]).expires=Date.now()+120000;return [{}];}
    if(sql.includes('SET progress_json')){const r=rows.get(a[1]);if(r.state==='running')r.progress_json=a[0];return [{}];}
    if(sql.startsWith('SELECT job_id')){const l=leases.get(a[0]);return [[l].filter(()=>l&&l.expires>Date.now())];}
    if(sql.includes("SET state = 'done'")){Object.assign(rows.get(a[3]),{state:'done',result_json:a[0],stored_bytes:a[1],progress_json:a[2]});return [{}];}
    if(sql.includes("SET state = IF(state = 'cancelling'")){const r=rows.get(a[1]);Object.assign(r,{state:r.state==='cancelling'?'cancelled':'failed',error:a[0]});return [{}];}
    if(sql.startsWith('DELETE FROM youtube_audio_worker_leases')){if(leases.get(a[0])?.token===a[1])leases.delete(a[0]);return [{}];}
    throw Error('Unhandled SQL '+sql);
  }
  const db={query,async getConnection(){let release;return {query,async beginTransaction(){const previous=serial;serial=new Promise(r=>{release=r;});await previous;},async commit(){release();},async rollback(){release();},release(){}};}};
  const app=express();app.use(express.json({limit:'20mb'}));app.use('/internal/youtube-audio-worker',createYoutubeAudioRemoteRouter({service:{root,db,directory:job=>path.join(root,job)},token}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const origin=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});await fs.rm(scratch,{recursive:true,force:true});});
  const request=(route,body={},options={})=>fetch(origin+'/internal/youtube-audio-worker/'+route,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',...options.headers},body:JSON.stringify(body),...options});
  function add(kind='download'){const job={id:id(),state:'queued',config_json:JSON.stringify(config({url:'https://youtu.be/abcdefghijk',kind,consent:true,format:'mp3'}))};rows.set(job.id,job);return job;}
  return {root,scratch,rows,leases,request,add,origin};
}
test('remote worker authenticates, claims once, transfers chunked output and publishes existing task',async t=>{
  const f=await fixture(t),row=f.add();assert.equal((await f.request('claim',{}, {headers:{authorization:'Bearer wrong'}})).status,401);
  const claims=await Promise.all([f.request('claim').then(r=>r.json()),f.request('claim').then(r=>r.json())]);assert.equal(claims.filter(r=>r.job).length,1);const job=claims.find(r=>r.job).job;
  const contents=Buffer.alloc(5*1024*1024+99,7);let calls=0;
  const worker=createRemoteAudioWorker({origin:f.origin,token,root:f.scratch,processor:async(c,work,{onProgress})=>{calls++;onProgress({stage:'converting',percent:50});await fs.writeFile(path.join(work,'0.mp3'),contents);return {items:[{file:'0.mp3',title:'Offline fixture'}]};}});
  await worker.process(job);assert.equal(calls,1);assert.equal(row.state,'done');assert.equal(f.rows.size,1);assert.equal(row.stored_bytes,contents.length);assert.deepEqual(await fs.readFile(path.join(f.root,row.id,'0.mp3')),contents);assert.equal(f.leases.size,0);assert.deepEqual(await fs.readdir(f.scratch),[]);
  assert.equal((await f.request(`${row.id}/complete`,{token:job.token,items:[]})).status,409);
});
test('remote coordinator rejects stale leases and unsafe file names, and honors cancellation',async t=>{
  const f=await fixture(t),row=f.add(),job=(await(await f.request('claim')).json()).job;
  assert.equal((await f.request(`${row.id}/heartbeat`,{token:id()})).status,409);
  const put=(index,offset,bytes)=>f.request(`${row.id}/files/${index}?offset=${offset}`,null,{method:'PUT',headers:{authorization:'Bearer '+token,'content-type':'application/octet-stream','x-worker-lease':job.token},body:Buffer.from(bytes)});
  assert.equal((await put('0',4,'abc')).status,409);assert.equal((await put('not-a-number',0,'abc')).status,400);
  assert.equal((await put('0',0,'abc')).status,200);assert.equal((await put('0',0,'abc')).status,200);
  assert.equal((await f.request(`${row.id}/complete`,{token:job.token,items:[{file:'../bad.mp3',bytes:3}]})).status,400);
  row.state='cancelling';assert.equal((await(await f.request(`${row.id}/heartbeat`,{token:job.token})).json()).state,'cancelling');assert.equal((await put('0',3,'def')).status,409);
  assert.equal((await f.request(`${row.id}/fail`,{token:job.token,error:'Processing cancelled.'})).status,200);assert.equal(row.state,'cancelled');assert.equal(f.leases.size,0);await assert.rejects(fs.stat(path.join(f.root,'.remote',row.id,job.token)));
});
test('disconnected worker fails the same job and never silently retries it',async t=>{
  const f=await fixture(t),row=f.add(),job=(await(await f.request('claim')).json()).job;f.leases.get(row.id).expires=Date.now()-1;
  assert.equal((await f.request(`${row.id}/heartbeat`,{token:job.token})).status,409);assert.equal((await(await f.request('claim')).json()).job,null);assert.equal(row.state,'failed');assert.equal(f.rows.size,1);
});
test('Polaris scratch cleanup occurs after processing failures and inspection needs no artifact transfer',async t=>{
  const f=await fixture(t),row=f.add();let job=(await(await f.request('claim')).json()).job;
  const broken=createRemoteAudioWorker({origin:f.origin,token,root:f.scratch,processor:async()=>{throw Error('Offline processor failure');}});await broken.process(job);assert.equal(row.state,'failed');assert.deepEqual(await fs.readdir(f.scratch),[]);
  const inspect=f.add('inspect');job=(await(await f.request('claim')).json()).job;
  const worker=createRemoteAudioWorker({origin:f.origin,token,root:f.scratch,processor:async()=>({items:[{title:'Offline inspection'}]})});await worker.process(job);assert.equal(inspect.state,'done');assert.equal(inspect.stored_bytes,0);
});
