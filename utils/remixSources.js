function matchesSong(track,source){
  if(!track)return false;if(!source||track.file===source.file)return true;
  if(track.source_file&&track.source_file!==source.file)return false;
  const sourceSeconds=Number(source.seconds),trackSeconds=Number(track.seconds);
  if(Number.isFinite(sourceSeconds)&&Number.isFinite(trackSeconds))return Math.abs(sourceSeconds-trackSeconds)<=.4;
  return track.source_file===source.file;
}
module.exports={matchesSong};
