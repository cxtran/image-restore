"""Isolate existing uploaded vocals with ViperX BS-RoFormer; no synthesis."""
import argparse
import json
import math
import os
from pathlib import Path
import threading

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

MODEL = 'model_bs_roformer_ep_317_sdr_12.9755.ckpt'


def aligned_mix(wave, rate, output_rate, frames):
    if rate != output_rate:
        divisor = math.gcd(rate, output_rate)
        wave = resample_poly(wave, output_rate // divisor, rate // divisor, axis=0)
    if abs(len(wave) - frames) > 2048:
        raise ValueError('The separated vocals do not match the source timeline.')
    return wave


def run(source, output, model_dir):
    from audio_separator.separator import Separator
    wave, rate = sf.read(source, dtype='float32', always_2d=True)
    if not 0 < len(wave) / rate <= 605 or wave.shape[1] not in (1, 2) or not np.isfinite(wave).all():
        raise ValueError('Provide finite mono or stereo audio up to 10 minutes.')
    root = Path(model_dir)
    if not all((root / name).is_file() for name in (MODEL, MODEL.replace('.ckpt', '.yaml'))):
        raise RuntimeError('Install the BS-RoFormer checkpoint before separating.')
    print(json.dumps({'progress': 10}), flush=True)
    separator = Separator(
        model_file_dir=str(root), output_dir=str(output), output_format='WAV',
        output_single_stem='Vocals', normalization_threshold=1.0,
        amplification_threshold=0.0, sample_rate=44100, use_soundfile=True,
        use_autocast=True,
        mdxc_params={'segment_size': 256, 'override_model_segment_size': False,
                     'batch_size': 1, 'overlap': 8, 'pitch_shift': 0},
    )
    separator.load_model(MODEL)
    files = separator.separate(str(source), custom_output_names={'Vocals': 'isolated-vocals'})
    if len(files) != 1:
        raise RuntimeError('The model did not return exactly one vocal stem.')
    vocal_path = Path(output) / files[0]
    vocals, output_rate = sf.read(vocal_path, dtype='float32', always_2d=True)
    if not np.isfinite(vocals).all():
        raise RuntimeError('The model returned invalid samples.')
    mix = aligned_mix(wave, rate, output_rate, len(vocals))
    vocals = np.pad(vocals[:len(mix)], ((0, max(0, len(mix) - len(vocals))), (0, 0)))
    if mix.shape[1] == 1 and vocals.shape[1] == 2:
        mix = np.repeat(mix, 2, axis=1)
    if mix.shape != vocals.shape:
        raise RuntimeError('The model changed the channel layout.')
    backing = mix - vocals
    # Preserve relative gain and the full timeline, including quiet intros.
    scale = max(1.0, float(np.abs(vocals).max()), float(np.abs(backing).max()))
    for name, audio in [('vocals', vocals), ('instrumental', backing)]:
        sf.write(Path(output) / (name + '.wav'), audio / scale, output_rate, subtype='FLOAT')
    print(json.dumps({'progress': 95}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--audio', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    watchdog = threading.Timer(3600, lambda: os._exit(124))
    watchdog.daemon = True
    watchdog.start()
    try:
        run(args.audio, args.output, Path(__file__).parent / 'models')
    finally:
        watchdog.cancel()
