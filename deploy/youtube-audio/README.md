# YouTube Audio Downloader

Workspace: `/youtube-audio.html`. API: `/api/youtube-audio`.

The Hetzner Express application authenticates users with the existing cookie/session
middleware, coordinates jobs in MySQL and streams private results. A separate Node
worker runs the Python yt-dlp extractor and FFmpeg. Music Video Studio continues to
use its existing ComfyUI/Windows AI worker. No GPU models, AI queues, public upload
paths, or existing job tables are changed.

## Worker placement

Use the **dedicated backend CPU worker** in the opt-in Compose overlay. Downloads,
audio encoding and metadata tagging do not need a GPU. Keeping them off the Windows
AI worker avoids CPU/disk/network contention with active image/video generation and
does not require a new internet-facing Windows service. Sharing a private audio
volume with Hetzner also avoids a second remote artifact-transfer protocol. The
container has two CPUs, a 1.5 GiB memory limit, a process limit, read-only root,
dropped capabilities and no published ports. It mounts only the audio volume.

The worker code supports Windows for local development or installations with a
shared private filesystem and MySQL connectivity. Windows is **not the recommended
production placement**. It needs Python, Node (for the bundled YouTube JS challenge
solver), FFmpeg and the same storage view as the coordinator. Do not point the app
at a Windows-local path that Hetzner cannot read. Do not expose a remote shell or
ComfyUI node to run arbitrary downloader commands.

## Deployment

1. Back up MySQL, build and start the updated application using the normal deployment
   process. App bootstrap applies the additive
   `scripts/migrations/20270101_youtube_audio.sql` migration with `CREATE TABLE IF NOT EXISTS`.
   Existing accounts and tables remain intact. Apply that file manually first if the
   production app database user does not have migration privileges.
2. From the repository root, start the opt-in worker and shared private volume:

   ```sh
   docker compose -f docker-compose.yml -f deploy/youtube-audio.compose.yml up -d --build
   ```

   This merges the usual app configuration with `youtube-audio-worker`. The new
   `youtube_audio_data` volume is mounted at `/app/data/youtube-audio` in both services;
   the worker cannot access the app's image or Music Video Studio storage. Start the
   app and let its migration finish before the worker; restart-on-failure handles an
   initial race. Neither the base application image nor its installed packages change.
3. Set existing `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` and `PUBLIC_APP_URL`
   normally. The worker must reach the same database. Keep MySQL private and use the
   existing reverse proxy/TLS setup. No new ingress port is required.
4. Open YouTube Audio while signed in. The page reports the worker heartbeat. Startup
   checks Python packages and all five FFmpeg encoders before advertising readiness.
   Verify using a video the operator owns or has explicit permission to download.
   Automated tests deliberately make no requests for external music.

For a native worker:

```sh
python -m venv .audio-venv
# Linux: .audio-venv/bin/pip; Windows: .audio-venv/Scripts/pip
.audio-venv/bin/pip install -r deploy/youtube-audio/requirements.txt
export YOUTUBE_AUDIO_PYTHON=/absolute/path/.audio-venv/bin/python
export YOUTUBE_AUDIO_STORAGE=/absolute/private/shared/youtube-audio
npm run worker:youtube-audio
```

On PowerShell set `$env:YOUTUBE_AUDIO_PYTHON` and `$env:YOUTUBE_AUDIO_STORAGE` instead.
The app needs the same storage variable (default `./data/youtube-audio`). Never place
this directory under `public` or `uploads`. `FFMPEG_BIN` optionally selects an absolute
FFmpeg executable. Supervisor/service restarts are recommended. A single dedicated
MySQL connection holds `GET_LOCK('photokia-youtube-audio-worker',0)` for the worker's
lifetime; additional instances fail safely instead of processing duplicate jobs.

