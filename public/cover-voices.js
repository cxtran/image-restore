/* Shared choices for the Cover UI, saved projects and generation jobs. */
((root,factory)=>{if(typeof module==='object'&&module.exports)module.exports=factory();else root.PhotokiaCoverVoices=factory();})(typeof window==='undefined'?globalThis:window,()=>{
  const languages=Object.freeze({unknown:'Follow source (unspecified)',vi:'Vietnamese',en:'English',es:'Spanish',fr:'French',de:'German',it:'Italian',pt:'Portuguese',ja:'Japanese',ko:'Korean',zh:'Mandarin Chinese',hi:'Hindi',ar:'Arabic'});
  function validateLanguage(value='unknown'){if(typeof value!=='string'||!Object.hasOwn(languages,value))throw Object.assign(new Error('Choose a supported original song language.'),{status:422});return value;}
  const presets=Object.freeze([
    {id:'warm-alto',name:'Warm alto',description:'Warm female alto, rounded tone, intimate and expressive singing'},
    {id:'clear-soprano',name:'Clear soprano',description:'Clear female soprano, bright tone, graceful and precise singing'},
    {id:'airy-female',name:'Airy female',description:'Airy female vocals, soft breathy tone, gentle intimate singing'},
    {id:'soulful-female',name:'Soulful female',description:'Rich female vocals, soulful resonant tone, emotional powerful singing'},
    {id:'warm-baritone',name:'Warm baritone',description:'Warm male baritone, deep rounded tone, relaxed expressive singing'},
    {id:'clear-tenor',name:'Clear tenor',description:'Clear male tenor, bright resonant tone, confident melodic singing'},
    {id:'husky-male',name:'Husky male',description:'Husky male vocals, textured tone, intimate conversational singing'},
    {id:'androgynous',name:'Androgynous',description:'Androgynous vocals, smooth balanced tone, natural expressive singing'}
  ].map(Object.freeze));
  function validate(value='auto'){
    if(value==='auto'||typeof value==='string'&&(presets.some(p=>value==='ai:'+p.id)||/^reference:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)))return value;
    throw Object.assign(new Error('Choose an available AI voice style or a saved voice reference.'),{status:422});
  }
  const referenceId=value=>value?.startsWith('reference:')?value.slice(10):null;
  const instructions=value=>presets.find(p=>value==='ai:'+p.id)?.description||'';
  return Object.freeze({presets,languages,validateLanguage,validate,referenceId,instructions});
});
