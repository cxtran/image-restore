# Photo Studio

Create new images from text, enhance existing photos, and restore older photographs.
The **Generate** workspace offers a curated model list on the configured `COMFYUI_URL`,
without requiring a source photo. Choose a prompt, aspect ratio and 1–4 images.
Completed results are automatically saved as new photos in **Your Images**, with
their prompt, model and seed recorded. A background worker saves completed jobs
even after the page is closed; generation history resumes after a restart.
The app creates the additive `image_generations` table during startup.
The ComfyUI host needs the same Klein model, text encoder and VAE as restoration.
Qwen text-to-image additionally requires `qwen_image_fp8_e4m3fn.safetensors`,
`qwen_2.5_vl_7b_fp8_scaled.safetensors`, and `qwen_image_vae.safetensors`.
The Qwen generation checkpoint is separate from the Qwen Image Edit restoration model.
Generate also accepts an optional reference photo. The upload is kept in Your Images;
each new result is saved separately. Klein uses reference conditioning, while Qwen
switches to the existing Image Edit 2511 workflow and its Lightning LoRA. The selected
aspect ratio controls the new output without overwriting the reference. Other models
use image-to-image sampling, fitting the working reference to the chosen output size.

The dropdown groups installed options into general/photography (Klein, Z-Image Turbo,
FLUX.1 Dev, SDXL), text/design (Qwen, Ovis), portrait/realism checkpoints, and art
(DreamShaper, Protogen Anime). `/api/generations/models` checks model/encoder/VAE files
and hides incomplete setups. SD 1.5 checkpoints use smaller native output presets.
Inventory and workflow-schema checks confirm compatibility, not comparative image quality.
#

This app is structured similarly to `lotus-memories-db`:
- `controllers/`, `routes/`, `middlewares/`, `db.js`, `app.js`
- Cookie-based JWT login/logout with DB-backed users and sessions
- Upload -> process -> download workflow for restoration

## Features

The Enhance button includes the complete Lotus Memories restoration editor:
Standard and Generative AI restoration, damage masks, saved presets, comparisons,
reviewed final images, resumable sessions and saved image versions. Saved results
become library versions while preserving each original. See
[restoration migration](deploy/restoration-migration.md) for configuration and verification.
- User register/login/logout (`/api/auth`)
- Upload/list/process/download images (`/api/images`)
- Processing pipeline:
  - Lotus-style API mode (recommended): set `ESRGAN_URL` (example: `https://restore.photokia.com` or `http://127.0.0.1:8000`)
  - Real-ESRGAN: upscaling
  - GFPGAN: face restoration
  - DeOldify: colorization
  - OpenCV enhancement
  - Local fallback mode is also supported via `REALESRGAN_CMD` / `GFPGAN_CMD` / `DEOLDIFY_CMD` + Python OpenCV script
- Live websocket progress updates during enhancement (Lotus-style progress bar)

## Latest UI/UX updates
- Image library now sorts by latest upload first (newest on top).
- Version view modal:
  - Hover the compare icon to preview original image.
  - If original is smaller than enhanced, original is shown as a framed overlay on top of a dimmed enhanced image.
- Enhancement modal:
  - Click the enhanced preview to open full-size image modal.
- Upload/crop modal:
  - Rotation controls added (rotate left/right and orientation slider with 1-degree steps).
- Upload file picker text is fully translatable in-app (custom picker, including Vietnamese labels like `Chọn ảnh` / `Chưa chọn ảnh`).
- Image deletion completion no longer shows a popup notification.

## Local setup
1. `cp .env.example .env`
2. Create MySQL/MariaDB database and run `scripts/create_tables.sql`
3. `npm install`
4. `npm start`
5. Open `http://localhost:4011`

For development, use `npm run dev`. The nodemon configuration watches server
source only and ignores generated uploads, restoration sessions and timing data,
so image generation does not restart the server. Refresh the browser after
frontend edits. For normal use without automatic restarts, run `npm start`.

## Restore API mode (same pattern as Lotus-memory)
Set this in `.env`:
`ESRGAN_URL=https://restore.photokia.com`

Backend enhancement flow:
- `POST {ESRGAN_URL}/api/restore`
- poll `GET {ESRGAN_URL}/api/status/{job_id}`
- download `GET {ESRGAN_URL}/api/download/{job_id}?stage=final`

## Local command fallback
Each command must include `{input}` and `{output}` placeholders.
Example:
`REALESRGAN_CMD=python inference_realesrgan.py -i {input} -o {output} -n RealESRGAN_x4plus`

## Hetzner deployment
Admin users can scan and remove unused photos and expired application cache from
**Administration → Storage cleanup**. Optional Docker image cleanup requires the
internal helper described in [admin cleanup setup](deploy/admin-cleanup.md).

Use `docker-compose.yml` on your Hetzner VM. Set strong secrets and DB passwords before deploy.

### Recommended Hetzner env file
1. Copy template: `cp .env.hetzner.example .env.hetzner`
2. Edit `.env.hetzner` with your Hetzner values (especially `JWT_SECRET`, `DB_*`, `ESRGAN_URL`)
3. Run:
   - `docker compose --env-file .env.hetzner up -d --build`
