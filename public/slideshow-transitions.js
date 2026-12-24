(function(root){
  'use strict';
  const effects=[['fade','Fade'],['crossfade','Crossfade'],['zoom','Gentle zoom in'],['zoom-out','Gentle zoom out'],['slide','Slide left'],['slide-right','Slide right'],['slide-up','Slide up'],['slide-down','Slide down'],['wipe-left','Wipe left'],['wipe-right','Wipe right'],['blur','Soft-focus dissolve'],['random','Random'],['none','None']];
  const normalize=value=>effects.some(([id])=>id===value)?value:'fade';
  function populate(select){if(!select)return;const selected=normalize(select.value);select.replaceChildren(...effects.map(([id,label])=>new Option(label,id)));select.value=selected;}
  function animate(image,effect,duration=650,previous=null){
    image.getAnimations().forEach(animation=>animation.cancel());
    image.parentElement?.querySelectorAll('.player-transition-previous').forEach(ghost=>ghost.remove());
    for(const name of [...image.classList])if(name.startsWith('effect-'))image.classList.remove(name);
    effect=normalize(effect);image.dataset.transition=effect;
    if(effect==='none'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    if(effect==='random'){const choices=effects.filter(([id])=>!['random','none'].includes(id));effect=choices[Math.floor(Math.random()*choices.length)][0];}
    duration=Math.min(2000,Math.max(150,Number(duration)||650));
    let from={opacity:0},to={opacity:1};
    if(effect==='crossfade'&&previous)from.opacity=1;
    const movement={zoom:'scale(.96)','zoom-out':'scale(1.04)',slide:'translateX(6%)','slide-right':'translateX(-6%)','slide-up':'translateY(6%)','slide-down':'translateY(-6%)'};
    if(movement[effect]){from.transform=movement[effect];to.transform='none';}
    if(effect==='wipe-left'){from={clipPath:'inset(0 100% 0 0)'};to={clipPath:'inset(0 0% 0 0)'};}
    if(effect==='wipe-right'){from={clipPath:'inset(0 0 0 100%)'};to={clipPath:'inset(0 0 0 0%)'};}
    if(effect==='blur'){from.filter='blur(8px)';to.filter='blur(0px)';}
    if(previous?.getAttribute('src')&&image.parentElement){
      previous.removeAttribute('id');previous.className='player-transition-previous';previous.alt='';previous.setAttribute('aria-hidden','true');
      Object.assign(previous.style,{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%, -50%)',pointerEvents:'none',zIndex:'1',animation:'none'});
      image.parentElement.append(previous);
      const outgoing=previous.animate([{opacity:1},{opacity:0}],{duration,easing:'ease-in-out'});outgoing.onfinish=()=>previous.remove();outgoing.oncancel=()=>previous.remove();
    }
    image.animate([from,to],{duration,easing:'cubic-bezier(.22,.61,.36,1)'});
  }
  const api={effects,normalize,populate,animate};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SlideshowTransitions=api;
})(typeof window==='undefined'?globalThis:window);
