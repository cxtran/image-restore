# Applying the video compatibility audit

Create Video retains the ten existing Wan presets and adds eight installed experimental presets: Wan2.2 Fast first/last frame; Wan2.2 Fun Inpaint Fast; Wan2.2 Fun Control Fast; Wan2.2 5B Fun Control; Wan2.1 VACE 1.3B and 14B reference; Wan2.1 Fun Inpaint 1.3B; Kandinsky5 Lite I2V. The new paths are single shots up to five seconds. Existing general Wan paths still support longer connected output. LTX/Hunyuan remain retired. Missing-weight and paid-API families remain excluded.

## Inputs and workflow behavior

- First/last-frame and Fun Inpaint accept an optional ending photo, uploaded or selected from the account's Library. Both photo ownership checks occur before job creation. Images use the same output canvas preparation. Ending frames guide the transition; exact final pixels are not guaranteed, including when the final generated frame budget is trimmed to the requested output duration.
- Fun Control requires a starting photo and motion-guide video. VACE accepts a reference photo with an optional guide. Guides can be ordinary footage with ComfyUI Canny extraction, or prepared pose/depth/edge footage without extraction. The app does not generate pose/depth from ordinary footage; choose edge extraction for that input.
- Guide uploads accept MP4/MOV/WebM up to 50 MB, 60 seconds, 4096 pixels per side and 120 FPS. They are normalized to a bounded aspect-preserving silent H.264 copy. Only the first five seconds are retained; shorter clips hold their last frame. Per-generation preparation uses the model's exact size, frame rate and segment frame count. Each user can keep ten guides and delete unused guides through the UI. Active jobs prevent guide deletion. Files and metadata are private under data/video-control-references/<user>/, with random IDs and owner-scoped list/get/delete routes; no file path is exposed by those routes.
- Guide upload uses /upload/image to stage the silent MP4 in ComfyUI's input folder; LoadVideo and GetVideoComponents expose only its image frames to the graph. No audio output is connected. Ending/guide upload names are persisted with the section before prompt submission, preserving the existing request-key/retry/restart contract.
- VACE uses its own reference/control conditioning, matching installed CausVid LoRA, 4-step uni_pc/simple schedule and TrimVideoLatent using the node's returned reference trim count.
- Fun Inpaint 1.3B retains the saved template's CLIP Vision, SkipLayerGuidanceDiT, temporal-attention and CFGZeroStar patches. Fun Inpaint 14B and Fun Control 14B retain matching high/low experts, I2V LoRAs, four-step CFG1 Euler/simple and shift8. First/last-frame uses the existing I2V experts/LoRAs, shift5 and its dedicated conditioning.
- Kandinsky uses its dedicated dual encoder/text conditioning, 50-step CFG5 Euler ancestral/beta, image-to-video latent, reference-frame replacement and latent-start normalization before native VAE decode. This is not the distilled T2V checkpoint.

The API advertises end/guide capabilities and karaoke compatibility. Inventory validates optional ending/guide paths as well as normal paths. Guided-only models are excluded from karaoke's photo-only selector and server-side validation; the other experimental reference-photo paths are selectable manually. Automatic karaoke keeps its existing measured Wan fallback order. Existing sound-driven Music Video integration is unchanged.

Create Video now includes a model guide explaining the measured Fast Wan choices, native-versus-upscaled detail, human-quality limitations and unavailable families. It displays the existing December 28 photo-animation benchmarks for Fast480p, Fast720p and ComfyUI 5s Fast I2V, clearly labeled individual samples. New models show experimental/unmeasured status. Drafts and Use settings preserve starting/ending Library references, guide ID and format. Guides and ending frames are submitted only for models that support them.

## Validation and limits

Live ComfyUI schema checks pass all 18 presets, including optional end/guide paths, model filenames and typed links. Focused regression tests cover endpoint/guide validation and ownership, uploaded anchor persistence, dedicated model conditioning, real FFmpeg silent guide normalization and exact frame budgets, video joins, output parameters and cancellation. Browser checks cover first/last submissions, guide upload/saved reuse/deletion, draft restoration, duration overrides, unavailable models, mobile layout, existing generation flow and karaoke controls.

No inference/quality/speed benchmark for the eight new presets is established by these checks. No model download, GPU generation, ComfyUI restart or paid provider call was made for this implementation. Start with a two-second sample; approve faces, hands, motion and flicker before using a model for production work.

See [the compatibility audit](video-model-compatibility-audit.md) for source templates and earlier measured evidence.
