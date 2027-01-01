# ComfyUI video compatibility audit

Audited December 31, 2026 Pacific / January 1, 2027 UTC. Recommendation: retain Wan 2.2 Fast as the main generation path. The strongest measured photo-animation choice is `wan22-comfy-i2v`; `wan22-fast` supports both text and photos at higher native resolution. More installed weights do not establish better human anatomy, identity preservation or runtime.

## Scope and evidence

Read-only inspection of the running ComfyUI at comfyui.photokia.com: object_info, system_stats, queue, the latest 100 history entries, packaged template index and JSON, and the saved `video_wan2_2_14B_i2v.json` workflow. Compared these with app workflow builders, required fields, link output types and asset-loader options. No generation, model download, installation, paid API call, restart or production deployment was performed. One GPU prompt was already running when inspection began and was left untouched.

Worker: Windows, RTX 5070 Ti, approximately 16 GB VRAM, 64 GB system RAM, ComfyUI 0.50.0, packaged templates 0.11.145, PyTorch 2.9.1+cu130. Free VRAM during a running job is not a model's minimum memory requirement.

The current Video and Video Tools categories contain **295** templates. All 295 JSON requests succeeded, including inspection of nested subgraphs:

| Classification | Templates | Meaning |
| --- | ---: | --- |
| Hosted API | 208 | At least one computational node is marked api_node by the running server. Local GPU readiness is not established. |
| Local dependencies advertised | 25 | Declared asset filenames appear in running loader options; computational nodes are loaded. |
| Local dependencies missing or not exposed | 62 | At least one declared filename is not advertised or a computational node is absent. |

These are workflow counts, not unique models or successful renders. The scan covers these two packaged categories, not every image/3D workflow that can output a video. It includes editing/upscaling utilities and the deliberately retired LTX/Hunyuan families. The previous broader December 28 audit counted 323 video-output templates across other categories; the scopes differ.

Asset checks compare exact advertised filenames, not filesystem hashes, file integrity or an actual model load. Templates may contain optional or bypassed branches. An asset not advertised is not proof that no differently named compatible asset exists. GPU kernels, peak memory, semantic prompt following, human anatomy and temporal stability require actual renders. History timings below are individual observations, not a controlled ranking.

## Models that the app already supports

All **10 selectable presets** passed the live schema/asset/link checks with zero reported errors. Text and image paths were checked separately where supported. Native dimensions below are landscape, before optional export scaling.

| App ID | Inputs | Native size / FPS | Current evidence and use |
| --- | --- | --- | --- |
| wan22-comfy-i2v | Photo | 704x400 / 16 | Best measured efficient photo-animation preset. Native VAE decode, four steps, matching I2V LightX2V pair. |
| wan22-fast | Text or photo | 832x480 / 16 | Main general-purpose choice; four steps and mode-matched high/low experts and LoRAs. Successful full-sized text and photo history. |
| wan22-fast-hd | Text or photo | 1280x720 / 16 | Same acceleration at higher resolution; measured much slower. Use when native detail justifies the time. |
| wan22-5b | Text or photo | 1280x704 / 24 | Compatible lower-parameter alternative, 20 steps. Recent completed history is only a 256x256, 17-frame smoke test, not a full-resolution speed/quality benchmark. |
| wan21-small | Text | 832x480 / 16 | Compatible older 1.3B baseline. A recent full-size short render completed; smaller parameter count did not make that observed run faster than Fast Wan. |
| wan21-large | Text | 832x480 / 16 | Compatible older 14B baseline; schema checked, not newly benchmarked. |
| wan21-photo | Photo | 832x480 / 16 | Compatible older 14B photo baseline; schema checked, not newly benchmarked. |
| wan22-photo | Photo | 1280x720 / 16 | Standard 20-step dual-expert profile without acceleration. Recent completed test is only 256x256/17 frames. Not proof of full-size quality or speed. |
| wan22-large | Text | 1280x720 / 16 | Standard 20-step dual-expert profile. Tiny smoke test completed; one full-size history entry ended without output. No recorded exception in the summary establishes why it ended. |
| wan21-photo-hd | Photo | 1280x720 / 16 | Compatible older 720p profile, 40 steps. Not newly benchmarked. |

