(() => {
  'use strict';
  if (!document.querySelector('script[data-photokia-prompt-assistant]')) {
    const source = document.currentScript?.src || new URL('/site-shell.js', location.href).href;
    const assistantUrl = new URL('prompt-assistant.js', source);
    assistantUrl.search = new URL(source).search;
    const assistantScript = document.createElement('script');
    assistantScript.src = assistantUrl.href;
    assistantScript.dataset.photokiaPromptAssistant = '';
    document.head.append(assistantScript);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const shell = document.querySelector('.app-shell');
    const hero = shell?.querySelector('.hero');
    const nav = shell?.querySelector('.section-nav');
    if (!hero || !nav) return;
    for (const link of nav.querySelectorAll('a[href="/your-images.html"]')) {
      if (nav.querySelector('a[href="/library.html"]')) link.remove();
      else { link.href = '/library.html'; link.textContent = 'Library'; }
    }
    if (!nav.querySelector('a[href="/photo-tools.html"]')) {
      const photoTools = document.createElement('a');
      photoTools.href = '/photo-tools.html'; photoTools.textContent = 'Restore';
      const libraryLink = nav.querySelector('a[href="/library.html"]');
      if (libraryLink) libraryLink.after(photoTools); else nav.prepend(photoTools);
    }
    if (!nav.querySelector('a[href="/generate.html"]')) {
      const generate = document.createElement('a'); generate.href = '/generate.html'; generate.textContent = 'Generate';
      nav.prepend(generate);
    }
    if (!nav.querySelector('a[href="/library.html"]')) {
      const library = document.createElement('a'); library.href = '/library.html'; library.textContent = 'Library';
      nav.prepend(library);
    }
    if (!nav.querySelector('a[href="/video.html"]')) {
      const video = document.createElement('a'); video.href = '/video.html'; video.textContent = 'Video';
      nav.querySelector('a[href="/generate.html"]').after(video);
    }
    if (!nav.querySelector('a[href="/audio.html"]')) {
      const audio = document.createElement('a'); audio.href = '/audio.html'; audio.textContent = 'Music & Sound'; nav.append(audio);
    }
    if (!nav.querySelector('a[href="/music-video.html"]')) {
      const musicVideo = document.createElement('a'); musicVideo.href = '/music-video.html'; musicVideo.textContent = 'AI Music Video Studio'; nav.append(musicVideo);
    }
    if (!nav.querySelector('a[href="/youtube-audio.html"]')) {
      const downloader = document.createElement('a'); downloader.href = '/youtube-audio.html'; downloader.textContent = 'YouTube Audio'; nav.append(downloader);
    }
    // Keep the same navigation order regardless of the page's initial markup.
    const workspaceOrder = [
      '/generate.html', '/photo-tools.html', '/video.html', '/music-video.html', '/library.html',
      '/slideshow.html', '/audio.html', '/youtube-audio.html', '/shared-images.html', '/admin.html'
    ];
    for (const href of workspaceOrder) {
      const link = nav.querySelector(`a[href="${href}"]`);
      if (link) nav.append(link);
    }
    document.body.classList.add('photo-studio');
    const brand = document.createElement('a');
    brand.href = '/library.html'; brand.className = 'site-brand';
    brand.innerHTML = '<span class="site-brand-mark" aria-hidden="true">✳</span><span>Photokia Creative<small>CREATE · RESTORE · REMIX</small></span>';
    nav.prepend(brand);
    const navCaption = document.createElement('span'); navCaption.className = 'site-nav-caption';
    navCaption.textContent = 'WORKSPACE'; brand.after(navCaption);
    const menuButton = document.createElement('button'); menuButton.type = 'button';
    menuButton.className = 'site-menu-toggle'; menuButton.setAttribute('aria-label', 'Open navigation');
    menuButton.setAttribute('aria-expanded', 'false'); nav.id = 'workspaceNavigation';
    menuButton.setAttribute('aria-controls', nav.id); menuButton.textContent = '☰';
    hero.prepend(menuButton);
    const setMenu = open => {
      if (!open && nav.contains(document.activeElement)) menuButton.focus();
      nav.classList.toggle('is-expanded', open);
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    };
    menuButton.onclick = () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true');
    document.addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false); });
    document.addEventListener('click', event => {
      if (!nav.contains(event.target) && !menuButton.contains(event.target)) setMenu(false);
    });
    const skip = document.createElement('a');
    skip.className = 'site-skip'; skip.href = '#siteContent';
    document.body.prepend(skip);
    const content = document.body.classList.contains('page-photo-tools') ? shell.querySelector('#panelUpload') : document.body.classList.contains('page-your') ? shell.querySelector('#panelImages') : shell.querySelector('section.panel');
    if (content) { content.id ||= 'siteContent'; skip.href = '#' + content.id; content.tabIndex = -1; }
    const eyebrow = document.createElement('p');
    eyebrow.className = 'site-eyebrow'; hero.prepend(eyebrow);
    const tools=document.createElement('div');tools.className='site-corner-popover';tools.inert=true;
    const language=shell.querySelector('.language-toggle-wrap');
    const theme=nav.querySelector('.studio-theme-picker');
    if(language)tools.append(language);if(theme)tools.append(theme);
    language?.querySelector('select')?.addEventListener('change',event=>{
      document.documentElement.lang=event.target.value;
      try{localStorage.setItem('ui_language',event.target.value);}catch(_){}
    });
    const corner=document.createElement('div');corner.className='site-corner-tools';
    corner.setAttribute('role','group');corner.setAttribute('aria-controls','siteAppearanceControls');
    tools.id='siteAppearanceControls';corner.append(tools);document.body.append(corner);
    corner.tabIndex = 0;
    let selectingAppearance = false;
    function showCorner(open){corner.classList.toggle('is-open',open);tools.inert=!open;corner.setAttribute('aria-expanded',String(open));}
    corner.addEventListener('pointerenter', () => showCorner(true));
    corner.addEventListener('pointerleave', event => { if (event.pointerType!=='touch'&&!selectingAppearance&&!corner.contains(document.activeElement)) showCorner(false); });
    corner.addEventListener('focusin', () => showCorner(true));
    corner.addEventListener('focusout', event => {
      if (!corner.contains(event.relatedTarget)) { selectingAppearance = false; if (!corner.matches(':hover')) showCorner(false); }
    });
    corner.addEventListener('pointerdown', event => {
      if (event.target.closest('select')) selectingAppearance = true;
      showCorner(true);
    });
    corner.addEventListener('change', () => { selectingAppearance = false; if (!corner.matches(':hover')) showCorner(false); });
    corner.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();selectingAppearance=false;corner.focus();showCorner(false);}});
    document.addEventListener('pointerdown',event=>{if(!corner.contains(event.target)){selectingAppearance=false;showCorner(false);}});
    showCorner(false);
    const logout=hero.querySelector('#heroLogout');
    if(logout){logout.classList.remove('hero-logout','danger');logout.classList.add('site-nav-auth');nav.append(logout);}
    shell.querySelector('#heroUser')?.remove();shell.querySelector('#accountLabel')?.remove();hero.querySelector('.hero-meta')?.remove();
    let signIn=nav.querySelector('a[href="/login.html"]');
    if(!signIn){signIn=document.createElement('a');signIn.href='/login.html';signIn.textContent='Sign in';nav.append(signIn);}
    nav.append(signIn);
    signIn.classList.add('site-nav-auth');
    if(logout){const syncAuth=()=>{signIn.hidden=!logout.hidden;};syncAuth();new MutationObserver(syncAuth).observe(logout,{attributes:true,attributeFilter:['hidden']});}
    nav.setAttribute('aria-label', 'Main navigation');
    const path = location.pathname === '/' ? '/login.html' : location.pathname === '/index.html' ? '/your-images.html' : location.pathname;
    nav.querySelectorAll('a').forEach(link => {
      if (link === brand) return;
      if (link.getAttribute('href') === path) link.setAttribute('aria-current', 'page');
    });
    const footer = document.createElement('footer'); footer.className = 'site-footer';
    shell.append(footer);
    const labels = {
      en: ['Creative media workspace', 'Create. Restore. Remix.', 'Skip to content', 'Language', 'Theme'],
      vi: ['Không gian sáng tạo đa phương tiện', 'Sáng tạo. Khôi phục. Phối lại.', 'Đến nội dung chính', 'Ngôn ngữ', 'Giao diện']
    };
    const links = {
      '/login.html': ['Sign in', 'Đăng nhập'], '/your-images.html': ['Your Images', 'Ảnh của bạn'],
      '/photo-tools.html': ['Restore', 'Khôi phục'],
      '/generate.html': ['Generate', 'Tạo ảnh'],
      '/video.html': ['Video', 'Tạo video'],
      '/music-video.html': ['AI Music Video Studio', 'Studio video âm nhạc AI'],
      '/audio.html': ['Music & Sound', 'Nhạc & âm thanh'],
      '/youtube-audio.html': ['YouTube Audio', 'Âm thanh YouTube'],
      '/library.html': ['Library', 'Thư viện'],
      '/shared-images.html': ['Shared Images', 'Ảnh chia sẻ'], '/slideshow.html': ['Slide Show', 'Trình chiếu'],
      '/admin.html': ['Administration', 'Quản trị']
    };
    const icons = {
      '/login.html': 'M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5',
      '/your-images.html': 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l6-6 4 4 3-3 5 5M8 7h.01',
      '/photo-tools.html': 'M4 20l12-12M14 4l1-3 1 3 3 1-3 1-1 3-1-3-3-1ZM5 6l1-3 1 3 3 1-3 1-1 3-1-3-3-1Z',
      '/generate.html': 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z',
      '/video.html': 'M3 5h12v14H3ZM15 10l6-4v12l-6-4Z',
      '/music-video.html': 'M3 5h12v14H3ZM15 10l6-4v12l-6-4ZM6 9h6M6 13h4',
      '/audio.html': 'M9 18V5l12-2v13M9 8l12-2M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
      '/youtube-audio.html': 'M12 3v12M7 10l5 5 5-5M4 17v4h16v-4',
      '/library.html': 'M3 5h6l2 2h10v13H3ZM5 5V3h6l2 2h6M7 12h10M7 16h6',
      '/shared-images.html': 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 10.5l6.8-4M8.6 13.5l6.8 4',
      '/slideshow.html': 'M3 3h18M4 3v13h16V3M12 16v5M8 21l4-3 4 3M10 7l5 3-5 3Z',
      '/admin.html': 'M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3ZM9 12l2 2 4-4'
    };
    nav.querySelectorAll('a').forEach(link => {
      if (link === brand) return;
      const path = icons[link.getAttribute('href')];
      if (!path) return;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.classList.add('site-nav-icon');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      shape.setAttribute('d', path); icon.append(shape);
      const label = document.createElement('span'); label.className = 'site-nav-label';
      label.textContent = link.textContent;
      link.replaceChildren(icon, label);
    });
    function translate() {
      const vi = document.documentElement.lang === 'vi'; const text = labels[vi ? 'vi' : 'en'];
      const headings = {
        '/your-images.html': ['Your creative library', 'Thư viện sáng tạo của bạn', 'Every memory. Every version. All in one place.', 'Mọi kỷ niệm, mọi phiên bản, trong một thư viện.'],
        '/generate.html': ['Create something new', 'Sáng tạo ảnh mới', 'Create from a prompt, with an optional reference photo.', 'Tạo ảnh từ mô tả, có thể thêm ảnh tham chiếu.'],
        '/video.html': ['Bring an idea to life', 'Biến ý tưởng thành chuyển động', 'Create a short video from a prompt or animate a photo.', 'Tạo video ngắn từ mô tả hoặc tạo chuyển động cho ảnh.'],
        '/audio.html': ['Music & Sound', 'Nhạc & âm thanh', 'Create something new, or work with a song you already have.', 'Sáng tạo âm thanh mới hoặc xử lý bài hát có sẵn.'],
        '/remix.html': ['Song workspace', 'Không gian bài hát', 'Rearrange music, separate vocals, and extract lyrics from your song.', 'Phối lại nhạc, tách giọng hát và trích xuất lời từ bài hát của bạn.'],
        '/library.html': ['Your image library', 'Thư viện ảnh của bạn', 'Your uploaded photos, restorations, and creations, together.', 'Ảnh tải lên, ảnh khôi phục và ảnh sáng tạo, trong một thư viện.'],
        '/photo-tools.html': ['Restore your photos', 'Khôi phục ảnh của bạn', 'Enhance, restore, and prepare your photos in one place.', 'Nâng cấp, khôi phục và chuẩn bị ảnh tại một nơi.'],
        '/shared-images.html': ['A little inspiration, shared', 'Cùng chia sẻ cảm hứng', 'Explore photos from your community.', 'Khám phá ảnh từ cộng đồng.'],
        '/slideshow.html': ['Your memories, in motion', 'Kỷ niệm của bạn, trong từng khung hình', 'Create a slideshow worth coming back to.', 'Tạo trình chiếu cho những kỷ niệm đáng nhớ.'],
        '/admin.html': ['Studio administration', 'Quản trị studio', 'Manage your workspace.', 'Quản lý không gian làm việc.'],
        '/login.html': ['Your ideas. Every medium.', 'Ý tưởng của bạn. Sáng tạo không giới hạn.', 'Create photos, video, music and sound in one workspace.', 'Sáng tạo ảnh, video, âm nhạc và âm thanh tại một nơi.']
      };
      const heading = headings[path];
      if (heading) {
        const title = hero.querySelector('h1'); const subtitle = hero.querySelector('#heroSubtitle') || hero.querySelector('h1 + p');
        if (title) title.textContent = heading[vi ? 1 : 0];
        if (subtitle) subtitle.textContent = heading[vi ? 3 : 2];
      }
      eyebrow.textContent = text[0]; footer.textContent = 'Photokia Creative · ' + text[1]; skip.textContent = text[2];
      nav.setAttribute('aria-label', vi ? 'Điều hướng chính' : 'Main navigation');
      navCaption.textContent = vi ? 'KHÔNG GIAN LÀM VIỆC' : 'WORKSPACE';
      nav.querySelectorAll('a').forEach(link => { if (link === brand) return; const label = links[link.getAttribute('href')]; if (label) (link.querySelector('.site-nav-label') || link).textContent = label[vi ? 1 : 0]; if (link.getAttribute('href') === '/photo-tools.html') link.title = vi ? 'Khôi phục ảnh' : 'Restore photos'; });
      corner.setAttribute('aria-label',vi?'Ngôn ngữ và giao diện':'Language and theme');
      const languageLabel = language?.querySelector('label'); if (languageLabel) languageLabel.textContent = text[3];
      const themeLabel = theme?.querySelector('span'); if (themeLabel) themeLabel.textContent = text[4];
      const settingsLabel=corner.querySelector('.studio-settings-label');
      if(settingsLabel)settingsLabel.textContent=vi?'Ngôn ngữ · Giao diện':'Language · Theme';
    }
    translate();
    new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  });
})();

