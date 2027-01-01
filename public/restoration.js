(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const modal = el('restoreModal');
  if (!modal) return;
  modal.appendChild(el('restoreFullView'));
  const photoDialog = document.createElement('dialog');
  photoDialog.className = 'rm-photo-dialog';
  photoDialog.setAttribute('aria-labelledby', 'restorePhotoTitle');
  photoDialog.innerHTML = '<header><strong id="restorePhotoTitle"></strong><nav class="rm-photo-navigation" aria-label="Generated photos" hidden><button type="button" class="rm-photo-previous" aria-label="Previous generated photo" title="Previous generated photo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg></button><span class="rm-photo-position" role="status" aria-live="polite"></span><button type="button" class="rm-photo-next" aria-label="Next generated photo" title="Next generated photo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg></button></nav><button type="button" class="rm-photo-close" aria-label="Close photo viewer">×</button></header><p role="status" hidden>Unable to load photo.</p><img alt="">';
  document.body.appendChild(photoDialog);
  const photoImage = photoDialog.querySelector('img');
  const photoViewport = document.createElement('div'); photoViewport.className = 'rm-photo-zoom-viewport';
  const photoSurface = document.createElement('div'); photoSurface.append(photoImage); photoViewport.append(photoSurface); photoDialog.append(photoViewport);
  window.attachEnhancementPhotoZoom(photoImage,photoViewport,photoSurface,photoDialog.querySelector('header'));
  const photoPrevious=photoDialog.querySelector('.rm-photo-previous'),photoNext=photoDialog.querySelector('.rm-photo-next');
  let photoSide=null,photoJobId=null;
  photoDialog.querySelector('.rm-photo-close').addEventListener('click', () => photoDialog.close());
  photoDialog.addEventListener('click', event => {
    if (event.target === photoDialog) photoDialog.close();
  });
  photoDialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if(photoSide==='after'&&['ArrowLeft','ArrowRight'].includes(event.key)){
      event.preventDefault();navigatePhoto(event.key==='ArrowLeft'?-1:1);
    }
  });
  photoDialog.addEventListener('close', () => {photoImage.removeAttribute('src');photoSide=null;photoJobId=null;});
  photoImage.addEventListener('error', () => { photoDialog.querySelector('p').hidden = false; });
  function viewerOptions(){return aiOptions.filter(option=>option.file);}
  function refreshPhotoNavigation(){
    const options=photoSide==='after'?viewerOptions():[];
    const index=options.findIndex(option=>option.jobId===photoJobId);
    photoDialog.querySelector('.rm-photo-navigation').hidden=options.length<2||index<0;
    photoPrevious.disabled=index<=0;photoNext.disabled=index<0||index>=options.length-1;
    photoDialog.querySelector('.rm-photo-position').textContent=index<0?'':`${index+1} / ${options.length}`;
    const title=photoSide==='before'?'Original photo':'Enhanced photo';
    photoDialog.querySelector('strong').textContent=window.LotusI18n?.text(title)||title;
    photoImage.alt=index>=0?`${title} ${index+1} / ${options.length}`:title;
  }
  function navigatePhoto(direction){
    if(photoSide!=='after')return;
    const options=viewerOptions(),index=options.findIndex(option=>option.jobId===photoJobId),next=options[index+direction];
    if(index<0||!next)return;
    photoJobId=next.jobId;
    photoDialog.querySelector('p').hidden=true;
    photoImage.src=`/uploads/${next.full?.file||next.file}`;
    if(!active&&!previewDirty&&next.key===settingsKey())selectAiOption(next);
    refreshPhotoNavigation();
  }
  photoPrevious.addEventListener('click',()=>navigatePhoto(-1));
  photoNext.addEventListener('click',()=>navigatePhoto(1));
  function viewImage(src, side) {
    if (!src) return;
    photoSide=side;
    photoJobId=side==='after'?(aiPreview?.jobId||preview?.jobId):null;
    photoDialog.querySelector('p').hidden = true;
    photoImage.src = src;
    refreshPhotoNavigation();
    if (!photoDialog.open) photoDialog.showModal();
  }
  const sourceSelect = document.createElement('select');
  sourceSelect.id = 'restoreSourceVersion';
  sourceSelect.className = 'rm-select rm-source-select';
  sourceSelect.setAttribute('aria-label', 'Source version');
  modal.querySelector('.rm-card .rm-subtitle').appendChild(sourceSelect);
  // Keep headers and metadata outside the photo so both comparison areas align.
  for (const card of modal.querySelectorAll('.rm-card')) {
    const frame = card.querySelector('.rm-frame');
    const stage = document.createElement('div');
    stage.className = 'rm-photo-stage';
    frame.before(stage);
    stage.appendChild(frame);
    card.appendChild(frame.querySelector('.rm-res'));
  }
  const previewHint = document.createElement('span');
  previewHint.className = 'rm-panel-hint';
  previewHint.textContent = 'Preview & compare';
  modal.querySelectorAll('.rm-card .rm-subtitle')[1].appendChild(previewHint);
  sourceSelect.addEventListener('change', () => {
    if (!memorial || active) return;
    const item = { ...memorial };
    const selected = sourceSelect.value;
    close(true);
    open(item, selected);
  });
  const actionControls = document.createElement('div'); actionControls.dataset.rmAdvanced = ''; 
  actionControls.className = 'rm-section';
  actionControls.innerHTML = '<label for="restoreAction" class="rm-section-title">Action</label><select id="restoreAction" class="rm-select"><option value="restore">Restore</option><option value="restore_color">Restore + Color</option><option value="color_only">Color Only</option></select><div id="restoreColorStrengthControl" hidden><label for="restoreColorStrength">Color strength <span id="restoreColorStrengthValue">100%</span></label><input id="restoreColorStrength" type="range" min="0" max="100" value="100"><p class="rm-help">Source detail and dimensions are preserved. Changing strength reuses the generated color.</p></div>';
  const presetField = document.createElement('div');
  presetField.className = 'rm-control-field rm-workflow-preset';
  presetField.innerHTML = '<label for="restoreAiWorkflowPreset">Restoration preset</label><select id="restoreAiWorkflowPreset" class="rm-select" aria-describedby="restoreAiWorkflowPresetHelp"><option value="current">Flexible enhancement</option><option value="lotus">Faithful restoration</option></select><p id="restoreAiWorkflowPresetHelp" class="rm-help">Flexible enhancement follows custom edits and negative prompts. Faithful restoration emphasizes the original appearance.</p>';
  actionControls.append(presetField);
  el('restoreSettings').prepend(actionControls);
  const selectedArea = document.createElement('details'); selectedArea.className='rm-section';
  const areaSummary=document.createElement('summary'); areaSummary.textContent='Selected-area corrections'; selectedArea.appendChild(areaSummary);
  selectedArea.append(el('restoreRepair').closest('label'),el('restoreRepairTools'));
  const correction=document.createElement('label'); correction.innerHTML='Selected correction<textarea id="restoreRegionPrompt" class="rm-ai-prompt" maxlength="2000" placeholder="For example: make this blouse blue, or correct the mouth"></textarea><span class="rm-help">AI synthesizes details inside the mask. Review carefully; identity is not guaranteed. Without composition changes, pixels outside the selection are retained apart from feathering. With pose or framing changes, selections guide the AI and the whole image may change.</span>';
  correction.id='restoreRegionPromptControl'; selectedArea.appendChild(correction); el('restoreSettings').appendChild(selectedArea);
  el('restoreColorize').closest('label').hidden = true;
  const peopleTools=window.createRestorationPeople({settings:el('restoreSettings'),surface:el('restoreOriginalSurface'),image:el('restoreBefore'),isBusy:()=>!!active,stopPaint:()=>{stopMaskEditing(false);clearUnusedAreaEdit();}});
  if (!el('restoreBackend').querySelector('option[value="jetson"]')) el('restoreBackend').prepend(new Option('Standard enhancement', 'jetson'));
  el('restoreBackend').value = 'comfyui';
  const defaults = {
    restoreAction:'restore', restoreColorStrength:'100',
    restoreRegionPrompt:'',
    restorePeople:'[]',
    restoreAutoCorrect: true, restoreAutoStrength: 20, restoreColorize: false,
    restoreFaceStrength: 0, restoreResizeEnabled: false, targetWidth: 1200,
    targetHeight: '', sharpen: 1, contrast: 1, saturation: 1, brightness: 1,
    denoise: 0, shadows: 0, highlights: 0,
    restoreFormat: 'jpg', restorePostFilter: 'none', restoreSaveStages: false,
    restoreDeblurStrength: 0, restoreRepair: false, restoreFeather: 0,
    restoreAiColorMode: 'original', restoreAiEthnicGroup: 'original', restoreAiWarmth: '0', restoreAiReduceWrinkles: true, restoreProfileMode: 'off', restoreProfileGender: '', restoreProfileAge: '', restoreProfileBirthPlace: '', restoreProfileAppearance: '',
    restoreAiNegativePrompt: '', restoreAiUseGuidance: true, restoreAiSeed: '', restoreAiAllowComposition: false, restoreAiAspectRatio: 'original',
    restoreAiWorkflowPreset: 'current', restoreBackend: 'comfyui', restoreAiModel: 'klein', restoreAiPrompt: '', restoreAiOutputSize: '1536', restoreAiHighQuality: false
  };
  const sliders = ['restoreAutoStrength', 'restoreFaceStrength', 'sharpen', 'contrast',
    'saturation', 'brightness', 'denoise', 'shadows', 'highlights', 'restoreDeblurStrength', 'restoreFeather'];
  const valueIds = { restoreAutoStrength: 'restoreAutoStrengthValue', restoreFaceStrength: 'restoreFaceStrengthValue' };
  const storageKey = 'image-restore.enhancement-presets.v1';
  const startingPresets = {
    portrait: { restoreAutoCorrect: true, denoise: 3, sharpen: 1.15, contrast: 1.05, saturation: 1.08, brightness: 1 },
    scan: { restoreAutoCorrect: true, denoise: 0, sharpen: 1.2, contrast: 1.1, saturation: 1.02, brightness: .95 },
    vivid: { restoreAutoCorrect: true, denoise: 0, sharpen: 1.25, contrast: 1.15, saturation: 1.2, brightness: 1.05 },
    antique: { restoreAutoCorrect: true, denoise: 2, sharpen: 1.1, contrast: 1, saturation: .95, brightness: .9 },
    deband: { restoreAutoCorrect: false, denoise: 6, sharpen: 1.05, contrast: 1, saturation: 1, brightness: .95 }
  };
  let memorial = null, session = 0, operationId = 0, active = null, failed = null, preview = null;
  let returnFocus = null, comparing = false, previewDirty = true, presets = [], uploadingPhoto = false;
  let pageOverflow;
  let standardInput = null;
  let aiPreview = null;
  let aiOptions = [];
  let loadedRecipe = null;
  let recoverableSession = null, recoveryChecked = false;
  function batchEstimate(op, estimate) {
    if (!estimate || op.count < 2) return estimate;
    const remainingChoices = Array.from({ length: op.count }, (_, index) => index).filter(index => index > op.index && !op.completedIndices.has(index)).length;
    return { ...estimate, batch: true, remainingSeconds: estimate.remainingSeconds ? estimate.remainingSeconds + remainingChoices * (estimate.perImageSeconds || 0) : null };
  }
  const retainedOption = id => aiOptions.some(option => option.jobId === id || option.full?.jobId === id);
  function clearAiOptions(cancelJobs = true) {
    if(photoDialog.open&&photoSide==='after')photoDialog.close();
    if (cancelJobs && memorial) for (const option of aiOptions) {
      for (const jobId of [option.jobId, option.full?.jobId].filter(Boolean)) {
        void request(`/api/images/${memorial.id}/restore/cancel`, { jobId }).catch(() => {});
      }
    }
    aiOptions = [];
    el('restoreAfterOptions').replaceChildren();
    el('restoreAiOptions').replaceChildren(); el('restoreAiOptions').hidden = true;
  }
  function selectAiOption(option) {
    if (active || option.key !== settingsKey()) return;
    if (failed) void cancelRemote(failed);
    preview = option.full || { ...option }; aiPreview = { ...option };
    el('restoreKeepPreview').checked = false;
    el('restoreAfter').src = `/uploads/${preview.file}`;
    window.lastRestorePreview = preview.file;
    el('restoreAfterRes').textContent = `${preview.outputSize.join('×')} · ${window.LotusI18n?.text(preview.saved ? 'Saved' : preview.fullJobId ? 'Ready to apply' : 'Preview') || (preview.saved ? 'Saved' : preview.fullJobId ? 'Ready to apply' : 'Preview')}`;
    previewDirty = false; dirty(true); renderAiOptions(); schedulePreviewFit();
    try { sessionStorage.setItem(`lotus.restore.selection.${memorial.id}`, option.jobId); } catch (_) { }
  }
  function renderAiOptions() {
    if(photoDialog.open)refreshPhotoNavigation();
    const container = el('restoreAiOptions');
    container.replaceChildren(); container.hidden = !aiOptions.length;
    aiOptions.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'rm-ai-option';
      button.setAttribute('aria-pressed', String(option.jobId === aiPreview?.jobId));
      button.setAttribute('aria-label', `${window.LotusI18n?.text('Option') || 'Option'} ${index + 1}`);
      button.title = button.getAttribute('aria-label');
      button.disabled = !!active || previewDirty || option.key !== settingsKey();
      const image = document.createElement('img'); image.src = `/uploads/${option.file}`; image.alt = '';
      const label = document.createElement('span'); label.textContent = String(index + 1);
      button.append(image, label);
      button.addEventListener('click', () => {
        selectAiOption(option);
        container.children[index]?.focus({ preventScroll: true });
      });
      container.appendChild(button);
    });
  }
  let generativeAvailable = false, availabilityTimer = null, appliedAvailability = null;
  function applyAvailability() {
    if (active) return;
    const changed = appliedAvailability !== generativeAvailable;
    appliedAvailability = generativeAvailable;
    syncValues();
    el('restoreUseStandardInput').hidden = true;
    if (changed) renderPresets();
  }
  async function refreshAvailability() {
    if (!memorial) return;
    const token = session;
    let available = false;
    try {
      const result = await request(`/api/images/${memorial.id}/restore/availability`, undefined, 'GET');
      if (typeof result.generative !== 'boolean') return;
      available = result.generative;
    }
    // A transient request failure does not replace a confirmed service state.
    catch (_) { return; }
    if (!memorial || token !== session) return;
    generativeAvailable = available;
    const availabilityStatus = el('restoreAvailabilityStatus');
    if (availabilityStatus) { availabilityStatus.textContent = available ? '' : 'Generative AI is unavailable. Please try again when the service is online.'; }
    if (active) syncValues();
    else applyAvailability();
    if (!recoveryChecked && !active) void findRecoverableSession(token);
  }
  const modeDrafts = {};
  let activeBackend = 'comfyui';
  const modeContextKey = (mode = enhancementMode, backend = el('restoreBackend').value) => `${backend}:${mode}`;
  const belongsToContext = preset => preset.mode === enhancementMode && (preset.settings.restoreBackend || 'jetson') === el('restoreBackend').value;
  const engineModes = { comfyui:'advanced', jetson:'basic' };
  for (const backend of ['comfyui','jetson']) {
    try { const saved = localStorage.getItem(`photoStudio.enhancementMode.${backend}.v2`); if (['basic','advanced'].includes(saved)) engineModes[backend] = saved; } catch (_) {}
  }
  let enhancementMode = engineModes.comfyui;
  function updateAdvancedNotice() {
    const preset = startingPresets[el('restoreStartingPreset').value] || {};
    const ids = ['restoreDeblurStrength', 'restoreRepair', 'restoreResizeEnabled', 'restorePostFilter',
      'restoreFormat', 'restoreSaveStages', 'sharpen', 'contrast', 'saturation', 'brightness', 'denoise', 'shadows', 'highlights'];
    const changed = ids.some(id => {
      const input = el(id), expected = preset[id] ?? defaults[id];
      return typeof expected === 'boolean' ? input.checked !== expected : input.value !== String(expected);
    });
    el('restoreAdvancedNotice').hidden = el('restoreBackend').value === 'comfyui' || enhancementMode !== 'basic' || !changed;
  }
  function setEnhancementMode(mode, persist = true) {
    if (active) return;
    const nextMode = mode === 'advanced' ? 'advanced' : 'basic';
    if (nextMode !== enhancementMode) { modeDrafts[modeContextKey()] = values(); enhancementMode = nextMode; setValues({ ...(modeDrafts[modeContextKey(nextMode)] || defaults), restoreBackend:el('restoreBackend').value }); dirty(); }
    enhancementMode = nextMode;
    modal.dataset.mode = enhancementMode;
    el('restoreBasicMode').setAttribute('aria-pressed', String(enhancementMode === 'basic'));
    el('restoreAdvancedMode').setAttribute('aria-pressed', String(enhancementMode === 'advanced'));
    if (enhancementMode === 'basic') {
      if (maskPointer !== null && !panStart && !touchPanning) saveMask();
      stopMaskEditing();
    }
    el('restorePreset').value = ''; el('restorePresetEditor').hidden = true; renderPresets();
    syncValues(); updateAdvancedNotice(); el('restoreSettings').scrollTop = 0;
    engineModes[el('restoreBackend').value] = enhancementMode;
    if (persist) { try { localStorage.setItem(`photoStudio.enhancementMode.${el('restoreBackend').value}.v2`, enhancementMode); } catch (_) { } }
  }
  el('restoreBasicMode').addEventListener('click', () => setEnhancementMode('basic'));
  el('restoreAdvancedMode').addEventListener('click', () => setEnhancementMode('advanced'));
  el('restoreReviewAdvanced').addEventListener('click', () => setEnhancementMode('advanced'));
  const noticeElement = document.createElement('p');
  noticeElement.className = 'rm-notice';
  noticeElement.setAttribute('role', 'status');
  noticeElement.hidden = true;
  modal.querySelector('.rm-header > div').appendChild(noticeElement);
  const notice = (message, type = 'error') => {
    noticeElement.textContent = message;
    noticeElement.dataset.type = type;
    noticeElement.hidden = false;
    window.restorationNotice(message, type);
  };
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const key = () => window.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const isCurrent = op => memorial && op.session === session && op.sequence === operationId;
  const maskLayer = document.createElement('canvas'), maskCanvas = el('restoreMaskCanvas');
  let maskData = null, maskEditing = false, maskErasing = false, maskPointer = null, maskPoint = null;
  let brushCursor = null;
  let undoMasks = [], redoMasks = [], panStart = null, zoom = 1, panX = 0, panY = 0;
  let spaceHeld = false, spaceUsed = false, touchPanning = false, panMoved = false;
  const touchPointers = new Map(), originalSurface = el('restoreOriginalSurface');
  let touchRedoBefore = null;
  let touchPreviewBefore = null;
  const enhancedFrame = el('restoreAfter').closest('.rm-frame');
  const enhancedSurface = document.createElement('div'); enhancedSurface.className = 'rm-enhanced-surface';
  enhancedSurface.append(el('restoreAfter').parentElement,el('restoreCompareImage')); enhancedFrame.prepend(enhancedSurface);
  const enhancedPhoto = el('restoreAfter').parentElement;
  enhancedPhoto.setAttribute('role', 'button');
  enhancedPhoto.tabIndex = 0;
  enhancedPhoto.setAttribute('aria-label', 'Preview enhanced photo');
  function previewEnhancedPhoto() {
    const image = el('restoreAfter');
    if (image.getAttribute('src') && image.naturalWidth) viewImage(image.src, 'after');
  }
  enhancedFrame.addEventListener('click', event => {
    // Keep zoomed canvas gestures available for inspecting and panning the photo.
    if (zoom > 1 || event.target.closest('button, a, input, select')) return;
    previewEnhancedPhoto();
  });
  enhancedPhoto.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    previewEnhancedPhoto();
  });
  const suggestionLayer = document.createElement('canvas'), tintLayer = document.createElement('canvas');
  function updateUndoButtons() { el('restoreUndoMask').disabled = !undoMasks.length; el('restoreRedoMask').disabled = !redoMasks.length; }
  function pushMaskUndo() {
    const context = maskLayer.getContext('2d');
    undoMasks.push(context.getImageData(0, 0, maskLayer.width, maskLayer.height));
    const limit = Math.max(2, Math.min(20, Math.floor(16 * 1024 * 1024 / (maskLayer.width * maskLayer.height * 4))));
    undoMasks = undoMasks.slice(-limit); redoMasks = []; updateUndoButtons();
  }
  function undoMask(redo = false) {
    const from = redo ? redoMasks : undoMasks, to = redo ? undoMasks : redoMasks;
    if (!from.length || active) return;
    const context = maskLayer.getContext('2d'); to.push(context.getImageData(0, 0, maskLayer.width, maskLayer.height));
    context.putImageData(from.pop(), 0, 0); saveMask();
    if (!maskEditing && el('restoreRepair').checked) editMask(false);
    drawMask(); updateUndoButtons();
  }
  function applyMaskView() {
    const frame = maskCanvas.closest('.rm-frame');
    panX = Math.max(-frame.clientWidth * (zoom-1), Math.min(0, panX));
    panY = Math.max(-frame.clientHeight * (zoom-1), Math.min(0, panY));
    el('restoreOriginalSurface').style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    enhancedSurface.style.transform = `translate(${panX * enhancedFrame.clientWidth / (frame.clientWidth || 1)}px, ${panY * enhancedFrame.clientHeight / (frame.clientHeight || 1)}px) scale(${zoom})`;
    enhancedFrame.classList.toggle('rm-preview-zoomed',zoom > 1);
    originalSurface.style.touchAction = zoom > 1 ? 'none' : 'auto';
    el('restoreMaskZoom').value = zoom;
    el('restoreZoomValue').textContent = `${Math.round(zoom*100)}%`;
  }
  function setMaskZoom(value, anchor) {
    const frame = maskCanvas.closest('.rm-frame'), rect = frame.getBoundingClientRect();
    const x = anchor ? anchor.clientX-rect.left : frame.clientWidth/2;
    const y = anchor ? anchor.clientY-rect.top : frame.clientHeight/2;
    const next = Math.max(1, Math.min(6, Number(value)));
    panX = x-(x-panX)*next/zoom; panY = y-(y-panY)*next/zoom; zoom = next; applyMaskView();
  }
  function discardSuggestions() {
    suggestionLayer.getContext('2d').clearRect(0, 0, suggestionLayer.width, suggestionLayer.height);
    el('restoreSuggestionActions').hidden = true; drawMask();
  }
  function stopMaskEditing(resetView = true) {
    maskEditing = false; maskPointer = null; maskPoint = null; panStart = null;
    spaceHeld = false; spaceUsed = false; touchPanning = false; touchPointers.clear(); touchRedoBefore = null; touchPreviewBefore = null; panMoved = false;
    maskCanvas.hidden = true;
    el('restoreEditMask').setAttribute('aria-pressed', 'false');
    el('restoreEraseMask').setAttribute('aria-pressed', 'false');
    if(resetView){zoom = 1; panX = 0; panY = 0; applyMaskView();}
  }
  function clearUnusedAreaEdit() {
    if(!maskData&&el('restoreRepair').checked){
      el('restoreRepair').checked=false;
      el('restoreRepair').dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  function clearMask(remember = false) {
    if (remember) pushMaskUndo();
    else { undoMasks = []; redoMasks = []; zoom = 1; panX = 0; panY = 0; applyMaskView(); }
    stopMaskEditing(); maskData = null; brushCursor = null;
    maskLayer.getContext('2d').clearRect(0, 0, maskLayer.width, maskLayer.height);
    maskCanvas.getContext('2d').clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    el('restoreMaskStatus').textContent = '0%';
    discardSuggestions(); updateUndoButtons();
  }
  function initializeMask(image) {
    clearMask();
    const ratio = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    maskLayer.width = maskCanvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    maskLayer.height = maskCanvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    suggestionLayer.width = tintLayer.width = maskLayer.width;
    suggestionLayer.height = tintLayer.height = maskLayer.height;
  }
  function drawMask() {
    const context = maskCanvas.getContext('2d');
    context.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    for (const [layer, color] of [[suggestionLayer, 'rgba(37,99,235,.6)'], [maskLayer, 'rgba(239,68,68,.55)']]) {
      const tint = tintLayer.getContext('2d'); tint.globalCompositeOperation = 'source-over';
      tint.clearRect(0, 0, tintLayer.width, tintLayer.height); tint.fillStyle = color;
      tint.fillRect(0, 0, tintLayer.width, tintLayer.height); tint.globalCompositeOperation = 'destination-in';
      tint.drawImage(layer, 0, 0); context.drawImage(tintLayer, 0, 0);
    }
    if (brushCursor && document.activeElement === maskCanvas) {
      context.beginPath(); context.arc(brushCursor.x, brushCursor.y, Number(el('restoreBrushSize').value) / 2, 0, Math.PI * 2);
      context.strokeStyle = '#2563eb'; context.lineWidth = 2; context.stroke();
    }
  }
  function saveMask() {
    const pixels = maskLayer.getContext('2d').getImageData(0, 0, maskLayer.width, maskLayer.height).data;
    let selectedPixels=0;
    for(let index=3;index<pixels.length;index+=4)if(pixels[index]>127)selectedPixels++;
    const marked=selectedPixels>0;
    if (marked) {
      const output = document.createElement('canvas'); output.width = maskLayer.width; output.height = maskLayer.height;
      const context = output.getContext('2d'); context.fillStyle = '#000'; context.fillRect(0, 0, output.width, output.height);
      context.drawImage(maskLayer, 0, 0); maskData = output.toDataURL('image/png');
    } else maskData = null;
    const coverage=selectedPixels/(pixels.length/4)*100;
    el('restoreMaskStatus').textContent=marked&&coverage<1?'<1%':`${Math.round(coverage)}%`;
    el('restoreMaskStatus').title='Selected area coverage';
    dirty();
  }
  function paintMask(from, to) {
    const context = maskLayer.getContext('2d');
    context.globalCompositeOperation = maskErasing ? 'destination-out' : 'source-over';
    context.strokeStyle = '#fff'; context.fillStyle = '#fff'; context.lineWidth = Number(el('restoreBrushSize').value);
    context.lineCap = 'round'; context.lineJoin = 'round';
    context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
    context.beginPath(); context.arc(to.x, to.y, context.lineWidth / 2, 0, Math.PI * 2); context.fill();
    brushCursor = to; drawMask();
  }
  function maskPosition(event) {
    const rect = maskCanvas.getBoundingClientRect();
    if(window.RestorationGeometry){const point=window.RestorationGeometry.normalizedPoint(event.clientX,event.clientY,rect);return{x:point.x*maskCanvas.width,y:point.y*maskCanvas.height};}
    return { x: Math.max(0, Math.min(maskCanvas.width, (event.clientX - rect.left) * maskCanvas.width / rect.width)),
      y: Math.max(0, Math.min(maskCanvas.height, (event.clientY - rect.top) * maskCanvas.height / rect.height)) };
  }
  function editMask(erase) {
    if (active || !el('restoreBefore').naturalWidth || !el('restoreRepair').checked) return;
    peopleTools.stop();
    if (maskEditing && maskErasing === erase) { stopMaskEditing(); return; }
    maskEditing = true; maskErasing = erase; maskCanvas.hidden = false;
    brushCursor ||= { x: maskCanvas.width / 2, y: maskCanvas.height / 2 };
    el('restoreEditMask').setAttribute('aria-pressed', String(!erase));
    el('restoreEraseMask').setAttribute('aria-pressed', String(erase));
    maskCanvas.style.cursor = 'crosshair';
    maskCanvas.focus(); drawMask();
  }
  function touchCenter() {
    const points = Array.from(touchPointers.values());
    return { x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length };
  }
  originalSurface.addEventListener('pointerdown', event => {
    if(originalSurface.dataset.personSelecting==='true')return;
    if (active || (!maskEditing && zoom <= 1)) return;
    if (event.pointerType === 'mouse' && ![0, 1, 2].includes(event.button)) return;
    event.preventDefault(); if (maskEditing) maskCanvas.focus();
    try { originalSurface.setPointerCapture?.(event.pointerId); } catch (_) { }
    panMoved = false;
    if (event.pointerType === 'touch') {
      if (!touchPointers.size) {
        touchRedoBefore = redoMasks.slice();
        touchPreviewBefore = { dirty: previewDirty, failed, retry: el('restoreRetry').hidden,
          progress: el('restoreProgressRow').style.visibility, hint: el('restoreStageHint').hidden,
          links: Array.from(el('restoreStageLinks').children, node => node.cloneNode(true)) };
      }
      touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointers.size >= 2) {
        // The first finger may have started a brush stroke. Remove that stroke
        // before switching to two-finger navigation, including its undo entry.
        if (!panStart && maskPointer !== null && undoMasks.length) {
          maskLayer.getContext('2d').putImageData(undoMasks.pop(), 0, 0); redoMasks = touchRedoBefore || [];
          saveMask(); updateUndoButtons(); drawMask();
          if (touchPreviewBefore) {
            previewDirty = touchPreviewBefore.dirty; dirty(true); failed = touchPreviewBefore.failed;
            el('restoreRetry').hidden = touchPreviewBefore.retry;
            el('restoreProgressRow').style.visibility = touchPreviewBefore.progress;
            el('restoreStageHint').hidden = touchPreviewBefore.hint;
            el('restoreStageLinks').replaceChildren(...touchPreviewBefore.links);
          }
        }
        touchPanning = true; maskPointer = null; maskPoint = null;
        panStart = { ...touchCenter(), panX, panY }; return;
      }
      if (touchPanning) return;
    }
    if (maskPointer !== null || panStart) return;
    maskPointer = event.pointerId;
    if (!maskEditing || spaceHeld || event.button === 1 || event.button === 2) {
      spaceUsed = spaceHeld; panStart = { x: event.clientX, y: event.clientY, panX, panY }; return;
    }
    maskPoint = maskPosition(event);
    pushMaskUndo();
    paintMask(maskPoint, maskPoint); saveMask();
  });
  originalSurface.addEventListener('pointermove', event => {
    if(originalSurface.dataset.personSelecting==='true')return;
    if (active) return;
    if (touchPointers.has(event.pointerId)) touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touchPanning) {
      event.preventDefault();
      if (touchPointers.size >= 2 && panStart) {
        const point = touchCenter(); panX = panStart.panX + point.x-panStart.x; panY = panStart.panY + point.y-panStart.y;
        panMoved = true; applyMaskView();
      }
      return;
    }
    if (event.pointerId !== maskPointer) return;
    event.preventDefault();
    if (panStart) { panX = panStart.panX + event.clientX-panStart.x; panY = panStart.panY + event.clientY-panStart.y; panMoved = true; applyMaskView(); return; }
    const point = maskPosition(event); paintMask(maskPoint, point); maskPoint = point;
  });
  function finishStroke(event) {
    touchPointers.delete(event.pointerId);
    if (touchPanning) {
      if (!touchPointers.size) { touchPanning = false; panStart = null; touchRedoBefore = null; touchPreviewBefore = null; }
      return;
    }
    if (event.pointerId !== maskPointer) return;
    if (!touchPointers.size) { touchRedoBefore = null; touchPreviewBefore = null; }
    maskPointer = null; maskPoint = null;
    if (panStart) { panStart = null; return; }
    saveMask();
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) originalSurface.addEventListener(name, finishStroke);
  originalSurface.addEventListener('click', event => {
    // A zoomed photo is a navigation surface, rather than a lightbox trigger.
    if (panMoved || zoom > 1) { event.preventDefault(); event.stopImmediatePropagation(); panMoved = false; }
  }, true);
  originalSurface.addEventListener('contextmenu', event => { if (maskEditing || zoom > 1) event.preventDefault(); });
  maskCanvas.addEventListener('keydown', event => {
    if (!maskEditing || active) return;
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
      event.preventDefault(); undoMask(event.key.toLowerCase() === 'y' || event.shiftKey); return;
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stopMaskEditing(); el('restoreEditMask').focus(); return; }
    if (event.key === ' ') { event.preventDefault(); if (!event.repeat) { spaceHeld = true; spaceUsed = false; } maskCanvas.style.cursor = 'grab'; return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Enter'].includes(event.key)) return;
    event.preventDefault(); const step = Math.max(1, Number(el('restoreBrushSize').value) / 2);
    if (event.shiftKey || spaceHeld) {
      if (spaceHeld) spaceUsed = true;
      panX += event.key === 'ArrowLeft' ? 30 : event.key === 'ArrowRight' ? -30 : 0;
      panY += event.key === 'ArrowUp' ? 30 : event.key === 'ArrowDown' ? -30 : 0; applyMaskView(); return;
    }
    if (event.key === ' ' || event.key === 'Enter') { pushMaskUndo(); paintMask(brushCursor, brushCursor); saveMask(); }
    else {
      brushCursor.x = Math.max(0, Math.min(maskCanvas.width, brushCursor.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0)));
      brushCursor.y = Math.max(0, Math.min(maskCanvas.height, brushCursor.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0))); drawMask();
    }
  });
  maskCanvas.addEventListener('keyup', event => {
    if (event.key !== ' ') return;
    event.preventDefault();
    const mark = spaceHeld && !spaceUsed && maskEditing && !active;
    spaceHeld = false; spaceUsed = false; maskCanvas.style.cursor = 'crosshair';
    if (mark) { pushMaskUndo(); paintMask(brushCursor, brushCursor); saveMask(); }
  });
  maskCanvas.addEventListener('blur', () => { spaceHeld = false; spaceUsed = false; maskCanvas.style.cursor = 'crosshair'; drawMask(); });
  el('restoreEditMask').addEventListener('click', () => editMask(false));
  el('restoreEraseMask').addEventListener('click', () => editMask(true));
  el('restoreClearMask').addEventListener('click', () => { clearMask(true); dirty(); });
  el('restoreUndoMask').addEventListener('click', () => undoMask());
  el('restoreRedoMask').addEventListener('click', () => undoMask(true));
  el('restoreMaskZoom').addEventListener('input', event => setMaskZoom(event.target.value));
  el('restoreFitMask').addEventListener('click', () => { zoom = 1; panX = 0; panY = 0; panMoved = false; applyMaskView(); });
  window.attachViewerGestures(enhancedFrame,{
    zoom:(factor,x,y)=>{
      if (!el('restoreAfter').naturalWidth) return;
      const rect = enhancedFrame.getBoundingClientRect(), source = maskCanvas.closest('.rm-frame').getBoundingClientRect();
      setMaskZoom(zoom * factor,{clientX:source.left + (x - rect.left) * source.width / (rect.width || 1),clientY:source.top + (y - rect.top) * source.height / (rect.height || 1)});
    },
    pan:(dx,dy)=>{
      if (zoom <= 1) return;
      const frame = maskCanvas.closest('.rm-frame');
      panX += dx * frame.clientWidth / (enhancedFrame.clientWidth || 1); panY += dy * frame.clientHeight / (enhancedFrame.clientHeight || 1); applyMaskView();
    },
    reset:()=>{zoom=1;panX=0;panY=0;applyMaskView();}
  });
  maskCanvas.addEventListener('wheel', event => {
    if (!maskEditing || event.ctrlKey) return;
    event.preventDefault(); setMaskZoom(zoom * (event.deltaY > 0 ? .9 : 1.1), event);
  }, { passive: false });
  el('restoreDiscardSuggestions').addEventListener('click', discardSuggestions);
  el('restoreAcceptSuggestions').addEventListener('click', () => {
    pushMaskUndo(); const context = maskLayer.getContext('2d'); context.globalCompositeOperation = 'source-over';
    context.drawImage(suggestionLayer, 0, 0); discardSuggestions(); saveMask(); drawMask();
  });
  el('restoreSuggestMask').addEventListener('click', async () => {
    const token = session, item = memorial;
    if (!item || active) return;
    el('restoreSuggestMask').disabled = true;
    try {
      const result = await request(`/api/images/${item.id}/restore/suggest-mask`, {
        source_photo: item.photo, sensitivity: Number(el('restoreScratchSensitivity').value) / 100
      });
      if (token !== session || active || !el('restoreRepair').checked) return;
      if (!result.candidates) { discardSuggestions(); notice('No likely damage found. Increase sensitivity or mark areas manually.', 'info'); return; }
      const image = new Image();
      if (!/^data:image\/png;base64,/.test(result.mask) || result.mask.length > 2800000) throw new Error('Invalid suggested mask');
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = result.mask; });
      if (token !== session || active) return;
      const context = suggestionLayer.getContext('2d'); context.clearRect(0, 0, suggestionLayer.width, suggestionLayer.height);
      context.drawImage(image, 0, 0, suggestionLayer.width, suggestionLayer.height);
      const pixels = context.getImageData(0, 0, suggestionLayer.width, suggestionLayer.height);
      for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i+3] = pixels.data[i] > 127 ? 255 : 0;
      context.putImageData(pixels, 0, 0); el('restoreSuggestionActions').hidden = false;
      el('restoreSuggestionSummary').textContent = `Found ${result.candidates} suggested regions. Review blue marks.`;
      if (!maskEditing) editMask(false); drawMask();
    } catch (error) { if (token === session) notice(error.message || 'Unable to suggest scratches'); }
    finally { if (token === session) el('restoreSuggestMask').disabled = false; }
  });
  el('restoreScratchSensitivity').addEventListener('input', event => {
    el('restoreScratchSensitivityValue').textContent = `${event.target.value}%`;
  });

  function fitPreviews() {
    const grid = modal.querySelector('.rm-previews');
    if (!grid.clientHeight || modal.style.display === 'none') return;
    const cards = Array.from(grid.querySelectorAll('.rm-card'));
    const before = el('restoreBefore');
    const originalRatio = before.naturalWidth / before.naturalHeight || 0.75;
    const ratios = cards.map(card => {
      const image = card.querySelector('.rm-img');
      if (image.id === 'restoreAfter' && (previewDirty || !image.naturalWidth)) {
        const ratio = el('restoreAiAspectRatio').value;
        if (ratio !== 'original') { const [w, h] = ratio.split(':').map(Number); return w / h; }
        return originalRatio;
      }
      return image.naturalWidth / image.naturalHeight || originalRatio;
    });
    const stages = cards.map(card => card.querySelector('.rm-photo-stage'));
    cards.forEach((card, index) => {
      const imageHeight = Math.max(1, Math.floor(Math.min(stages[index].clientHeight - 24, (stages[index].clientWidth - 24) / ratios[index])));
      const width = imageHeight * ratios[index];
      const frame = card.querySelector('.rm-frame');
      frame.style.width = `${width}px`;
      frame.style.height = `${imageHeight}px`;
      card.style.setProperty('--rm-frame-width', `${width}px`);
    });
    applyMaskView();
  }
  const schedulePreviewFit = () => requestAnimationFrame(fitPreviews);
  if (window.ResizeObserver) new ResizeObserver(schedulePreviewFit).observe(modal.querySelector('.rm-previews'));
  window.addEventListener('resize', schedulePreviewFit);
  el('restoreBefore').addEventListener('load', schedulePreviewFit);
  el('restoreAfter').addEventListener('load', schedulePreviewFit);

  async function request(url, body, method = 'POST') {
    if (memorial) {
      const selected = memorial.photo;
      if (body === undefined) url += `${url.includes('?') ? '&' : '?'}source_photo=${encodeURIComponent(selected)}`;
      else body = { source_photo: selected, ...body };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 65000);
    try {
      const response = await fetch(url, {
        method, credentials: 'include', signal: controller.signal,
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      });
      const data = await response.json();
      if (!response.ok) throw Object.assign(new Error(data.message || 'Enhancement failed. Please retry.'), { status: response.status });
      return data;
    } catch (error) {
      if (error.status) throw error;
      throw new Error('Enhancement connection failed. Please retry.');
    } finally { clearTimeout(timer); }
  }
  function progress(message, pct = 0, estimate, indeterminate = false) {
    let eta = estimate?.overdue ? 'Taking longer than estimated' : '';
    if (!eta && estimate?.remainingSeconds) {
      const template = estimate.batch ? 'About {seconds}s remaining for this batch ({kind})' : 'About {seconds}s remaining ({kind})';
      const kind = estimate.confidence === 'measured' ? 'estimate' : 'rough estimate';
      eta = (window.LotusI18n?.text(template) || template).replace('{seconds}', estimate.remainingSeconds).replace('{kind}', window.LotusI18n?.text(kind) || kind);
    }
    eta = window.LotusI18n?.text(eta) || eta;
    el('restoreEstimate').textContent = eta;
    if (eta) message += ` · ${eta}`;
    el('restoreProgressRow').style.visibility = 'visible';
    el('restoreProgressStage').textContent = message;
    el('restoreProgressStage').title = message;
    const percent = Math.max(0, Math.min(100, Number(pct) || 0));
    el('restoreProgressBar').style.width = `${percent}%`;
    el('restoreProgressBar').classList.toggle('rm-indeterminate', indeterminate);
    el('restoreProgressPct').textContent = indeterminate ? '…' : `${Math.round(percent)}%`;
    schedulePreviewFit();
  }
  function busy(value) {
    value=!!value||uploadingPhoto;
    el('restoreUploadPhoto').disabled=value;
    el('restoreEmptyUpload').disabled=value;
    el('restoreAiCount').querySelectorAll('input').forEach(input => { input.disabled = value; });
    el('restoreAutoSave').disabled = value;
    if(value)peopleTools.stop();
    if (value) endCompare();
    sourceSelect.disabled = value;
    if (value) stopMaskEditing();
    el('restoreSettings').disabled = value;
    el('restoreSubmit').disabled = value || (el('restoreBackend').value === 'comfyui' && !generativeAvailable) || !el('restoreBefore').naturalWidth;
    el('restoreReset').disabled = value;
    el('applyRestoreBtn').disabled = value || failed?.mode === 'full' || !!preview?.saved;
    el('restoreCancel').hidden = !value;
    el('restoreCancel').disabled = active?.phase === 'commit' || !!active?.cancelRequested;
    el('restoreRegenerateChoice').disabled = value;
    el('restoreFullCompare').disabled = value;
    el('restoreResumeSession').disabled = value || !el('restoreBefore').naturalWidth;
    el('restoreDiscardSession').disabled = value;
    const recoveryMenu=modal.querySelector('.rm-recovery-menu');recoveryMenu.inert=value;if(value)recoveryMenu.open=false;
    el('restoreClose').disabled = uploadingPhoto || active?.phase === 'commit';
    el('restoreDiscard').disabled = uploadingPhoto || active?.phase === 'commit';
    modal.setAttribute('aria-busy', String(value));
    updateWorkspaceChrome();
    renderAiOptions();
    syncCanvasTools();
    if (!value) applyAvailability();
  }
  function syncValues() {
    el('restoreCompare').disabled = !!active || previewDirty || !preview;
    el('restoreColorStrengthControl').hidden = el('restoreAction').value !== 'color_only';
    const generative = el('restoreBackend').value === 'comfyui';
    if (el('restoreAiAspectRatio').value !== 'original') el('restoreAiAllowComposition').checked = true;
    actionControls.hidden = generative;
    for (const node of modal.querySelectorAll('[data-rm-standard]')) node.hidden = generative;
    el('restoreSaveStages').closest('details').hidden = generative;
    const switcher = el('restoreEngineSwitch');
    if (switcher) for (const button of switcher.querySelectorAll('button')) { button.setAttribute('aria-pressed', String(button.dataset.backend === el('restoreBackend').value)); button.disabled = !!active; }
    const badge = modal.querySelector('.rm-ai-badge'); if (badge) badge.textContent = generative ? 'AI enhancement' : 'Standard enhancement';
    selectedArea.hidden=enhancementMode === 'basic' || (!generative&&el('restoreAction').value==='color_only');
    peopleTools.section.hidden=enhancementMode === 'basic' || !generative;
    const modeSwitch = modal.querySelector('.rm-mode-switch'); modeSwitch.removeAttribute('data-rm-standard'); modeSwitch.hidden = false;
    el('restoreMethodSection').hidden = true;
    modal.dataset.provider = generative ? 'comfyui' : 'jetson';
    el('restoreAiWarmthControl').hidden = el('restoreAiModel').value !== 'qwen';
    el('restoreProfileFields').hidden = el('restoreProfileMode').value !== 'override';
    el('restoreAiSettings').hidden = !generative;
    const availabilityStatus = el('restoreAvailabilityStatus');
    if (availabilityStatus) availabilityStatus.hidden = !generative || generativeAvailable;
    if (!active) el('restoreSubmit').disabled = uploadingPhoto || (generative && !generativeAvailable) || !el('restoreBefore').naturalWidth;
    el('restoreStandardInputNotice').hidden = !generative || !standardInput;
    el('restoreRegionPromptControl').hidden = !generative;
    el('restoreRepair').closest('label').querySelector('strong').textContent = generative ? 'Edit selected area (AI)' : 'Repair damaged areas (LaMa)';
    for (const id of sliders) {
      const percent = ['restoreAutoStrength', 'shadows', 'highlights', 'restoreDeblurStrength'].includes(id);
      el(valueIds[id] || `${id}Value`).textContent = el(id).value + (percent ? '%' : '');
    }
    el('restoreAutoStrength').disabled = !el('restoreAutoCorrect').checked;
    el('restoreRepairTools').hidden = false;
    if (!el('restoreRepair').checked && originalSurface.dataset.personSelecting!=='true') stopMaskEditing();
    updateAdvancedNotice();
    schedulePreviewFit();
    updateWorkspaceChrome();
    syncCanvasTools();
  }
  function values() {
    const settings = Object.fromEntries(Object.keys(defaults).map(id => [id,
      typeof defaults[id] === 'boolean' ? el(id).checked : el(id).value]));
    if (settings.restoreRepair) settings.repairMask = maskData;
    if (settings.restoreBackend === 'comfyui' && standardInput) settings.standardInputJob = standardInput.jobId;
    return settings;
  }
  function resize(changed = true) {
    const enabled = el('restoreResizeEnabled').checked;
    el('targetWidth').disabled = !enabled;
    el('targetHeight').disabled = !enabled;
    if (!enabled) {
      el('targetWidth').value = el('restoreBefore').naturalWidth || 1200;
      el('targetHeight').value = el('restoreBefore').naturalHeight || '';
    } else if (changed) { el('targetWidth').value = 1200; el('targetHeight').value = ''; }
  }
  function setValues(settings) {
    if(settings.restoreAction===undefined&&settings.restoreColorize===true)settings={...settings,restoreAction:'restore_color'};
    for (const [id, fallback] of Object.entries(defaults)) {
      const input = el(id), value = settings[id] ?? fallback;
      if (typeof fallback === 'boolean') input.checked = value === true;
      else input.value = value;
    }
    resize(false);
    peopleTools.load();
    activeBackend = el('restoreBackend').value;
    syncValues();
  }
  function settingsKey() { return JSON.stringify(values()); }
  function dirty(keepPreview = false) {
    endCompare();
    if (!keepPreview) loadedRecipe = null;
    const partialBatch = keepPreview && !active && failed?.mode === 'preview' && failed.count > 1 && failed.index < failed.count ? failed : null;
    if (!keepPreview) {
      clearAiOptions();
      previewDirty = true;
      el('restoreStageLinks').replaceChildren();
      el('restoreStageHint').hidden = true;
    }
    syncValues();
    failed = partialBatch;
    el('restoreRetry').hidden = !partialBatch;
    const matches = !previewDirty && preview && preview.key === settingsKey();
    const canKeep = matches && el('restoreBackend').value === 'comfyui' && aiPreview?.key === settingsKey();
    el('restoreRegenerateChoice').hidden = !canKeep;
    el('restoreFullCompare').hidden = !matches;
    el('restoreKeepPreviewControl').hidden = !canKeep || !!preview?.saved;
    el('restoreResultTools').hidden = !matches;
    const size = aiPreview?.outputSize || preview?.outputSize;
    el('restoreResultSizeInfo').textContent = canKeep && el('restoreKeepPreview').checked && size ?
      `${size[0]} × ${size[1]} px · ${document.documentElement.lang === 'vi' ? 'Ảnh xem trước' : 'Preview size'}` :
      `${el('restoreAiOutputSize').value} px · ${document.documentElement.lang === 'vi' ? 'Cạnh dài ảnh đã lưu' : 'Saved image long edge'}`;
    if (!canKeep) el('restoreKeepPreview').checked = false;
    el('restoreUseStandardInput').hidden = true;
    el('applyRestoreBtn').style.visibility = matches && !preview.saved ? 'visible' : 'hidden';
    el('applyRestoreBtn').textContent = canKeep && el('restoreKeepPreview').checked ? 'Save preview image' : 'Save enhanced image';
    if (!active && !partialBatch) el('restoreProgressRow').style.visibility = 'hidden';
    el('restorePreviewNote').textContent = preview && !matches ?
      'Settings changed. Generate a new preview.' :
      el('restoreBackend').value === 'comfyui' ? (preview?.fullJobId ?
        'Save enhanced image prepares and saves the selected result in one step.' :
        el('restoreAiHighQuality').checked ? 'High quality: the preview comes from the full-resolution image. Saving uses that same image without further AI processing.' :
        el('restoreAiModel').value === 'qwen' ? 'The final image uses AI upscaling to improve detail without regenerating the photo. Review it before applying.' :
          'Klein enlarges the selected preview without additional AI processing.') :
        'Preview only. Saving processes the full-size photo with these settings.';
    el('restorePreviewNote').title = el('restorePreviewNote').textContent;
    if (canKeep && el('restoreKeepPreview').checked) {
      el('restorePreviewNote').textContent = 'The exact preview will be saved at its displayed resolution. No new AI generation.';
      el('restorePreviewNote').title = el('restorePreviewNote').textContent;
    }
    if (matches && preview.saved) {
      el('restorePreviewNote').textContent = window.LotusI18n?.text('Saved to Library. You can review the result or generate another image.') || 'Saved to Library. You can review the result or generate another image.';
      el('restorePreviewNote').title = el('restorePreviewNote').textContent;
    }
    updateWorkspaceChrome();
  }
  function reset() {
    el('restoreAiCount').querySelector('input[value="1"]').checked = true;
    discardAiPreview();
    el('restoreKeepPreview').checked = false;
    clearStandardInput();
    clearMask();
    setValues(defaults); el('restorePreset').value = '';
    el('restoreDeletePreset').disabled = true; el('restorePresetEditor').hidden = true;
    el('restoreStartingPreset').value = '';
    dirty();
  }
  function serialize(settings) {
    if (enhancementMode === 'basic') {
      settings = { ...defaults, restoreBackend:settings.restoreBackend, restoreAutoCorrect:settings.restoreAutoCorrect, restoreAutoStrength:settings.restoreAutoStrength, restoreAiModel:settings.restoreAiModel, restoreAiWorkflowPreset:settings.restoreAiWorkflowPreset, restoreAiReduceWrinkles:false, restoreFormat:'png' };
    }
    if (settings.restoreBackend === 'comfyui') {
      if(settings.restoreRepair&&!settings.repairMask)throw new Error('Mark the selected areas first.');
      return { enhancement_mode: enhancementMode, action:'restore', backend: 'comfyui', ai_workflow_preset: settings.restoreAiWorkflowPreset, ai_model: settings.restoreAiModel, ai_color_mode: settings.restoreAiColorMode, ai_ethnic_group: settings.restoreAiEthnicGroup, ai_warmth: Number(settings.restoreAiWarmth), ai_reduce_wrinkles: settings.restoreAiReduceWrinkles, ai_profile_mode: settings.restoreProfileMode, ai_profile: { gender: settings.restoreProfileGender, age: settings.restoreProfileAge, birthPlace: settings.restoreProfileBirthPlace, appearance: settings.restoreProfileAppearance }, ai_prompt: settings.restoreAiPrompt, ai_negative_prompt: settings.restoreAiNegativePrompt, ...(settings.restoreAiSeed !== '' ? { ai_seed: Number(settings.restoreAiSeed) } : {}), ai_use_guidance: settings.restoreAiUseGuidance, ai_allow_composition: settings.restoreAiAllowComposition, ai_aspect_ratio: settings.restoreAiAspectRatio, ai_quality: settings.restoreAiHighQuality ? 'high' : 'standard',
        people:JSON.parse(settings.restorePeople||'[]'),
        repair_enabled:settings.restoreRepair, repair_mask:settings.repairMask||null, region_prompt:settings.restoreRegionPrompt, repair_feather:Number(settings.restoreFeather)/1024,
        ai_output_size: Number(settings.restoreAiOutputSize), source_photo: memorial?.photo,
        ...(settings.standardInputJob ? { ai_source_job: settings.standardInputJob } : {}) };
    }
    if (settings.restoreRepair && !settings.repairMask) throw new Error('Mark the damaged areas before repairing');
    const width = settings.restoreResizeEnabled ? Number(settings.targetWidth) : null;
    const height = settings.restoreResizeEnabled && settings.targetHeight !== '' ? Number(settings.targetHeight) : null;
    if (settings.restoreResizeEnabled && (!Number.isInteger(width) || width < 1 || width > 8192 ||
        (height !== null && (!Number.isInteger(height) || height < 1 || height > 8192)))) {
      throw new Error('Enter dimensions between 1 and 8192 pixels.');
    }
    return {
      backend:'jetson', enhancement_mode: enhancementMode, action:settings.restoreAction, color_strength:Number(settings.restoreColorStrength)/100,
      resize_enabled: settings.restoreResizeEnabled, target_width: width, target_height: height,
      cv_auto: settings.restoreAutoCorrect, cv_auto_strength: Number(settings.restoreAutoStrength) / 100,
      colorize: settings.restoreColorize, face_strength: Number(settings.restoreFaceStrength),
      cv_sharpen: Number(settings.sharpen), cv_contrast: Number(settings.contrast),
      cv_saturation: Number(settings.saturation), cv_gamma: Number(settings.brightness),
      cv_denoise_h: Number(settings.denoise), cv_shadows: Number(settings.shadows) / 100,
      cv_highlights: Number(settings.highlights) / 100,
      format: settings.restoreFormat, post_filter: settings.restorePostFilter, save_stages: settings.restoreSaveStages,
      deblur_strength: Number(settings.restoreDeblurStrength) / 100,
      repair_feather: Number(settings.restoreFeather) / 1024,
      repair_enabled: settings.restoreRepair, repair_mask: settings.repairMask || null, source_photo: memorial?.photo
    };
  }
  async function cancelRemote(op) {
    if (op.detached || !op.jobId || op.cancelSent) return;
    op.cancelSent = true;
    try { await request(`${op.base}/cancel`, { jobId: op.jobId }); }
    catch (error) {
      op.cancelSent = false;
      if (isCurrent(op)) notice(error.message);
    }
  }
  function showDiagnostics(timings = {}, lane) {
    const labels = { queue: 'Queue', prepare: 'Prepare', cleanup: 'Standard cleanup', lama: 'Damage repair', deblur: 'Motion deblur', colorize: 'Colorization', gfpgan: 'Faces', esrgan: 'Upscaling', generative: 'Generative AI', finishing: 'Finishing', encode: 'Encode', processing: 'Processing', total: 'Total' };
    const text = value => window.LotusI18n?.text(value) || value;
    const parts = Object.entries(labels).filter(([name]) => Number.isFinite(timings?.[name]))
      .map(([name, label]) => `${text(label)}: ${timings[name].toFixed(1)}s`);
    el('restoreTiming').textContent = [lane ? `${text('Lane')}: ${lane}` : '', ...parts].filter(Boolean).join(' · ');
  }
  async function watch(op) {
    let failures = 0;
    while (isCurrent(op) && !op.cancelRequested) {
      let state;
      try {
        state = await request(`${op.base}/jobs/${encodeURIComponent(op.jobId)}`, undefined, 'GET');
        failures = 0;
      } catch (error) {
        if (error.status || ++failures >= 3) throw error;
        await delay(500 * failures);
        continue;
      }
      if (!isCurrent(op) || op.cancelRequested) return null;
      const prefix = op.mode === 'full' ? (op.settings.restoreBackend === 'comfyui' ? (op.settings.restoreAiHighQuality ? 'Preparing saved master' : op.settings.restoreAiModel === 'qwen' ? 'AI upscaling approved preview' : 'Enlarging approved preview') : 'Rendering full-size image') : op.settings.restoreAiHighQuality ? 'Generating high-quality image' : 'Generating preview';
      const optionProgress = op.count > 1 ? `Option ${op.index + 1}/${op.count} · ` : '';
      const generative = op.settings.restoreBackend === 'comfyui';
      // A completed ComfyUI job still needs download, validation and preview
      // loading. Keep progress below completion until those steps succeed.
      const pct = generative ? Math.min(95, Number(state.progress) || 0) : state.progress;
      progress(optionProgress + (state.state === 'queued' ? `Queued (${state.queue_position || 1})` : state.state === 'done' && generative ? (op.mode === 'full' ? 'Preparing final image…' : 'Preparing preview…') : `${prefix}: ${state.status || 'Processing'}`), pct, batchEstimate(op, state.estimate), state.indeterminate);
      showDiagnostics(state.timings, state.lane);
      if (state.state === 'done') return state;
      if (state.state === 'cancelled') {
        // A remote interruption is not a user request to cancel all choices.
        // Explicit Cancel is checked above before interpreting this response.
        if (op.mode === 'preview' && op.count > 1) {
          op.terminal = true;
          throw new Error(window.LotusI18n?.text('AI generation was interrupted.') || 'AI generation was interrupted.');
        }
        op.cancelRequested = true; return null;
      }
      if (state.state === 'error') {
        op.terminal = true;
        throw new Error(state.error || state.status || 'Enhancement failed. Please retry.');
      }
      await delay(700);
    }
    return null;
  }
  async function loadPreview(op, result) {
    const image = el('restoreAfter');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Unable to load enhanced preview.')), 15000);
      image.onload = () => { clearTimeout(timer); resolve(); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Unable to load enhanced preview.')); };
      image.src = `/uploads/${result.preview}`;
    });
    if (!isCurrent(op) || op.cancelRequested) return;
    const previous = preview;
    const retainAiPreview = op.mode === 'full' && op.settings.restoreBackend === 'comfyui' && preview?.jobId === aiPreview?.jobId;
    if (preview && preview.jobId !== op.jobId && preview.jobId !== standardInput?.jobId && !retainAiPreview && !retainedOption(preview.jobId)) {
      void request(`${op.base}/cancel`, { jobId: preview.jobId }).catch(() => {});
    }
    preview = { jobId: op.jobId, file: result.preview, settings: op.settings, key: JSON.stringify(op.settings), outputSize: result.outputSize,
      batchId: op.batchId, batchIndex: op.replacement?.batchIndex ?? op.index, batchCount: op.replacement?.batchCount || op.count };
    if (op.mode === 'preview') {
      if (aiPreview && aiPreview.jobId !== previous?.jobId && aiPreview.jobId !== op.jobId && !retainedOption(aiPreview.jobId)) discardAiPreview();
      aiPreview = op.settings.restoreBackend === 'comfyui' ? { ...preview } : null;
      el('restoreKeepPreview').checked = false;
    }
    window.lastRestorePreview = result.preview;
    el('restoreAfterPlaceholder').hidden = true;
    el('restoreAfterFooter').hidden = false;
    el('restoreAfterRes').textContent = `${image.naturalWidth}×${image.naturalHeight} · Preview`;
    el('restoreAfterOpen').disabled = false;
    el('restoreCompare').disabled = false;
    showDiagnostics(result.timings);
    el('restoreStageLinks').replaceChildren();
    for (const stage of result.stages || []) {
      if (!['lama', 'deblur', 'colorize', 'gfpgan', 'esrgan'].includes(stage)) continue;
      const link = document.createElement('a');
      link.textContent = { lama: 'Damage repair preview', deblur: 'Motion deblur preview', colorize: 'Colorization preview', gfpgan: 'Face restoration preview', esrgan: 'Upscaling preview' }[stage];
      link.dataset.i18nUi = '';
      link.href = `${op.base}/jobs/${encodeURIComponent(op.jobId)}/stages/${stage}`;
      link.setAttribute('download', '');
      el('restoreStageLinks').appendChild(link);
    }
    el('restoreStageHint').hidden = op.settings.restoreBackend === 'comfyui' || !op.settings.restoreSaveStages || !!result.stages?.length;
    previewDirty = false;
    dirty(true);
    if (result.warnings?.length) {
      const warnings = result.warnings.map(message => window.LotusI18n?.text(message) || message).join(' ');
      el('restorePreviewNote').textContent = op.settings.restoreAiHighQuality ? `${el('restorePreviewNote').textContent} ${warnings}` : warnings;
      el('restorePreviewNote').title = el('restorePreviewNote').textContent;
    }
    el('restoreProgressRow').style.visibility = 'hidden';
  }
  async function ensureOriginal(op) {
    if (op.mode !== 'preview' || !op.originalPhoto || !isCurrent(op)) return;
    const image = el('restoreBefore');
    if (memorial.photo !== op.originalPhoto || !image.naturalWidth) {
      memorial.photo = op.originalPhoto;
      await new Promise((resolve, reject) => {
        const clean = () => { clearTimeout(timer); image.removeEventListener('load', loaded); image.removeEventListener('error', broken); };
        const loaded = () => { clean(); resolve(); };
        const broken = () => { clean(); reject(new Error('Unable to load original photo.')); };
        const timer = setTimeout(broken, 15000);
        image.addEventListener('load', loaded); image.addEventListener('error', broken);
        image.src = `/uploads/${encodeURIComponent(op.originalPhoto)}?v=${Date.now()}`;
      });
      if (isCurrent(op) && !op.settings.restoreResizeEnabled) {
        op.settings = Object.freeze({ ...op.settings, targetWidth: String(image.naturalWidth), targetHeight: String(image.naturalHeight) });
      }
    }
  }
  async function run(mode, resume, count = 1, replacement = null) {
    if (!memorial || active) return;
    if (el('restoreBackend').value === 'comfyui' && !generativeAvailable) { notice('Generative AI is unavailable. Please try again when the service is online.'); return; }
    const settings = resume?.settings || (mode === 'preview-save' ? aiPreview?.settings : mode === 'full' ? preview?.settings : values());
    if (!settings) return;
    if (![1, 2, 3, 4, 5].includes(count) || (count > 1 && (mode !== 'preview' || settings.restoreBackend !== 'comfyui'))) return;
    if (mode === 'preview' && !resume && !replacement) clearAiOptions();
    let body;
    try { body = serialize(settings); if (loadedRecipe && mode === 'preview') body.saved_version = loadedRecipe.version; } catch (error) { notice(error.message); return; }
    const op = resume || {
      mode, settings: Object.freeze({ ...settings }), key: key(), session, count, index: 0,
      completedIndices: new Set(), failedIndices: new Map(), optionRetries: 0,
      autoSave: mode === 'preview' && settings.restoreBackend === 'comfyui' && autoSaveInput.checked,
      savedCount: 0,
      batchId: replacement?.batchId || (mode !== 'preview' ? preview?.batchId : null) || key(), replacement,
      seedBase: settings.restoreAiSeed === '' ? window.crypto.getRandomValues(new Uint32Array(1))[0] : Number(settings.restoreAiSeed),
      base: `/api/images/${memorial.id}/restore`, parent: preview?.jobId,
      ...(mode === 'full' && preview?.fullJobId ? { jobId: preview.fullJobId, reviewed: true } : {})
    };
    if (mode === 'preview-save' && !resume) { op.jobId = aiPreview.jobId; op.reviewed = true; }
    op.sequence = ++operationId;
    op.cancelRequested = false;
    op.cancelSent = false;
    if (op.terminal) {
      if (op.jobId) void request(`${op.base}/cancel`, { jobId: op.jobId }).catch(() => {});
      op.jobId = null; op.key = key(); op.terminal = false;
      op.seedBase += op.count;
    }
    active = op;
    failed = null;
    el('restoreRetry').hidden = true;
    busy(true);
    progress(mode === 'preview-save' ? 'Saving preview image…' : mode === 'full' ? 'Rendering full-size image…' : 'Preparing photo…', 0, null, true);
    try {
      for (; op.index < op.count; op.index++) {
        if (!isCurrent(op) || op.cancelRequested) return;
        if (op.completedIndices.has(op.index)) continue;
        if (!op.jobId && op.recoveredJobs?.has(op.index)) {
          op.jobId = op.recoveredJobs.get(op.index); op.recoveredJobs.delete(op.index);
        }
        try {
          if (op.count > 1) progress(`Preparing option ${op.index + 1}/${op.count}…`, 0, null, true);
          if (!op.jobId) {
            op.phase = 'start';
            const result = mode === 'full' ?
              await request(`${op.base}/render`, { jobId: op.parent }) :
              await request(`${op.base}/start`, { ...body, mode: 'preview', request_key: `${op.key}-${op.index}`,
                batch_id: op.batchId, batch_index: op.replacement?.batchIndex ?? op.index, batch_count: op.replacement?.batchCount || op.count,
                batch_reserve: op.count > 1 && op.index < op.count - 1,
                ...(settings.restoreBackend === 'comfyui' ? { ai_seed: op.seedBase + op.index } : {}) });
            op.jobId = result.jobId;
            op.originalPhoto = result.original;
          }
          await ensureOriginal(op);
          if (!isCurrent(op) || op.cancelRequested) { await cancelRemote(op); return; }
          op.phase = 'process';
          if (mode !== 'preview-save' && !await watch(op)) return;
          if (!isCurrent(op) || op.cancelRequested) return;
          if (mode === 'full' || mode === 'preview-save') {
            if (settings.restoreBackend === 'comfyui' && !op.reviewed) {
              op.phase = 'finalize';
              const result = await request(`${op.base}/finalize`, { jobId: op.jobId });
              if (!isCurrent(op) || op.cancelRequested) return;
              await loadPreview(op, result);
              if (!isCurrent(op) || op.cancelRequested) return;
              preview.fullJobId = op.jobId;
              if (aiPreview) aiPreview.full = { ...preview };
              const choice = aiOptions.find(option => option.jobId === op.parent);
              if (choice) choice.full = { ...preview };
              el('restoreAfterRes').textContent = `${el('restoreAfter').naturalWidth}×${el('restoreAfter').naturalHeight} · ${window.LotusI18n?.text('Ready to apply') || 'Ready to apply'}`;
              dirty(true);
              op.reviewed = true;
            }
            op.phase = 'commit';
            busy(true);
            progress(mode === 'preview-save' ? 'Saving preview image…' : 'Saving full-size image…', 100);
            const saved = await request(`${op.base}/commit`, { jobId: op.jobId, ...(mode === 'preview-save' ? { keep_preview: true } : {}) });
            if (!isCurrent(op)) return;
            markResultSaved(op, saved);
            active = null;
            el('restoreProgressRow').style.visibility = 'hidden';
            busy(false);
            notice('Restore applied successfully', 'success');
            await window.refreshRestorationImages().catch(() => {});
          } else {
            op.phase = 'finalize';
            const result = await request(`${op.base}/finalize`, { jobId: op.jobId });
            if (!isCurrent(op) || op.cancelRequested) return;
            await loadPreview(op, result);
            if (!isCurrent(op) || op.cancelRequested) return;
            if (op.autoSave) {
              await saveAiResultAutomatically(op);
              if (!isCurrent(op) || op.cancelRequested) return;
            }
            if (op.replacement) {
              const index = aiOptions.findIndex(option => option.jobId === op.replacement.jobId);
              if (index >= 0) aiOptions[index] = { ...preview };
              try { sessionStorage.setItem(`lotus.restore.selection.${memorial.id}`, preview.jobId); } catch (_) { }
              const old = op.replacement;
              for (const jobId of [old.jobId, old.full?.jobId].filter(Boolean)) void request(`${op.base}/cancel`, { jobId }).catch(() => {});
              renderAiOptions();
            } else if (op.count > 1) {
              if (!aiOptions.some(option => option.jobId === preview.jobId)) aiOptions.push({ ...preview });
              renderAiOptions();
              if (op.index < op.count - 1) { op.jobId = null; op.cancelSent = false; }
            }
            op.completedIndices.add(op.index);
            op.failedIndices.delete(op.index);
            op.optionRetries = 0;
            if (op.autoSave) op.jobId = null;
          }
        } catch (error) {
          if (!isCurrent(op) || op.cancelRequested) return;
          // Keep the generated result and full-size job for an idempotent save retry.
          if (op.autoSaveJobId || op.autoSavePending) throw error;
          const rejected = op.terminal || (error.status === 422 && op.phase === 'finalize') || (error.status === 404 && op.phase !== 'start');
          const transient = !error.status || error.status === 408 || error.status === 429 || error.status >= 500;
          if (mode !== 'preview' || op.count === 1 || (!rejected && !transient)) throw error;
          if (rejected) {
            await cancelRemote(op);
            op.jobId = null; op.key = key(); op.seedBase += op.count;
            op.terminal = false; op.cancelSent = false;
          }
          if (op.optionRetries < 1) {
            op.optionRetries++;
            const retryTemplate = 'Retrying option {option}/{total}…';
            progress((window.LotusI18n?.text(retryTemplate) || retryTemplate).replace('{option}', op.index + 1).replace('{total}', op.count), 0, null, true);
            await delay(1000);
            op.index--;
            continue;
          }
          // If submission responses were lost, the request key is the only
          // handle to an accepted job. Preserve it for Retry rather than
          // abandoning an unknown job and submitting another choice blindly.
          if (transient && op.phase === 'start' && !op.jobId) throw error;
          // A failed choice must not stop later choices or hide valid results.
          // Cancel only this job before moving on; Retry revisits missing slots.
          op.failedIndices.set(op.index, error.message);
          await cancelRemote(op);
          op.jobId = null; op.key = key(); op.seedBase += op.count;
          op.terminal = false; op.cancelSent = false; op.optionRetries = 0;
        }
      }
      if (op.failedIndices.size) {
        failed = op;
        op.index = Math.min(...op.failedIndices.keys());
        op.jobId = null; op.key = key(); op.cancelSent = false;
        el('restoreRetry').hidden = false;
        const summaryTemplate = 'Generated {completed} of {total} images. Retry to generate the missing images.';
        const summary = (window.LotusI18n?.text(summaryTemplate) || summaryTemplate).replace('{completed}', op.completedIndices.size).replace('{total}', op.count);
        progress(summary, op.completedIndices.size / op.count * 100);
        notice(`${summary} ${op.failedIndices.values().next().value}`);
      } else if (op.autoSave && isCurrent(op) && !op.cancelRequested) {
        active = null;
        dirty(true);
        notice(`Automatically saved ${op.savedCount} AI image${op.savedCount === 1 ? '' : 's'}.`, 'success');
      }
    } catch (error) {
      if (isCurrent(op) && !op.cancelRequested) {
        if (mode === 'preview' && !op.autoSavePending && (error.status === 404 || (error.status === 422 && op.phase === 'finalize'))) op.terminal = true;
        failed = op;
        if (mode === 'preview' && !op.completedIndices.size && !op.replacement) el('applyRestoreBtn').style.visibility = 'hidden';
        el('restoreRetry').hidden = false;
        if (error.status === 404 && mode !== 'preview') {
          preview = null; failed = null;
          discardAiPreview(); el('restoreKeepPreviewControl').hidden = true;
          el('restoreRetry').hidden = true;
          el('applyRestoreBtn').style.visibility = 'hidden';
        }
        progress(error.message);
        notice(error.message);
      }
    } finally {
      if (active === op) active = null;
      if (isCurrent(op)) {
        busy(false);
        if (op.cancelRequested) progress(op.savedCount ? `Cancelled. ${op.savedCount} AI images already saved.` : 'Cancelled. Your photo was not changed.');
      }
    }
  }
  function markResultSaved(op, saved = {}, final = {}) {
    if (!preview) return;
    const sourceJob = op.mode === 'preview' ? preview.jobId : op.parent || aiPreview?.jobId;
    preview.saved = true;
    preview.file = saved.photo || final.preview || preview.file;
    preview.outputSize = final.outputSize || preview.outputSize;
    preview.fullJobId = op.jobId;
    if (aiPreview && (aiPreview.jobId === sourceJob || aiPreview.jobId === preview.jobId)) {
      aiPreview.saved = true; aiPreview.full = { ...preview };
    }
    for (const option of aiOptions) {
      if (option.jobId === sourceJob || option.jobId === preview.jobId || option.full?.jobId === op.jobId) {
        option.saved = true; option.full = { ...preview };
      }
    }
    el('restoreAfter').src = `/uploads/${preview.file}`;
    window.lastRestorePreview = preview.file;
    const size = preview.outputSize || [el('restoreAfter').naturalWidth, el('restoreAfter').naturalHeight];
    el('restoreAfterRes').textContent = `${size.join('×')} · ${window.LotusI18n?.text('Saved') || 'Saved'}`;
    dirty(true); renderAiOptions();
  }
  async function saveAiResultAutomatically(op) {
    const previewJobId = op.jobId;
    op.autoSavePending = true;
    try {
      if (!op.autoSaveJobId) {
        op.phase = 'render';
        const rendered = await request(`${op.base}/render`, { jobId: previewJobId });
        op.autoSaveJobId = rendered.jobId;
      }
      op.jobId = op.autoSaveJobId;
      if (!isCurrent(op) || op.cancelRequested) { await cancelRemote(op); return; }
      op.phase = 'process';
      if (!await watch(op) || !isCurrent(op) || op.cancelRequested) return;
      op.phase = 'finalize';
      const final = await request(`${op.base}/finalize`, { jobId: op.jobId });
      if (!isCurrent(op) || op.cancelRequested) return;
      op.phase = 'commit';
      busy(true);
      progress(`Automatically saving image ${op.index + 1}/${op.count}…`, 100);
      const saved = await request(`${op.base}/commit`, { jobId: op.jobId });
      if (!isCurrent(op)) return;
      markResultSaved(op, saved, final);
      op.savedCount++;
      op.autoSaveJobId = null;
      op.autoSavePending = false;
      op.phase = 'saved';
      await window.refreshRestorationImages().catch(() => {});
    } finally {
      op.jobId = previewJobId;
    }
  }
  async function cancel() {
    const op = active;
    if (!op || op.phase === 'commit') return;
    op.cancelRequested = true;
    endCompare();
    stopMaskEditing();
    progress('Cancelling after the current step…');
    el('restoreCancel').disabled = true;
    await cancelRemote(op);
    if (active === op && isCurrent(op)) {
      active = null; busy(false); progress(op.savedCount ? `Cancelled. ${op.savedCount} AI images already saved.` : 'Cancelled. Your photo was not changed.');
    }
  }
  function restoreOriginal() {
    if (!memorial || active?.phase === 'commit') return;
    if (active) { active.cancelRequested = true; void cancelRemote(active); }
    if (failed) void cancelRemote(failed);
    if (preview) void request(`/api/images/${memorial.id}/restore/cancel`, { jobId: preview.jobId }).catch(() => {});
    session += 1; operationId += 1;
    active = null; failed = null; preview = null; previewDirty = true;
    endCompare(); reset(); renderPresets();
    el('restoreAfter').removeAttribute('src'); el('restoreAfter').onload = null; el('restoreAfter').onerror = null;
    el('restoreAfterPlaceholder').hidden = false; el('restoreAfterFooter').hidden = true;
    el('restoreAfterOpen').disabled = true; el('restoreCompare').disabled = true;
    el('restoreCompareImage').hidden = true;
    el('applyRestoreBtn').style.visibility = 'hidden'; el('restoreProgressRow').style.visibility = 'hidden';
    el('restoreTiming').textContent = ''; el('restoreEstimate').textContent = '';
    el('restoreScratchSensitivity').value = 50; el('restoreScratchSensitivityValue').textContent = '50%';
    el('restoreSuggestMask').disabled = false;
    window.lastRestorePreview = null;
    const image = el('restoreBefore'), token = session;
    if(!memorial.id){
      image.onload=null;image.onerror=null;image.removeAttribute('src');
      el('restoreCompareImage').removeAttribute('src');el('restoreBeforeRes').textContent='';
      sourceSelect.replaceChildren(new Option('No photo selected',''));
      el('restoreAvailabilityStatus').textContent='Upload a photo to begin.';
      clearMask();busy(false);sourceSelect.disabled=true;
      el('restoreUploadPhoto').focus();schedulePreviewFit();return;
    }
    image.onload = () => {
      if (token !== session) return;
      el('restoreBeforeRes').textContent = `${image.naturalWidth}×${image.naturalHeight}`;
      el('restoreCompareImage').src = image.src; initializeMask(image); resize(false); busy(Boolean(active)); schedulePreviewFit();
    };
    image.onerror = () => { if (token === session) notice('Unable to load original photo.'); };
    busy(false); schedulePreviewFit();
  }
  el('restoreDiscard').addEventListener('click', restoreOriginal);
  function close(discardAI = false) {
    if(uploadingPhoto)return;
    if (photoDialog.open) photoDialog.close();
    closeFullComparison();
    if (active?.phase === 'commit') return;
    const preserveAI = !discardAI && (active?.settings.restoreBackend === 'comfyui' || aiPreview || aiOptions.length);
    if (active) { active.cancelRequested = true; active.detached = !!preserveAI; void cancelRemote(active); }
    if (failed) { failed.detached = !!preserveAI; void cancelRemote(failed); }
    if (preview && !preserveAI) {
      const base = `/api/images/${memorial.id}/restore`;
      void request(`${base}/cancel`, { jobId: preview.jobId }).catch(() => {});
    }
    if (preserveAI) standardInput = null; else clearStandardInput();
    clearAiOptions(!preserveAI);
    if (preserveAI) aiPreview = null; else discardAiPreview();
    clearInterval(availabilityTimer); availabilityTimer = null;
    endCompare();
    session += 1;
    clearMask();
    memorial = null; active = null; failed = null; preview = null;
    modal.style.display = 'none';
    if (pageOverflow !== undefined) {
      document.body.style.overflow = pageOverflow;
      pageOverflow = undefined;
    }
    window.lastRestorePreview = null;
    if (returnFocus?.isConnected) returnFocus.focus();
  }
  function open(item, selectedSource) {
    if(uploadingPhoto)return;
    item=item||{id:null,photo:'',uploadedPhoto:'',original_name:'',versions:[]};
    modal.classList.toggle('rm-editor-empty',!item.id);
    const emptyOriginal=el('restoreOriginalPlaceholder');if(emptyOriginal)emptyOriginal.hidden=!!item.id;
    noticeElement.hidden = true;
    if (active?.phase === 'commit') return;
    if (memorial) close();
    returnFocus = document.activeElement;
    pageOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    memorial = { ...item, uploadedPhoto: item.uploadedPhoto || item.photo };
    memorial.photo = selectedSource || memorial.uploadedPhoto;
    sourceSelect.replaceChildren(new Option('Uploaded (v1)', memorial.uploadedPhoto));
    const sources = new Set([memorial.uploadedPhoto]);
    for (const version of [...(item.versions || [])].sort((a, b) => Number(a.version_num) - Number(b.version_num))) {
      const photo = String(version.file_path || '').split('/').pop();
      if (!photo || sources.has(photo)) continue;
      sources.add(photo);
      sourceSelect.add(new Option(`Version ${version.version_num}`, photo));
    }
    sourceSelect.value = memorial.photo;
    populateSavedVersions();
    recoverableSession = null; recoveryChecked = false; el('restoreSessionRecovery').hidden = true;
    generativeAvailable = false;
    el('restoreAvailabilityStatus').textContent = 'Checking Generative AI availability…';

    session += 1;
    failed = null; preview = null; active = null; previewDirty = true;
    modal.style.display = 'flex';
    el('restoreAfter').removeAttribute('src');
    el('restoreAfterPlaceholder').hidden = false;
    el('restoreAfterFooter').hidden = true;
    el('restoreAfterOpen').disabled = true;
    el('restoreCompare').disabled = true;
    el('restoreRetry').hidden = true;
    el('restoreProgressRow').style.visibility = 'hidden';
    el('restorePresetEditor').hidden = true;
    el('applyRestoreBtn').style.visibility = 'hidden';
    reset(); renderPresets();
    setEnhancementMode(enhancementMode, false);
    el('restoreScratchSensitivity').value = 50; el('restoreScratchSensitivityValue').textContent = '50%';
    el('restoreStageLinks').replaceChildren();
    el('restoreStageHint').hidden = true;
    el('restoreTiming').textContent = '';
    el('restoreEstimate').textContent = '';
    const image = el('restoreBefore'), token = session;
    if(!memorial.id){
      image.onload=null;image.onerror=null;image.removeAttribute('src');
      el('restoreCompareImage').removeAttribute('src');el('restoreBeforeRes').textContent='';
      sourceSelect.replaceChildren(new Option('No photo selected',''));
      el('restoreAvailabilityStatus').textContent='Upload a photo to begin.';
      clearMask();busy(false);sourceSelect.disabled=true;
      el('restoreUploadPhoto').focus();schedulePreviewFit();return;
    }
    image.onload = () => {
      if (token !== session) return;
      el('restoreBeforeRes').textContent = `${image.naturalWidth}×${image.naturalHeight}`;
      el('restoreCompareImage').src = image.src;
      initializeMask(image);
      resize(false); busy(Boolean(active));
    };
    image.onerror = () => { if (token === session) notice('Unable to load original photo.'); };
    image.removeAttribute('src');
    image.src = `/uploads/${encodeURIComponent(memorial.photo)}`;
    busy(false);
    el('restoreClose').focus();
    schedulePreviewFit();
    void refreshAvailability();
    availabilityTimer = setInterval(refreshAvailability, 15000);
  }
  function refreshCompareControl() {
    const button = el('restoreCompare');
    const label = button.querySelector('.rm-compare-label');
    const vi = document.documentElement.lang === 'vi';
    const text = comparing ? (vi ? 'Xem ảnh nâng cấp' : 'Show enhanced') : (vi ? 'Xem ảnh gốc' : 'Show original');
    if (label) label.textContent = text;
    button.setAttribute('aria-pressed', String(comparing));
    button.setAttribute('aria-label', text);
    button.title = text;
    button.dataset.tooltip = text;
    previewHint.textContent = comparing ? (vi ? 'Đang xem ảnh gốc' : 'Showing original') : '';
  }
  function beginCompare() {
    if (!preview || el('restoreCompare').disabled) return;
    comparing = true;
    modal.classList.add('rm-comparing');
    el('restoreCompareImage').hidden = false;
    el('restoreCompareStatus').textContent = window.LotusI18n?.text('Showing original') || 'Showing original';
    refreshCompareControl();
  }
  function endCompare() {
    modal.classList.remove('rm-comparing');
    comparing = false;
    el('restoreCompareImage').hidden = true;
    el('restoreCompareStatus').textContent = '';
    refreshCompareControl();
  }
  const compare = el('restoreCompare');
  compare.addEventListener('click', () => comparing ? endCompare() : beginCompare());
  compare.addEventListener('keydown', event => {
    if (event.key === 'Escape' && comparing) { event.preventDefault(); event.stopPropagation(); endCompare(); }
  });
  window.addEventListener('blur', endCompare);

  function validPreset(item) {
    return item && typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 48 &&
      item.settings && Object.keys(item.settings).every(id => id in defaults) &&
      Object.entries(defaults).every(([id, fallback]) => !(id in item.settings) ? true : typeof fallback === 'boolean' ?
        typeof item.settings[id] === 'boolean' :
        id === 'restoreBackend' ? ['jetson', 'comfyui'].includes(item.settings[id]) :
        id === 'restoreAction' ? ['restore','restore_color','color_only'].includes(item.settings[id]) :
        id === 'restoreAiColorMode' ? ['original', 'color', 'monochrome'].includes(item.settings[id]) :
        id === 'restoreAiEthnicGroup' ? ['original', 'Vietnamese', 'Chinese', 'Asian', 'Caucasian', 'African'].includes(item.settings[id]) :
        id === 'restoreProfileMode' ? ['off', 'override'].includes(item.settings[id]) :
        id === 'restoreProfileGender' ? ['', 'Male', 'Female', 'Other'].includes(item.settings[id]) :
        id === 'restoreProfileBirthPlace' ? typeof item.settings[id] === 'string' && item.settings[id].length <= 255 :
        id === 'restoreProfileAppearance' ? typeof item.settings[id] === 'string' && item.settings[id].length <= 1000 :
        id === 'restoreProfileAge' ? item.settings[id] === '' || (Number.isInteger(Number(item.settings[id])) && Number(item.settings[id]) >= 0 && Number(item.settings[id]) <= 130) :
        id === 'restoreAiAspectRatio' ? ['original','1:1','4:5','3:4','2:3','4:3','3:2','16:9','9:16'].includes(item.settings[id]) :
        id === 'restoreAiSeed' ? item.settings[id] === '' || (Number.isSafeInteger(Number(item.settings[id])) && Number(item.settings[id]) >= 0) :
        id === 'restoreAiWorkflowPreset' ? ['current', 'lotus'].includes(item.settings[id]) :
        id === 'restoreAiModel' ? ['klein', 'qwen'].includes(item.settings[id]) :
        ['restoreAiPrompt', 'restoreAiNegativePrompt'].includes(id) ? typeof item.settings[id] === 'string' && item.settings[id].length <= 2000 :
        id === 'restoreRegionPrompt' ? typeof item.settings[id] === 'string' && item.settings[id].length <= 2000 :
        id === 'restorePeople' ? typeof item.settings[id] === 'string' && item.settings[id].length < 16000 :
        id === 'restoreAiOutputSize' ? ['1024', '1536'].includes(String(item.settings[id])) :
        id === 'restoreFormat' ? ['jpg', 'png'].includes(item.settings[id]) :
        id === 'restorePostFilter' ? ['none', 'unsharp', 'bilateral'].includes(item.settings[id]) :
        (item.settings[id] === '' && id === 'targetHeight') || Number.isFinite(Number(item.settings[id])));
  }
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    let migrated = false;
    presets = stored.map(preset => {
      if (!preset?.settings) return preset;
      const settings = { ...preset.settings };
      for (const retired of ['restoreAiPreserveFace', 'restoreAiFaceCleanup', 'restoreAiTask']) {
        if (retired in settings) { delete settings[retired]; migrated = true; }
      }
      if (!['basic','advanced'].includes(preset.mode)) { migrated = true; return { ...preset, mode:'advanced', settings }; }
      return { ...preset, settings };
    }).filter(validPreset).slice(0, 48);
    if (migrated) { try { localStorage.setItem(storageKey, JSON.stringify(presets)); } catch (_) { } }
  }
  catch (_) { presets = []; }
  function renderPresets() {
    const selected = el('restorePreset').value;
    el('restorePreset').replaceChildren();
    const empty = document.createElement('option'); empty.value = ''; empty.textContent = 'Choose a saved preset'; empty.dataset.i18nUi = '';
    el('restorePreset').appendChild(empty);
    for (const preset of presets.filter(belongsToContext)) {

      const option = document.createElement('option'); option.value = preset.name; option.textContent = preset.name; option.translate = false;
      el('restorePreset').appendChild(option);
    }
    el('restorePreset').value = presets.some(preset => belongsToContext(preset) && preset.name === selected) ? selected : '';
    el('restoreDeletePreset').disabled = !el('restorePreset').value;
    renderPresetManager();
  }
  function renderPresetManager() {
    let manager = el('restorePresetManager');
    if (!manager) {
      manager = document.createElement('details'); manager.id = 'restorePresetManager';
      manager.className = 'rm-preset-manager';
      modal.querySelector('.rm-presets').append(manager);
    }
    const opened = manager.open;
    manager.replaceChildren();
    const summary = document.createElement('summary'); summary.textContent = 'Manage saved presets'; manager.append(summary);
    const help = document.createElement('p'); help.className = 'rm-help'; help.textContent = `Manage ${enhancementMode === 'basic' ? 'Basic' : 'Advanced'} presets saved in this browser. Removing a preset does not delete photos.`; manager.append(help);
    const items = presets.filter(belongsToContext);
    if (!items.length) { const empty = document.createElement('p'); empty.className = 'rm-help'; empty.textContent = 'No saved presets yet.'; manager.append(empty); }
    for (const preset of items) {
      const row = document.createElement('div'); row.className = 'rm-preset-manager-row';
      const input = document.createElement('input'); input.value = preset.name; input.maxLength = 48; input.setAttribute('aria-label', `Name for preset ${preset.name}`);
      const rename = document.createElement('button'); rename.type = 'button'; rename.className = 'btn'; rename.textContent = 'Rename';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn'; remove.textContent = 'Remove';
      rename.onclick = () => {
        const name = input.value.trim();
        if (!name) { input.focus(); return; }
        if (name !== preset.name && presets.some(item => belongsToContext(item) && item.name === name)) { notice('A preset already uses that name. Choose another name.'); return; }
        const next = presets.map(item => item === preset ? { ...item, name } : item);
        try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch (_) { notice('Could not save presets in this browser.'); return; }
        const selected = el('restorePreset').value === preset.name; presets = next; renderPresets();
        if (selected) { el('restorePreset').value = name; el('restoreDeletePreset').disabled = false; }
        notice('Preset renamed.', 'success');
      };
      input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); rename.click(); } };
      remove.onclick = () => {
        const next = presets.filter(item => item !== preset);
        try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch (_) { notice('Could not save presets in this browser.'); return; }
        presets = next; renderPresets(); notice('Preset removed. Photos are unchanged.', 'success');
      };
      row.append(input, rename, remove); manager.append(row);
    }
    manager.open = opened;
  }
  function savePreset() {
    const name = el('restorePresetName').value.trim().slice(0, 48);
    if (!name) { el('restorePresetName').focus(); return; }
    const next = presets.filter(preset => !belongsToContext(preset) || preset.name !== name);
    if (next.filter(item => belongsToContext(item)).length >= 12) { notice('You can save up to 12 presets.'); return; }
    const { repairMask, standardInputJob, ...presetSettings } = values();
    presetSettings.restoreRepair = false;
    next.push({ name: name.slice(0, 48), mode: enhancementMode, settings: presetSettings });
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch (_) { notice('Could not save presets in this browser.'); return; }
    presets = next; renderPresets(); el('restorePreset').value = name.slice(0, 48);
    el('restoreDeletePreset').disabled = false; el('restorePresetEditor').hidden = true;
    notice('Preset saved in this browser.', 'success');
  }
  el('restorePreset').addEventListener('change', () => {
    const preset = presets.find(item => belongsToContext(item) && item.name === el('restorePreset').value);
    if (preset) { clearStandardInput(); setValues(preset.settings); el('restoreStartingPreset').value = ''; dirty(); }
    el('restoreDeletePreset').disabled = !preset;
  });
  el('restoreStartingPreset').addEventListener('change', () => {
    const settings = startingPresets[el('restoreStartingPreset').value];
    if (settings) { setValues({ ...values(), ...settings }); dirty(); }
  });
  el('restoreSavePreset').addEventListener('click', () => {
    el('restorePresetEditor').hidden = false;
    el('restorePresetName').value = el('restorePreset').value;
    el('restorePresetName').focus();
  });
  el('restoreConfirmPreset').addEventListener('click', savePreset);
  el('restorePresetName').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); savePreset(); } });
  el('restoreCancelPreset').addEventListener('click', () => { el('restorePresetEditor').hidden = true; el('restoreSavePreset').focus(); });
  el('restoreDeletePreset').addEventListener('click', () => {
    const next = presets.filter(preset => !belongsToContext(preset) || preset.name !== el('restorePreset').value);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch (_) { notice('Could not save presets in this browser.'); return; }
    presets = next; renderPresets();
  });
  function changedSetting(event) {
    if (!(event.target.id in defaults)) return;
    if (event.target.id === 'restoreColorStrength') return;
    if (event.target.id === 'restoreColorize') el('restoreAction').value = el('restoreColorize').checked ? 'restore_color' : 'restore';
    if (event.target.id === 'restoreAction') el('restoreColorize').checked = el('restoreAction').value !== 'restore';
    if (event.target.id === 'restoreBackend') {
      const nextBackend = el('restoreBackend').value;
      if (nextBackend !== activeBackend) {
        modeDrafts[modeContextKey(enhancementMode, activeBackend)] = { ...values(), restoreBackend:activeBackend };
        enhancementMode = engineModes[nextBackend];
        setValues({ ...(modeDrafts[modeContextKey(enhancementMode,nextBackend)] || defaults), restoreBackend:nextBackend });
        activeBackend = nextBackend;
        setEnhancementMode(enhancementMode, false);
        clearStandardInput(); el('restorePreset').value = ''; el('restorePresetEditor').hidden = true; renderPresets();
      }
    }
    el('restoreStartingPreset').value = '';
    dirty();
  }
  el('restoreSettings').addEventListener('input', changedSetting);
  el('restoreSettings').addEventListener('change', changedSetting);
  el('restoreColorStrength').addEventListener('input', () => {
    el('restoreColorStrengthValue').textContent = `${el('restoreColorStrength').value}%`;
    if (preview) { previewDirty = true; el('applyRestoreBtn').style.visibility = 'hidden'; }
  });
  el('restoreColorStrength').addEventListener('change', async () => {
    if (!preview || active || !memorial) return;
    const op = { mode:'preview', settings:Object.freeze({...values()}), session, sequence:++operationId, base:`/api/images/${memorial.id}/restore`, count:1, index:0 };
    const prior = aiPreview?.jobId || preview.jobId;
    active = op; busy(true);
    try {
      const result = await request(`/api/images/${memorial.id}/restore/color-strength`, {jobId:prior,color_strength:Number(el('restoreColorStrength').value)/100});
      op.jobId = result.jobId; await loadPreview(op,result);
      if (op.settings.restoreBackend === 'comfyui') aiPreview = {...preview};
    } catch (error) { notice(error.message); }
    finally { if (active === op) { active = null; busy(false); } }
  });
  function clearStandardInput() {
    if (standardInput && memorial) {
      void request(`/api/images/${memorial.id}/restore/cancel`, { jobId: standardInput.jobId }).catch(() => {});
    }
    standardInput = null;
  }
  function discardAiPreview() {
    if (aiPreview && memorial && !retainedOption(aiPreview.jobId)) {
      void request(`/api/images/${memorial.id}/restore/cancel`, { jobId: aiPreview.jobId }).catch(() => {});
    }
    aiPreview = null;
  }
  el('restoreKeepPreview').addEventListener('change', () => {
    if (active || !aiPreview || previewDirty || aiPreview.key !== settingsKey()) return;
    const selected = el('restoreKeepPreview').checked ? aiPreview : preview;
    el('restoreAfter').src = `/uploads/${selected.file}`;
    window.lastRestorePreview = selected.file;
    const size = selected.outputSize || [];
    el('restoreAfterRes').textContent = `${size.join('×')} · ${window.LotusI18n?.text(selected.saved ? 'Saved' : selected.fullJobId ? 'Ready to apply' : 'Preview') || (selected.saved ? 'Saved' : selected.fullJobId ? 'Ready to apply' : 'Preview')}`;
    dirty(true); busy(false); schedulePreviewFit();
  });
  el('restoreUseStandardInput').addEventListener('click', () => {
    if (!generativeAvailable || active || previewDirty || !preview || preview.key !== settingsKey() || el('restoreBackend').value !== 'jetson') return;
    standardInput = { jobId: preview.jobId };
    el('restoreBackend').value = 'comfyui';
    dirty();
    el('restoreAiPrompt').focus();
  });
  el('restoreUseOriginalInput').addEventListener('click', () => {
    if (active) return;
    clearStandardInput(); dirty();
  });
  el('restoreRegenerateChoice').addEventListener('click', () => {
    if (!active && aiPreview && !previewDirty) void run('preview', null, 1, { ...aiPreview });
  });
  let fullViewToken = 0, fullViewReturnFocus = null, actualPixels = false, syncingFullView = false;
  function sizeFullComparison() {
    if (el('restoreFullView').hidden || !el('restoreFullAfter').naturalWidth) return;
    const ratio = el('restoreFullAfter').naturalWidth / el('restoreFullAfter').naturalHeight;
    const width = actualPixels ? el('restoreFullAfter').naturalWidth : Math.max(1, Math.min(el('restoreFullBeforePane').clientWidth, el('restoreFullAfterPane').clientWidth,
      el('restoreFullBeforePane').clientHeight * ratio, el('restoreFullAfterPane').clientHeight * ratio));
    for (const id of ['restoreFullBefore', 'restoreFullAfter']) el(id).style.width = `${width}px`;
    el('restoreFullFit').setAttribute('aria-pressed', String(!actualPixels));
    el('restoreFullActual').setAttribute('aria-pressed', String(actualPixels));
    el('restoreFullStatus').textContent = `${el('restoreFullAfter').naturalWidth}×${el('restoreFullAfter').naturalHeight} · ${actualPixels ? '100%' : (window.LotusI18n?.text('Fit') || 'Fit')}`;
  }
  function closeFullComparison() {
    fullViewToken++;
    el('restoreFullView').hidden = true;
    modal.querySelector('.modal-content').removeAttribute('aria-hidden');
    for (const id of ['restoreFullBefore', 'restoreFullAfter']) el(id).removeAttribute('src');
    if (fullViewReturnFocus?.isConnected && modal.style.display !== 'none') fullViewReturnFocus.focus();
    fullViewReturnFocus = null;
  }
  el('restoreFullCompare').addEventListener('click', async () => {
    if (!preview || active || previewDirty || !memorial) return;
    const token = ++fullViewToken;
    fullViewReturnFocus = document.activeElement;
    el('restoreFullView').hidden = false; actualPixels = false;
    modal.querySelector('.modal-content').setAttribute('aria-hidden', 'true');
    el('restoreFullStatus').textContent = window.LotusI18n?.text('Loading…') || 'Loading…';
    el('restoreFullClose').focus();
    const full = `/api/images/${memorial.id}/restore/jobs/${encodeURIComponent(preview.fullJobId || preview.jobId)}/master`;
    try {
      await Promise.all([['restoreFullBefore', `/uploads/${encodeURIComponent(memorial.photo)}`], ['restoreFullAfter', full]].map(([id, src]) => new Promise((resolve, reject) => {
        const image = el(id), timer = setTimeout(() => reject(new Error('Unable to load full-resolution comparison.')), 30000);
        image.onload = () => { clearTimeout(timer); resolve(); };
        image.onerror = () => { clearTimeout(timer); reject(new Error('Unable to load full-resolution comparison.')); };
        image.src = src;
      })));
      if (token === fullViewToken) sizeFullComparison();
    } catch (error) { if (token === fullViewToken) { closeFullComparison(); notice(error.message); } }
  });
  el('restoreFullFit').addEventListener('click', () => { actualPixels = false; sizeFullComparison(); });
  el('restoreFullActual').addEventListener('click', () => { actualPixels = true; sizeFullComparison(); });
  el('restoreFullClose').addEventListener('click', closeFullComparison);
  window.addEventListener('resize', sizeFullComparison);
  el('restoreFullView').addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); closeFullComparison(); }
    if (event.key === 'Tab') {
      const items = [...el('restoreFullView').querySelectorAll('button, [tabindex="0"]')];
      const index = items.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && index === items.length - 1) { event.preventDefault(); items[0].focus(); }
    }
  });
  for (const [id, otherId] of [['restoreFullBeforePane', 'restoreFullAfterPane'], ['restoreFullAfterPane', 'restoreFullBeforePane']]) {
    const pane = el(id), other = el(otherId);
    pane.addEventListener('scroll', () => {
      if (syncingFullView) return;
      syncingFullView = true;
      other.scrollLeft = pane.scrollLeft / Math.max(1, pane.scrollWidth - pane.clientWidth) * Math.max(0, other.scrollWidth - other.clientWidth);
      other.scrollTop = pane.scrollTop / Math.max(1, pane.scrollHeight - pane.clientHeight) * Math.max(0, other.scrollHeight - other.clientHeight);
      requestAnimationFrame(() => { syncingFullView = false; });
    });
    let drag = null;
    pane.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, left: pane.scrollLeft, top: pane.scrollTop };
      pane.setPointerCapture?.(event.pointerId); event.preventDefault();
    });
    pane.addEventListener('pointermove', event => {
      if (drag) { pane.scrollLeft = drag.left + drag.x - event.clientX; pane.scrollTop = drag.top + drag.y - event.clientY; }
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) pane.addEventListener(event, () => { drag = null; });
  }
  async function findRecoverableSession(token) {
    recoveryChecked = true;
    try {
      const result = await request(`/api/images/${memorial.id}/restore/session`, undefined, 'GET');
      if (token !== session || active || preview || !memorial) return;
      const saved = result.session;
      if (!saved) { recoveryChecked = false; return; }
      if (saved.settings?.backend !== 'comfyui') return;
      if (!Array.isArray(saved.choices) || ![1, 2, 3, 4, 5].includes(saved.count)) return;
      const usable=saved.choices.filter(choice=>typeof choice.preview==='string'&&choice.preview);
      if(!usable.length)return;
      el('restoreRecoveryCount').textContent=document.documentElement.lang==='vi'?`${usable.length} ảnh`:`${usable.length} preview${usable.length===1?'':'s'}`;
      recoverableSession = saved; el('restoreSessionRecovery').hidden = false;
    } catch (_) { if (token === session) recoveryChecked = false; }
  }
  el('restoreDiscardSession').addEventListener('click', async () => {
    const saved = recoverableSession;
    recoverableSession = null; el('restoreSessionRecovery').hidden = true;
    modal.querySelector('.rm-recovery-menu').open=false;
    if (saved && memorial) await Promise.allSettled(saved.choices.map(choice => request(`/api/images/${memorial.id}/restore/cancel`, { jobId: choice.jobId })));
  });
  function savedControlValues(s) {
    return { ...defaults, restoreBackend: s.backend || 'jetson', restoreAiWorkflowPreset: ['current','lotus'].includes(s.ai_workflow_preset) ? s.ai_workflow_preset : 'current', restoreAiModel: s.ai_model || 'klein',
      restoreAction:s.action || 'restore', restoreColorStrength:String(Math.round((s.color_strength ?? 1)*100)),
      restoreRegionPrompt:s.region_prompt||'', restoreRepair:!!s.generative_mask, restoreFeather: Math.round((s.repair_feather || 0) * 1024),
      restorePeople:JSON.stringify(s.people||[]),
      restoreAiColorMode: s.ai_color_mode || 'original', restoreAiEthnicGroup: s.ai_ethnic_group || 'original', restoreAiWarmth: String(s.ai_warmth || 0), restoreAiReduceWrinkles: s.ai_reduce_wrinkles !== false, restoreProfileMode: s.ai_profile?.mode || 'off', restoreProfileGender: s.ai_profile?.gender || '', restoreProfileAge: s.ai_profile?.age ?? '', restoreProfileBirthPlace: s.ai_profile?.birthPlace || '', restoreProfileAppearance: s.ai_profile?.appearance || '', restoreAiAllowComposition: !!s.ai_allow_composition, restoreAiAspectRatio: s.ai_aspect_ratio || 'original', restoreAiSeed: String(s.ai_seed ?? ''), restoreAiNegativePrompt: s.ai_negative_prompt || '', restoreAiUseGuidance: s.ai_use_guidance !== false, restoreAiPrompt: s.ai_prompt || '', restoreAiOutputSize: String(s.ai_output_size || 1536), restoreAiHighQuality: s.ai_quality === 'high' };
  }
  el('restoreResumeSession').addEventListener('click', async () => {
    const saved = recoverableSession;
    if (!saved || active || !memorial || !el('restoreBefore').naturalWidth) return;
    const token = session;
    el('restoreSessionRecovery').hidden = true;
    const s = saved.settings;
    el('restoreAiCount').querySelector(`input[value="${saved.count}"]`).checked = true;
    setValues(savedControlValues(s));
    if(s.generative_mask){
      const restoredMask=new Image();await new Promise((resolve,reject)=>{restoredMask.onload=resolve;restoredMask.onerror=reject;restoredMask.src=`data:image/png;base64,${s.generative_mask}`;});
      maskLayer.getContext('2d').drawImage(restoredMask,0,0,maskLayer.width,maskLayer.height);saveMask();drawMask();
    }
    if (s._standard_preview) standardInput = { jobId: s._standard_preview };
    resize(false);
    const settings = Object.freeze({ ...values() });
    const completedIndices = new Set(), recoveredJobs = new Map();
    const recoveryOp = { mode: 'preview', settings, session: token, sequence: ++operationId,
      phase: 'recover', batchId: saved.batchId, count: saved.count, base: `/api/images/${memorial.id}/restore` };
    active = recoveryOp; busy(true);
    try {
      for (const choice of saved.choices) {
        if (token !== session || !memorial) return;
        if (!choice.preview) { recoveredJobs.set(choice.index, choice.jobId); continue; }
        Object.assign(recoveryOp, { jobId: choice.jobId, index: choice.index });
        await loadPreview(recoveryOp, { preview: choice.preview, outputSize: choice.outputSize });
        aiOptions.push({ ...preview }); completedIndices.add(choice.index);
      }
      if (token !== session || !memorial) return;
      active = null; renderAiOptions(); busy(false);
      try {
        const selectedId = sessionStorage.getItem(`lotus.restore.selection.${memorial.id}`);
        const selected = aiOptions.find(option => option.jobId === selectedId);
        if (selected) selectAiOption(selected);
      } catch (_) { }
      recoverableSession = null;
      if (completedIndices.size < saved.count) {
        const op = { mode: 'preview', settings, key: key(), session: token, count: saved.count, index: 0,
          completedIndices, failedIndices: new Map(), optionRetries: 0, recoveredJobs,
          seedBase: settings.restoreAiSeed === '' ? window.crypto.getRandomValues(new Uint32Array(1))[0] : Number(settings.restoreAiSeed), batchId: saved.batchId,
          base: `/api/images/${memorial.id}/restore`, originalPhoto: memorial.photo };
        void run('preview', op);
      }
    } catch (error) { if (token === session) { active = null; busy(false); notice(error.message); el('restoreSessionRecovery').hidden = false; } }
  });
  el('restoreCancel').addEventListener('click', cancel);
  el('restoreRetry').addEventListener('click', () => { if (failed) void run(failed.mode, failed); });
  modal.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (!el('restorePresetEditor').hidden) { el('restorePresetEditor').hidden = true; el('restoreSavePreset').focus(); }
      else close();
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(modal.querySelectorAll('button, input, select, textarea, summary, a[href]')).filter(input =>
      !input.disabled && !input.closest('fieldset:disabled') && input.getClientRects().length && getComputedStyle(input).visibility !== 'hidden');
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  const promptControls = document.createElement('div');
  promptControls.innerHTML = '<label for="restoreAiSeed" class="rm-help" data-i18n-ui>Seed (blank for random)</label><input id="restoreAiSeed" class="rm-select" type="number" min="0" max="9007199254740991" step="1"><label for="restoreAiNegativePrompt" class="rm-help" data-i18n-ui>Negative prompt (optional)</label><textarea id="restoreAiNegativePrompt" class="rm-ai-prompt" rows="3" maxlength="2000" aria-describedby="restoreNegativeHelp"></textarea><label class="rm-toggle"><input id="restoreAiUseGuidance" type="checkbox"><span><strong data-i18n-ui>Use automatic restoration guidance</strong></span></label><p id="restoreNegativeHelp" class="rm-help" data-i18n-ui>Describe details to avoid. Negative prompts are also included as avoidance instructions because these distilled models use guidance 1. Results vary by model. Automatic restoration guidance is on by default. Klein uses source-based detail, lighting and noise-repair guidance while following your requested edits. Turn it off for an editing-only prompt. Output color and other selected settings still apply.</p>';
  const framingControls = document.createElement('div');
  framingControls.innerHTML = '<label class="rm-toggle"><input id="restoreAiAllowComposition" type="checkbox"><span><strong data-i18n-ui>Allow pose and composition changes</strong></span></label><label for="restoreAiAspectRatio" class="rm-help" data-i18n-ui>Output aspect ratio</label><select id="restoreAiAspectRatio" class="rm-select"><option value="original" data-i18n-ui>Same as original</option><option value="1:1">1:1 · Square</option><option value="4:5">4:5 · Portrait</option><option value="3:4">3:4 · Portrait</option><option value="2:3">2:3 · Portrait</option><option value="4:3">4:3 · Landscape</option><option value="3:2">3:2 · Landscape</option><option value="16:9">16:9 · Wide</option><option value="9:16">9:16 · Tall</option></select><p class="rm-help" data-i18n-ui>Enable composition changes for new poses or framing. A different aspect ratio also allows reframing. The original upload is preserved. People and area selections identify subjects in the source photo. With pose or framing changes enabled, the AI follows those subjects and may also change pixels outside selected areas.</p>';
  el('restoreAiSettings').append(framingControls);
  el('restoreAiSettings').append(promptControls);
  // Keep guidance together without moving labels, controls or live feedback.
  const help = document.createElement('details');
  help.id = 'restoreHelpSection'; help.className = 'rm-section rm-help-section';
  const helpSummary = document.createElement('summary');
  helpSummary.textContent = 'Help and Instructions'; helpSummary.dataset.i18nUi = '';
  help.append(helpSummary);
  const helpGroups = new Map();
  const liveHelp = new Set(['restoreStageHint', 'restoreAdvancedNotice']);
  for (const node of Array.from(modal.querySelectorAll('.rm-help'))) {
    if (node.textContent.startsWith('Choose Restore, Restore + Color, or Color Only above.')) { node.remove(); continue; }
    if (node.closest('[data-rm-standard]') || actionControls.contains(node) || node.closest('.rm-section')?.querySelector('#restoreSaveStages')) continue;
    if (node.closest('#restoreFullView') || node.matches('[role="status"], [aria-live], label') || liveHelp.has(node.id)) continue;
    if (node.closest('#restoreSessionRecovery, #restoreStandardInputNotice')) continue;
    const explanation = node.tagName === 'P' || (node.tagName === 'SPAN' && node.closest('label')?.querySelector('strong, textarea'));
    if (!explanation || node.querySelector('input, select, button, a')) continue;
    const section = node.closest('.rm-section');
    const toggle = node.closest('label');
    const heading = toggle?.querySelector('strong')?.textContent || section?.querySelector(':scope > summary, :scope > .rm-section-title, :scope > label')?.textContent;
    const groupName = node.closest('#restoreAiSettings') ? 'Generative AI' : node.closest('label[for="restoreRepair"]') ? 'Selected-area corrections' : heading?.trim() || 'Restoring and saving';
    let group = helpGroups.get(groupName);
    if (!group) {
      group = document.createElement('section'); group.className = 'rm-help-topic';
      const title = document.createElement('h3'); title.textContent = groupName; title.dataset.i18nUi = '';
      group.append(title); help.append(group); helpGroups.set(groupName, group);
    }
    node.classList.add('rm-help-instruction');
    group.append(node);
  }
  el('restoreSettings').append(help);
  const recipeHelp = document.createElement('p'); recipeHelp.className = 'rm-help rm-help-instruction'; recipeHelp.dataset.i18nUi = '';
  recipeHelp.textContent = 'Each saved AI image keeps its generation settings on the server. Load a saved image version to reuse its source, prompts, seed and settings, then choose Restore Photo. Editing a loaded setting switches back to normal generation. Matching pixels also requires the same model weights and runtime. The recorded source must still be available.';
  help.append(recipeHelp);
  const editingHelp=document.createElement('p');editingHelp.className='rm-help rm-help-instruction';editingHelp.dataset.i18nUi='';
  editingHelp.textContent='Photo toolbar: B selects the brush, E the eraser, P selects another person, R redraws a person rectangle, and V returns to viewing. Arrow keys navigate toolbar icons; Enter or Space activates a tool. On a person rectangle, arrow keys move it and Shift plus arrows resize it; Ctrl or Command makes finer changes. Escape finishes selection.';
  help.append(editingHelp);
  const settingsPanel = el('restoreSettings');
  settingsPanel.classList.add('rm-settings-designed');
  const settingsHeading = document.createElement('div'); settingsHeading.className = 'rm-settings-heading';
  const headingText = document.createElement('h2'); headingText.textContent = 'Enhancement settings'; headingText.dataset.i18nUi = '';
  settingsHeading.append(headingText); settingsPanel.prepend(settingsHeading);
  const engineSwitch = document.createElement('div'); engineSwitch.id = 'restoreEngineSwitch'; engineSwitch.className = 'rm-engine-switch'; engineSwitch.setAttribute('role','group'); engineSwitch.setAttribute('aria-label','Enhancement method');
  for (const [backend,label] of [['comfyui','AI enhancement'],['jetson','Standard']]) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.backend = backend;
    button.onclick = () => { if (active || el('restoreBackend').value === backend) return; el('restoreBackend').value = backend; el('restoreBackend').dispatchEvent(new Event('change',{bubbles:true})); };
    engineSwitch.append(button);
  }
  settingsHeading.after(engineSwitch);
  const settingsDock=document.createElement('aside');settingsDock.className='rm-settings-dock';settingsPanel.before(settingsDock);settingsDock.append(settingsPanel);
  const pinSettings=document.createElement('button');pinSettings.type='button';pinSettings.id='restorePinSettings';pinSettings.className='rm-settings-pin';pinSettings.setAttribute('aria-controls','restoreSettings');
  pinSettings.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8M9 3v6l-4 5v2h14v-2l-4-5V3M12 16v6"/></svg>';
  settingsHeading.append(pinSettings);
  const settingsTab=document.createElement('button');settingsTab.type='button';settingsTab.id='restoreSettingsTab';settingsTab.className='rm-settings-tab';settingsTab.setAttribute('aria-controls','restoreSettings');
  settingsTab.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/></svg>';
  settingsDock.append(settingsTab);
  let settingsPinned=true;
  try{settingsPinned=localStorage.getItem('imageRestore.settingsPinned.v1')!=='false';}catch(_){}
  function applySettingsDock(show=false){
    modal.classList.toggle('rm-settings-unpinned',!settingsPinned);
    settingsDock.classList.toggle('is-open',!settingsPinned&&show);
    settingsPanel.inert=!settingsPinned&&!show;
    settingsPanel.setAttribute('aria-hidden',String(!settingsPinned&&!show));
    settingsTab.hidden=settingsPinned||show;
    settingsTab.setAttribute('aria-expanded',String(show));
    const vi=document.documentElement.lang==='vi';
    const label=settingsPinned?(vi?'Bỏ ghim bảng cài đặt':'Unpin settings panel'):(vi?'Ghim bảng cài đặt':'Pin settings panel');
    pinSettings.setAttribute('aria-pressed',String(settingsPinned));pinSettings.setAttribute('aria-label',label);pinSettings.title=label;
    settingsTab.setAttribute('aria-label',vi?'Mở cài đặt nâng cấp':'Show enhancement settings');settingsTab.title=settingsTab.getAttribute('aria-label');
    schedulePreviewFit();
  }
  pinSettings.addEventListener('click',()=>{
    settingsPinned=!settingsPinned;try{localStorage.setItem('imageRestore.settingsPinned.v1',String(settingsPinned));}catch(_){}
    applySettingsDock(false);if(!settingsPinned)settingsTab.focus({preventScroll:true});
  });
  settingsTab.addEventListener('click',()=>{applySettingsDock(true);pinSettings.focus({preventScroll:true});});
  modal.addEventListener('pointerdown',event=>{if(!settingsPinned&&settingsDock.classList.contains('is-open')&&!settingsDock.contains(event.target))applySettingsDock(false);});
  settingsDock.addEventListener('keydown',event=>{if(event.key==='Escape'&&!settingsPinned&&settingsDock.classList.contains('is-open')){event.preventDefault();event.stopPropagation();applySettingsDock(false);settingsTab.focus({preventScroll:true});}});
  new MutationObserver(()=>applySettingsDock(settingsDock.classList.contains('is-open'))).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  applySettingsDock(false);
    const aiBadge = document.createElement('span'); aiBadge.className = 'rm-ai-badge'; aiBadge.textContent = 'Generative AI'; aiBadge.dataset.i18nUi = ''; settingsHeading.append(aiBadge,pinSettings);
  el('restoreBackend').hidden = true;
  modal.querySelector('label[for="restoreBackend"]').hidden = true;
  const availabilityStatus = document.createElement('p'); availabilityStatus.id = 'restoreAvailabilityStatus'; availabilityStatus.className = 'rm-help'; availabilityStatus.setAttribute('role', 'status');
  availabilityStatus.textContent = 'Checking Generative AI availability…'; availabilityStatus.dataset.i18nUi = '';
  settingsHeading.after(availabilityStatus);
  availabilityStatus.after(el('restoreSessionRecovery'));
  const savedControls = settingsGroup('Reuse previous settings', true);
  savedControls.id = 'restoreSavedSettings';
  savedControls.innerHTML += '<label for="restoreSavedVersion" class="rm-help" data-i18n-ui>Saved image version</label><select id="restoreSavedVersion" class="rm-select"></select><button type="button" id="restoreLoadSavedSettings" class="btn" data-i18n-ui>Load settings</button><p id="restoreLoadedSettingsStatus" class="rm-help" role="status" aria-live="polite"></p><details id="restoreSavedPromptDetails" hidden><summary data-i18n-ui>Recorded generation prompt</summary><textarea id="restoreSavedEffectivePrompt" class="rm-ai-prompt" rows="6" readonly aria-label="Recorded generation prompt"></textarea></details>';
  modal.querySelector('.rm-presets').append(savedControls);
  savedControls.open = false;
  el('restoreLoadSavedSettings').addEventListener('click', () => { void loadSavedVersion(el('restoreSavedVersion').value); });

  for (const node of modal.querySelectorAll('[data-rm-standard]')) node.hidden = true;
  el('restoreSaveStages').closest('details').hidden = true;
  modal.querySelector('.rm-presets').removeAttribute('data-rm-advanced');

  // Keep method selection first; its AI settings follow the Standard action controls.
  const methodSection = el('restoreMethodSection');
  const aiSettingsSection = el('restoreAiSettings');
  settingsPanel.insertBefore(methodSection, actionControls);
  methodSection.after(actionControls, aiSettingsSection);
  function settingsGroup(title, collapsible = false) {
    const group = document.createElement(collapsible ? 'details' : 'section'); group.className = 'rm-control-group';
    const heading = document.createElement(collapsible ? 'summary' : 'h3'); heading.textContent = title; heading.dataset.i18nUi = '';
    group.append(heading); return group;
  }
  function moveField(id, target) {
    const input = el(id); const label = modal.querySelector(`label[for="${id}"]`);
    const field = document.createElement('div'); field.className = 'rm-control-field';
    if (label) field.append(label);
    field.append(input); target.append(field);
  }
  el('restoreColorize').closest('label').dataset.rmAdvanced = ''; el('restoreFaceStrength').closest('.rm-slider').dataset.rmAdvanced = '';
  const startingField = el('restoreStartingPreset'); startingField.dataset.rmAdvanced = ''; modal.querySelector('label[for=restoreStartingPreset]')?.setAttribute('data-rm-advanced','');
  const aiSettings = el('restoreAiSettings');
  const photoSettings = settingsGroup('Photo settings');
  const photoGrid = document.createElement('div'); photoGrid.className = 'rm-control-grid';
  photoSettings.append(photoGrid);
  // Action controls are hidden in the enhancement workspace; keep the preset visible.
  photoGrid.before(presetField);
  moveField('restoreAiModel', photoGrid); moveField('restoreAiColorMode', photoGrid);
  photoGrid.querySelector('#restoreAiColorMode').closest('.rm-control-field').dataset.rmAdvanced = '';
  el('restoreAiReduceWrinkles').closest('label').dataset.rmAdvanced = ''; el('restoreAiWarmthControl').dataset.rmAdvanced = '';
  photoSettings.append(el('restoreAiReduceWrinkles').closest('label'), el('restoreAiWarmthControl'));
  const outputSettings = settingsGroup('Output'); outputSettings.dataset.rmAdvanced = ''; 
  const autoSaveControl = document.createElement('label');
  autoSaveControl.className = 'rm-toggle';
  const autoSaveInput = document.createElement('input');
  autoSaveInput.type = 'checkbox';
  autoSaveInput.id = 'restoreAutoSave';
  try { autoSaveInput.checked = localStorage.getItem('imageRestore.autoSaveAi.v1') === 'true'; } catch (_) { }
  autoSaveInput.addEventListener('change', () => {
    try { localStorage.setItem('imageRestore.autoSaveAi.v1', String(autoSaveInput.checked)); } catch (_) { }
  });
  const autoSaveCopy = document.createElement('span');
  autoSaveCopy.innerHTML = '<strong data-i18n-ui>Automatically save all AI results</strong><span class="rm-help" data-i18n-ui>Save every generated image as a full-size library version without confirmation.</span>';
  autoSaveControl.append(autoSaveInput, autoSaveCopy);
  outputSettings.append(el('restoreAiAllowComposition').closest('label'));
  moveField('restoreAiAspectRatio', outputSettings);
  framingControls.remove();
  moveField('restoreAiOutputSize', outputSettings);
  outputSettings.append(el('restoreAiHighQuality').closest('label'), el('restoreAiCountLabel'), el('restoreAiCount'));
  outputSettings.append(autoSaveControl);
  const photoDetails = settingsGroup('Photo details & instructions', true); photoDetails.dataset.rmAdvanced = ''; photoDetails.open = true;
  moveField('restoreAiEthnicGroup', photoDetails); moveField('restoreProfileMode', photoDetails);
  photoDetails.append(el('restoreProfileSummary'), el('restoreProfileFields'));
  moveField('restoreAiPrompt', photoDetails);
  moveField('restoreAiNegativePrompt', photoDetails);
  moveField('restoreAiSeed', photoDetails);
  el('restoreAiUseGuidance').closest('label').dataset.rmAdvanced = '';
  photoSettings.append(el('restoreAiUseGuidance').closest('label'));
  promptControls.remove();
  aiSettings.prepend(photoSettings, outputSettings, photoDetails);
  // Selection controls stay after the settings that create the candidates.
  const resultTools = settingsGroup('Selected result'); resultTools.id = 'restoreResultTools'; resultTools.hidden = true;
  const resultActions = aiSettings.querySelector('.rm-choice-actions');
  for (const [id,label,icon] of [
    ['restoreRegenerateChoice','Regenerate','M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-2l2 2M4 17l2 2a7 7 0 0 0 12-2'],
    ['restoreFullCompare','Compare','M3 5h18v14H3ZM12 3v18M6 9h3M15 15h3']
  ]) {
    const button=el(id);button.removeAttribute('data-i18n-ui');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const shape=document.createElementNS(svg.namespaceURI,'path');shape.setAttribute('d',icon);svg.append(shape);
    const text=document.createElement('span');text.textContent=label;text.dataset.i18nUi='';button.replaceChildren(svg,text);
    button.title=id==='restoreFullCompare'?'Full-resolution comparison':'Regenerate the selected result';
  }
  const saveSize=el('restoreKeepPreviewControl');
  saveSize.querySelector('strong').textContent='Save preview size';
  const sizeInfo=document.createElement('span');sizeInfo.id='restoreResultSizeInfo';sizeInfo.className='rm-result-size-info';
  el('restoreKeepPreview').setAttribute('aria-describedby',sizeInfo.id);
  resultTools.append(resultActions,saveSize,sizeInfo);
  aiSettings.append(el('restoreAiOptions'),resultTools);

  // Shared workspace chrome keeps context and actions outside scrolling settings.
  modal.classList.add('rm-studio');
  const workspaceHeader = modal.querySelector('.rm-header');
  const brand = workspaceHeader.firstElementChild; brand.classList.add('rm-workspace-brand');
  const eyebrow = document.createElement('span'); eyebrow.className = 'rm-workspace-eyebrow';
  eyebrow.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM17 13v8M13 17h8"/></svg><span data-i18n-ui>Photo workspace</span>';
  brand.prepend(eyebrow);
  const fileName = document.createElement('p'); fileName.className = 'rm-workspace-file'; brand.append(fileName);
  const uploadPhoto=document.createElement('button');uploadPhoto.type='button';uploadPhoto.id='restoreUploadPhoto';uploadPhoto.className='rm-upload-photo';
  uploadPhoto.title='Upload a new photo to enhance';
  uploadPhoto.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3M7 8l5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg><span data-i18n-ui>Upload photo</span>';
  const uploadInput=document.createElement('input');uploadInput.type='file';uploadInput.id='restoreUploadInput';uploadInput.hidden=true;
  uploadInput.accept='image/jpeg,image/png,image/webp,image/tiff,.jpg,.jpeg,.png,.webp,.tif,.tiff';
  const editorHeading=document.createElement('div');editorHeading.className='rm-editor-heading';
  el('restoreTitle').before(editorHeading);editorHeading.append(el('restoreTitle'));workspaceHeader.insertBefore(uploadPhoto,el('restoreClose'));brand.append(uploadInput);
  const originalEmpty=document.createElement('div');originalEmpty.id='restoreOriginalPlaceholder';originalEmpty.className='rm-empty rm-original-empty';originalEmpty.hidden=true;
  originalEmpty.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3M7 8l5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg><strong data-i18n-ui>Start with a photo</strong><button type="button" id="restoreEmptyUpload" class="btn" data-i18n-ui>Upload photo</button>';
  el('restoreBefore').closest('.rm-frame').append(originalEmpty);
  originalEmpty.querySelector('button').addEventListener('click',()=>uploadPhoto.click());
    uploadPhoto.addEventListener('click',()=>{if(!active&&!uploadingPhoto)uploadInput.click();});
  uploadInput.addEventListener('change',async()=>{
    const file=uploadInput.files?.[0];uploadInput.value='';
    if(!file||active||uploadingPhoto)return;
    if(file.size>25*1024*1024){notice('Each photo must be 25 MB or smaller.');return;}
    const form=new FormData();form.append('photo',file);
    const uploadController=new AbortController(),uploadTimer=setTimeout(()=>uploadController.abort(),65000);
    uploadingPhoto=true;busy(true);
    try{
      const response=await fetch('/api/images/upload',{method:'POST',credentials:'include',body:form,signal:uploadController.signal});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||result.message||'Unable to upload photo.');
      if(!Number.isSafeInteger(Number(result.imageId))||Number(result.imageId)<1||typeof result.path!=='string'||!/^\/uploads\/[A-Za-z0-9._-]+$/.test(result.path))throw new Error('The uploaded photo could not be opened. Find it in Library.');
      await new Promise((resolve,reject)=>{
        const sourceImage=new Image(),timer=setTimeout(()=>reject(new Error('Photo uploaded, but its preview could not load. Find it in Library.')),15000);
        sourceImage.onload=()=>{clearTimeout(timer);resolve();};sourceImage.onerror=()=>{clearTimeout(timer);reject(new Error('Photo uploaded, but its preview could not load. Find it in Library.'));};sourceImage.src=result.path;
      });
      const photo=result.path.split('/').pop();
      uploadingPhoto=false;
      open({id:Number(result.imageId),photo,uploadedPhoto:photo,original_name:file.name,original_path:result.path,current_path:result.path,versions:[]});
      void window.refreshRestorationImages?.().catch(()=>{});
    }catch(error){notice(error.name==='AbortError'?'Upload timed out. Check Library before retrying.':error.message);}
    finally{clearTimeout(uploadTimer);uploadingPhoto=false;busy(!!active);}
  });
    const summary = document.createElement('div'); summary.className = 'rm-workspace-summary';
  summary.innerHTML = '<div><span></span><strong></strong></div><div><span></span><strong></strong></div>';
  const generatedResults = document.createElement('div'); generatedResults.className = 'rm-generated-results';
  const resultsLabel = document.createElement('span'); resultsLabel.textContent = 'Generated photos'; resultsLabel.dataset.i18nUi = '';
  generatedResults.append(resultsLabel, el('restoreAiOptions'));
  summary.append(generatedResults);
  el('restoreAfterOptions').hidden = true;
  brand.after(summary);
  const footer = modal.querySelector('.rm-actions');
  const statusLine = document.createElement('div'); statusLine.className = 'rm-workspace-statusline';
  const status = document.createElement('div'); status.className = 'rm-workspace-status';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const statusText = document.createElement('strong'); status.append(statusText);
  const originalBadge = document.createElement('span'); originalBadge.className = 'rm-original-badge';
  originalBadge.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6ZM8 12l3 3 5-6"/></svg><span></span>';
  const timing = document.createElement('div'); timing.className = 'rm-workspace-timing';
  timing.append(el('restoreEstimate'), el('restoreTiming'));
  statusLine.append(status, timing, originalBadge);
  const progressLane = document.createElement('div'); progressLane.className = 'rm-workspace-progress'; progressLane.append(el('restoreProgressRow'));
  const footerTools = document.createElement('div'); footerTools.className = 'rm-workspace-tools';
  footerTools.append(el('restoreReset'));
  compare.removeAttribute('data-i18n-ui');
  compare.setAttribute('aria-controls', 'restoreCompareImage');
  compare.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M3 15l5-5 4 4"/></svg><span class="rm-compare-label"></span>';
  previewHint.remove();
  modal.querySelectorAll('.rm-card .rm-subtitle')[1].append(compare);
  refreshCompareControl();
  const compareStatus = el('restoreCompareStatus'); compareStatus.classList.add('rm-workspace-compare-status');
  const primaryActions = document.createElement('div'); primaryActions.className = 'rm-workspace-primary';
  primaryActions.append(el('restoreDiscard'), el('applyRestoreBtn'), el('restoreSubmit'));
  footer.replaceChildren(statusLine, progressLane, footerTools, primaryActions, compareStatus);
  modal.querySelector('.rm-compare-toolbar').remove();
  const emptyIcon = el('restoreAfterPlaceholder').querySelector('.rm-empty-icon');
  emptyIcon.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M28 9H11a4 4 0 0 0-4 4v24a4 4 0 0 0 4 4h26a4 4 0 0 0 4-4V22M8 33l10-10 11 11 6-6 6 6M35 4l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/><circle cx="17" cy="17" r="2"/></svg>';
  const {decorate,toolbar} = window.RestorationToolbar;
  const originalPreview=document.createElement('button');originalPreview.type='button';originalPreview.id='restoreOriginalPreview';
  decorate(originalPreview,'fit','Preview original photo','Xem trước ảnh gốc');
  originalPreview.addEventListener('click',()=>viewImage(el('restoreBefore').src,'before'));
  sourceSelect.before(originalPreview);
  const enhancedPreview=document.createElement('button');enhancedPreview.type='button';enhancedPreview.id='restoreAfterOpen';enhancedPreview.disabled=true;
  decorate(enhancedPreview,'fit','Preview enhanced photo','Xem trước ảnh nâng cấp');
  enhancedPreview.addEventListener('click',()=>viewImage(el('restoreAfter').src,'after'));
  compare.before(enhancedPreview);
  function revealEditingSection(section){
    section.open=true;
    if(window.innerWidth>800)settingsPanel.scrollTop+=section.getBoundingClientRect().top-settingsPanel.getBoundingClientRect().top-12;
  }
  const photoTools = document.createElement('div'); photoTools.className = 'rm-photo-tools';
  const iconBar = document.createElement('div'); iconBar.className = 'rm-iconbar';
  const toolStatus = document.createElement('span'); toolStatus.className = 'rm-tool-status'; toolStatus.setAttribute('role','status'); toolStatus.setAttribute('aria-live','polite');
  photoTools.append(iconBar,toolStatus); modal.querySelector('.rm-preview-pane').prepend(photoTools);
  function iconTool(icon,en,vi,action,shortcut='') {
    const button=document.createElement('button'); button.type='button'; button.className='btn';
    decorate(button,icon,en,vi,shortcut);button.addEventListener('click',()=>{if(!active)action();});iconBar.append(button);return button;
  }
  function separator(){const line=document.createElement('span');line.className='rm-tool-separator';line.setAttribute('aria-hidden','true');iconBar.append(line);}
  let editingContext=null;
  const viewTool=iconTool('pointer','View photo','Xem ảnh',()=>{editingContext=null;peopleTools.stop();stopMaskEditing();clearUnusedAreaEdit();syncCanvasTools();},'V');
  viewTool.setAttribute('aria-pressed','true');
  for(const [id,icon,en,vi,key] of [
    ['restoreEditMask','brush','Brush selection','Tô vùng chọn','B'],['restoreEraseMask','eraser','Erase selection','Xóa vùng chọn','E']
  ]) {
    const button=el(id);decorate(button,icon,en,vi,key);iconBar.append(button);
    button.addEventListener('click',()=>{if(active)return;editingContext='area';if(!el('restoreRepair').checked){el('restoreRepair').checked=true;el('restoreRepair').dispatchEvent(new Event('change',{bubbles:true}));}},true);
  }
  const areaInstructionsTool=iconTool('instructions','Area correction instructions','Hướng dẫn chỉnh vùng chọn',()=>{editingContext='area';syncCanvasTools();correctionDialog.showModal();el('restoreRegionPrompt').focus();});
  separator();
  const addPersonTool=iconTool('selectPerson','Select another person','Chọn người khác',()=>{editingContext='person';peopleTools.section.open=true;peopleTools.section.querySelector('.rp-add').click();},'P');
  const rectangleTool=iconTool('rectangle','Draw person rectangle','Vẽ khung người',()=>{editingContext='person';peopleTools.section.open=true;const count=JSON.parse(el('restorePeople').value||'[]').length;peopleTools.section.querySelector(count?'.rp-draw':'.rp-add').click();},'R');
  rectangleTool.setAttribute('aria-pressed','false');
  const movePersonTool=iconTool('move','Move or resize person','Di chuyển hoặc đổi kích thước khung người',()=>{editingContext='person';peopleTools.section.open=true;const mark=peopleTools.section.querySelector('.rp-mark');if(mark.getAttribute('aria-pressed')==='true')mark.click();mark.click();});
  movePersonTool.setAttribute('aria-pressed','false');
  iconTool('person','Person details','Chi tiết người',()=>{editingContext='person';peopleTools.section.open=true;peopleTools.section.querySelector('.rp-fields input')?.focus();});
  separator();
  for(const [id,icon,en,vi] of [['restoreUndoMask','undo','Undo selection stroke','Hoàn tác nét chọn'],['restoreRedoMask','redo','Redo selection stroke','Làm lại nét chọn'],['restoreClearMask','trash','Clear selected areas','Xóa tất cả vùng chọn'],['restoreFitMask','fit','Fit photo','Vừa khung ảnh']]){decorate(el(id),icon,en,vi);iconBar.append(el(id));}
  const zoomOut=iconTool('zoomOut','Zoom out','Thu nhỏ',()=>setMaskZoom(zoom/1.25));
  const zoomIn=iconTool('zoomIn','Zoom in','Phóng to',()=>setMaskZoom(zoom*1.25));
  compare.classList.add('rm-icon-tool');
  for(const [id,icon,en,vi] of [['restoreSuggestMask','spark','Suggest scratches and dust','Gợi ý vết xước và bụi'],['restoreAcceptSuggestions','check','Accept suggested areas','Chấp nhận vùng gợi ý'],['restoreDiscardSuggestions','close','Discard suggested areas','Bỏ vùng gợi ý']])decorate(el(id),icon,en,vi);
  const areaControls=document.createElement('fieldset');
  areaControls.id='restoreAreaToolbar';areaControls.className='rm-area-toolbar';
  areaControls.setAttribute('aria-label','Selected-area editing controls');
  for(const [id,label,description] of [['restoreMaskZoom','Zoom','Photo zoom'],['restoreBrushSize','Brush','Brush size in pixels'],['restoreFeather','Feather','Softness of selection edges'],['restoreScratchSensitivity','Detect','Scratch detection sensitivity']]){
    const input=el(id),caption=input.closest('.rm-slider').querySelector('label');
    caption.removeAttribute('data-i18n-ui');caption.title=description;
    const name=document.createElement('span');name.textContent=label;name.dataset.i18nUi='';
    let value=caption.querySelector('.rm-value');
    if(!value){value=document.createElement('span');value.className='rm-value';value.id='restoreBrushSizeValue';value.textContent=input.value;}
    caption.replaceChildren(name,value);
    input.setAttribute('aria-label',description);
  }
  el('restoreBrushSize').addEventListener('input',()=>{el('restoreBrushSizeValue').textContent=el('restoreBrushSize').value;});
  el('restoreMaskStatus').textContent='0%';el('restoreMaskStatus').title='Selected area coverage';
  const repairToggle=el('restoreRepair').closest('label');
  repairToggle.hidden=true;repairToggle.style.display='none';
  areaControls.append(repairToggle,el('restoreRepairTools'));
  areaControls.addEventListener('input',changedSetting);
  areaControls.addEventListener('change',changedSetting);
  const areaContext=document.createElement('div');
  areaContext.className='rm-area-context';
  areaContext.append(areaControls);photoTools.insertBefore(areaContext,toolStatus);
  for(const id of ['restoreEditMask','restoreEraseMask'])el(id).setAttribute('aria-controls','restoreAreaToolbar');
  // Context keys keep only the tools for the current task visible.
  const areaIcons=document.createElement('div');areaIcons.className='rm-context-icons';
  areaIcons.append(el('restoreEditMask'),el('restoreEraseMask'),areaInstructionsTool,el('restoreUndoMask'),el('restoreRedoMask'),el('restoreClearMask'));
  areaControls.prepend(areaIcons);
  const correctionDialog=document.createElement('dialog');
  correctionDialog.id='restoreCorrectionDialog';correctionDialog.className='rm-correction-dialog';
  correctionDialog.setAttribute('aria-labelledby','restoreCorrectionTitle');
  correctionDialog.innerHTML='<header><h2 id="restoreCorrectionTitle" data-i18n-ui>Selected-area instructions</h2><button type="button" class="rm-correction-close" aria-label="Close">×</button></header><p data-i18n-ui>Describe what you want to change inside the selected area.</p><footer><button type="button" class="btn btn-primary" data-i18n-ui>Done</button></footer>';
  correctionDialog.insertBefore(correction,correctionDialog.querySelector('footer'));
  modal.append(correctionDialog);selectedArea.remove();
  areaInstructionsTool.setAttribute('aria-haspopup','dialog');
  areaInstructionsTool.setAttribute('aria-controls','restoreCorrectionDialog');
  correctionDialog.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>correctionDialog.close()));
  correctionDialog.addEventListener('keydown',event=>event.stopPropagation());
  correctionDialog.addEventListener('input',changedSetting);
  correctionDialog.addEventListener('change',changedSetting);
  correctionDialog.addEventListener('close',()=>{if(!active)areaInstructionsTool.focus({preventScroll:true});});
  correctionDialog.addEventListener('click',event=>{if(event.target===correctionDialog){const rect=correctionDialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)correctionDialog.close();}});
  const personContext=document.createElement('div');personContext.className='rm-area-context rm-person-context';
  const personControls=document.createElement('fieldset');personControls.id='restorePersonToolbar';personControls.className='rm-person-toolbar';
  personControls.setAttribute('aria-label','Person-specific instructions');
  const personContent=document.createElement('div');personContent.className='rm-person-content';
  for(const child of [...peopleTools.section.children])if(child.tagName!=='SUMMARY')personContent.append(child);
  const personScroller=document.createElement('div');personScroller.className='rm-people-scroll';
  personContent.querySelector('.rm-repair-tools').append(personContent.querySelector('.rp-draw'));
  personScroller.append(personContent.querySelector('.rp-fields'));
  personContent.append(personScroller);
  peopleTools.section.append(personContent);
  peopleTools.section.open=true;personControls.append(peopleTools.section);personContext.append(personControls);
  personControls.addEventListener('input',changedSetting);personControls.addEventListener('change',changedSetting);
  photoTools.insertBefore(personContext,toolStatus);
  const personDetailsProxy=iconBar.querySelector('[aria-label="Person details"], [aria-label="Chi tiết người"]');
  for(const button of [addPersonTool,rectangleTool,movePersonTool,personDetailsProxy])button.remove();
  iconBar.querySelectorAll('.rm-tool-separator').forEach(node=>node.remove());
  function contextKey(icon,en,vi,kind,controls){
    const button=iconTool(icon,en,vi,()=>{
      const next=editingContext===kind?null:kind;
      peopleTools.stop();stopMaskEditing();editingContext=next;
      if(next==='person')peopleTools.startDrawing();
      if(next!=='area')clearUnusedAreaEdit();
      syncCanvasTools();
    });
    button.classList.add('rm-context-key');button.setAttribute('aria-controls',controls);
    const label=document.createElement('span');label.textContent=en;label.dataset.i18nUi='';button.append(label);return button;
  }
  const areaKey=contextKey('brush','Area edit','Chỉnh vùng','area','restoreAreaToolbar');
  const personKey=contextKey('person','People','Người','person','restorePersonToolbar');
  const viewSeparator=document.createElement('span');viewSeparator.className='rm-tool-separator';viewSeparator.setAttribute('aria-hidden','true');
  iconBar.replaceChildren(areaKey,personKey,viewSeparator,viewTool,el('restoreFitMask'),zoomOut,zoomIn);
    selectedArea.id='restoreSelectedAreaSection';peopleTools.section.id='restorePeopleSection';
  selectedArea.classList.add('rm-edit-section');peopleTools.section.classList.add('rm-edit-section');
  const personDetailsTool=personDetailsProxy;
  function syncCanvasTools(){
    const disabled=uploadingPhoto||!!active||!el('restoreBefore').naturalWidth;
    el('restoreAreaToolbar').disabled=disabled;
    originalPreview.disabled=!el('restoreBefore').naturalWidth;
    if(maskEditing)editingContext='area';
    else if(originalSurface.dataset.personSelecting==='true')editingContext='person';
    const showArea=editingContext==='area';
    const showPerson=editingContext==='person';
    personContext.classList.toggle('is-open',showPerson);personControls.inert=!showPerson;
    personControls.disabled=disabled;personControls.setAttribute('aria-hidden',String(!showPerson));
    for(const [button,shown] of [[areaKey,showArea],[personKey,showPerson]]){
      button.setAttribute('aria-expanded',String(shown));button.setAttribute('aria-pressed',String(shown));
    }
    areaContext.classList.toggle('is-open',showArea);
    areaControls.inert=!showArea;
    areaControls.setAttribute('aria-hidden',String(!showArea));
    for(const id of ['restoreEditMask','restoreEraseMask'])el(id).setAttribute('aria-expanded',String(showArea));
    iconBar.querySelectorAll('button').forEach(button=>button.disabled=disabled);
    compare.disabled=disabled||previewDirty||!preview;
    if(!disabled){updateUndoButtons();let count=0;try{count=JSON.parse(el('restorePeople').value||'[]').length;}catch(_){}addPersonTool.disabled=count>=8;movePersonTool.disabled=!count;personDetailsTool.disabled=!count;}
    const selecting=originalSurface.dataset.personSelecting==='true';
    const drawing=peopleTools.section.querySelector('.rp-draw').getAttribute('aria-pressed')==='true';
    viewTool.setAttribute('aria-pressed',String(!maskEditing&&!selecting));
    rectangleTool.setAttribute('aria-pressed',String(selecting&&drawing));movePersonTool.setAttribute('aria-pressed',String(selecting&&!drawing));
    const name=selecting?(drawing?'Draw person rectangle':'Move or resize person'):maskEditing?(maskErasing?'Erase selection':'Brush selection'):'View photo';
    const labels={'Draw person rectangle':'Vẽ khung người','Move or resize person':'Di chuyển khung người','Erase selection':'Xóa vùng chọn','Brush selection':'Tô vùng chọn','View photo':'Xem ảnh'};
    const label=document.documentElement.lang==='vi'?labels[name]:name;if(toolStatus.textContent!==label)toolStatus.textContent=label;
  }
  const toolStrip=document.createElement('div');toolStrip.className='rm-tool-strip';
  toolStrip.append(areaContext,personContext);
  function scrollArrow(direction,label){
    const button=document.createElement('button');button.type='button';button.className='rm-tool-scroll';
    button.setAttribute('aria-label',label);button.title=label;
    button.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="'+(direction<0?'M12 5l-5 5 5 5':'M8 5l5 5-5 5')+'"/></svg>';
    button.addEventListener('click',()=>scrollContextControl(direction));return button;
  }
  const scrollLeft=scrollArrow(-1,'Scroll context controls left'),scrollRight=scrollArrow(1,'Scroll context controls right');
  photoTools.replaceChildren(iconBar,scrollLeft,toolStrip,scrollRight,toolStatus);
  function contextScroller(){return editingContext==='person'?personScroller:toolStrip;}
  function scrollContextControl(direction){
    const scroller=contextScroller(),rect=scroller.getBoundingClientRect();
    const max=Math.max(0,scroller.scrollWidth-scroller.clientWidth);
    const padding=parseFloat(getComputedStyle(scroller).paddingLeft)||0;
    const selector=editingContext==='person'?'.rp-field':'.rm-context-icons button, .rm-slider, #restoreSuggestMask, #restoreSuggestionActions button';
    const stops=[0,max,...[...scroller.querySelectorAll(selector)].filter(control=>control.getClientRects().length).map(control=>Math.max(0,Math.min(max,control.getBoundingClientRect().left-rect.left+scroller.scrollLeft-padding)))].sort((a,b)=>a-b);
    const current=scroller.scrollLeft;
    const target=direction>0?stops.find(stop=>stop>current+1):stops.findLast(stop=>stop<current-1);
    scroller.scrollTo({left:target??(direction>0?max:0),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  function updateToolScroll(){
    if(editingContext==='person'&&scrollLeft.parentElement!==personContent){
      personContent.insertBefore(scrollLeft,personScroller);personContent.append(scrollRight);
    }else if(editingContext!=='person'&&scrollLeft.parentElement!==photoTools){
      photoTools.insertBefore(scrollLeft,toolStrip);photoTools.insertBefore(scrollRight,toolStatus);
    }
    const scroller=contextScroller();
    const overflow=scroller.scrollWidth>scroller.clientWidth+1;
    photoTools.classList.toggle('has-overflow',overflow);
    scrollLeft.disabled=scroller.scrollLeft<1;
    scrollRight.disabled=scroller.scrollLeft+scroller.clientWidth>=scroller.scrollWidth-1;
    photoTools.classList.toggle('can-scroll-left',overflow&&!scrollLeft.disabled);
    photoTools.classList.toggle('can-scroll-right',overflow&&!scrollRight.disabled);
  }
  toolStrip.addEventListener('scroll',updateToolScroll,{passive:true});
  personScroller.addEventListener('scroll',updateToolScroll,{passive:true});
  new ResizeObserver(updateToolScroll).observe(personScroller);
  toolStrip.addEventListener('transitionend',updateToolScroll);
  new ResizeObserver(updateToolScroll).observe(toolStrip);
  new MutationObserver(()=>requestAnimationFrame(updateToolScroll)).observe(toolStrip,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']});
  toolbar(iconBar,'Photo editing tools');
  const toolObserver=new MutationObserver(syncCanvasTools);
  for(const control of [el('restoreEditMask'),el('restoreEraseMask'),peopleTools.section.querySelector('.rp-mark'),peopleTools.section.querySelector('.rp-draw')])toolObserver.observe(control,{attributes:true,attributeFilter:['aria-pressed']});
  toolObserver.observe(originalSurface,{attributes:true,attributeFilter:['data-person-selecting']});
  iconBar.addEventListener('focusin',event=>{const button=event.target.closest('button');if(button&&toolStatus.textContent!==button.getAttribute('aria-label'))toolStatus.textContent=button.getAttribute('aria-label');});
  iconBar.addEventListener('pointerover',event=>{const button=event.target.closest('button');if(button&&toolStatus.textContent!==button.getAttribute('aria-label'))toolStatus.textContent=button.getAttribute('aria-label');});
  iconBar.addEventListener('pointerleave',syncCanvasTools);
  modal.addEventListener('keydown',event=>{
    if(active||event.ctrlKey||event.metaKey||event.altKey||event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
    const target={v:viewTool,b:el('restoreEditMask'),e:el('restoreEraseMask'),p:addPersonTool,r:rectangleTool}[event.key.toLowerCase()];
    if(target&&!target.disabled){event.preventDefault();event.stopPropagation();target.click();}
  });
  function populateSavedVersions() {
    const versions = [...(memorial?.versions || [])].filter(version => Number(version.version_num) > 1).sort((a,b) => b.version_num - a.version_num);
    el('restoreSavedVersion').replaceChildren(...versions.map(version => new Option(`${document.documentElement.lang === 'vi' ? 'Phiên bản' : 'Version'} ${version.version_num}`, String(version.version_num))));
    el('restoreLoadSavedSettings').disabled = !versions.length;
    savedControls.hidden = !versions.length;
    el('restoreLoadedSettingsStatus').textContent = '';
    el('restoreSavedPromptDetails').hidden = true;
    el('restoreSavedPromptDetails').open = false;
  }
  async function loadSavedVersion(version) {
    if (!memorial || active || !version) return;
    const imageId = memorial.id;
    el('restoreLoadSavedSettings').disabled = true;
    try {
      const saved = await request(`/api/images/${imageId}/restore/versions/${encodeURIComponent(version)}/settings`, undefined, 'GET');
      if (!memorial || memorial.id !== imageId || active) return;
      const item = {...memorial};
      const image = el('restoreBefore');
      const ready = new Promise((resolve, reject) => {
        const clean = () => { clearTimeout(timer); image.removeEventListener('load', onload); image.removeEventListener('error', onerror); };
        const onload = () => { clean(); resolve(); };
        const onerror = () => { clean(); reject(new Error('Unable to load the saved source image.')); };
        const timer = setTimeout(onerror, 15000);
        image.addEventListener('load', onload); image.addEventListener('error', onerror);
      });
      open(item, saved.source_photo);
      const token = session;
      await ready;
      if (!memorial || session !== token) return;
      setValues(savedControlValues(saved.settings));
      if (saved.settings.generative_mask) {
        const mask = new Image();
        await new Promise((resolve,reject) => { mask.onload=resolve; mask.onerror=reject; mask.src=`data:image/png;base64,${saved.settings.generative_mask}`; });
        maskLayer.getContext('2d').drawImage(mask,0,0,maskLayer.width,maskLayer.height); saveMask(); drawMask();
      }
      dirty();
      loadedRecipe = {version:saved.version};
      el('restoreAiCount').querySelector('input[value="1"]').checked = true;
      el('restoreSavedVersion').value = String(saved.version);
      savedControls.open = true;
      el('restoreLoadedSettingsStatus').textContent = `${document.documentElement.lang === 'vi' ? 'Đã nạp phiên bản' : 'Loaded version'} ${saved.version} · Seed ${saved.settings.ai_seed ?? '—'}`;
      el('restoreSavedEffectivePrompt').value = saved.recipe?.generation?.positive_prompt || '';
      el('restoreSavedPromptDetails').hidden = !el('restoreSavedEffectivePrompt').value;
      el('restoreSavedPromptDetails').open = false;
      updateWorkspaceChrome();
      el('restoreSubmit').focus({preventScroll:true});
    } catch(error) { notice(error.message || 'Unable to load saved settings.'); }
    finally { el('restoreLoadSavedSettings').disabled = !el('restoreSavedVersion').options.length; }
  }
  function updateWorkspaceChrome() {
    // Initialization finishes before a photo can be opened.
    const vi = document.documentElement.lang === 'vi';
    const name = memorial?.original_name || memorial?.uploadedPhoto || (vi?'Chưa chọn ảnh':'No photo selected');
    fileName.textContent = name; fileName.title = name;
    const ratio = el('restoreAiAspectRatio').value;
    const source = el('restoreBefore');
    const originalFrame = source.naturalWidth ? `${source.naturalWidth} × ${source.naturalHeight}` : (vi ? 'Ảnh gốc' : 'Original');
    const fields = [
      [vi ? 'Mô hình' : 'Model', el('restoreAiModel').value === 'qwen' ? 'Qwen' : 'Klein'],
      [vi ? 'Khung hình' : 'Frame', ratio === 'original' ? originalFrame : ratio]
    ];
    [...summary.children].slice(0, 2).forEach((item, index) => { item.querySelector('span').textContent = fields[index][0]; item.querySelector('strong').textContent = fields[index][1]; });
    const label = !memorial?.photo ? (vi ? 'Tải ảnh lên để bắt đầu' : 'Upload a photo to begin') : uploadingPhoto ? (vi ? 'Đang tải ảnh lên' : 'Uploading photo…') : active ? (vi ? 'Đang xử lý ảnh' : 'Restoration in progress') : failed ? (vi ? 'Cần kiểm tra kết quả' : 'Restoration needs attention') : preview && !previewDirty ? (vi ? 'Sẵn sàng xem kết quả' : 'Ready to review') : preview ? (vi ? 'Cài đặt đã thay đổi' : 'Settings changed') : generativeAvailable ? (vi ? 'Sẵn sàng khôi phục' : 'Ready to restore') : (vi ? 'Đang kết nối dịch vụ AI' : 'Connecting to AI');
    if (statusText.textContent !== label) statusText.textContent = label;
    status.dataset.state = uploadingPhoto || active ? 'working' : failed ? 'error' : preview && !previewDirty ? 'review' : 'ready';
    modal.dataset.resultReady = String(!active && !!preview && !previewDirty);
    originalBadge.querySelector('span').textContent = vi ? 'Ảnh gốc được giữ nguyên' : 'Original preserved';
    timing.hidden = !active && !preview;
  }
  modal.addEventListener('change', event => { if (event.target.name === 'restoreAiCount') loadedRecipe = null; updateWorkspaceChrome(); });
  new MutationObserver(()=>{updateWorkspaceChrome();syncCanvasTools();refreshCompareControl();}).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.ImageEnhancement = {
    sharedSettings:()=>{const settings=serialize({...values(),restoreRepair:false,restorePeople:'[]',restoreRegionPrompt:''});for(const key of ['source_photo','ai_source_job','repair_mask','people','region_prompt'])delete settings[key];settings.repair_enabled=false;return settings;},
    open, close, reset, resize, viewImage, loadSavedVersion,
    preview: () => run('preview', null, el('restoreBackend').value === 'comfyui' ? Number(el('restoreAiCount').querySelector('input:checked')?.value || 1) : 1),
    apply: () => {
      if (!previewDirty && preview && !preview.saved && preview.key === settingsKey()) {
        if (el('restoreKeepPreview').checked && aiPreview?.key === settingsKey()) return run('preview-save');
        return run('full');
      }
    }
  };
})();
