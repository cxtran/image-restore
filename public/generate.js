(() => {
  const el = id => document.getElementById(id);
  let results = [], timer = null, deleting = null;
  let reference = null, referenceObjectUrl = null;
  const modelDefinitions = window.GenerationModels || [];
  function populateModels(models) {
    const select = el('generationModel'), selected = select.value;
    const groups = new Map(); select.replaceChildren();
    for (const model of models) {
      const groupName = model.group || 'Image models';
      if (!groups.has(groupName)) { const group = document.createElement('optgroup'); group.label = groupName; groups.set(groupName, group); select.append(group); }
      const option = new Option(model.name, model.id); option.title = model.description || '';
      groups.get(groupName).append(option);
    }
    select.value = models.some(model => model.id === selected) ? selected : models[0]?.id || '';
    select.title = modelDefinitions.find(model => model.id === select.value)?.description || '';
  }
  populateModels(modelDefinitions);
  el('generationReferencePick').onclick = () => el('generationReference').click();
  function setReference(next) {
    if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
    referenceObjectUrl = next?.file ? URL.createObjectURL(next.file) : null;
    reference = next;
    el('generationReferencePreview').hidden = !next;
    el('generationReferenceImage').src = referenceObjectUrl || next?.path || '';
    el('generationReferenceName').textContent = next?.name || 'Saved reference photo';
    el('generationReferenceName').title = el('generationReferenceName').textContent;
    el('generationReferenceHint').hidden = !next || el('generationModel').value !== 'qwen';
    if (!next?.file) el('generationReference').value = '';
  }
  el('generationReference').onchange = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) { status('Reference photos must be 25 MB or smaller.'); event.target.value = ''; return; }
    setReference({ file, name: file.name });
  };
  el('generationReferenceRemove').onclick = () => setReference(null);
  el('generationModel').addEventListener('change', () => { el('generationReferenceHint').hidden = !reference || el('generationModel').value !== 'qwen'; el('generationModel').title = modelDefinitions.find(model => model.id === el('generationModel').value)?.description || ''; });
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
  const status = message => { el('generationStatus').textContent = message; };
  const viewer = el('generationViewer');
  viewer.querySelector('button').onclick = () => viewer.close();
  viewer.addEventListener('click', event => { if (event.target === viewer) viewer.close(); });
  const deleteDialog = el('generationDeleteConfirm');
  el('generationDeleteCancel').onclick = () => deleteDialog.close();
  deleteDialog.addEventListener('close', () => { deleting = null; });
  el('generationDeleteAccept').onclick = async () => {
    if (!deleting) return;
    const target = deleting;
    el('generationDeleteAccept').disabled = true;
    el('generationDeleteCancel').disabled = true;
    el('generationDeleteError').textContent = '';
    try {
      await api(`/api/images/${target.image_id}`, { method: 'DELETE' });
      results = results.filter(result => result.id !== target.id);
      deleteDialog.close(); render(); status('Generated photo deleted.');
    } catch (error) { el('generationDeleteError').textContent = error.message; }
    finally { el('generationDeleteAccept').disabled = false; el('generationDeleteCancel').disabled = false; }
  };
  deleteDialog.addEventListener('cancel', event => { if (el('generationDeleteAccept').disabled) event.preventDefault(); });
  function render() {
    const grid = el('generationResults'); grid.replaceChildren();
    if (!results.length) {
      const empty = document.createElement('p'); empty.className = 'generation-empty';
      empty.textContent = 'Your ideas start here. Enter a prompt to create your first image.'; grid.append(empty);
    }
    const groups = new Map();
    for (const result of results) {
      const key = result.batch_id || result.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(result);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => (a.batch_index || 0) - (b.batch_index || 0));
      const first = group[0];
      const section = document.createElement('section'); section.className = 'generation-group';
      section.setAttribute('aria-label', `Generated images: ${first.prompt}`);
      const metadata = document.createElement('div'); metadata.className = 'generation-group-meta';
      const model = document.createElement('span'); model.textContent = `✦ ${first.model === 'qwen' && first.reference_image_id ? 'Qwen Image Edit' : modelDefinitions.find(model => model.id === (first.model || 'klein'))?.name || first.model}`;
      const size = document.createElement('span'); size.textContent = `${first.width} × ${first.height} (${first.aspect_ratio})`;
      metadata.append(model, size);
      if (first.reference_path) {
        const badge = document.createElement('span'); badge.className = 'generation-reference-badge';
        const image = document.createElement('img'); image.src = first.reference_path; image.alt = ''; image.loading = 'lazy';
        badge.append(image, document.createTextNode('Reference photo')); metadata.append(badge);
      }
      const reuse = document.createElement('button'); reuse.type = 'button'; reuse.className = 'generation-reuse ghost'; reuse.textContent = 'Use prompt';
      reuse.onclick = () => { el('generationPrompt').value = first.prompt; el('generationRatio').value = first.aspect_ratio; el('generationModel').value = first.model || 'klein'; setReference(first.reference_image_id ? { imageId: first.reference_image_id, path: first.reference_path, name: 'Saved reference photo' } : null); el('generationPrompt').focus(); };
      metadata.append(reuse);
      const prompt = document.createElement('p'); prompt.className = 'generation-group-prompt'; prompt.textContent = first.prompt; prompt.title = first.prompt;
      const images = document.createElement('div'); images.className = 'generation-group-grid';
      section.append(metadata, prompt, images); grid.append(section);
      for (const result of group) {
      const card = document.createElement('article'); card.className = 'generation-result';
      card.style.aspectRatio = `${result.width} / ${result.height}`;
      if (result.path) {
        const open = document.createElement('button'); open.type = 'button'; open.setAttribute('aria-label', `Open image: ${result.prompt}`);
        const image = document.createElement('img'); image.alt = result.prompt; image.loading = 'lazy';
        loadSlideshowImage(image, result, true); open.append(image);
        open.onclick = () => { viewer.querySelector('img').src = result.path; viewer.querySelector('img').alt = result.prompt; viewer.showModal(); };
        card.append(open);
      } else {
        const pending = document.createElement('div'); pending.className = 'generation-pending';
        const label = document.createElement('span');
        label.textContent = result.state === 'failed' ? result.error || 'Generation failed' : result.state === 'deleted' ? 'Removed from library' : result.status || 'Queued';
        label.setAttribute('role', 'status'); pending.append(label);
        if (result.state === 'queued') {
          const progress = document.createElement('progress'); progress.max = 100;
          progress.setAttribute('aria-label', `Image ${Number(result.batch_index || 0) + 1} generation progress`);
          if (Number.isFinite(result.progress)) {
            progress.value = Math.max(0, Math.min(99, result.progress));
            const percent = document.createElement('span'); percent.className = 'generation-progress-value'; percent.textContent = `${Math.round(progress.value)}%`; pending.append(percent);
          }
          pending.append(progress);
        }
        card.append(pending);
      }
      const actions = document.createElement('details'); actions.className = 'generation-image-actions';
      if (result.image_id) {
        const toggle = document.createElement('summary'); toggle.textContent = '⚙️';
        toggle.title = 'Image actions'; toggle.setAttribute('aria-label', `Actions for generated image ${Number(result.batch_index || 0) + 1}`);
        const menu = document.createElement('div'); menu.className = 'generation-image-menu';
        const download = document.createElement('a'); download.href = `/api/images/${result.image_id}/download?version=1`; download.textContent = 'Download';
        download.setAttribute('aria-label', `Download image ${Number(result.batch_index || 0) + 1}: ${result.prompt}`);
        const saved = document.createElement('span'); saved.textContent = '✓ Saved';
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'generation-delete'; remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete generated image ${Number(result.batch_index || 0) + 1}`);
        remove.onclick = () => { deleting = result; el('generationDeleteError').textContent = ''; deleteDialog.showModal(); el('generationDeleteCancel').focus(); };
        menu.append(saved, download, remove); actions.append(toggle, menu);
        actions.addEventListener('toggle', () => {
          if (actions.open) for (const other of document.querySelectorAll('.generation-image-actions[open]')) if (other !== actions) other.open = false;
        });
        menu.addEventListener('click', event => { if (event.target.closest('a,button')) actions.open = false; });
      }
      card.append(actions); images.append(card);
      }
    }
  }
  document.addEventListener('click', event => {
    for (const menu of document.querySelectorAll('.generation-image-actions[open]')) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    for (const menu of document.querySelectorAll('.generation-image-actions[open]')) {
      menu.open = false; menu.querySelector('summary').focus();
    }
  });
  function schedulePoll() {
    clearTimeout(timer);
    if (!results.some(result => result.state === 'queued')) return;
    timer = setTimeout(async () => {
      try {
        const pending = results.filter(result => result.state === 'queued');
        const updates = await Promise.all(pending.map(result => api(`/api/generations/${result.id}`)));
        const changed = new Map(updates.map(result => [result.id, result]));
        results = results.map(result => changed.get(result.id) || result);
        render();
        if (!results.some(result => result.state === 'queued')) status('Generation finished. Completed images are saved in Your Images.');
      } catch (error) { status(`${error.message} Your generation history will be checked again.`); }
      schedulePoll();
    }, 2500);
  }
  el('generationForm').addEventListener('submit', async event => {
    event.preventDefault();
    const prompt = el('generationPrompt').value.trim();
    if (!prompt) { el('generationPrompt').focus(); return; }
    const count = Number(el('generationCount').value), ratio = el('generationRatio').value, model = el('generationModel').value, batchId = requestKey(), selectedReference = reference;
    el('generationSubmit').disabled = true;
    el('generationReference').disabled = true; el('generationReferenceRemove').disabled = true; el('generationReferencePick').disabled = true;
    try {
      if (selectedReference?.file && !selectedReference.imageId) {
        status('Uploading reference photo…');
        const form = new FormData(); form.append('photo', selectedReference.file);
        const uploaded = await api('/api/images/upload', { method: 'POST', body: form });
        selectedReference.imageId = uploaded.imageId; selectedReference.path = uploaded.path;
      }
      const referenceId = selectedReference?.imageId;
      for (let index = 0; index < count; index++) {
        status(`Starting image ${index + 1} of ${count}…`);
        const result = await api('/api/generations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, model, aspect_ratio: ratio, request_key: requestKey(), batch_id: batchId, batch_index: index, ...(referenceId ? { reference_image_id: referenceId } : {}) }) });
        results.unshift(result); render();
      }
      status('Your images are generating and will be saved automatically.');
    } catch (error) { status(error.message); }
    finally { el('generationSubmit').disabled = false; el('generationReference').disabled = false; el('generationReferenceRemove').disabled = false; el('generationReferencePick').disabled = false; schedulePoll(); }
  });
  el('heroLogout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login.html'; };
  el('languageToggle').value = localStorage.getItem('ui_language') || 'en';
  document.documentElement.lang = el('languageToggle').value;
  el('languageToggle').onchange = event => { localStorage.setItem('ui_language', event.target.value); document.documentElement.lang = event.target.value; };
  (async () => {
    try { await api('/api/auth/me'); el('heroLogout').hidden = false; }
    catch (error) { if (error.status === 401 || error.status === 403) { location.href = '/login.html?next=%2Fgenerate.html'; return; } status(error.message); return; }
    try {
      const installed = await api('/api/generations/models');
      if (Array.isArray(installed) && installed.length) populateModels(installed);
    } catch (_) { /* Keep the curated catalogue if the model service is temporarily unavailable. */ }
    try { results = await api('/api/generations'); render(); schedulePoll(); }
    catch (error) { status(error.message); }
  })();
})();
