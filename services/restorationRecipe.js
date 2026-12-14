const crypto = require('node:crypto');
const fs = require('node:fs/promises');

async function savedRecipe(db, imageId, userId, version) {
  const error = (status, message) => Object.assign(new Error(message), { status });
  if (!Number.isSafeInteger(Number(imageId)) || Number(imageId) < 1) throw error(404, 'Photo not found');
  if (!Number.isSafeInteger(Number(version)) || Number(version) < 1) throw error(422, 'Choose a saved image version');
  const [[row]] = await db.query(
    'SELECT v.version_num, v.operations_json FROM image_versions v JOIN images i ON i.id=v.image_id WHERE v.image_id=? AND i.user_id=? AND v.version_num=?',
    [Number(imageId), userId, Number(version)]
  );
  if (!row) throw error(404, 'Saved image version not found');
  let settings;
  try { settings = typeof row.operations_json === 'string' || Buffer.isBuffer(row.operations_json) ? JSON.parse(String(row.operations_json)) : row.operations_json; } catch (_) {}
  if (!settings || settings.backend !== 'comfyui' || !settings.source_photo) throw error(422, 'This version has no saved AI generation settings');
  const { generation_recipe: recipe, ...parameters } = settings;
  return { version: row.version_num, settings: parameters, source_photo: parameters.source_photo, recipe: recipe || null };
}

function requestFromRecipe(saved) {
  const s = saved.settings;
  return { ...s, ai_profile_mode: s.ai_profile?.mode || 'off', repair_enabled: !!s.generative_mask,
    repair_mask: s.generative_mask ? `data:image/png;base64,${s.generative_mask}` : undefined };
}

async function recipeForSave(job, input, dimensions, keepPreview, parent) {
  const generation = job.generation || job.remote?.generation || parent?.generation || parent?.remote?.generation || null;
  const { _batch_id, _batch_remaining, _standard_preview, _effective_positive_prompt, ...settings } = job.settings;
  return { ...settings, generation_recipe: {
    schema_version: 1, saved_at: new Date().toISOString(),
    source_photo: input.photo,
    source_sha256: crypto.createHash('sha256').update(await fs.readFile(input.file)).digest('hex'),
    seed: job.settings.ai_seed, batch_count: job.batchCount || parent?.batchCount || 1,
    selected_index: job.batchIndex ?? parent?.batchIndex ?? 0,
    save_mode: keepPreview ? 'preview' : 'final', dimensions,
    generation,
    final_workflow: job.remote?.finalWorkflow || null,
    finishing: keepPreview ? 'keep-preview' : job.remote?.finalUpscale ? 'RealESRGAN_x2' : job.settings.ai_quality === 'high' || job.settings.generative_mask ? 'retained-master' : 'lanczos3-enlargement'
  } };
}

module.exports = { savedRecipe, requestFromRecipe, recipeForSave };
