# Create Audio features in Covers & arrangement

The source-based workspace now shares these controls with Create Audio:

- All 23 style presets and an editable Custom style.
- Separate Musical style and Content & arrangement direction fields. Changing
  presets or undoing a style does not overwrite the content or project lyrics.
- The same 28-instrument catalog, with Follow style or up to eight custom choices.
  Custom choices take priority over conflicting instrument names in the style.
- Separate saved style/content/instrument metadata in project configuration and
  generation snapshots; the combined model brief is constructed on the server.
- Elapsed time since submission, retained on reload, and last AI queue confirmation
  with a warning after 30 seconds without confirmation. Refresh status reconnects
  without submitting another job. Progress still uses the existing real tracker.
- Consistent Mandarin Chinese labeling in the original-language list.

Duration, tempo and key follow the uploaded source rather than Create Audio's
new-song suggestions. Harmony metadata continues to be estimated per source
window; no transpose, retiming, lyric rewriting or automatic lyric shortening
was added. Cover mode uses reviewed original-language lyrics. Accompaniment mode
retains the original vocal recording. Source length is displayed in the form.
Selecting bolero does not force a new tempo on a cover.

Old mixed directions remain intact as Content with an explanatory notice. Exact
legacy preset descriptions can be recognized and moved into Musical style.
No existing project, media, job, or database schema is rewritten on deployment.
Save project retains the new fields; existing job snapshots remain independent
of later project edits. Ambiguous old text is not automatically guessed apart.

Validation: project save/reload, custom styles, preset/undo content preservation,
instrument persistence and validation, source/lyric preservation, per-window
workflow conditioning, duplicate-request handling, elapsed-time reload recovery,
stale confirmation warnings, completion cleanup, mobile layout, source replacement,
transcript reset races and the shared automatic-karaoke flow. Browser tests use
mocked processing; no music was generated for these checks. Instrument and style
adherence still depend on the installed model; no listening comparison was made.

## Save separated vocals as a reference

Under Separate vocals, a completed current-source vocal result offers **Save as
voice reference**. The dialog accepts a name, start time and 3–60 second length,
previews that interval, and requires explicit permission to use the voice.
Saving copies the selected vocal excerpt into the existing account-scoped voice
library, selects it for a future cover, and makes it available in Create Audio.
Save project retains the selected reference for the cover project.

The endpoint checks project/job ownership, completion, source freshness and the
server-generated vocal filename. It accepts no client file path. FFprobe checks
the real stem duration; FFmpeg extracts the requested interval, then the existing
voice-library validation/conversion and 20-sample quota apply. Temporary files
are removed on success/failure. Source audio, separated outputs and lyrics remain
unchanged. The independent voice-library copy survives project deletion and can
be removed through the existing voice library controls.

Validation includes cross-account rejection, stale/unfinished separation rejection,
permission, time bounds, quota/cleanup, source byte preservation, real FFmpeg
excerpt duration using a silent fixture, and browser save/retry/mobile checks.
Separation artifacts and mixed singers can reduce reference quality. This guides
vocal timbre; it does not guarantee an exact voice clone.

## Explicit change scope

The Cover panel offers three scopes, saved as `arrangement.mode`:

- **Voice only** (`voice-only`): newly performed vocals are separated from the model output and mixed with the current matching instrumental. The original instrumental input goes directly to the backing exports, including FLAC; the model-generated backing is discarded. Requires a chosen AI voice style or owned reference, reviewed lyrics/language, and a matching instrumental (uploaded or from current-source separation). Arrangement prompts and strength are not applied. Vocal phrasing, diction, separation quality and singer similarity can vary; this is not a dedicated voice-conversion model or exact voice clone.
- **Arrangement only** (`accompaniment`): the existing workflow retains the original vocal recording and generates accompaniment. Voice choices do not apply.
- **Voice + arrangement** (`cover`): the existing workflow recreates both parts using the source and reviewed lyrics as guidance.

Existing project modes and job snapshots retain their meaning. Voice-only jobs use workflow version 9 and existing installed nodes; other new jobs stay on version 8. No database migration or AI service restart is required. Input ownership/freshness, idempotency, engine availability, output duration and private downloads keep their existing checks. Hidden arrangement settings remain saved for switching back.

Validation uses mocked processing and graph inspection, including retained-instrumental links, stale/missing input rejection, explicit voice requirements, reload persistence and desktop/mobile controls. The live schema checker checks all three scopes without submitting a generation job. No music was generated or listening assessment performed for this change.

## Arrangement job recovery

Before enforcing the per-account active-job limit, queued jobs are reconciled with remote history and the queue. Completed output is saved; missing jobs expire under the existing grace period. Network outages do not clear possibly active jobs, and remote jobs are never resubmitted or interrupted during reconciliation. Status prioritizes an active job over newer terminal rows.

An active-job conflict returns its owner-scoped progress and project identity. The UI reconnects to progress in the current project, or offers **View active version** for another project. Completed-audio downloads report a **Saving completed audio** phase; status polling returns promptly while saving continues. Valid saved output files are reused after a retry/restart instead of downloading everything again. Invalid headers or duration are not reused.

Regression coverage includes stale/completed blockers, outage safety, no duplicate submission, active-job metadata, cross-project navigation, saving progress and validated-download reuse. No inference was submitted for these checks.

## Measured progress by stage

Cover percentages are scoped to the current generation section or download file, not overall elapsed time. Sampling uses reported sampler step counts; downloads use bytes received divided by the response's reported file length. File number/count and received/total MB are shown alongside transfer progress. If the file length is unavailable, only bytes received are shown.

Preparing models, rendering, separation, mixing, mastering, export and validation are indeterminate when their nodes report no measurable progress. Starting an export no longer assigns 98%. The shared activity panel labels scoped percentages (this section / this file), and a finished file does not imply the whole cover is ready. Ready is reported only after all expected files pass validation and the completed database state is saved. Reconnection without live sampler updates shows an activity indicator rather than a fabricated percentage.

Checks include step counts, duplicate/late node events, unknown file lengths, byte progress, validation without percentages, retained job recovery and browser rendering in both the Cover panel and shared activity monitor. No audio inference was submitted for this change.
