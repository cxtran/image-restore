# Local restoration improvements — 2026-12-04

Changes are local only. No commit, push, deployment, production-data operation, or Lotus Memories change was performed.

## Architecture and implementation

The existing Express controllers, immutable-original/version tables, restoration job/session store, ComfyUI scheduler, Klein/Qwen workflows, mask editor, photo dialog, and theme/language preferences were extended. Batch manifests refer to existing restoration jobs; they do not introduce another inference engine. Scan preparation and manual editing use `persistVersion`, so version 1 and `original_path` remain unchanged.

1. **Color Only:** explicit Restore / Restore + Color / Color Only actions. Generated RGB contributes chroma; the source contributes Rec.709 luminance at its oriented original dimensions. Constant-luminance gamut limiting avoids clipping away texture. Aspect and structural alignment checks reject uncertain or displaced guidance. Strength adjustment creates a local derived preview without inference. A retained full-size master preserves the reviewed appearance. Ordinary Restore retains monochrome for monochrome inputs. Automatic orange warmth was removed. Actions, masks, person facts, guidance, and master files survive existing session recovery.
2. **Selected areas:** existing brush, eraser, undo/redo, clearing, size, feathering, zoom, and pan are reused. A described correction is spatially prompted; full-image inference is composited over the source using the selected mask. This is **not native model inpainting**. Outside-mask RGB is preserved exactly when feathering is zero; feathering is capped to a narrow transition. The final uses the retained composite, without a second diffusion pass.
3. **People:** up to eight independent, adjustable normalized rectangles; separate age, hair, mouth/teeth, clothing, distinctive marks, and notes. Keyboard-editable rectangle coordinates supplement dragging. Coordinates are mapped into the padded model canvas. Instructions are owner-provided facts and cannot guarantee identity.
4. **References:** deliberately disabled; see requirements below. No reference upload endpoint or placeholder upload button exists. Nonempty references are rejected before job/batch persistence.
5. **Batches:** Your Images → Batch restore. Up to 20 uploads, shared editor adjustments and per-photo action/prompt overrides. Source-specific masks and person facts are not copied between photos. Individual upload failures are isolated. Existing jobs run serially through the existing model scheduler. Queued/running/completed/failed/cancelled states, owner-only cancellation, failed-only retry, refresh recovery, explicit result approval, individual download, and bounded ZIP export are supported. Originals are retained even if a later batch operation fails. Unapproved job retention follows the existing restoration-session lifecycle; approve results to retain saved library versions.
6. **Scans:** ordinary file selection or optional environment-camera capture; manual four-corner perspective correction, rotation, and additional crop. Drag corners or use keyboard sliders. Preview before saving a derived version. The uploaded capture remains byte-for-byte unchanged. Automatic edge detection is not offered. Camera capture depends on the device/browser; ordinary upload is always available.
7. **Private reviews:** Your Images → photo menu → Private review link. Select a saved result; its original and result are copied as stripped, capped, private PNG snapshots. The API accepts up to six owned comparisons. A random UUID plus 256-bit secret is required; only its SHA-256 hash is stored. The secret is in the page URL fragment. Expiry is 1–30 days; revocation immediately denies future access and removes snapshots. Feedback/voting is off by default and must be explicitly enabled. Public responses contain random comparison/asset identifiers, no library IDs or upload paths. Comments are bounded text rendered with `textContent`. Public requests and feedback have bounded, per-IP/token rate limits. Existing library sharing flags are never changed. A recipient can save a viewed image; revocation cannot remove copies already downloaded.
8. **Comparisons:** separate labeled side-by-side PNG, complete photograph framing, optional website credit (off by default), browser-native file sharing where supported, download fallback. No animation/video option is exposed: the deployment's FFmpeg/codec availability has not been verified. Static export requires only the existing Sharp dependency.
9. **Print:** separate PNG exports, original ratio always available, 4×6 / 5×7 / 8×10 / A4 formats following photo orientation, repositionable crop and exact server-produced preview. Effective PPI and low-detail warnings use actual cropped pixel dimensions and physical inches. Pixels are not enlarged. PNG physical-resolution metadata describes the selected size; it does not create detail. Approved colors are retained through sRGB output, without new grading or AI processing.

New dialogs use existing neutral theme variables and the existing `document.lang` / `ui_language` preference for English/Vietnamese controls. Advanced tools are progressively disclosed. The version-only library viewer was not changed to navigate between photos.

## Limits and model requirements

