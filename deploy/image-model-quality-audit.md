# Create Image quality audit and curation

## Review correction

SD 3.5 Large has subsequently been retired after the user supplied a visibly soft, low-quality result. The initial two-prompt screen was insufficient to justify including it. The current selection has six presets, not seven. Existing SD 3.5 images and historical labels remain available. The table below records the original audit and is not the current recommendation for SD 3.5.


December 31, 2026 Pacific / January 1, 2027 UTC. Scope: Create Image selection, workflow correctness and local output quality. No model weights were installed or removed. Existing generated images, restoration workflows and legacy job definitions remain available.

## Research and method

Inspected the live ComfyUI 0.50.0 node/model registry, installed template package 0.11.145, recent execution history and saved workflows on the RTX 5070 Ti 16 GB / 64 GB RAM worker. Read the actual packaged JSON for Z-Image Turbo, Klein distilled and base, Qwen, Ovis, FLUX.1 Dev, SD 3.5 and SDXL base/refiner, and checked release documentation.

The live image-category scan read **362 templates** without fetch failures: 196 hosted API workflows, 30 with all declared asset filenames and computational nodes advertised, and 136 with missing or unexposed dependencies. Counts include utilities and editing workflows, not 362 unique image models. Advertised filenames alone do not establish intact weights, a connected working graph or quality. Optional/bypassed branches can list extra dependencies.

Submitted **23 original, sequential comparison renders** across 12 model/profile configurations. Used one fixed seed (48217), one adult portrait prompt emphasizing natural skin and visible hands, and one product/layout prompt requesting one bottle, one orange and exact PHOTOKIA / PURE WATER / FRESH START lettering. Outputs were 1024x1024, except the legacy Realistic Vision baseline at its actual 512x512 native preset. No user/private reference photos, copyrighted source images, audio or music were used. The script checked the queue before each submission and would pause for somebody else's work; no other job was interrupted.

All outputs completed and were visually inspected. This is a small subjective usability screen, not a multi-seed quality ranking or a guarantee of correct hands, age, counts or spelling. Different model families interpret seeds differently. Cold loading and CPU offload affect timings; these are individual wall times including polling/download overhead, not averages. Qwen's normal app sizes (1328 square and corresponding aspect presets) are larger than the 1024-square comparison and can take longer. Reference editing paths were schema checked; these paired tests were text-to-image.

## Curated list

| App preset | Portrait / design wall time | Selection and limitation |
| --- | --- | --- |
| FLUX.2 Klein 4B | 10 / 7 s | Retained: useful fast photography/general generation and existing reference-guided editing. Design rendered the requested words but added a second orange. |
| Z-Image Turbo | 16 / 11 s | Retained: strong efficient photo sample using the exact 8-step res_multistep/simple, CFG1 template. Design omitted the requested PHOTOKIA brand. Do not advertise it as an instruction editor. |
| FLUX.1 Dev | 33 / 26 s | Retained: coherent photographic portrait and materials with native 20-step CFG1 workflow and FluxGuidance. Design placed the headline on the bottle rather than the top of the image. |
| SD 3.5 Large | 21 / 17 s | Added: the installed complete FP8 checkpoint successfully rendered a usable photographic composition. Uses EmptySD3LatentImage, checkpoint encoders/VAE, Euler/sgm_uniform, 20 steps, CFG4.01. Not the generic SD1.5 latent/scheduler path. Design counts/lettering were weaker; not the recommendation for exact text. |
| Qwen Image Full 50-step | 120 / 113 s | Added profile: release-recommended 50 steps at CFG4 with Qwen's own latent/VAE/sampling path. Usable portrait and readable design; design included an extra headline period. Similar composition to Balanced in this pair, not proof that 50 steps always improve quality. |
| Qwen Image Balanced / edits | 55 / 49 s | Retained: existing 20-step CFG4 text generation and separate Qwen Image Edit 2511 four-step reference workflow. Readable requested lettering in the example, with an extra headline period. Existing sampling behavior is preserved. |
| Ovis Image 7B | 36 / 30 s | Retained: useful text/design specialist with its actual 20-step CFG5 workflow, Ovis encoder and AE VAE. All three requested strings were legible in the design example. Not the primary photorealism or reference-editing choice. |

