async function api(url, options = {}) {
  const res = await fetch(url, { credentials: 'include', ...options });
  const ctype = res.headers.get('content-type') || '';
  const body = ctype.includes('application/json') ? await res.json() : null;
  if (!res.ok) throw new Error((body && (body.error || body.message)) || `HTTP ${res.status}`);
  return body;
}

const state = {
  user: null,
  availableShared: [],
  availableMine: [],
  selected: [],
  music: [],
  selectedMusic: [],
  privateShows: [],
  sourceMode: 'mine',
  myAlbumFilter: 'all',
  editingPrivateId: null,
  draggingSelectedKey: null,
  suppressCardClick: false,
  pendingDeleteId: null,
  pendingDeleteName: ''
};

const heroUserEl = document.getElementById('heroUser');
const heroLogoutBtnEl = document.getElementById('heroLogout');
const availableGridEl = document.getElementById('availableGrid');
const selectedGridEl = document.getElementById('selectedGrid');
const selectedCountEl = document.getElementById('selectedCount');
const builderStatusEl = document.getElementById('builderStatus');
const searchSharedEl = document.getElementById('searchShared');
const sourceModeEl = document.getElementById('sourceMode');
const myAlbumFilterEl = document.getElementById('myAlbumFilter');
const musicGridEl = document.getElementById('musicGrid');
const musicUploadEl = document.getElementById('musicUpload');
const privateListEl = document.getElementById('privateList');
const createSlideshowModalEl = document.getElementById('createSlideshowModal');
const modalTitleEl = document.getElementById('modalTitle');
const savePrivateBtnEl = document.getElementById('savePrivate');
const slideshowNameEl = document.getElementById('slideshowName');
SlideshowTransitions.populate(document.getElementById('builderEffect'));
document.getElementById('builderRepeatMode').onchange=()=>{document.getElementById('builderRepeatCountWrap').hidden=document.getElementById('builderRepeatMode').value!=='count';};
function syncBuilderRepeat(){const mode=document.getElementById('builderRepeatMode').value,count=document.getElementById('builderRepeatCount').value,button=document.getElementById('builderRepeatCycle');const label=mode==='always'?'Always':mode==='once'?'1':count;button.textContent='🔁 '+label;button.title=`Repeat: ${label} · click to change`;button.setAttribute('aria-label',button.title);}
document.getElementById('builderRepeatCycle').onclick=()=>{const next=SlideshowRepeat.cycle({repeatMode:document.getElementById('builderRepeatMode').value,repeatCount:document.getElementById('builderRepeatCount').value});document.getElementById('builderRepeatMode').value=next.repeatMode;document.getElementById('builderRepeatCount').value=String(next.repeatCount);syncBuilderRepeat();};syncBuilderRepeat();
const deleteSlideshowModalEl = document.getElementById('deleteSlideshowModal');
const deleteSlideshowMessageEl = document.getElementById('deleteSlideshowMessage');

function log(msg) {
  if (builderStatusEl) builderStatusEl.textContent = String(msg || '');
}

function setUserUI(user) {
  state.user = user || null;
  if (heroUserEl) {
    heroUserEl.textContent = user && user.email ? `Signed in as ${user.email}` : '';
    heroUserEl.hidden = !(user && user.email);
  }
  if (heroLogoutBtnEl) {
    heroLogoutBtnEl.hidden = !(user && user.email);
  }
}

function toSlideKey(row) {
  return `${row.image_id}:${row.version_num}`;
}

function buildRuntimeConfig() {
  const now = new Date();
  const typedName = String(slideshowNameEl?.value || '').trim();
  const name = typedName || `Slideshow ${now.toISOString().slice(0, 19).replace('T', ' ')}`;
  const speed = Math.max(1,Math.min(30,Number(document.getElementById('builderSlideDuration').value)||5));
  const effect = SlideshowTransitions.normalize(document.getElementById('builderEffect').value);
  const showCaption = false;
  return {
    name,
    speedSeconds: speed,
    effect,
    transitionDuration:Number(document.getElementById('builderTransitionDuration').value)||650,
    fitMode:document.getElementById('builderFitMode').value,
    keepFraming:document.getElementById('builderKeepFraming').checked,
    ...SlideshowRepeat.normalize({repeatMode:document.getElementById('builderRepeatMode').value,repeatCount:document.getElementById('builderRepeatCount').value}),
    showCaption,
    slides: state.selected.map((x) => ({ ...x })),
    music: state.selectedMusic.map((x) => ({ ...x }))
  };
}

