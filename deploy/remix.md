# Song Remix workspace

Open **Music & Sound → Song Remix workspace** (`/remix.html`). Projects can be saved before uploading a song. The project contains an arrangement brief, editable manually supplied lyrics, a melody-preservation requirement, a lyric-preservation choice, and optional source/vocal/melody/backing uploads.

This release includes lyrics transcription, project preparation and organization. It separates vocals and instrumental backing, transcribes lyrics, and creates new accompaniment with ACE-Step 1.5 while reusing the existing vocal recording. The page states these limits explicitly. Keeping an existing isolated vocal or melody stem provides an unchanged performance for the arrangement mixing stage; a full mixed song alone does not isolate its melody.

Uploads are account-owned, require permission confirmation, and accept audio-only WAV/MP3/M4A/OGG/FLAC up to 100 MB and 10 minutes. The app validates decoded duration with FFprobe and restricts protocols to local files/pipes. Source bytes are stored unchanged under persistent `data/remix-projects/<project UUID>/`; originals outside this workspace are never modified. Every preview/update/delete checks project ownership. Choosing **Extract lyrics** or **Separate vocals** copies the selected audio to the configured ComfyUI server; that server may retain its input copy. No audio is sent during ordinary upload, playback or brief saving.

## Extract lyrics

Select the original song or uploaded vocals (Auto prefers vocals), select a vocal language including Vietnamese or Auto, then choose **Extract lyrics**. This submits a durable, uniquely identified ComfyUI job through LoadAudio → PhotoStudioTranscribeLyrics → PreviewAny. The new node uses multilingual faster-whisper medium on the AI server CPU, in a separate Python environment; it does not depend on Ollama or install packages into ComfyUI's torch environment. The 10-minute limit is enforced; the worker has a 30-minute watchdog. A job continues after closing the page and reconciles exact IDs after app restart without blind submission retries. Only one transcription per account can be pending/running.

The backend stores candidates and timestamped segments in `audio_remix_transcriptions`, independently of project lyrics. The UI polls status, shows queue position/progress, supports TXT download and explicit **Use extracted lyrics** with undo. Existing editable lyrics are never overwritten automatically. Save the project to persist applied edits. A source replacement makes an older transcript stale and disables applying it. Track replacement/project deletion is blocked during extraction. Background music, unclear singing and multilingual content can cause mistakes; low-confidence segments are marked for review. No creative text model fills in missing words.

The server best-effort removes the completed ComfyUI history entry after the transcript is stored; input copies on that AI server can remain. Files and text in this app still require account ownership.

Install `deploy/transcription/comfy_node.py` as `C:\ComfyUI-Files\custom_nodes\photo_studio_transcription\__init__.py` on 10.0.0.20. Create `C:\PhotoStudio-Transcription\.venv` using its Python 3.12 runtime, install `deploy/transcription/requirements.txt` in that environment, and copy `worker.py` into `C:\PhotoStudio-Transcription`. The medium Whisper model must already be downloaded into the running Windows account's Hugging Face cache; the worker runs with `local_files_only=True`. Restart ComfyUI only when its queue is idle. `PHOTO_STUDIO_TRANSCRIPTION_ROOT` can override the runtime path. PyAV is pinned to 15.1.0 because later releases remove the decoder API used by faster-whisper 1.2.1. The isolated runtime/node and cached medium model have been installed and live-tested on the AI server.

Startup creates `audio_remix_projects`, `audio_remix_transcriptions` and `audio_remix_separations`; include that table and the project directory in backups. Brief updates merge JSON fields without replacing uploaded tracks. Exports contain the arrangement brief and track names/durations, not audio or server paths. Deleting a project removes its database record and that project's uploaded copies after confirmation.

Tests: `npm test`, `node scripts/test-remix-ui.cjs`, `node scripts/test-audio-ui.cjs`.

## Separate vocals and karaoke backing

Upload the original song, then choose **Separate vocals**. A durable owner-scoped job runs LoadAudio → PhotoStudioSeparateVocals (Demucs htdemucs) → two SaveAudioMP3 outputs at 320 kbps on 10.0.0.20. The model estimates the existing vocal material; instrumental backing is the original mixture minus that estimate. No music is composed. Both outputs keep the source duration, stereo at 44.1 kHz. Some vocal/music bleed and separation artifacts can remain. This is not a guarantee of perfect voice removal or perfect lyric transcription.

