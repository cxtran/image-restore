// Basic is an allowlist, not a hidden copy of Advanced's request.
function basicRequest(body) {
  if (body.enhancement_mode !== 'basic') return body;
  if (body.backend === 'comfyui') return { backend:'comfyui', action:'restore', ai_model:body.ai_model, ai_workflow_preset:body.ai_workflow_preset, ai_use_guidance:true, ai_reduce_wrinkles:false, ai_quality:'standard', ai_color_mode:'original' };
  return { backend:'jetson', action:'restore', cv_auto:body.cv_auto, cv_auto_strength:body.cv_auto_strength, format:'png', cv_sharpen:1 };
}
module.exports = { basicRequest };
