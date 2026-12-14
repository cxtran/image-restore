(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const shell = document.querySelector('.app-shell');
    const hero = shell?.querySelector('.hero');
    const nav = shell?.querySelector('.section-nav');
    if (!hero || !nav) return;
    document.body.classList.add('photo-studio');
    const skip = document.createElement('a');
    skip.className = 'site-skip'; skip.href = '#siteContent';
    document.body.prepend(skip);
    const content = shell.querySelector('section.panel');
    if (content) { content.id ||= 'siteContent'; skip.href = '#' + content.id; content.tabIndex = -1; }
    const eyebrow = document.createElement('p');
    eyebrow.className = 'site-eyebrow'; hero.prepend(eyebrow);
    const tools = document.createElement('div'); tools.className = 'site-nav-tools';
    const language = shell.querySelector('.language-toggle-wrap');
    const theme = nav.querySelector('.studio-theme-picker');
    if (language) tools.append(language);
    if (theme) tools.append(theme);
    nav.append(tools);
    nav.setAttribute('aria-label', 'Main navigation');
    const path = location.pathname === '/' ? '/login.html' : location.pathname === '/index.html' ? '/your-images.html' : location.pathname;
    nav.querySelectorAll('a').forEach(link => {
      if (link.getAttribute('href') === path) link.setAttribute('aria-current', 'page');
    });
    const footer = document.createElement('footer'); footer.className = 'site-footer';
    shell.append(footer);
    const labels = {
      en: ['AI photo enhancement', 'Upload. Enhance. Download.', 'Skip to content', 'Language', 'Theme'],
      vi: ['Nâng cấp ảnh bằng AI', 'Tải ảnh lên. Nâng cấp. Tải xuống.', 'Đến nội dung chính', 'Ngôn ngữ', 'Giao diện']
    };
    const links = {
      '/login.html': ['Sign in', 'Đăng nhập'], '/your-images.html': ['Your Images', 'Ảnh của bạn'],
      '/shared-images.html': ['Shared Images', 'Ảnh chia sẻ'], '/slideshow.html': ['Slide Show', 'Trình chiếu'],
      '/admin.html': ['Administration', 'Quản trị']
    };
    const icons = {
      '/login.html': 'M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5',
      '/your-images.html': 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l6-6 4 4 3-3 5 5M8 7h.01',
      '/shared-images.html': 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 10.5l6.8-4M8.6 13.5l6.8 4',
      '/slideshow.html': 'M3 3h18M4 3v13h16V3M12 16v5M8 21l4-3 4 3M10 7l5 3-5 3Z',
      '/admin.html': 'M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3ZM9 12l2 2 4-4'
    };
    nav.querySelectorAll('a').forEach(link => {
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
      eyebrow.textContent = text[0]; footer.textContent = 'Image Restore Studio · ' + text[1]; skip.textContent = text[2];
      nav.setAttribute('aria-label', vi ? 'Điều hướng chính' : 'Main navigation');
      nav.querySelectorAll('a').forEach(link => { const label = links[link.getAttribute('href')]; if (label) (link.querySelector('.site-nav-label') || link).textContent = label[vi ? 1 : 0]; });
      const languageLabel = language?.querySelector('label'); if (languageLabel) languageLabel.textContent = text[3];
      const themeLabel = theme?.querySelector('span'); if (themeLabel) themeLabel.textContent = text[4];
    }
    translate();
    new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  });
})();
