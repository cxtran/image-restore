(function(root) {
  'use strict';
  const groups=[
    {name:'Guitars & bass',items:[['acoustic-guitar','Acoustic guitar'],['nylon-guitar','Nylon-string guitar'],['electric-guitar','Clean electric guitar'],['rock-guitar','Distorted electric guitar'],['steel-guitar','Steel guitar'],['electric-bass','Electric bass'],['upright-bass','Upright bass']]},
    {name:'Keys, strings & electronics',items:[['piano','Acoustic piano'],['electric-piano','Electric piano'],['organ','Organ'],['strings','String ensemble'],['violin','Violin'],['cello','Cello'],['synth-pads','Synth pads'],['synth-bass','Synth bass']]},
    {name:'Wind & traditional instruments',items:[['saxophone','Saxophone'],['trumpet','Trumpet'],['flute','Flute'],['accordion','Accordion'],['harmonica','Harmonica'],['dan-bau','Đàn bầu'],['dan-tranh','Đàn tranh'],['guitar-phim-lom','Guitar phím lõm']]},
    {name:'Drums & percussion',items:[['drum-kit','Acoustic drum kit'],['brush-drums','Brushed drums'],['cross-stick','Cross-stick percussion'],['hand-percussion','Hand percussion'],['maracas','Maracas']]}
  ];
  const catalog=groups.flatMap(group=>group.items.map(([id,name])=>({id,name})));
  function normalize(mode='style',selection=[]) {
    if(!['style','custom'].includes(mode)||!Array.isArray(selection)||selection.length>8||selection.some(id=>!catalog.some(item=>item.id===id)))throw Error('Choose up to eight supported instruments.');
    const instruments=catalog.filter(item=>selection.includes(item.id)).map(item=>item.id);
    if(mode==='custom'&&!instruments.length)throw Error('Choose at least one instrument or select Follow style.');
    return {instrument_mode:mode,instruments};
  }
  function instruction(mode,selection) {
    if(mode!=='custom')return '';
    const names=catalog.filter(item=>selection.includes(item.id)).map(item=>item.name);
    return names.length?`Main instrument selection: ${names.join(', ')}. Give these instruments priority over conflicting instrument suggestions in the style description. Preserve the selected style's rhythm and mood, adapting the arrangement to this palette. Avoid adding unselected prominent instruments.`:'';
  }
  const api={groups,catalog,normalize,instruction};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PhotokiaAudioInstruments=api;
})(typeof window==='object'?window:globalThis);
