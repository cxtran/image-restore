const {createRemoteAudioWorker}=require('../services/youtubeAudioRemoteWorker');
const worker=createRemoteAudioWorker({origin:process.env.YOUTUBE_AUDIO_COORDINATOR,token:process.env.YOUTUBE_AUDIO_WORKER_TOKEN,root:process.env.YOUTUBE_AUDIO_SCRATCH||'/tmp/creative-audio'});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>worker.stop());
worker.start().catch(e=>{console.error('Remote audio worker stopped:',e.message);process.exitCode=1;});
