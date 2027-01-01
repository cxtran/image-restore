(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const modelDefinitions = window.GenerationModels || [];
  let availableDefinitions=modelDefinitions.filter(model=>!model.retired);
  const groupCache = new Map(), cardCache = new Map();
  const historyOriginals=new Map();
  const historyImageObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){const load=historyOriginals.get(entry.target);historyImageObserver.unobserve(entry.target);historyOriginals.delete(entry.target);load?.();}
  },{rootMargin:'240px 0px'}):null;
  function releaseHistoryImages(card){for(const image of card.querySelectorAll('.generation-result-preview img')){historyImageObserver?.unobserve(image);historyOriginals.delete(image);}}

  // Give each batch only the rows it needs, allowing the next batch to fill
  // the space below a shorter neighbour. Observe prompt and preview resizing.
  const batchLayout = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (!target.isConnected) continue;
      const grid = target.parentElement;
      const style = getComputedStyle(grid);
      const gap = parseFloat(style.rowGap) || 0;
      const row = parseFloat(style.gridAutoRows) || 1;
      target.style.gridRowEnd = `span ${Math.ceil((target.getBoundingClientRect().height + gap) / (row + gap))}`;
    }
  });
  const selectedImages = new Set();
  function visibleHistory() {
    const query = el('generationHistorySearch').value.trim().toLocaleLowerCase(), model = el('generationHistoryModel').value;
    const from = el('generationHistoryFrom').value, to = el('generationHistoryTo').value;
    return results.filter(result => {
      if (result.state === 'queued') return false;
      if (query && !`${result.prompt || ''} ${result.negative_prompt || ''}`.toLocaleLowerCase().includes(query)) return false;
      if (model && result.model !== model) return false;
      const date = result.created_at ? new Date(result.created_at).getTime() : 0;
      return (!from || date >= new Date(from + 'T00:00:00').getTime()) && (!to || date <= new Date(to + 'T23:59:59.999').getTime());
    });
  }
  let bulkDeleting = false;
  function syncSelection() {
    const available = visibleHistory().filter(result => result.image_id);
    const availableIds = new Set(available.map(result => result.image_id));
    for (const id of selectedImages) if (!availableIds.has(id)) selectedImages.delete(id);
    el('generationSelectPage').disabled = bulkDeleting || !available.length;
    el('generationSelectPage').checked = !!available.length && available.every(result => selectedImages.has(result.image_id));
    el('generationSelectPage').indeterminate = selectedImages.size > 0 && !el('generationSelectPage').checked;
    el('generationDeleteSelected').disabled = bulkDeleting || refreshing || submitting || !selectedImages.size;
    el('generationDeleteSelected').textContent = `Delete selected (${selectedImages.size})`;
    el('generationDeleteSelected').hidden = selectedImages.size === 0;
    el('generationDeletePage').disabled = bulkDeleting || refreshing || submitting || !available.length;
    for (const [key, section] of groupCache) {
      const group = results.filter(result => (result.batch_id || result.id) === key);
      const button = section.querySelector('.generation-delete-batch');
      button.disabled = bulkDeleting || refreshing || submitting || group.some(result => result.state === 'queued') || !group.some(result => result.image_id);
      button.title = group.some(result => result.state === 'queued') ? 'Wait for this batch to finish generating.' : 'Delete all saved photos in this batch from Library and generation history';
    }
    for (const input of document.querySelectorAll('.generation-select input')) {
      input.checked = selectedImages.has(Number(input.value)); input.disabled = bulkDeleting;
    }
    for (const button of document.querySelectorAll('.generation-delete')) button.disabled = bulkDeleting;
  }
  let results = [], timer = null, viewedId = null, viewerOverflow = '';
  let reference = null, referenceObjectUrl = null, draftKey = null;
  let initializing = true, submitting = false, refreshing = false;
  let rewritingPrompt = false;
  let originalPrompt = null, promptVariationBase = '', lastPromptSuggestion = '', promptVariation = 0;
  let negativeRegeneration = { original:null, base:'', last:'', attempt:0 };
  function resetPromptRegeneration() {
    originalPrompt = null; promptVariationBase = ''; lastPromptSuggestion = ''; promptVariation = 0;
  }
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
    window.PhotokiaActivity?.set('image-submit',{active:submitting,label:'Submitting image generation',percent:null});
    window.PhotokiaActivity?.set('image-prompt',{active:rewritingPrompt,label:'Improving image prompt',percent:null});
    const count = Number(el('generationCount').value), prompt = el('generationPrompt').value;
    const model = availableDefinitions.find(model => model.id === el('generationModel').value);
    el('generationPromptCount').textContent = `${prompt.length.toLocaleString('en-US')} / 2,000`;
    el('generationNegativeCount').textContent = `${el('generationNegativePrompt').value.length.toLocaleString('en-US')} / 2,000`;
    el('generationNegativeIndicator').hidden = !el('generationNegativePrompt').value.trim();
    el('generationClearPrompt').hidden = !prompt;
    el('generationImprovePrompt').disabled = submitting || rewritingPrompt || !prompt.trim();
    el('generationRevertPrompt').hidden = originalPrompt === null || prompt === originalPrompt;
    el('generationRevertPrompt').disabled = submitting || rewritingPrompt;
    el('generationRegenerateNegative').disabled = submitting || rewritingPrompt;
    el('generationRevertNegative').hidden = negativeRegeneration.original === null || el('generationNegativePrompt').value === negativeRegeneration.original;
    el('generationRevertNegative').disabled = submitting || rewritingPrompt;
    el('generationStarters').hidden = !!prompt.trim();
    el('generationSubmitLabel').textContent = submitting ? 'Starting…' : `Generate ${count > 1 ? `${count} images` : 'image'}`;
    el('generationSubmit').disabled = initializing || submitting || refreshing || bulkDeleting || rewritingPrompt || !el('generationModel').value || !!(reference&&model?.supports_reference===false);
    el('generationHistoryRefresh').disabled = initializing || submitting || refreshing || bulkDeleting;
    el('generationForm').setAttribute('aria-busy', String(submitting));
    el('generationModel').title = model?.description || '';
    el('generationModelHint').textContent = reference&&model?.supports_reference===false?'This is a text-to-image model. Remove the reference photo, or choose Klein or Qwen for instruction-based editing.':reference && model?.id === 'qwen' ? 'Qwen uses Image Edit to guide your new image with this reference.' : model?.description || 'Choose an available model to start creating.';
    el('generationReferenceHint').hidden = !reference || model?.id !== 'qwen';
    for (const id of ['generationReference', 'generationReferenceRemove', 'generationReferencePick']) el(id).disabled = submitting;
    el('generationModelEvidence').textContent=model?.evidence||'';
    syncModelSamples(model);
    syncSelection();
  }
  function saveDraft() {
    if (!draftKey) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ prompt: el('generationPrompt').value, negative_prompt: el('generationNegativePrompt').value, model: el('generationModel').value, ratio: el('generationRatio').value, count: el('generationCount').value,
        originalPrompt, promptVariationBase, lastPromptSuggestion, promptVariation, negativeRegeneration }));
    } catch (_) { /* A full or disabled browser store must not prevent generation. */ }
  }
  function restoreDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (!draft) return;
      if (typeof draft.prompt === 'string') el('generationPrompt').value = draft.prompt.slice(0, 2000);
      if (typeof draft.originalPrompt === 'string' && draft.originalPrompt.length <= 2000) {
        originalPrompt = draft.originalPrompt;
        promptVariationBase = typeof draft.promptVariationBase === 'string' ? draft.promptVariationBase.slice(0, 2000) : originalPrompt;
        lastPromptSuggestion = typeof draft.lastPromptSuggestion === 'string' ? draft.lastPromptSuggestion.slice(0, 2000) : '';
        promptVariation = Number.isSafeInteger(draft.promptVariation) && draft.promptVariation >= 0 ? draft.promptVariation : 0;
      }
      if (typeof draft.negative_prompt === 'string') el('generationNegativePrompt').value = draft.negative_prompt.slice(0, 2000);
      const negative = draft.negativeRegeneration;
      if (negative && typeof negative.original === 'string' && negative.original.length <= 2000) {
        negativeRegeneration = {
          original:negative.original, base:typeof negative.base === 'string' ? negative.base.slice(0, 2000) : negative.original,
          last:typeof negative.last === 'string' ? negative.last.slice(0, 2000) : '',
          attempt:Number.isSafeInteger(negative.attempt) && negative.attempt >= 0 ? negative.attempt : 0
        };
      }
      el('generationNegativeDetails').open = !!el('generationNegativePrompt').value.trim();
      for (const [id, value] of [['generationModel', draft.model], ['generationRatio', draft.ratio], ['generationCount', draft.count]]) {
        if ([...el(id).options].some(option => option.value === String(value))) el(id).value = String(value);
      }
    } catch (_) { /* Ignore an unavailable or outdated draft. */ }
  }
  function populateModels(models) {
    availableDefinitions=models.filter(model=>!model.retired);models=availableDefinitions;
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
  function syncModelSamples(model){
    const audit=model?.audit||modelDefinitions.find(m=>m.id===model?.id)?.audit;
    el('generationAuditSamples').hidden=!audit;
    if(!audit)return;
    el('generationAuditCaption').textContent=`Local audit · ${audit.date} · 1024 × 1024 test renders · same two prompts and seed. Portrait ${audit.portrait_seconds}s; design ${audit.design_seconds}s. Individual runs, not a speed or quality guarantee.`;
    for(const task of ['portrait','design']){const image=el(task==='portrait'?'generationPortraitSample':'generationDesignSample'),link=image.parentElement;const next=`/model-samples/${model.id}-${task}.webp`;if(image.getAttribute('src')!==next)image.src=next;link.href=next;}
  }
  populateModels(availableDefinitions);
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
  el('generationClearPrompt').onclick = () => { el('generationPrompt').value = ''; resetPromptRegeneration(); syncComposer(); saveDraft(); el('generationPrompt').focus(); };
  el('generationImprovePrompt').onclick = async () => {
    if (submitting || rewritingPrompt) return;
    const current = el('generationPrompt').value;
    rewritingPrompt = true; syncComposer(); status('Rewriting the full prompt on the AI machine…');
    try {
      const result = await api('/api/generations/rewrite-prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:current})});
      if (el('generationPrompt').value !== current) { status('Your prompt changed while rewriting. Your latest edit was kept.'); return; }
      if (originalPrompt === null) originalPrompt = current;
      promptVariationBase = current; lastPromptSuggestion = result.prompt; promptVariation++;
      el('generationPrompt').value = result.prompt;
      syncComposer(); saveDraft();
      status('Prompt regenerated. You can regenerate again or revert to your original.');
      el('generationPrompt').focus();
    } catch (error) { status(error.message, 'error'); }
    finally { rewritingPrompt = false; syncComposer(); }
  };
  el('generationRevertPrompt').onclick = () => {
    if (submitting || originalPrompt === null) return;
    el('generationPrompt').value = originalPrompt;
    resetPromptRegeneration(); syncComposer(); saveDraft();
    status('Original prompt restored.'); el('generationPrompt').focus();
  };
  el('generationRegenerateNegative').onclick = async () => {
    if (submitting || rewritingPrompt) return;
    const current = el('generationNegativePrompt').value;
    rewritingPrompt = true; syncComposer(); status('Rewriting the negative prompt on the AI machine…');
    try {
      const result = await api('/api/generations/rewrite-prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:current,negative:true})});
      if (el('generationNegativePrompt').value !== current) { status('Your negative prompt changed while rewriting. Your latest edit was kept.'); return; }
      if (negativeRegeneration.original === null) negativeRegeneration.original = current;
      negativeRegeneration.base = current; negativeRegeneration.last = result.prompt; negativeRegeneration.attempt++;
      el('generationNegativePrompt').value = result.prompt;
      syncComposer(); saveDraft(); status('Negative prompt regenerated. You can regenerate again or revert to your original.');
      el('generationNegativePrompt').focus();
    } catch (error) { status(error.message, 'error'); }
    finally { rewritingPrompt = false; syncComposer(); }
  };
  el('generationRevertNegative').onclick = () => {
    if (submitting || negativeRegeneration.original === null) return;
    el('generationNegativePrompt').value = negativeRegeneration.original;
    negativeRegeneration = { original:null, base:'', last:'', attempt:0 };
    syncComposer(); saveDraft(); status('Original negative prompt restored.'); el('generationNegativePrompt').focus();
  };
  document.querySelectorAll('[data-prompt-idea]').forEach(button => {
    button.onclick = () => { el('generationPrompt').value = starters[button.dataset.promptIdea]; resetPromptRegeneration(); syncComposer(); saveDraft(); el('generationPrompt').focus(); };
  });
  el('generationForm').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault(); if (!event.repeat && !el('generationSubmit').disabled) el('generationForm').requestSubmit();
    }
  });
  function reuseSettings(first, count) {
    if (submitting) return;
    el('generationPrompt').value = first.prompt; resetPromptRegeneration();
    el('generationNegativePrompt').value = first.negative_prompt || '';
    negativeRegeneration = { original:null, base:'', last:'', attempt:0 };
    el('generationNegativeDetails').open = !!el('generationNegativePrompt').value.trim();
    el('generationRatio').value = first.aspect_ratio;
    el('generationCount').value = String(Math.min(4, count));
    const available = [...el('generationModel').options].some(option => option.value === (first.model || 'klein'));
    el('generationModel').value = available ? first.model || 'klein' : '';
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
  const viewerStage = viewer.querySelector('.generation-viewer-stage');
  const viewerViewport = document.createElement('div'); viewerViewport.className = 'generation-viewer-viewport';
  viewerViewport.setAttribute('aria-label', 'Use the mouse wheel or pinch to zoom. Drag to pan. Double-click to reset zoom.');
  const viewerCanvas = document.createElement('div'); viewerCanvas.className = 'generation-viewer-canvas';
  const viewerImage = el('generationViewerImage'); viewerImage.draggable = false;
  viewerCanvas.append(viewerImage); viewerViewport.append(viewerCanvas); viewerStage.prepend(viewerViewport);
  let viewerScale = 1, viewerWidth = 1, viewerHeight = 1;
  const zoomTools = document.createElement('div'); zoomTools.className = 'generation-viewer-zoom';
  zoomTools.setAttribute('role', 'group'); zoomTools.setAttribute('aria-label', 'Image zoom');
  const zoomValue = document.createElement('output');
  function drawViewer() {
    const fit = Math.min(viewerViewport.clientWidth / viewerWidth, viewerViewport.clientHeight / viewerHeight, 1);
    const width = viewerWidth * fit * viewerScale, height = viewerHeight * fit * viewerScale;
    viewerImage.style.width = `${width}px`; viewerImage.style.height = `${height}px`;
    viewerCanvas.style.width = `${Math.max(viewerViewport.clientWidth, width)}px`;
    viewerCanvas.style.height = `${Math.max(viewerViewport.clientHeight, height)}px`;
    zoomValue.value = `${Math.round(viewerScale * 100)}%`;
    viewerViewport.classList.toggle('can-pan', viewerScale > 1);
  }
  function zoomViewer(factor, x, y) {
    const rect = viewerViewport.getBoundingClientRect();
    const anchorX = x == null ? rect.width / 2 : x - rect.left, anchorY = y == null ? rect.height / 2 : y - rect.top;
    const fractionX = (viewerViewport.scrollLeft + anchorX) / viewerCanvas.offsetWidth;
    const fractionY = (viewerViewport.scrollTop + anchorY) / viewerCanvas.offsetHeight;
    viewerScale = Math.max(1, Math.min(8, viewerScale * factor)); drawViewer();
    viewerViewport.scrollLeft = fractionX * viewerCanvas.offsetWidth - anchorX;
    viewerViewport.scrollTop = fractionY * viewerCanvas.offsetHeight - anchorY;
  }
  function resetViewer() { viewerScale = 1; drawViewer(); viewerViewport.scrollTo(0, 0); }
  for (const [label, text, action] of [['Zoom out', '−', () => zoomViewer(1 / 1.25)], ['Zoom in', '+', () => zoomViewer(1.25)], ['Fit image', 'Fit', resetViewer]]) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'ghost'; button.textContent = text; button.setAttribute('aria-label', label); button.onclick = action; zoomTools.append(button);
  }
  zoomTools.append(zoomValue); viewer.querySelector('header').insertBefore(zoomTools, el('generationViewerClose'));
  const clearViewerGestures = window.attachViewerGestures(viewerViewport, {
    zoom: zoomViewer,
    pan: (x, y) => { viewerViewport.scrollLeft -= x; viewerViewport.scrollTop -= y; },
    reset: () => viewerScale > 1 ? resetViewer() : zoomViewer(2)
  });
  new ResizeObserver(() => { if (viewer.open) drawViewer(); }).observe(viewerViewport);
  function showImage(result) {
    viewedId = result.id;
    const available = results.filter(item => item.path), index = available.findIndex(item => item.id === result.id);
    el('generationViewerImage').src = result.path; el('generationViewerImage').alt = result.prompt;
    el('generationViewerMeta').textContent = `${modelName(result)} · ${result.width} × ${result.height} · ${index + 1} of ${available.length}`;
    el('generationViewerPrompt').textContent = result.prompt;
    el('generationViewerPrompt').parentElement.open = false;
    el('generationViewerDownload').href = `/api/images/${result.image_id}/download?version=1`;
    el('generationViewerPrevious').disabled = index <= 0;
    el('generationViewerNext').disabled = index < 0 || index === available.length - 1;
    if (!viewer.open) { viewerOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; viewer.showModal(); }
    viewerWidth = result.width; viewerHeight = result.height; resetViewer(); clearViewerGestures();
  }
  function stepImage(direction) {
    const available = results.filter(item => item.path), index = available.findIndex(item => item.id === viewedId);
    if (available[index + direction]) showImage(available[index + direction]);
  }
  el('generationViewerClose').onclick = () => viewer.close();
  viewer.addEventListener('close', () => { document.body.style.overflow = viewerOverflow; clearViewerGestures(); });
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
  async function deleteGeneratedPhotos(targets) {
    if (bulkDeleting || refreshing || submitting) return;
    const unique = [...new Map(targets.filter(result => result.image_id).map(result => [result.image_id,result])).values()];
    if (!unique.length) return;
    bulkDeleting = true; syncComposer();
    try {
      const failures = []; let deleted = 0;
      for (const result of unique) {
        try {
          await api(`/api/images/${result.image_id}`,{method:'DELETE'});
          results = results.filter(item => item.image_id !== result.image_id);
          selectedImages.delete(result.image_id); deleted++;
        } catch (error) { failures.push(error.message); }
      }
      render();
      status(failures.length ? `${deleted} moved to Recently deleted; ${failures.length} could not be deleted. ${failures[0]}` : `${deleted} photo${deleted === 1 ? '' : 's'} moved to Recently deleted in Library.`, failures.length ? 'error' : 'info');
    } finally { bulkDeleting = false; syncComposer(); }
  }
  el('generationSelectPage').onchange = event => {
    for (const result of visibleHistory()) if (result.image_id) {
      if (event.target.checked) selectedImages.add(result.image_id); else selectedImages.delete(result.image_id);
    }
    syncSelection();
  };
  el('generationDeleteSelected').onclick = () => deleteGeneratedPhotos(results.filter(result => selectedImages.has(result.image_id)));
  el('generationDeletePage').onclick = () => deleteGeneratedPhotos(visibleHistory());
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
    const batchCount = document.createElement('span'); batchCount.className = 'generation-batch-count'; metadata.append(batchCount);
    const model = document.createElement('span'); model.textContent = `✦ ${modelName(first)}`;
    const size = document.createElement('span'); size.textContent = `${first.width} × ${first.height} (${first.aspect_ratio})`; metadata.append(model, size);
    if (first.reference_path) {
      const badge = document.createElement('span'); badge.className = 'generation-reference-badge';
      const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
      loadSlideshowImage(image, { path: first.reference_path });
      badge.append(image, document.createTextNode('Reference photo')); metadata.append(badge);
    }
    const batchActions = document.createElement('div'); batchActions.className = 'generation-batch-actions';
    batchActions.setAttribute('role', 'group'); batchActions.setAttribute('aria-label', 'Actions for this set of photos');
    const reuse = document.createElement('button'); reuse.type = 'button'; reuse.className = 'generation-reuse ghost'; reuse.textContent = 'Reuse settings';
    reuse.onclick = () => reuseSettings(first, results.filter(item => (item.batch_id || item.id) === key).length);
    const deleteBatch = document.createElement('button'); deleteBatch.type = 'button'; deleteBatch.className = 'generation-delete-batch ghost'; deleteBatch.textContent = 'Delete all photos';
    deleteBatch.setAttribute('aria-label', 'Delete all saved photos in this set');
    deleteBatch.onclick = () => {
      const group = results.filter(item => (item.batch_id || item.id) === key);
      if (group.some(item => item.state === 'queued')) return;
      void deleteGeneratedPhotos(group);
    };
    batchActions.append(reuse, deleteBatch);
    const prompt = document.createElement('p'); prompt.className = 'generation-group-prompt'; prompt.textContent = first.prompt; prompt.title = first.prompt;
    const images = document.createElement('div'); images.className = 'generation-group-grid';
    images.setAttribute('role', 'group'); images.setAttribute('aria-label', 'Batch images');
    const usedPrompt = document.createElement('details'); usedPrompt.className = 'used-prompt';
    const promptSummary = document.createElement('summary'); promptSummary.textContent = 'Used prompt';
    usedPrompt.append(promptSummary, prompt);
    section.append(metadata, batchActions, usedPrompt);
    if (first.negative_prompt) {
      const negative = document.createElement('details'); negative.className = 'generation-group-negative';
      const summary = document.createElement('summary'); summary.textContent = 'Negative prompt';
      const content = document.createElement('p'); content.textContent = first.negative_prompt;
      negative.append(summary, content); section.append(negative);
    }
    section.append(images); groupCache.set(key, section); batchLayout.observe(section); return section;
  }
  function resultCard(result) {
    const signature = JSON.stringify(result), cached = cardCache.get(result.id);
    if (cached?.signature === signature) return cached.node;
    if(cached)releaseHistoryImages(cached.node);
    const card = document.createElement('article'); card.className = 'generation-result'; card.dataset.id = result.id; card.dataset.state = result.state; card.dataset.ratio = result.aspect_ratio;
    const preview = document.createElement('div'); preview.className = 'generation-result-preview';
    if (result.state !== 'queued') preview.style.aspectRatio = `${result.width} / ${result.height}`;
    if (result.path) {
      const open = document.createElement('button'); open.type = 'button'; open.setAttribute('aria-label', `Open image: ${result.prompt}`);
      const image = document.createElement('img'); image.alt = result.prompt; image.loading = 'lazy'; image.decoding = 'async';
      // A large card must not stretch the 400px thumbnail indefinitely.
      // Promote visible cards to the original; leave distant history lightweight.
      const quality=document.createElement('span');quality.className='generation-resolution-status';quality.setAttribute('role','status');quality.textContent='Preview · full resolution loads when visible';
      loadSlideshowImage(image,result);open.append(image,quality);open.onclick=()=>showImage(result);preview.append(open);
      const loadOriginal=()=>{
        quality.textContent='Loading full resolution…';
        loadSlideshowImage(image,result,true,{previewFirst:false}).then(()=>{
          quality.hidden=image.dataset.preview!=='true';
          quality.textContent='Preview only · original could not be loaded. Open or download to retry.';
        });
      };
      if(historyImageObserver){historyOriginals.set(image,loadOriginal);historyImageObserver.observe(image);}else loadOriginal();
    } else {
      const pending = document.createElement('div'); pending.className = 'generation-pending';
      if (result.state === 'queued') {
        const model = document.createElement('strong'); model.className = 'generation-queue-model'; model.textContent = modelName(result);
        const prompt = document.createElement('span'); prompt.className = 'generation-queue-prompt'; prompt.textContent = result.prompt; prompt.title = result.prompt;
        pending.append(model, prompt);
      }
      const icon = document.createElement('span'); icon.className = 'generation-pending-icon'; icon.textContent = result.state === 'failed' ? '!' : '✦'; icon.setAttribute('aria-hidden', 'true'); pending.append(icon);
      const label = document.createElement('span'); label.textContent = result.state === 'cancelled' ? 'Cancelled' : result.state === 'failed' ? result.error || 'This image could not be generated.' : result.state === 'deleted' ? 'Removed from Library' : result.status || 'Waiting to generate…'; pending.append(label);
      if (result.state === 'queued') {
        const progress = document.createElement('progress'); progress.max = 100; progress.setAttribute('aria-label', `Image ${Number(result.batch_index || 0) + 1} generation progress`);
        if (Number.isFinite(result.progress)) {
          progress.value = Math.max(0, Math.min(99, result.progress));
          const percent = document.createElement('span'); percent.className = 'generation-progress-value'; percent.textContent = `${Math.round(progress.value)}%`; pending.append(percent);
        }
        pending.append(progress);
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'ghost'; cancel.textContent = 'Cancel waiting image';
        cancel.onclick = async () => { cancel.disabled = true; try { const updated = await api(`/api/generations/${result.id}/cancel`,{method:'POST'}); results = results.map(item => item.id === updated.id ? updated : item); render(); schedulePoll(); } catch (error) { status(error.message,'error'); cancel.disabled = false; } };
        pending.append(cancel);
      } else if (['failed','cancelled'].includes(result.state)) {
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry image';
        retry.onclick = async () => { retry.disabled = true; try { const updated = await api(`/api/generations/${result.id}/retry`,{method:'POST'}); results.unshift(updated); render(); schedulePoll(); } catch (error) { status(error.message,'error'); } finally { retry.disabled = false; } };
        const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'ghost'; edit.textContent = 'Edit & try again'; edit.onclick = () => reuseSettings(result, 1); pending.append(edit);
        pending.prepend(retry);
      }
      preview.append(pending);
    }
    if (result.image_id) {
      const selection = document.createElement('label'); selection.className = 'generation-select';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = result.image_id;
      checkbox.setAttribute('aria-label', `Select generated image ${Number(result.batch_index || 0) + 1}: ${result.prompt}`);
      checkbox.onchange = () => { if (checkbox.checked) selectedImages.add(result.image_id); else selectedImages.delete(result.image_id); syncSelection(); };
      selection.append(checkbox, document.createTextNode('Select')); card.append(selection);
      const actions = document.createElement('details'); actions.className = 'generation-image-actions';
      const toggle = document.createElement('summary'); toggle.textContent = '⋯'; toggle.title = 'Photo actions'; toggle.setAttribute('aria-label', `Actions for generated image ${Number(result.batch_index || 0) + 1}`);
      const menu = document.createElement('div'); menu.className = 'generation-image-menu';
      const saved = document.createElement('span'); saved.textContent = '✓ Saved to Library';
      const download = document.createElement('a'); download.href = `/api/images/${result.image_id}/download?version=1`; download.textContent = '↓ Download'; download.setAttribute('aria-label', `Download image ${Number(result.batch_index || 0) + 1}: ${result.prompt}`);
      const library = document.createElement('a'); library.href = '/library.html'; library.textContent = '↗ Open Library';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'generation-delete'; remove.textContent = 'Delete photo'; remove.setAttribute('aria-label', `Delete generated image ${Number(result.batch_index || 0) + 1}`);
      remove.onclick = () => deleteGeneratedPhotos([result]);
      menu.append(saved, download, library, remove); actions.append(toggle, menu);
      actions.addEventListener('toggle', () => { if (actions.open) for (const other of document.querySelectorAll('.generation-image-actions[open]')) if (other !== actions) other.open = false; });
      menu.addEventListener('click', event => { if (event.target.closest('a,button')) actions.open = false; }); preview.append(actions);
    }
    card.append(preview);
    cardCache.set(result.id, { signature, node: card }); return card;
  }
  function render() {
    const active = results.filter(result => result.state === 'queued');
    reconcile(el('generationProgressResults'),active.map(resultCard));
    el('generationProgressSection').hidden = active.length === 0;
    el('generationProgressCount').textContent = String(active.length);
    const generating = active.filter(result => Number.isFinite(result.progress) && result.progress > 0 || /generating|sampling|steps/i.test(result.status || '')).length;
    el('generationProgressSummary').textContent = [generating ? `${generating} generating` : '', active.length > generating ? `${active.length - generating} waiting` : ''].filter(Boolean).join(' · ');
    const grid = el('generationResults'), groups = new Map();
    const modelFilter = el('generationHistoryModel'), selectedModel = modelFilter.value;
    const models = [...new Set(results.map(result => result.model).filter(Boolean))].sort();
    const modelSignature = JSON.stringify(models);
    if (modelFilter.dataset.models !== modelSignature) {
      modelFilter.dataset.models = modelSignature; modelFilter.replaceChildren(new Option('All models',''));
      models.forEach(model => modelFilter.add(new Option(modelDefinitions.find(item => item.id === model)?.name || model,model)));
      if ([...modelFilter.options].some(option => option.value === selectedModel)) modelFilter.value = selectedModel;
    }
    const visible = visibleHistory();
    for (const result of visible) { const key = result.batch_id || result.id; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(result); }
    const sections = [];
    for (const group of groups.values()) {
      group.sort((a, b) => (a.batch_index || 0) - (b.batch_index || 0));
      const section = groupSection(group);
      section.querySelector('.generation-batch-count').textContent = `${group.length} photo${group.length === 1 ? '' : 's'}`;
      reconcile(section.querySelector('.generation-group-grid'), group.map(resultCard)); sections.push(section);
    }
    if (!visible.length) {
      let empty = grid.querySelector('.generation-empty');
      if (!empty) {
        empty = document.createElement('div'); empty.className = 'generation-empty';
        const icon = document.createElement('span'); icon.textContent = '✦'; icon.setAttribute('aria-hidden', 'true');
        const title = document.createElement('h3'); title.textContent = 'A little imagination goes a long way.';
        const hint = document.createElement('p'); hint.textContent = 'Describe your idea above, or try a prompt starter. Your creations will appear here.'; empty.append(icon, title, hint);
      }
      if (results.some(result => result.state !== 'queued')) { empty.querySelector('h3').textContent = 'No matching creations'; empty.querySelector('p').textContent = 'Try another prompt, model, or date range.'; }
      else if (active.length) { empty.querySelector('h3').textContent = 'Your images are on the way'; empty.querySelector('p').textContent = 'Follow their progress above. Finished images will appear here automatically.'; }
      else { empty.querySelector('h3').textContent = 'A little imagination goes a long way.'; empty.querySelector('p').textContent = 'Describe your idea above, or try a prompt starter. Your creations will appear here.'; }
      sections.push(empty);
    }
    reconcile(grid, sections);
    syncSelection();
    for (const key of groupCache.keys()) if (!groups.has(key)) { batchLayout.unobserve(groupCache.get(key)); groupCache.delete(key); }
    const ids = new Set(results.map(result => result.id)); for (const id of cardCache.keys()) if (!ids.has(id)){releaseHistoryImages(cardCache.get(id).node);cardCache.delete(id);}
    const finished = results.filter(result => result.state !== 'queued');
    const saved = finished.filter(result => result.path).length, failed = finished.filter(result => result.state === 'failed').length;
    el('generationHistoryCount').textContent = finished.length ? `${visible.length}${visible.length !== finished.length ? ' / ' + finished.length : ''}` : '';
    el('generationHistorySummary').textContent = [saved ? `${saved} saved to Library` : '', failed ? `${failed} need attention` : ''].filter(Boolean).join(' · ') || (active.length ? 'Your completed images will appear here.' : 'Your next idea starts here.');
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
    if (refreshing || submitting || bulkDeleting) return;
    refreshing = true; syncComposer(); el('generationResults').setAttribute('aria-busy', 'true');
    try { results = await api('/api/generations'); render(); schedulePoll(); }
    catch (error) { status(error.message, 'error'); el('generationHistorySummary').textContent = 'Unable to load creations. Use refresh to try again.'; }
    finally { refreshing = false; el('generationResults').setAttribute('aria-busy', 'false'); syncComposer(); }
  }
  el('generationHistoryRefresh').onclick = () => {
    if (el('generationModel').value) status('');
    void refreshHistory();
  };
  for (const id of ['generationHistorySearch','generationHistoryModel','generationHistoryFrom','generationHistoryTo']) el(id).addEventListener(id.endsWith('Search') ? 'input' : 'change',render);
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
    } catch (_) { status('Model availability could not be checked. The server will validate the selected workflow before submitting.', 'error'); }
    await refreshHistory(); initializing = false; syncComposer();
    if (new URLSearchParams(location.search).get('reusePrompt') === '1') {
      try {
        const saved = JSON.parse(sessionStorage.getItem('photoStudio.reusePrompt') || 'null');
        sessionStorage.removeItem('photoStudio.reusePrompt');
        if (typeof saved?.prompt === 'string' && saved.prompt.trim()) {
          el('generationPrompt').value = saved.prompt.slice(0,2000); resetPromptRegeneration();
          syncComposer(); saveDraft(); el('generationPrompt').focus();
          status(document.documentElement.lang === 'vi' ? 'Đã nạp mô tả. Chỉnh sửa hoặc tạo ảnh khi sẵn sàng.' : 'Prompt loaded from Library. Edit it or generate when ready.');
        }
        const url = new URL(location.href); url.searchParams.delete('reusePrompt'); history.replaceState(null,'',url);
      } catch (_) { status('Could not load the saved prompt. Return to Library and try again.','error'); }
    }
  })();
})();
