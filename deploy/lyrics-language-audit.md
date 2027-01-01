# Lyrics language audit

Audited January 1, 2027 UTC on the existing ComfyUI text model
`qwen3.5_4b_bf16.safetensors`. No music was generated.

All twelve language selections produced short original lyrics in the requested
language: English, Vietnamese, Spanish, French, German, Italian, Portuguese,
Japanese, Korean, Mandarin Chinese, Hindi and Arabic. Vietnamese included tone
marks. Japanese used kana/kanji, Korean Hangul, Mandarin Chinese characters,
Hindi Devanagari, and Arabic Arabic script. The Automatic option produced English
and is explicitly labeled “Automatic (lyrics in English)”.

The installed `TextEncodeAceStepAudio1.5` node's language options include every
listed code. This confirms compatibility of the language selection with the
audio workflow, not quality of pronunciation or singing.

Lyrics prompts now use full language names and explicit writing systems. The
selected language takes priority over the description's language. A unit test
checks all dropdown options against the backend list and lyrics instructions.
Duration validation covers up to 600 seconds.

This was one short generation per option, not a native-speaker assessment,
translation-quality benchmark, or guarantee against occasional wrong-language
model responses. Review generated lyrics before creating audio; linguistic and
creative quality varies. No automatic language detector is implemented.

Repeat the opt-in live text audit with `node scripts/audit-lyrics-languages.cjs`.
It stops if the AI server is busy or a request fails, and writes its results to
the ignored local `data/lyrics-language-audit.json`. It submits no audio jobs.
