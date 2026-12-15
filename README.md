# Image Restore Studio (Lotus-style backend)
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
