// Only the explicit control arrow opens or closes the toolbar.
(() => {
  document.body.classList.remove('player-controls-idle');
  if (typeof setToolbarCollapsed === 'function') setToolbarCollapsed(true);
})();