/* One navigation map for every creative workspace. */
(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.photo-studio .section-nav');
    if (!nav) return;
    const groups = [
      ['Photos', 'Ảnh', [['/generate.html', 'Create images', 'Tạo ảnh'], ['/photo-tools.html', 'Restore & enhance', 'Khôi phục & nâng cấp']]],
      ['Music & audio', 'Nhạc & âm thanh', [['/audio.html', 'Create audio', 'Tạo âm thanh'], ['/youtube-audio.html', 'YouTube Audio', 'Âm thanh YouTube'], ['/remix.html#brief', 'Covers & arrangements', 'Cover & phối nhạc'], ['/remix.html#karaoke', 'Karaoke studio', 'Studio karaoke']]],
      ['Video', 'Video', [['/video.html', 'Create video', 'Tạo video'], ['/music-video.html', 'AI Music Video Studio', 'Studio video âm nhạc AI'], ['/slideshow.html', 'Slideshows', 'Trình chiếu']]],
      ['Library & sharing', 'Thư viện & chia sẻ', [['/library.html', 'Image library', 'Thư viện ảnh'], ['/audio.html#collection', 'Audio library', 'Thư viện âm thanh'], ['/shared-images.html', 'Community', 'Cộng đồng']]]
    ];
    nav.classList.add('studio-navigation');
    nav.querySelector('.site-nav-caption')?.remove();
    const auth = nav.querySelector('.site-nav-auth');
    const admin = nav.querySelector('a[href="/admin.html"]');
    const entries = [], headings = [];
    for (const [en, vi, items] of groups) {
      const caption = document.createElement('span');
      caption.className = 'studio-nav-heading'; headings.push({node:caption,en,vi});
      nav.insertBefore(caption, auth);
      for (const [href, english, vietnamese] of items) {
        let link = [...nav.querySelectorAll('a')].find(a => !a.classList.contains('site-brand') && a.getAttribute('href') === href);
        if (!link) {
          link = document.createElement('a'); link.href = href;
          const label = document.createElement('span'); label.className = 'site-nav-label'; link.append(label);
        }
        link.classList.add('studio-tool-link');
        nav.insertBefore(link, auth); entries.push({node:link,en:english,vi:vietnamese,href});
      }
    }
    // Replace the broad song link with specific tasks in the same persistent project.
    nav.querySelector('a[href="/remix.html"]')?.remove();
    if (admin) { admin.classList.add('studio-admin-link'); nav.insertBefore(admin, auth); }
    const appearance = document.querySelector('.site-corner-tools');
    if (appearance) {
      const label=document.createElement('span');label.className='studio-settings-label';
      label.textContent=document.documentElement.lang==='vi'?'Ngôn ngữ · Giao diện':'Language · Theme';
      label.setAttribute('aria-hidden','true');appearance.prepend(label);
      appearance.classList.add('studio-appearance');document.querySelector('.hero')?.append(appearance);
    }
    const currentPath=location.pathname;
    // Music destinations already live in the sidebar, including Audio library.
    document.querySelector('.music-navigation')?.setAttribute('hidden','');
    const context=currentPath==='/video.html'||currentPath==='/slideshow.html'?[
      ['/video.html','Create video','Tạo video'],['/slideshow.html','Slideshows','Trình chiếu']
    ]:['/generate.html','/photo-tools.html','/library.html','/your-images.html','/index.html','/shared-images.html'].includes(currentPath)?[
      ['/generate.html','Create images','Tạo ảnh'],['/photo-tools.html','Restore & enhance','Khôi phục & nâng cấp'],['/library.html','My images','Ảnh của tôi'],['/shared-images.html','Community','Cộng đồng']
    ]:[];
    let topMenu=null;
    if(context.length){
      topMenu=document.createElement('nav');topMenu.className='studio-top-navigation';topMenu.setAttribute('aria-label','Workspace menu');
      for(const [href]of context){const link=document.createElement('a');link.href=href;topMenu.append(link);}
      document.querySelector('.hero').after(topMenu);
      document.querySelector('.music-navigation')?.setAttribute('hidden','');
    }
    function sync() {
      const vi = document.documentElement.lang === 'vi';
      for (const entry of headings) entry.node.textContent = vi ? entry.vi : entry.en;
      const current = location.pathname === '/your-images.html' || location.pathname === '/index.html' ? '/library.html' : location.pathname;
      const key = current + (current === '/remix.html' ? (location.hash === '#brief' ? '#brief' : '#karaoke') : current === '/audio.html' && location.hash === '#collection' ? '#collection' : '');
      for (const entry of entries) {
        (entry.node.querySelector('.site-nav-label') || entry.node).textContent = vi ? entry.vi : entry.en;
        entry.node.removeAttribute('aria-current');
        if (entry.href === key) entry.node.setAttribute('aria-current','page');
      }
      if(topMenu){
        topMenu.setAttribute('aria-label',vi?'Menu không gian làm việc':'Workspace menu');
        [...topMenu.children].forEach((link,index)=>{link.textContent=context[index][vi?2:1];if(context[index][0]===key)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});
      }
    }
    // Tab changes use replaceState, so observe the selected tab as well as URL navigation.
    const tabs = document.querySelector('.music-task-tabs');
    if (tabs) new MutationObserver(sync).observe(tabs,{subtree:true,attributes:true,attributeFilter:['aria-selected']});
    window.addEventListener('hashchange', sync);
    new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    sync();
  });
})();