The page provides separate players and downloads, with explicit **Use vocals for lyrics** and **Use as backing track**. These copy outputs into project tracks without changing the source or editable lyrics. Replacing an existing vocal/backing track requires confirmation. Old job downloads remain separate from replaced project tracks. Source replacement marks old results stale. Source replacement/project deletion is blocked while processing. Jobs continue after closing the browser; request IDs prevent duplicate submissions. Downloads require ownership and are never public share links. App storage is persistent under each project's data directory; AI-server input/output copies may remain.

Install `deploy/separation/comfy_node.py` as `C:\ComfyUI-Files\custom_nodes\photo_studio_separation\__init__.py`. Create a separate Python 3.12 venv at `C:\PhotoStudio-Separation\.venv`, add a `.pth` pointing to `C:\ComfyUI-Files\.venv\Lib\site-packages` to reuse the installed GPU torch stack, then install `deploy/separation/requirements.txt` **in the isolated venv**, not ComfyUI. Copy `worker.py` to `C:\PhotoStudio-Separation\worker.py`. Cache the official Demucs htdemucs model using `demucs.pretrained.get_model('htdemucs')` under the running account. `PHOTO_STUDIO_SEPARATION_ROOT` overrides the runtime directory. Restart ComfyUI only while idle. The node releases cached Comfy models before the worker uses GPU memory. Maximum 10 minutes per source; worker watchdog 30 minutes; one active separation per account. No global queue interrupt is used.

Installed and live-tested on the AI server: a pre-existing 20-second test song produced two valid 20-second, stereo 44.1 kHz MP3 tracks in about 12 seconds. This is a short-clip timing, not a long-song performance guarantee. Tests cover ownership, idempotency, unchanged source, explicit stem application, preserved downloads, stale results and desktop/mobile UI.

## Workspace layout

Music & Sound uses shared **Create audio / Song workspace / My audio** navigation. The existing `/remix.html` URL remains supported and keeps Music & Sound selected in the main sidebar. Within the song workspace, the source upload stays visible beside focused **Separate vocals**, **Extract lyrics**, and **Rearrange song** tabs. Extra stem uploads are under **Additional stems**. Tab changes preserve unsaved fields and active processing; jobs continue to poll when a different tab is selected. Hash links (`#separate`, `#lyrics`, `#brief`) reopen the selected tool. Arrow keys, Home and End move through tabs. Choosing **Use vocals for lyrics** selects the Lyrics tab and vocal source. On wide screens, candidate transcription and editable project lyrics appear side by side; narrow screens stack them. The Rearrange song tab now saves the direction and creates new accompaniment; see `deploy/arrangement/README.md`.

## Create a cover

Rearrange song → **Cover** generates new singing and instruments guided by the uploaded song. Choose a style, review Project lyrics if available, and click **Create cover**. New projects select this mode by default; existing projects retain Accompaniment until switched. Stem separation is not required. Cover uses the configured ACE-Step model, not Suno, and exact melody/words are not guaranteed. Deploy the updated arrangement nodes first; see [cover engine setup](arrangement/README.md). Both modes provide song and instrumental MP3/FLAC downloads.

### Choose a cover voice

In Cover voice, select an AI voice style or a saved reference. Choose Original song language and review or paste the current song lyrics before replacing the voice. Use extracted lyrics also copies the transcript language; change it manually if detection is wrong. The selected language and unchanged supplied words guide every generated section, independently of the reference sample language. Eight generic AI styles describe range/tone/delivery and guide the model; they do not select a fixed singer identity. To add your own reference, open Add a reference voice, name a clean solo singing clip (3–60 seconds, up to 25 MB), confirm permission and upload. Preview it, then create a new cover. Saved voices are shared with Create audio, and the selection persists with the project. Accompaniment mode keeps the existing recording and hides these controls. References guide tone rather than guaranteeing an exact clone; Subtle can retain the original singer. Melody, harmony and vocal fidelity still require listening review.

## Create an accompaniment arrangement

