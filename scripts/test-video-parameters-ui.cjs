const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const parameters=require('../public/video-parameters');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],starts=[];let videos=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),method=route.request().method();
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid'}});
      if(url.pathname==='/api/images')return route.fulfill({json:[]});
      if(url.pathname==='/api/videos/models')return route.fulfill({json:require('../utils/videoWorkflow').videoModels.filter(model=>model.id==='wan22-fast').map(model=>({...model,max_seconds:60}))});
      if(url.pathname==='/api/videos'){
        if(method==='GET')return route.fulfill({json:videos});
        const body=route.request().postDataJSON();starts.push(body);
        const resolved=parameters.resolve(body.prompt,{...body.parameters,aspect_ratio:body.aspect_ratio,seconds:body.seconds},16);
        videos=[{...body,id:'11111111-1111-4111-a111-111111111111',state:'saved',seconds:resolved.values.seconds,aspect_ratio:resolved.values.aspect_ratio,width:1080,height:1920,fps:resolved.output_fps,native_fps:16,workflow_version:5,parameter_defaults:resolved.defaults,parameters:resolved.values,generation_prompt:resolved.generation_prompt,path:'/api/videos/test/file',download:'/api/videos/test/download'}];
        return route.fulfill({status:202,json:videos[0]});
      }
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,body:''});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    await page.goto('http://video.test/video.html');await page.waitForFunction(()=>!document.querySelector('#videoRefresh').disabled);
    await page.locator('#videoParameters > summary').click();await page.locator('#videoExampleSettings').click();
    assert.equal(await page.locator('#videoLens').inputValue(),'50mm');assert.equal(await page.locator('#videoAperture').inputValue(),'f/4');assert.equal(await page.locator('#videoResolution').inputValue(),'1080p');assert.equal(await page.locator('#videoFrameRate').inputValue(),'24');assert.equal(await page.locator('#videoDuration').inputValue(),'10');
    const prompt='A garden at night. Lens: 85mm; Aperture: f/2.8; Lighting: Cool moonlight; Palette: teal, silver; Camera movement: Static camera; Motion strength: Low; Mood: Tense; FPS: 30; Duration: 8 seconds; Aspect ratio: 9:16; Resolution: 1080p';
    await page.locator('#videoPrompt').fill(prompt);assert.match(await page.locator('#videoEffectiveSettings').innerText(),/9:16.*1080p.*30 FPS.*8 seconds/);assert.match(await page.locator('#videoEffectiveSettings').innerText(),/Prompt overrides/);
    await page.reload();await page.waitForFunction(()=>!document.querySelector('#videoSubmit').disabled);await page.locator('#videoParameters > summary').click();
    assert.equal(await page.locator('#videoLens').inputValue(),'50mm');assert.equal(await page.locator('#videoPrompt').inputValue(),prompt);
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.locator('#videoPrompt').fill('A garden. FPS: 120');assert.equal(await page.locator('#videoSubmit').isDisabled(),true);assert.match(await page.locator('#videoEffectiveSettings').innerText(),/frame rate must/);
    await page.locator('#videoPrompt').fill(prompt);await page.locator('#videoSubmit').click();await page.locator('.video-card[data-state=saved]').waitFor();
    assert.equal(starts.length,1);assert.equal(starts[0].parameters.lens,'50mm');assert.equal(videos[0].parameters.lens,'85mm');assert.equal(videos[0].fps,30);assert.equal(videos[0].seconds,8);
    await page.locator('#videoLens').fill('24mm');await page.getByRole('button',{name:'Use settings'}).click();assert.equal(await page.locator('#videoLens').inputValue(),'50mm');assert.equal(await page.locator('#videoPrompt').inputValue(),prompt);
    assert.deepEqual(errors,[]);console.log('Passed video parameter example, prompt priority, invalid overrides, draft reload, saved-setting reuse and mobile layout.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
