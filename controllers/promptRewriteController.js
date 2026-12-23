function createPromptRewriteController(deps = {}) {
  const client = deps.client || require('../services/remotePromptClient').createRemotePromptClient();
  const model = deps.model || process.env.OLLAMA_PROMPT_MODEL || 'qwen3.5:9b';
  const busy = new Set();
  return async (req, res) => {
    const prompt = req.body?.prompt, negative = req.body?.negative === true;
    if (typeof prompt !== 'string' || (!negative && !prompt.trim()) || prompt.length > 2000) return res.status(422).json({ message:'Enter a prompt up to 2,000 characters.' });
    if (busy.has(req.user.id)) return res.status(429).json({ message:'Wait for your current prompt rewrite to finish.' });
    busy.add(req.user.id);
    try {
      const system = `You rewrite ${negative ? 'negative image-generation prompts: describe only unwanted visual qualities and preserve all existing exclusions' : 'image-generation prompts: rewrite the complete brief into fluent, precise visual directions'}. Preserve the user's subjects, identities, clothing, relationships, requested colors, style, mood, explicit constraints and language. Never merely append a sentence. Do not invent new subjects or change the intent. ${negative ? 'If the input is empty, provide a concise list of common unwanted visual artifacts.' : 'Improve composition and clarity without overriding specific user choices.'} Return only the rewritten prompt, with no preface, quotes, markdown, explanations or alternatives. Maximum 1,800 characters.`;
      const response = await client.post('/api/chat', { model, stream:false, think:false, messages:[{role:'system',content:system},{role:'user',content:prompt || 'Create a negative prompt for common unintended image artifacts.'}], options:{temperature:.8,num_predict:900} });
      const rewritten = response.data?.message?.content?.trim();
      if (!rewritten || rewritten.length > 2000) return res.status(502).json({ message:'The text model returned an empty or oversized prompt. Try again; your original is unchanged.' });
      return res.json({ prompt:rewritten, model });
    } catch (_) { return res.status(503).json({ message:`Prompt rewriting is unavailable on the AI machine (10.0.0.20). Check its connection and ${model} model. Your prompt is unchanged.` }); }
    finally { busy.delete(req.user.id); }
  };
}
module.exports = { createPromptRewriteController };
