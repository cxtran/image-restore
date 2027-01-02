# Photokia Creative

The dedicated **YouTube Audio Downloader** at `/youtube-audio.html` supports
permission-confirmed video/playlist inspection, private audio downloads, conversion,
playback, history and Music Video Studio imports. It uses a separate yt-dlp/FFmpeg
CPU worker. See [setup, architecture, limits and API](deploy/youtube-audio/README.md).

Create new images from text, enhance existing photos, and restore older photographs.
Accounts accept ordinary usernames or existing email addresses for registration,
admin creation, and sign-in. Names are trimmed and compared case-insensitively;
email format is not required. Existing accounts remain valid without migration.
For API compatibility, `email` remains the stored account-name field, and auth
and account-creation endpoints accept either `username` or `email` in requests.
The shared workspace uses fixed sidebar navigation, compact headers, and responsive
panels across Generate, Restore, Video, Library, Slideshow, Shared Images, and Admin.
Choose **Jump to…** in the sidebar or press **Ctrl/Cmd+K** to search pages and photo
tools. Use arrow keys and Enter to open a result; Escape closes the search. Photo
tool links open Enhance, Restore, Batch restore, or Prepare a scan directly.
Library selection actions stay visible while scrolling when photos are selected.
Appearance controls remain available by hovering over or focusing the upper-right
area. A back-to-top button appears on longer pages. Shared workspace styles and
interactions live in `public/workspace.css` and `public/workspace.js`.
Each saved slideshow displays a direct `/slideshow-player.html?id=…` link and a
copy-link button. Its Email icon opens an in-app compose dialog and sends through
the server's SMTP engine. No external email app is needed. Configure a verified
sender and SMTP credentials using [email setup](deploy/email.md) to enable sending.
The player loads the latest saved configuration from the server,
so links survive reloads and work on other devices. Anyone with the direct link
can watch without signing in. The public playback endpoint exposes only playback
configuration; listing, editing, changing covers, and deleting require the owner’s account.
Unsaved preview links using `?cfg=…` continue to use browser-local configuration.
The online player supports wheel/pinch zoom, drag-to-pan, and a floating zoom bar
with a click-to-fit zoom percentage. Press +/− to zoom or 0 to fit. Zooming preserves
automatic playback. Tap the left/right half of the image or use the side arrows to
change slides. Panning and pinching do not advance slides; each new slide resets
the zoom. Captions stay above the zoom bar.
Online and offline slideshows pause while a mouse pointer is inside the player
window and resume the remaining slide delay when it leaves. Zoom and toolbar
interactions do not leave playback permanently paused or restart the slide delay.
Dragging outside the window also releases hover-pause. Explicit Pause and repeat
completion remain stopped until the viewer presses Play.
Album covers can be changed from Library → Albums → Change cover. Choose an album
photo, Automatic (newest photo), or Sample cover; empty albums use the sample image.
The saved cover mode is added to existing databases automatically on app startup.
Saved slideshow cards also have a **Change cover** button. Choose any photo in
that slideshow, Automatic (first slide), or Sample cover. Cover changes leave
slide order, music, and playback settings intact and persist through slideshow edits.
Slideshow transitions include Fade, Crossfade, gentle zoom in/out, directional
slides, left/right wipes, soft-focus dissolve, Random, and None. Choose the effect,
transition speed, and seconds per slide in the builder; effect and transition speed
can also be previewed in player settings. Saved choices work in public and offline
playback. Crossfade keeps the previous decoded frame visible during the handoff;
reduced-motion preferences skip transitions. The shared catalog and animation code
live in `public/slideshow-transitions.js`.
Image sizing can be set to Fit whole image, Fill frame (may crop), or Fit without
upscaling. Keep framing between slides preserves the zoom/pan and displayed frame
across photos of different dimensions; turn it off to reset zoom for each slide.
These choices save in the builder and are also available in both players. The
Clicking the zoom percentage (or pressing 0) returns to the full-image fit mode
at 100%; +/− and wheel/pinch adjust zoom. There is no separate Fit icon.
Repeat choices are 1, 2, 3 total plays (including the first), and Always repeat.
The repeat icon cycles through these four choices, without a dropdown or count input. The choice is saved in the builder and
can be changed in either player. Finite playback stops on the last slide and
pauses the selected music; pressing Play after completion starts a fresh run.
Hover and manual pauses do not consume repeat counts. Manual slide navigation
starts a fresh count from that position. Existing shows keep repeating by default.
Player image sizing and repeat are cycle icons on the bottom zoom bar. Click sizing
to cycle Fit → Fill → No upscaling, or repeat to cycle 1 → 2 → 3 → Always.
A separate lock icon toggles Keep framing.
Tooltips describe each current selection; the repeat icon shows infinity or the
chosen play count. The player uses one horizontal bottom toolbar with no nested
settings menu. Playback, zoom, sizing, repeat, slide timing, transition, layout,
theme, music, fullscreen, and back controls are directly accessible. Grid/masonry
controls appear in the same bar when relevant. On small screens the bar scrolls
horizontally; the slideshow title remains a quiet chip above the photo. Controls
and title hide when the mouse leaves the window and return on hover or keyboard use.
The **Library** combines all saved photos in one place, replacing Your Images.
All photos shows each photo once; filters select Restored, Generated, Uploaded,
or Scans & prepared. Optional **Group by type** sections show matching saved
versions, so a photo can appear in multiple sections as its history grows.
Albums and cover photos, search, sorting, Grid/Masonry/List layouts, full-size
version previews, captions, sharing, exports, and deletion are available here.
Each card opens its complete version history or Restore with that photo.
Old Your Images links redirect to Library, preserving query parameters.
Categories use saved operation metadata, including legacy fallbacks.
Grid, Masonry, and List use owner-checked, uncropped WebP previews from
`/api/images/:id/preview`. Previews retain the entire frame within 960×960 pixels,
with a bounded in-memory cache and private browser caching. Masonry preserves
each image's natural aspect ratio; Grid and List fit the full image inside their
preview frame. Existing square icons are not used for these Library previews.
The **Generate** workspace offers a curated model list on the configured `COMFYUI_URL`,
without requiring a source photo. Choose a prompt, aspect ratio and 1–4 images.
The compact composer includes prompt starters, a character count, and Ctrl/Cmd+Enter
to generate. Prompt/model/ratio/count drafts are saved in the browser per signed-in
user; reference files are not retained across reloads. Progress updates keep finished
image cards mounted, and the image viewer supports arrow-key navigation and download.
An optional, collapsible negative prompt describes what to avoid (up to 2,000
characters). It is included in drafts, generation history, saved photo settings,
and **Use settings**. Models with guidance set to one also receive exclusions in
their positive instructions, since negative conditioning alone has no effect there.
Completed results are automatically saved as new photos in **Library**, with
their prompt, model and seed recorded. A background worker saves completed jobs
even after the page is closed; generation history resumes after a restart.
The app creates the additive `image_generations` table during startup.
The ComfyUI host needs the same Klein model, text encoder and VAE as restoration.
Qwen text-to-image additionally requires `qwen_image_fp8_e4m3fn.safetensors`,
`qwen_2.5_vl_7b_fp8_scaled.safetensors`, and `qwen_image_vae.safetensors`.

