# Restoration editor migration

The separate Restoration history UI, endpoints and duplicate archive writes have
been retired. The library original, saved image versions, per-version generation
recipes and temporary session recovery remain available. Existing legacy archive
files are left untouched. The `data/restoration-history` directory name remains
in use for session and timing files so existing sessions continue to recover.

**Save enhanced image** now prepares the selected preview at the saved size and
commits it in one action. The image is still finalized and validated before
saving, and the per-version generation recipe is recorded. **Keep preview as
final** instead saves the exact preview with **Save preview image**.

Final saves now retain a per-version generation recipe in `image_versions.operations_json`:
validated settings, user and negative prompts, actual seed, source filename and
SHA-256, model workflow and effective prompt, selected variation, final dimensions
and finishing method. The record is durable beyond browser/session cleanup and
requires no database migration. Owner-only
`GET /api/images/:id/restore/versions/:versionNum/settings` loads the record.
Submitting `saved_version` revalidates ownership and the source checksum, restores
the saved parameters server-side, and reuses the recorded effective prompt.
Changed source bytes are rejected rather than silently reproducing against a new
image. The original source or its saved library version must remain available.

In Image Enhancement, expand **Saved image settings**, choose a version and
**Load settings**, then **Restore Photo**. The library overflow menu also offers
**Reload saved settings**. Changes to a loaded setting switch back to normal
editable generation. Seed is exposed under Photo details (blank means random).
Old versions can reuse the settings they already recorded; an effective workflow
cannot be reconstructed retroactively when it was never saved. Matching pixels
also depends on unchanged model weights, runtime and inference behavior.

Generative AI Output settings now include **Allow pose and composition changes**
and **Output aspect ratio**. Keep the default original ratio with composition
changes off for faithful restoration. Enable changes for intentional pose edits,
or choose a portrait, square or landscape ratio to allow reframing automatically.
The Enhanced frame updates immediately when the ratio changes, before generation.
The enhancement form now uses Generative AI only. Standard method selection,
Action, Standard adjustments and the Standard input handoff are hidden. If the
AI service is unavailable the form disables generation instead of falling back
to Standard. Standard API endpoints remain available for existing integrations.
The source is fitted without stretching into the generation canvas; generated
output keeps its new frame through preview and saving. Qwen's composition check
and source-position color matching are skipped for intentional reframing.
People, selected-area corrections and Color Only support reframing. Source
rectangles are mapped through the centered reference padding into the AI canvas.
With pose or framing changes, selections identify source subjects for the AI to
follow; the result may change outside those selections. Source-pixel mask
compositing and luminance locking are used only with composition changes off.
Presets and recovered sessions retain both settings. Existing API callers retain
the original-frame behavior unless they opt in with `ai_allow_composition` or
`ai_aspect_ratio`.

The Image Restore Studio Enhance button now opens the complete Lotus Memories
restoration editor. This migration copies tools and workflow only; Lotus photos,
accounts and historical records are not imported or changed.

- Standard restoration includes automatic correction, colorization, face strength,
  sharpening, contrast, saturation, brightness, denoise, shadows/highlights,
  deblurring, painted damage masks and suggested scratch masks, resizing, output
  formats and optional stage downloads.
- Generative restoration supports the existing ComfyUI models, instructions,
  quality settings, multiple candidate previews, standard-cleanup input, final
  review, exact-preview saving, cancellation and session recovery. The controls
  appear only while the configured ComfyUI service is reachable.
- Presets, comparison, full-resolution viewing, progress and saved library
  versions are included.

The authenticated endpoints live under `/api/images/:id/restore`. Ownership is
checked against `images.user_id`. A save locks the image record, checks that its
source has not changed, inserts a numbered `image_versions` row and updates the
current path in one database transaction. The original path and saved versions
remain intact. No schema change is required.

Opening Enhance defaults to the uploaded `original_path`. The source-version
dropdown in the Original panel can instead select any saved version belonging to
that image. Switching sources discards the previous preview and damage mask.
A change to the original or current version invalidates pending previews to
prevent stale saves. Explicitly choosing
a Standard preview as Generative AI input remains supported within the editor.

Set `ESRGAN_URL` to the existing Standard restoration API and `COMFYUI_URL` to the
existing ComfyUI service. The Docker configuration persists uploads and
restoration session data in separate named volumes. Do not remove these
volumes during an update.

Run `npm test`. Before deployment, exercise preview and full save with a test
image, save a generative final, reopen a saved version and reload its generation
settings. Verify that the original and previous library versions remain available.
The AI final must be reviewed before applying; reconstruction can alter detail.

## Latest AI Enhance updates (2026-12-14)

Migrated from Lotus Memories through commit 916be4d. Both models now offer
As original, Black & white and Color output; Color rebuilds faded/discolored
photos. Qwen finishing preserves source chroma in As original, protects dark
hair, corrects measured warm casts and offers optional warmth. Wrinkle
reduction defaults on with model-specific skin texture instructions.

Custom photo details supply confirmed gender, age in the photo, birthplace
and appearance. Image Restore has no memorial profile; its source-photo
default sends no biographical assumptions. Person-specific rectangles and
selected-region editing remain supported. Presets and recovered sessions
include the new settings. Existing API callers without an output-color choice
retain action-based colorization behavior.

Qwen High quality restores on the native Standard diffusion canvas and
uses RealESRGAN_x2.pth before downloading the selected output size. Final
upscaling preserves approved preview colors. The configured ComfyUI must
have this existing model available. No database migration or dependency is
required. Restart the app with frontend and backend deployed together.

Manual review: exercise all three output colors on a faded color photo and
a monochrome scan with both models; compare skin/hair, toggle wrinkle
reduction, try Qwen warmth and High quality, save/load a preset, and resume
a session. Check custom details, person rectangles and region edits. Review
and save a final, then verify original and previous versions in the library.
