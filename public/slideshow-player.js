(async function () {
async function getConfigFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (id !== null) {
    if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid slideshow link.');
    document.getElementById('slideMeta').textContent = 'Loading slideshow…';
    const response = await fetch(`/api/slideshow/private/${encodeURIComponent(id)}`, { credentials:'include' });
    if (response.status === 401 || response.status === 403) {
      location.replace(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
      return null;
    }
    if (response.status === 404) throw new Error('This slideshow is unavailable or belongs to another account.');
    if (!response.ok) throw new Error('Could not load the slideshow. Please try again.');
    return (await response.json()).config;
  }
  const key = params.get('cfg');
  if (!key) return null;
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch (_err) {
    return null;
  }
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeLayout(value) {
  const v = String(value || '').toLowerCase();
  return v === 'title' || v === 'mansory' ? v : 'single';
}

function normalizeTheme(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'blackbg') return 'black';
  return ['default', 'vintage', 'noir', 'black', 'warm', 'ocean'].includes(v) ? v : 'default';
}

let config;
try { config = await getConfigFromQuery(); }
catch (error) { showLoadError(error.message); return; }
if (!config || !Array.isArray(config.slides) || config.slides.length === 0) {
  showLoadError('No slides found. Open the slideshow builder to add photos.');
  return;
}
function showLoadError(message) {
  const main=document.createElement('main');main.className='app-shell';
  const section=document.createElement('section');section.className='panel';
  const title=document.createElement('h2');title.textContent='Unable to open slideshow';
  const detail=document.createElement('p');detail.textContent=message;detail.setAttribute('role','alert');
  const back=document.createElement('a');back.href='/slideshow.html';back.textContent='Back to Slideshow Builder';
  section.append(title,detail,back);main.append(section);document.body.replaceChildren(main);
}

const state = {
  index: 0,
  timer: null,
  playing: true,
  musicOn: false,
  speedSeconds: clampNumber(config.speedSeconds || 5, 1, 30, 5),
  effect: String(config.effect || 'fade'),
  showCaption: Boolean(config.showCaption),
  musicTracks: Array.isArray(config.music) ? config.music.map((x) => x.url).filter(Boolean) : [],
  musicIndex: 0,
  layout: normalizeLayout(config.layout),
  theme: normalizeTheme(config.theme),
  titleRows: clampNumber(config.titleRows || 2, 1, 6, 2),
  titleCols: clampNumber(config.titleCols || 3, 1, 8, 3),
  mansorySizeMode: String(config.mansorySizeMode || 'custom') === 'auto' ? 'auto' : 'custom',
  mansorySize: clampNumber(config.mansorySize || 220, 120, 520, 220)
};

const playerNameEl = document.getElementById('playerName');
const playerMediaEl = document.querySelector('.player-media');
const slideGridEl = document.getElementById('slideGrid');
const slideImageEl = document.getElementById('slideImage');
const slideCaptionEl = document.getElementById('slideCaption');
const slideMetaEl = document.getElementById('slideMeta');
const togglePlayEl = document.getElementById('togglePlay');
const prevSlideEl = document.getElementById('prevSlide');
const nextSlideEl = document.getElementById('nextSlide');
const speedInputEl = document.getElementById('speedInput');
const effectInputEl = document.getElementById('effectInput');
const layoutInputEl = document.getElementById('layoutInput');
const themeInputEl = document.getElementById('themeInput');
const titleRowsWrapEl = document.getElementById('titleRowsWrap');
const titleColsWrapEl = document.getElementById('titleColsWrap');
const mansorySizeWrapEl = document.getElementById('mansorySizeWrap');
const titleRowsInputEl = document.getElementById('titleRowsInput');
const titleColsInputEl = document.getElementById('titleColsInput');
const mansorySizeModeInputEl = document.getElementById('mansorySizeModeInput');
const mansorySizeInputEl = document.getElementById('mansorySizeInput');
const musicToggleEl = document.getElementById('musicToggle');
const fullscreenBtnEl = document.getElementById('fullscreenBtn');
const toolbarToggleCollapseEl = document.getElementById('toolbarToggleCollapse');
const toolbarToggleExpandEl = document.getElementById('toolbarToggleExpand');
const backBtnEl = document.getElementById('backBtn');
const bgmEl = document.getElementById('bgm');
const stageEl=document.getElementById('playerStage'),canvasEl=document.getElementById('playerCanvas');
stageEl.append(slideCaptionEl);
stageEl.tabIndex=0;stageEl.setAttribute('aria-label','Slideshow. Tap left or right to change slides. Scroll or pinch to zoom; drag to pan.');
slideImageEl.draggable=false;
let zoom=1,panX=0,panY=0;
function drawZoom(){
  panX=Math.max(-stageEl.clientWidth*(zoom-1),Math.min(0,panX));
  panY=Math.max(-stageEl.clientHeight*(zoom-1),Math.min(0,panY));
  canvasEl.style.transform=`translate(${panX}px, ${panY}px) scale(${zoom})`;
  document.getElementById('playerZoomValue').value=`${Math.round(zoom*100)}%`;
  stageEl.classList.toggle('is-zoomed',zoom>1);
  document.getElementById('playerZoomOut').disabled=zoom<=1;
  document.getElementById('playerZoomIn').disabled=zoom>=8;
}
function resetZoom(){zoom=1;panX=0;panY=0;drawZoom();}
function changeZoom(factor,clientX,clientY){
  const rect=stageEl.getBoundingClientRect(),x=clientX==null?rect.width/2:clientX-rect.left,y=clientY==null?rect.height/2:clientY-rect.top;
  const next=Math.max(1,Math.min(8,zoom*factor));
  panX=x-(x-panX)*next/zoom;panY=y-(y-panY)*next/zoom;zoom=next;
  if(zoom>1&&state.playing)setPlaying(false);
  drawZoom();
}
window.attachViewerGestures(stageEl,{zoom:changeZoom,pan:(dx,dy)=>{if(zoom>1){panX+=dx;panY+=dy;drawZoom();}}});
document.getElementById('playerZoomIn').onclick=()=>changeZoom(1.25);
document.getElementById('playerZoomOut').onclick=()=>changeZoom(1/1.25);
document.getElementById('playerZoomFit').onclick=resetZoom;
document.getElementById('playerEdgePrevious').onclick=()=>move(-1);
document.getElementById('playerEdgeNext').onclick=()=>move(1);
const tapPointers=new Map();let multiplePointers=false;
stageEl.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest('button'))return;
  if(!tapPointers.size)multiplePointers=false;else multiplePointers=true;
  tapPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,time:performance.now(),moved:false});
});
stageEl.addEventListener('pointermove',event=>{
  const pointer=tapPointers.get(event.pointerId);if(pointer&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>8)pointer.moved=true;
});
stageEl.addEventListener('pointerup',event=>{
  const pointer=tapPointers.get(event.pointerId);tapPointers.delete(event.pointerId);
  if(!pointer||pointer.moved||multiplePointers||performance.now()-pointer.time>600)return;
  const rect=stageEl.getBoundingClientRect();move(event.clientX<rect.left+rect.width/2?-1:1);
});
for(const name of ['pointercancel','lostpointercapture'])stageEl.addEventListener(name,event=>tapPointers.delete(event.pointerId));
new ResizeObserver(drawZoom).observe(stageEl);