function createSlideCard(row, selected, index = 0) {
  const card = document.createElement('div');
  card.className = `slideshow-card${selected ? ' selected' : ''}`;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `${selected ? 'Remove' : 'Add'} ${row.name || 'photo'}, version ${row.version_num || 1}`);
  const frame = document.createElement('div');
  frame.className = 'slideshow-film-frame';
  const image = document.createElement('img');
  loadSlideshowImage(image, row);
  image.alt = '';
  image.loading = 'lazy';
  frame.appendChild(image);
  const copy = document.createElement('div');
  copy.className = 'slideshow-card-copy';
  const title = document.createElement('strong');
  title.textContent = row.caption || row.name || 'Untitled photo';
  title.title = title.textContent;
  const detail = document.createElement('span');
  detail.textContent = `${selected ? `Slide ${index + 1} · ` : ''}Version ${row.version_num || 1}${row.owner ? ` · ${row.owner}` : ''}`;
  copy.append(title, detail);
  const action = document.createElement('span');
  action.className = 'slideshow-card-indicator';
  action.textContent = selected ? '×' : '+';
  action.setAttribute('aria-hidden', 'true');
  card.append(frame, copy, action);
  card.addEventListener('keydown', event => {
    if (event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); card.click(); }
  });
  return card;
}

function renderSelected() {
  if (!selectedGridEl) return;
  selectedGridEl.innerHTML = '';
  if (selectedCountEl) selectedCountEl.textContent = `Slides: ${state.selected.length}`;

  if (!state.selected.length) selectedGridEl.textContent = 'Your selected slides will appear here.';
  state.selected.forEach((row, index) => {
    const card = createSlideCard(row, true, index);
    const versions = new Map();
    [...state.availableShared, ...state.availableMine, row].forEach((candidate) => {
      if (Number(candidate.image_id) === Number(row.image_id)) {
        versions.set(toSlideKey(candidate), candidate);
      }
    });
    const versionButtons = document.createElement('div');
    versionButtons.className = 'slideshow-version-buttons';
    versionButtons.setAttribute('role', 'group');
    versionButtons.setAttribute('aria-label', `Version to play for slide ${index + 1}, ${row.name || 'photo'}`);
    versionButtons.addEventListener('click', event => event.stopPropagation());
    versionButtons.addEventListener('dragstart', event => { event.preventDefault(); event.stopPropagation(); });
    [...versions.values()]
      .sort((a, b) => Number(a.version_num) - Number(b.version_num))
      .forEach((candidate) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'slideshow-version-button';
        button.dataset.versionKey = toSlideKey(candidate);
        button.textContent = String(candidate.version_num);
        button.title = `Version ${candidate.version_num}${Number(candidate.version_num) === 1 ? ' (Original)' : ''}`;
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(toSlideKey(candidate) === toSlideKey(row)));
        button.disabled = state.selected.some((slide, slideIndex) => slideIndex !== index && toSlideKey(slide) === toSlideKey(candidate));
        button.addEventListener('click', () => {
          if (button.disabled) return;
          state.selected[index] = { ...candidate, key: toSlideKey(candidate) };
          renderSelected();
          renderAvailable();
          const buttons = selectedGridEl.children[index]?.querySelectorAll('.slideshow-version-button');
          [...(buttons || [])].find(item => item.dataset.versionKey === toSlideKey(candidate))?.focus();
        });
        versionButtons.appendChild(button);
      });
    card.querySelector('.slideshow-card-copy').appendChild(versionButtons);
    card.draggable = true;
    card.dataset.key = row.key;
    card.addEventListener('click', () => {
      if (state.suppressCardClick) return;
      const selectedIndex = state.selected.findIndex((x) => x.key === row.key);
      if (selectedIndex >= 0) {
        state.selected.splice(selectedIndex, 1);
      }
      renderSelected();
      renderAvailable();
    });
    card.addEventListener('dragstart', (e) => {
      state.draggingSelectedKey = row.key;
      card.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.key);
      }
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      state.draggingSelectedKey = null;
      state.suppressCardClick = true;
      setTimeout(() => {
        state.suppressCardClick = false;
      }, 120);
    });
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (!state.draggingSelectedKey || state.draggingSelectedKey === row.key) return;
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', () => {
      card.classList.remove('drag-over');
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drag-over');
      const draggingKey = state.draggingSelectedKey || e.dataTransfer?.getData('text/plain');
      if (!draggingKey || draggingKey === row.key) return;
      const fromIndex = state.selected.findIndex((x) => x.key === draggingKey);
      const toIndex = state.selected.findIndex((x) => x.key === row.key);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
      const [moved] = state.selected.splice(fromIndex, 1);
      state.selected.splice(toIndex, 0, moved);
      state.suppressCardClick = true;
      setTimeout(() => {
        state.suppressCardClick = false;
      }, 120);
      renderSelected();
      renderAvailable();
    });
    selectedGridEl.appendChild(card);
  });

}