/* Shared activity monitor: visible even when the active tool's panel is closed. */
(() => {
  const tasks=new Map(),ids=new WeakMap();let sequence=0,panel,list,scheduled=false;
  const schedule=()=>{if(!panel||scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;render();});};
  window.PhotokiaActivity={set(id,state){if(state?.active){const previous=tasks.get(id);tasks.set(id,{...state,started:previous&&previous.key===state.key?previous.started:Date.now()});}else tasks.delete(id);schedule();}};
  function render(){
    const focused=panel.contains(document.activeElement)?document.activeElement.closest('[data-task]')?.dataset.task:null;
    const entries=[...tasks.entries()],suppressed=new Set(entries.map(([,task])=>task.progressId).filter(Boolean));
    for(const progress of document.querySelectorAll('progress:not([data-activity-ignore])')){
      if(panel.contains(progress)||progress.hidden||suppressed.has(progress.id)||progress.closest('[data-activity-ignore]'))continue;
      if(progress.hasAttribute('value')&&progress.value>=progress.max)continue;
      if(!ids.has(progress))ids.set(progress,'native-'+(++sequence));
      const status=progress.previousElementSibling?.matches('[role="status"]')?progress.previousElementSibling.textContent:'';
      entries.push([ids.get(progress),{label:progress.getAttribute('aria-label')||'Generating',detail:status,percent:progress.hasAttribute('value')?progress.value/progress.max*100:null}]);
    }
    panel.hidden=!entries.length;panel.setAttribute('aria-busy',String(!!entries.length));
    panel.querySelector('h2').textContent=entries.length===1?'System busy · 1 task':'System busy · '+entries.length+' tasks';
    list.replaceChildren();
    for(const [id,task]of entries){
      const row=document.createElement('div');row.className='studio-activity-row';row.dataset.task=id;
      const title=document.createElement('div');title.className='studio-activity-title';
      const label=document.createElement('strong'),value=document.createElement('span');label.textContent=task.label;
      const numeric=Number.isFinite(task.percent),cap=task.percentScope?100:99;value.textContent=numeric?(task.estimated?'Approximately ':'')+Math.round(Math.min(cap,Math.max(0,task.percent)))+'%'+(task.percentScope?' · '+task.percentScope:''):'Working…';title.append(label,value);
      const progress=document.createElement('progress');progress.max=100;progress.dataset.activityIgnore='';progress.setAttribute('aria-label',task.label);if(numeric){progress.value=Math.min(cap,Math.max(0,task.percent));if(task.percentScope)progress.setAttribute('aria-valuetext',`${Math.round(progress.value)}% of ${task.percentScope}`);}
      row.append(title,progress);if(typeof task.cancel==='function'){const cancel=document.createElement('button');cancel.type='button';cancel.className='studio-activity-cancel';cancel.textContent=task.cancelling?'Cancelling…':'Cancel';cancel.disabled=!!task.cancelling;cancel.onclick=task.cancel;row.append(cancel);}
      if(task.detail){const detail=document.createElement('p');detail.textContent=task.detail;row.append(detail);}
      if(Number.isFinite(task.stagePercent)){const sub=document.createElement('progress');sub.max=100;sub.value=task.stagePercent;sub.dataset.activityIgnore='';sub.setAttribute('aria-label','Current stage progress');row.append(sub);}
      list.append(row);
    }
    if(focused){const button=[...list.children].find(row=>row.dataset.task===focused)?.querySelector('.studio-activity-cancel');if(button&&!button.disabled)button.focus({preventScroll:true});}
  }
  function mount(){
    const shell=document.querySelector('.app-shell');if(!shell)return;
    panel=document.createElement('section');panel.className='studio-activity';panel.hidden=true;panel.setAttribute('aria-labelledby','studioActivityTitle');
    panel.innerHTML='<h2 id="studioActivityTitle" role="status" aria-live="polite">System activity</h2><div class="studio-activity-list"></div>';list=panel.querySelector('div');
    (shell.querySelector('.studio-top-navigation')||shell.querySelector('.hero')||shell.firstElementChild).after(panel);
    new MutationObserver(records=>{if(records.some(record=>!panel.contains(record.target)))schedule();}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','value','aria-valuenow']});
    schedule();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