playerNameEl.textContent = String(config.name || 'Slideshow');
speedInputEl.value = String(state.speedSeconds);
effectInputEl.value = state.effect;
if (layoutInputEl) layoutInputEl.value = state.layout;
if (themeInputEl) themeInputEl.value = state.theme;
if (titleRowsInputEl) titleRowsInputEl.value = String(state.titleRows);
if (titleColsInputEl) titleColsInputEl.value = String(state.titleCols);
if (mansorySizeModeInputEl) mansorySizeModeInputEl.value = state.mansorySizeMode;
if (mansorySizeInputEl) mansorySizeInputEl.value = String(state.mansorySize);

function applyEffect() {
  slideImageEl.classList.remove('effect-fade', 'effect-zoom', 'effect-slide');
  slideImageEl.classList.add(`effect-${state.effect}`);
}

function applyTheme() {
  document.body.classList.remove(
    'player-theme-default',
    'player-theme-vintage',
    'player-theme-noir',
    'player-theme-black',
    'player-theme-warm',
    'player-theme-ocean'
  );
  document.body.classList.add(`player-theme-${state.theme}`);
}

function applyNativeResolutionLimit(imgEl) {
  if (!imgEl) return;
  const update = () => {
    if (imgEl.dataset.preview === 'true') {
      imgEl.style.maxWidth = '100%';
      imgEl.style.maxHeight = '100%';
      return;
    }
    if (!imgEl.naturalWidth || !imgEl.naturalHeight) return;
    imgEl.style.maxWidth = `${Number(imgEl.dataset.intrinsicWidth) || imgEl.naturalWidth}px`;
    imgEl.style.maxHeight = `${Number(imgEl.dataset.intrinsicHeight) || imgEl.naturalHeight}px`;
  };
  if (!imgEl.__nativeLimitBound) {
    imgEl.addEventListener('load', update);
    imgEl.__nativeLimitBound = true;
  }
  update();
}

