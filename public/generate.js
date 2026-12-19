(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const modelDefinitions = window.GenerationModels || [];
  const groupCache = new Map(), cardCache = new Map();
  let results = [], timer = null, deleting = null, deleteReturnFocus = null, viewedId = null, viewerOverflow = '';
  let reference = null, referenceObjectUrl = null, draftKey = null;
  let initializing = true, submitting = false, refreshing = false;
  const starters = {
    portrait: 'A candid portrait of a woman by an open window, soft natural light, subtle film grain, warm tones, realistic photography.',
    landscape: 'A peaceful lakeside cabin at sunrise, soft mist on the water, pine trees, warm natural light, realistic landscape photography.',
    product: 'A ceramic coffee cup on a stone pedestal, soft studio lighting, warm beige background, gentle shadows, minimalist product photography.'
  };
  const status = (message, tone = 'info') => {
    el('generationStatus').textContent = message;
    el('generationStatus').dataset.tone = tone;
  };
  function modelName(result) {
    return result.model === 'qwen' && result.reference_image_id ? 'Qwen Image Edit' : modelDefinitions.find(model => model.id === (result.model || 'klein'))?.name || result.model || 'Image model';
  }
  function syncComposer() {
    const count = Number(el('generationCount').value), prompt = el('generationPrompt').value;
    const model = modelDefinitions.find(model => model.id === el('generationModel').value);
    el('generationPromptCount').textContent = `${prompt.length.toLocaleString('en-US')} / 2,000`;
    el('generationNegativeCount').textContent = `${el('generationNegativePrompt').value.length.toLocaleString('en-US')} / 2,000`;
    el('generationNegativeIndicator').hidden = !el('generationNegativePrompt').value.trim();
    el('generationClearPrompt').hidden = !prompt;
    el('generationStarters').hidden = !!prompt.trim();
    el('generationSubmitLabel').textContent = submitting ? 'Starting…' : `Generate ${count > 1 ? `${count} images` : 'image'}`;
    el('generationSubmit').disabled = initializing || submitting || refreshing || !el('generationModel').value;
    el('generationHistoryRefresh').disabled = initializing || submitting || refreshing;
    el('generationForm').setAttribute('aria-busy', String(submitting));
    el('generationModel').title = model?.description || '';
    el('generationModelHint').textContent = reference && model?.id === 'qwen' ? 'Qwen uses Image Edit to guide your new image with this reference.' : model?.description || 'Choose an available model to start creating.';
    el('generationReferenceHint').hidden = !reference || model?.id !== 'qwen';
    for (const id of ['generationReference', 'generationReferenceRemove', 'generationReferencePick']) el(id).disabled = submitting;
  }
  function saveDraft() {
    if (!draftKey) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ prompt: el('generationPrompt').value, negative_prompt: el('generationNegativePrompt').value, model: el('generationModel').value, ratio: el('generationRatio').value, count: el('generationCount').value }));
    } catch (_) { /* A full or disabled browser store must not prevent generation. */ }
  }
  function restoreDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (!draft) return;
      if (typeof draft.prompt === 'string') el('generationPrompt').value = draft.prompt.slice(0, 2000);
      if (typeof draft.negative_prompt === 'string') el('generationNegativePrompt').value = draft.negative_prompt.slice(0, 2000);
      el('generationNegativeDetails').open = !!el('generationNegativePrompt').value.trim();
      for (const [id, value] of [['generationModel', draft.model], ['generationRatio', draft.ratio], ['generationCount', draft.count]]) {
        if ([...el(id).options].some(option => option.value === String(value))) el(id).value = String(value);
      }
    } catch (_) { /* Ignore an unavailable or outdated draft. */ }
  }
  function populateModels(models) {
    const select = el('generationModel'), selected = select.value, groups = new Map();
    select.replaceChildren();
    for (const model of models) {
      const name = model.group || 'Image models';
      if (!groups.has(name)) { const group = document.createElement('optgroup'); group.label = name; groups.set(name, group); select.append(group); }
      const option = new Option(model.name, model.id); option.title = model.description || ''; groups.get(name).append(option);
    }
    select.value = models.some(model => model.id === selected) ? selected : models[0]?.id || '';
    if (!models.length) select.add(new Option('No models available', ''));
    syncComposer();
  }
  populateModels(modelDefinitions);
  function setReference(next) {
    if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
    referenceObjectUrl = next?.file ? URL.createObjectURL(next.file) : null;
    reference = next;
    el('generationReferencePreview').hidden = !next;
    const image = el('generationReferenceImage');
    if (next) { image.hidden = false; image.src = referenceObjectUrl || next.path; } else image.removeAttribute('src');
    el('generationReferenceName').textContent = next?.name || 'Saved reference photo';
    el('generationReferenceName').title = el('generationReferenceName').textContent;
    if (!next?.file) el('generationReference').value = '';
    syncComposer();
  }
  el('generationReferenceImage').onerror = event => { event.target.hidden = true; };
  el('generationReferenceImage').onload = event => { event.target.hidden = false; };
  el('generationReferencePick').onclick = () => el('generationReference').click();
  el('generationReference').onchange = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) { status('Reference photos must be 25 MB or smaller.', 'error'); event.target.value = ''; return; }
    if (!/\.(jpe?g|png|webp|tiff?)$/i.test(file.name)) { status('Choose a JPEG, PNG, WebP or TIFF reference photo.', 'error'); event.target.value = ''; return; }
    setReference({ file, name: file.name }); status('');
  };
  el('generationReferenceRemove').onclick = () => setReference(null);
  for (const id of ['generationPrompt', 'generationNegativePrompt', 'generationModel', 'generationRatio', 'generationCount']) {
    el(id).addEventListener(id.endsWith('Prompt') ? 'input' : 'change', () => { syncComposer(); saveDraft(); });
  }
  el('generationClearPrompt').onclick = () => { el('generationPrompt').value = ''; syncComposer(); saveDraft(); el('generationPrompt').focus(); };
  document.querySelectorAll('[data-prompt-idea]').forEach(button => {
    button.onclick = () => { el('generationPrompt').value = starters[button.dataset.promptIdea]; syncComposer(); saveDraft(); el('generationPrompt').focus(); };
  });
  el('generationForm').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault(); if (!event.repeat && !el('generationSubmit').disabled) el('generationForm').requestSubmit();
    }
  });
  function reuseSettings(first, count) {
    if (submitting) return;
    el('generationPrompt').value = first.prompt;
    el('generationNegativePrompt').value = first.negative_prompt || '';
    el('generationNegativeDetails').open = !!el('generationNegativePrompt').value.trim();
    el('generationRatio').value = first.aspect_ratio;
    el('generationCount').value = String(Math.min(4, count));
    const available = [...el('generationModel').options].some(option => option.value === (first.model || 'klein'));
    if (available) el('generationModel').value = first.model || 'klein';
    setReference(first.reference_image_id ? { imageId: first.reference_image_id, path: first.reference_path, name: 'Saved reference photo' } : null);
    syncComposer(); saveDraft();
    status(available ? '' : 'The original model is unavailable. Choose an available model before generating.', available ? 'info' : 'error');
    el('generationPrompt').focus();
  }
  function requestKey() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  async function api(url, options = {}) {
    const res = await fetch(url, { credentials: 'include', ...options });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.message || 'Unable to complete the request.'), { status: res.status });
    return data;
  }
  const viewer = el('generationViewer');
  function showImage(result) {
    viewedId = result.id;
    const available = results.filter(item => item.path), index = available.findIndex(item => item.id === result.id);
    el('generationViewerImage').src = result.path; el('generationViewerImage').alt = result.prompt;
    el('generationViewerMeta').textContent = `${modelName(result)} · ${result.width} × ${result.height} · ${index + 1} of ${available.length}`;
    el('generationViewerPrompt').textContent = result.prompt;
    el('generationViewerDownload').href = `/api/images/${result.image_id}/download?version=1`;
    el('generationViewerPrevious').disabled = index <= 0;
    el('generationViewerNext').disabled = index < 0 || index === available.length - 1;
    if (!viewer.open) { viewerOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; viewer.showModal(); }
  }
  function stepImage(direction) {
    const available = results.filter(item => item.path), index = available.findIndex(item => item.id === viewedId);
    if (available[index + direction]) showImage(available[index + direction]);
  }
  el('generationViewerClose').onclick = () => viewer.close();
  viewer.addEventListener('close', () => { document.body.style.overflow = viewerOverflow; });
  el('generationViewerPrevious').onclick = () => stepImage(-1);
  el('generationViewerNext').onclick = () => stepImage(1);
  viewer.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); stepImage(event.key === 'ArrowLeft' ? -1 : 1); }
  });
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return;
    const rect = viewer.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) viewer.close();
  });
  const deleteDialog = el('generationDeleteConfirm');
  el('generationDeleteCancel').onclick = () => deleteDialog.close();
  deleteDialog.addEventListener('close', () => {
    deleting = null;
    (deleteReturnFocus?.isConnected ? deleteReturnFocus : el('generationHistoryRefresh')).focus({ preventScroll: true });
    deleteReturnFocus = null;
  });
  el('generationDeleteAccept').onclick = async () => {
    if (!deleting) return;
    const target = deleting;
    el('generationDeleteAccept').disabled = true; el('generationDeleteCancel').disabled = true; el('generationDeleteError').textContent = '';
    try {
      await api(`/api/images/${target.image_id}`, { method: 'DELETE' });
      results = results.filter(result => result.image_id !== target.image_id);
      deleteDialog.close(); render(); status('Generated photo deleted.');
    } catch (error) { el('generationDeleteError').textContent = error.message; }
    finally { el('generationDeleteAccept').disabled = false; el('generationDeleteCancel').disabled = false; }
  };
  deleteDialog.addEventListener('cancel', event => { if (el('generationDeleteAccept').disabled) event.preventDefault(); });
  // Keep finished images, focused controls, and open menus mounted during polling.
  function reconcile(parent, nodes) {
    nodes.forEach((node, index) => { if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] || null); });
    while (parent.children.length > nodes.length) parent.lastElementChild.remove();
  }
  function groupSection(group) {
    const first = group[0], key = first.batch_id || first.id;
    if (groupCache.has(key)) return groupCache.get(key);
    const section = document.createElement('section'); section.className = 'generation-group';
    section.setAttribute('aria-label', `Generated images: ${first.prompt}`);
    const metadata = document.createElement('div'); metadata.className = 'generation-group-meta';
    const model = document.createElement('span'); model.textContent = `✦ ${modelName(first)}`;
    const size = document.createElement('span'); size.textContent = `${first.width} × ${first.height} (${first.aspect_ratio})`; metadata.append(model, size);
    if (first.reference_path) {
      const badge = document.createElement('span'); badge.className = 'generation-reference-badge';
      const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
      loadSlideshowImage(image, { path: first.reference_path }, true);
      badge.append(image, document.createTextNode('Reference photo')); metadata.append(badge);
    }
    const reuse = document.createElement('button'); reuse.type = 'button'; reuse.className = 'generation-reuse ghost'; reuse.textContent = '↗ Use settings';
    reuse.onclick = () => reuseSettings(first, results.filter(item => (item.batch_id || item.id) === key).length); metadata.append(reuse);
    const prompt = document.createElement('p'); prompt.className = 'generation-group-prompt'; prompt.textContent = first.prompt; prompt.title = first.prompt;
    const images = document.createElement('div'); images.className = 'generation-group-grid';
    section.append(metadata, prompt);
    if (first.negative_prompt) {
      const negative = document.createElement('details'); negative.className = 'generation-group-negative';
      const summary = document.createElement('summary'); summary.textContent = 'Negative prompt';
      const content = document.createElement('p'); content.textContent = first.negative_prompt;
      negative.append(summary, content); section.append(negative);
    }
    section.append(images); groupCache.set(key, section); return section;
  }
  function resultCard(result) {
    const signature = JSON.stringify(result), cached = cardCache.get(result.id);
    if (cached?.signature === signature) return cached.node;
    const card = document.createElement('article'); card.className = 'generation-result'; card.dataset.id = result.id; card.dataset.state = result.state; card.dataset.ratio = result.aspect_ratio;
    card.style.aspectRatio = `${result.width} / ${result.height}`;
    if (result.path) {
      const open = document.createElement('button'); open.type = 'button'; open.setAttribute('aria-label', `Open image: ${result.prompt}`);
      const image = document.createElement('img'); image.alt = result.prompt; image.loading = 'lazy'; image.decoding = 'async';
      loadSlideshowImage(image, result, true); open.append(image); open.onclick = () => showImage(result); card.append(open);
    } else {
      const pending = document.createElement('div'); pending.className = 'generation-pending';
      const icon = document.createElement('span'); icon.className = 'generation-pending-icon'; icon.textContent = result.state === 'failed' ? '!' : '✦'; icon.setAttribute('aria-hidden', 'true'); pending.append(icon);
      const label = document.createElement('span'); label.textContent = result.state === 'failed' ? result.error || 'This image could not be generated.' : result.state === 'deleted' ? 'Removed from Library' : result.status || 'Waiting to generate…'; pending.append(label);
      if (result.state === 'queued') {
        const progress = document.createElement('progress'); progress.max = 100; progress.setAttribute('aria-label', `Image ${Number(result.batch_index || 0) + 1} generation progress`);
        if (Number.isFinite(result.progress)) {
          progress.value = Math.max(0, Math.min(99, result.progress));
          const percent = document.createElement('span'); percent.className = 'generation-progress-value'; percent.textContent = `${Math.round(progress.value)}%`; pending.append(percent);
        }
        pending.append(progress);
      } else if (result.state === 'failed') {
        const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'ghost'; edit.textContent = 'Edit & try again'; edit.onclick = () => reuseSettings(result, 1); pending.append(edit);
      }
      card.append(pending);
    }
    if (result.image_id) {
      const actions = document.createElement('details'); actions.className = 'generation-image-actions';
      const toggle = document.createElement('summary'); toggle.textContent = '⚙️'; toggle.title = 'Image actions'; toggle.setAttribute('aria-label', `Actions for generated image ${Number(result.batch_index || 0) + 1}`);
      const menu = document.createElement('div'); menu.className = 'generation-image-menu';
      const saved = document.createElement('span'); saved.textContent = '✓ Saved to Library';
      const download = document.createElement('a'); download.href = `/api/images/${result.image_id}/download?version=1`; download.textContent = '↓ Download'; download.setAttribute('aria-label', `Download image ${Number(result.batch_index || 0) + 1}: ${result.prompt}`);
      const library = document.createElement('a'); library.href = '/library.html'; library.textContent = '↗ Open Library';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'generation-delete'; remove.textContent = 'Delete photo'; remove.setAttribute('aria-label', `Delete generated image ${Number(result.batch_index || 0) + 1}`);
      remove.onclick = () => { deleting = result; deleteReturnFocus = toggle; el('generationDeleteError').textContent = ''; deleteDialog.showModal(); el('generationDeleteCancel').focus(); };
      menu.append(saved, download, library, remove); actions.append(toggle, menu);
      actions.addEventListener('toggle', () => { if (actions.open) for (const other of document.querySelectorAll('.generation-image-actions[open]')) if (other !== actions) other.open = false; });
      menu.addEventListener('click', event => { if (event.target.closest('a,button')) actions.open = false; }); card.append(actions);
    }
    cardCache.set(result.id, { signature, node: card }); return card;
  }
  function render() {
    const grid = el('generationResults'), groups = new Map();
    for (const result of results) { const key = result.batch_id || result.id; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(result); }
    const sections = [];
    for (const group of groups.values()) {
      group.sort((a, b) => (a.batch_index || 0) - (b.batch_index || 0));
      const section = groupSection(group); reconcile(section.querySelector('.generation-group-grid'), group.map(resultCard)); sections.push(section);
    }
    if (!results.length) {
      let empty = grid.querySelector('.generation-empty');
      if (!empty) {
        empty = document.createElement('div'); empty.className = 'generation-empty';
        const icon = document.createElement('span'); icon.textContent = '✦'; icon.setAttribute('aria-hidden', 'true');
        const title = document.createElement('h3'); title.textContent = 'A little imagination goes a long way.';
        const hint = document.createElement('p'); hint.textContent = 'Describe your idea above, or try a prompt starter. Your creations will appear here.'; empty.append(icon, title, hint);
      }
      sections.push(empty);
    }
    reconcile(grid, sections);
    for (const key of groupCache.keys()) if (!groups.has(key)) groupCache.delete(key);
    const ids = new Set(results.map(result => result.id)); for (const id of cardCache.keys()) if (!ids.has(id)) cardCache.delete(id);
    const saved = results.filter(result => result.path).length, pending = results.filter(result => result.state === 'queued').length, failed = results.filter(result => result.state === 'failed').length;
    el('generationHistoryCount').textContent = results.length ? String(results.length) : '';
    el('generationHistorySummary').textContent = [saved ? `${saved} saved to Library` : '', pending ? `${pending} generating` : '', failed ? `${failed} need attention` : ''].filter(Boolean).join(' · ') || 'Your next idea starts here.';
  }
  document.addEventListener('click', event => { for (const menu of document.querySelectorAll('.generation-image-actions[open]')) if (!menu.contains(event.target)) menu.open = false; });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    for (const menu of document.querySelectorAll('.generation-image-actions[open]')) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  function schedulePoll() {
    clearTimeout(timer);
    if (!results.some(result => result.state === 'queued')) return;
    timer = setTimeout(async () => {
      try {
        const pending = results.filter(result => result.state === 'queued');
        const updates = await Promise.all(pending.map(result => api(`/api/generations/${result.id}`)));
        const changed = new Map(updates.map(result => [result.id, result])); results = results.map(result => changed.get(result.id) || result); render();
        if (!results.some(result => result.state === 'queued')) {
          const failed = updates.some(result => result.state === 'failed');
          status(failed ? 'Some images could not be generated. Review them below, or edit the prompt and try again.' : 'Your images are ready and saved to Library.', failed ? 'error' : 'success');
        }
      } catch (error) { status(`${error.message} We’ll check your generation history again.`, 'error'); }
      schedulePoll();
    }, 2500);
  }
  async function refreshHistory() {
    if (refreshing || submitting) return;
    refreshing = true; syncComposer(); el('generationResults').setAttribute('aria-busy', 'true');
    try { results = await api('/api/generations'); render(); schedulePoll(); }
    catch (error) { status(error.message, 'error'); el('generationHistorySummary').textContent = 'Unable to load creations. Use refresh to try again.'; }
    finally { refreshing = false; el('generationResults').setAttribute('aria-busy', 'false'); syncComposer(); }
  }
  el('generationHistoryRefresh').onclick = () => {
    if (el('generationModel').value) status('');
    void refreshHistory();
  };
  el('generationForm').addEventListener('submit', async event => {
    event.preventDefault(); if (el('generationSubmit').disabled) return;
    const prompt = el('generationPrompt').value.trim();
    const negative_prompt = el('generationNegativePrompt').value.trim();
    if (!prompt) { status('Describe the image you want to create.', 'error'); el('generationPrompt').focus(); return; }
    const count = Number(el('generationCount').value), ratio = el('generationRatio').value, model = el('generationModel').value, batchId = requestKey(), selectedReference = reference;
    submitting = true; syncComposer(); saveDraft();
    try {
      if (selectedReference?.file && !selectedReference.imageId) {
        status('Uploading reference photo…'); const form = new FormData(); form.append('photo', selectedReference.file);
        const uploaded = await api('/api/images/upload', { method: 'POST', body: form }); selectedReference.imageId = uploaded.imageId; selectedReference.path = uploaded.path;
      }
      for (let index = 0; index < count; index++) {
        status(`Starting image ${index + 1} of ${count}…`);
        const result = await api('/api/generations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, negative_prompt, model, aspect_ratio: ratio, request_key: requestKey(), batch_id: batchId, batch_index: index, ...(selectedReference?.imageId ? { reference_image_id: selectedReference.imageId } : {}) }) });
        results.unshift(result); render();
      }
      status('Creating your images. Each result will be saved to Library automatically.');
    } catch (error) { status(error.message, 'error'); }
    finally { submitting = false; syncComposer(); schedulePoll(); }
  });
  el('heroLogout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login.html'; };
  el('languageToggle').value = localStorage.getItem('ui_language') === 'vi' ? 'vi' : 'en'; document.documentElement.lang = el('languageToggle').value;
  el('languageToggle').onchange = event => { localStorage.setItem('ui_language', event.target.value); document.documentElement.lang = event.target.value; };
  (async () => {
    try {
      const user = await api('/api/auth/me');
      if (user.force_password_change) { location.href = '/photo-tools.html'; return; }
      draftKey = `photoStudio.generationDraft.${user.id}.v1`; restoreDraft(); syncComposer();
      el('heroLogout').hidden = false;
      const admin = document.querySelector('.section-nav a[href="/admin.html"]'); if (admin) admin.hidden = String(user.role).toLowerCase() !== 'admin';
    } catch (error) {
      if ([401, 403].includes(error.status)) location.href = '/login.html?next=%2Fgenerate.html'; else status(error.message, 'error');
      el('generationHistorySummary').textContent = 'Sign in to see your creations.'; el('generationResults').setAttribute('aria-busy', 'false'); return;
    }
    try {
      const installed = await api('/api/generations/models');
      if (Array.isArray(installed)) { populateModels(installed); if (!installed.length) status('No image models are currently available. Refresh the page after a model is connected.', 'error'); }
    } catch (_) { status('Model availability could not be checked. You can still try the selected model.', 'error'); }
    await refreshHistory(); initializing = false; syncComposer();
  })();
})();
