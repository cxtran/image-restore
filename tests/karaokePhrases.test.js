const test=require('node:test'),assert=require('node:assert/strict'),{splitAlignedCues}=require('../utils/karaokePhrases');
test('opening phrases split at real pauses and preserve every word and timestamp',()=>{
 const words=Array.from({length:12},(_,i)=>({text:'Từ'+i,start:12+i+(i>=8?.4:0),end:12.9+i+(i>=8?.4:0),aligned:true}));
 const cues=splitAlignedCues([{text:words.map(w=>w.text).join(' '),start:12,end:24.3,words}]);assert.equal(cues.length,2);assert.equal(cues[0].words.length,8);assert.deepEqual(cues.flatMap(c=>c.words),words);assert.equal(cues[1].start,20.4);assert.equal(cues.map(c=>c.text).join(' '),words.map(w=>w.text).join(' '));
});
