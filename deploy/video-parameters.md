# Create Video parameters

The Video parameters panel provides camera lens, aperture, lighting, color
palette, camera movement, motion strength, mood, export resolution and export
frame rate. Frame/aspect ratio and Length remain in the main controls. Blank
visual fields and native export settings preserve the previous behavior.
Use example settings fills the supplied romantic example without replacing the
scene prompt or changing the selected model; its duration range uses 10 seconds.

The scene prompt takes priority over form defaults. Supported explicit labels
are resolved on both client and server, for example:

```text
Lens: 85mm; Aperture: f/2.8; Lighting: Cool moonlight;
Palette: teal, silver; Camera movement: Static camera;
Motion strength: Low; Mood: Tense; Aspect ratio: 9:16;
Resolution: 1080p; FPS: 30; Duration: 8 seconds
```

Common unlabelled lens/aperture, motion/lighting and mood phrases are recognized
too. Arbitrary prose remains model-interpreted; explicit labels make technical
overrides unambiguous. Competing visual defaults are omitted when an override
is recognized, and the original scene text is retained. An effective-output
summary identifies prompt overrides. Conflicting/unsupported technical values
fail validation instead of silently changing to another value. For a duration
range, the supported upper endpoint is selected.

Export choices: native, 720p, 1080p, 1440p or 2160p (4K), and native, 12, 16,
24, 25, 30 or 60 FPS. The selected model still generates at its native frame
size and frame rate. Higher output resolution uses Lanczos scaling, not a new
high-resolution AI render. FPS conversion repeats/drops frames; it does not
generate extra motion. Lens/aperture/motion strength are visual instructions,
not physical camera controls or guarantees of optical accuracy.

Sections are joined on the existing native timeline before a single final
scale/FPS conversion, preserving the version-5 overlap fix and avoiding large
per-section 4K crossfade buffers. Frame budgets and continuation images stay
native. Export frame count/rate/dimensions are validated. Export failure becomes
a recoverable failed job, retaining sections rather than retrying automatically
on every poll. The existing 512 MB output limit still applies.

Landscape/portrait/square export sizes follow the selected frame. Match photo
fits within the chosen resolution's bounding box while preserving its ratio.
Raw scene prompt, editable defaults, resolved values and override names are
stored separately. Draft reload and Use settings restore the original defaults
and raw prompt; history shows actual export settings and native generation size.
Existing renders and jobs without parameter metadata remain supported.

Validation covers priority per field, technical conflicts/bounds, persistence,
reuse, mobile layout, native generation versus output metadata, and real FFmpeg
exports at 1080p/24 FPS and 12/25/30/60 FPS with exact duration/frame count.
The synthetic multi-section continuity and cancellation tests also pass.
No GPU-generated sample or 4K performance benchmark was run for this feature.
