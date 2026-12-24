const test=require('node:test'),assert=require('node:assert/strict');
const {createComfyTextClient}=require('../services/comfyTextClient');
test('lyrics run through the installed ComfyUI text model and clean only their own request',async()=>{
  const calls=[];let id;
  const api={post:async(path,body)=>{calls.push({path,body});if(path==='/prompt'){id=body.prompt_id;return {data:{prompt_id:id}};}return {data:{}};},get:async path=>path==='/queue'?{data:{queue_running:[],queue_pending:[]}}:({data:{[id]:{status:{completed:true},outputs:{'3':{text:['[Verse]\nOriginal test lyrics']}}}}})};
  const result=await createComfyTextClient({client:api}).post('/api/chat',{messages:[{role:'system',content:'Write original lyrics.'},{role:'user',content:'A hopeful journey'}]});
  assert.match(result.data.message.content,/Original test lyrics/);
  assert.equal(calls[0].body.prompt['1'].inputs.clip_name,'qwen3.5_4b_bf16.safetensors');
  assert.equal(calls[0].body.prompt['2'].inputs.system_prompt,'Write original lyrics.');
  assert.deepEqual(calls.at(-1),{path:'/history',body:{delete:[id]}});
  assert.ok(!calls.some(call=>call.path==='/interrupt'));
});
test('busy GPU returns an actionable response without submitting or interrupting any job',async()=>{
  let submitted=false;
  const client=createComfyTextClient({client:{get:async()=>({data:{queue_running:[[0,'other-user']],queue_pending:[]}}),post:async()=>{submitted=true;}}});
  await assert.rejects(()=>client.post('/api/chat',{messages:[]}),{code:'AI_QUEUE_BUSY'});
  assert.equal(submitted,false);
});
