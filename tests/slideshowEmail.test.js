const test=require('node:test'),assert=require('node:assert/strict');
const {createSlideshowEmail}=require('../services/slideshowEmail');
const {createSlideshowEmailController}=require('../controllers/slideshowEmailController');
const {buildSlideshowEmail}=require('../services/slideshowEmailTemplate');
const response=()=>({code:200,headers:{},status(code){this.code=code;return this;},set(name,value){this.headers[name]=value;return this;},json(body){this.body=body;return this;}});
test('branded email includes an invitation, personal note, CTA and fallback in HTML and plain text',()=>{
  const output=buildSlideshowEmail({name:'Lake & light',message:'For you.\nA second line.',url:'https://studio.example.invalid/slideshow-player.html?id=7',brandName:'Photokia Creative'});
  assert.ok(output.html.includes('role="presentation"'));assert.ok(output.html.includes('SHARED WITH YOU'));assert.ok(output.html.includes('Lake &amp; light'));assert.ok(output.html.includes('A second line.'));assert.ok(output.html.includes('View slideshow'));assert.ok(output.html.includes('No sign-in required'));assert.ok(output.text.includes('For you.\nA second line.'));assert.ok(output.text.includes('https://studio.example.invalid/slideshow-player.html?id=7'));
  const empty=buildSlideshowEmail({name:'<img src=x onerror=alert(1)>',url:'https://studio.example.invalid',brandName:'Studio <private>'});assert.ok(!empty.html.includes('<img'));assert.ok(empty.html.includes('&lt;img'));assert.ok(empty.html.includes('Studio &lt;private&gt;'));assert.ok(!empty.html.includes('A PERSONAL MESSAGE'));assert.ok(!empty.html.includes('<script'));
});
test('internal email builds safe messages with a server-owned public link and TLS transport',async()=>{
  let options,sent;
  const env={NODE_ENV:'production',SMTP_HOST:'smtp.example.invalid',SMTP_PORT:'587',SMTP_USER:'user',SMTP_PASSWORD:'secret-not-returned',MAIL_FROM:'slideshows@example.invalid',PUBLIC_APP_URL:'https://studio.example.invalid',MAIL_FROM_NAME:'Photokia Creative'};
  const mailer=createSlideshowEmail({env,createTransport:config=>{options=config;return {sendMail:async mail=>{sent=mail;return {accepted:['reader@example.invalid'],messageId:'accepted-1'};}};}});
  assert.equal(mailer.configured(),true);const result=await mailer.send({id:7,name:'Lake <sunrise>',to:'reader@example.invalid',subject:'A slideshow',message:'Hello <script>alert(1)</script>'});
  assert.equal(options.requireTLS,true);assert.equal(options.tls.minVersion,'TLSv1.2');assert.equal(options.disableFileAccess,true);assert.equal(options.disableUrlAccess,true);
  assert.ok(sent.text.includes('https://studio.example.invalid/slideshow-player.html?id=7'));assert.ok(!sent.html.includes('<script>'));assert.ok(sent.html.includes('&lt;script&gt;'));assert.equal(sent.from.address,'slideshows@example.invalid');assert.equal(result.messageId,'accepted-1');
  assert.equal(createSlideshowEmail({env:{...env,SMTP_PASSWORD:''}}).configured(),false);assert.equal(createSlideshowEmail({env:{...env,PUBLIC_APP_URL:'http://studio.example.invalid'}}).configured(),false);
});
test('slideshow email enforces ownership, configuration, input validation, duplicate prevention and rate limits',async()=>{
  let owned=true,configured=true,sends=0,fail=false;const sent=[];
  const mailer={configured:()=>configured,link:id=>`https://studio.example.invalid/slideshow-player.html?id=${id}`,send:async body=>{sends++;sent.push(body);if(fail)throw new Error('provider secret');return {messageId:'message-'+sends};}};
  const controller=createSlideshowEmailController({db:{query:async(sql,args)=>{assert.match(sql,/user_id = \?/);assert.deepEqual(args,[7,9]);return [owned?[{id:7,name:'My slideshow'}]:[]];}},mailer,now:()=>1000000});
  const request=body=>({params:{id:'7'},user:{id:9},body});
  const body={to:'reader@example.invalid',subject:'Watch this',message:'Hello',request_id:'request_unique_0001'};
  owned=false;let res=response();await controller.send(request(body),res);assert.equal(res.code,404);assert.equal(sends,0);owned=true;
  configured=false;res=response();await controller.send(request(body),res);assert.equal(res.code,503);assert.equal(sends,0);configured=true;
  for(const patch of [{to:'bad'},{to:'one@example.invalid,two@example.invalid'},{subject:'Subject\r\nBcc: bad@example.invalid'},{message:'x'.repeat(2001)},{message:{}},{request_id:'bad'}]){res=response();await controller.send(request({...body,...patch}),res);assert.equal(res.code,400);}
  const first=response(),duplicate=response();await Promise.all([controller.send(request(body),first),controller.send(request(body),duplicate)]);assert.equal(first.code,200);assert.equal(duplicate.code,200);assert.equal(sends,1);assert.equal(first.body.message_id,duplicate.body.message_id);
  res=response();await controller.send(request({...body,to:'different@example.invalid'}),res);assert.equal(res.code,409);assert.equal(sends,1);
  fail=true;res=response();await controller.send(request({...body,request_id:'request_unique_0002'}),res);assert.equal(res.code,502);assert.ok(!res.body.message.includes('secret'));res=response();await controller.send(request({...body,request_id:'request_unique_0002'}),res);assert.equal(sends,2);fail=false;
  for(let id=3;id<=20;id++){res=response();await controller.send(request({...body,request_id:'request_unique_'+String(id).padStart(4,'0')}),res);assert.equal(res.code,200);}
  res=response();await controller.send(request({...body,request_id:'request_unique_0021'}),res);assert.equal(res.code,429);assert.equal(sends,20);assert.equal(sent[0].id,7);
});