function renderAvailable() {
  if (!availableGridEl) return;
  availableGridEl.innerHTML = '';

  const q = String(searchSharedEl?.value || '').trim().toLowerCase();
  let sourceRows = state.sourceMode === 'shared' ? state.availableShared : state.availableMine;
  if (state.sourceMode === 'mine' && state.myAlbumFilter !== 'all') {
    if (state.myAlbumFilter === 'none') {
      sourceRows = sourceRows.filter((row) => !row.album_id);
    } else if (state.myAlbumFilter.startsWith('id:')) {
      const albumId = Number(state.myAlbumFilter.slice(3));
      sourceRows = sourceRows.filter((row) => Number(row.album_id) === albumId);
    }
  }
  const selectedSet = new Set(state.selected.map((x) => x.key));
  sourceRows
    .filter((row) => {
      if (selectedSet.has(row.key)) return false;
      if (!q) return true;
      const hay = `${row.name} ${row.caption} ${row.owner}`.toLowerCase();
      return hay.includes(q);
    })
    .forEach((row) => {
      const card = createSlideCard(row, false);
      card.addEventListener('click', () => {
        if (state.suppressCardClick) return;
        state.selected.push({ ...row });
        renderAvailable();
        renderSelected();
      });
      availableGridEl.appendChild(card);
    });
  if (!availableGridEl.children.length) availableGridEl.textContent = 'No matching photos available.';
}

function renderMusic() {
  if (!musicGridEl) return;
  musicGridEl.innerHTML = '';
  const trackKey = track => track.audio_id || track.url;
  const selectedSet = new Set(state.selectedMusic.map(trackKey));
  state.music.forEach((track) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `music-tile ${selectedSet.has(trackKey(track)) ? 'selected' : ''}`;
    tile.textContent = `${track.audio_id ? '✦ ' : ''}${track.name}`;
    tile.setAttribute('aria-pressed', String(selectedSet.has(trackKey(track))));
    tile.addEventListener('click', async () => {
      const idx = state.selectedMusic.findIndex((x) => trackKey(x) === trackKey(track));
      if (idx >= 0) state.selectedMusic.splice(idx, 1);
      else {
        tile.disabled = true;
        try { state.selectedMusic.push(track.audio_id ? await api(`/api/audio/${track.audio_id}/share`, { method: 'POST' }) : track); }
        catch (error) { log(error.message); tile.disabled = false; return; }
      }
      renderMusic();
    });
    musicGridEl.appendChild(tile);
  });
}

