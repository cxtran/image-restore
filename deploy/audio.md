# Music & Sound

Open **Music & Sound** in the workspace navigation (`/audio.html`). The user has selected these local models on the AI server:

* **ACE-Step 1.5 Turbo**: songs with user-provided or AI-assisted original lyrics, and instrumental music. Duration 10–180 seconds, one track per request. Uses the official split-model workflow, Qwen 0.6B/1.7B audio text encoders, ACE audio VAE, 8 Euler/simple steps and CFG 1.
* **Stable Audio Open 1.0**: sound effects and ambience, 1–47 seconds. Uses its installed checkpoint and T5-base text encoder. It is not offered for songs or realistic vocals.

The model selector is automatic based on the four creation modes. Live inventory checks require all graph nodes and checkpoint dependencies; missing models disable the corresponding creation mode. No models are downloaded or installed by this application.

Generation uses `AUDIO_COMFYUI_URL` if set, otherwise the existing `COMFYUI_URL` remote ComfyUI endpoint. Production's existing ComfyUI endpoint reaches the AI machine at 10.0.0.20; no inference runs on the app host. Do not expose a new unauthenticated port to enable this feature. **Write lyrics** uses ComfyUI’s installed Qwen 3.5 4B text checkpoint (`qwen3.5_4b_bf16.safetensors`) with TextGenerate and PreviewAny. It does not require Ollama. Lyrics are editable and can be reverted; generation failure leaves the current lyrics untouched.

The app creates `audio_generations` on startup. MP3 files are downloaded to `data/generated-audio`, inside the existing persistent `restoration_data` Docker volume. Back up that directory along with the database. Uploaded legacy slideshow music remains available.

If **Write lyrics** returns unavailable, check the ComfyUI queue, the Qwen 3.5 4B checkpoint and its TextGenerate/PreviewAny nodes. Requests wait for up to 80 seconds and never interrupt another job.

Jobs continue through a background worker after the browser closes. Requests have persistent idempotency keys, reserve an exact ComfyUI prompt ID before submission, and reconcile uncertain submissions without submitting again. A request that cannot be recovered becomes a visible failed track. Each user has at most one active audio request and 20 starts per hour. These are audio-specific limits; ComfyUI's existing queue also coordinates image/video work. The worker does not interrupt, restart, or cancel another job. Only saved and failed items can be deleted.

Files and metadata are private by default. **Use in a slideshow** (or selecting a generated track in the slideshow builder) explicitly creates an unguessable public playback link so the existing login-free slideshow player can hear it. Anyone with that link can play the audio. The builder retains `audio_id` so identically named tracks are distinct. Deleting the track removes the local file and invalidates that playback link; the delete dialog explains its effect on slideshows. Generated files are MP3 at 320 kbps, with byte-range seeking and downloads.

Validation:

Voice references: Song mode can save up to 20 account-owned samples (3–60 seconds, 25 MB maximum). WAV, MP3, M4A, OGG and FLAC are decoded with the existing FFmpeg installation and normalized to stereo 48 kHz WAV under persistent `data/voice-references`. Startup creates `audio_voice_references`; back it up along with these files. Upload requires permission confirmation. Preview/list/remove endpoints require ownership. Removal is blocked while an active song uses the sample. Songs keep the selected reference ID for reuse; removing a sample leaves existing generated songs untouched.

On explicit song creation the app copies the selected sample to ComfyUI's input directory under a random job-specific filename, then uses LoadAudio → VAEEncodeAudio → ReferenceTimbreAudio to condition ACE-Step 1.5, with audio-code generation disabled as recommended by the installed node. This guides timbre, not guaranteed voice cloning. The configured ComfyUI server can retain its input copies; removing a sample from the app does not remove those copies. Keep that server restricted to trusted users. No other saved recording is used automatically.

```
npm test
node scripts/test-audio-ui.cjs
node scripts/test-workspace-ui.cjs
node scripts/test-slideshow-links.cjs
```

Model references: [official ACE-Step split workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/audio_ace_step_1_5_split.json), [ACE-Step 1.5](https://github.com/ACE-Music/ACE-Step-1.5), [Stable Audio Open 1.0 model card and license](https://huggingface.co/stabilityai/stable-audio-open-1.0). Model license terms apply to production use; installed weights alone are not a license check.