Create Video can build longer output from multiple model-length sections; a 30/60-second selection is not a single native model pass. Photo-to-video is the more direct way to anchor a particular person's appearance. It does not guarantee face identity or anatomical correctness throughout motion. Exporting 480p as 1080p/4K changes output dimensions, not native generated detail. Higher output FPS likewise does not automatically add distinct generated motion frames.

The saved ComfyUI Wan I2V workflow still has its four-step branch enabled: matching I2V high/low FP8 experts, matching I2V LightX2V v1 LoRAs at strength 1, CFG 1, Euler/simple, shift 5, sampler split 0-2 and 2-4, 16 FPS and native VAEDecode. Its regular 20-step branch is bypassed. The app's ComfyUI I2V preset follows this sampling recipe, using an explicit widescreen size. Linked dimensions in saved workflows can override visible width/height widgets.

### Completed render evidence

| Workflow | Generated output | Observed time | Evidence |
| --- | --- | ---: | --- |
| ComfyUI Fast I2V | 704x400, 81 frames, 5.0625 s | 50.822 s wall / 47.935 s execution | December 28 controlled single sample, native VAE, silent H.264 verified with FFprobe. |
| Fast480p I2V | 832x480, 97 frames, 6.0625 s | 104.424 s wall | December 28 single comparison run. |
| Fast720p I2V | 1280x720, 97 frames, 6.0625 s | 375.365 s wall | Same earlier comparison setup; about 3.6x the 480p wall time for this pair only. |
| Fast480p T2V | 832x480, 49 frames, 3.0625 s | 45.432 s execution | Fresh read of existing server history. |
| Fast480p T2V | 832x480, 97 frames, 6.0625 s | 90.625 s execution | Existing server history. |
| Fast480p I2V | 832x480, 69 frames, 4.3125 s | 64.717 s execution | Existing server history. |
| Wan2.1 1.3B T2V | 832x480, 49 frames, 3.0625 s | 97.118 s execution | Existing server history, different prompt/settings. |

Wall time includes submission/wait overhead; execution time comes from ComfyUI start/success events. Do not combine these as interchangeable measurements. Timings exclude whole-song preparation, scene image generation, alignment and final export. Earlier reference footage was painterly; a successful file and visible motion do not establish photorealistic human quality. No new output was generated or visually reviewed in this audit.

## Installed candidates that need app integration

| Candidate | Live dependency findings | Required app work / decision |
| --- | --- | --- |
| Wan2.2 first/last-frame and six-keyframe workflows | Existing Wan I2V experts, acceleration LoRAs, VAE and nodes are advertised. Packaged templates pass declared-dependency inspection. | Strong next feature candidate: accept end/keyframe images, validate ownership and timing, add dedicated conditioning, then benchmark short silent samples. Existing Create Video supplies a starting frame only. Useful for directing transitions; no measured guarantee of better anatomy. |
| Wan2.2 Fun Inpaint 14B | Matching fun_inpaint high/low weights and required template assets/nodes are advertised. | Dedicated first/last-frame workflow and controls. Not interchangeable with normal I2V weights. |
| Wan2.2 Fun Control 5B/14B | 5B BF16 and 14B FP8 high/low control weights, encoders and VAEs are advertised. | Add control-video inputs such as pose/depth/edges and their preparation. Controls may help direct motion, but no local quality/speed benchmark was found. |
| Wan2.1 VACE 1.3B/14B | Both weights, listed CausVid LoRAs, encoders, VAE and reference/video/outpainting template nodes are advertised. | Dedicated reference/video/mask controls and VACE conditioning. A reference-only mode may be useful; benchmark 1.3B first rather than assuming 14B FP16 is suitable for 16 GB. Do not copy the normal Wan fast schedule into these graphs without validating it. |
| Wan2.1 Fun Inpaint 1.3B | fun_inp weight, shared encoder/VAE and CLIP Vision are advertised. | Older, smaller controlled-video candidate; still needs its own graph and input handling. |
| Kandinsky5 Lite I2V 5s | kandinsky5lite_i2v_5s, Qwen2.5VL FP8, CLIP-L, Hunyuan video VAE and all packaged computational nodes are advertised. | Can be integrated without a new declared asset download. Needs DualCLIPLoader type kandinsky5, its dedicated text/latent conditioning, latent normalization and frame replacement. Template uses 50 steps / CFG 5 / 121 frames at 24 FPS. Not established as a fast replacement: the distilled 16-step T2V model is a different checkpoint and is not advertised locally. |
| Wan2.2 S2V 14B | S2V weight, wav2vec2 audio encoder, shared text encoder/VAE and nodes are advertised. Existing Music Video code already has a separate singing branch; history contains a successful 256x256/17-frame smoke test. | Relevant to animating a supplied performance recording, not a plain text/photo dropdown replacement. Full-size lip-sync, language, identity and speed remain unverified. This audit generated no audio or video. |