function renderPrivateList() {
  if (!privateListEl) return;
  privateListEl.innerHTML = '';
  const countEl=document.getElementById('slideshowSavedCount');if(countEl)countEl.textContent=String(state.privateShows.length);
  if (!state.privateShows.length) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.className='slideshow-empty';
    const title=document.createElement('strong');title.textContent='Your next story starts here.';
    const hint=document.createElement('p');hint.textContent='Choose photos, add music, and save a slideshow to watch anytime.';
    const create=document.createElement('button');create.type='button';create.textContent='＋ Create your first slideshow';create.onclick=()=>document.getElementById('openCreateModal').click();
    empty.append(title,hint,create);
    privateListEl.appendChild(empty);
    return;
  }
  state.privateShows.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'private-item';
    const date=item.updated_at?new Date(item.updated_at):null;
    const modified=date&&!Number.isNaN(date.getTime())?date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Date unavailable';
    card.innerHTML = `
      <button type="button" class="slideshow-cover" data-action="play"><span class="slideshow-cover-placeholder" aria-hidden="true">▧</span><span class="slideshow-cover-play" aria-hidden="true">▶</span></button>
      <div class="slideshow-card-content"><h3></h3><p class="slideshow-card-meta"></p>
      <div class="slideshow-card-actions">
        <button type="button" class="slideshow-play" data-action="play">▶ Play</button>
        <button type="button" class="ghost" data-action="modify" aria-label="Edit slideshow" title="Edit slideshow">✏️</button>
        <button type="button" class="ghost" data-action="cover" aria-label="Change cover" title="Change cover">🖼️</button>
        <button type="button" class="ghost" data-action="copy-link" aria-label="Copy slideshow link" title="Copy direct link">🔗</button>
        <button type="button" class="ghost" data-action="email" aria-label="Email slideshow link" title="Email slideshow link">📧</button>
        <button type="button" class="ghost slideshow-delete" data-action="delete" aria-label="Delete slideshow" title="Delete slideshow">🗑️</button>
      </div></div>
    `;
    const name=item.name||'Untitled slideshow';card.querySelector('h3').textContent=name;card.querySelector('h3').title=name;
    card.querySelector('.slideshow-card-meta').textContent=`${Number(item.slide_count||0)} slides · Updated ${modified}`;
    if(date&&!Number.isNaN(date.getTime()))card.querySelector('.slideshow-card-meta').title=date.toLocaleString();
    const cover=card.querySelector('.slideshow-cover');cover.setAttribute('aria-label',`Play slideshow: ${name}`);
    {const image=document.createElement('img');image.alt='';image.loading='lazy';if(item.cover?.path)loadSlideshowImage(image,item.cover);else image.src='/media/sample-cover.webp';cover.prepend(image);}
    const directLink=document.createElement('a');
    directLink.href=`/slideshow-player.html?id=${encodeURIComponent(item.id)}`;
    directLink.className='slideshow-direct-link';directLink.textContent='Open link ↗';directLink.title=new URL(directLink.href).href;
    directLink.target='_blank';directLink.rel='noopener';
    directLink.setAttribute('aria-label',`Open slideshow: ${item.name || 'Private Slideshow'}`);
    card.querySelector('.slideshow-card-content').append(directLink);
    card.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'modify') {
        modifyPrivateShow(item.id).catch((err) => log(err.message));
      } else if(action==='email') {
        openSlideshowEmail(item);
      } else if(action==='cover') {
        chooseSlideshowCover(item).catch(error=>log(error.message));
      } else if (action === 'play') {
        playPrivateShow(item.id).catch((err) => log(err.message));
      } else if (action === 'copy-link') {
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(directLink.href).then(()=>log('Slideshow link copied. Anyone with the link can watch without signing in.')).catch(()=>showLink());
        else showLink();
      } else if (action === 'delete') {
        openDeleteSlideshowModal(item.id, item.name);
      }
    });
    function showLink(){
      let input=card.querySelector('.slideshow-copy-fallback');
      if(!input){input=document.createElement('input');input.className='slideshow-copy-fallback';input.readOnly=true;input.setAttribute('aria-label','Slideshow direct URL');input.value=directLink.href;card.querySelector('.slideshow-card-content').append(input);}
      input.focus();input.select();log('Copy the selected slideshow URL.');
    }
    privateListEl.appendChild(card);
  });
}

const emailDialog=document.getElementById('slideshowEmailDialog');
let emailDraft=null,emailSending=false;
const emailField=id=>document.getElementById('slideshowEmail'+id);
function newEmailRequestId(){return globalThis.crypto?.randomUUID?.()||`email_${Date.now()}_${Math.random().toString(36).slice(2)}`;}
function closeSlideshowEmail(){if(!emailSending)emailDialog.close();}
emailField('Cancel').onclick=closeSlideshowEmail;emailField('Close').onclick=closeSlideshowEmail;
emailDialog.addEventListener('cancel',event=>{if(emailSending)event.preventDefault();});
for(const id of ['To','Subject','Message'])emailField(id).addEventListener('input',()=>{if(emailDraft)emailDraft.requestId=newEmailRequestId();});
async function openSlideshowEmail(item){
  emailDraft={id:item.id,requestId:newEmailRequestId()};
  emailField('Title').textContent=`Email: ${item.name||'Slideshow'}`;
  const defaultSubject=`${String(item.name||'Slideshow').replace(/[\r\n]+/g,' ')} — shared with you`;
  emailField('To').value='';emailField('Subject').value=defaultSubject;emailField('Message').value='';
  emailField('Url').href=new URL(`/slideshow-player.html?id=${encodeURIComponent(item.id)}`,location.origin).href;emailField('Url').textContent=emailField('Url').href;emailField('Error').textContent='';emailField('Status').textContent='Checking email availability…';emailField('Send').disabled=true;
  emailDialog.showModal();emailField('To').focus();
  const draft=emailDraft;
  try{
    const settings=await api(`/api/slideshow/private/${encodeURIComponent(item.id)}/email`);
    if(emailDraft!==draft)return;
    if(emailField('Subject').value===defaultSubject)emailField('Subject').value=settings.subject||defaultSubject;
    if(settings.url){emailField('Url').href=settings.url;emailField('Url').textContent=settings.url;}
    emailField('Send').disabled=!settings.configured;
    emailField('Status').textContent=settings.configured?'The recipient receives a link to this slideshow.':'Email sending is not available yet. Your draft can stay here until it is enabled.';
  }catch(error){if(emailDraft===draft){emailField('Status').textContent='';emailField('Error').textContent=error.message;}}
}
emailField('Form').addEventListener('submit',async event=>{
  event.preventDefault();if(emailSending||!emailDraft||emailField('Send').disabled)return;
  emailSending=true;for(const id of ['Send','Cancel','Close','To','Subject','Message'])emailField(id).disabled=true;
  emailField('Error').textContent='';emailField('Status').textContent='Sending email…';
  try{
    const result=await api(`/api/slideshow/private/${encodeURIComponent(emailDraft.id)}/email`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:emailField('To').value.trim(),subject:emailField('Subject').value.trim(),message:emailField('Message').value.trim(),request_id:emailDraft.requestId})});
    emailDialog.close();log(result.message||'Email submitted for delivery.');
  }catch(error){emailField('Status').textContent='';emailField('Error').textContent=error.message;}
  finally{emailSending=false;for(const id of ['Send','Cancel','Close','To','Subject','Message'])emailField(id).disabled=false;}
});

