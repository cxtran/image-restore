# Shared prompt assistant

The shared site shell loads `public/prompt-assistant.js`, carrying the same asset-version query as the shell. No additional framework, provider or model download is required. The component calls the existing authenticated `POST /api/generations/rewrite-prompt` endpoint and uses the existing local ComfyUI/Qwen text service.

## Coverage

Assistants are available for video prompts and exclusions, song/instrumental/arrangement descriptions, sound-effect and ambience descriptions, restoration instructions and negative prompts, profile facts and per-photo batch instructions, music-video creative direction, character references and dynamically created scene/character fields. Dynamic karaoke storyboard edits also receive the shared assistant. Existing image-generation and karaoke-direction assistants are retained without adding duplicate controls.

Lyrics, synchronized-lyric JSON, extracted transcripts, names, email messages and read-only material are not prompt inputs and are not rewritten.

The assistant returns a preview. Applying it dispatches the field's normal `input` and `change` events, so existing counters, dirty-state tracking and autosave continue to work. Undo restores the preceding text only if newer edits would not be overwritten. Editing, changing context/project or closing a dialog invalidates pending suggestions. Removed fields are unmounted and pending browser requests are aborted. No generation is submitted automatically by the assistant.

## Field integration

Static app field IDs are mapped centrally. New/dynamic prompt inputs should set:

```html
<textarea data-prompt-context="video" maxlength="2000"></textarea>
<textarea data-prompt-context="character" data-prompt-negative="true" maxlength="2000"></textarea>
```

Supported contexts: `image`, `video`, `restoration`, `character`, `facts`, `storyboard`, `music`, `sound`. `facts` clarifies only user-supplied information; it instructs the model not to infer personal attributes. Music assistance edits descriptive text, not lyrics, melodies or notation. The audio composer chooses music or sound context according to its selected mode. Use `data-prompt-assistant="off"` to explicitly exclude an unrelated input. Read-only inputs are ignored, and disabled inputs disable their assistant controls.

## API compatibility

Existing `{prompt,negative?}` requests retain image-generation behavior and the 2,000-character default limit. Optional `{context,max_length}` enables contextual rewriting and limits from 40 to 4,000 characters. Every response is validated against the requested limit; oversized responses are rejected rather than silently truncated. Unknown contexts/invalid limits return 422. The existing per-user rewrite limit, local-worker busy handling and authentication remain in place. Errors leave the user's original text intact.

Assistant controls and messages support English and Vietnamese. Prompt language and Vietnamese diacritics are preserved in the model instructions.

## Verification

```powershell
node --test tests/promptRewrite.test.js
npm run test:prompt-assistant-ui
npm test
```

Tests cover context-specific instructions, factual/identity preservation instructions, character bounds, malformed model replies, existing API compatibility, cross-page discovery, dynamically created fields, preview/apply/undo, normal persistence events, newer-edit protection, worker failures, disabled fields, localization and mobile layout. Browser integration uses mocked endpoints and submits no generation jobs. Production deployment is separate from these code changes.

Verification on December 30, 2026: all 298 automated tests passed. Shared-assistant, music-video (including UUID fallback), navigation, video, activity indicators, audio and remix browser checks passed. Two live local-Qwen checks also passed: a video prompt returned 506 characters within an 800-character limit, and a factual appearance note returned 121 characters within a 160-character limit. The private test report is ignored at `data/prompt-assistant-smoke.json`.

The tested release was deployed to `https://creative.photokia.com` on December 30, 2026 after isolated real-database staging passed. Public checks confirmed the served assistant/shell assets match the tested files and unauthenticated rewrite requests are rejected. Public browser checks found no JavaScript errors. A prior-image rollback and a private database backup were retained; production media volumes were not moved or replaced.