function getEffectiveMansorySize() {
  if (state.mansorySizeMode === 'custom') return state.mansorySize;
  const usableWidth = Math.max(1, window.innerWidth);
  const targetCols = Math.max(2, Math.min(6, Math.round(usableWidth / 300)));
  return Math.max(120, Math.min(520, Math.round(usableWidth / targetCols)));
}

function syncMansorySizeControlState() {
  if (!mansorySizeInputEl) return;
  const autoMode = state.mansorySizeMode === 'auto';
  mansorySizeInputEl.disabled = autoMode;
  if (autoMode) mansorySizeInputEl.value = String(getEffectiveMansorySize());
}

function getPageSize() {
  if (state.layout === 'title') {
    return Math.max(1, state.titleRows * state.titleCols);
  }
  if (state.layout === 'mansory') {
    const usableWidth = Math.max(1, window.innerWidth);
    const size = getEffectiveMansorySize();
    const cols = Math.max(1, Math.floor(usableWidth / size));
    return Math.max(1, cols * 2);
  }
  return 1;
}

function buildVisibleSlides() {
  const pageSize = getPageSize();
  const out = [];
  for (let i = 0; i < pageSize; i += 1) {
    const idx = (state.index + i) % config.slides.length;
    out.push({ idx, slide: config.slides[idx] });
  }
  return out;
}

function renderSingleSlide() {
  if (slideGridEl) slideGridEl.dataset.signature = '';
  const slide = config.slides[state.index];
  if (!slide) return;
  loadSlideshowImage(slideImageEl, slide, true).then(changed => {
    if (changed) { applyNativeResolutionLimit(slideImageEl); applyEffect(); }
  });
  slideImageEl.alt = String(slide.name || 'slide');
  applyNativeResolutionLimit(slideImageEl);
  slideMetaEl.textContent = `${state.index + 1}/${config.slides.length} ${slide.name ? `| ${slide.name}` : ''}`;
  if (state.showCaption && slide.caption) {
    slideCaptionEl.hidden = false;
    slideCaptionEl.textContent = String(slide.caption);
  } else {
    slideCaptionEl.hidden = true;
    slideCaptionEl.textContent = '';
  }
}

function renderGridSlides() {
  if (!slideGridEl) return;
  const visible = buildVisibleSlides();
  const signature = JSON.stringify([state.layout, state.effect, state.showCaption, visible.map(({ slide }) => [slide.path || slide.src, slide.caption])]);
  slideGridEl.className = `player-grid layout-${state.layout}`;
  slideGridEl.style.setProperty('--title-cols', String(state.titleCols));
  slideGridEl.style.setProperty('--title-rows', String(state.titleRows));
  slideGridEl.style.setProperty('--mansory-size', `${getEffectiveMansorySize()}px`);
  if (slideGridEl.dataset.signature === signature) return;
  slideGridEl.dataset.signature = signature;
  const fragment = document.createDocumentFragment();
  const loading = [];

  visible.forEach(({ slide }) => {
    if (!slide) return;
    const card = document.createElement('figure');
    card.className = 'player-grid-item';
    const img = document.createElement('img');
    img.className = `player-grid-image effect-${state.effect}`;
    loading.push(loadSlideshowImage(img, slide, true, { previewFirst: false }));
    img.alt = String(slide.name || 'slide');
    applyNativeResolutionLimit(img);
    card.appendChild(img);

    if (state.showCaption && slide.caption) {
      const cap = document.createElement('figcaption');
      cap.className = 'player-grid-caption';
      cap.textContent = String(slide.caption);
      card.appendChild(cap);
    }
    fragment.appendChild(card);
  });

  Promise.all(loading).then(() => {
    if (slideGridEl.dataset.signature !== signature || state.layout === 'single') return;
    slideGridEl.replaceChildren(fragment);
    slideGridEl.querySelectorAll('img').forEach(applyNativeResolutionLimit);
  });

  const first = visible[0]?.idx ?? 0;
  slideMetaEl.textContent = `Showing ${visible.length} slides | Start ${first + 1}/${config.slides.length}`;
  slideCaptionEl.hidden = true;
  slideCaptionEl.textContent = '';
}

