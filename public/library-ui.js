(() => {
  'use strict';
  if (!document.body.classList.contains('page-your')) return;
  const upload = document.getElementById('panelUpload');
  const panel = document.getElementById('panelImages');
  if (!upload || !panel) return;
  const intro = document.createElement('div'); intro.className = 'library-upload-intro';
  const symbol = document.createElement('span'); symbol.className = 'library-upload-symbol'; symbol.setAttribute('aria-hidden', 'true');
  symbol.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>';
  const copy = document.createElement('div');
  const hint = document.createElement('p'); hint.className = 'library-upload-hint';
  copy.append(document.getElementById('uploadTitle'), hint); intro.append(symbol, copy); upload.prepend(intro);
  const description = document.createElement('p'); description.className = 'library-description';
  panel.querySelector('.panel-head').after(description);
  const fields = [['librarySearch','Search','Tìm kiếm'], ['albumFilter','Album','Album'], ['librarySort','Sort by','Sắp xếp']];
  for (const [id] of fields) {
    const input = document.getElementById(id); const label = document.createElement('label'); label.className = 'library-filter';
    const caption = document.createElement('span'); input.before(label); label.append(caption, input);
  }
  const views = document.createElement('div'); views.className = 'library-view-options'; views.setAttribute('role','group');
  const definitions = [['tile','Grid','Lưới','M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z'], ['masonry','Masonry','Xếp ảnh','M3 3h7v11H3ZM14 3h7v7h-7ZM3 18h7v3H3ZM14 14h7v7h-7Z'], ['list','List','Danh sách','M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01']];
  for (const [value,,,path] of definitions) {
    const button = document.createElement('button'); button.type='button'; button.className='ghost'; button.dataset.view=value;
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg><span></span>';
    button.onclick=()=>{ state.yourLayout=value; localStorage.setItem(YOUR_LAYOUT_KEY,value); syncYourLayoutUI(); renderImageList(); sync(); };
    views.append(button);
  }
  document.getElementById('toggleYourLayout').hidden=true;
  panel.querySelector('.panel-head .btn-row').prepend(views);
  function sync() {
    const vi=document.documentElement.lang==='vi';
    hint.textContent=vi?'Chọn ảnh, xem trước và nâng cấp bằng AI.':'Choose a photo, preview it, and enhance with AI.';
    description.textContent=vi?'Tất cả ảnh và phiên bản đã lưu, trong một thư viện.':'Your photos and saved versions, together in one library.';
    fields.forEach(([id,en,vn])=>{document.getElementById(id).parentElement.querySelector('span').textContent=vi?vn:en;});
    views.setAttribute('aria-label',vi?'Kiểu hiển thị':'Photo layout');
    definitions.forEach(([value,en,vn])=>{const button=views.querySelector('[data-view="'+value+'"]');button.querySelector('span').textContent=vi?vn:en;button.setAttribute('aria-pressed',String(state.yourLayout===value));});
  }
  sync();
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