Each listed preset has both reviewed samples in Create Image's expandable model-quality guide, with timings and a warning about the limited comparison. Public examples are original audit outputs converted to WebP previews; they carry no user-reference data. Full PNG evidence and exact API graphs remain under the local data/image-model-audit directory.

## Removed from new Create Image requests

- Realistic Vision, MajicMix Realistic v7, Beautiful Realistic v7, Detail Asian Realistic, Japanese Style Realistic, DreamShaper 8 and Protogen Anime: retired the seven legacy 512-pixel SD1.5 presets from the high-resolution curated menu. The representative Realistic Vision result showed weaker hand/cup compliance and limited detail at its actual preset resolution. This does not claim every checkpoint was individually benchmarked or that SD1.5 artwork is universally bad; it is a deliberate scope/quality curation decision for this app.
- SDXL 1.0 base-only: retired after the portrait sample produced an extra hand and the design failed the specified typography/composition. The official base-plus-refiner alternative was also rendered: it did not resolve the design limitations sufficiently to add another preset. Legacy SDXL builders remain for saved/internal workflows.
- Klein Base was researched and rendered at the packaged 20-step CFG5 settings. The installed asset/workflow produced severe saturation and an artificial portrait style. A CFG2.5 follow-up reduced saturation but remained unsuitable for the intended photography shortlist and misspelled START as STRAT. It was not added. This is a finding about these installed workflows and samples, not a global claim about the base model family or a diagnosis of the weight file.

Newer Qwen/FLUX templates with unadvertised required weights were not substituted into working models. FireRed is a specialist editing candidate; its presence does not prove a text-to-image path. Hosted API templates were not invoked or added, and no credits were spent.

## App behavior and validation

The public registry keeps retired definitions for historical labels and builders, but the composer and API inventory omit them. New requests for retired presets are rejected; idempotent requests for an already-completed legacy job still return its original result. Reusing retired settings now requires selecting a current model instead of silently generating with a fallback. Completed images are not deleted.

Inventory now checks all computational nodes, required inputs, modern COMBO and legacy enum options, and typed links. Text and reference paths are checked separately: a missing editing-only dependency can disable reference support while leaving text generation usable. Generation validates actual availability before uploading a reference or queueing sampling. Only Klein and Qwen Balanced offer the dedicated reference-editing path; generic image-to-image variations are not presented as instruction editing for Z-Image, FLUX.1, Ovis or the new text-only presets.

The UI includes task guidance, reviewed examples and measured timings. It explicitly says more steps, larger output dimensions and model names do not guarantee better anatomy, fidelity or spelling. No identity preservation or multilingual text guarantee is inferred from these English-prompt samples.

Focused tests cover saved image ownership/idempotency, retired requests, connected schema/type checks, missing computational nodes, reference capabilities, both new sampling paths, full-Qwen native settings, gallery/draft/reuse behavior and mobile layout. The broader nine-page workspace browser check also passes after updating its stale navigation expectation to match the existing navigation; product navigation was not changed by this audit.

## Evidence and primary sources

Local evidence: data/image-model-audit/benchmark-results.json, the 23 PNGs and API graphs, template-audit.json, history-summary.json and app-schema-check.json. The reusable live checker is scripts/check-image-model-schemas.cjs. Raw audit data is excluded from deployment bundles. No ComfyUI restart, global interrupt or queue clearing was performed.

- [ComfyUI Klein workflow and sampling comparisons](https://docs.comfy.org/tutorials/flux/flux-2-klein)
- [ComfyUI Z-Image Turbo workflow](https://docs.comfy.org/tutorials/image/z-image/z-image-turbo)
- [ComfyUI Qwen workflow](https://docs.comfy.org/tutorials/image/qwen/qwen-image)
- [Qwen release settings including 50 steps and CFG4](https://huggingface.co/Qwen/Qwen-Image)
- [ComfyUI Ovis workflow](https://docs.comfy.org/tutorials/image/ovis/ovis-image)
- [SD 3.5 Large model information](https://huggingface.co/stabilityai/stable-diffusion-3.5-large)
- [FLUX.1 Dev model information](https://huggingface.co/black-forest-labs/FLUX.1-dev)

Public model descriptions establish intended capabilities, not measured superiority on this worker. Selection here also requires the installed assets, an adapted connected workflow and reviewed local output.
