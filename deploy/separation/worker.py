"""Separate existing uploaded audio. This worker does not synthesize music."""
import argparse
import json
import os
import threading
import numpy as np
import soundfile as sf
import torch
from demucs.pretrained import get_model
from demucs.apply import apply_model
from demucs.audio import convert_audio

parser = argparse.ArgumentParser()
parser.add_argument('--audio', required=True)
parser.add_argument('--output', required=True)
args = parser.parse_args()
watchdog = threading.Timer(1800, lambda: os._exit(124))
watchdog.daemon = True
watchdog.start()
torch.set_num_threads(4)
wave, rate = sf.read(args.audio, dtype='float32', always_2d=True)
if not 0 < len(wave) / rate <= 605:
    raise ValueError('Audio must be at most 10 minutes.')
model = get_model('htdemucs')
device = 'cuda' if torch.cuda.is_available() else 'cpu'
model.to(device).eval()
mix = convert_audio(torch.from_numpy(wave.T.copy()), rate, model.samplerate, model.audio_channels)
reference = mix.mean(0)
mean, std = reference.mean(), reference.std().clamp_min(1e-6)
print(json.dumps({'progress': 10}), flush=True)
with torch.inference_mode():
    stems = apply_model(model, ((mix - mean) / std)[None], device=device,
                        shifts=1, split=True, overlap=0.25, segment=7.8, progress=False)[0]
    vocals = (stems[model.sources.index('vocals')].cpu() * std + mean)
    # Subtract only the isolated vocal estimate from the original mix.
    backing = mix - vocals
    scale = max(1.0, float(vocals.abs().max()), float(backing.abs().max()))
    for name, audio in [('vocals', vocals), ('instrumental', backing)]:
        sf.write(os.path.join(args.output, name + '.wav'), (audio / scale).T.numpy(), model.samplerate, subtype='FLOAT')
print(json.dumps({'progress': 95}), flush=True)
watchdog.cancel()
