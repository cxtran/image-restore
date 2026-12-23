(() => {
  'use strict';
  if (!document.body.classList.contains('page-your')) return;
  const upload = document.getElementById('panelUpload');
  const panel = document.getElementById('panelImages');
  if (!upload || !panel) return;
  const intro = document.createElement('div'); intro.className = 'library-upload-intro';
  const copy = document.createElement('div');
  const hint = document.createElement('p'); hint.className = 'library-upload-hint';
  copy.append(document.getElementById('uploadTitle'), hint); intro.append(copy); upload.prepend(intro);
  const uploadControls=document.createElement('div');uploadControls.className='library-upload-controls';
  const primaryActions=document.createElement('div');primaryActions.className='library-task-grid';
  function taskIcon(button,path){
    button.classList.add('library-task');
    const label=button.textContent;
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg><span></span>';
    button.querySelector('span').textContent=label;
  }
  const uploadTask=document.createElement('button');uploadTask.type='button';uploadTask.id='libraryUploadTask';
  taskIcon(uploadTask,'M12 16V3M7 8l5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5');
  uploadTask.addEventListener('click',()=>document.getElementById('photo').click());
  const launchEditor=document.createElement('button');launchEditor.type='button';launchEditor.id='openImageEnhancement';
  let requestedRestorePhoto = Number(new URLSearchParams(location.search).get('photo'));
  launchEditor.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-6M3 17l5-5 5 5 3-3 4 4M18 2l1.3 3.7L23 7l-3.7 1.3L18 12l-1.3-3.7L13 7l3.7-1.3Z"/></svg><span></span>';
  launchEditor.addEventListener('click',()=>{
    const selected=state.images.find(row=>Number(row.id)===requestedRestorePhoto)||state.images.find(row=>Number(row.id)===Number(state.selectedImageId));
    requestedRestorePhoto = 0;
    if (selected) {
      state.selectedImageId = selected.id;
      const picker = document.getElementById('photoToolsSource');
      if (picker) picker.value = String(selected.id);
    }
    window.ImageEnhancement.open(selected?{...selected,photo:selected.original_path.split('/').pop()}:undefined);
  });
  launchEditor.classList.add('library-task');
  const restoreTask=document.createElement('button');restoreTask.type='button';restoreTask.id='libraryRestoreTask';
  taskIcon(restoreTask,'M4 20l12-12M14 4l1-3 1 3 3 1-3 1-1 3-1-3-3-1M4 5h5M6 3v4');
  restoreTask.addEventListener('click',()=>{
    launchEditor.click();
    const action=document.getElementById('restoreAction');action.value='restore';action.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const fileControls=upload.querySelector('.grid-3');fileControls.hidden=true;
  primaryActions.append(launchEditor,restoreTask);
  uploadControls.append(primaryActions);upload.append(uploadControls);
  if (document.body.classList.contains('page-photo-tools')) {
    const sourceLabel = document.createElement('label');
    sourceLabel.className = 'library-tools-source';
    const sourceText = document.createElement('span');
    const source = document.createElement('select'); source.id = 'photoToolsSource';
    const sourceActions=document.createElement('div');sourceActions.className='photo-tools-source-actions';
    sourceLabel.append(sourceText, source); sourceActions.append(uploadTask,sourceLabel);uploadControls.prepend(sourceActions);
    const syncSource = () => {
      const vi = document.documentElement.lang === 'vi';
      sourceText.textContent = vi ? 'Chọn ảnh từ thư viện' : 'Choose from Library';
      source.setAttribute('aria-label', sourceText.textContent);
      source.replaceChildren(new Option(vi ? 'Tải ảnh mới hoặc chọn ảnh trong thư viện' : 'Upload a new photo or choose from your library', ''));
      for (const photo of state.images) source.add(new Option(photo.original_name || `Photo ${photo.id}`, String(photo.id)));
      source.value = state.selectedImageId ? String(state.selectedImageId) : '';
    };
    source.onchange = () => {
      state.selectedImageId = source.value ? Number(source.value) : null;
    };
    document.addEventListener('library:refreshed', syncSource);
    new MutationObserver(syncSource).observe(document.documentElement, {attributes:true,attributeFilter:['lang']});
    syncSource();
    const back = document.createElement('a'); back.href = '/library.html'; back.className = 'library-tools-back';
    back.textContent = 'Open library →'; sourceActions.append(back);
    let restoreOpened = false;
    const openRestore = () => {
      const tool = new URLSearchParams(location.search).get('tool');
      if (restoreOpened || (!requestedRestorePhoto && !['enhance','restore','batch','scan'].includes(tool)) || !state.currentUser || !state.albumDataLoaded || !window.ImageEnhancement) return;
      restoreOpened = true;
      if (tool === 'batch' || tool === 'scan') {
        const button = document.getElementById(tool === 'batch' ? 'libraryBatchTask' : 'libraryScanTask');
        if (button) button.click();
        return;
      }
      const editOriginal = new URLSearchParams(location.search).get('edit') === 'original';
      if (editOriginal) {
        const photo = state.images.find(row => Number(row.id) === requestedRestorePhoto);
        if (photo) {
          loadImageAsFile(photo.original_path, photo.original_name || 'original.jpg').then(file => {
            openCropModal(URL.createObjectURL(file), { mode: 'edit-original', imageId: photo.id, sourceFile: file, caption: photo.caption || '' });
          }).catch(error => log(error.message));
          return;
        }
      }
      (tool === 'restore' ? restoreTask : launchEditor).click();
      const version = Number(new URLSearchParams(location.search).get('version'));
      if (version > 1) void window.ImageEnhancement.loadSavedVersion(version);
    };
    document.addEventListener('library:refreshed', openRestore);
    openRestore();
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const paths=['M3 6h13v15H3ZM7 3h13v14M7 11h5M7 15h5','M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 7h10v10H7Z'];
    [...upload.children].filter(child=>child.tagName==='BUTTON').forEach((button,index)=>{
      button.id=index===0?'libraryBatchTask':'libraryScanTask';taskIcon(button,paths[index]||paths[0]);primaryActions.append(button);
    });
    sync();
  });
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
    document.getElementById('uploadTitle').textContent=vi?'Bắt đầu với một ảnh':'Start with a photo';
    hint.textContent=vi?'Tải ảnh lên hoặc chọn từ thư viện, sau đó chọn công cụ bên dưới.':'Upload a photo or choose one from your library, then select a tool below.';
    uploadTask.querySelector('span').textContent=vi?'Tải ảnh lên':'Upload photo';
    const batch=document.querySelector('#libraryBatchTask span'),scan=document.querySelector('#libraryScanTask span');
    if(batch)batch.textContent=vi?'Khôi phục hàng loạt':'Batch restore';if(scan)scan.textContent=vi?'Chuẩn bị ảnh quét':'Prepare a scan';
    launchEditor.querySelector('span').textContent=vi?'Nâng cấp ảnh':'Enhance photo';
    restoreTask.querySelector('span').textContent=vi?'Khôi phục ảnh':'Restore photo';
    for(const [id,en,vn] of [['openImageEnhancement','Improve detail, lighting, and color','Cải thiện chi tiết, ánh sáng và màu sắc'],['libraryRestoreTask','Repair damage and faded photos','Sửa hư hỏng và ảnh phai màu'],['libraryBatchTask','Process multiple photos together','Xử lý nhiều ảnh cùng lúc'],['libraryScanTask','Crop, straighten, and clean scans','Cắt, căn thẳng và làm sạch ảnh quét']]){
      const button=document.getElementById(id);if(!button)continue;
      let detail=button.querySelector('small');if(!detail){detail=document.createElement('small');button.append(detail);}detail.textContent=vi?vn:en;
    }
    const back=upload.querySelector('.library-tools-back');if(back)back.textContent=vi?'Mở thư viện →':'Open library →';
    description.textContent=vi?'Tất cả ảnh và phiên bản đã lưu, trong một thư viện.':'Your photos and saved versions, together in one library.';
    fields.forEach(([id,en,vn])=>{document.getElementById(id).parentElement.querySelector('span').textContent=vi?vn:en;});
    views.setAttribute('aria-label',vi?'Kiểu hiển thị':'Photo layout');
    definitions.forEach(([value,en,vn])=>{const button=views.querySelector('[data-view="'+value+'"]');button.querySelector('span').textContent=vi?vn:en;button.setAttribute('aria-pressed',String(state.yourLayout===value));if(value==='list')button.title=vi?'Danh sách gọn, hai cột trên màn hình rộng':'Compact list · two columns on wider screens';});
  }
  sync();
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
