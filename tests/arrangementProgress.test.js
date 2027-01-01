const test=require('node:test'),assert=require('node:assert/strict');
const {createArrangementProgress,fileProgress}=require('../utils/arrangementProgress');

test('cover progress measures the active sampler section and clears percentages during finalization',()=>{
  const progress=createArrangementProgress({a:{class_type:'KSampler',inputs:{steps:16}},b:{class_type:'KSampler',inputs:{steps:16}},mix:{class_type:'PhotoStudioArrangementMix'},master:{class_type:'PhotoStudioArrangementMaster'},save:{class_type:'SaveAudio'}});
  progress.event('executing',{node:'a'});progress.event('progress',{value:8,max:16});
  assert.equal(progress.state().progress,50);assert.match(progress.state().status,/section 1\/2/);
  progress.event('progress',{value:4,max:16});assert.equal(progress.state().progress,50,'Out-of-order step updates do not rewind the section');
  progress.event('executing',{node:'a'});assert.equal(progress.state().progress,50,'Duplicate node notifications must not imply completion');
  progress.event('executing',{node:'b'});assert.equal(progress.state().progress,null);
  progress.event('progress',{value:4,max:16});assert.equal(progress.state().progress,25);assert.match(progress.state().status,/section 2\/2/);
  for(const node of ['mix','master','save']){
    progress.event('executing',{node});assert.equal(progress.state().progress,null);
    progress.event('progress',{node:'b',value:16,max:16});assert.equal(progress.state().progress,null,'Late sampler events must not turn export into 100%');
  }
  assert.match(progress.state().status,/Exporting/);
  progress.event('connection_lost');assert.equal(progress.state().progress,null);
});

test('file progress reports measured bytes, handles unknown length, and never estimates validation',()=>{
  const file={kind:'song_flac',index:2,count:4};
  const measured=fileProgress({...file,loaded:14080000,total:32000000});
  assert.equal(measured.progress,44);assert.equal(measured.progress_scope,'transfer');assert.match(measured.status,/44% of this file/);
  assert.equal(measured.transfer.completed_files,2);
  assert.equal(fileProgress({...file,loaded:500}).progress,null);
  assert.equal(fileProgress({...file,loaded:500,total:NaN}).progress,null);
  assert.equal(fileProgress({...file,loaded:-10,total:100}).progress,0);
  assert.equal(fileProgress({...file,loaded:110,total:100}).progress,100);
  const validating=fileProgress({...file,loaded:100,total:100,checking:true});
  assert.equal(validating.progress,null);assert.equal(validating.progress_scope,'validation');assert.match(validating.status,/Checking lossless song/);
});