- Uploads: 25 MB per file; decoded JPEG, PNG, single-frame WebP or TIFF; at most 40 MP. Files receive random names and a validated extension. Unsupported/corrupt content is rejected. Upload and v1 insertion are transactional.
- Scan output: at most 20 MP, bilinear inverse homography sampling, manual convex corners. Cropping uses the original capture, not a previous prepared version.
- Masks: PNG, at most 2048 per edge and 2.8 million encoded characters; matching source aspect; nonempty and not a whole-frame mask. People: at most eight bounded rectangles and bounded text.
- ZIPs: at most 128 MB / 100 entries, generated on request and never stored as runtime archives. Review snapshots: at most 64 MB per link, each capped to 2400 px per edge.
- Color alignment is a conservative structural check, not proof that synthesized colors are historically correct. Low-detail/flat or changed guidance may be rejected. Color Only preserves source luminance and structure; plausible chroma still needs visual review.
- Existing single-process Express deployment is assumed. Batch drain, rate-limit counters, and live review manifests use process memory backed by private disk metadata. Do not add multiple Node workers/replicas without shared coordination and a distributed rate limiter. Rate limits reset on restart. Behind a tunnel/proxy, an unconfigured proxy identity can conservatively share an IP limit; configure trusted proxies narrowly if client-specific limits are required.
- Review snapshots remain denied after expiry; snapshot files are removed on an expired-link request or explicit revocation. Private manifests/feedback remain for owner review. Private disk backups need the same access restrictions as restoration sessions.

### Reference support dependency

The repository supplies source conditioning only:

- Klein: `UNETLoader` → `flux-2-klein-4b.safetensors`, `CLIPLoader` → `qwen_3_4b.safetensors`, `VAELoader` → `flux2-vae.safetensors`, source via `ReferenceLatent`.
- Qwen: `qwen_image_edit_2511_bf16.safetensors`, `qwen_2.5_vl_7b_fp8_scaled.safetensors`, `qwen_image_vae.safetensors`, `Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors`; `TextEncodeQwenImageEditPlus` is wired with **image1 only**.

No installed ComfyUI model inventory or live node schema was available in the local checkout; the remote model server was not probed during this local-only task. Before enabling references, inspect the actual server's `/object_info` and installed model files. Provide a verified workflow that accepts additional person-reference images separately from source image1 (for example, additional supported image inputs only if confirmed by that installed node's schema/model), associates each image with its person's region, and demonstrates genuine conditioning in tests. Also provide an authenticated upload/delete adapter that removes private input files, temporary derived files, and cached remote outputs on deletion/cancellation/expiry. No verified multi-reference schema, compatible reference-specific model artifact, or remote deletion contract is available here; inventing a model filename or using a collage would not resolve this dependency. Until then references stay disabled for both backends.

## Local verification

- `npm test`: 78 passing tests, including the existing suite plus luminance, mask boundaries, normalized coordinates, person isolation, action/session recovery, masked strength, immutable upload/preparation, ownership, batch isolation/retry/cancellation, review access/expiry/revocation/rate limits, ZIP integrity, homography, comparison dimensions, print pixels/colors/resolution metadata.
- `scripts/smoke-local-restoration.cjs`: Windows Firefox, actual local controller factories with fake DB/model adapters. Every browser request is fulfilled locally; no production server is started. Checks color-only preview/strength/final save, selected-area brush/undo/redo and boundaries, multiple people, batch approval/refresh recovery, scan preview/save/immutable capture, private review/feedback/revocation, comparison download, and mobile-width print preview/warning/download.
- Additional browser checks cover English/Vietnamese switching, neutral themes, and version-only viewer behavior where noted in the final report.
- Firefox on Linux, physical mobile cameras, native OS share sheets, real Jetson/ComfyUI inference, deployed tunnel routing, and production MySQL were not tested. Model services are mocked in the local browser smoke, so real model quality and identity retention remain unverified.

To run the isolated browser smoke:

```powershell
npm ci
npx playwright install firefox
node scripts/smoke-local-restoration.cjs
```

If browser binaries are installed outside Playwright's default cache, set `PLAYWRIGHT_BROWSERS_PATH` to that location. Playwright is a development dependency only.

## Configuration, migrations, and future deployment

No database migration or new production environment variable is required. Existing DB, authentication, `UPLOAD_DIR`, Jetson and `COMFYUI_URL` settings continue to apply. Existing optional Qwen enlargement still needs `RealESRGAN_x2.pth`; Color Only and masked edits retain their original-sized composite instead of enlarging it.

Private runtime data is under existing ignored `data/`: `restoration-batches`, `private-reviews/records`, and `private-reviews/assets`; restoration-session storage is extended with optional `.guidance` sidecars. These directories must be writable by the app, private, outside the public web root, persistent across container restarts, and included in protected backups. Uploads must also remain persistent. Do not proxy or serve `data/` as static content. Existing `.gitignore` excludes uploads, data, archives produced there, credentials, and logs.

When deployment is separately authorized: review this local diff; run `npm ci` and `npm test`; test real model workflows and target Linux Firefox; back up DB/uploads/private data; deploy using the repository's existing Hetzner/Docker process with persistent mounts; restart the one app process and verify authenticated upload, previews, approval, review expiry/revocation and downloads through Cloudflare. A production-only install can use `npm ci --omit=dev`; Playwright/browser binaries are not needed to serve the app. No such deployment was executed.
