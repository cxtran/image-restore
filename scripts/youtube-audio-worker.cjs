require('dotenv').config();
const {createYoutubeAudio}=require('../services/youtubeAudio');
const {createYoutubeAudioWorker}=require('../services/youtubeAudioWorker');
const service=createYoutubeAudio(),worker=createYoutubeAudioWorker(service);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>worker.stop());
worker.start().catch(e=>{console.error('YouTube audio worker stopped:',e.message);process.exitCode=1;}).finally(()=>service.db.end());
