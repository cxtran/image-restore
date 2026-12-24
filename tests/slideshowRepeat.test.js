const test=require('node:test'),assert=require('node:assert/strict'),{normalize,advance,cycle}=require('../public/slideshow-repeat');
test('finite repeat counts stop on the final slide and include the first play',()=>{
  let state={index:0,total:3,completed:0,repeatMode:'count',repeatCount:2};
  for(const expected of [1,2,0,1,2]){const next=advance(state);assert.equal(next.index,expected);assert.equal(next.finished,false);Object.assign(state,next);}
  const end=advance(state);assert.equal(end.finished,true);assert.equal(end.index,2);assert.equal(end.completed,2);
  assert.equal(advance({index:2,total:3,repeatMode:'once'}).finished,true);
});
test('repeat handles single photos and grid pages while legacy shows loop forever',()=>{
  assert.equal(advance({index:0,total:1,repeatMode:'once'}).finished,true);
  assert.equal(advance({index:0,total:1,repeatMode:'always'}).finished,false);
  const next=advance({index:0,total:5,step:4,repeatMode:'once'});assert.equal(next.index,4);assert.equal(advance({...next,total:5,step:4,repeatMode:'once'}).finished,true);
  assert.deepEqual(normalize({}),{repeatMode:'always',repeatCount:1});assert.equal(normalize({repeatMode:'count',repeatCount:99999}).repeatCount,3);assert.equal(normalize({repeatMode:'once',repeatCount:4}).repeatCount,1);
  let current={repeatMode:'always'};for(const count of [1,2,3,0]){current=cycle(current);assert.equal(current.repeatMode==='always'?0:current.repeatCount,count);}
});