After uploading the song and separating vocals, open **Rearrange song**, describe the accompaniment, choose Subtle/Balanced/Bold and click **Create arrangement**. This saves project edits first and starts a durable owner-scoped job in `audio_remix_arrangements`. Full-length uploaded stems can be used instead of separation outputs. Saved separation results for the current source are usable directly; clicking the stem reuse buttons is optional. The selected original vocal performance is mixed with ACE-Step-generated accompaniment, not resung. The written lyric editor does not replace words in that recording. Vocal/music dB levels are saved with the project. Existing uploads and stems remain unchanged. Downloads provide both the mixed song and new backing.

Processing continues after closing the page; exact request IDs prevent blind retries and latest status is restored on reopening. The brief/settings/selected stem files are snapshotted per job, so later brief edits cannot change an already queued arrangement. Pending/running jobs block track replacement and project deletion. New separation stems record the source file they belong to, preventing accidental reuse after replacing that song. Outputs are private and decoded duration must match before the app marks them ready. App data and the new job table must be backed up together.

## Additional lyric transcription models

The Lyrics tab retains **Whisper Medium** as its initial model and adds **VietLyrics Large v2** and **Qwen3-ASR 1.7B**. A user's choice is remembered in browser storage per account. The selected model is snapshotted into the durable transcription row; old rows and clients without a model parameter keep `whisper-medium`. Reusing a request ID with a different model is rejected. There is no automatic fallback to a different model/provider.

VietLyrics is the `kelvinbksoh/whisper-large-v2-vietnamese-lyrics-transcription` checkpoint, specialized for Vietnamese songs. It accepts Auto/Vietnamese; Auto is normalized to Vietnamese. The UI selects and locks Vietnamese for this model. Try the original mixture and compare a vocal stem as needed. It uses segment timestamps from the Whisper pipeline.

Qwen3-ASR uses `Qwen/Qwen3-ASR-1.7B`. It supports the app's listed languages including Vietnamese. The official optional forced aligner does not list Vietnamese support, so this integration does not download or use it. Qwen results contain actual input-window bounds (up to 30 seconds), clearly labeled approximate window timing in the UI. They are not presented as word timestamps. The final sub-half-second input can be padded with silence for model input; reported bounds remain on the original recording.

Both additional models run on the AI-server GPU in a separate `C:\Photokia-ASR\.venv`, reusing the installed GPU torch packages through a .pth path. `deploy/transcription/extra-requirements.txt` pins the additional runtime; ComfyUI's packages and the existing CPU Whisper environment remain unchanged. The node releases cached GPU models before an additional ASR worker runs; all jobs stay in the ComfyUI queue. No global interrupt is used. Model weights must be cached under `C:\Photokia-ASR\models\<model ID>`; `PHOTOKIA_ASR_ROOT` overrides this path. Runtime inference is offline/local-only. The two checkpoints total roughly 8 GB on disk.

Run `deploy/transcription/install-extra-models.ps1` on the AI machine, install the updated `comfy_node.py` in the existing transcription custom-node directory, then restart ComfyUI only when idle. App startup adds the model column to an existing `audio_remix_transcriptions` table. The additional model selector does not change existing editable lyrics, automatically remove repeated chorus lines, or invent missing lyrics. All candidates still require explicit review and application.

The two additional checkpoints and isolated runtime have been installed on 10.0.0.20; all safetensors weights were verified against the published repository SHA-256 values. The updated ComfyUI node advertises a model only when its checkpoint files are present. A live 60-second excerpt of the user-uploaded Vietnamese song was transcribed with all three options: current Whisper emitted one of the reported promotional segments, while VietLyrics and Qwen3-ASR did not on that excerpt. This is a smoke comparison, not a ground-truth WER benchmark or a guarantee of hallucination-free output.

Full-length validation also completed for both additional models on the uploaded 390-second Vietnamese song. Neither result contained the reported subscription/channel phrases in these runs. This is not a manual lyric-accuracy evaluation; candidates still need review for incorrect or omitted words. ComfyUI retains transformers 4.57.3 and torch 2.9.1+cu130; the new venv uses transformers 4.57.6 with the shared torch runtime. The original faster-whisper 1.2.1 / PyAV 15.1.0 environment was checked unchanged.

## Arrangement prompt templates

The Rearrange song tab includes **Start with a style**, with Classical, Pop, Ballad, Acoustic, Jazz, Rock, Electronic, Vietnamese bolero, Cinematic and Lo-fi starting prompts. Selecting a style immediately fills the editable arrangement direction and shows a plain-language description; there is no separate Use template button. It does not start generation or alter vocal/music levels. Custom text requires an in-app replacement confirmation. **Undo template** restores the preceding direction; edits made after a template are protected by an in-app confirmation before undoing. The resulting prompt is saved as the ordinary project brief; no extra preset record or external AI request is created. The matching style is recognized on reopening an unedited template brief.

