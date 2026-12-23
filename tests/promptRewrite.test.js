const test=require('node:test'),assert=require('node:assert/strict');
const{createPromptRewriteController}=require('../controllers/promptRewriteController');
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('full prompt rewriting sends the entire brief to the remote model and returns its rewrite',async()=>{
  const controller=createPromptRewriteController({model:'test-model',client:{post:async(url,body)=>{assert.equal(url,'/api/chat');assert.equal(body.messages[1].content,'A blue cup by a window');assert.match(body.messages[0].content,/rewrite the complete brief/);assert.equal(body.think,false);return{data:{message:{content:'Morning window light falls across a blue ceramic cup.'}}};}}}),res=response();
  await controller({user:{id:9},body:{prompt:'A blue cup by a window'}},res);assert.equal(res.code,200);assert.match(res.body.prompt,/Morning window/);
});
test('negative rewriting accepts empty input and service failures leave no replacement',async()=>{
  const controller=createPromptRewriteController({client:{post:async(_,body)=>{assert.match(body.messages[0].content,/negative image/);throw new Error('offline');}}}),res=response();
  await controller({user:{id:9},body:{prompt:'',negative:true}},res);assert.equal(res.code,503);assert.equal(res.body.prompt,undefined);
});
test('invalid and oversized model output cannot replace a prompt',async()=>{
  for(const content of['','x'.repeat(2001)]){const controller=createPromptRewriteController({client:{post:async()=>({data:{message:{content}}})}}),res=response();await controller({user:{id:9},body:{prompt:'A lake'}},res);assert.equal(res.code,502);}
});
test('one user cannot start simultaneous rewrites',async()=>{
  let finish;const controller=createPromptRewriteController({client:{post:()=>new Promise(resolve=>{finish=()=>resolve({data:{message:{content:'A rewritten lake scene.'}}});})}});
  const first=response(),second=response(),pending=controller({user:{id:9},body:{prompt:'A lake'}},first);
  await controller({user:{id:9},body:{prompt:'Another lake'}},second);assert.equal(second.code,429);finish();await pending;assert.equal(first.code,200);
});
