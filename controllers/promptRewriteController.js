function createPromptRewriteController(deps = {}) {
  const client = deps.client || require('../services/comfyTextClient').createComfyTextClient();
  const model = deps.model || 'qwen3.5_4b_bf16.safetensors';
  const busy = new Set();
  return async (req, res) => {
    const prompt = req.body?.prompt, negative = req.body?.negative === true;
    if (typeof prompt !== 'string' || (!negative && !prompt.trim()) || prompt.length > 2000) return res.status(422).json({ message:'Enter a prompt up to 2,000 characters.' });
    if (busy.has(req.user.id)) return res.status(429).json({ message:'Wait for your current prompt rewrite to finish.' });
    busy.add(req.user.id);
    try {
      const system = `You rewrite ${negative ? 'negative image-generation prompts: describe only unwanted visual qualities and preserve all existing exclusions' : 'image-generation prompts: rewrite the complete brief into fluent, precise visual directions'}. Preserve the user's subjects, identities, clothing, relationships, requested colors, style, mood, explicit constraints and language. Never merely append a sentence. Do not invent new subjects or change the intent. ${negative ? 'If the input is empty, provide a concise list of common unwanted visual artifacts.' : 'Improve composition and clarity without overriding specific user choices.'} Return only the rewritten prompt, with no preface, quotes, markdown, explanations or alternatives. Maximum 1,800 characters. ${negative ? 'Use one concise comma-separated list, at most 100 words. Do not explain exclusions or expand into multiple categories.' : 'Use one paragraph, at most 250 words.'}`;
      const response = await client.post('/api/chat', { model, stream:false, think:false, messages:[{role:'system',content:system},{role:'user',content:prompt || 'Create a negative prompt for common unintended image artifacts.'}], options:{temperature:.8,num_predict:negative ? 320 : 500} });
      const rewritten = response.data?.message?.content?.trim();
      if (!rewritten || rewritten.length > 2000) return res.status(502).json({ message:'The text model returned an empty or oversized prompt. Try again; your original is unchanged.' });
      return res.json({ prompt:rewritten, model });
    } catch (error) { return res.status(error.code === 'AI_QUEUE_BUSY' ? 429 : 503).json({ message:error.code === 'AI_QUEUE_BUSY' ? error.message : 'Prompt rewriting is unavailable on the ComfyUI server. Your prompt is unchanged.' }); }
    finally { busy.delete(req.user.id); }
  };
}
module.exports = { createPromptRewriteController };
