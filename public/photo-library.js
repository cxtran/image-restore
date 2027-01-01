(() => {
  const el = id => document.getElementById(id);
  let photos = [], albums = [], category = 'all', loaded = false;
  let favoritesOnly = false, trashMode = false, selectionBusy = false;
  let libraryLoad = 0, deletedCount = null, libraryNotice = null, noticeBusy = false;
  const selectedPhotos = new Set();
  let visiblePhotoIds = new Set();
  function syncLibrarySelection() {
    for (const id of selectedPhotos) if (!visiblePhotoIds.has(id)) selectedPhotos.delete(id);
    el('librarySelectionCount').value = text(`${selectedPhotos.size} selected`, `${selectedPhotos.size} ảnh đã chọn`);
    const selectAll = el('librarySelectVisible');
    selectAll.checked = !!visiblePhotoIds.size && [...visiblePhotoIds].every(id => selectedPhotos.has(id));
    selectAll.indeterminate = selectedPhotos.size > 0 && !selectAll.checked;
    selectAll.disabled = selectionBusy || !visiblePhotoIds.size;
    el('libraryMoveAlbum').hidden = trashMode;
    document.querySelector('.library-selection-toolbar').hidden = trashMode && !visiblePhotoIds.size;
    for (const button of document.querySelectorAll('[data-library-action]')) {
      button.hidden = ['restore','permanent'].includes(button.dataset.libraryAction) !== trashMode || (trashMode && !selectedPhotos.size);
      button.disabled = selectionBusy || noticeBusy || !selectedPhotos.size;
    }
    for (const input of document.querySelectorAll('.library-photo-select input')) { input.checked = selectedPhotos.has(Number(input.value)); input.disabled = selectionBusy; }
  }
  const selectedVersions = new Map();
  let albumFilter = String(new URLSearchParams(location.search).get('album') || localStorage.getItem('album_filter') || 'all').replace(/^id:/, '');
  let layout = localStorage.getItem('your_images_layout') || 'tile';
  layout = ['masonry', 'list'].includes(layout) ? layout : 'grid';
  el('libraryGroupByType').checked = localStorage.getItem('photoStudio.libraryGrouped') === 'true';
  el('libraryShowVersions').checked = localStorage.getItem('your_images_all_versions') === 'true';
  el('libraryShowDetails').checked = localStorage.getItem('show_image_metadata') !== 'false';
  const vi = () => document.documentElement.lang === 'vi';
  const text = (en, vn) => vi() ? vn : en;
  function syncCollectionTabs() {
    const active = trashMode ? 'libraryTrash' : favoritesOnly ? 'libraryFavorites' : 'libraryAll';
    for (const [id, en, vn] of [['libraryAll','All photos','Tất cả ảnh'],['libraryFavorites','Favorites','Ảnh yêu thích'],['libraryTrash','Recently deleted','Ảnh đã xóa gần đây']]) {
      const tab = el(id), label = text(en,vn);
      tab.textContent = label; tab.title = label;
      tab.setAttribute('aria-selected', String(id === active)); tab.tabIndex = id === active ? 0 : -1;
      if (id === 'libraryTrash' && deletedCount !== null) {
        const badge = document.createElement('span'); badge.className = 'library-deleted-count'; badge.textContent = deletedCount;
        tab.append(badge); tab.setAttribute('aria-label', `${label} (${deletedCount})`);
      } else tab.setAttribute('aria-label', label);
    }
    el('libraryCollectionPanel').setAttribute('aria-labelledby',active);
    el('libraryCollectionPanel').dataset.collection = trashMode ? 'trash' : favoritesOnly ? 'favorites' : 'all';
    el('libraryAlbums').hidden = trashMode;
  }
  async function switchCollection(collection) {
    if (selectionBusy || noticeBusy) return;
    const wasTrash = trashMode;
    trashMode = collection === 'trash';
    selectedPhotos.clear(); clearLibraryFilters(); favoritesOnly = collection === 'favorites';
    if (wasTrash !== trashMode) { photos = []; loaded = false; render(); await refresh(); }
    else render();
  }
  function showNotice(kind, ids) {
    libraryNotice = {kind, ids:[...ids]}; renderNotice();
  }
  function renderNotice() {
    el('libraryNotice').hidden = !libraryNotice;
    if (!libraryNotice) return;
    const {kind, ids} = libraryNotice, count = ids.length;
    el('libraryNoticeMessage').textContent = kind === 'trash'
      ? text(count === 1 ? 'Photo moved to Recently deleted.' : `${count} photos moved to Recently deleted.`, `${count} ảnh đã chuyển vào mục đã xóa.`)
      : text(count === 1 ? 'Photo restored to your library.' : `${count} photos restored to your library.`, `${count} ảnh đã được khôi phục vào thư viện.`);
    el('libraryNoticeAction').textContent = kind === 'trash' ? text('Undo','Hoàn tác') : text('View in library','Xem trong thư viện');
    el('libraryNoticeAction').disabled = noticeBusy;
  }
  el('libraryNoticeDismiss').onclick = () => { libraryNotice = null; renderNotice(); };
  el('libraryNoticeAction').onclick = async () => {
    const notice = libraryNotice;
    if (!notice || noticeBusy || selectionBusy) return;
    if (notice.kind === 'restore') {
      await switchCollection('all');
      const card = document.querySelector(`.library-photo-select input[value="${notice.ids[0]}"]`)?.closest('.photo-library-card');
      if (card) { card.tabIndex = -1; card.focus({preventScroll:true}); card.scrollIntoView({behavior:'smooth',block:'center'}); }
      libraryNotice = null; renderNotice(); return;
    }
    noticeBusy = true; el('libraryNoticeDismiss').disabled = true; renderNotice();
    try {
      await jsonRequest('/api/images/bulk','POST',{ids:notice.ids,action:'restore'});
      await refresh(); showNotice('restore',notice.ids);
    } catch (error) { el('photoLibraryStatus').textContent = error.message; }
    finally { noticeBusy = false; el('libraryNoticeDismiss').disabled = false; renderNotice(); }
  };
  function libraryPreview(photo,filePath){
    const saved=photo.versions?.find(version=>version.file_path===filePath);
    const version=saved?.version_num||(filePath===photo.original_path?'original':'current');
    return `/api/images/${photo.id}/preview?version=${encodeURIComponent(version)}&rev=${encodeURIComponent(filePath)}`;
  }
  function labeledAction(control, icon, label) {
    actionIcon(control, icon, label);
    const caption = document.createElement('span'); caption.textContent = label;
    control.append(caption); control.classList.add('library-labeled-action');
  }
  function actionIcon(control, icon, label) {
    control.replaceChildren();
    const symbol = document.createElement('span'); symbol.textContent = icon; symbol.setAttribute('aria-hidden', 'true');
    control.append(symbol); control.title = label; control.setAttribute('aria-label', label); control.classList.add('photo-library-icon-action');
  }
  const labels = () => ({ all: text('All photos', 'Tất cả ảnh'), restored: text('Restored', 'Đã khôi phục'), generated: text('AI creations', 'Ảnh tạo bằng AI'), uploaded: text('Originals', 'Ảnh gốc'), prepared: text('Prepared scans', 'Ảnh quét đã xử lý') });
  const jsonRequest = (url, method, body) => api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  async function api(url, options = {}) {
    const res = await fetch(url, { credentials: 'include', ...options });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.message || 'Unable to load library.'), { status: res.status });
    return data;
  }
  function download(id, version) {
    const link = document.createElement('a'); link.href = `/api/images/${id}/download?version=${version || 1}`;
    document.body.append(link); link.click(); link.remove();
  }
  function albumOptions() {
    const select = el('photoLibraryAlbum');
    const names = new Map(albums.map(album => [String(album.id), album.name]));
    photos.forEach(photo => { if (photo.album_id && !names.has(String(photo.album_id))) names.set(String(photo.album_id), photo.album_name || `Album ${photo.album_id}`); });
    select.replaceChildren(new Option(text('All albums', 'Tất cả album'), 'all'), new Option(text('No album', 'Chưa có album'), 'none'));
    [...names].sort((a, b) => a[1].localeCompare(b[1])).forEach(([id, name]) => select.add(new Option(name, id)));
    if (loaded && ![...select.options].some(option => option.value === albumFilter)) albumFilter = 'all';
    select.value = albumFilter;
    const destination = el('libraryMoveAlbum'), previous = destination.value;
    destination.replaceChildren(new Option(text('No album', 'Chưa có album'), ''));
    albums.forEach(album => destination.add(new Option(album.name, album.id)));
    destination.value = [...destination.options].some(option => option.value === previous) ? previous : '';
  }
  function pickAlbum(id) {
    albumFilter = String(id); localStorage.setItem('album_filter', ['all', 'none'].includes(albumFilter) ? albumFilter : `id:${albumFilter}`);
    el('photoLibraryAlbum').value = albumFilter; render();
  }
  function renderAlbums() {
    el('libraryAlbumCount').textContent = `(${albums.length})`;
    const grid = el('libraryAlbumCovers'); grid.replaceChildren();
    for (const album of albums) {
      const members = photos.filter(photo => Number(photo.album_id) === Number(album.id)).sort((a, b) => (new Date(b.created_at || 0).getTime() || 0) - (new Date(a.created_at || 0).getTime() || 0));
      const cover = album.cover_mode === 'sample' ? null : members.find(photo => Number(photo.id) === Number(album.cover_image_id)) || members[0];
      const card = document.createElement('article'); card.className = 'photo-library-album-card';
      const open = document.createElement('button'); open.type = 'button'; open.setAttribute('aria-label', `${text('Open album', 'Mở album')}: ${album.name}`);
      if (cover) {
        const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
        const latest = PhotoLibraryGroups.latestPhotos([cover])[0];
        loadSlideshowImage(image, { path: latest.version.file_path, thumbnail_path: libraryPreview(cover, latest.version.file_path) }); open.append(image);
      } else { const image=document.createElement('img');image.src='/media/sample-cover.webp';image.alt=text('Sample album cover','Ảnh bìa mẫu');image.loading='lazy';open.append(image); }
      const name = document.createElement('strong'); name.textContent = album.name; open.append(name);
      open.onclick = () => { pickAlbum(album.id); el('siteContent').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      const change=document.createElement('button');change.type='button';change.className='album-change-cover';
      change.textContent=text('🖼️ Change cover','🖼️ Đổi ảnh bìa');change.setAttribute('aria-label',`${text('Change cover','Đổi ảnh bìa')}: ${album.name}`);
      change.disabled=trashMode;
      change.title=trashMode?text('Return to your library to change the cover','Trở lại thư viện để đổi ảnh bìa'):text('Choose a photo or a sample cover','Chọn ảnh hoặc ảnh bìa mẫu');
      change.onclick=()=>chooseAlbumCover(album,members);
      card.append(open,change); grid.append(card);
    }
  }
  const editDialog = el('photoLibraryDialog');
  el('photoLibraryDialogCancel').onclick = () => editDialog.close();
  editDialog.addEventListener('cancel', event => { if (el('photoLibraryDialogSave').disabled) event.preventDefault(); });
  function editPhoto({ title, message, value, accept, danger = false }, action) {
    el('photoLibraryDialogTitle').textContent = title; el('photoLibraryDialogError').textContent = '';
    const content = el('photoLibraryDialogContent'); content.replaceChildren();
    if (message) { const p = document.createElement('p'); p.textContent = message; content.append(p); }
    let input;
    if (value !== undefined) { input = document.createElement('textarea'); input.value = value; input.maxLength = 1000; input.rows = 5; input.setAttribute('aria-label', title); content.append(input); }
    const save = el('photoLibraryDialogSave'); labeledAction(save, danger ? '⚠' : '✓', accept || text('Save', 'Lưu')); save.classList.toggle('danger', danger);
    save.onclick = async () => {
      save.disabled = true; el('photoLibraryDialogCancel').disabled = true;
      try { await action(input?.value); editDialog.close(); await refresh(); }
      catch (error) { el('photoLibraryDialogError').textContent = error.message; }
      finally { save.disabled = false; el('photoLibraryDialogCancel').disabled = false; }
    };
    editDialog.showModal(); (input || el('photoLibraryDialogCancel')).focus();
  }
  function chooseAlbumCover(album,members){
    let selected=album.cover_mode==='sample'?'sample':members.some(photo=>Number(photo.id)===Number(album.cover_image_id))?Number(album.cover_image_id):null;
    editPhoto({title:`${text('Cover photo','Ảnh bìa')}: ${album.name}`,message:text('Choose an album photo, a sample cover, or the automatic newest photo.','Chọn ảnh trong album, ảnh bìa mẫu hoặc tự động dùng ảnh mới nhất.'),accept:text('Save cover','Lưu ảnh bìa')},()=>jsonRequest(`/api/images/albums/${album.id}/cover`,'POST',{image_id:selected==='sample'?null:selected,cover_mode:selected==='sample'?'sample':'auto'}));
    const choices=document.createElement('div');choices.className='album-cover-choices';choices.setAttribute('role','group');choices.setAttribute('aria-label',text('Album cover choices','Chọn ảnh bìa album'));
    for(const photo of [null,{sample:true},...members]){
      const button=document.createElement('button');button.type='button';button.className='album-cover-choice';
      const id=photo?.sample?'sample':photo?Number(photo.id):null;button.setAttribute('aria-pressed',String(id===selected));
      const label=photo?.sample?text('Sample cover','Ảnh bìa mẫu'):photo?(photo.original_name||`Photo ${photo.id}`):text('Automatic · newest photo','Tự động · ảnh mới nhất');button.setAttribute('aria-label',label);
      if(photo?.sample){const image=document.createElement('img');image.src='/media/sample-cover.webp';image.alt='';button.append(image);}
      else if(photo){const image=document.createElement('img');image.alt='';image.loading='lazy';const latest=PhotoLibraryGroups.latestPhotos([photo])[0];loadSlideshowImage(image,{path:latest.version.file_path,thumbnail_path:libraryPreview(photo,latest.version.file_path)});button.append(image);}
      else{const symbol=document.createElement('span');symbol.className='album-cover-auto';symbol.textContent='↻';button.append(symbol);}
      const caption=document.createElement('span');caption.textContent=label;button.append(caption);
      button.onclick=()=>{if(el('photoLibraryDialogSave').disabled)return;selected=id;for(const other of choices.children)other.setAttribute('aria-pressed',String(other===button));};choices.append(button);
    }
    el('photoLibraryDialogContent').append(choices);choices.querySelector('[aria-pressed=true]')?.focus();
  }
  function reusePromptAction(version) {
    const reusePrompt = document.createElement('button'); reusePrompt.type = 'button';
    reusePrompt.onclick = () => {
      try {
        sessionStorage.setItem('photoStudio.reusePrompt', JSON.stringify({prompt:version.prompt}));
        location.href = '/generate.html?reusePrompt=1';
      } catch (_) { el('photoLibraryStatus').textContent = text('Could not open this prompt. Please allow browser storage and try again.', 'Không thể mở mô tả. Vui lòng cho phép lưu trữ trình duyệt và thử lại.'); }
    };
    reusePrompt.disabled = typeof version.prompt !== 'string' || !version.prompt.trim();
    actionIcon(reusePrompt, '🔄', reusePrompt.disabled ? text('No saved prompt for this version', 'Phiên bản này không có mô tả đã lưu') : text('Reuse prompt', 'Dùng lại mô tả'));
    return reusePrompt;
  }
  function photoActions(photo, version) {
    const more = document.createElement('details'); more.className = 'photo-library-more';
    const toggle = document.createElement('summary'); toggle.textContent = '⋯'; toggle.setAttribute('aria-label', `${text('Photo actions', 'Thao tác ảnh')}: ${photo.original_name}`);
    const menu = document.createElement('div'); menu.className = 'photo-library-menu';
    const button = (label, action) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = action; menu.append(b); return b; };
    button(text('Edit caption', 'Sửa chú thích'), () => editPhoto({ title: text('Edit caption', 'Sửa chú thích'), value: photo.caption || '' }, caption => jsonRequest(`/api/images/${photo.id}/caption`, 'POST', { caption })));
    const crop = document.createElement('a'); crop.href = `/photo-tools.html?photo=${photo.id}&edit=original`; crop.textContent = text('Crop / rotate original', 'Cắt / xoay ảnh gốc'); menu.append(crop);
    const animate = document.createElement('a'); animate.href = `/video.html?photo=${photo.id}`; animate.textContent = text('Animate photo', 'Tạo chuyển động cho ảnh'); menu.append(animate);
    if (Number(version.version_num) > 1) {
      const settings = document.createElement('a'); settings.href = `/photo-tools.html?photo=${photo.id}&version=${version.version_num}`; settings.textContent = text('Reload saved settings', 'Nạp cài đặt đã lưu'); menu.append(settings);
    }
    const label = document.createElement('label'); label.textContent = text('Move to album', 'Chuyển đến album');
    const select = document.createElement('select'); select.setAttribute('aria-label', `${label.textContent}: ${photo.original_name}`); select.add(new Option(text('No album', 'Chưa có album'), ''));
    albums.forEach(album => select.add(new Option(album.name, String(album.id)))); select.value = photo.album_id ? String(photo.album_id) : '';
    select.onchange = async () => {
      select.disabled = true;
      try { await jsonRequest(`/api/images/${photo.id}/album`, 'POST', { album_id: select.value ? Number(select.value) : null }); await refresh(); }
      catch (error) { el('photoLibraryStatus').textContent = error.message; select.disabled = false; }
    };
    label.append(select); menu.append(label);
    button(version.is_shared ? text('Unshare this version', 'Ngừng chia sẻ phiên bản') : text('Share this version', 'Chia sẻ phiên bản'), async () => {
      try { await jsonRequest(`/api/images/${photo.id}/share`, 'POST', { version: version.version_num, shared: !version.is_shared }); await refresh(); }
      catch (error) { el('photoLibraryStatus').textContent = error.message; }
    });
    window.StudioTools?.addPhotoActions?.(menu, photo);
    const removal = document.createElement('p'); removal.className = 'library-removal-heading'; removal.textContent = text('Remove', 'Xóa'); menu.append(removal);
    if (Number(version.version_num) > 1 && version.file_path !== photo.original_path) {
      menu.append(deleteVersionAction(photo, version));
      const hint = document.createElement('small'); hint.className = 'library-removal-hint'; hint.textContent = text('Deletes only this version permanently. Original kept.', 'Chỉ xóa vĩnh viễn phiên bản này. Giữ lại ảnh gốc.'); menu.append(hint);
    }
    const move = button(text('Move photo to Recently deleted', 'Chuyển ảnh vào mục đã xóa'), () => performLibraryAction('trash',[photo.id]));
    move.classList.add('library-photo-trash');
    const hint = document.createElement('small'); hint.className = 'library-removal-hint'; hint.textContent = text('Moves this photo and all versions. You can recover them.', 'Chuyển ảnh cùng mọi phiên bản. Bạn có thể khôi phục.'); menu.append(hint);
    for (const control of menu.querySelectorAll(':scope > button,:scope > a')) {
      const label = control.getAttribute('aria-label') || control.textContent;
      const icon = /delete|deleted|xóa/i.test(label) ? '🗑️' : /unshare|ngừng chia sẻ/i.test(label) ? '🔒' : /share|chia sẻ/i.test(label) ? '📤' : /caption|chú thích/i.test(label) ? '📝' : /crop|cắt/i.test(label) ? '✂️' : /animate|chuyển động/i.test(label) ? '🎞️' : /settings|cài đặt/i.test(label) ? '🔄' : /review|đánh giá/i.test(label) ? '💬' : /export|xuất/i.test(label) ? '📦' : '🛠️';
      labeledAction(control, control.classList.contains('library-delete-version') ? '×' : icon, label);
    }
    return finishPhotoMenu(more, toggle, menu);
  }
  function finishPhotoMenu(more, toggle, menu) {
    menu.addEventListener('click', event => { if (event.target.closest('button,a')) more.open = false; });
    more.addEventListener('toggle', () => {
      if (!more.open) return;
      for (const other of document.querySelectorAll('.photo-library-more[open]')) if (other !== more) other.open = false;
      const rect = toggle.getBoundingClientRect(), above = rect.top - 12, below = innerHeight - rect.bottom - 12;
      const openBelow = below > above;
      menu.style.top = openBelow ? 'calc(100% + 6px)' : 'auto';
      menu.style.bottom = openBelow ? 'auto' : 'calc(100% + 6px)';
      menu.style.maxHeight = `${Math.max(80, Math.min(520, openBelow ? below : above))}px`;
    });
    more.append(toggle, menu); return more;
  }
  function deleteVersionAction(photo, version) {
    const button = document.createElement('button'); button.type = 'button';
    const number = Number(version.version_num);
    actionIcon(button, '🗑️', text(`Delete version ${number}`, `Xóa phiên bản ${number}`));
    button.disabled = number <= 1 || version.file_path === photo.original_path;
    if (button.disabled) { button.title = text('Original photo is protected', 'Ảnh gốc được bảo vệ'); button.setAttribute('aria-label', button.title); }
    button.classList.add('library-delete-version');
    button.onclick = () => {
      if (button.disabled) return;
      editPhoto({
        title: text(`Delete version ${number} permanently?`, `Xóa vĩnh viễn phiên bản ${number}?`),
        message: text(`Only version ${number} of “${photo.original_name || 'this photo'}” will be deleted. The original and other versions stay in your library. This version will not go to Recently deleted and cannot be recovered.`, `Chỉ phiên bản ${number} của “${photo.original_name || 'ảnh này'}” bị xóa. Ảnh gốc và các phiên bản khác được giữ lại. Phiên bản này không vào mục đã xóa và không thể khôi phục.`),
        accept: text(`Delete version ${number}`, `Xóa phiên bản ${number}`), danger: true
      }, async () => {
        await jsonRequest(`/api/images/${photo.id}/versions`, 'DELETE', { versions:[number] });
        for (const key of selectedVersions.keys()) if (key.endsWith(`:${photo.id}`)) selectedVersions.delete(key);
      });
    };
    return button;
  }
  function cardFor({ photo, version, count }, kind) {
    const selectionKey = `${kind}:${photo.id}`;
    version = photo.versions?.find(saved => saved.file_path && Number(saved.version_num) === selectedVersions.get(selectionKey)) || version;
    const card = document.createElement('article'); card.className = 'photo-library-card';
    const selection = document.createElement('label'); selection.className = 'library-photo-select';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = photo.id;
    checkbox.setAttribute('aria-label', `${text('Select photo', 'Chọn ảnh')}: ${photo.original_name || photo.id}`);
    checkbox.checked = selectedPhotos.has(photo.id);
    checkbox.onchange = () => { if (checkbox.checked) selectedPhotos.add(photo.id); else selectedPhotos.delete(photo.id); syncLibrarySelection(); };
    const selectionLabel = document.createElement('span'); selectionLabel.textContent = text('Select','Chọn');
    selection.append(checkbox, selectionLabel); card.append(selection);
    const open = document.createElement('button'); open.type = 'button';
    open.setAttribute('aria-label', `${text('Open', 'Mở')}: ${photo.original_name || 'Photo'}, ${text('version', 'phiên bản')} ${version.version_num}`);
    const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
    const thumbnail = libraryPreview(photo, version.file_path);
    loadSlideshowImage(image, { path: version.file_path, thumbnail_path: thumbnail }); open.append(image);
    const view = () => window.LibraryPhotoViewer.open({ row: photo, filePath: version.file_path, download });
    open.onclick = view;
    const copy = document.createElement('div'); copy.className = 'photo-library-card-copy';
    const title = document.createElement('h3'); title.textContent = photo.original_name || text('Untitled photo', 'Ảnh chưa đặt tên'); title.title = title.textContent;
    const generatedPhoto = /^\/uploads\/generated-/.test(photo.original_path || '') || photo.versions?.some(saved => saved.kind === 'generated');
    if (layout === 'list' && generatedPhoto && photo.caption && photo.original_name === photo.caption.slice(0, 100)) {
      title.textContent = `${text('AI creation', 'Ảnh tạo bằng AI')} #${photo.id}`;
      title.title = title.textContent;
    }
    const versionCount = photo.versions?.length || count;
    const detail = document.createElement('p'); detail.textContent = `${text('Version', 'Phiên bản')} ${version.version_num}${versionCount > 1 ? ` · ${versionCount} ${text('saved versions', 'phiên bản đã lưu')}` : ''}${photo.album_name ? ` · ${photo.album_name}` : ''}`;
    detail.hidden = !el('libraryShowDetails').checked || (layout === 'list' && versionCount === 1 && !photo.album_name);
    const actions = document.createElement('div'); actions.className = 'photo-library-card-actions';
    const versions = document.createElement('button'); versions.type = 'button'; versions.textContent = photo.versions?.length > 1 ? text('View versions', 'Xem phiên bản') : text('Open photo', 'Mở ảnh'); versions.onclick = view;
    const save = document.createElement('a'); save.href = `/api/images/${photo.id}/download?version=${version.version_num}`; save.textContent = text('Download', 'Tải xuống');
    const restore = document.createElement('a'); restore.href = `/photo-tools.html?photo=${photo.id}`; restore.textContent = text('Enhance photo', 'Nâng cấp ảnh');
    actionIcon(versions, photo.versions?.length > 1 ? '🗂️' : '🖼️', versions.textContent);
    actionIcon(save, '📥', save.textContent); actionIcon(restore, '🪄', restore.textContent);
    actions.append(versions, save, restore, reusePromptAction(version), photoActions(photo, version)); copy.append(title, detail);
    const favorite = document.createElement('button'); favorite.type = 'button'; favorite.setAttribute('aria-pressed', String(!!photo.is_favorite));
    actionIcon(favorite, photo.is_favorite ? '⭐' : '🤍', photo.is_favorite ? text('Remove favorite', 'Bỏ yêu thích') : text('Add favorite', 'Yêu thích'));
    favorite.onclick = async () => { favorite.disabled = true; try { await jsonRequest('/api/images/bulk', 'POST', {ids:[photo.id],action:photo.is_favorite ? 'unfavorite' : 'favorite'}); photo.is_favorite = !photo.is_favorite; render(); } catch (error) { el('photoLibraryStatus').textContent = error.message; favorite.disabled = false; } };
    actions.insertBefore(favorite, actions.lastElementChild);
    if (trashMode) {
      actions.replaceChildren();
      const recover = document.createElement('button'); recover.type = 'button'; recover.className = 'library-restore-primary';
      labeledAction(recover, '↩', text('Restore to library', 'Khôi phục vào thư viện')); recover.onclick = () => performLibraryAction('restore',[photo.id]);
      const more = document.createElement('details'); more.className = 'photo-library-more';
      const toggle = document.createElement('summary'); toggle.textContent = '⋯'; toggle.setAttribute('aria-label', `${text('Deleted photo actions', 'Thao tác ảnh đã xóa')}: ${photo.original_name}`);
      const menu = document.createElement('div'); menu.className = 'photo-library-menu';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'danger';
      labeledAction(remove, '×', text('Delete permanently', 'Xóa vĩnh viễn')); remove.onclick = () => performLibraryAction('permanent',[photo.id]); menu.append(remove);
      actions.append(recover, finishPhotoMenu(more, toggle, menu));
      copy.append(actions); card.append(open, copy); return card;
    }
    if (photo.versions?.length > 1) {
      const choices = document.createElement('div'); choices.className = 'photo-library-version-choices'; choices.setAttribute('role', 'group');
      choices.setAttribute('aria-label', `${text('Photo version', 'Phiên bản ảnh')}: ${photo.original_name}`);
      [...photo.versions].filter(saved => saved.file_path).sort((a, b) => Number(a.version_num) - Number(b.version_num)).forEach(saved => {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = String(saved.version_num);
        button.setAttribute('aria-label', `${text('Show version', 'Hiện phiên bản')} ${saved.version_num}: ${photo.original_name}`);
        button.setAttribute('aria-pressed', String(Number(saved.version_num) === Number(version.version_num)));
        button.onclick = () => {
          selectedVersions.set(selectionKey, Number(saved.version_num));
          const replacement = cardFor({ photo, version: saved, count }, kind); card.replaceWith(replacement);
          replacement.querySelector('.photo-library-version-choices button[aria-pressed="true"]')?.focus({ preventScroll: true });
        };
        choices.append(button);
      });
      copy.append(choices);
    }
    if (el('libraryShowDetails').checked && photo.caption) {
      const caption = document.createElement('p'); caption.className = 'photo-library-caption'; caption.textContent = photo.caption;
      const generated = /^\/uploads\/generated-/.test(photo.original_path || '') || photo.versions?.some(saved => saved.kind === 'generated');
      if (generated) {
        const prompt = document.createElement('details'); prompt.className = 'photo-library-prompt';
        const summary = document.createElement('summary');
        const syncPromptLabel = () => {
          summary.replaceChildren();
          const chevron = document.createElement('span'); chevron.className = 'prompt-chevron'; chevron.textContent = '›'; chevron.setAttribute('aria-hidden', 'true');
          const symbol = document.createElement('span'); symbol.textContent = '📝'; symbol.setAttribute('aria-hidden', 'true');
          summary.append(chevron, symbol);
          summary.setAttribute('aria-label', prompt.open ? text('Collapse prompt', 'Thu gọn lời nhắc') : text('Expand prompt', 'Mở rộng lời nhắc'));
          summary.title = prompt.open ? text('Hide the prompt used to create this image', 'Ẩn lời nhắc đã dùng để tạo ảnh') : text('View the prompt used to create this image', 'Xem lời nhắc đã dùng để tạo ảnh');
        };
        syncPromptLabel(); prompt.addEventListener('toggle', syncPromptLabel);
        prompt.append(summary, caption); copy.append(prompt);
      } else copy.append(caption);
    }
    const galleryVersions = [...(photo.versions || [])].filter(saved => saved.file_path && saved.file_path !== version.file_path);
    if (el('libraryShowVersions').checked && galleryVersions.length) {
      const gallery = document.createElement('div'); gallery.className = 'photo-library-version-gallery'; gallery.setAttribute('role', 'group'); gallery.setAttribute('aria-label', `${text('Versions', 'Phiên bản')}: ${photo.original_name}`);
      galleryVersions.sort((a, b) => Number(a.version_num) - Number(b.version_num)).forEach(saved => {
        const tile = document.createElement('div'); tile.className = 'photo-library-version';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'photo-library-version-image'; button.setAttribute('aria-label', `${text('Open version', 'Mở phiên bản')} ${saved.version_num}: ${photo.original_name}`);
        const thumb = document.createElement('img'); thumb.alt = ''; thumb.loading = 'lazy';
        loadSlideshowImage(thumb, { path: saved.file_path, thumbnail_path: libraryPreview(photo, saved.file_path) }); button.append(thumb);
        button.onclick = () => window.LibraryPhotoViewer.open({ row: photo, filePath: saved.file_path, download });
        const row = document.createElement('div'); const label = document.createElement('span'); label.textContent = `${text('Version', 'Phiên bản')} ${saved.version_num}`;
        row.append(label, reusePromptAction(saved), photoActions(photo, saved)); tile.append(button, row); gallery.append(tile);
      });
      if (layout === 'list') {
        const otherVersions = document.createElement('details'); otherVersions.className = 'photo-library-other-versions';
        const summary = document.createElement('summary'); summary.textContent = text(`Other versions (${galleryVersions.length})`, `Phiên bản khác (${galleryVersions.length})`);
        otherVersions.append(summary, gallery); copy.append(otherVersions);
      } else copy.append(gallery);
    }
    copy.append(actions); card.append(open, copy);
    card.dataset.kind = kind; return card;
  }
  function render() {
    const names = labels(), query = el('photoLibrarySearch').value.trim().toLocaleLowerCase(), album = el('photoLibraryAlbum').value;
    if (trashMode) names.all = text('Recently deleted','Ảnh đã xóa gần đây');
    const visible = photos.filter(photo => {
      if (favoritesOnly && !photo.is_favorite) return false;
      const model = el('libraryModelFilter').value;
      if (model && !photo.versions?.some(version => version.model === model)) return false;
      const date = photo.created_at ? new Date(photo.created_at).getTime() : 0;
      if (el('libraryDateFrom').value && date < new Date(el('libraryDateFrom').value + 'T00:00:00').getTime()) return false;
      if (el('libraryDateTo').value && date > new Date(el('libraryDateTo').value + 'T23:59:59.999').getTime()) return false;
      if (album === 'none' && photo.album_id) return false;
      if (!['all', 'none'].includes(album) && String(photo.album_id) !== album) return false;
      return !query || `${photo.original_name || ''} ${photo.caption || ''} ${photo.album_name || ''} ${(photo.versions || []).map(version => `${version.prompt || ''} ${version.model || ''}`).join(' ')}`.toLocaleLowerCase().includes(query);
    });
    const groups = PhotoLibraryGroups.groupPhotos(visible);
    const tabs = el('libraryCategories'); tabs.replaceChildren();
    for (const [key, name] of Object.entries(names)) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.category = key;
      button.setAttribute('aria-pressed', String(category === key));
      actionIcon(button, {all:'🖼️',restored:'🪄',generated:'✨',uploaded:'📷',prepared:'📄'}[key], name);
      const count = document.createElement('span'); count.textContent = String(key === 'all' ? visible.length : groups[key].length); button.append(count);
      button.setAttribute('aria-label', `${name}: ${count.textContent}`);
      button.onclick = () => { category = key; render(); tabs.querySelector(`[data-category="${key}"]`)?.focus(); }; tabs.append(button);
    }
    const container = el('photoLibraryGroups'); container.replaceChildren(); container.className = `photo-library-layout-${layout}`;
    document.querySelectorAll('[data-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.layout === layout)));
    const grouped = category === 'all' && el('libraryGroupByType').checked;
    el('photoLibraryHelp').hidden = !grouped;
    const collections = grouped ? Object.entries(groups) : [[category, category === 'all' ? PhotoLibraryGroups.latestPhotos(visible) : groups[category]]];
    let shown = 0;
    const shownPhotos = new Set();
    for (const [kind, cards] of collections) {
      if (!cards.length) continue;
      cards.sort((a, b) => {
        if (el('photoLibrarySort').value === 'name') return String(a.photo.original_name || '').localeCompare(String(b.photo.original_name || ''));
        const time = item => new Date(item.version.created_at || item.photo.updated_at || item.photo.created_at || 0).getTime() || 0;
        return (el('photoLibrarySort').value === 'oldest' ? 1 : -1) * (time(a) - time(b));
      });
      const section = document.createElement('section'); section.className = 'photo-library-section'; section.dataset.category = kind;
      const header = document.createElement('header'); const title = document.createElement('h2'); title.textContent = names[kind];
      const count = document.createElement('span'); count.textContent = `${cards.length} ${text(cards.length === 1 ? 'photo' : 'photos', 'ảnh')}`; header.append(title, count);
      const grid = document.createElement('div'); grid.className = 'photo-library-grid';
      cards.forEach(card => { grid.append(cardFor(card, kind)); shown++; shownPhotos.add(card.photo.id); });
      section.append(header, grid); container.append(section);
    }
    if (!shown && loaded) {
      const empty = document.createElement('div'); empty.className = 'photo-library-empty';
      const heading = document.createElement('h2'); heading.textContent = trashMode && !photos.length ? text('No recently deleted photos','Không có ảnh đã xóa') : photos.length ? text('No matching photos', 'Không tìm thấy ảnh') : text('Your photos belong here', 'Nơi lưu giữ ảnh của bạn');
      const help = document.createElement('p'); help.textContent = trashMode && !photos.length ? text('Photos moved here can be recovered until you delete them permanently.','Ảnh chuyển vào đây có thể khôi phục trước khi bị xóa vĩnh viễn.') : photos.length ? text('Try a different search, album, or category.', 'Thử tìm kiếm, album hoặc danh mục khác.') : text('Upload a photo to restore, or create something new with AI.', 'Tải ảnh lên để khôi phục hoặc tạo ảnh mới bằng AI.');
      empty.append(heading, help);
      if (!photos.length && !trashMode) {
        const upload = document.createElement('a'); upload.href = '/photo-tools.html'; upload.textContent = text('Upload a photo', 'Tải ảnh lên');
        const generate = document.createElement('a'); generate.href = '/generate.html'; generate.textContent = text('Create an image', 'Tạo ảnh mới');
        actionIcon(upload, '📤', upload.textContent); actionIcon(generate, '✨', generate.textContent);
        empty.append(upload, generate);
      }
      container.append(empty);
    }
    visiblePhotoIds = shownPhotos; syncLibrarySelection();
    syncCollectionTabs();
    el('libraryTrashHelp').hidden = !trashMode;
    const filtered = !!query || album !== 'all' || category !== 'all' || favoritesOnly || !!el('libraryModelFilter').value || !!el('libraryDateFrom').value || !!el('libraryDateTo').value;
    el('photoLibraryClearFilters').hidden = !filtered;
    el('photoLibraryStatus').textContent = !loaded ? text('Loading your photos…', 'Đang tải ảnh của bạn…') : filtered
      ? text(`Showing ${shownPhotos.size} of ${photos.length} photos`, `Hiển thị ${shownPhotos.size} trong ${photos.length} ảnh`)
      : trashMode ? text(`${photos.length} recently deleted ${photos.length === 1 ? 'photo' : 'photos'}`,`${photos.length} ảnh đã xóa gần đây`) : text(`${photos.length} ${photos.length === 1 ? 'photo' : 'photos'} in your library`, `${photos.length} ảnh trong thư viện`);
  }
  async function refresh() {
    const request = ++libraryLoad, requestedTrash = trashMode;
    el('photoLibraryRefresh').disabled = true;
    el('libraryCollectionPanel').setAttribute('aria-busy','true');
    el('photoLibraryStatus').textContent = text('Loading library…', 'Đang tải thư viện…');
    try {
      const [nextPhotos,nextAlbums, countResult] = await Promise.all([api('/api/images' + (requestedTrash ? '?trash=1' : '')), api('/api/images/albums'), api('/api/images/trash-count').catch(() => null)]);
      if (request !== libraryLoad || requestedTrash !== trashMode) return;
      photos = nextPhotos; albums = nextAlbums; loaded = true;
      deletedCount = requestedTrash ? nextPhotos.length : Number.isSafeInteger(countResult?.count) ? countResult.count : null;
      const model = el('libraryModelFilter'), previous = model.value;
      model.replaceChildren(new Option(text('All models', 'Mọi mô hình'), ''));
      [...new Set(photos.flatMap(photo => (photo.versions || []).map(version => version.model).filter(value => value && value !== 'null')))].sort().forEach(value => model.add(new Option(value,value)));
      if ([...model.options].some(option => option.value === previous)) model.value = previous;
      albumOptions(); renderAlbums(); render();
    }
    catch (error) { if (request === libraryLoad) el('photoLibraryStatus').textContent = error.message; }
    finally { if (request === libraryLoad) { el('photoLibraryRefresh').disabled = false; el('libraryCollectionPanel').setAttribute('aria-busy','false'); } }
  }
  function translate() {
    syncCollectionTabs(); renderNotice();
    el('libraryTrashTitle').textContent = text('Recently deleted', 'Ảnh đã xóa gần đây');
    el('libraryTrashDescription').textContent = text('These photos are hidden from your library. Restore them here, or delete them permanently.', 'Các ảnh này đã được ẩn khỏi thư viện. Khôi phục tại đây hoặc xóa vĩnh viễn.');
    el('libraryNoticeDismiss').setAttribute('aria-label',text('Dismiss notification','Đóng thông báo'));
    el('librarySelectVisible').nextSibling.textContent = text(' Select visible',' Chọn ảnh đang hiển thị');
    document.querySelector('.library-search-options > summary').textContent = text('More filters','Bộ lọc khác');
    [...document.querySelectorAll('.library-search-options label')].forEach((label,index) => { label.firstChild.textContent = [text('Model','Mô hình'),text('From date','Từ ngày'),text('To date','Đến ngày')][index]; });
    el('libraryModelFilter').options[0].textContent = text('All models','Mọi mô hình');
    const bulkLabels = {download:['Download selected photos','Tải ảnh đã chọn'],favorite:['Favorite selected photos','Yêu thích ảnh đã chọn'],move:['Move selected photos','Chuyển ảnh đã chọn'],share:['Share selected photos','Chia sẻ ảnh đã chọn'],unshare:['Unshare selected photos','Ngừng chia sẻ ảnh đã chọn'],trash:['Move selected photos to recently deleted','Chuyển ảnh đã chọn vào mục đã xóa'],restore:['Restore selected to library','Khôi phục ảnh đã chọn vào thư viện'],permanent:['Permanently delete selected photos','Xóa vĩnh viễn ảnh đã chọn']};
    document.querySelectorAll('[data-library-action]').forEach(button => { const label = bulkLabels[button.dataset.libraryAction]; button.title = text(...label); button.setAttribute('aria-label',text(...label));
      const scoped = {trash:['Move to Recently deleted','Chuyển vào mục đã xóa'], restore:['Restore selected','Khôi phục ảnh đã chọn'], permanent:['Delete permanently','Xóa vĩnh viễn']};
      if (scoped[button.dataset.libraryAction]) { labeledAction(button, {trash:'🗑️',restore:'↩',permanent:'×'}[button.dataset.libraryAction], text(...scoped[button.dataset.libraryAction])); button.classList.toggle('danger',button.dataset.libraryAction === 'permanent'); }
    });
    for (const [id, en, vn] of [['libraryGroupByType', ' Group by type', ' Nhóm theo loại'], ['libraryShowVersions', ' Show versions', ' Hiện phiên bản'], ['libraryShowDetails', ' Show details', ' Hiện chi tiết']]) el(id).nextSibling.textContent = text(en, vn);
    const layoutNames = { grid: text('Grid', 'Lưới'), masonry: text('Masonry', 'Xếp ảnh'), list: text('List', 'Danh sách') };
    actionIcon(el('photoLibraryClearFilters'), '🧹', text('Clear filters', 'Xóa bộ lọc'));
    document.querySelectorAll('[data-layout]').forEach(button => { actionIcon(button, {grid:'🔲',masonry:'🧩',list:'📋'}[button.dataset.layout], layoutNames[button.dataset.layout]); });
    el('libraryAlbums').querySelector('summary').firstChild.textContent = text('Albums ', 'Album ');
    el('libraryAlbumCreate').querySelector('label').textContent = text('New album', 'Album mới');
    actionIcon(el('libraryAlbumCreate').querySelector('button'), '📁', text('Create album', 'Tạo album'));
    el('libraryAlbumName').placeholder = text('Album name', 'Tên album');
    labeledAction(el('photoLibraryDialogCancel'), '←', text('Cancel', 'Hủy'));
    actionIcon(el('photoLibraryRefresh'), '🔄', text('Refresh library', 'Làm mới thư viện'));
    el('photoLibrarySearchLabel').textContent = text('Search', 'Tìm kiếm');
    el('photoLibrarySearch').placeholder = text('Search by name, caption, or album…', 'Tìm theo tên, chú thích hoặc album…');
    el('photoLibraryAlbumLabel').textContent = text('Album', 'Album'); el('photoLibrarySortLabel').textContent = text('Sort', 'Sắp xếp');
    const options = el('photoLibrarySort').options; options[0].textContent = text('Newest first', 'Mới nhất trước'); options[1].textContent = text('Oldest first', 'Cũ nhất trước'); options[2].textContent = text('Name A–Z', 'Tên A–Z');
    el('photoLibraryHelp').textContent = text('Photos with different version types appear in each relevant group.', 'Ảnh có nhiều loại phiên bản sẽ xuất hiện trong các nhóm tương ứng.');
    albumOptions(); renderAlbums(); render();
  }
  document.addEventListener('pointerdown', event => {
    for (const menu of document.querySelectorAll('.photo-library-more[open]')) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || editDialog.open) return;
    const menu = document.querySelector('.photo-library-more[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); event.preventDefault(); }
  });
  el('photoLibrarySearch').addEventListener('input', render); el('photoLibraryAlbum').addEventListener('change', () => pickAlbum(el('photoLibraryAlbum').value)); el('photoLibrarySort').addEventListener('change', render);
  function clearLibraryFilters() { el('photoLibrarySearch').value = ''; el('libraryModelFilter').value = ''; el('libraryDateFrom').value = ''; el('libraryDateTo').value = ''; favoritesOnly = false; category = 'all'; pickAlbum('all'); }
  el('photoLibraryClearFilters').onclick = () => { clearLibraryFilters(); el('photoLibrarySearch').focus(); };
  for (const id of ['libraryModelFilter','libraryDateFrom','libraryDateTo']) el(id).onchange = render;
  el('libraryAll').onclick = () => switchCollection('all');
  el('libraryFavorites').onclick = () => switchCollection('favorites');
  el('libraryTrash').onclick = () => switchCollection('trash');
  document.querySelector('.library-collections').addEventListener('keydown', event => {
    const tabs = [...document.querySelectorAll('.library-collections [role=tab]')], index = tabs.indexOf(document.activeElement);
    if (index < 0 || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus(); tabs[next].click();
  });
  el('librarySelectVisible').onchange = event => {
    if (event.target.checked) { for (const id of [...visiblePhotoIds].slice(0,100)) selectedPhotos.add(id); }
    else selectedPhotos.clear();
    syncLibrarySelection();
  };
  async function performLibraryAction(action, ids = [...selectedPhotos]) {
    if (selectionBusy || noticeBusy || !ids.length) return;
    if (ids.length > 100) { el('photoLibraryStatus').textContent = text('Select at most 100 photos at a time.', 'Chọn tối đa 100 ảnh mỗi lần.'); return; }
    const run = async () => {
      selectionBusy = true; syncLibrarySelection();
      try {
        if (action === 'download') {
          const response = await fetch('/api/images/bulk-download', {method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
          if (!response.ok) throw new Error((await response.json()).message || 'Download failed.');
          const url = URL.createObjectURL(await response.blob());
          const link = document.createElement('a'); link.href = url; link.download = 'photo-library.zip'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),60000);
        } else if (action === 'permanent') {
          for (const id of ids) {
            await api(`/api/images/trash/${id}`,{method:'DELETE'}); selectedPhotos.delete(id);
            if (libraryNotice) { libraryNotice.ids = libraryNotice.ids.filter(value => value !== id); if (!libraryNotice.ids.length) libraryNotice = null; renderNotice(); }
          }
        } else {
          await jsonRequest('/api/images/bulk','POST',{ids,action,...(action === 'move' ? {album_id:el('libraryMoveAlbum').value ? Number(el('libraryMoveAlbum').value) : null} : {})});
          ids.forEach(id => selectedPhotos.delete(id));
          if (action === 'trash' || action === 'restore') showNotice(action, ids);
        }
      } catch (error) { if (action === 'permanent') await refresh(); throw error; }
      finally { selectionBusy = false; syncLibrarySelection(); }
    };
    if (['share','trash','permanent'].includes(action)) {
      const photoCount = `${ids.length} ${ids.length === 1 ? 'photo' : 'photos'}`;
      const title = action === 'permanent' ? text('Permanently delete these photos?', 'Xóa vĩnh viễn các ảnh này?') : action === 'share' ? text('Share selected photos?', 'Chia sẻ ảnh đã chọn?') : text('Move photos to Recently deleted?', 'Chuyển ảnh vào mục đã xóa?');
      const message = action === 'permanent' ? text(`${photoCount} and every version will be deleted permanently. They cannot be recovered.`, `${ids.length} ảnh cùng mọi phiên bản sẽ bị xóa vĩnh viễn. Không thể khôi phục.`) : action === 'share' ? text('The current version of each selected photo will be visible in Shared Images.', 'Phiên bản hiện tại của mỗi ảnh đã chọn sẽ hiển thị trong Ảnh chia sẻ.') : text(`${photoCount} and all their versions will move to Recently deleted. You can recover them there. Shared versions will be unpublished.`, `${ids.length} ảnh cùng mọi phiên bản sẽ chuyển vào mục đã xóa. Bạn có thể khôi phục tại đó. Các phiên bản đã chia sẻ sẽ ngừng hiển thị.`);
      editPhoto({title,message,accept:action === 'permanent' ? text('Delete permanently','Xóa vĩnh viễn') : action === 'share' ? text('Share','Chia sẻ') : text('Move to Recently deleted','Chuyển vào mục đã xóa'),danger:action === 'permanent'},run);
    } else { try { await run(); if (action !== 'download') await refresh(); } catch (error) { await refresh(); el('photoLibraryStatus').textContent = error.message; } }
  }
  document.querySelectorAll('[data-library-action]').forEach(button => { button.onclick = () => performLibraryAction(button.dataset.libraryAction); });
  document.querySelectorAll('[data-layout]').forEach(button => { button.onclick = () => { layout = button.dataset.layout; localStorage.setItem('your_images_layout', layout === 'grid' ? 'tile' : layout); render(); }; });
  for (const [id, key] of [['libraryGroupByType', 'photoStudio.libraryGrouped'], ['libraryShowVersions', 'your_images_all_versions'], ['libraryShowDetails', 'show_image_metadata']]) {
    el(id).onchange = () => { localStorage.setItem(key, String(el(id).checked)); render(); };
  }
  el('libraryAlbumCreate').onsubmit = async event => {
    event.preventDefault(); const name = el('libraryAlbumName').value.trim(); if (!name) return;
    const button = el('libraryAlbumCreate').querySelector('button'); button.disabled = true;
    try { const album = await jsonRequest('/api/images/albums', 'POST', { name }); el('libraryAlbumName').value = ''; await refresh(); pickAlbum(album.id); }
    catch (error) { el('photoLibraryStatus').textContent = error.message; }
    finally { button.disabled = false; }
  };
  window.refreshRestorationImages = refresh;
  el('photoLibraryRefresh').onclick = refresh;
  el('heroLogout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login.html'; };
  el('languageToggle').value = localStorage.getItem('ui_language') === 'vi' ? 'vi' : 'en'; document.documentElement.lang = el('languageToggle').value;
  el('languageToggle').onchange = event => { document.documentElement.lang = event.target.value; localStorage.setItem('ui_language', event.target.value); };
  new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  translate();
  (async () => {
    try {
      const user = await api('/api/auth/me');
      if (user.force_password_change) { location.href = '/photo-tools.html'; return; }
      const adminLink = document.querySelector('.section-nav a[href="/admin.html"]');
      if (adminLink) adminLink.hidden = String(user.role).toLowerCase() !== 'admin';
      el('heroLogout').hidden = false;
    }
    catch (error) { if ([401, 403].includes(error.status)) location.href = '/login.html?next=%2Flibrary.html'; else el('photoLibraryStatus').textContent = error.message; return; }
    await refresh();
  })();
})();
