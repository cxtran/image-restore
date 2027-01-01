# Music & Sound

Open **Music & Sound** in the workspace navigation (`/audio.html`). The user has selected these local models on the AI server:

* **ACE-Step 1.5 Turbo**: songs with user-provided or AI-assisted original lyrics, and instrumental music. Duration 10–600 seconds, one track per request. Uses the official split-model workflow, Qwen 0.6B/1.7B audio text encoders, ACE audio VAE, 8 Euler/simple steps and CFG 1.

Songs also offer **Auto length · fit lyrics**. It estimates duration from the
lyrics, language and tempo, allowing room for phrasing, breathing and instrumental
sections. Bracketed section labels are excluded; explicit section multipliers
such as `[Chorus x2]` are counted. Repeat the chorus text where it should be sung;
the estimator does not expand a bare `[Repeat chorus]` reference. Estimates above
600 seconds block submission rather than silently shortening the song. The server
recalculates the estimate, and auto mode is retained when saving or reusing a song.
Before lyrics exist, Write lyrics uses the manual duration as its initial target.
Auto length guides timing and asks the model to perform every line; it cannot
guarantee the model will sing every word. Review the resulting audio.

**Musical style** and **Song content** are separate fields. Switching presets or
editing the instruments/rhythm never replaces the story/theme or lyrics. Both
fields are stored independently in the existing job configuration, combined only
when sending the generation brief. Lyrics assistance receives both fields too.
Each allows 2,000 characters; legacy single-field API requests remain supported.
Older ambiguous mixed descriptions are preserved intact in Content with a notice
asking the user to move style details manually; they are not guessed apart.

Tempo and musical key default to **Automatic**, using preset starting points,
simple multilingual mood/energy cues, and explicit BPM/key requests in the brief.
These are deterministic suggestions, not analysis of an existing melody or a
claim that one key is required by a theme. Editing the numeric tempo or selecting
a key switches that control to **Manual override**. Manual values survive style
and content changes; selecting Automatic resumes suggestions. The server applies
the same rules, and both values/modes are retained in saved jobs and drafts.
Auto length recalculates when automatic tempo changes. Existing jobs without
mode metadata retain their stored tempo/key as manual values when reused.

Active audio cards show elapsed time since the stored submission timestamp
(falling back to creation time), updated every second without rebuilding audio
players. Reloading the page retains elapsed time. A separate label shows the
last confirmed AI queue state and its age. If confirmation becomes over 30
seconds old, the card warns that status updates are delayed and offers the
existing Refresh control to reconnect. A ticking timer is not a GPU heartbeat
or proof of progress; no completion percentage or automatic stuck-job verdict
is invented. Counters stop when a job finishes or fails and pause while the
page is hidden, catching up when it becomes visible.

For manual song lengths, **Fit generated lyrics to selected song length** is
enabled by default. Write lyrics receives the selected duration, resolved tempo
and language, and requests a proportional line/syllable budget with instrumental
space and breathing room. The returned AI text is checked against that budget;
excess complete lines are removed with a visible notice. If the first line
cannot fit, the request fails with guidance and existing lyrics remain intact.
No user-written lyrics are automatically shortened. The checkbox preference
persists in the draft. Duration/tempo are locked while writing lyrics.

Auto length follows existing lyrics instead, so this fitting checkbox is
disabled in that mode. Switching to manual allows writing for a fixed duration.
Budgets are heuristic and do not guarantee exact sung timing. Native-script
unit counts are approximations, and the text model may return fewer lines than
requested. Live Vietnamese text checks at 70 BPM produced a two-line draft for
30 seconds (estimated 23 seconds including instrumental allowance) and an
eleven-line draft for 120 seconds (estimated 119 seconds). No audio was generated
for these checks. Shortening a generated draft can affect its story; review it.

**Instruments & equipment** offers Follow style (default) or a custom palette
of up to eight of 28 listed instruments. The catalog includes guitars/bass,
keys/strings/synths, wind instruments, drums/percussion and Vietnamese instruments.
Custom selections take priority over conflicting instrument names in the style
brief while preserving its rhythm and mood. They remain separate from Content
and survive preset changes, draft reloads and saved-setting reuse. The backend
validates IDs and the count, stores canonical selections in the job configuration,
and passes the same instrument instructions to lyrics assistance and generation.
Invalid/empty custom selections block submission; Follow style restores automatic
instrument choice. Instrument names are conditioning, not installed soundfont or
hardware selections, and the model may add or omit sounds. No recording device,
microphone, hardware driver or model installation is changed by these controls.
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