function updateLayoutUI() {
  const isSingle = state.layout === 'single';
  if (titleRowsWrapEl) titleRowsWrapEl.hidden = state.layout !== 'title';
  if (titleColsWrapEl) titleColsWrapEl.hidden = state.layout !== 'title';
  if (mansorySizeWrapEl) mansorySizeWrapEl.hidden = state.layout !== 'mansory';
  if (playerMediaEl) playerMediaEl.hidden = !isSingle;
  if (slideGridEl) slideGridEl.hidden = isSingle;
  syncMansorySizeControlState();
}

function setToolbarCollapsed(collapsed) {
  const next = Boolean(collapsed);
  const focused = document.activeElement;
  document.body.classList.toggle('toolbar-collapsed', next);
  document.getElementById('playerToolbar').inert = next;
  const settings = document.getElementById('playerSettings');
  if (next && settings) settings.open = false;
  if (toolbarToggleCollapseEl) toolbarToggleCollapseEl.hidden = next;
  if (toolbarToggleExpandEl) toolbarToggleExpandEl.hidden = !next;
  toolbarToggleCollapseEl?.setAttribute('aria-expanded', String(!next));
  toolbarToggleExpandEl?.setAttribute('aria-expanded', String(!next));
  if (next && (document.getElementById('playerToolbar').contains(focused) || focused === toolbarToggleCollapseEl)) toolbarToggleExpandEl?.focus();
  else if (!next && focused === toolbarToggleExpandEl) toolbarToggleCollapseEl?.focus();
}

function renderSlide() {
  resetZoom();
  updateLayoutUI();
  if (state.layout === 'single') renderSingleSlide();
  else renderGridSlides();
}

let pointerOverPlayer = matchMedia('(hover: hover)').matches && document.documentElement.matches(':hover');
function updateHoverPlayback(hovered) {
  if (pointerOverPlayer === hovered) return;
  pointerOverPlayer = hovered;
  setPlaying(state.playing);
}
document.documentElement.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') updateHoverPlayback(true); });
document.documentElement.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') updateHoverPlayback(false); });
document.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') updateHoverPlayback(true); }, { passive:true });
window.addEventListener('blur', () => updateHoverPlayback(false));
function restartTimer() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  if (!state.playing || pointerOverPlayer || config.slides.length <= 1) return;
  state.timer = setInterval(() => {
    const step = getPageSize();
    state.index = (state.index + step) % config.slides.length;
    renderSlide();
  }, state.speedSeconds * 1000);
}

function setPlaying(next) {
  state.playing = Boolean(next);
  togglePlayEl.textContent = state.playing ? '⏸︎' : '▶︎';
  togglePlayEl.setAttribute('aria-label', state.playing ? 'Pause slideshow' : 'Play slideshow');
  togglePlayEl.title = state.playing && pointerOverPlayer ? 'Paused while hovering. Move the pointer out to resume.' : state.playing ? 'Pause slideshow' : 'Play slideshow';
  document.body.classList.toggle('player-hover-paused', state.playing && pointerOverPlayer);
  togglePlayEl.setAttribute('aria-pressed', String(state.playing));
  restartTimer();
}

function move(delta) {
  const step = getPageSize();
  state.index = (state.index + (delta * step) + config.slides.length) % config.slides.length;
  renderSlide();
  restartTimer();
}

function startMusic() {
  if (!state.musicTracks.length) return;
  const src = state.musicTracks[state.musicIndex];
  bgmEl.src = src;
  bgmEl.play().catch(() => {});
}

bgmEl.addEventListener('ended', () => {
  if (!state.musicTracks.length) return;
  state.musicIndex = (state.musicIndex + 1) % state.musicTracks.length;
  startMusic();
});