async function chooseSlideshowCover(item){
  const data=await api(`/api/slideshow/private/${encodeURIComponent(item.id)}`),config=data.config;
  const dialog=document.getElementById('slideshowCoverDialog'),choices=document.getElementById('slideshowCoverChoices'),error=document.getElementById('slideshowCoverError');
  const save=document.getElementById('slideshowCoverSave'),cancel=document.getElementById('slideshowCoverCancel');
  let selected=config.cover?.mode==='sample'?{mode:'sample'}:config.cover?.mode==='photo'?{mode:'photo',path:config.cover.path}:{mode:'auto'};
  document.getElementById('slideshowCoverTitle').textContent=`Cover: ${item.name||'Slideshow'}`;choices.replaceChildren();error.textContent='';
  for(const option of [{mode:'auto',name:'Automatic · first slide'},{mode:'sample',name:'Sample cover'},...(config.slides||[]).map((slide,index)=>({...slide,mode:'photo',name:slide.name||`Slide ${index+1}`}))]){
    const button=document.createElement('button');button.type='button';button.className='album-cover-choice';button.setAttribute('aria-label',option.name);
    button.setAttribute('aria-pressed',String(option.mode===selected.mode&&(option.mode!=='photo'||option.path===selected.path)));
    if(option.mode==='photo'){const image=document.createElement('img');image.alt='';image.loading='lazy';loadSlideshowImage(image,option);button.append(image);}
    else if(option.mode==='sample'){const image=document.createElement('img');image.src='/media/sample-cover.webp';image.alt='';button.append(image);}
    else{const symbol=document.createElement('span');symbol.className='album-cover-auto';symbol.textContent='↻';button.append(symbol);}
    const label=document.createElement('span');label.textContent=option.name;button.append(label);
    button.onclick=()=>{if(save.disabled)return;selected={mode:option.mode,...(option.mode==='photo'?{path:option.path}:{})};for(const other of choices.children)other.setAttribute('aria-pressed',String(other===button));};choices.append(button);
  }
  cancel.onclick=()=>dialog.close();dialog.oncancel=event=>{if(save.disabled)event.preventDefault();};
  save.onclick=async()=>{
    save.disabled=true;cancel.disabled=true;error.textContent='';
    try{await api(`/api/slideshow/private/${encodeURIComponent(item.id)}/cover`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(selected)});await loadPrivateShows();renderPrivateList();dialog.close();log('Slideshow cover updated.');}
    catch(err){error.textContent=err.message;}finally{save.disabled=false;cancel.disabled=false;}
  };
  dialog.showModal();choices.querySelector('[aria-pressed=true]')?.focus();
}

function syncMyAlbumFilterOptions() {
  if (!myAlbumFilterEl) return;
  const counts = new Map();
  let uncategorizedCount = 0;
  state.availableMine.forEach((row) => {
    if (row.album_id) {
      const key = `id:${row.album_id}`;
      const entry = counts.get(key) || { name: row.album || `Album ${row.album_id}`, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    } else {
      uncategorizedCount += 1;
    }
  });

  myAlbumFilterEl.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = `All Albums (${state.availableMine.length})`;
  myAlbumFilterEl.appendChild(allOpt);

  if (uncategorizedCount > 0) {
    const noneOpt = document.createElement('option');
    noneOpt.value = 'none';
    noneOpt.textContent = `Uncategorized (${uncategorizedCount})`;
    myAlbumFilterEl.appendChild(noneOpt);
  }

  [...counts.entries()]
    .sort((a, b) => String(a[1].name).localeCompare(String(b[1].name)))
    .forEach(([key, data]) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = `${data.name} (${data.count})`;
      myAlbumFilterEl.appendChild(opt);
    });

  const valid = Array.from(myAlbumFilterEl.options).some((o) => o.value === state.myAlbumFilter);
  state.myAlbumFilter = valid ? state.myAlbumFilter : 'all';
  myAlbumFilterEl.value = state.myAlbumFilter;
  myAlbumFilterEl.hidden = state.sourceMode !== 'mine';
}

