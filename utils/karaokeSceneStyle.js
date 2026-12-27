const styles=require('../public/karaoke-scene-styles');
function resolveSceneStyle(settings={},hasPeople=true){
  const style=styles.find(style=>style.id===(settings.scene_style||'cinematic'));
  if(!style)throw new Error('Choose a supported scene theme / style.');
  const appearance=hasPeople?' When people appear, cast photogenic adults with beautiful or handsome, natural individual features, polished grooming, flattering lighting and expressive faces. Dress them in stylish, well-fitted, coordinated clothing suited to the story, setting, weather and period. Keep recurring characters visually consistent, including their hair and wardrobe. Render natural anatomy and carefully formed hands.':'';
  return {id:style.id,label:style.label,guidance:style.prompt+appearance+(!hasPeople?' No people selected: apply this aesthetic to scenery and objects only; omit all character or figure elements.':'')+(settings.scene_direction?' Additional visual direction from the user: '+settings.scene_direction:'')};
}
module.exports={resolveSceneStyle,styles};
