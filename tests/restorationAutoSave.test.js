const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness(autoSave, failCommit = false) {
  const source = fs.readFileSync(require.resolve('../public/restoration.js'), 'utf8');
  const calls = [], elements = new Map(), committed = new Set();
  let serial = 0;
  const settings = { restoreBackend: 'comfyui', restoreAiSeed: '10' };
  const context = vm.createContext({
    console, settings, calls,
    memorial: { id: 7 }, active: null, generativeAvailable: true, loadedRecipe: null,
    failed: null, preview: null, aiPreview: null, aiOptions: [], session: 1, operationId: 0,
    autoSaveInput: { checked: autoSave },
    values: () => settings, serialize: () => ({}), key: () => String(++serial),
    settingsKey: () => JSON.stringify(settings),
    isCurrent: op => op.session === 1,
    el: id => { if (!elements.has(id)) elements.set(id, { style: {}, naturalWidth: 100, naturalHeight: 100 }); return elements.get(id); },
    clearAiOptions() {}, busy() {}, progress() {}, notice() {}, dirty() {}, renderAiOptions() {},
    cancelRemote: async () => {}, delay: async () => {},
    watch: async () => true, ensureOriginal: async () => {},
    loadPreview: async op => { context.preview = { jobId: op.jobId, file: op.jobId + '.png', settings, key: JSON.stringify(settings), outputSize: [100, 100] }; },
    request: async (url, body) => {
      calls.push({ url, body });
      if (url.endsWith('/start')) return { jobId: 'preview-' + serial++ };
      if (url.endsWith('/render')) return { jobId: 'full-' + body.jobId };
      if (url.endsWith('/finalize')) return { preview: body.jobId + '.png' };
      if (url.endsWith('/commit')) {
        committed.add(body.jobId);
        if (failCommit) { failCommit = false; throw new Error('Lost save response'); }
      }
      return {};
    },
    close: () => calls.push({ url: 'close' }),
    window: { refreshRestorationImages: async () => {}, restorationNotice() {} }
  });
  vm.runInContext(source.slice(source.indexOf('  async function run('), source.indexOf('  async function cancel()')), context);
  return { context, calls, committed };
}

test('opt-in saves every generated option at full size without manual apply', async () => {
  const { context, calls, committed } = harness(true);
  await context.run('preview', null, 3);
  assert.equal(committed.size, 3);
  assert.equal(calls.filter(call => call.url.endsWith('/start')).length, 3);
  assert.equal(calls.filter(call => call.url.endsWith('/render')).length, 3);
  assert.ok([...committed].every(id => id.startsWith('full-')));
  assert.equal(calls.some(call => call.url === 'close'), false);
  assert.equal(context.preview.saved, true);
});

test('manual review remains the default when automatic save is off', async () => {
  const { context, calls } = harness(false);
  await context.run('preview', null, 2);
  assert.equal(calls.filter(call => call.url.endsWith('/commit')).length, 0);
  assert.equal(calls.some(call => call.url === 'close'), false);
});

test('lost save response retries the same full-size job without regenerating or duplicating it', async () => {
  const { context, calls, committed } = harness(true, true);
  await context.run('preview', null, 2);
  assert.ok(context.failed);
  await context.run('preview', context.failed);
  assert.equal(committed.size, 2);
  assert.equal(calls.filter(call => call.url.endsWith('/start')).length, 2);
  const saves = calls.filter(call => call.url.endsWith('/commit'));
  assert.equal(saves[0].body.jobId, saves[1].body.jobId);
  assert.equal(calls.some(call => call.url === 'close'), false);
  assert.equal(context.preview.saved, true);
});

test('manual saving keeps the result in the editor and marks it as already saved', async () => {
  const { context, calls, committed } = harness(false);
  await context.run('preview');
  await context.run('full');
  assert.equal(committed.size, 1);
  assert.equal(context.preview.saved, true);
  assert.equal(calls.some(call => call.url === 'close'), false);
  await context.run('preview');
  assert.equal(context.preview.saved, undefined, 'A new generation can be reviewed and saved normally');
});

for (const mode of ['full', 'preview-save']) {
  test(`${mode} clears saving progress before the library refresh finishes`, async () => {
    const { context } = harness(false);
    await context.run('preview');
    context.aiPreview = { ...context.preview };
    const row = context.el('restoreProgressRow');
    context.progress = () => { row.style.visibility = 'visible'; };
    let busy = false, refreshed = false, release;
    context.busy = value => { busy = value; };
    context.window.refreshRestorationImages = () => {
      refreshed = true;
      return new Promise(resolve => { release = resolve; });
    };
    const saving = context.run(mode);
    for (let turn = 0; !refreshed && turn < 30; turn++) await Promise.resolve();
    assert.equal(refreshed, true);
    assert.equal(context.preview.saved, true);
    assert.equal(context.active, null);
    assert.equal(row.style.visibility, 'hidden');
    assert.equal(busy, false);
    release();
    await saving;
  });
}
