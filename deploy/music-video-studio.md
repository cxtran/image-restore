# AI Music Video Studio: development and operations

Status: functional Director Mode foundation and selected intelligent-production features implemented and deployed December 30, 2026. **All four requested phases are not complete or production accepted.** The deployed image passed isolated MariaDB/API/export verification before promotion. No infrastructure replacement, model downloads or dependency installation occurred. Infrastructure audit files remain excluded from the app.

## Assessment and architecture

The served app uses Node/Express, MySQL, cookie JWT/session authentication, static HTML/CSS/JavaScript and Socket.IO. The older Python `backend/` is not its web entry point. This module reuses navigation, authentication, video/image workflow builders and model registries, ComfyUI progress/cancellation helpers, the FFmpeg process runner and bounded ZIP helper. No new npm dependencies or frameworks are introduced.

The actual connected worker was inspected December 30, 2026 UTC: RTX 5070 Ti with approximately 16 GB VRAM, approximately 64 GB RAM, ComfyUI 0.50.0, Python 3.12 and PyTorch 2.9.1. Existing centralized model directories and cached Demucs weights were checked over fingerprint-verified SSH. Existing paths and junctions were preserved. Detailed machine inventory stays in ignored `data/` and is not bundled as application content.

```text
Browser: /music-video.html
  -> existing session authentication
  -> /api/music-videos
       -> MySQL projects, immutable assets, durable jobs
       -> private data/music-videos/<project UUID>/
       -> dispatcher -> existing ComfyUI execution queue -> local GPU
       -> FFmpeg/FFprobe on app host -> private export
```

The existing Hetzner application accesses the local worker through its existing server-side ComfyUI connector. Browser requests remain same-origin; internal endpoints and credentials are not returned. No new ComfyUI endpoint or network exposure is created. Existing network restrictions are inherited. The app's pre-existing permissive CORS configuration and legacy JWT-secret fallback remain separate authentication-hardening concerns.

Files:

- `public/music-video.*`: workspace, autosave, recovery, assets, scene properties, timeline and previews.
- `routes/musicVideos.js`: authenticated owner-scoped API and upload/streaming boundary.
- `services/musicVideoStudio.js`: persistence, scheduling adapter, worker transfer, cancellation and recovery.
- `services/musicVideoMedia.js`: audio analysis, timeline normalization, encoding and timing checks.
- `utils/musicVideoProject.js`: editable schema, lyrics, timing planner and strict AI-director parsing.
- `utils/musicVideoWorkflow.js`: versioned API graph templates and installed-node validation.

The dispatcher is an adapter to the existing ComfyUI queue, not a second GPU executor. It waits while that queue is occupied. A MySQL advisory lock prevents competing music-video dispatchers. Job IDs are persisted before submission; uncertain responses are reconciled against the same ID, never blindly retried. Completed outputs use stable asset IDs. Browser refresh does not stop jobs. An interrupted CPU export fails explicitly and can be retried.

ComfyUI retains model loading/offloading and GPU management. The module does not issue global interrupts, unload models or clear shared queues. The existing prompt-scoped cancellation helper is reused. Live progress is persisted; ETA appears only when actual sampling-step measurements exist. CPU export currently reports state rather than percentage.

## Database migration

`scripts/migrations/20261230_music_video.sql` adds:

| Table | Purpose |
| --- | --- |
| `music_video_projects` | Owner, editable JSON, archive state and optimistic revision |
| `music_video_assets` | Owner/project, media identity, type, extension and metadata |
| `music_video_jobs` | Idempotency key, task snapshot, state, progress, prompt identity and results |

Existing image/audio/video/karaoke tables are unchanged. Bootstrap applies this additive migration using the app's existing convention. The existing `users` table and permission to create tables in the application database are required.

The initial configured account could not create an isolated test database. Release verification subsequently used a separate, network-isolated MariaDB 10.11.11 container with temporary storage and no production-data mounts. The actual migration was applied twice successfully, and authenticated project, asset, job and export tests passed against that real database. Production bootstrap then created the three additive tables. Existing user and image counts remained unchanged. Service unit tests additionally use a transactional fixture; future schema changes should repeat the real-database staging check.

## Installation and configuration

Use the existing `npm ci`, MySQL setup, `.env` and local worker. FFmpeg and FFprobe must be installed on the application host; the existing Dockerfile already provides them. The existing Docker deployment persists `data/`.