async function loadSharedSlides() {
  const rows = await api('/api/images/shared');
  const flat = [];
  rows.forEach((img) => {
    (img.versions || []).forEach((v) => {
      if (!v || !v.file_path) return;
      const row = {
        key: `${img.id}:${v.version_num}`,
        image_id: Number(img.id),
        version_num: Number(v.version_num),
        path: String(v.file_path),
        thumbnail_path: img.current_path === v.file_path ? String(img.icon_path || '') : '',
        name: String(img.original_name || ''),
        caption: String(img.caption || ''),
        owner: String(img.owner_email || '')
      };
      flat.push(row);
    });
  });
  state.availableShared = flat;
}

async function loadMySlides() {
  const rows = await api('/api/images');
  const flat = [];
  rows.forEach((img) => {
    (img.versions || []).forEach((v) => {
      if (!v || !v.file_path) return;
      flat.push({
        key: `${img.id}:${v.version_num}`,
        image_id: Number(img.id),
        version_num: Number(v.version_num),
        path: String(v.file_path),
        thumbnail_path: img.current_path === v.file_path ? String(img.icon_path || '') : '',
        name: String(img.original_name || ''),
        caption: String(img.caption || ''),
        owner: String(state.user?.email || ''),
        album: String(img.album_name || ''),
        album_id: img.album_id ? Number(img.album_id) : null
      });
    });
  });
  state.availableMine = flat;
  syncMyAlbumFilterOptions();
}

async function loadMusic() {
  state.music = await api('/api/slideshow/music');
  state.selectedMusic = state.selectedMusic.filter((x) => state.music.some((m) => x.audio_id ? m.audio_id === x.audio_id : m.url === x.url));
}

async function loadPrivateShows() {
  state.privateShows = await api('/api/slideshow/private');
}

async function requireLogin() {
  try {
    const user = await api('/api/auth/me');
    setUserUI(user);
  } catch (_err) {
    const nextPath = `${window.location.pathname}${window.location.search || ''}`;
    window.location.href = `/login.html?next=${encodeURIComponent(nextPath)}`;
  }
}

function resetBuilderSelection() {
  state.selected = [];
  state.selectedMusic = [];
  state.sourceMode = 'mine';
  state.myAlbumFilter = 'all';
  if (slideshowNameEl) slideshowNameEl.value = '';
  if (sourceModeEl) sourceModeEl.value = 'mine';
  syncMyAlbumFilterOptions();
  renderSelected();
  renderAvailable();
  renderMusic();
}

function openCreateModal() {
  document.getElementById('builderRepeatMode').value='always';document.getElementById('builderRepeatCount').value='2';document.getElementById('builderRepeatCountWrap').hidden=true;
  syncBuilderRepeat();
  document.getElementById('builderFitMode').value='fit';document.getElementById('builderKeepFraming').checked=true;
  document.getElementById('builderEffect').value='fade';
  document.getElementById('builderTransitionDuration').value='650';
  document.getElementById('builderSlideDuration').value='5';
  state.editingPrivateId = null;
  if (modalTitleEl) modalTitleEl.textContent = 'Create Slideshow';
  if (savePrivateBtnEl) savePrivateBtnEl.textContent = 'Save';
  resetBuilderSelection();
  if (createSlideshowModalEl) createSlideshowModalEl.hidden = false;
}

function closeCreateModal() {
  if (createSlideshowModalEl) createSlideshowModalEl.hidden = true;
}

function openOnlinePlayer() {
  if (!state.selected.length) {
    log('Select at least one slide.');
    return;
  }
  const config = buildRuntimeConfig();
  const key = `slideshow_config_${Date.now()}`;
  localStorage.setItem(key, JSON.stringify(config));
  window.open(`/slideshow-player.html?cfg=${encodeURIComponent(key)}`, '_blank');
}

function openOfflinePlayer() {
  if (!state.selected.length) {
    log('Select at least one slide.');
    return;
  }
  const config = buildRuntimeConfig();
  localStorage.setItem('offline_slideshow_config', JSON.stringify(config));
  window.open('/slideshow-player-offline.html', '_blank');
}

