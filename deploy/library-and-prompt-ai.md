# Library and prompt AI update

The app adds `images.is_favorite` and `images.deleted_at` during its existing startup migration. Deploy the code and restart the app after installing dependencies (`npm ci`). Existing photos and versions are preserved.

## Library

- Select up to 100 visible photos for a ZIP download, album move, favorites, sharing, unsharing, or recoverable deletion.
- Sharing publishes each selected photo's **current saved version** to Shared Images, after confirmation.
- Deleted photos remain in **Recently deleted** until the owner restores or permanently deletes them. Moving to Recently deleted unpublishes shared versions. Recovery does not republish them.
- Deletion asks for confirmation only when the selection contains an original uploaded photo. Generated-photo deletion (including batches, selections, and permanent removal from Recently deleted) proceeds immediately. Removing a non-original saved version also proceeds immediately. Permanent deletion still requires an owned, trashed record. ZIP downloads are limited to 128 MB.
- Favorites are saved per photo on the server. Search includes version prompts and model names; additional filters select a model and an inclusive creation-date range.
- In the viewer, **Compare original** opens a before/after slider. Both images share the same zoom and pan position. Different aspect ratios are fitted into the result's frame without distortion.

## Prompt rewriting on the AI machine

Prompt rewriting runs on **10.0.0.20**, never on the app host. The default model is the existing `qwen3.5:9b`. The app sends the complete positive or negative prompt to Ollama and replaces the textarea only after a valid response. Both fields retain their original text for Revert, including across page refreshes. Failures and concurrent user edits never replace the current text.

The configured transport uses SSH to the AI machine's existing localhost-only Ollama API. No firewall opening or local model installation is required. Set the following in the app server's ignored `.env`:

```dotenv
PROMPT_AI_TRANSPORT=ssh
PROMPT_SSH_HOST=10.0.0.20
PROMPT_SSH_PORT=22
PROMPT_SSH_USER=cxtra
PROMPT_SSH_PASSWORD=<server-side secret>
PROMPT_SSH_HOST_KEY=SHA256:<verified-host-fingerprint>
OLLAMA_PROMPT_MODEL=qwen3.5:9b
```

`PROMPT_SSH_KEY_FILE` can replace password authentication. With Docker, use the provided password environment mapping or mount the key read-only and set `PROMPT_SSH_KEY_FILE` to its container path. Never commit passwords, keys, or the app's `.env`. The host fingerprint is checked for every connection.

### Required repair on 10.0.0.20

The existing Ollama 0.40.22 API responds over SSH, and lists `qwen3.5:9b`, but generation fails with **`llama-server binary not found`**. Automatic approval review rejected repairing/installing the remote runtime, so this repair has not been performed.

On the AI machine, repair or update its official Ollama installation (for example through its Windows installer or `winget upgrade --id Ollama.Ollama`), then restart Ollama. Keep its API bound to localhost; SSH forwarding handles access. Verify there:

```powershell
ollama run qwen3.5:9b "Rewrite this image prompt: a blue cup by a window"
```

After that succeeds, the app's configured SSH transport can use it without an API key or per-request service fee. If the app is deployed to another host, copy only the required secret configuration to that server's `.env`.

Alternatively, if a reachable Ollama HTTP API is already managed on the AI machine, set `PROMPT_AI_TRANSPORT=http` and `OLLAMA_URL` to that managed endpoint. No endpoint can be supplied by browser requests.

## Generation queue

Waiting jobs can be cancelled individually. The server checks the owned job and ComfyUI queue before and after removing only that job ID; it never sends a global interrupt. Running jobs are left intact. Failed and cancelled images can be retried with a new request key and seed.

## Validation

```sh
npm test
node scripts/test-library-features.cjs
```

Browser checks use mocked service responses and never alter the real photo library or submit real image-generation jobs. The remote model still needs the repair above before a successful live rewrite can be verified.
