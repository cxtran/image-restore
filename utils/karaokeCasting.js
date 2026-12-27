const backgrounds=Object.freeze({
  auto:'Auto · follow lyric language',
  vietnamese:'Vietnamese',chinese:'Chinese',japanese:'Japanese',korean:'Korean',
  'southeast-asian':'Southeast Asian','south-asian':'South Asian',
  'middle-eastern':'Middle Eastern / North African',
  black:'Black / African descent',white:'White / European descent',latino:'Latino / Latina',
  diverse:'Diverse cast',none:'No people · scenery only'
});
function resolveCasting(choice='auto',language='vi'){
  if(!Object.hasOwn(backgrounds,choice))throw new Error('Choose a supported character background.');
  const automatic={vi:'vietnamese',zh:'chinese',ja:'japanese',ko:'korean',hi:'south-asian',ar:'middle-eastern'};
  const resolved=choice==='auto'?(automatic[language]||'diverse'):choice;
  const direction=resolved==='none'?'Create scenery-only images. Do not include any people, faces, human figures or silhouettes.':resolved==='diverse'?'When people appear, use a diverse cast appropriate to the lyric story and its setting.':`When people appear, cast ${backgrounds[resolved]} characters consistently throughout the scenes.`;
  return {choice,resolved,label:backgrounds[resolved],guidance:direction+' Keep characters natural and respectful, with varied individual appearances and coordinated story-appropriate clothing. Do not use caricatures, stereotyped facial traits or ethnic costumes unless explicitly required by the lyric setting. Keep recurring characters visually consistent. Do not add people to a scene just to demonstrate the casting choice.'};
}
module.exports={backgrounds,resolveCasting};
