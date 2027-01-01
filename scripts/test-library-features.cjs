const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  let browser;
  try { browser = await chromium.launch({headless:true}); }
  catch (_) { browser = await chromium.launch({channel:'chrome',headless:true}); }
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    const toggleDeleted = async () => { await page.locator(await page.locator('#libraryTrash').getAttribute('aria-selected') === 'true' ? '#libraryAll' : '#libraryTrash').click(); };
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    let records = [
      {id:1,original_name:'Mountain',caption:'A mountain scene',original_path:'/uploads/original.png',current_path:'/uploads/restored.png',created_at:'2026-12-01T12:00:00',is_favorite:false,versions:[{version_num:1,file_path:'/uploads/original.png',kind:'uploaded'},{version_num:2,file_path:'/uploads/restored.png',kind:'restored',model:'klein',prompt:'A mountain with silver clouds'}]},
      {id:2,original_name:'Cup',caption:'A blue ceramic cup',original_path:'/uploads/generated-cup.png',current_path:'/uploads/generated-cup.png',created_at:'2025-02-01T12:00:00',is_favorite:false,versions:[{version_num:1,file_path:'/uploads/generated-cup.png',kind:'generated',model:'qwen',prompt:'A blue cup in the morning'}]},
      {id:3,original_name:'Forest',caption:'Green forest',original_path:'/uploads/forest.png',current_path:'/uploads/forest.png',created_at:'2026-12-10T12:00:00',is_favorite:false,versions:[{version_num:1,file_path:'/uploads/forest.png',kind:'uploaded'}]}
    ];
    let jobs = [{id:'waiting',state:'queued',prompt:'A lake',model:'klein',width:512,height:512,aspect_ratio:'1:1',queue_position:1},{id:'failed',state:'failed',error:'Test failure',prompt:'A forest',model:'klein',width:512,height:512,aspect_ratio:'1:1'},{id:'saved',state:'saved',prompt:'A cup',model:'qwen',width:512,height:512,aspect_ratio:'1:1',image_id:2,path:'/uploads/generated-cup.png',thumbnail_path:'/uploads/thumb-generated-cup.png'}];
    let restoreFails = false, rewriteFails = false, generationStarts = 0, albumCover=null, albumCoverMode='auto';
    const calls = [];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700"><rect width="1000" height="700" fill="#637d88"/><circle cx="750" cy="180" r="90" fill="#dfcb9d"/></svg>';
    await page.route('http://studio.test/**', async route => {
      const request = route.request(), url = new URL(request.url()), body = ['POST','DELETE'].includes(request.method()) && request.postData() ? request.postDataJSON() || {} : {};
      calls.push({url:url.pathname,body});
      const json = data => route.fulfill({json:data});
      if (url.pathname === '/api/auth/me') return json({id:9,role:'user'});
      if (/^\/api\/images\/\d+\/preview$/.test(url.pathname))return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${url.pathname.includes('/1/')?600:1200}" height="${url.pathname.includes('/1/')?1200:600}"><rect width="100%" height="100%" fill="#678"/></svg>`});
      if (url.pathname === '/api/images/albums') return json([{id:8,name:'Travel',cover_image_id:albumCover,cover_mode:albumCoverMode}]);
      if (url.pathname === '/api/images/albums/8/cover') { albumCover=body.image_id;albumCoverMode=body.cover_mode||'auto';return json({id:8,cover_image_id:albumCover,cover_mode:albumCoverMode}); }
      if (url.pathname === '/api/images/trash-count') return json({count:records.filter(record=>record.deleted_at).length});
      if (url.pathname === '/api/images') return json(records.filter(record => !!record.deleted_at === (url.searchParams.get('trash') === '1')));
      if (request.method() === 'DELETE' && /^\/api\/images\/\d+\/versions$/.test(url.pathname)) {
        const record = records.find(item=>item.id===Number(url.pathname.split('/')[3]));
        record.versions = record.versions.filter(version=>!body.versions.includes(Number(version.version_num)) || Number(version.version_num)===1);
        record.current_path = record.versions.at(-1).file_path;
        return json({deleted_versions:body.versions,current_path:record.current_path});
      }
      if (url.pathname === '/api/images/bulk') {
        if (body.action === 'restore' && restoreFails) return route.fulfill({status:503,json:{message:'Recovery unavailable. Try again.'}});
        for (const record of records.filter(record => body.ids.includes(record.id))) {
          if (body.action === 'trash') record.deleted_at = new Date().toISOString();
          if (body.action === 'restore') record.deleted_at = null;
          if (body.action === 'favorite') record.is_favorite = true;
          if (body.action === 'unfavorite') record.is_favorite = false;
          if (body.action === 'move') { record.album_id = body.album_id; record.album_name = body.album_id ? 'Travel' : null; }
        }
        return json({updated:body.ids});
      }
      if (url.pathname === '/api/images/bulk-download') return route.fulfill({contentType:'application/zip',headers:{'Content-Disposition':'attachment; filename="photos.zip"'},body:Buffer.from('test zip')});
      if (request.method() === 'DELETE' && /^\/api\/images\/\d+$/.test(url.pathname)) { const id=Number(url.pathname.split('/').pop()),record=records.find(item => item.id === id); if(record)record.deleted_at=new Date().toISOString(); jobs=jobs.filter(job=>job.image_id!==id); return json({}); }
      if (request.method() === 'DELETE' && url.pathname.startsWith('/api/images/trash/')) { records = records.filter(record => record.id !== Number(url.pathname.split('/').pop())); return json({}); }
      if (url.pathname === '/api/generations/models') return json([{id:'klein',name:'Klein'}]);
      if (url.pathname === '/api/generations/rewrite-prompt') return rewriteFails ? route.fulfill({status:503,json:{message:'Remote AI unavailable; your prompt is unchanged.'}}) : json({prompt:body.negative ? 'Unwanted artifacts, accidental duplication, corrupted details.' : 'Morning light illuminates a blue ceramic cup beside the window.',model:'remote-test'});
      if (request.method() === 'POST' && url.pathname.endsWith('/cancel')) { const item = jobs.find(job => job.id === 'waiting'); item.state = 'cancelled'; return json(item); }
      if (request.method() === 'POST' && url.pathname.endsWith('/retry')) { const item = {...jobs[1],id:'retry',state:'queued',queue_position:2}; jobs.unshift(item); return json(item); }
      if (url.pathname === '/api/generations') { if (request.method() === 'POST') generationStarts++; return json(jobs); }
      if (url.pathname.startsWith('/api/generations/')) return json(jobs.find(job => job.id === url.pathname.split('/').pop()));
      if (url.pathname.startsWith('/uploads/')) return route.fulfill({contentType:'image/svg+xml',body:svg});
      const file = path.join(__dirname,'..','public',url.pathname.slice(1));
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({path:file});
      return route.fulfill({status:404,body:''});
    });
    records[0].album_id=8;records[1].album_id=8;
    await page.goto('http://studio.test/library.html');
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    await page.locator('#libraryAlbums > summary').click();
    await page.getByRole('button',{name:'Change cover: Travel',exact:true}).click();
    await page.locator('.album-cover-choice').filter({hasText:'Cup'}).click();
    await page.getByRole('button',{name:'Save cover',exact:true}).click();
    await page.waitForFunction(()=>!document.getElementById('photoLibraryDialog').open);assert.equal(albumCover,2);
    await page.reload();await page.locator('.album-change-cover').waitFor({state:'attached'});
    if(!await page.getByRole('button',{name:'Change cover: Travel',exact:true}).isVisible())await page.locator('#libraryAlbums > summary').click();
    await page.getByRole('button',{name:'Change cover: Travel',exact:true}).click();assert.equal(await page.locator('.album-cover-choice[aria-pressed=true]').textContent(),'Cup');
    await page.locator('.album-cover-choice').filter({hasText:'Automatic'}).click();await page.getByRole('button',{name:'Save cover',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('photoLibraryDialog').open);assert.equal(albumCover,null);
    await page.getByRole('button',{name:'Change cover: Travel',exact:true}).click();await page.getByRole('button',{name:'Sample cover',exact:true}).click();await page.getByRole('button',{name:'Save cover',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('photoLibraryDialog').open);assert.equal(albumCoverMode,'sample');
    assert.equal(await page.locator('.photo-library-album-card img').getAttribute('src'),'/media/sample-cover.webp');
    delete records[0].album_id;delete records[1].album_id;
    await page.reload();await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    const promptCard=page.locator('.photo-library-card').filter({has:page.locator('h3',{hasText:'Mountain'})});
    assert.equal(await promptCard.locator('.photo-library-card-actions > button[aria-label="Reuse prompt"]').isVisible(),true);
    await promptCard.getByRole('button',{name:'Reuse prompt',exact:true}).click();
    await page.waitForURL('**/generate.html*');
    await page.waitForFunction(()=>document.getElementById('generationPrompt')?.value === 'A mountain with silver clouds');
    assert.equal(generationStarts,0);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('photoStudio.reusePrompt')),null);
    await page.locator('#generationPrompt').fill('Edited reused prompt');
    await page.reload();
    await page.waitForFunction(()=>document.getElementById('generationPrompt')?.value === 'Edited reused prompt');
    await page.goto('http://studio.test/library.html');
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    const noPromptCard=page.locator('.photo-library-card').filter({has:page.locator('h3',{hasText:'Forest'})});
    assert.equal(await noPromptCard.getByRole('button',{name:'No saved prompt for this version',exact:true}).isDisabled(),true);
    await page.locator('#photoLibrarySearch').fill('silver clouds');
    assert.equal(await page.locator('.photo-library-card').count(),1);
    await page.locator('#photoLibraryClearFilters').click();
    const generatedCard=page.locator('.photo-library-card').filter({has:page.locator('h3',{hasText:'Cup'})});
    await generatedCard.locator('.photo-library-more > summary').click();
    await generatedCard.getByRole('button',{name:'Move photo to Recently deleted',exact:true}).click();
    assert.match(await page.locator('#photoLibraryDialogContent').innerText(),/all their versions/);
    await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 2);
    assert.equal(await page.locator('#photoLibraryDialog').evaluate(dialog=>dialog.open),false);
    assert.equal(await page.locator('#libraryTrash').getAttribute('aria-label'),'Recently deleted (1)');
    assert.match(await page.locator('#libraryNoticeMessage').innerText(),/Photo moved to Recently deleted/);
    restoreFails=true;
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#photoLibraryStatus').textContent.includes('Recovery unavailable'));
    assert.equal(records.filter(record=>record.deleted_at).length,1,'Failed Undo must keep the photo deleted');
    assert.equal(await page.locator('#libraryNoticeAction').innerText(),'Undo');
    restoreFails=false;
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    assert.equal(await page.locator('#libraryTrash').getAttribute('aria-label'),'Recently deleted (0)');
    assert.match(await page.locator('#libraryNoticeMessage').innerText(),/Photo restored/);
    await page.getByRole('button',{name:'View in library',exact:true}).click();
    assert.equal(await page.locator('#libraryAll').getAttribute('aria-selected'),'true');
    await generatedCard.locator('.photo-library-more > summary').click();
    await generatedCard.getByRole('button',{name:'Move photo to Recently deleted',exact:true}).click();
    await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 2);
    await toggleDeleted();
    assert.equal(await page.locator('#libraryTrash').getAttribute('aria-selected'),'true');
    assert.match(await page.locator('#libraryTrashHelp').innerText(),/hidden from your library/);
    assert.equal(await page.locator('#libraryAlbums').isVisible(),false);
    assert.equal(await page.locator('.photo-library-card-actions > .danger').count(),0);
    await page.setViewportSize({width:390,height:1000});
    await page.waitForFunction(()=>document.querySelectorAll('.library-restore-primary').length===1);
    await fs.promises.mkdir(path.join(__dirname,'../data/ui-audit'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'../data/ui-audit/library-recovery-filled-mobile.png'),fullPage:true});
    await page.locator('.photo-library-more > summary:visible').click();
    await page.locator('.photo-library-more[open]').getByRole('button',{name:'Delete permanently',exact:true}).click();
    await page.locator('#photoLibraryDialogCancel').click();
    assert.equal(records.filter(record=>record.deleted_at).length,1);
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'Restore to library',exact:true}).click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 0);
    await page.getByRole('button',{name:'View in library',exact:true}).click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    assert.equal(await page.locator('#libraryAll').getAttribute('aria-selected'),'true');
    await page.locator('.library-search-options > summary').click();
    await page.locator('#libraryModelFilter').selectOption('qwen');
    assert.equal(await page.locator('.photo-library-card').count(),1);
    await page.locator('#photoLibraryClearFilters').click();
    await page.locator('#libraryDateFrom').fill('2026-01-01'); await page.locator('#libraryDateFrom').dispatchEvent('change');
    assert.equal(await page.locator('.photo-library-card').count(),2);
    await page.locator('#photoLibraryClearFilters').click();
    await page.getByRole('button',{name:'Add favorite',exact:true}).first().click();
    await page.locator('#libraryFavorites').click();
    assert.equal(await page.locator('.photo-library-card').count(),1);
    await page.locator('#photoLibraryClearFilters').click();
    await page.locator('#librarySelectVisible').check();
    assert.equal(await page.locator('#librarySelectionCount').textContent(),'3 selected');
    await page.locator('#libraryMoveAlbum').selectOption('8');
    await page.locator('[data-library-action=move]').click();
    await page.waitForFunction(() => document.getElementById('librarySelectionCount').textContent === '0 selected');
    assert.ok(records.every(record => record.album_id === 8));
    await page.locator('#librarySelectVisible').check();
    await page.locator('[data-library-action=share]').click();
    assert.ok(await page.locator('#photoLibraryDialog').evaluate(dialog => dialog.open));
    await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => !document.getElementById('photoLibraryDialog').open);
    await page.locator('#librarySelectVisible').check();
    const download = page.waitForEvent('download'); await page.locator('[data-library-action=download]').click(); await download;
    await page.locator('[data-library-action=trash]').click(); await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 0);
    await toggleDeleted();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    await page.locator('#librarySelectVisible').check(); await page.locator('[data-library-action=restore]').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 0);
    await toggleDeleted();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 3);
    await page.locator('.library-photo-select input[value="3"]').check();
    await page.locator('[data-library-action=trash]').click(); await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 2);
    await toggleDeleted();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 1);
    await page.locator('#librarySelectVisible').check(); await page.locator('[data-library-action=permanent]').click();
    assert.match(await page.locator('#photoLibraryDialogTitle').textContent(),/Permanently/);
    await page.locator('#photoLibraryDialogCancel').click();
    assert.equal(records.length,3);
    await page.locator('[data-library-action=permanent]').click(); await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 0);
    assert.equal(records.length,2);
    await toggleDeleted();
    await page.waitForFunction(() => document.querySelectorAll('.photo-library-card').length === 2);
    await page.evaluate(record => window.LibraryPhotoViewer.open({row:record,filePath:record.current_path,download:()=>{}}),records[0]);
    await page.locator('.lv-image').waitFor({state:'visible'});
    await page.locator('.lv-compare').click();
    await page.locator('.lv-before-image').waitFor({state:'visible'});
    await page.locator('.lv-comparison-slider').fill('25');
    assert.match(await page.locator('.lv-before-image').getAttribute('style'),/75%/);
    await page.locator('.lv-plus').click();
    const widths = await page.evaluate(() => [document.querySelector('.lv-image').getBoundingClientRect().width,document.querySelector('.lv-before-image').getBoundingClientRect().width]);
    assert.ok(Math.abs(widths[0]-widths[1]) < 1);
    await page.locator('.lv-close').click();
    await page.locator('#libraryShowVersions').check();
    for (const mode of ['grid','masonry','list']) {
      await page.locator(`[data-layout=${mode}]`).click(); assert.equal(await page.locator('.photo-library-card').count(),2);
      if(mode==='list'){
        const boxes=await page.locator('.photo-library-card').evaluateAll(cards=>cards.map(card=>{const rect=card.getBoundingClientRect();return {x:rect.x,y:rect.y,right:rect.right};}));
        assert.ok(Math.abs(boxes[0].y-boxes[1].y)<1&&boxes[1].x>=boxes[0].right,'List must display two entries side by side on desktop');
      }
      await page.waitForFunction(()=>[...document.querySelectorAll('.photo-library-card > button > img')].every(image=>image.complete&&image.naturalWidth>0));
      assert.ok(await page.locator('.photo-library-card > button > img').evaluateAll(images=>images.every(image=>{
        const frame=image.parentElement.getBoundingClientRect(),rect=image.getBoundingClientRect();
        return getComputedStyle(image).objectFit==='contain'&&rect.top>=frame.top-1&&rect.bottom<=frame.bottom+1&&rect.width<=frame.width+1&&image.src.includes('/preview?version=');
      })),mode+' must show full uncropped portrait and landscape previews inside their frames');
      assert.ok(await page.locator('.photo-library-card').evaluateAll(cards => cards.every(card => {
        const mainVersion = card.querySelector(':scope > button').getAttribute('aria-label').match(/version (\d+)/i)?.[1];
        return [...card.querySelectorAll('.photo-library-version-image')].every(button => button.getAttribute('aria-label').match(/version (\d+)/i)?.[1] !== mainVersion);
      })), 'Additional versions must not repeat the displayed photo or its menu');
      assert.ok(await page.locator('.photo-library-card').evaluateAll(cards => cards.every(card => {
        const checkbox=card.querySelector('.library-photo-select input').getBoundingClientRect(), photo=card.querySelector(':scope > button').getBoundingClientRect();
        return checkbox.right <= photo.left || checkbox.bottom <= photo.top || checkbox.left >= photo.right || checkbox.top >= photo.bottom;
      })), 'Library selection must not cover photos');
    }
    await page.setViewportSize({width:390,height:1000});
    await page.locator('#libraryAll').focus(); await page.keyboard.press('End');
    await page.waitForFunction(()=>document.querySelector('#libraryTrash').getAttribute('aria-selected')==='true');
    assert.match(await page.locator('#libraryTrashHelp').innerText(),/Restore them here/);
    await fs.promises.mkdir(path.join(__dirname,'../data/ui-audit'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'../data/ui-audit/library-recovery-mobile.png'),fullPage:true});
    await page.keyboard.press('Home');
    await page.waitForFunction(()=>document.querySelector('#libraryAll').getAttribute('aria-selected')==='true');
    await page.waitForFunction(()=>!document.querySelector('#photoLibraryRefresh').disabled && document.querySelectorAll('.photo-library-card').length>=2);
    const mobileRows=await page.locator('.photo-library-card').evaluateAll(cards=>cards.map(card=>card.getBoundingClientRect().y));assert.ok(mobileRows[1]>mobileRows[0],'List must stack on mobile');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    await page.goto('http://studio.test/generate.html');
    await page.waitForFunction(() => !document.getElementById('generationHistoryRefresh').disabled);
    assert.equal(await page.locator('#generationProgressResults .generation-result').count(),1);
    assert.equal(await page.locator('#generationResults .generation-result[data-state=queued]').count(),0);
    await page.locator('#generationHistorySearch').fill('forest');
    assert.equal(await page.locator('#generationResults .generation-result').count(),1);
    assert.equal(await page.locator('#generationProgressResults .generation-result').count(),1);
    await page.locator('#generationHistorySearch').fill('');
    assert.equal(await page.locator('.generation-result').count(),3);
    assert.ok(await page.locator('[data-id=saved]').evaluate(card => {
      const checkbox=card.querySelector('.generation-select input').getBoundingClientRect(), preview=card.querySelector('.generation-result-preview').getBoundingClientRect();
      return checkbox.bottom <= preview.top;
    }), 'Generate selection must be outside the preview');
    const original = 'A blue cup by a window'; await page.locator('#generationPrompt').fill(original);
    await page.locator('#generationImprovePrompt').click();
    await page.waitForFunction(() => document.getElementById('generationPrompt').value.startsWith('Morning light'));
    await page.locator('#generationRevertPrompt').click(); assert.equal(await page.locator('#generationPrompt').inputValue(),original);
    await page.locator('#generationNegativeDetails > summary').click();
    await page.locator('#generationRegenerateNegative').click();
    await page.waitForFunction(() => !!document.getElementById('generationNegativePrompt').value);
    await page.locator('#generationRevertNegative').click(); assert.equal(await page.locator('#generationNegativePrompt').inputValue(),'');
    rewriteFails = true; await page.locator('#generationImprovePrompt').click();
    await page.waitForFunction(() => document.getElementById('generationStatus').textContent.includes('unavailable'));
    assert.equal(await page.locator('#generationPrompt').inputValue(),original);
    await page.getByRole('button',{name:'Cancel waiting image'}).first().click();
    await page.waitForFunction(() => document.querySelector('[data-id=waiting]').dataset.state === 'cancelled');
    assert.equal(await page.locator('#generationProgressSection').isVisible(),false);
    await page.getByRole('button',{name:'Retry image',exact:true}).last().click();
    await page.waitForFunction(() => !!document.querySelector('[data-id=retry]'));
    assert.equal(await page.locator('#generationProgressResults [data-id=retry]').count(),1);
    Object.assign(jobs.find(job => job.id === 'retry'),{state:'saved',image_id:99,path:'/uploads/finished.png'});
    await page.waitForFunction(() => !!document.querySelector('#generationResults [data-id=retry][data-state=saved]'));
    assert.equal(await page.locator('#generationProgressSection').isVisible(),false);
    const savedCard=page.locator('#generationResults [data-id=saved]');
    await savedCard.locator('.generation-image-actions > summary').click();
    await savedCard.getByRole('button',{name:/Delete generated image/}).click();
    await page.waitForFunction(() => !document.querySelector('#generationResults [data-id=saved]'));
    assert.equal(await page.locator('dialog[open]').count(),0);
    const savedJob=(id,batch)=>({id:'photo-'+id,image_id:id,state:'saved',prompt:'Test image',model:'klein',width:512,height:512,aspect_ratio:'1:1',path:'/uploads/test.png',batch_id:batch});
    jobs=[savedJob(40,'a'),savedJob(41,'a'),savedJob(42,'b')];
    await page.locator('#generationHistoryRefresh').click();
    await page.waitForFunction(()=>document.querySelectorAll('#generationResults .generation-result').length===3);
    await page.locator('.generation-delete-batch').first().click();
    await page.waitForFunction(()=>document.querySelectorAll('#generationResults .generation-result').length===1);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.locator('#generationDeletePage').click();
    await page.waitForFunction(()=>document.querySelectorAll('#generationResults .generation-result').length===0);
    jobs=[savedJob(43,'c'),savedJob(44,'d')];
    await page.locator('#generationHistoryRefresh').click();
    await page.waitForFunction(()=>document.querySelectorAll('#generationResults .generation-result').length===2);
    await page.locator('#generationSelectPage').check(); await page.locator('#generationDeleteSelected').click();
    await page.waitForFunction(()=>document.querySelectorAll('#generationResults .generation-result').length===0);
    assert.equal(await page.locator('dialog[open]').count(),0);
    records.push(...[4,5].map(id=>({id,original_name:'Generated '+id,original_path:'/uploads/generated-'+id+'.png',current_path:'/uploads/generated-'+id+'.png',versions:[{version_num:1,file_path:'/uploads/generated-'+id+'.png',kind:'generated'}]})));
    await page.goto('http://studio.test/library.html');
    await page.waitForFunction(()=>document.querySelectorAll('.photo-library-card').length===3);
    for(const id of[4,5])await page.locator(`.library-photo-select input[value="${id}"]`).check();
    await page.locator('[data-library-action=trash]').click();
    await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(()=>document.querySelectorAll('.photo-library-card').length===1);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await toggleDeleted();
    await page.waitForFunction(()=>document.querySelectorAll('.photo-library-card').length===3);
    await page.locator('#librarySelectVisible').check(); await page.locator('[data-library-action=permanent]').click();
    assert.match(await page.locator('#photoLibraryDialogContent').innerText(),/cannot be recovered/);
    await page.locator('#photoLibraryDialogCancel').click();
    assert.equal(records.length,4);
    await page.locator('[data-library-action=permanent]').click(); await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(()=>document.querySelectorAll('.photo-library-card').length===0);
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(records.length,1); assert.equal(records[0].id,1);
    records = [{id:88,original_name:'Version deletion check',original_path:'/uploads/original.png',current_path:'/uploads/enhanced.png',versions:[{version_num:1,file_path:'/uploads/original.png',kind:'uploaded'},{version_num:2,file_path:'/uploads/enhanced.png',kind:'restored'}]}];
    await page.goto('http://studio.test/library.html');
    assert.equal(await page.locator('.photo-library-card-actions > .library-delete-version').count(),0);
    await page.locator('.photo-library-more > summary:visible').first().click();
    const menuBox = await page.locator('.photo-library-more[open] .photo-library-menu').boundingBox();
    assert.ok(menuBox.x >= 0 && menuBox.y >= 0 && menuBox.x + menuBox.width <= 391 && menuBox.y + menuBox.height <= 1001,'Mobile action menu must stay inside the viewport');
    await fs.promises.mkdir(path.join(__dirname,'../data/ui-audit'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'../data/ui-audit/library-actions-mobile.png')});
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.photo-library-more[open]').count(),0);
    assert.equal(await page.locator('.photo-library-more > summary:visible').first().evaluate(node=>node===document.activeElement),true);
    await page.setViewportSize({width:1440,height:1000});
    await page.locator('.photo-library-more > summary:visible').first().click();
    await page.screenshot({path:path.join(__dirname,'../data/ui-audit/library-actions-desktop.png')});
    assert.equal(await page.locator('.photo-library-menu:visible .library-photo-trash').innerText(),'🗑️\nMove photo to Recently deleted');
    assert.equal(await page.locator('.photo-library-card-actions > .library-delete-version').count(),0);
    const deleteVersion = page.getByRole('button',{name:'Delete version 2',exact:true}).first();
    assert.equal(await deleteVersion.innerText(),'×\nDelete version 2');
    await deleteVersion.click();
    assert.match(await page.locator('#photoLibraryDialogContent').innerText(),/original and other versions stay/);
    assert.match(await page.locator('#photoLibraryDialogContent').innerText(),/cannot be recovered/);
    await page.locator('#photoLibraryDialogCancel').click();
    assert.equal(records[0].versions.length,2,'Cancelling must preserve the version');
    await page.locator('.photo-library-more > summary:visible').first().click();
    await deleteVersion.click(); await page.locator('#photoLibraryDialogSave').click();
    await page.waitForFunction(()=>!document.querySelector('.library-delete-version'));
    assert.equal(records[0].versions.length,1);assert.equal(records[0].versions[0].version_num,1);assert.equal(records[0].current_path,'/uploads/original.png');
    assert.equal(generationStarts,0); assert.deepEqual(errors,[]);
    assert.ok(calls.some(call => call.url === '/api/images/bulk' && call.body.action === 'share'));
    console.log('Passed Library bulk actions, ZIP, favorites, prompt/model/date filters, recovery, comparison/zoom, layouts/mobile, remote rewrite/revert/failure, queue cancel/retry.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode=1; });
