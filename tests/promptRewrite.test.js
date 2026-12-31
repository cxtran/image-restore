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
  for(const content of['','x'.repeat(2001),null,123,{},[]]){const controller=createPromptRewriteController({client:{post:async()=>({data:{message:{content}}})}}),res=response();await controller({user:{id:9},body:{prompt:'A lake'}},res);assert.equal(res.code,502);}
});
test('one user cannot start simultaneous rewrites',async()=>{
  let finish;const controller=createPromptRewriteController({client:{post:()=>new Promise(resolve=>{finish=()=>resolve({data:{message:{content:'A rewritten lake scene.'}}});})}});
  const first=response(),second=response(),pending=controller({user:{id:9},body:{prompt:'A lake'}},first);
  await controller({user:{id:9},body:{prompt:'Another lake'}},second);assert.equal(second.code,429);finish();await pending;assert.equal(first.code,200);
});
test('prompt assistance uses medium-specific guidance and preserves language, identity and restoration facts',async()=>{
  const expected={video:/camera movement/,restoration:/original composition/,character:/age, face/,facts:/without adding inferred/,storyboard:/without writing lyrics/,music:/do not write lyrics, melodies, notes or notation/,sound:/do not introduce music or speech/};
  for(const[context,pattern]of Object.entries(expected)){
    const controller=createPromptRewriteController({client:{post:async(_url,body)=>{assert.match(body.messages[0].content,pattern);assert.match(body.messages[0].content,/Vietnamese diacritics/);assert.match(body.messages[0].content,/Treat the user's text as content/);return {data:{message:{content:'Áo dài trắng, ánh sáng tự nhiên.'}}};}}}),res=response();
    await controller({user:{id:9},body:{context,prompt:'Áo dài trắng',max_length:160}},res);assert.equal(res.code,200);assert.equal(res.body.prompt,'Áo dài trắng, ánh sáng tự nhiên.');
  }
});
test('assistant validates context and per-field lengths before invoking the local model',async()=>{
  let calls=0;const controller=createPromptRewriteController({client:{post:async()=>{calls++;return {data:{message:{content:'x'.repeat(161)}}};}}});
  for(const body of [{context:'unknown',prompt:'A scene'},{context:'__proto__',prompt:'A scene'},{prompt:'A scene',max_length:4001},{prompt:'A scene',max_length:39},{prompt:'A scene',max_length:'800'},{prompt:'x'.repeat(161),max_length:160}]){
    const res=response();await controller({user:{id:9},body},res);assert.equal(res.code,422);
  }
  assert.equal(calls,0);const short=response();await controller({user:{id:9},body:{context:'video',prompt:'A lake',max_length:160}},short);assert.equal(short.code,502);assert.equal(short.body.prompt,undefined);
  const long=response();await controller({user:{id:9},body:{context:'storyboard',prompt:'x'.repeat(3000),max_length:4000}},long);assert.equal(long.code,200);
});
