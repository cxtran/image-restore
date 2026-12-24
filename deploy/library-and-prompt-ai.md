# Library and prompt AI update

The app adds `images.is_favorite` and `images.deleted_at` during its existing startup migration. Deploy the code and restart the app after installing dependencies (`npm ci`). Existing photos and versions are preserved.

## Library

- Select up to 100 visible photos for a ZIP download, album move, favorites, sharing, unsharing, or recoverable deletion.
- Sharing publishes each selected photo's **current saved version** to Shared Images, after confirmation.
- Deleted photos remain in **Recently deleted** until the owner restores or permanently deletes them. Moving to Recently deleted unpublishes shared versions. Recovery does not republish them.
- Deletion asks for confirmation only when the selection contains an original uploaded photo. Generated-photo deletion (including batches, selections, and permanent removal from Recently deleted) proceeds immediately. Removing a non-original saved version also proceeds immediately. Permanent deletion still requires an owned, trashed record. ZIP downloads are limited to 128 MB.
- Favorites are saved per photo on the server. Search includes version prompts and model names; additional filters select a model and an inclusive creation-date range.
- In the viewer, **Compare original** opens a before/after slider. Both images share the same zoom and pan position. Different aspect ratios are fitted into the result's frame without distortion.

## Prompt rewriting and lyrics

Positive/negative prompt rewriting and original lyrics use the remote ComfyUI endpoint (`COMFYUI_URL`), Qwen 3.5 4B (`qwen3.5_4b_bf16.safetensors`), TextGenerate and PreviewAny. Ollama and SSH credentials are no longer used by this app. Existing server-side legacy variables can remain unused; no other application or Ollama installation is modified.

Text requests check the existing ComfyUI GPU queue and return a clear busy response when image, music or video work is running or waiting. ComfyUI schedules accepted workflows. Requests have unique IDs, bounded token counts and an 80-second polling deadline; they never globally interrupt other jobs or blindly retry a submission. User text is retained on failure.

## Generation queue

Waiting jobs can be cancelled individually. The server checks the owned job and ComfyUI queue before and after removing only that job ID; it never sends a global interrupt. Running jobs are left intact. Failed and cancelled images can be retried with a new request key and seed.

## Validation

```sh
npm test
node scripts/test-library-features.cjs
```

Browser checks use mocked service responses and never alter the real photo library or submit real image-generation jobs. The remote model still needs the repair above before a successful live rewrite can be verified.
