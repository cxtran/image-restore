// Pointer presence controls visibility; the controls button still expands the toolbar.
(() => {
  let touchTimeout;
  const show = () => document.body.classList.remove('player-controls-idle');
  const hide = () => document.body.classList.add('player-controls-idle');
  hide();
  document.documentElement.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')show();});
  document.documentElement.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch')hide();});
  document.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')show();},{passive:true});
  window.addEventListener('blur',hide);
  document.addEventListener('keydown',show);
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'){show();return;}
    show();clearTimeout(touchTimeout);
    touchTimeout=setTimeout(()=>{
      if(!document.querySelector('.player-settings[open]'))hide();
    },3500);
  },{passive:true});
  if (typeof setToolbarCollapsed === 'function') setToolbarCollapsed(true);
})();