async function downloadOfflineHtml() {
  if (!state.selected.length) {
    log('Select at least one slide.');
    return;
  }
  const config = buildRuntimeConfig();
  const template = await fetch('/slideshow-player-offline.html', { credentials: 'include' }).then((r) => r.text());
  const payload = JSON.stringify(config).replace(/</g, '\\u003c');
  const html = template.replace(
    'window.OFFLINE_SLIDESHOW_DATA = null;',
    `window.OFFLINE_SLIDESHOW_DATA = ${payload};`
  );
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(config.name || 'slideshow').replace(/[^\w\-]+/g, '_')}.offline.html`;
  a.click();
  URL.revokeObjectURL(url);
}

async function uploadMusic() {
  const file = musicUploadEl?.files?.[0];
  if (!file) {
    log('Choose a music file first.');
    return;
  }
  const form = new FormData();
  form.append('music', file);
  await api('/api/slideshow/music/upload', { method: 'POST', body: form });
  musicUploadEl.value = '';
  await loadMusic();
  renderMusic();
  log('Music uploaded.');
}

async function savePrivateShow() {
  if (!state.selected.length) {
    log('Select at least one slide before saving.');
    return;
  }
  const config = buildRuntimeConfig();
  const editing = Number(state.editingPrivateId);
  const isEditing = Number.isInteger(editing) && editing > 0;
  const data = await api(
    isEditing
      ? `/api/slideshow/private/${encodeURIComponent(editing)}`
      : '/api/slideshow/private',
    {
      method: isEditing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config })
    }
  );
  await loadPrivateShows();
  renderPrivateList();
  closeCreateModal();
  log(isEditing
    ? `Updated private slideshow: ${data.name || editing}`
    : `Saved private slideshow: ${data.name || data.id}`);
}

async function loadPrivateShow(id) {
  const data = await api(`/api/slideshow/private/${encodeURIComponent(id)}`);
  const cfg = data?.config || null;
  if (!cfg || !Array.isArray(cfg.slides)) {
    throw new Error('Invalid private slideshow config');
  }
  state.selected = cfg.slides.map((x) => ({ ...x }));
  const repeat=SlideshowRepeat.normalize(cfg);document.getElementById('builderRepeatMode').value=repeat.repeatMode;document.getElementById('builderRepeatCount').value=String(repeat.repeatCount);document.getElementById('builderRepeatCountWrap').hidden=repeat.repeatMode!=='count';
  syncBuilderRepeat();
  document.getElementById('builderFitMode').value=['fit','fill','native'].includes(cfg.fitMode)?cfg.fitMode:'fit';
  document.getElementById('builderKeepFraming').checked=cfg.keepFraming!==false;
  document.getElementById('builderEffect').value=SlideshowTransitions.normalize(cfg.effect);
  const duration=document.getElementById('builderTransitionDuration');
  if(![...duration.options].some(option=>Number(option.value)===Number(cfg.transitionDuration||650)))duration.add(new Option((cfg.transitionDuration/1000)+'s',cfg.transitionDuration));
  duration.value=String(cfg.transitionDuration||650);
  document.getElementById('builderSlideDuration').value=String(cfg.speedSeconds||5);
  state.selectedMusic = Array.isArray(cfg.music) ? cfg.music.map((x) => ({ ...x })) : [];
  if (slideshowNameEl) {
    slideshowNameEl.value = String(cfg.name || data?.name || '').trim();
  }
  syncMyAlbumFilterOptions();
  renderSelected();
  renderAvailable();
  renderMusic();
  log(`Loaded private slideshow: ${data.name || id}`);
}

async function modifyPrivateShow(id) {
  await loadPrivateShow(id);
  state.editingPrivateId = Number(id);
  if (modalTitleEl) modalTitleEl.textContent = 'Modify Slideshow';
  if (savePrivateBtnEl) savePrivateBtnEl.textContent = 'Update Slideshow';
  if (createSlideshowModalEl) createSlideshowModalEl.hidden = false;
}

async function playPrivateShow(id) {
  window.open(`/slideshow-player.html?id=${encodeURIComponent(id)}`, '_blank', 'noopener');
}

async function deletePrivateShow(id) {
  log('Deleting private slideshow...');
  await api(`/api/slideshow/private/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await loadPrivateShows();
  renderPrivateList();
  log('Private slideshow deleted.');
}

function openDeleteSlideshowModal(id, name) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1) return;
  state.pendingDeleteId = numericId;
  state.pendingDeleteName = String(name || '').trim();
  if (deleteSlideshowMessageEl) {
    deleteSlideshowMessageEl.textContent = state.pendingDeleteName
      ? `Delete "${state.pendingDeleteName}"? This action cannot be undone.`
      : 'Are you sure you want to delete this slideshow? This action cannot be undone.';
  }
  if (deleteSlideshowModalEl) deleteSlideshowModalEl.hidden = false;
}

