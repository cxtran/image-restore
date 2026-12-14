const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createDockerMaintenance}=require('../deploy/docker-maintenance');
test('Docker helper authenticates, deletes only scanned old dangling IDs and never forces or prunes volumes',async t=>{
  const time=Date.now(),token='a'.repeat(64),id=n=>'sha256:'+String(n).repeat(64);
  let images=[{Id:id(1),Created:Math.floor(time/1000)-172800,RepoTags:null},{Id:id(2),Created:Math.floor(time/1000)-172800,RepoTags:['rollback:latest']},{Id:id(3),Created:Math.floor(time/1000),RepoTags:null},{Id:id(4),Created:Math.floor(time/1000)-172800,RepoTags:null}];
  const deleted=[];
  const server=createDockerMaintenance({token,now:()=>time,engine:async(method,pathname)=>{
    if(method==='GET'){assert.match(pathname,/^\/images\/json\?/);return images;}
    assert.equal(method,'DELETE');assert.match(pathname,/\?force=false&noprune=true$/);deleted.push(pathname);
    if(pathname.includes(id(4)))throw Object.assign(new Error('Container reference'),{status:409});return [{Deleted:'layer'}];
  }});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  assert.equal((await fetch(url+'/scan')).status,401);
  assert.equal((await fetch(url+'/volumes/prune',{method:'POST',headers})).status,404);
  const scanned=await (await fetch(url+'/scan',{headers})).json();assert.deepEqual(scanned.images.map(i=>i.id),[id(1),id(4)]);
  images.push({Id:id(5),Created:Math.floor(time/1000)-172800,RepoTags:null});
  const result=await (await fetch(url+'/clean',{method:'POST',headers,body:JSON.stringify({token:scanned.token})})).json();
  assert.equal(result.deleted,1);assert.equal(result.skipped,1);assert.equal(deleted.length,2);
  assert.ok(!deleted.some(name=>name.includes(id(2))||name.includes(id(3))||name.includes(id(5))));
  assert.equal((await fetch(url+'/clean',{method:'POST',headers,body:JSON.stringify({token:scanned.token})})).status,409);
});