Kandinsky's official I2V timing is measured on an H100 80 GB, not this RTX 5070 Ti. It must not be presented as a local speed promise. A 2B transformer still needs its text encoders, VAE and activation memory.

## Not usable as an immediate replacement

- **LTX and Hunyuan:** remain retired from selectable app inventory as requested. Several old LTX2/older LTX-Video and Hunyuan template dependency sets are present. That does not resolve reported distorted people or heavy Hunyuan runtime. Recent LTX files completed, but file completion is not visual approval. Hunyuan history contains unsuccessful/no-output entries, which alone do not establish their cause.
- **Mochi:** mochi_preview_bf16 and T5XXL are advertised; mochi_vae.safetensors is not. The BF16 diffusion checkpoint is not a complete ready pipeline. No app integration or local benchmark.
- **FastH3 / local MiniMax H3:** templates and nodes are present, but required H3/FastH3 transformer, Qwen3VL encoder and video/audio VAE filenames are not advertised. Optional turbo/upscale dependencies are also unexposed. These require setup and benchmarking, not a dropdown entry.
- **FastPAN2:** transformer and required Qwen encoder filenames are not advertised. Not ready locally.
- **HappyWan and Wan3.0 templates:** the inspected templates use hosted API nodes. They do not establish local weights, local GPU speed or ready app integration. Account access/credits were not tested.
- **Other hosted families, including Kling/Seedance/Runway/Vidu:** template presence only. Need explicit provider integration, authentication, costs, duration/input/output handling and a silent-video path. No paid call was made.

## Recommended next work

1. Keep Fast480p as the general default and ComfyUI 5s Fast I2V as the efficient photo/karaoke choice. Keep native 720p as an explicit slower choice.
2. For people, compare short photo-anchored shots from the same approved reference, prompt and duration. Score face consistency, hands/body, flicker and camera motion separately from runtime. Existing tests do not establish a universal human-quality winner.
3. Prioritize first/last-frame or keyframe input support using already-installed Wan assets. This adds useful direction without adding a new model family. Require a completed representative sample before long output.
4. Treat Fun Control/VACE as new control features and Kandinsky as an experimental benchmark candidate, not automatically enabled replacements.

## Artifacts and sources

Fresh machine-readable evidence is under `data/video-compatibility-audit/`: object_info.json, system_stats.json, queue.json, template-index.json, template-audit.json, template-catalog.csv, history-summary.json, saved-wan-workflow-technical.json and the inspected template JSON. The scan script is read-only and stored alongside those results. Audit data is workspace-local and is excluded from deployment bundles.

Current app schema report: `data/expanded-video-schema-check.json`. Earlier controlled measurements: `data/video-template-audit-20261228/Performance-Report.md` and `data/wan-i2v-workflow-audit-20261228/Report.md`, with their raw benchmark JSON.

- [Official Wan2.2 capabilities and workflows](https://docs.comfy.org/tutorials/video/wan/wan2_2)
- [Official LightX2V model and workflows](https://huggingface.co/lightx2v/Wan2.2-Lightning)
- [ComfyUI Fun Inpaint/Control integration](https://blog.comfy.org/p/comfyui-wan22-fun-inp-support)
- [ComfyUI Kandinsky5 requirements and variants](https://docs.comfy.org/tutorials/video/kandinsky/kandinsky-5)
- [Kandinsky I2V model card and benchmark hardware](https://huggingface.co/kandinskylab/Kandinsky-5.0-I2V-Lite-5s)
- [Mochi required VAE and model layout](https://huggingface.co/Comfy-Org/Mochi-Preview)
- [ComfyUI hosted partner-node requirements](https://docs.comfy.org/tutorials/partner-nodes/overview)
