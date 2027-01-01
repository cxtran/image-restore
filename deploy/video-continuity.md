# Long-video section continuity

Create Video workflow version 5 aligns continuation conditioning with the
crossfade timeline. New jobs use this version; stored older jobs retain their
previous continuation convention so completed sections are not reinterpreted.

The previous continuation used the final decoded frame of section A, then
dropped the repeated reference frame from section B and blended B over A's
last four frames. The start of B therefore described a later motion instant
than the outgoing frames it was blended with. This could introduce a short
speed jump, double image or twitch at every section boundary.

For a section planned to contain N frames and overlap O frames, the new
reference is frame `N - O - 1` (zero-based). After dropping B's reference frame,
B frame 1 aligns with A frame `N - O`, the start of the blend. The anchor is
based on the planned section length rather than the decoded file's final
frame, because some models may return surplus frames that assembly trims.
The prompt identifies the supplied image as an overlap-boundary frame.

No new model, dependency or GPU setting is introduced. The existing overlap,
frame budgets, silent output, aspect fitting, private storage, retries and
cancellation behavior are retained. Single-section clips are unaffected.
Completed videos are not rewritten; use a new generation to apply the fix.

Validation includes a real FFmpeg three-section moving-marker comparison.
The old final-frame anchor reproduced a maximum boundary speed deviation of
2.164 pixels/frame; overlap-aligned sections measured below 0.001 pixels/frame
for that synthetic fixture. Tests also verify exact output dimensions, frame
count/rate/duration, anchor extraction, surplus decoded frames, version-four
compatibility, restart/retry behavior and real encoder cancellation.

This is a stitching/temporal-alignment fix, not a guarantee that independent
image-to-video generations will have identical motion, framing or lighting.
No full GPU-generated long-video comparison was performed. If a new version-5
render still shakes, inspect that actual clip before adding stabilization or
changing generation models/conditioning.
