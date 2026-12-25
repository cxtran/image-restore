"""Transcribe uploaded audio using the explicitly selected additional ASR model.

No external audio is fetched and no lyrics are creatively completed.
"""
import argparse
import json
import os
from pathlib import Path
import threading

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TRANSFORMERS_OFFLINE'] = '1'
import numpy as np
import soundfile as sf
import torch
from scipy.signal import resample_poly
from math import gcd

LANGUAGES = {'vi':'Vietnamese', 'en':'English', 'es':'Spanish', 'fr':'French', 'de':'German', 'it':'Italian',
             'pt':'Portuguese', 'ja':'Japanese', 'ko':'Korean', 'zh':'Chinese', 'hi':'Hindi', 'ar':'Arabic'}

def transcribe(audio, rate, model_id, language, root):
    if model_id not in ('vietlyrics-large-v2', 'qwen3-asr-1.7b') or language not in ('auto', *LANGUAGES):
        raise ValueError('Choose a supported model and language.')
    if not torch.cuda.is_available():
        raise RuntimeError('The additional ASR models require the configured AI server GPU.')
    seconds = len(audio) / rate
    if not 0 < seconds <= 605 or not np.isfinite(audio).all():
        raise ValueError('Use recordings up to 10 minutes.')
    if rate != 16000:
        divisor = gcd(rate, 16000)
        audio = resample_poly(audio, 16000 // divisor, rate // divisor).astype(np.float32)
    rate = 16000
    checkpoint = str(Path(root) / 'models' / model_id)
    records = []
    print(json.dumps({'progress': 5}), flush=True)
    if model_id == 'vietlyrics-large-v2':
        if language not in ('vi', 'auto'):
            raise ValueError('VietLyrics is specialized for Vietnamese. Choose Vietnamese or another model.')
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
        processor = AutoProcessor.from_pretrained(checkpoint, local_files_only=True)
        model = AutoModelForSpeechSeq2Seq.from_pretrained(checkpoint, dtype=torch.float16, local_files_only=True,
                                                         attn_implementation='sdpa').to('cuda').eval()
        recognizer = pipeline('automatic-speech-recognition', model=model, tokenizer=processor.tokenizer,
                              feature_extractor=processor.feature_extractor, device=0, dtype=torch.float16,
                              chunk_length_s=30, stride_length_s=(5, 5), batch_size=1)
        print(json.dumps({'progress': 15}), flush=True)
        result = recognizer({'raw': audio, 'sampling_rate': rate}, return_timestamps=True,
                            generate_kwargs={'language':'vi', 'task':'transcribe', 'condition_on_prev_tokens':False, 'do_sample':False})
        for item in result.get('chunks', []):
            text = item.get('text', '').strip()
            start, end = item.get('timestamp', (None, None))
            start = max(0, min(seconds, float(start if start is not None else (records[-1]['end'] if records else 0))))
            end = max(start, min(seconds, float(end if end is not None else seconds)))
            if text:
                records.append({'start':round(start,2), 'end':round(end,2), 'text':text, 'review':False})
        if not records and result.get('text', '').strip():
            records.append({'start':0, 'end':round(seconds,2), 'text':result['text'].strip(), 'review':True})
        detected, timing = 'vi', 'segment'
    else:
        from qwen_asr import Qwen3ASRModel
        model = Qwen3ASRModel.from_pretrained(checkpoint, dtype=torch.bfloat16, device_map='cuda:0',
                                             attn_implementation='sdpa', local_files_only=True,
                                             max_inference_batch_size=1, max_new_tokens=512)
        print(json.dumps({'progress': 15}), flush=True)
        detected = language if language != 'auto' else 'unknown'
        # The optional Qwen forced aligner does not support Vietnamese.
        # Report actual input-window ranges, never pretend these are word timings.
        for start in range(0, len(audio), 30 * rate):
            samples = audio[start:start + 30 * rate]
            end = min(seconds, (start + len(samples)) / rate)
            if len(samples) and float(np.max(np.abs(samples))) > 1e-5:
                if len(samples) < rate // 2:
                    samples = np.pad(samples, (0, rate // 2 - len(samples)))
                result = model.transcribe(audio=(samples, rate), language=LANGUAGES.get(language), return_time_stamps=False)[0]
                text = result.text.strip()
                if text:
                    records.append({'start':round(start/rate,2), 'end':round(end,2), 'text':text, 'review':True})
                    if detected == 'unknown':
                        detected = next((code for code, name in LANGUAGES.items() if name.lower() == result.language.lower()), 'unknown')
            print(json.dumps({'progress': min(95, 15 + round(80 * end / seconds))}), flush=True)
        timing = 'chunk'
    lyrics = '\n'.join(record['text'] for record in records)
    if len(lyrics) > 30000 or len(records) > 1200:
        raise ValueError('Transcript exceeds workspace limits.')
    return {'lyrics':lyrics, 'segments':records, 'language':detected, 'duration':round(seconds,2), 'model':model_id, 'timing':timing}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--audio', required=True)
    parser.add_argument('--language', default='auto', choices=['auto', *LANGUAGES])
    parser.add_argument('--model', required=True, choices=['vietlyrics-large-v2', 'qwen3-asr-1.7b'])
    args = parser.parse_args()
    watchdog = threading.Timer(1800, lambda: os._exit(124))
    watchdog.daemon = True
    watchdog.start()
    torch.set_num_threads(6)
    wave, rate = sf.read(args.audio, dtype='float32', always_2d=True)
    result = transcribe(wave.mean(axis=1), rate, args.model, args.language, os.environ.get('PHOTOKIA_ASR_ROOT', r'C:\Photokia-ASR'))
    print(json.dumps({'result':result}, ensure_ascii=False), flush=True)
    watchdog.cancel()
