(() => {
  'use strict';
  window.attachEnhancementPhotoZoom = (image, viewport, surface, toolbarHost) => {
    let scale = 1, x = 0, y = 0;
    const toolbar = document.createElement('div'); toolbar.className = 'enhancement-zoom-tools';
    toolbar.setAttribute('role','group');
    const output = document.createElement('output'), buttons = [];
    viewport.classList.add('enhancement-zoom-viewport'); surface.classList.add('enhancement-zoom-surface');
    viewport.tabIndex = 0; image.draggable = false;
    function draw() {
      x = Math.max(-viewport.clientWidth * (scale - 1),Math.min(0,x));
      y = Math.max(-viewport.clientHeight * (scale - 1),Math.min(0,y));
      surface.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      viewport.classList.toggle('can-zoom-pan',scale > 1);
      output.value = `${Math.round(scale * 100)}%`;
      const ready = !!image.getAttribute('src') && image.complete && image.naturalWidth > 0;
      buttons.forEach(button => { button.disabled = !ready; });
    }
    function change(factor, clientX, clientY) {
      if (!image.naturalWidth) return;
      const rect = viewport.getBoundingClientRect();
      const ax = clientX == null ? rect.width / 2 : clientX - rect.left, ay = clientY == null ? rect.height / 2 : clientY - rect.top;
      const next = Math.max(1,Math.min(8,scale * factor));
      x = ax - (ax - x) * next / scale; y = ay - (ay - y) * next / scale;
      scale = next; draw();
    }
    function reset() { scale = 1; x = 0; y = 0; draw(); }
    const controls = [['−','Zoom out','Thu nhỏ',()=>change(1/1.25)],['+','Zoom in','Phóng to',()=>change(1.25)],['⤢','Fit preview','Vừa khung xem trước',reset]];
    for (const [symbol,en,vi,action] of controls) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = symbol;
      button.dataset.zoomLabel = en; button.dataset.zoomLabelVi = vi; button.addEventListener('click',action);
      toolbar.append(button); buttons.push(button);
    }
    toolbar.append(output);
    if (toolbarHost) toolbarHost.insertBefore(toolbar,toolbarHost.querySelector('.rm-photo-close'));
    else viewport.before(toolbar);
    function translate() {
      const vi = document.documentElement.lang === 'vi';
      toolbar.setAttribute('aria-label',vi ? 'Thu phóng ảnh xem trước' : 'Preview zoom');
      viewport.setAttribute('aria-label',vi ? 'Cuộn chuột hoặc chụm ngón tay để thu phóng. Kéo để di chuyển.' : 'Preview. Use the mouse wheel or pinch to zoom; drag to pan.');
      buttons.forEach(button => { const label = vi ? button.dataset.zoomLabelVi : button.dataset.zoomLabel; button.title = label; button.setAttribute('aria-label',label); });
    }
    const clear = window.attachViewerGestures(viewport,{zoom:change,pan:(dx,dy)=>{x+=dx;y+=dy;draw();},reset:()=>scale > 1 ? reset() : change(2)});
    const dialog = image.closest('dialog');
    (dialog || viewport).addEventListener('keydown',event => {
      if (event.target.matches('input,select,textarea')) return;
      if (['+','=','-','0'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); if(event.key === '0')reset();else change(event.key === '-' ? 1/1.25 : 1.25); }
    });
    dialog?.addEventListener('close',()=>{clear();reset();});
    image.addEventListener('load',reset); image.addEventListener('error',reset);
    new MutationObserver(reset).observe(image,{attributes:true,attributeFilter:['src']});
    new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    new ResizeObserver(draw).observe(viewport);
    translate(); draw();
    return {reset};
  };
  document.addEventListener('DOMContentLoaded',() => {
    for (const id of ['uploadedPreview','completedPreview']) {
      const image = document.getElementById(id), viewport = image?.closest('.preview-frame');
      if (!viewport) continue;
      const surface = document.createElement('div'); surface.append(image); viewport.append(surface);
      window.attachEnhancementPhotoZoom(image,viewport,surface);
    }
  });
})();
