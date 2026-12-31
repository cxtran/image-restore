const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:process.platform==='win32'?'chrome':undefined,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1100,height:900}}),errors=[],requests=[];let next='A quiet lake in soft morning light.',failure=null,held=null,hold=false;
  page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
  const markup='<!doctype html><html lang="en"><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/studio-theme.css"><link rel="stylesheet" href="/site-shell.css"><script defer src="/site-shell.js?v=assistant-test"></script></head><body><main class="app-shell"><header class="hero"><h1>Prompt assistance</h1></header><nav class="section-nav"></nav><section class="panel"><form id="testForm"><label>Video prompt<textarea id="videoPrompt" maxlength="2000">A quiet lake.</textarea></label><label>Negative prompt<textarea id="videoNegative" maxlength="2000"></textarea></label><label>Music description<textarea id="audioPrompt" maxlength="2000">An intimate acoustic arrangement.</textarea></label><label><input type="radio" name="kind" value="song" checked>Song</label><label><input type="radio" name="kind" value="effect">Sound effect</label><label>Lyrics<textarea id="audioLyrics">Original lyrics stay unchanged.</textarea></label><label>Project name<input id="projectName" value="My project"></label><label>Transcript<textarea id="remixExtractedText" readonly>Existing transcript</textarea></label><label>Timestamped lyrics<textarea id="mvLyrics">[]</textarea></label><label>Facts<input id="facts" data-prompt-context="facts" maxlength="160" value="White áo dài"></label><div id="dynamic"></div></form></section></main></body></html>';
  await page.route('https://assistant.test/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/assistant-test.html')return route.fulfill({body:markup,contentType:'text/html; charset=utf-8'});
   if(url.pathname==='/api/generations/rewrite-prompt'){
    requests.push(route.request().postDataJSON());if(hold){hold=false;held=route;return;}
    return route.fulfill(failure?{status:503,json:{message:failure}}:{json:{prompt:next}});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,json:{message:'Sign in'}});
   if(url.pathname.endsWith('.js')&&!['site-shell.js','prompt-assistant.js','studio-theme.js'].includes(path.basename(url.pathname)))return route.fulfill({body:'',contentType:'text/javascript'});
   try{return await route.fulfill({path:path.join(__dirname,'../public',url.pathname.slice(1))});}catch(_){return route.fulfill({status:404,body:''});}
  });
  const assistant=id=>page.locator('.prompt-assistant[data-prompt-for="'+id+'"]');
  await page.goto('https://assistant.test/assistant-test.html');await assistant('videoPrompt').waitFor();
  assert.equal(await page.locator('.prompt-assistant').count(),4,'Only actual prompts and marked facts receive assistants');
  await page.evaluate(()=>{window.promptEvents={input:0,change:0,submit:0};const f=document.getElementById('videoPrompt');f.addEventListener('input',()=>window.promptEvents.input++);f.addEventListener('change',()=>window.promptEvents.change++);document.getElementById('testForm').onsubmit=e=>{e.preventDefault();window.promptEvents.submit++;};});
  await assistant('videoPrompt').locator('.prompt-assistant-improve').click();await assistant('videoPrompt').locator('.prompt-assistant-apply').waitFor({state:'visible'});
  assert.equal(requests.at(-1).context,'video');assert.equal(requests.at(-1).max_length,2000);assert.equal(await page.locator('#videoPrompt').inputValue(),'A quiet lake.','Suggestions never overwrite the original automatically');
  await assistant('videoPrompt').locator('.prompt-assistant-apply').click();assert.equal(await page.locator('#videoPrompt').inputValue(),next);
  assert.deepEqual(await page.evaluate(()=>window.promptEvents),{input:1,change:1,submit:0},'Apply invokes normal persistence handlers without submitting the form');
  await assistant('videoPrompt').locator('.prompt-assistant-undo').click();assert.equal(await page.locator('#videoPrompt').inputValue(),'A quiet lake.');
  await assistant('videoNegative').locator('.prompt-assistant-improve').click();await assistant('videoNegative').locator('.prompt-assistant-apply').waitFor({state:'visible'});assert.equal(requests.at(-1).negative,true);assert.equal(requests.at(-1).prompt,'');
  await page.locator('input[value=effect]').check();await assistant('audioPrompt').locator('.prompt-assistant-improve').click();await assistant('audioPrompt').locator('.prompt-assistant-apply').waitFor({state:'visible'});assert.equal(requests.at(-1).context,'sound');
  await page.locator('input[value=song]').check();await assistant('audioPrompt').locator('.prompt-assistant-improve').click();await assistant('audioPrompt').locator('.prompt-assistant-apply').waitFor({state:'visible'});assert.equal(requests.at(-1).context,'music');
  next='x'.repeat(161);await assistant('facts').locator('.prompt-assistant-improve').click();await assistant('facts').locator('.is-error').waitFor();assert.equal(requests.at(-1).max_length,160);assert.equal(await page.locator('#facts').inputValue(),'White áo dài');assert.equal(await assistant('facts').locator('.prompt-assistant-apply').isVisible(),false);
  failure='The AI worker is busy. Try again later.';await assistant('videoPrompt').locator('.prompt-assistant-improve').click();await assistant('videoPrompt').locator('.is-error').waitFor();assert.equal(await page.locator('#videoPrompt').inputValue(),'A quiet lake.');failure=null;next='A refined scene.';
  hold=true;await assistant('videoPrompt').locator('.prompt-assistant-improve').click();await page.waitForFunction(()=>document.querySelector('[data-prompt-for="videoPrompt"]').getAttribute('aria-busy')==='true');await page.locator('#videoPrompt').fill('Keep these newer edits.');
  while(!held)await new Promise(r=>setTimeout(r,10));await held.fulfill({json:{prompt:'An obsolete suggestion.'}}).catch(()=>{});held=null;
  assert.equal(await page.locator('#videoPrompt').inputValue(),'Keep these newer edits.');assert.equal(await assistant('videoPrompt').locator('.prompt-assistant-apply').isVisible(),false);
  await assistant('videoPrompt').locator('.prompt-assistant-improve').click();await assistant('videoPrompt').locator('.prompt-assistant-apply').waitFor({state:'visible'});await page.evaluate(()=>{document.getElementById('videoPrompt').value='Programmatic changes';});await assistant('videoPrompt').locator('.prompt-assistant-apply').click();assert.equal(await page.locator('#videoPrompt').inputValue(),'Programmatic changes');
  await page.evaluate(()=>{const field=document.createElement('textarea');field.id='newScene';field.dataset.promptContext='storyboard';field.maxLength=1500;field.value='Rain at an old window.';document.getElementById('dynamic').append(field);});await assistant('newScene').waitFor();assert.equal(await assistant('newScene').count(),1);
  await assistant('newScene').locator('.prompt-assistant-improve').click();await assistant('newScene').locator('.prompt-assistant-apply').waitFor({state:'visible'});assert.equal(requests.at(-1).context,'storyboard');
  await page.evaluate(()=>document.getElementById('newScene').remove());await assistant('newScene').waitFor({state:'detached'});
  await page.locator('#facts').evaluate(f=>{f.disabled=true;});await page.waitForFunction(()=>document.querySelector('[data-prompt-for="facts"] .prompt-assistant-improve').disabled);
  await page.locator('#facts').evaluate(f=>{f.disabled=false;});await page.waitForFunction(()=>!document.querySelector('[data-prompt-for="facts"] .prompt-assistant-improve').disabled);
  await page.evaluate(()=>document.documentElement.lang='vi');await assistant('videoPrompt').getByText('Trợ lý câu lệnh',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await assistant('videoPrompt').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Assistant controls fit on mobile');
  // Verify discovery on real page markup, with unrelated application requests stubbed.
  for(const [file,ids]of [['video.html',['videoPrompt','videoNegative']],['audio.html',['audioPrompt']],['remix.html',['remixBrief']],['your-images.html',['restoreAiPrompt','restoreProfileAppearance']],['music-video.html',['mvDirection','mvCharacterPrompt']]]){
   await page.goto('https://assistant.test/'+file);for(const id of ids)await assistant(id).waitFor({state:'attached'});
   assert.equal(await page.locator('.prompt-assistant[data-prompt-for="audioLyrics"],.prompt-assistant[data-prompt-for="remixLyrics"],.prompt-assistant[data-prompt-for="mvLyrics"]').count(),0);
  }
  await page.goto('https://assistant.test/generate.html');await page.waitForFunction(()=>!!window.PhotokiaPromptAssistant);assert.equal(await assistant('generationPrompt').count(),0,'Existing image assistants are not duplicated');assert.equal(await page.locator('#generationImprovePrompt').count(),1);
  assert.deepEqual(errors,[]);console.log('Prompt assistants passed: cross-page discovery, dynamic scenes, contexts, preview/apply/undo, edit preservation, limits, errors, disabled fields, Vietnamese labels and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
