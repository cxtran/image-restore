class GenerationCancelled extends Error {constructor(){super('Generation cancelled.');this.name='AbortError';this.code='GENERATION_CANCELLED';}}
const throwIfCancelled=signal=>{if(signal?.aborted)throw new GenerationCancelled();};
function createComfyCancellation(client){
 const api=client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:10000});
 return {async cancel(id){if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||''))throw new Error('Invalid generation ID.');
  // Atomic, prompt-scoped server endpoint. Never call the global interrupt or clear queue APIs.
  await api.post('/api/jobs/'+id+'/cancel',{}, {timeout:10000});
  const queue=(await api.get('/queue',{timeout:10000})).data;
  return ![...(queue.queue_running||[]),...(queue.queue_pending||[])].some(item=>item[1]===id);
 }};
}
module.exports={GenerationCancelled,throwIfCancelled,createComfyCancellation};
