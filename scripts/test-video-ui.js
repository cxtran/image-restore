// Regression checks run against mocked APIs; no AI jobs are submitted.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ ...(process.platform === 'win32' ? { channel: 'msedge' } : {}), headless: true });
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(6000); await page.clock.install();
    const errors = [], starts = []; let videos = [], failures = 0, invalidHistory = false, holdRead = false, holdPost = false, heldRead, heldPost, announceHeldRead;
    let navigations = 0; page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    page.on('pageerror', error => errors.push(error.message));
    const base = { prompt: 'A calm lake with gentle water movement', model: 'wan21-small', width: 832, height: 480, seconds: 2, fps: 16, aspect_ratio: '16:9', workflow_version: 2 };
    await page.route('**/*', async route => {
      const url = new URL(route.request().url()).pathname;
      if (url === '/api/auth/me') return route.fulfill({ json: { id: 9, email: 'test@example.local', role: 'admin' } });
      if (url === '/api/videos/models') return route.fulfill({ json: require('../utils/videoWorkflow').videoModels });
      if (url === '/api/images') return route.fulfill({ json: [] });
      if (url === '/api/videos' && route.request().method() === 'GET') {
        if (failures) { failures--; return route.fulfill({ status: 503, json: { message: 'Temporary history outage' } }); }
        if (invalidHistory) { invalidHistory = false; return route.fulfill({ json: {} }); }
        for(const video of videos)if(video.state==='cancelling'){video.state='cancelled';video.status='Generation cancelled.';}
        const snapshot = structuredClone(videos);
        if (holdRead) { holdRead = false; heldRead = { route, snapshot }; announceHeldRead(); return; }
        return route.fulfill({ json: snapshot });
      }
      if (url === '/api/videos' && route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        const previous = videos.find(video => video.request_key === body.request_key);
        if (previous) return route.fulfill({ json: previous });
        if (videos.some(video => video.state === 'queued')) return route.fulfill({ status: 429, json: { message: 'A video is still running' } });
        starts.push(body);
        const video = { ...base, ...body, id: 'video-' + starts.length, state: 'queued', progress: 15, status: 'Rendering video…' }; videos.unshift(video);
        if (holdPost) { holdPost = false; heldPost = route; return; }
        return route.fulfill({ status: 202, json: video });
      }
      if(url.endsWith('/cancel')&&route.request().method()==='POST'){const video=videos.find(item=>url.includes('/'+item.id+'/'));video.state='cancelling';video.status='Cancelling generation…';return route.fulfill({status:202,json:video});}
      if (url.startsWith('/api/videos/')) return route.fulfill({ status: 404, json: { message: 'Video not found' } });
      const file = path.join(__dirname, '../public', url);
      return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    });
    const complete = (id, state = 'saved') => {
      const video = videos.find(video => video.id === id); video.state = state; video.progress = state === 'saved' ? 100 : null;
      if (state === 'saved') { video.path = `/api/videos/${id}/file`; video.download = `/api/videos/${id}/download`; }
      else video.error = 'Generation failed';
    };
    const waitIdle = () => page.waitForFunction(() => document.querySelector('#videoForm').getAttribute('aria-busy') === 'false' && !document.querySelector('#videoSubmit').disabled);
    const start = async expected => {
      await page.locator('#videoSubmit').click();
      await page.waitForFunction(count => document.querySelectorAll('.video-card').length === count, expected);
      await waitIdle(); assert.equal(starts.length, expected);
    };
    await page.goto('http://video-test.local/video.html');
    await page.waitForFunction(() => !document.querySelector('#videoRefresh').disabled);
    await page.locator('#videoPrompt').fill(base.prompt);
    await start(1);
    // Clicking again during an active job checks server state without duplicating it.
    await page.locator('#videoSubmit').click();
    await page.waitForFunction(() => document.querySelector('#videoStatus').textContent.includes('still generating'));
    await waitIdle(); assert.equal(starts.length, 1);
    // A completed job can be followed immediately, before the next scheduled poll.
    complete('video-1'); await start(2);
    // Failed progress reads cannot leave Generate disabled or require a page reload.
    complete('video-2'); failures = 1; await page.clock.runFor(4100);
    await page.waitForFunction(() => document.querySelector('#videoStatus').textContent.includes('Progress will be checked again'));
    assert.equal(await page.locator('#videoSubmit').isEnabled(), true); await start(3);
    // An older in-flight history response must not erase a newer accepted job.
    complete('video-3'); holdRead = true;
    const readHeld = new Promise(resolve => { announceHeldRead = resolve; });
    await page.clock.runFor(4100); await readHeld;
    await start(4);
    await heldRead.route.fulfill({ json: heldRead.snapshot });
    await page.waitForFunction(() => document.querySelector('#videoResults').getAttribute('aria-busy') === 'false');
    assert.equal(await page.locator('[data-id="video-4"]').count(), 1);
    // A timed-out submit can already have been accepted. Recover it from history,
    // then issue a fresh request key for the next video instead of replaying it.
    complete('video-4'); holdPost = true;
    await page.locator('#videoSubmit').click();
    await page.waitForFunction(() => document.querySelector('#videoForm').getAttribute('aria-busy') === 'true');
    // Wait for the route handler to reserve the accepted fake job.
    while (!heldPost) await new Promise(resolve => setTimeout(resolve, 5));
    await page.clock.runFor(120100); await waitIdle();
    assert.equal(starts.length, 5); assert.equal(await page.locator('[data-id="video-5"]').count(), 1);
    await heldPost.fulfill({ json: videos.find(video => video.id === 'video-5') }).catch(() => {});
    complete('video-5'); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => document.querySelector('#videoSubmit').textContent.includes('✦ Generate video'));
    await start(6); assert.notEqual(starts[5].request_key, starts[4].request_key);
    // Returning to the page reconciles completed/failed jobs immediately.
    complete('video-6', 'failed'); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelector('[data-id="video-6"]').dataset.state === 'failed');
    await start(7);
    invalidHistory = true; await page.clock.runFor(4100);
    await page.waitForFunction(() => document.querySelector('#videoStatus').textContent.includes('invalid history'));
    await waitIdle(); complete('video-7'); await start(8);
    await page.locator('[data-id="video-8"] .video-cancel').click();await page.waitForFunction(()=>document.querySelector('[data-id="video-8"]').dataset.state==='cancelling');await page.clock.runFor(4100);await page.waitForFunction(()=>document.querySelector('[data-id="video-8"]').dataset.state==='cancelled');assert.equal(await page.locator('[data-id="video-8"] .video-cancel').count(),0);assert.equal(videos.find(video=>video.id==='video-7').state,'saved');
    assert.equal(new Set(starts.map(body => body.request_key)).size, 8);
    assert.equal(navigations, 1, 'Every video starts on the same page without reloading');
    assert.deepEqual(errors, []);
    console.log('Passed: 8 consecutive video starts without reload; active-job limit, stale polling, timeout recovery, request-key reuse safety, history races, focus/online recovery, invalid responses.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
