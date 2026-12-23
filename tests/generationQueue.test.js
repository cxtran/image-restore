const test=require('node:test'),assert=require('node:assert/strict');
const{createGenerationController}=require('../controllers/generationController');
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('cancellation deletes only an owned waiting job from ComfyUI',async()=>{
  let row={id:'job',state:'queued',user_id:9,config_json:{prompt:'A lake'}},deleted;
  const controller=createGenerationController({db:{query:async(sql,args)=>{assert.deepEqual(args,['job',9]);if(sql.startsWith('UPDATE'))row.state='cancelled';return[[row]];}},client:{get:async()=>({data:{queue_pending:[[0,'job']],queue_running:[]}}),post:async(url,body)=>{assert.equal(url,'/queue');deleted=body.delete;}}});
  const res=response();await controller.cancel({user:{id:9},params:{id:'job'}},res);assert.deepEqual(deleted,['job']);assert.equal(res.body.state,'cancelled');assert.equal(res.body.status,'Cancelled');
});
test('running jobs, unknown jobs, and jobs that start during cancellation stay intact',async()=>{
  for(const kind of['running','missing','race']){
    let checks=0,updated=false;
    const controller=createGenerationController({db:{query:async(sql)=>{if(sql.startsWith('UPDATE'))updated=true;return[[{id:'job',state:'queued',config_json:{prompt:'A lake'}}]];}},client:{get:async()=>{checks++;return{data:{queue_running:kind==='running'||kind==='race'&&checks>1?[[0,'job']]:[],queue_pending:kind==='missing'?[]:[[0,'job']]}};},post:async()=>{}}});
    const res=response();await controller.cancel({user:{id:9},params:{id:'job'}},res);assert.equal(res.code,409);assert.equal(updated,false);
  }
});
test('cross-user cancellation cannot reach the queue',async()=>{
  let accessed=false;const controller=createGenerationController({db:{query:async(_,args)=>{assert.deepEqual(args,['foreign-job',9]);return[[]];}},client:{get:async()=>{accessed=true;}}}),res=response();
  await controller.cancel({user:{id:9},params:{id:'foreign-job'}},res);assert.equal(res.code,404);assert.equal(accessed,false);
});
test('retry rejects successful jobs',async()=>{
  const controller=createGenerationController({db:{query:async()=>[[{id:'job',state:'saved',config_json:{prompt:'A lake'}}]]},client:{}}),res=response();
  await controller.retry({user:{id:9},params:{id:'job'}},res);assert.equal(res.code,409);
});