Qwen text-only jobs use 20 sampling steps at CFG 4 and native-scale, VAE-aligned
resolutions (1328 px square, up to 1664 px on the long side). This balanced profile
uses 60% fewer sampling steps than the previous 50-step profile while preserving
resolution and guidance. Actual elapsed time also depends on model loading and the queue. Reference-guided Qwen
Image Edit keeps its separate four-step Lightning workflow. The app does not add
color washes or blend source images into text-only results. Existing artifacts
are part of the saved image; regenerate to use the updated profile. These settings
use the [Comfy Qwen workflow's 20-step baseline](https://comfy.org/hub/workflows/qwen-image-text-to-image-d6bda294b8ec/)
and native-scale sizes, with four-by-three sizes rounded to preserve the ratio and 16-pixel VAE alignment.
The Qwen generation checkpoint is separate from the Qwen Image Edit restoration model.
Generate also accepts an optional reference photo. The upload is kept in Library;
each new result is saved separately. Klein uses reference conditioning, while Qwen
switches to the existing Image Edit 2511 workflow and its Lightning LoRA. The selected
aspect ratio controls the new output without overwriting the reference. Other models
use image-to-image sampling, fitting the working reference to the chosen output size.

The dropdown groups installed options into general/photography (Klein, Z-Image Turbo,
FLUX.1 Dev, SDXL), text/design (Qwen, Ovis), portrait/realism checkpoints, and art
(DreamShaper, Protogen Anime). `/api/generations/models` checks model/encoder/VAE files
and hides incomplete setups. SD 1.5 checkpoints use smaller native output presets.
Inventory and workflow-schema checks confirm compatibility, not comparative image quality.

The **Video** workspace uses installed Wan models on the same `COMFYUI_URL`:
Wan 2.1 1.3B and 14B text-to-video, Wan 2.1 14B photo-to-video, and Wan 2.2
5B text/photo-to-video. `/api/videos/models` checks model, encoder, VAE, vision,
and video-export nodes before showing an option. Wan 2.1 1.3B is the default.
Choose a prompt, optional negative prompt, landscape/portrait/square frame, and
approximately 2, 3, or 5 seconds. New jobs use model-specific reference sizes
(Wan 2.1 landscape: 832×480; Wan 2.2 5B landscape: 1280×704), standard VAE decoding,
and the BF16 1.3B checkpoint for the lightweight model. These quality
settings take longer than low-resolution previews. Larger models may exhaust GPU memory.
Starting photos can be uploaded or selected from Library; **Animate photo** opens
Video with that original selected. Match photo follows its orientation and aspect
ratio at the model's pixel budget; explicit frames fit the whole photo with neutral
borders instead of center-cropping the subject. Existing originals are never modified.
New jobs record `workflow_version: 2`; older saved clips are unchanged and can be
regenerated through Use settings. Earlier 512-pixel/short-tile clips may have poor
colors, framing, or motion and should not be used as quality examples.

Video jobs, settings, and per-account request keys are persisted in the additive
`video_generations` table. One active video per account is reserved transactionally.
A background worker saves completed jobs even after the page closes or the app
restarts. H.264 MP4 files live in `data/generated-videos` (the existing persistent
data volume), outside public uploads. Playback supports byte ranges, and playback,
downloads, history, and deletion require the owner’s authenticated session.
The page includes progress, stable players during polling, settings reuse, draft
recovery, and deletion of completed or failed jobs. Clips are silent. No paid
external video provider or extra API key is used.
The page reconciles progress with account history and rechecks a queued job before
starting the next video. Progress resumes on focus/reconnect, and requests time out
instead of leaving the composer locked. An accepted request recovered from history
is not reused for a later generation. The server still permits one active video per account.
Run `npm run test:video-ui` for mocked browser regressions covering consecutive
generations, failed polling, timeouts, and late history responses. This check uses
installed Edge on Windows or Playwright Chromium elsewhere and submits no AI jobs.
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
Music & Sound now supports remote ACE-Step 1.5 song/instrumental creation and Stable Audio Open effects/ambience, with editable AI-assisted lyrics, private previews/downloads, and explicit slideshow use. See [audio setup and behavior](deploy/audio.md).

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

Song workspace also exports **Karaoke video** with burned-in timestamped lyrics, original vocals on/off, low-frame-rate 16:9 HD/Full HD MP4s and SRT lyrics. See [karaoke setup](deploy/karaoke.md).

## AI Music Video Studio

Prompt assistance is available throughout the creative tools, including dynamically
created scene and character fields. New assistants offer reviewed suggestions with
Apply and Undo, using the existing local AI service. See [prompt assistant setup and testing](deploy/prompt-assistant.md).

Director Mode is available at `/music-video.html`: private projects, audio analysis,
character references, reviewed storyboards, local ComfyUI scene generation, timeline
editing and FFmpeg exports. See the [development and operations guide](deploy/music-video-studio.md)
for the additive database migration, model requirements, API, test results, rollout,
rollback and features still awaiting implementation or production acceptance.
