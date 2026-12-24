const crypto = require('crypto');
function createComfyTextClient(deps = {}) {
  const api = deps.client || require('axios').create({baseURL:process.env.COMFYUI_URL || 'https://comfyui.photokia.com',timeout:15000});
  const wait = deps.wait || (ms=>new Promise(resolve=>setTimeout(resolve,ms)));
  const now = deps.now || Date.now;
  return {
    async post(_path, body) {
      const queue = (await api.get('/queue')).data;
      if (queue.queue_running?.length || queue.queue_pending?.length) throw Object.assign(new Error('The AI server is processing another job. Try again when it finishes; your text is unchanged.'), {code:'AI_QUEUE_BUSY'});
      const id = crypto.randomUUID();
      const prompt = {
        '1':{class_type:'CLIPLoader',inputs:{clip_name:'qwen3.5_4b_bf16.safetensors',type:'qwen_image',device:'default'}},
        '2':{class_type:'TextGenerate',inputs:{clip:['1',0],prompt:body.messages.filter(message=>message.role==='user').map(message=>message.content).join('\n'),system_prompt:body.messages.find(message=>message.role==='system')?.content || '',max_length:Math.min(1800, Math.max(64, Number(body.options?.num_predict) || 900)),sampling_mode:'off',thinking:false,use_default_template:true}},
        '3':{class_type:'PreviewAny',inputs:{source:['2',0]}}
      };
      // Reserve a unique ID. Never retry an uncertain submission automatically.
      const result = await api.post('/prompt',{prompt,prompt_id:id,client_id:id});
      if (result.data.prompt_id !== id) throw new Error('ComfyUI did not retain the text request ID.');
      const deadline = now()+80000;
      try {
        while (now()<deadline) {
          const history = (await api.get(`/history/${id}`)).data[id];
          if (history?.status?.status_str === 'error') throw new Error('ComfyUI text generation failed.');
          const text = history?.outputs?.['3']?.text;
          if (Array.isArray(text) && typeof text[0]==='string' && text[0].trim()) return {data:{message:{content:text[0].trim()}}};
          if (history?.status?.completed) throw new Error('ComfyUI returned no lyrics.');
          await wait(750);
        }
        throw new Error('ComfyUI lyrics generation timed out.');
      } finally {
        // Only this request: do not interrupt image/audio work or other users.
        await api.post('/queue',{delete:[id]}).catch(()=>{});
        await api.post('/history',{delete:[id]}).catch(()=>{});
      }
    }
  };
}
module.exports = {createComfyTextClient};