yt-dlp and Mutagen versions are pinned in `requirements.txt`. The official
[yt-dlp documentation](https://github.com/yt-dlp/yt-dlp#dependencies) describes FFmpeg
and JavaScript runtime requirements. The image supplies Node 22 and bundled EJS
through the default yt-dlp dependencies. Remote component fetching and user cookie
imports are disabled. Update the pinned extractor in a reviewed image rebuild when
YouTube changes, then rerun the offline tests and an operator-owned source smoke test.
An available worker does not guarantee that YouTube will permit access from a
particular hosting IP.

## Download behavior

The downloader has no application-imposed playlist count, track-duration, input or
output file-size limit, per-user storage quota, or completed-file expiry. Completed
files remain until the user deletes their task or account. The former 20-track,
10-minute, 512 MiB task, 2 GiB user and seven-day limits are removed from the
coordinator, Python extractor and FFmpeg conversion, not merely hidden in the UI.

- HTTPS YouTube/YouTube Music watch URLs, `youtu.be`, Shorts/live video IDs, and
  explicit `/playlist?list=` links are canonicalized. A watch URL with a list selects
  only that video. Actual live/upcoming streams remain unsupported.
- The permission checkbox starts checked as requested by the server owner. Users
  can uncheck it; inspection, downloads, retries and Studio imports still require
  a true permission flag. Server-side consent timestamps remain recorded.
- Inspection retrieves source metadata and audio formats without downloading audio.
  Empty playlists, inaccessible entries and invalid media remain actionable errors.
- MP3, M4A/AAC and OPUS use the selected 128/192/256/320 kbps target. WAV and FLAC
  ignore bitrate. Encoding cannot improve source quality.
- FFmpeg preserves the full audio rather than applying `-t 600`. WAV automatically
  switches to RF64 above the RIFF size boundary, with ID3 metadata/artwork written
  without reading the entire large audio file into memory.
- Jobs have no duration/transfer timeout or cumulative progress-log size cap. Network
  connection timeouts/retries and cancellation remain available. The singleton CPU
  worker processes one job at a time within the host's configured resources.
- Existing authenticated API protections retain at most 3 active tasks and 30 new
  tasks per user per hour. These are request-rate controls, not playlist/track/file
  limits. A `users ... FOR UPDATE` lock serializes idempotency and rate accounting.
- Storage responses report actual completed bytes with `quota: null` and
  `retention_days: null`; no arbitrary byte reservation is made for queued tasks.
- Download progress uses measured bytes; conversion progress uses FFmpeg timestamps.
  Unknown durations or transfer totals show indeterminate progress.
- Mutagen embeds available title/artist/album and JPEG artwork in supported tags.
  Playback and large RF64/WAV tag support depend on the user's browser/player.
- Studio imports reuse its own existing ownership checks and media analysis. Studio
  still has its separate 100 MB/10-minute upload and project limits; they are outside
  this downloader change. Imported copies are independent of downloader deletion.

## API

All routes require the normal authenticated session cookie. Cross-origin mutations
are rejected using the same origin policy as Music Video Studio. Errors are JSON
`{message}`; validation, ownership, conflict and rate failures use 400/404/409/429.

| Method/path (under `/api/youtube-audio`) | Behavior |
| --- | --- |
| `GET /?before=<job UUID>` | 50 newest owner-scoped tasks excluding deleted rows, `next` cursor, stored bytes, formats and bitrates |
| `GET /status` | Worker heartbeat freshness; playlist/duration/size/quota/retention fields are null (uncapped) |
| `POST /` | Enqueue `{url, kind: "inspect" or "download", format, bitrate, consent: true, request_key: UUID}`; returns 202 |
| `GET /:id` | Owner-scoped job, source configuration, stage progress, metadata/results and errors |
| `POST /:id/cancel` | Immediately cancels queued jobs; running jobs enter `cancelling` until process-tree termination |
| `POST /:id/retry` | Requires `{consent: true}`; requeues the same failed/cancelled job, preserving its ID and creation date and clearing previous results, progress and errors |
| `GET /:id/files/:index` | Owner-scoped audio stream with range support; `?download=1` adds a sanitized attachment name |
| `POST /:id/import` | `{project_id, index, consent: true}` imports one result using the existing Studio upload path |
| `DELETE /:id` | Removes terminal tasks from visible history, deletes its files; retains an internal `deleted` record for rate accounting |
| `GET /playlists` | Owner-scoped saved playlists, available track counts and revisions |
| `GET /playlists/tracks` | All completed owner downloads, including tracks outside the loaded history page |
| `GET /playlists/:id` | Name, ordered `{job_id,index}` references, revision and referenced owner job metadata |
| `POST /playlists` | Create `{name, tracks: [{job_id,index}], request_key: UUID}`; idempotent per owner/request key |
| `PUT /playlists/:id` | Save `{name, tracks, revision}`; stale revisions return 409 |
| `DELETE /playlists/:id` | Delete `{revision}`; source audio and other playlists are retained |

Request keys make lost-response retries idempotent. Reusing a key with different
settings returns 409. Job IDs, file indices and extensions cannot select arbitrary
paths. Public responses never contain source signed media URLs, worker paths or
extractor logs. User titles are rendered as text. The subprocess receives JSON via
stdin, fixed argument arrays, `shell:false`, Python isolated mode and a minimal
environment without application/DB secrets. It accepts no custom flags, executables,
proxy, cookies or output paths from users.

Failures identify source inspection, media transfer, conversion, artwork or metadata
tagging. Known access-denied, rate-limit, sign-in, source restriction, network,
dependency and storage failures use fixed explanatory messages. Worker logs retain
the job ID, an allowlisted error code, processing stage and exception class; raw
extractor responses, signed media URLs and paths are never logged. Earlier generic
failures cannot be reconstructed because the old processor discarded their details.
Users must explicitly retry failed downloads with a renewed permission confirmation.

## Recovery, cleanup and rollback

States: `queued → running → done/failed`, `queued → cancelled`, and
`running → cancelling → cancelled`. Cancellation terminates Python and FFmpeg as a
process group on Linux or with `taskkill /T /F` on Windows. Losing database access
also aborts processing. A restarted singleton marks interrupted work failed (or
cancelled), deletes crash leftovers. Users can retry with
fresh permission confirmation; interrupted downloads are not silently reconstructed.

Only completed validated files are published. Failure/cancellation deletes every
partial playlist file. Temporary directories are removed after every job and at
startup. Completed download files do not expire. Hourly cleanup removes only temporary, failed,
deleted-task and orphan storage. Internal deleted records are excluded from user
history; orphan files from deleted accounts are also removed.
Cleanup runs in this worker, so it resumes when an offline worker returns. Keep the
worker running even during low traffic. Monitor its logs, volume capacity, queue
age and `/status`. History rows are retained indefinitely; apply your organization's
database retention policy separately if required.

## Workspace and player

The page uses the shared Photokia light/dark palette and the Music & audio sidebar.
Download settings and the playlist sit side by side on desktop and stack on mobile.
Task cards have status badges, progress, source information, file actions and Studio
imports. History supports All, In progress, Ready and Failed filters and text search
over title, artist, album and source URL. Counts refer to the loaded history pages.
Storage shows actual completed bytes without a quota meter or expiry countdown.

Each completed track has its own mini player and audio element inside its file
panel: play/pause, elapsed/total time, accessible seeking, ten-second skip buttons,
volume/mute and playback speed. Artwork, metadata, download and Studio import remain
in that same panel. There is no separate Audio preview player. Starting one track
pauses the others. Audio starts only after a user chooses a playback control.
Player state and Studio project selections survive polling and history filtering.
Native audio controls remain a fallback if a mini player's custom controls cannot
initialize.

The automatic playlist lists all completed downloaded tracks. Choosing an entry jumps
to and plays its inline player. Play playlist advances through those same players
automatically; Repeat supports Off, All tracks and One track. Individual inline
playback does not automatically start a different track unless the playlist was
explicitly selected. The playlist does not add a second dedicated audio player.

Use **New playlist** to create a named playlist, including an empty one. **Edit**
renames the selected playlist and opens a searchable library of all completed
downloads. Check/uncheck tracks to add/remove them; use the up/down buttons to
arrange playback. **Add to playlist** on a track opens the current saved playlist
editor with that track selected, or starts a new playlist when the automatic queue
is selected. Changes are committed only with Create playlist/Save changes.

Saved playlists are private MySQL records in the additive `youtube_audio_playlists`
table (`scripts/migrations/20270102_youtube_audio_playlists.sql`, applied during app
bootstrap). They store references, not duplicate audio. Ownership and ready source
slots are checked inside a user-row-locked transaction. Revision checks prevent
stale edits/deletion; creation uses an idempotent request key. Deleted/unavailable
tasks are excluded when resolving a playlist. Deleting a playlist never deletes
source audio. No arbitrary playlist or track-count cap is introduced. The last
selection is remembered per account in the browser; contents/order persist on the
server across reloads and devices.

Delete task uses an in-app confirmation, removes the card immediately and suppresses
stale polling responses so the task cannot reappear. The server excludes deleted
rows before applying the page limit. Reloading therefore keeps old deleted tasks
hidden. Deleting a task also stops and disposes of its inline players, removes it
from the playlist and clears all of its audio sources. Imported Studio copies are
retained.

Rollback: stop the dedicated worker, deploy the previous app build, and retain the
new table/volume for recovery. Do not drop other application tables or delete the
shared base data volume. Deployment is an explicit operation; the test commands
do not deploy.

## Tests

```sh
node --test tests/youtubeAudio.test.js tests/musicVideo.test.js
node --test tests/youtubeAudioPlaylists.test.js
python tests/youtube_audio_processor_test.py
npm run test:youtube-audio-ui
# Optional: deployed public assets, with every API/media request still mocked.
node scripts/test-youtube-audio-ui.cjs --live-assets
npm test
```

Run Python tests in the environment containing `requirements.txt`, with FFmpeg on
PATH. Node tests cover validation, consent, cross-user access, origin rejection,
idempotency, concurrent request accounting, cancellation/retry, uncapped storage accounting, process
transport, file publication and cleanup using local fixtures. Python tests encode
generated silence and embed/read back metadata/artwork for all supported settings;
mocked extraction covers playlist limits, unavailable/live/long sources and previews.
Playwright checks the responsive authenticated UI at 1440/768/390 pixels, permission,
settings, progress, cancellation/retry, text-safe titles, preview controls, file links,
Studio import and deletion. The browser suite uses local API fixtures exclusively.
These automated suites do not fetch live YouTube media or modify a production
database.

Validation on the implementation workspace: targeted Node tests, both the downloader
and existing Studio browser suites, the real processor dependency check, and the
offline Python conversion/tagging suite passed. The full repository run passed
354 of 355 tests; the unchanged `tests/karaokeAnimatedAI.test.js` fails because its
selected animation model is unavailable (also reproduced in isolation). Docker is
not installed in the local workspace. A subsequent explicitly requested
[Polaris deployment](../polaris.md) built and started both images, verified the
real Studio database migration and worker heartbeat, reran all 25 targeted Node
and 5 Python tests inside the Linux worker image without networking, and checked
the public page and authentication boundary. Live YouTube media retrieval remains
untested. Polaris uses two-core CPU affinity instead of unsupported CFS quotas;
its kernel also does not enforce Docker's requested PID limit.