function closeDeleteSlideshowModal() {
  if (deleteSlideshowModalEl) deleteSlideshowModalEl.hidden = true;
  state.pendingDeleteId = null;
  state.pendingDeleteName = '';
}

async function confirmDeleteSlideshow() {
  const id = Number(state.pendingDeleteId);
  if (!Number.isInteger(id) || id < 1) {
    closeDeleteSlideshowModal();
    return;
  }
  try {
    await deletePrivateShow(id);
  } finally {
    closeDeleteSlideshowModal();
  }
}

if (heroLogoutBtnEl) {
  heroLogoutBtnEl.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (_err) {
      // ignore
    }
    window.location.href = '/login.html';
  });
}

document.getElementById('openCreateModal')?.addEventListener('click', () => {
  openCreateModal();
});
document.getElementById('closeCreateModal')?.addEventListener('click', () => {
  closeCreateModal();
});
if (createSlideshowModalEl) {
  createSlideshowModalEl.addEventListener('click', (e) => {
    if (e.target === createSlideshowModalEl) closeCreateModal();
  });
}
document.getElementById('cancelDeleteSlideshow')?.addEventListener('click', () => {
  closeDeleteSlideshowModal();
});
document.getElementById('confirmDeleteSlideshow')?.addEventListener('click', () => {
  confirmDeleteSlideshow().catch((e) => log(e.message));
});
if (deleteSlideshowModalEl) {
  deleteSlideshowModalEl.addEventListener('click', (e) => {
    if (e.target === deleteSlideshowModalEl) closeDeleteSlideshowModal();
  });
}

document.getElementById('refreshMusic')?.addEventListener('click', () => {
  loadMusic().then(renderMusic).catch((e) => log(e.message));
});
document.getElementById('uploadMusic')?.addEventListener('click', () => {
  uploadMusic().catch((e) => log(e.message));
});
document.getElementById('savePrivate')?.addEventListener('click', () => {
  savePrivateShow().catch((e) => log(e.message));
});
document.getElementById('refreshPrivate')?.addEventListener('click', () => {
  loadPrivateShows().then(renderPrivateList).catch((e) => log(e.message));
});
document.getElementById('playSlideshow')?.addEventListener('click', openOnlinePlayer);
document.getElementById('playOffline')?.addEventListener('click', openOfflinePlayer);
document.getElementById('downloadOffline')?.addEventListener('click', () => {
  downloadOfflineHtml().catch((e) => log(e.message));
});
document.getElementById('clearSlides')?.addEventListener('click', () => {
  resetBuilderSelection();
});
if (searchSharedEl) {
  searchSharedEl.addEventListener('input', renderAvailable);
}
if (sourceModeEl) {
  sourceModeEl.value = state.sourceMode;
  sourceModeEl.addEventListener('change', () => {
    state.sourceMode = String(sourceModeEl.value || 'mine') === 'shared' ? 'shared' : 'mine';
    syncMyAlbumFilterOptions();
    renderAvailable();
  });
}
if (myAlbumFilterEl) {
  myAlbumFilterEl.addEventListener('change', () => {
    state.myAlbumFilter = String(myAlbumFilterEl.value || 'all');
    renderAvailable();
  });
}

if (selectedGridEl) {
  selectedGridEl.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  selectedGridEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const targetCard = e.target.closest('.slideshow-card.selected');
    if (targetCard) return;
    const draggingKey = state.draggingSelectedKey || e.dataTransfer?.getData('text/plain');
    if (!draggingKey) return;
    const fromIndex = state.selected.findIndex((x) => x.key === draggingKey);
    if (fromIndex < 0 || fromIndex === state.selected.length - 1) return;
    const [moved] = state.selected.splice(fromIndex, 1);
    state.selected.push(moved);
    state.suppressCardClick = true;
    setTimeout(() => {
      state.suppressCardClick = false;
    }, 120);
    renderSelected();
    renderAvailable();
  });
}

requireLogin()
  .then(async () => {
    await Promise.all([loadSharedSlides(), loadMySlides(), loadMusic(), loadPrivateShows()]);
    renderAvailable();
    renderSelected();
    renderMusic();
    renderPrivateList();
    closeCreateModal();
    log('');
    const audioId = new URLSearchParams(location.search).get('audio');
    if (audioId) {
      const track = state.music.find(item => item.audio_id === audioId);
      if (track) {
        openCreateModal();
        try { state.selectedMusic = [await api(`/api/audio/${encodeURIComponent(audioId)}/share`, { method: 'POST' })]; renderMusic(); log('Your audio is selected. Add photos and save your slideshow.'); }
        catch (error) { log(error.message); }
      } else log('That audio is not available in your account.');
    }
  })
  .catch(() => {});
