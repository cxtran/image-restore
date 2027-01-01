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