| Variable | Behavior |
| --- | --- |
| `COMFYUI_URL` | Existing backend-only worker connector |
| `FFMPEG_BIN`, `FFPROBE_BIN` | Existing executable overrides |
| `MUSIC_VIDEO_STORAGE` | Optional private root; default `./data/music-videos` |
| `MUSIC_VIDEO_MODEL_REGISTRY` | Optional server-local JSON with S2V dependency overrides |
| `PUBLIC_APP_URL` | Existing public origin, used in mutation-origin checks |

Registry keys: `singing`, `encoder`, `audio_encoder`, `vae`. Values name already installed ComfyUI models. Other generation modes reuse the existing model registries. No weights are downloaded or duplicated. Optional custom variables need explicit environment pass-through if deploying with Docker. Keep storage outside public directories and shared across all application instances; MySQL locking does not make independent disks shared storage. Configure proxy upload size/time limits for a 100 MB multipart file.

## Workflow definitions and resource limits

API graphs are version-controlled templates, not modifications to installed ComfyUI workflows. Before submission the module checks nodes, required fields, model enumerations, link types, numeric limits and dynamic branches such as `SaveVideo.format.codec`. Availability means schema compatibility, not guaranteed artistic quality.

| Mode | Reused workflow/dependencies |
| --- | --- |
| Singing | Wan 2.2 S2V FP8, UMT5, wav2vec2 English FP16, Wan 2.1 VAE, `WanSoundImageToVideo` |
| Cinematic | Existing `wan22-photo`, high-noise followed by low-noise expert |
| Scenery | Existing `wan22-large` T2V expert pair |
| Draft | Existing `wan22-5b` TI2V with its own VAE/frame-rate/sampling defaults |
| Character | Existing Z-Image Turbo workflow |
| Separation | Installed `PhotoStudioSeparateVocals` Demucs runtime and cached weights |
| Transcription | Existing local-files-only ASR worker, Whisper or registered optional ASR model |
| AI director | Installed Qwen 3.5 4B and `TextGenerate`, with strict structured-output validation |

