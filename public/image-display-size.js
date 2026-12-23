(() => {
  'use strict';
  const library = document.querySelector('.photo-library-options');
  const host = library || document.querySelector('.generation-bulk-tools');
  if (!host) return;
  const key = `photoStudio.${library ? 'library' : 'generate'}.imageSize`;
  const label = document.createElement('label'); label.className = 'image-size-control';
  const caption = document.createElement('span');
  const input = document.createElement('input'); input.type = 'range'; input.min = '160'; input.max = '640'; input.step = '20';
  input.value = library ? '240' : '480';
  try {
    const saved = Number(localStorage.getItem(key));
    if (saved >= 160 && saved <= 640) input.value = String(saved);
  } catch (_) { /* Size controls also work without browser storage. */ }
  const output = document.createElement('output');
  input.id = library ? 'libraryImageSize' : 'generationImageSize'; output.htmlFor = input.id;
  label.append(caption, input, output); host.append(label);
  function update() {
    document.body.style.setProperty('--display-image-size', `${input.value}px`);
    output.value = `${input.value}px`;
    input.setAttribute('aria-valuetext', `${input.value} pixels`);
  }
  function translate() { caption.textContent = document.documentElement.lang === 'vi' ? 'Cỡ ảnh' : 'Image size'; }
  input.addEventListener('input', update);
  input.addEventListener('change', () => { try { localStorage.setItem(key, input.value); } catch (_) {} });
  new MutationObserver(translate).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
  update(); translate();
})();
