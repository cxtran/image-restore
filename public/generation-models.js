(function (root) {
  const models = [
    { id: 'klein', name: 'FLUX.2 Klein 4B', group: 'General & photography', description: 'Fast general images and reference-guided edits.', family: 'klein' },
    { id: 'z-image', name: 'Z-Image Turbo', group: 'General & photography', description: 'Fast image generation, including realistic photography.', family: 'z-image', unet: 'z_image_turbo_bf16.safetensors', encoder: 'qwen_3_4b.safetensors', encoderType: 'lumina2', steps: 8, cfg: 1, sampler: 'res_multistep' },
    { id: 'flux-dev', name: 'FLUX.1 Dev', group: 'General & photography', description: 'Detailed images and photography; slower than distilled models.', family: 'flux', unet: 'flux1-dev.safetensors', steps: 20, cfg: 1 },
    { id: 'sdxl', name: 'SDXL 1.0', group: 'General & photography', description: 'Versatile images, scenes, and illustrations.', family: 'checkpoint', checkpoint: 'sd_xl_base_1.0.safetensors', steps: 25, cfg: 7 },
    { id: 'qwen', name: 'Qwen Image', group: 'Text & design', description: 'High-quality rendering, text, and graphics; slower than fast models. Uses Image Edit with a reference.', family: 'qwen', steps:50, cfg:4,
      sizes:{ '1:1':[1328,1328], '4:3':[1472,1104], '3:4':[1104,1472], '16:9':[1664,928], '9:16':[928,1664] } },
    { id: 'ovis', name: 'Ovis Image 7B', group: 'Text & design', description: 'Text rendering and image composition.', family: 'ovis', unet: 'ovis_image_bf16.safetensors', encoder: 'ovis_2.5.safetensors', encoderType: 'ovis', steps: 20, cfg: 5 },
    { id: 'realistic-vision', name: 'Realistic Vision', group: 'Portraits & realism', description: 'Photographic images and portraits.', family: 'sd15', checkpoint: 'realisticVisionV60B1_v51HyperVAE.safetensors', steps: 25, cfg: 6 },
    { id: 'majicmix', name: 'MajicMix Realistic v7', group: 'Portraits & realism', description: 'Realistic portraits and people.', family: 'sd15', checkpoint: 'majicmixRealistic_v7.safetensors', steps: 25, cfg: 7 },
    { id: 'beautiful-realistic', name: 'Beautiful Realistic v7', group: 'Portraits & realism', description: 'Portrait-focused photographic styling.', family: 'sd15', checkpoint: 'beautifulRealistic_v7.safetensors', steps: 25, cfg: 7 },
    { id: 'detail-asian', name: 'Detail Asian Realistic', group: 'Portraits & realism', description: 'Portrait-focused realism checkpoint.', family: 'sd15', checkpoint: 'detailAsianRealistic_v70Remark2.safetensors', steps: 25, cfg: 7 },
    { id: 'japanese-realistic', name: 'Japanese Style Realistic', group: 'Portraits & realism', description: 'Japanese-style photographic portraits.', family: 'sd15', checkpoint: 'japaneseStyleRealistic_v20.safetensors', steps: 25, cfg: 7 },
    { id: 'dreamshaper', name: 'DreamShaper 8', group: 'Art & illustration', description: 'Illustration, fantasy, and stylized images.', family: 'sd15', checkpoint: 'DreamShaper_8_pruned.safetensors', steps: 25, cfg: 7 },
    { id: 'protogen', name: 'Protogen Anime', group: 'Art & illustration', description: 'Anime and illustrated characters.', family: 'sd15', checkpoint: 'protogenV22Anime_protogenV22.safetensors', steps: 25, cfg: 7 }
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = models;
  else root.GenerationModels = models;
})(typeof window === 'undefined' ? globalThis : window);
