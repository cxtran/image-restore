(() => {
  const el = id => document.getElementById(id);
  let photos = [], albums = [], category = 'all', loaded = false;
  const selectedVersions = new Map();
  let albumFilter = String(new URLSearchParams(location.search).get('album') || localStorage.getItem('album_filter') || 'all').replace(/^id:/, '');
  let layout = localStorage.getItem('your_images_layout') || 'tile';
  layout = ['masonry', 'list'].includes(layout) ? layout : 'grid';
  el('libraryGroupByType').checked = localStorage.getItem('photoStudio.libraryGrouped') === 'true';
  el('libraryShowVersions').checked = localStorage.getItem('your_images_all_versions') === 'true';
  el('libraryShowDetails').checked = localStorage.getItem('show_image_metadata') !== 'false';
  const vi = () => document.documentElement.lang === 'vi';
  const text = (en, vn) => vi() ? vn : en;
  const labels = () => ({ all: text('All photos', 'Tất cả ảnh'), restored: text('Restored', 'Đã khôi phục'), generated: text('Generated', 'Ảnh được tạo'), uploaded: text('Uploaded', 'Ảnh tải lên'), prepared: text('Scans & prepared', 'Ảnh quét & đã chuẩn bị') });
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
      const cover = members.find(photo => Number(photo.id) === Number(album.cover_image_id)) || members[0];
      const card = document.createElement('article'); card.className = 'photo-library-album-card';
      const open = document.createElement('button'); open.type = 'button'; open.setAttribute('aria-label', `${text('Open album', 'Mở album')}: ${album.name}`);
      if (cover) {
        const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
        const latest = PhotoLibraryGroups.latestPhotos([cover])[0];
        loadSlideshowImage(image, { path: latest.version.file_path, thumbnail_path: latest.version.file_path === cover.original_path && String(cover.icon_path || '').startsWith('/uploads/icons/') ? cover.icon_path : '' }); open.append(image);
      } else { const empty = document.createElement('span'); empty.className = 'photo-library-album-empty'; empty.textContent = text('No photos yet', 'Chưa có ảnh'); open.append(empty); }
      const name = document.createElement('strong'); name.textContent = album.name; open.append(name);
      open.onclick = () => { pickAlbum(album.id); el('siteContent').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      const label = document.createElement('label'); label.textContent = text('Cover photo', 'Ảnh bìa');
      const select = document.createElement('select'); select.setAttribute('aria-label', `${label.textContent}: ${album.name}`);
      select.add(new Option(text('Automatic (newest photo)', 'Tự động (ảnh mới nhất)'), ''));
      members.forEach(photo => select.add(new Option(photo.original_name || `Photo ${photo.id}`, String(photo.id))));
      select.value = members.some(photo => Number(photo.id) === Number(album.cover_image_id)) ? String(album.cover_image_id) : '';
      select.disabled = !members.length;
      select.onchange = async () => {
        select.disabled = true;
        try { await jsonRequest(`/api/images/albums/${album.id}/cover`, 'POST', { image_id: select.value ? Number(select.value) : null }); await refresh(); }
        catch (error) { el('photoLibraryStatus').textContent = error.message; renderAlbums(); }
      };
      label.append(select); card.append(open, label); grid.append(card);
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
    const save = el('photoLibraryDialogSave'); save.textContent = accept || text('Save', 'Lưu'); save.classList.toggle('danger', danger);
    save.onclick = async () => {
      save.disabled = true; el('photoLibraryDialogCancel').disabled = true;
      try { await action(input?.value); editDialog.close(); await refresh(); }
      catch (error) { el('photoLibraryDialogError').textContent = error.message; }
      finally { save.disabled = false; el('photoLibraryDialogCancel').disabled = false; }
    };
    editDialog.showModal(); (input || el('photoLibraryDialogCancel')).focus();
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
    if (Number(version.version_num) > 1) button(text('Delete this version', 'Xóa phiên bản này'), () => editPhoto({ title: text('Delete version?', 'Xóa phiên bản?'), message: `${text('Version', 'Phiên bản')} ${version.version_num} · ${photo.original_name}`, accept: text('Delete version', 'Xóa phiên bản'), danger: true }, () => jsonRequest(`/api/images/${photo.id}/versions`, 'DELETE', { versions: [Number(version.version_num)] })));
    button(text('Delete photo', 'Xóa ảnh'), () => editPhoto({ title: text('Delete photo?', 'Xóa ảnh?'), message: text('This deletes the photo and all its saved versions.', 'Thao tác này xóa ảnh và mọi phiên bản đã lưu.'), accept: text('Delete photo', 'Xóa ảnh'), danger: true }, () => api(`/api/images/${photo.id}`, { method: 'DELETE' })));
    menu.addEventListener('click', event => { if (event.target.closest('button,a')) more.open = false; });
    more.addEventListener('toggle', () => { if (more.open) for (const other of document.querySelectorAll('.photo-library-more[open]')) if (other !== more) other.open = false; });
    more.append(toggle, menu); return more;
  }
  function cardFor({ photo, version, count }, kind) {
    const selectionKey = `${kind}:${photo.id}`;
    version = photo.versions?.find(saved => saved.file_path && Number(saved.version_num) === selectedVersions.get(selectionKey)) || version;
    const card = document.createElement('article'); card.className = 'photo-library-card';
    const open = document.createElement('button'); open.type = 'button';
    open.setAttribute('aria-label', `${text('Open', 'Mở')}: ${photo.original_name || 'Photo'}, ${text('version', 'phiên bản')} ${version.version_num}`);
    const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
    const thumbnail = version.file_path === photo.original_path && String(photo.icon_path || '').startsWith('/uploads/icons/') ? photo.icon_path : '';
    loadSlideshowImage(image, { path: version.file_path, thumbnail_path: thumbnail }); open.append(image);
    const view = () => window.LibraryPhotoViewer.open({ row: photo, filePath: version.file_path, download });
    open.onclick = view;
    const copy = document.createElement('div'); copy.className = 'photo-library-card-copy';
    const title = document.createElement('h3'); title.textContent = photo.original_name || text('Untitled photo', 'Ảnh chưa đặt tên'); title.title = title.textContent;
    const detail = document.createElement('p'); detail.textContent = `${text('Version', 'Phiên bản')} ${version.version_num} · ${count} ${text('versions', 'phiên bản')}${photo.album_name ? ` · ${photo.album_name}` : ''}`;
    detail.hidden = !el('libraryShowDetails').checked;
    const actions = document.createElement('div');
    const versions = document.createElement('button'); versions.type = 'button'; versions.textContent = text('View all versions', 'Xem mọi phiên bản'); versions.onclick = view;
    const save = document.createElement('a'); save.href = `/api/images/${photo.id}/download?version=${version.version_num}`; save.textContent = text('Download', 'Tải xuống');
    const restore = document.createElement('a'); restore.href = `/photo-tools.html?photo=${photo.id}`; restore.textContent = text('Restore', 'Khôi phục');
    actions.append(versions, save, restore, photoActions(photo, version)); copy.append(title, detail);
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
    if (el('libraryShowDetails').checked && photo.caption) { const caption = document.createElement('p'); caption.className = 'photo-library-caption'; caption.textContent = photo.caption; copy.append(caption); }
    if (el('libraryShowVersions').checked) {
      const gallery = document.createElement('div'); gallery.className = 'photo-library-version-gallery'; gallery.setAttribute('role', 'group'); gallery.setAttribute('aria-label', `${text('Versions', 'Phiên bản')}: ${photo.original_name}`);
      [...(photo.versions || [])].filter(version => version.file_path).sort((a, b) => Number(a.version_num) - Number(b.version_num)).forEach(saved => {
        const tile = document.createElement('div'); tile.className = 'photo-library-version';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'photo-library-version-image'; button.setAttribute('aria-label', `${text('Open version', 'Mở phiên bản')} ${saved.version_num}: ${photo.original_name}`);
        const thumb = document.createElement('img'); thumb.alt = ''; thumb.loading = 'lazy';
        loadSlideshowImage(thumb, { path: saved.file_path, thumbnail_path: saved.file_path === photo.original_path && String(photo.icon_path || '').startsWith('/uploads/icons/') ? photo.icon_path : '' }); button.append(thumb);
        button.onclick = () => window.LibraryPhotoViewer.open({ row: photo, filePath: saved.file_path, download });
        const row = document.createElement('div'); const label = document.createElement('span'); label.textContent = `${text('Version', 'Phiên bản')} ${saved.version_num}`;
        row.append(label, photoActions(photo, saved)); tile.append(button, row); gallery.append(tile);
      });
      copy.append(gallery);
    }
    copy.append(actions); card.append(open, copy);
    card.dataset.kind = kind; return card;
  }
  function render() {
    const names = labels(), query = el('photoLibrarySearch').value.trim().toLocaleLowerCase(), album = el('photoLibraryAlbum').value;
    const visible = photos.filter(photo => {
      if (album === 'none' && photo.album_id) return false;
      if (!['all', 'none'].includes(album) && String(photo.album_id) !== album) return false;
      return !query || `${photo.original_name || ''} ${photo.caption || ''} ${photo.album_name || ''}`.toLocaleLowerCase().includes(query);
    });
    const groups = PhotoLibraryGroups.groupPhotos(visible);
    const tabs = el('libraryCategories'); tabs.replaceChildren();
    for (const [key, name] of Object.entries(names)) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.category = key;
      button.setAttribute('aria-pressed', String(category === key)); button.append(document.createTextNode(name));
      const count = document.createElement('span'); count.textContent = String(key === 'all' ? visible.length : groups[key].length); button.append(count);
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
      const count = document.createElement('span'); count.textContent = `${cards.length} ${text('photos', 'ảnh')}`; header.append(title, count);
      const grid = document.createElement('div'); grid.className = 'photo-library-grid';
      cards.forEach(card => { grid.append(cardFor(card, kind)); shown++; shownPhotos.add(card.photo.id); });
      section.append(header, grid); container.append(section);
    }
    if (!shown) {
      const empty = document.createElement('p'); empty.className = 'photo-library-empty';
      empty.textContent = photos.length ? text('No photos match these filters.', 'Không có ảnh phù hợp với bộ lọc.') : text('Your library is empty. Upload a photo in Restore or create an image in Generate.', 'Thư viện trống. Tải ảnh lên trong Khôi phục hoặc tạo ảnh mới trong Tạo ảnh.');
      container.append(empty);
    }
    el('photoLibraryStatus').textContent = `${shownPhotos.size} / ${photos.length} ${text('photos', 'ảnh')}`;
  }
  async function refresh() {
    el('photoLibraryRefresh').disabled = true;
    el('photoLibraryStatus').textContent = text('Loading library…', 'Đang tải thư viện…');
    try { [photos, albums] = await Promise.all([api('/api/images'), api('/api/images/albums')]); loaded = true; albumOptions(); renderAlbums(); render(); }
    catch (error) { el('photoLibraryStatus').textContent = error.message; }
    finally { el('photoLibraryRefresh').disabled = false; }
  }
  function translate() {
    for (const [id, en, vn] of [['libraryGroupByType', ' Group by type', ' Nhóm theo loại'], ['libraryShowVersions', ' Show all versions', ' Hiện mọi phiên bản'], ['libraryShowDetails', ' Photo details', ' Chi tiết ảnh']]) el(id).nextSibling.textContent = text(en, vn);
    const layoutNames = { grid: text('▦ Grid', '▦ Lưới'), masonry: text('▥ Masonry', '▥ Xếp ảnh'), list: text('☷ List', '☷ Danh sách') };
    document.querySelectorAll('[data-layout]').forEach(button => { button.textContent = layoutNames[button.dataset.layout]; });
    el('libraryAlbums').querySelector('summary').firstChild.textContent = text('Albums ', 'Album ');
    el('libraryAlbumCreate').querySelector('label').textContent = text('New album', 'Album mới');
    el('libraryAlbumCreate').querySelector('button').textContent = text('Create album', 'Tạo album');
    el('libraryAlbumName').placeholder = text('Album name', 'Tên album');
    el('photoLibraryDialogCancel').textContent = text('Cancel', 'Hủy');
    el('photoLibrarySearchLabel').textContent = text('Search', 'Tìm kiếm');
    el('photoLibrarySearch').placeholder = text('Search photos, captions or albums…', 'Tìm ảnh, chú thích hoặc album…');
    el('photoLibraryAlbumLabel').textContent = text('Album', 'Album'); el('photoLibrarySortLabel').textContent = text('Sort', 'Sắp xếp');
    const options = el('photoLibrarySort').options; options[0].textContent = text('Newest first', 'Mới nhất trước'); options[1].textContent = text('Oldest first', 'Cũ nhất trước'); options[2].textContent = text('Name A–Z', 'Tên A–Z');
    el('photoLibraryHelp').textContent = text('Grouped by saved versions. A photo can appear in more than one group.', 'Nhóm theo các phiên bản đã lưu. Một ảnh có thể xuất hiện trong nhiều nhóm.');
    albumOptions(); renderAlbums(); render();
  }
  el('photoLibrarySearch').addEventListener('input', render); el('photoLibraryAlbum').addEventListener('change', () => pickAlbum(el('photoLibraryAlbum').value)); el('photoLibrarySort').addEventListener('change', render);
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
  document.addEventListener('click', event => { for (const menu of document.querySelectorAll('.photo-library-more[open]')) if (!menu.contains(event.target)) menu.open = false; });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') for (const menu of document.querySelectorAll('.photo-library-more[open]')) { menu.open = false; menu.querySelector('summary').focus(); } });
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
