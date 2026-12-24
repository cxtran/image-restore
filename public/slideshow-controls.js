// One toolbar with direct controls. Pointer presence controls visibility.
(() => {
  const dock=document.querySelector('.player-zoom-tools');
  if(dock){
    dock.setAttribute('aria-label','Slideshow controls');
    const sizing=document.getElementById('playerFitMode'),keep=document.getElementById('playerKeepFraming'),repeat=document.getElementById('playerRepeatMode'),count=document.getElementById('playerRepeatCount'),status=document.getElementById('playerRepeatStatus');
    const internal=document.createElement('div');internal.hidden=true;
    for(const control of [sizing,keep,repeat])internal.append(control.closest('label'));
    dock.append(internal);
    function button(id){const control=document.createElement('button');control.type='button';control.id=id;control.className='player-cycle-control';return control;}
    const sizeButton=button('playerSizingQuick'),lockButton=button('playerFramingQuick'),repeatButton=button('playerRepeatQuick');
    dock.prepend(lockButton);dock.prepend(sizeButton);dock.append(repeatButton);
    const countWrap=document.getElementById('playerRepeatCountWrap');internal.append(countWrap);
    status.classList.add('player-sr-only');dock.append(status);
    const icon=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    const extraCycles=[];
    const sizingIcons={
      fit:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m6 8 4 4m0-3v3H7m11 4-4-4m0 3v-3h3"/>',
      fill:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 12-4-4m0 3V8h3m5 4 4 4m0-3v3h-3"/>',
      native:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 10v4m8-4v4"/><circle cx="12" cy="10.5" r=".4"/><circle cx="12" cy="13.5" r=".4"/>'
    };
    sizeButton.onclick=()=>{const modes=['fit','fill','native'];sizing.value=modes[(modes.indexOf(sizing.value)+1)%modes.length];sizing.dispatchEvent(new Event('change',{bubbles:true}));};
    lockButton.onclick=()=>{keep.checked=!keep.checked;keep.dispatchEvent(new Event('change',{bubbles:true}));};
    repeatButton.onclick=()=>{
      const next=SlideshowRepeat.cycle({repeatMode:repeat.value,repeatCount:count.value});repeat.value=next.repeatMode;count.value=String(next.repeatCount);
      repeat.dispatchEvent(new Event('change',{bubbles:true}));
    };
    function updateLabels(){
      sizeButton.innerHTML=icon(sizingIcons[sizing.value]||sizingIcons.fit);
      sizeButton.title=`Image sizing: ${sizing.selectedOptions[0]?.textContent||'Fit'} · click to change`;
      sizeButton.setAttribute('aria-label',sizeButton.title);
      lockButton.innerHTML=icon(`<rect x="5" y="10" width="14" height="11" rx="2"/><path d="${keep.checked?'M8 10V7a4 4 0 0 1 8 0v3':'M8 10V7a4 4 0 0 1 8 0'}"/><path d="M12 14v3"/>`);
      lockButton.setAttribute('aria-pressed',String(keep.checked));lockButton.title=keep.checked?'Keep framing between slides: on':'Keep framing between slides: off';lockButton.setAttribute('aria-label',lockButton.title);
      const plays=repeat.value==='always'?'∞':repeat.value==='once'?'1':count.value;
      repeatButton.innerHTML=icon('<path d="M4 10V8a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 14v2a3 3 0 0 1-3 3H5m3-3-3 3 3 3"/>')+`<span class="player-quick-badge" aria-hidden="true">${Number.isFinite(Number(plays))?Number(plays):'∞'}</span>`;
      repeatButton.title=`Repeat: ${repeat.value==='always'?'Always repeat':plays+' total plays'} · click to change`;repeatButton.setAttribute('aria-label',repeatButton.title);
      for(const item of extraCycles){
        item.button.hidden=item.visible?!item.visible():false;
        item.button.title=`${item.label}: ${item.value()} · click to change`;item.button.setAttribute('aria-label',item.button.title);
        item.badge.textContent=item.short();
      }
    }
    document.body.classList.add('player-controls-flat');
    const title=document.createElement('div');title.className='player-title-chip';title.append(document.getElementById('playerName'));document.body.append(title);
    const transport=document.createElement('div');transport.className='player-dock-group';transport.setAttribute('role','group');transport.setAttribute('aria-label','Playback');
    for(const id of ['prevSlide','togglePlay','nextSlide'])transport.append(document.getElementById(id));dock.prepend(transport);
    function addCycle({id,controlId,label,svg,values,short,visible}){
      const control=document.getElementById(controlId),labelNode=control.closest('label');if(labelNode)internal.append(labelNode);
      const cycleButton=button(id),badge=document.createElement('span');badge.className='player-quick-badge';badge.setAttribute('aria-hidden','true');cycleButton.innerHTML=icon(svg);cycleButton.append(badge);dock.append(cycleButton);
      const value=()=>control.tagName==='SELECT'?control.selectedOptions[0]?.textContent||control.value:control.value;
      extraCycles.push({button:cycleButton,badge,label,value,short:()=>short?short(control.value):control.value,visible});
      cycleButton.onclick=()=>{
        const choices=values||[...control.options].map(option=>option.value);
        let index=choices.map(String).indexOf(control.value);control.value=String(choices[(index+1)%choices.length]);control.dispatchEvent(new Event('change',{bubbles:true}));
      };
    }
    const clock='<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>';
    const fx='<path d="M4 5h10v14H4zM17 5h3v14h-3M8 8l3 4-3 4"/>';
    const grid='<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 10h18M10 3v18"/>';
    addCycle({id:'playerSpeedQuick',controlId:'speedInput',label:'Seconds per slide',svg:clock,values:[1,2,3,4,5,8,10,15,20,30],short:value=>value+'s'});
    addCycle({id:'playerTransitionQuick',controlId:'effectInput',label:'Transition',svg:fx,short:value=>({'fade':'F','crossfade':'X','zoom':'↗','zoom-out':'↙','slide':'←','slide-right':'→','slide-up':'↑','slide-down':'↓','wipe-left':'◀','wipe-right':'▶','blur':'B','random':'?','none':'—'}[value]||'F')});
    addCycle({id:'playerTransitionSpeedQuick',controlId:'transitionDurationInput',label:'Transition speed',svg:clock,short:value=>(Number(value)/1000)+'s'});
    addCycle({id:'playerLayoutQuick',controlId:'layoutInput',label:'Layout',svg:grid,short:value=>({single:'1',title:'G',mansory:'M'}[value])});
    const gridVisible=()=>document.getElementById('layoutInput').value==='title',masonryVisible=()=>document.getElementById('layoutInput').value==='mansory';
    addCycle({id:'playerRowsQuick',controlId:'titleRowsInput',label:'Grid rows',svg:grid,values:[1,2,3,4,5,6],visible:gridVisible});
    addCycle({id:'playerColumnsQuick',controlId:'titleColsInput',label:'Grid columns',svg:grid,values:[1,2,3,4,5,6,7,8],visible:gridVisible});
    addCycle({id:'playerMasonryModeQuick',controlId:'mansorySizeModeInput',label:'Masonry sizing',svg:grid,short:value=>value==='auto'?'A':'C',visible:masonryVisible});
    addCycle({id:'playerMasonrySizeQuick',controlId:'mansorySizeInput',label:'Masonry photo size',svg:grid,values:[120,180,220,260,320,400,520],visible:()=>masonryVisible()&&document.getElementById('mansorySizeModeInput').value==='custom'});
    addCycle({id:'playerThemeQuick',controlId:'themeInput',label:'Theme',svg:'<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>',short:value=>value[0].toUpperCase()});
    const utilities=document.createElement('div');utilities.className='player-dock-group';utilities.setAttribute('role','group');utilities.setAttribute('aria-label','Player utilities');
    for(const id of ['musicToggle','fullscreenBtn','backBtn'])utilities.append(document.getElementById(id));dock.append(utilities);
    const announcement=document.createElement('output');announcement.className='player-sr-only';announcement.setAttribute('aria-live','polite');dock.append(announcement);
    dock.addEventListener('click',event=>{const control=event.target.closest('button');if(control?.classList.contains('player-cycle-control'))announcement.textContent=control.title;});
    dock.addEventListener('change',updateLabels);dock.addEventListener('click',updateLabels);updateLabels();
    new MutationObserver(updateLabels).observe(status,{childList:true,subtree:true});
  }
  let touchTimeout;
  const show = () => document.body.classList.remove('player-controls-idle');
  const hide = () => document.body.classList.add('player-controls-idle');
  hide();
  document.documentElement.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')show();});
  document.documentElement.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch')hide();});
  document.addEventListener('pointermove',event=>{if(event.pointerType!=='touch'){if(event.clientX>=0&&event.clientY>=0&&event.clientX<window.innerWidth&&event.clientY<window.innerHeight)show();else hide();}},{passive:true});
  window.addEventListener('blur',hide);
  document.addEventListener('keydown',show);
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'){show();return;}
    show();clearTimeout(touchTimeout);
    touchTimeout=setTimeout(()=>{
      if(!document.querySelector('.player-settings[open]')&&!document.activeElement?.matches('#playerRepeatCount'))hide();
    },3500);
  },{passive:true});
  if (typeof setToolbarCollapsed === 'function') setToolbarCollapsed(true);
})();
