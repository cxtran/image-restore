(function () {
  'use strict';
  const dialog = document.createElement('dialog');
  dialog.className = 'library-viewer';
  dialog.setAttribute('aria-labelledby', 'libraryViewerTitle');
  dialog.innerHTML = `
    <header class="lv-header">
      <div class="lv-heading"><strong id="libraryViewerTitle"></strong><span class="lv-info" role="status"></span></div>
      <button type="button" class="lv-close ghost" aria-label="Close photo viewer" autofocus>×</button>
    </header>
    <div class="lv-toolbar">
      <select class="lv-versions" aria-label="Photo version"></select>
      <button type="button" class="lv-compare ghost" aria-pressed="false">Compare original</button>
      <div class="lv-zoom"><button type="button" class="lv-fit ghost" aria-pressed="true">Fit</button><button type="button" class="lv-actual ghost" aria-pressed="false">100%</button><button type="button" class="lv-minus ghost" aria-label="Zoom out">−</button><span class="lv-scale"></span><button type="button" class="lv-plus ghost" aria-label="Zoom in">+</button></div>
      <div class="lv-actions"><button type="button" class="lv-download ghost">Download</button></div>
    </div>
    <div class="lv-stage">
      <button type="button" class="lv-prev ghost" aria-label="Previous version">‹</button>
      <div class="lv-viewport" tabindex="0" aria-label="Photo canvas. Use the mouse wheel or pinch to zoom. Drag to pan. Double-click to reset zoom."><div class="lv-canvas"><div class="lv-image-stack"><img class="lv-image" alt="" draggable="false"><img class="lv-before-image" alt="Original photo for comparison" draggable="false" hidden><span class="lv-comparison-line" hidden></span></div></div></div>
      <label class="lv-comparison-control" hidden><span>Original</span><input class="lv-comparison-slider" type="range" min="0" max="100" value="50" aria-label="Original image visibility"><span>Result</span></label>
      <div class="lv-loading" role="status"></div>
      <button type="button" class="lv-next ghost" aria-label="Next version">›</button>
    </div>
    <footer class="lv-footer"><span class="lv-count"></span><details class="lv-prompt" hidden><summary></summary></details><span class="lv-caption"></span><span class="lv-shortcuts">← → Versions · + − Zoom · Esc Close</span></footer>
    <div class="lv-filmstrip" aria-label="Version navigation"></div>`;
  document.body.appendChild(dialog);
  const el = name => dialog.querySelector('.lv-' + name);
  const image = el('image'), viewport = el('viewport'), canvas = el('canvas');
  const stack = el('image-stack'), beforeImage = el('before-image');
  let options, versions = [], index = 0, row, selected, comparing = false;
  let zoom = 'fit', dimensions, generation = 0, previousOverflow, returnFocus, restored = true;
  const vi = () => document.documentElement.lang === 'vi';
  const text = (en, vn) => vi() ? vn : en;
  function syncPromptLabel() {
    const summary = el('prompt').querySelector('summary');
    summary.replaceChildren();
    const chevron = document.createElement('span'); chevron.className = 'prompt-chevron'; chevron.textContent = '›'; chevron.setAttribute('aria-hidden', 'true');
    summary.append(chevron, document.createTextNode(text('Prompt', 'Lời nhắc')));
    summary.setAttribute('aria-label', el('prompt').open ? text('Collapse prompt', 'Thu gọn lời nhắc') : text('Expand prompt', 'Mở rộng lời nhắc'));
    summary.title = el('prompt').open ? text('Hide image prompt', 'Ẩn lời nhắc ảnh') : text('View image prompt', 'Xem lời nhắc ảnh');
  }
  el('prompt').addEventListener('toggle', syncPromptLabel);
  const original = () => row.original_path || row.versions?.find(v => Number(v.version_num) === 1)?.file_path;
  const latest = item => item.current_path || [...(item.versions || [])].sort((a,b) => b.version_num-a.version_num)[0]?.file_path || item.original_path;
  function fitScale() {
    return dimensions ? Math.max(.01, Math.min(1, (viewport.clientWidth - 32) / dimensions.width, (viewport.clientHeight - 32) / dimensions.height)) : 1;
  }
  function size() {
    if (!dimensions || !dialog.open) return;
    const scale = zoom === 'fit' ? fitScale() : zoom;
    image.style.width = `${dimensions.width * scale}px`;
    image.style.height = `${dimensions.height * scale}px`;
    stack.style.width = image.style.width; stack.style.height = image.style.height;
    canvas.style.width = `${Math.max(viewport.clientWidth, dimensions.width * scale + 32)}px`;
    canvas.style.height = `${Math.max(viewport.clientHeight, dimensions.height * scale + 32)}px`;
    el('scale').textContent = `${Math.round(scale * 100)}%`;
    el('fit').setAttribute('aria-pressed', String(zoom === 'fit'));
    el('actual').setAttribute('aria-pressed', String(zoom === 1));
    viewport.classList.toggle('lv-can-pan', scale > fitScale());
  }
  function changeZoom(value, clientX, clientY) {
    if (!dimensions) return;
    const oldWidth = canvas.offsetWidth, oldHeight = canvas.offsetHeight;
    const rect = viewport.getBoundingClientRect();
    const anchorX = clientX == null ? viewport.clientWidth / 2 : clientX - rect.left;
    const anchorY = clientY == null ? viewport.clientHeight / 2 : clientY - rect.top;
    const x = (viewport.scrollLeft + anchorX) / oldWidth;
    const y = (viewport.scrollTop + anchorY) / oldHeight;
    zoom = value; if (value !== 'fit') requireFullImage(); size(); if (comparing) updateComparison();
    viewport.scrollLeft = x * canvas.offsetWidth - anchorX;
    viewport.scrollTop = y * canvas.offsetHeight - anchorY;
  }
  function stepZoom(direction) { changeZoom(Math.max(.1, Math.min(8, (zoom === 'fit' ? fitScale() : zoom) * (direction > 0 ? 1.25 : .8)))); }
  function updateComparison() {
    el('compare').setAttribute('aria-pressed', String(comparing));
    el('compare').textContent = comparing ? text('Close comparison','Đóng so sánh') : text('Compare original','So sánh ảnh gốc');
    el('comparison-control').hidden = !comparing;
    el('comparison-line').hidden = !comparing;
    if (!comparing) { beforeImage.hidden = true; return; }
    const url = new URL(zoom === 'fit' ? previewPath(original()) : original(), location.href).href;
    if (beforeImage.src !== url) {
      beforeImage.hidden = !(beforeImage.complete && beforeImage.naturalWidth);
      beforeImage.onload = () => { beforeImage.hidden = !comparing; };
      beforeImage.onerror = () => { comparing = false; updateComparison(); el('info').textContent = text('Original photo is unavailable for comparison.','Không tải được ảnh gốc để so sánh.'); };
      beforeImage.src = url;
    } else beforeImage.hidden = false;
    const value = el('comparison-slider').value;
    beforeImage.style.clipPath = `inset(0 ${100 - Number(value)}% 0 0)`;
    el('comparison-line').style.left = value + '%';
    el('comparison-slider').setAttribute('aria-valuetext', `${value}% original`);
  }
  el('comparison-slider').oninput = updateComparison;
  function previewPath(path) {
    const version = (row.versions || []).find(v => v.file_path === path);
    if (row.id && (path === original() || version || path === row.current_path)) {
      return `/api/images/${row.id}/preview?version=${path === original() ? 'original' : version ? version.version_num : 'current'}&rev=${encodeURIComponent(path)}`;
    }
    return path.replace('/uploads/', '/uploads/thumb-');
  }
  function requireFullImage() {
    if (!selected || image.dataset.full === selected) return;
    const token = generation, path = selected, resource = new Image();
    resource.onload = () => {
      if (token !== generation || !dialog.open) return;
      dimensions = {width:resource.naturalWidth,height:resource.naturalHeight};
      image.src = path; image.dataset.full = path; size();
    };
    resource.src = path;
  }
  function load() {
    const token = ++generation;
    dimensions = null; image.hidden = true; image.dataset.full = '';
    el('loading').hidden = false;
    el('loading').textContent = text('Loading photo…', 'Đang tải ảnh…');
    updateComparison();
    el('compare').disabled = !original() || selected === original();
    const path = selected;
    const version = (row.versions || []).find(v => v.file_path === path);
    el('download').disabled = path !== original() && !version;
    const resource = new Image();
    resource.onload = () => {
      if (token !== generation || !dialog.open) return;
      dimensions = { width:resource.naturalWidth, height:resource.naturalHeight };
      image.src = previewPath(path); image.alt = row.caption || row.original_name || text('Photo', 'Ảnh');
      image.hidden = false; el('loading').hidden = true;
      el('info').textContent = `${text('Preview', 'Xem trước')} ${dimensions.width} × ${dimensions.height} px · ${path === original() ? text('Uploaded original', 'Ảnh gốc') : version ? `${text('Version', 'Phiên bản')} ${version.version_num}` : text('Preview', 'Xem trước')}`;
      size(); viewport.scrollTo(0,0);
    };
    resource.onerror = () => {
      if (token !== generation) return;
      el('loading').textContent = text('Unable to load photo. Select another version or reopen the viewer.', 'Không thể tải ảnh. Hãy chọn phiên bản khác hoặc mở lại.');
      el('info').textContent = text('Photo unavailable', 'Ảnh không khả dụng');
    };
    resource.src = previewPath(path);
  }
  function show(item, path) {
    row = item; selected = path || latest(row); comparing = false; zoom = 'fit';
    el('heading').querySelector('strong').textContent = row.original_name || text('Photo', 'Ảnh');
    el('heading').querySelector('strong').title = row.original_name || '';
    el('caption').textContent = row.caption || '';
    el('caption').title = row.caption || '';
    const generated = /^\/uploads\/generated-/.test(row.original_path || '') || row.versions?.some(version => version.kind === 'generated');
    el('prompt').open = false;
    el('prompt').hidden = !generated || !row.caption;
    syncPromptLabel();
    if (generated) el('prompt').append(el('caption'));
    else el('prompt').after(el('caption'));
    el('versions').replaceChildren();
    const seen = new Set();
    const add = (name, value) => { if (value && !seen.has(value)) { el('versions').add(new Option(name, value)); seen.add(value); } };
    add(text('Uploaded (v1)', 'Ảnh gốc (v1)'), original());
    for (const version of [...(row.versions || [])].sort((a,b) => a.version_num-b.version_num)) add(`${text('Version', 'Phiên bản')} ${version.version_num}`, version.file_path);
    add(text('Preview', 'Xem trước'), selected);
    versions = [...el('versions').options].map(option => ({path:option.value, name:option.textContent}));
    el('filmstrip').replaceChildren();
    for (const version of versions) {
      const button = document.createElement('button'); button.type = 'button';
      button.setAttribute('aria-label', version.name);
      const thumb = document.createElement('img'); thumb.alt = ''; thumb.loading = 'lazy';
      if (typeof loadSlideshowImage === 'function') {
        const originalIcon = previewPath(version.path);
        loadSlideshowImage(thumb, { path: version.path, thumbnail_path: originalIcon });
      } else thumb.src = version.path;
      const label = document.createElement('span'); label.textContent = version.name;
      button.append(thumb, label); button.onclick = () => selectVersion(version.path);
      el('filmstrip').appendChild(button);
    }
    el('prev').disabled = versions.length < 2; el('next').disabled = versions.length < 2;
    el('prev').hidden = versions.length < 2; el('next').hidden = versions.length < 2;
    el('filmstrip').hidden = versions.length < 2;
    selectVersion(selected);
  }
  function selectVersion(path) {
    selected = path; comparing = false; zoom = 'fit';
    el('comparison-slider').value = '50'; updateComparison();
    index = versions.findIndex(version => version.path === selected);
    el('versions').value = selected;
    el('count').textContent = `${index + 1} / ${versions.length} ${text('versions', 'phiên bản')}`;
    for (const [i, button] of [...el('filmstrip').children].entries()) button.setAttribute('aria-pressed', String(i === index));
    el('filmstrip').children[index]?.scrollIntoView({block:'nearest', inline:'nearest'});
    load();
  }
  function browse(delta) { index = (index + delta + versions.length) % versions.length; selectVersion(versions[index].path); }
  function open(input) {
    const wasOpen = dialog.open;
    options = input;
    if (!wasOpen) {
      returnFocus = document.activeElement; previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden'; restored = false;
    }
    el('download').textContent = text('Download', 'Tải xuống');
    if (!wasOpen) dialog.showModal();
    show(input.row, input.filePath);
  }
  el('close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  function finishClose() {
    if (restored) return;
    restored = true;
    generation++; image.removeAttribute('src'); beforeImage.removeAttribute('src'); comparing = false; updateComparison();
    document.body.style.overflow = previousOverflow;
    if (returnFocus?.isConnected) returnFocus.focus();
  }
  dialog.addEventListener('close', finishClose);
  el('prev').onclick = () => browse(-1); el('next').onclick = () => browse(1);
  el('versions').onchange = () => selectVersion(el('versions').value);
  el('compare').onclick = () => { comparing = !comparing; updateComparison(); };
  el('fit').onclick = () => changeZoom('fit'); el('actual').onclick = () => changeZoom(1);
  el('plus').onclick = () => stepZoom(1); el('minus').onclick = () => stepZoom(-1);
  el('download').onclick = () => {
    const path = comparing ? original() : selected;
    const version = row.versions?.find(v => v.file_path === path);
    options.download(row.id, path === original() ? 1 : version?.version_num);
  };
  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.target.matches('select,input,textarea')) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); browse(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); browse(1); }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); stepZoom(1); }
    if (event.key === '-') { event.preventDefault(); stepZoom(-1); }
    if (event.key === '0') changeZoom('fit');
    if (event.key === '1') changeZoom(1);
  });
  const clearGestures = window.attachViewerGestures(viewport, {
    zoom: (factor, x, y) => changeZoom(Math.max(Math.min(.1, fitScale()), Math.min(8, (zoom === 'fit' ? fitScale() : zoom) * factor)), x, y),
    pan: (x, y) => { viewport.scrollLeft -= x; viewport.scrollTop -= y; },
    reset: () => changeZoom(zoom === 'fit' ? 1 : 'fit')
  });
  dialog.addEventListener('close', clearGestures);
  if (window.ResizeObserver) new ResizeObserver(size).observe(viewport);
  window.addEventListener('resize', size);
  window.LibraryPhotoViewer = { open };
})();
