(function(root){
  'use strict';
  function normalize(config={}){
    const repeatMode=['once','count','always'].includes(config.repeatMode)?config.repeatMode:'always';
    const repeatCount=repeatMode==='once'?1:Math.max(1,Math.min(3,Math.floor(Number(config.repeatCount)||1)));
    return {repeatMode,repeatCount};
  }
  function advance({index,total,step=1,completed=0,repeatMode='always',repeatCount=1}){
    if(total<=0)return {index:0,completed,finished:true};
    if(index+step<total)return {index:index+step,completed,finished:false};
    completed+=1;
    const finished=repeatMode!=='always'&&completed>=(repeatMode==='once'?1:repeatCount);
    return {index:finished?index:0,completed,finished};
  }
  function cycle(config){
    const current=normalize(config);
    if(current.repeatMode==='always')return {repeatMode:'once',repeatCount:1};
    if(current.repeatMode==='once'||current.repeatCount===1)return {repeatMode:'count',repeatCount:2};
    if(current.repeatCount===2)return {repeatMode:'count',repeatCount:3};
    return {repeatMode:'always',repeatCount:1};
  }
  const api={normalize,advance,cycle};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SlideshowRepeat=api;
})(typeof window==='undefined'?globalThis:window);