Reference configuration: [native Wan 2.2 documentation](https://docs.comfy.org/tutorials/video/wan/wan2_2), [native S2V documentation](https://docs.comfy.org/tutorials/video/wan/wan2-2-s2v). The existing expert-pair graph is retained. No LightX2V LoRA is assumed for S2V.

S2V trims conditioning audio at the scene's absolute master-song offset. Generated scene videos are silent. Final assembly uses the complete original master soundtrack, retaining silent edges. Demucs stems are fitted to that duration. Vocals from an earlier soundtrack are rejected as default singing inputs. Character identity and accurate musical instrument fingering are not guaranteed.

Conservative generation bounds: 5 seconds per shot, at most 832×480 pixels, model-specific dimension alignment, `4n+1` frames, up to 40 steps, four active jobs per user. These limits reduce risk but cannot guarantee no OOM under arbitrary third-party worker activity. High-resolution export is conventional scaling, not AI restoration. 4K and large timelines can be expensive on the app host.

Fun Control, Fun Inpaint/VACE, SeedVR2 and RIFE remain disabled until end-to-end workflows are validated. Weights/node presence alone is not treated as operational support. No missing model is automatically installed.

The inspected registry contains native Wan control/inpainting/VACE conditioning nodes, but those input-processing/editing workflows have not been integrated and tested here. No RIFE inference node was registered. The requested SeedVR2 filename was not exposed by a compatible registered loader, despite some native SeedVR2 processing nodes being present. These are separate findings; the registry check does not prove that a weight file is absent from disk.

## API

All endpoints under `/api/music-videos` require the existing session cookie. Reads are owner-scoped. Browser mutations reject unrelated origins. Errors omit credentials, internal endpoints and filesystem paths.

| Method/path | Behavior |
| --- | --- |
| `GET /capabilities` | Worker/model/node availability, sanitized GPU information and installed codecs |
| `GET /`, `POST /` | List/create projects; creation accepts `{name}` |
| `GET /:id` | Project, revision, assets and recent jobs |
| `PUT /:id` | Save `{revision,config,archived?}`; stale revision returns 409 |
| `POST /:id/duplicate` | Independently copy media and rewrite project references |
| `DELETE /:id` | Requires `{confirm:true}` and no active jobs |
| `POST /:id/assets` | Multipart `asset` and `consent=true`, one file up to 100 MB |
| `GET /:id/assets/:asset` | Private range-capable stream; `?download=1` downloads |
| `POST /:id/lyrics` | Parse `{text,format}` for LRC/SRT/VTT; returns a proposal |
| `POST /:id/storyboard` | Timing-based `{mode:"phrases"}` or `"varied"` proposal |
| `POST /:id/jobs` | Queue scene, character, separation, transcription, planner or export |
| `POST /:id/jobs/:job/cancel` | Cancel only the owned task |
| `POST /:id/jobs/:job/retry` | Explicit failed/cancelled retry with new request key and consent |
| `GET /:id/package` | JSON and media ZIP, up to 99 assets / 128 MB |

Every new job needs UUID `request_key` and `consent:true`. Scene jobs provide `scene_id`, optional `audio:"original"`, and optional width/height/seed/steps/CFG/shift settings. Character jobs provide a prompt. Transcription accepts `auto`, `vi` or `en` and a registered ASR model. Director jobs interpret creative direction and timestamped lyrics, and return scene proposals without overwriting approved work. Export accepts `h264`, `h265` or `webm` when that encoder is installed, and snapshots the saved revision.

Editable project JSON holds name, description, direction, audio asset IDs, characters, scenes, lyrics, manually editable musical sections, timeline and export settings. Asset paths and server-generated metadata cannot be inserted into editable project JSON. Every asset/job reference is re-authorized.

Timeline clips are `{id,job,start,in,duration,track,transition}`. `track` is video or overlay; empty ranges are black. Frame rates are normalized on the common master timeline, avoiding concatenation drift. Dissolves hold the outgoing frame beneath an incoming alpha fade without moving scene positions or extending the soundtrack. MP4 lyric subtitles are selectable. WebM subtitles are not currently included.

## Saving, storage and security

Server saves use atomic revision checks. Browser recovery is scoped to user/project. Edits made during an in-flight save trigger another save with the updated revision. Conflicts preserve local edits and offer recovery download. Browser recovery is localStorage, so shared-device users should clear browser data; it is not an encrypted server backup.

Assets live outside `public/` and `uploads/`, with authorized streaming. Images are bounded, decoded and re-encoded as PNG. Audio requires extension/signature checks and FFprobe validation, with a ten-minute limit. FFmpeg uses argument arrays, no shell, and file/pipe protocol restrictions. Media publication uses temporary files and atomic rename. Large outputs copy on disk instead of being buffered again in Node memory. Upload concurrency is bounded per user.

There is no automatic deletion of project assets or approved outputs. Current job temporary directories are removed after processing. Explicit project deletion checks active jobs under a user lock before deleting the owned records/directory. A crash during publication may leave an unindexed private file: retain it for diagnosis and check database references before cleanup. Back up the three tables and private media tree together. Project packages are portable metadata/media backups; importing packages is not implemented.

## Testing

Checks performed December 30, 2026 UTC:

- Existing 282 tests passed before new tests were added.
- Full regression suite after prompt-assistant integration: **298 passed, zero failed**. Shared navigation, existing image/video/audio/remix behavior and the new studio also have separate browser checks.
- New tests cover Unicode/timestamps, director output, lyrics, variable shot planning, expert-pair/audio links, dependency rejection, ownership, revision conflicts, transcript review, uncertain submission recovery, queue sharing, scoped cancellation, independent duplication, consent, private byte-range streaming and real FFmpeg mixed-frame-rate duration/subtitles/gaps.
- Browser integration covers navigation, create/resume, Vietnamese lyrics, characters, storyboard, consent, generation request, approval, trimming, undo, in-flight-save edits, conflict recovery and a 390-pixel mobile viewport.
- Live model tests produced readable Z-Image PNG and TI2V, dual-expert I2V, dual-expert T2V and S2V MP4s. Video tests used 256×256, 17 frames and four sampling steps; Z-Image retained its native eight-step sampler. **Silent S2V testing proves conditioning/decoding/output, not lip-sync or singing quality.**
- Live Demucs returned both lossless stems from a locally generated speech fixture. Local Whisper returned timed speech. Local Qwen returned a validated structured storyboard.
- Live reports, fixture outputs and screenshots stay in ignored `data/music-video-smoke/`. No song or infrastructure report is bundled.
- Release staging passed **11 real MariaDB/Express/FFmpeg checks**: repeatable migration, versioned page serving, authentication/ownership, revision conflicts, consent/audio analysis/private streaming, SQL queue/idempotency/publication, recovery through a new service instance, 720p export, deep duplication, active-job deletion protection/cancellation, and independent-copy deletion. The worker adapter used a local stub in this isolated test; actual GPU connectivity was covered by the separate installed-model smoke tests above.
- After promotion, **13 public HTTP checks** passed, including matching served JavaScript/CSS hashes against the tested source and rejecting unauthenticated prompt-rewrite requests. A real public-site browser check passed signed-out state, assistant loading, wrapped tabs, mobile layout and JavaScript error checks.

```powershell
npm test
node scripts/test-music-video-ui.cjs
node scripts/test-studio-navigation.cjs
node scripts/check-music-video-workflows.cjs
```

`scripts/test-music-video-stage.cjs` is the real-database integration check. It refuses to run without `MUSIC_VIDEO_STAGE_ONLY=1`, the isolated `photokia_release_test` database and the loopback-only worker stub. It must run in the isolated test environment, never against the production database.

Workflow checking is read-only by default. `--generate` explicitly submits bounded model tests only when the existing queue is idle. `node scripts/check-music-video-auxiliary.cjs <local-speech.wav>` tests separation, transcription and directing. Neither command downloads models or interrupts other work. Inspect recorded prompt IDs after uncertain submissions before running another live test.

## Staged deployment and rollback

1. Back up MySQL and matching private media; record the deployed application revision.
2. Apply the new SQL migration against a staging database copy. Verify version compatibility, indexes, ownership foreign keys and least-privilege permissions. Start the candidate app using staging credentials and a separate media root.
3. Run automated/browser/read-only workflow checks. Use an authorized real song, vocal stem and reference photo to assess singing accuracy, identity and an entire multi-scene export against the original soundtrack.
4. Test application/worker restart recovery, deployed prompt-scoped cancellation, disk-full behavior, expected concurrent load, proxy upload limits and representative 720p/1080p encoding. Benchmark 4K and long high-step jobs before broad use.
5. Deploy only after the applicable checks pass, using the existing application service. The December 30 release reused existing dependency layers to avoid a full rebuild on the space-constrained host, preserved the prior image/source and a private database backup, and recreated only the app service. Existing persistent media volumes and other services were unchanged. The private deployment receipt records the exact rollback script. No Git push was performed.
6. Roll back code to the recorded revision after finishing/cancelling studio jobs. Retain additive tables and private media for recovery; the old code ignores them. Do not drop tables or delete media during routine rollback. Restore matching database/media backups only for an explicitly required data rollback.

## Troubleshooting and remaining work

| Symptom | Action |
| --- | --- |
| Mode unavailable | Check capabilities and existing dependencies; install nothing automatically |
| Submitting never resolves | Inspect that exact prompt ID in queue/history; retry explicitly only after failure |
| Cancellation pending | Check the existing prompt-scoped worker endpoint; no global interrupt fallback |
| Save conflict | Download recovery JSON, reload and deliberately restore edits |
| Encoding fails | Check internal diagnostics, installed codecs, free disk and filter support |
| Vocal timing mismatch | Check source provenance, absolute timestamps and reviewed lyrics; test a short real performance first |
| Media missing on another instance | Share the same persistent media volume |

Director Mode is implemented. Fully unattended Automatic Music Video and a separate full Professional Mode are not. The timeline supports two video layers and visual master/vocal/instrumental/lyric tracks; final mixing uses the master soundtrack. Independent sound-effect/title tracks, audio mixing/fades, custom presets, LoRA/sampler/scheduler controls, motion control, inpainting, AI upscaling/interpolation, grading, titles/credits/watermarks and verified hardware encoding remain future work. Browser timeline preview uses cuts; render exports to inspect transitions. Verse/chorus and vocal-section classification require manual editing; estimated BPM/beats, waveform, peaks and silence are available.

Real-song singing acceptance, broader production load/security testing and the disabled advanced workflows remain outstanding. The real-database migration and release checks described above are complete. Do not report the full requested production system complete until the remaining features and acceptance checks are implemented and verified.
