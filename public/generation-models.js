(function(root){
  const models = [
  {
    "id": "klein",
    "name": "FLUX.2 Klein 4B",
    "group": "General & photography",
    "description": "Fast general images and reference-guided edits.",
    "family": "klein",
    "supports_reference": true,
    "steps": 4,
    "cfg": 1,
    "quality_role": "Fast generation and instruction edits",
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 10,
      "design_seconds": 7
    }
  },
  {
    "id": "z-image",
    "name": "Z-Image Turbo",
    "group": "General & photography",
    "description": "Fast image generation, including realistic photography.",
    "family": "z-image",
    "supports_reference": false,
    "quality_role": "Fast photography",
    "unet": "z_image_turbo_bf16.safetensors",
    "encoder": "qwen_3_4b.safetensors",
    "encoderType": "lumina2",
    "steps": 8,
    "cfg": 1,
    "sampler": "res_multistep",
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 16,
      "design_seconds": 11
    }
  },
  {
    "id": "flux-dev",
    "name": "FLUX.1 Dev",
    "group": "General & photography",
    "description": "Detailed images and photography; slower than distilled models.",
    "family": "flux",
    "supports_reference": false,
    "quality_role": "Detailed photography",
    "unet": "flux1-dev.safetensors",
    "steps": 20,
    "cfg": 1,
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 33,
      "design_seconds": 26
    }
  },
  {
    "id": "sdxl",
    "name": "SDXL 1.0",
    "retired": true,
    "retirement_reason": "The baseline failed the portrait and lettering comparison; kept only for saved workflows.",
    "group": "General & photography",
    "description": "Versatile images, scenes, and illustrations.",
    "family": "checkpoint",
    "checkpoint": "sd_xl_base_1.0.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "sd3-quality",
    "name": "SD 3.5 Large",
    "group": "General & photography",
    "description": "Official SD 3.5 Large FP8 checkpoint workflow: 20 steps, Euler and SGM uniform scheduling. Text-to-image at native high resolution. Prefer Qwen or Ovis when exact lettering is important.",
    "family": "sd3",
    "checkpoint": "sd3.5_large_fp8_scaled.safetensors",
    "steps": 20,
    "cfg": 4.01,
    "sampler": "euler",
    "scheduler": "sgm_uniform",
    "supports_reference": false,
    "quality_role": "General composition and illustration",
    "retired": true,
    "retirement_reason": "Removed after user review found the generated output too soft and low quality.",
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 21,
      "design_seconds": 17
    }
  },
  {
    "id": "qwen-quality",
    "name": "Qwen Image · Full 50-step",
    "group": "Text & design",
    "description": "Full 50-step, CFG 4 text-to-image profile following the model release settings. Slower than Balanced. Prefer this for a thorough render of detailed layouts and lettering; always proofread generated text.",
    "family": "qwen",
    "supports_reference": false,
    "steps": 50,
    "cfg": 4,
    "quality_role": "Detailed layouts and text",
    "retired": false,
    "sizes": {
      "1:1": [
        1328,
        1328
      ],
      "4:3": [
        1472,
        1104
      ],
      "3:4": [
        1104,
        1472
      ],
      "16:9": [
        1664,
        928
      ],
      "9:16": [
        928,
        1664
      ]
    },
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 120,
      "design_seconds": 113
    }
  },
  {
    "id": "qwen",
    "name": "Qwen Image · Balanced / edits",
    "group": "Text & design",
    "description": "Balanced 20-step generation for text and graphics. Uses fast Image Edit with a reference.",
    "family": "qwen",
    "supports_reference": true,
    "quality_role": "Text, graphics and reference edits",
    "steps": 20,
    "cfg": 4,
    "sizes": {
      "1:1": [
        1328,
        1328
      ],
      "4:3": [
        1472,
        1104
      ],
      "3:4": [
        1104,
        1472
      ],
      "16:9": [
        1664,
        928
      ],
      "9:16": [
        928,
        1664
      ]
    },
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 55,
      "design_seconds": 49
    }
  },
  {
    "id": "ovis",
    "name": "Ovis Image 7B",
    "group": "Text & design",
    "description": "Text rendering and image composition.",
    "family": "ovis",
    "supports_reference": false,
    "quality_role": "English and Chinese typography",
    "unet": "ovis_image_bf16.safetensors",
    "encoder": "ovis_2.5.safetensors",
    "encoderType": "ovis",
    "steps": 20,
    "cfg": 5,
    "evidence": "Locally rendered and reviewed · portrait + design · 1024 px · 2026-12-31",
    "audit": {
      "date": "2026-12-31",
      "portrait_seconds": 36,
      "design_seconds": 30
    }
  },
  {
    "id": "realistic-vision",
    "name": "Realistic Vision",
    "group": "Portraits & realism",
    "description": "Photographic images and portraits.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "realisticVisionV60B1_v51HyperVAE.safetensors",
    "steps": 25,
    "cfg": 6
  },
  {
    "id": "majicmix",
    "name": "MajicMix Realistic v7",
    "group": "Portraits & realism",
    "description": "Realistic portraits and people.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "majicmixRealistic_v7.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "beautiful-realistic",
    "name": "Beautiful Realistic v7",
    "group": "Portraits & realism",
    "description": "Portrait-focused photographic styling.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "beautifulRealistic_v7.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "detail-asian",
    "name": "Detail Asian Realistic",
    "group": "Portraits & realism",
    "description": "Portrait-focused realism checkpoint.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "detailAsianRealistic_v70Remark2.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "japanese-realistic",
    "name": "Japanese Style Realistic",
    "group": "Portraits & realism",
    "description": "Japanese-style photographic portraits.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "japaneseStyleRealistic_v20.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "dreamshaper",
    "name": "DreamShaper 8",
    "group": "Art & illustration",
    "description": "Illustration, fantasy, and stylized images.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "DreamShaper_8_pruned.safetensors",
    "steps": 25,
    "cfg": 7
  },
  {
    "id": "protogen",
    "name": "Protogen Anime",
    "group": "Art & illustration",
    "description": "Anime and illustrated characters.",
    "family": "sd15",
    "retired": true,
    "retirement_reason": "Legacy 512px workflow; excluded from the curated high-resolution list.",
    "checkpoint": "protogenV22Anime_protogenV22.safetensors",
    "steps": 25,
    "cfg": 7
  }
];
  if(typeof module!=="undefined"&&module.exports)module.exports=models;else root.GenerationModels=models;
})(typeof window==="undefined"?globalThis:window);
