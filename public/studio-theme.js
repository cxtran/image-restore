(function () {
  'use strict';
  const storageKey = 'imageRestore.studioTheme.v1';
  const themes = [
    ['charcoal', 'Charcoal'],
    ['graphite', 'Graphite'],
    ['grey', 'Neutral Grey'],
    ['light', 'Light']
  ];
  const valid = value => themes.some(([id]) => id === value);
  const pickers = [];
  function apply(value, save = false) {
    const theme = valid(value) ? value : 'charcoal';
    document.documentElement.dataset.studioTheme = theme;
    for (const picker of pickers) picker.value = theme;
    if (save) {
      try { localStorage.setItem(storageKey, theme); } catch (_) { /* The current page still switches when storage is unavailable. */ }
    }
  }
  let initial = 'charcoal';
  try { initial = localStorage.getItem(storageKey) || initial; } catch (_) {}
  apply(initial);
  function makePicker(container, before, id) {
    if (!container) return;
    const label = document.createElement('label');
    label.className = 'studio-theme-picker';
    const text = document.createElement('span');
    text.textContent = 'Theme';
    const select = document.createElement('select');
    select.id = id;
    select.className = 'studio-theme-select';
    select.setAttribute('aria-label', 'Workspace theme');
    for (const [value, name] of themes) select.add(new Option(name, value));
    select.value = document.documentElement.dataset.studioTheme;
    select.addEventListener('change', () => apply(select.value, true));
    pickers.push(select);
    label.append(text, select);
    container.insertBefore(label, before || null);
  }
  document.addEventListener('DOMContentLoaded', () => {
    makePicker(document.querySelector('.section-nav'), null, 'studioTheme');
    const header = document.querySelector('#restoreModal .rm-header');
    makePicker(header, header?.querySelector('#restoreClose'), 'restoreWorkspaceTheme');
    const slideshowHeader = document.querySelector('.slideshow-modal-dialog > .panel-head');
    makePicker(slideshowHeader, slideshowHeader?.querySelector('#closeCreateModal'), 'slideshowWorkspaceTheme');
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) apply(event.newValue);
  });
})();
