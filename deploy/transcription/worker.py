"""Transcribe an existing recording; never write or generate song lyrics."""
import argparse
import json
import os
import threading
from faster_whisper import WhisperModel

parser = argparse.ArgumentParser()
parser.add_argument('--audio', required=True)
parser.add_argument('--language', default='auto')
parser.add_argument('--model', choices=['small', 'medium'], default='medium')
args = parser.parse_args()
watchdog = threading.Timer(1800, lambda: os._exit(124))
watchdog.daemon = True
watchdog.start()
model = WhisperModel(args.model, device='cpu', compute_type='int8', cpu_threads=6, num_workers=1, local_files_only=True)
segments, info = model.transcribe(args.audio, language=None if args.language == 'auto' else args.language,
    task='transcribe', beam_size=5, condition_on_previous_text=False, vad_filter=False,
    no_speech_threshold=0.6, log_prob_threshold=-1.0, compression_ratio_threshold=2.4)
lines, records = [], []
for segment in segments:
    text = segment.text.strip()
    if not text:
        continue
    lines.append(text)
    records.append({'start': round(segment.start, 2), 'end': round(segment.end, 2), 'text': text,
                    'review': segment.avg_logprob < -0.7 or segment.no_speech_prob > 0.5})
    if len('\n'.join(lines)) > 30000 or len(records) > 1200:
        raise RuntimeError('Transcript exceeds the workspace text limit.')
    print(json.dumps({'progress': min(95, round(100 * segment.end / max(info.duration, 1)))}), flush=True)
print(json.dumps({'result': {'lyrics': '\n'.join(lines), 'segments': records, 'language': info.language,
                            'duration': round(info.duration, 2)}}, ensure_ascii=False), flush=True)
watchdog.cancel()