togglePlayEl.addEventListener('click', () => setPlaying(!state.playing));
prevSlideEl.addEventListener('click', () => move(-1));
nextSlideEl.addEventListener('click', () => move(1));
speedInputEl.addEventListener('change', () => {
  state.speedSeconds = clampNumber(speedInputEl.value || 5, 1, 30, 5);
  speedInputEl.value = String(state.speedSeconds);
  restartTimer();
});
effectInputEl.addEventListener('change', () => {
  state.effect = String(effectInputEl.value || 'fade');
  if (state.layout === 'single') { applyEffect(); return; }
  renderSlide();
});
themeInputEl?.addEventListener('change', () => {
  state.theme = normalizeTheme(themeInputEl.value);
  applyTheme();
});
layoutInputEl?.addEventListener('change', () => {
  state.layout = normalizeLayout(layoutInputEl.value);
  renderSlide();
  restartTimer();
});
titleRowsInputEl?.addEventListener('change', () => {
  state.titleRows = clampNumber(titleRowsInputEl.value || 2, 1, 6, 2);
  titleRowsInputEl.value = String(state.titleRows);
  renderSlide();
  restartTimer();
});
titleColsInputEl?.addEventListener('change', () => {
  state.titleCols = clampNumber(titleColsInputEl.value || 3, 1, 8, 3);
  titleColsInputEl.value = String(state.titleCols);
  renderSlide();
  restartTimer();
});
mansorySizeInputEl?.addEventListener('change', () => {
  state.mansorySize = clampNumber(mansorySizeInputEl.value || 220, 120, 520, 220);
  mansorySizeInputEl.value = String(state.mansorySize);
  renderSlide();
  restartTimer();
});
mansorySizeModeInputEl?.addEventListener('change', () => {
  state.mansorySizeMode = String(mansorySizeModeInputEl.value || 'custom') === 'auto' ? 'auto' : 'custom';
  syncMansorySizeControlState();
  renderSlide();
  restartTimer();
});
musicToggleEl.addEventListener('click', () => {
  state.musicOn = !state.musicOn;
  if (state.musicOn) {
    startMusic();
    musicToggleEl.textContent = '🔊︎';
    musicToggleEl.setAttribute('aria-label', 'Turn music off'); musicToggleEl.title = 'Turn music off'; musicToggleEl.setAttribute('aria-pressed', 'true');
  } else {
    bgmEl.pause();
    musicToggleEl.textContent = '🔇︎';
    musicToggleEl.setAttribute('aria-label', 'Turn music on'); musicToggleEl.title = 'Turn music on'; musicToggleEl.setAttribute('aria-pressed', 'false');
  }
});
fullscreenBtnEl.addEventListener('click', () => {
  const el = document.documentElement;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (el.requestFullscreen) {
    el.requestFullscreen().catch(() => {});
  }
});
toolbarToggleCollapseEl?.addEventListener('click', () => {
  setToolbarCollapsed(true);
});
toolbarToggleExpandEl?.addEventListener('click', () => {
  setToolbarCollapsed(false);
});
backBtnEl?.addEventListener('click', () => {
  if (window.opener && !window.opener.closed) {
    window.close();
    return;
  }
  if (window.history.length > 1) {
    window.history.back();
    return;
  }
  window.location.href = '/slideshow.html';
});
const playerSettingsEl = document.getElementById('playerSettings');
playerNameEl.title = playerNameEl.textContent;
if (!state.musicTracks.length) {
  musicToggleEl.disabled = true;
  musicToggleEl.title = 'No music selected';
  musicToggleEl.setAttribute('aria-label', 'No music selected');
}
document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement);
  fullscreenBtnEl.textContent = '⛶';
  fullscreenBtnEl.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
  fullscreenBtnEl.setAttribute('aria-label', fullscreenBtnEl.title);
});
document.addEventListener('click', event => {
  if (playerSettingsEl?.open && !playerSettingsEl.contains(event.target)) playerSettingsEl.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && playerSettingsEl?.open) {
    playerSettingsEl.open = false; playerSettingsEl.querySelector('summary').focus();
    return;
  }
  if (!event.target.closest('input,select,textarea')&&['+','=','-','0'].includes(event.key)) {
    event.preventDefault();if(event.key==='0')resetZoom();else changeZoom(event.key==='-'?1/1.25:1.25);return;
  }
  if (event.target.closest('input,select,textarea,button,summary,a')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
  else if (event.key === ' ') { event.preventDefault(); setPlaying(!state.playing); }
});

window.addEventListener('resize', () => {
  if (state.layout === 'mansory') renderSlide();
});

renderSlide();
applyTheme();
setToolbarCollapsed(true);
setPlaying(true);
})();
