(function(root){
  'use strict';
  const normalize=value=>['fit','fill','native'].includes(value)?value:'fit';
  function apply(image,mode){
    image.dataset.sizingMode=normalize(mode);
    const update=()=>{
      const native=image.dataset.sizingMode==='native';
      image.style.width='100%';image.style.height='100%';
      image.style.maxWidth=native&&image.naturalWidth?`${Number(image.dataset.frameWidth)||Number(image.dataset.intrinsicWidth)||image.naturalWidth}px`:'100%';
      image.style.maxHeight=native&&image.naturalHeight?`${Number(image.dataset.frameHeight)||Number(image.dataset.intrinsicHeight)||image.naturalHeight}px`:'100%';
      image.style.objectFit=image.dataset.sizingMode==='fill'?'cover':native?'scale-down':'contain';
      image.style.objectPosition='center';
      if(image.dataset.sizingMasonry==='true'){image.style.height='auto';image.style.maxHeight='none';}
    };
    if(!image.__sizingBound){image.addEventListener('load',()=>apply(image,image.dataset.sizingMode));image.__sizingBound=true;}
    update();
  }
  const api={normalize,apply};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SlideshowSizing=api;
})(typeof window==='undefined'?globalThis:window);
