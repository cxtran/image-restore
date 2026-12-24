const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage();let loggedIn=false,loginName,createdName;
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),body=route.request().postDataJSON();
      if(url.origin!=='http://studio.test')return route.fulfill({status:404,body:''});
      if(url.pathname==='/api/auth/me')return route.fulfill({status:loggedIn?200:401,json:loggedIn?{id:9,email:'alex',role:'admin'}:{message:'Sign in'}});
      if(url.pathname==='/api/auth/login'){loginName=body.username||body.email;loggedIn=true;return route.fulfill({json:{user:{id:9,email:loginName,role:'admin'}}});}
      if(url.pathname==='/api/admin/users'&&route.request().method()==='POST'){createdName=body.username||body.email;return route.fulfill({json:{id:10,email:createdName,role:'user'}});}
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    await page.goto('http://studio.test/login.html');await page.locator('#email').fill('alex');assert.equal(await page.locator('#email').evaluate(input=>input.type==='text'&&input.checkValidity()),true);await page.locator('#password').fill('example-password-123');await page.locator('#loginBtn').click();await page.waitForURL('**/library.html');assert.equal(loginName,'alex');
    await page.goto('http://studio.test/admin.html');await page.locator('#newEmail').fill('studio_operator');assert.equal(await page.locator('#newEmail').evaluate(input=>input.checkValidity()),true);await page.locator('#newPassword').fill('example-password-123');await page.locator('#createUserBtn').click();await page.waitForFunction(()=>document.getElementById('newEmail').value==='');assert.equal(createdName,'studio_operator');
    assert.deepEqual(errors,[]);console.log('Passed ordinary username sign-in and admin account creation without email-format validation.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