The same ten styles are shared with **Create audio → Song → Start with a style** through `public/music-templates.js`. Song prompts describe a new vocal song; arrangement prompts keep their existing-song/backing instructions. The Song picker leaves lyrics and voice settings unchanged, supports preview and undo, protects custom descriptions with themed in-app confirmation, and saves the prompt in the existing draft. No generation starts until the user explicitly chooses Create song. The picker is hidden for Instrumental, Sound effect and Ambience.

## Replacing an uploaded song

Choose the new file under Original song, confirm ownership/permission, then click Replace track. The selected filename, upload progress, success and validation errors appear directly beside the track controls. Missing permission focuses the confirmation checkbox. While a cover, separation or lyrics job is active, the button says Wait for processing and explains why replacement is unavailable. Successful replacements receive a new versioned playback URL so the player loads the new recording, including when filenames match. Failed uploads leave the current saved recording and selected replacement intact for retry. Replacing audio only saves the brief first when it has unsaved changes or the project is new.

`node scripts/test-remix-replace-ui.cjs` checks replacement, inline permission/errors, refreshed audio, reload persistence and active-job feedback. Set `REMIX_UI_ORIGIN=https://creative.photokia.com` to check the deployed UI with mocked account/upload APIs; this does not replace real user songs.

The Rearrange song panel presents fixed preservation behavior as **Song guidance**, with plain text for melody/structure and words. It no longer shows disabled preservation checkboxes. Cover explains that source audio and supplied lyrics guide a new performance and that results can vary; Accompaniment explains that the existing vocal performance and words are reused.

## Vietnamese cover diction and lyric timing

Version 8 keeps extracted phrases attached to their source audio times, normalizes Vietnamese diacritics without removing them, and avoids two-second blends of independently generated vocals. Use extracted lyrics to populate Project lyrics, review accents/words and keep phrase line breaks when correcting them. Matching transcripts must belong to the current source; unrelated words or old-song transcripts are not used as timing references. The Cover panel reports whether a version uses phrase times, approximate transcript-window times, or estimated manual-line placement. Long single-paragraph lyrics need extraction or phrase line breaks first. All covers now require saved project lyrics and an explicit language, including Automatic voice. These changes address verified timing defects; they do not guarantee correct Vietnamese pronunciation from the vocal model.

## Downloaded songs as source audio

The Source audio panel lists completed tracks from the account's existing Downloaded
songs library, including playlist entries. Search matches title, artist and album.
Choose a track, confirm permission to adapt it, then select **Use as source audio**.
A new project can take its name from the song; existing projects replace only their
source track. The original download remains intact. Audio is copied server-side,
so later deleting a download does not remove the project's copy.

`POST /api/audio/remixes/:id/source/downloaded` accepts
`{job_id, index, consent: true}`. Existing authentication and owner checks apply to
both the remix project and completed download. Imports reuse the normal audio
signature, FFprobe, 100 MB/10-minute and active-processing validation. Failed imports
preserve the previous source. No extraction, conversion or AI generation is started.
The catalog reuses `GET /api/youtube-audio/playlists/tracks`.

Checks: `node --test tests/remixDownloadedAudio.test.js tests/remixWorkspace.test.js
tests/remixWorkspaceIsolation.test.js`, `node scripts/test-remix-downloaded-ui.cjs`,
and the existing replacement/full Remix browser checks. Set `REMIX_UI_ORIGIN` to
the deployed origin for public-asset checks with mocked account/media APIs.

## Karaoke video

Song workspace now includes Karaoke video (`#karaoke`). Use the current song's separated instrumental and editable timestamped lyrics to export a 16:9 720p/1080p video at 6 or 12 fps, with embedded text and original-vocal on/off preview. Downloads include vocals-off, vocals-on, switchable-audio MP4s and timed SRT lyrics. See [karaoke setup and behavior](karaoke.md).

Karaoke now displays only one short lyric sentence/phrase at a time. Paragraph transcripts are split automatically; times within each paragraph are estimated and editable. The upcoming-paragraph preview is removed. Re-export older videos to apply the new presentation.
