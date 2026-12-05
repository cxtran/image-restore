# Restoration editor migration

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
- Presets, comparison, full-resolution viewing, progress, history and history
  restoration are included.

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
restoration history/session data in separate named volumes. Do not remove these
volumes during an update.

Run `npm test`. Before deployment, exercise preview and full save with a test
image, review/save a generative final, reopen history and restore an earlier
version. Verify that the original and previous library versions remain available.
The AI final must be reviewed before applying; reconstruction can alter detail.
