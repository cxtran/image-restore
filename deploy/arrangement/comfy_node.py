"""Editing only: no synthesizers, oscillators, notes or model inference here.

ACE-Step nodes generate the accompaniment; these nodes edit their existing samples.
Install as custom_nodes/photo_studio_arrangement/__init__.py.
"""
import json
import unicodedata
import math
import os
import re
import shutil
import subprocess
import tempfile
import numpy as np
import soundfile as sf
import torch
import comfy.audio

def fit(audio, seconds, rate=None):
    source_rate = int(audio['sample_rate'])
    rate = rate or source_rate
    wave = audio['waveform'].detach().cpu().float()
    if wave.shape[0] != 1 or not torch.isfinite(wave).all():
        raise ValueError('Use one finite audio recording at a time.')
    if rate != source_rate:
        wave = comfy.audio.resample(wave, source_rate, rate)
    target = round(seconds * rate)
    if target < 1 or seconds > 605:
        raise ValueError('Invalid audio duration.')
    # Only quantization-sized differences may be padded with silence.
    if wave.shape[-1] < target - round(rate * .3):
        raise ValueError('The model returned a short track; missing audio was not filled in.')
    wave = wave[..., :target]
    if wave.shape[-1] < target:
        wave = torch.nn.functional.pad(wave, (0, target - wave.shape[-1]))
    if wave.shape[1] == 1:
        wave = wave.repeat(1, 2, 1)
    if wave.shape[1] != 2:
        raise ValueError('Use mono or stereo audio.')
    return wave, rate

class PhotoStudioArrangementMetadata:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',)}}
    RETURN_TYPES = ('STRING',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio analysis'
    def execute(self, audio):
        # Estimate metadata from EXISTING audio, without composing any notes.
        wave = audio['waveform'][0].detach().cpu().float().mean(0)
        rate = int(audio['sample_rate'])
        wave = wave[:120 * rate]
        if rate != 12000:
            wave = comfy.audio.resample(wave.reshape(1, 1, -1), rate, 12000).flatten()
        spectrum = torch.stft(wave, n_fft=2048, hop_length=256, window=torch.hann_window(2048), return_complex=True).abs().numpy()
        energy = np.maximum(np.diff(spectrum, axis=1), 0).sum(0)
        energy -= energy.mean()
        lags = np.arange(round(60 * 12000 / (200 * 256)), round(60 * 12000 / (45 * 256)) + 1)
        scores = np.array([np.dot(energy[:-lag], energy[lag:]) / max(1, len(energy)-lag) for lag in lags])
        tempo = int(round(60 * 12000 / (256 * lags[int(scores.argmax())]))) if len(energy) > 200 and scores.max() > 0 else 120
        frequencies = np.fft.rfftfreq(2048, 1 / 12000)
        valid = (frequencies > 65) & (frequencies < 2000)
        pitches = np.rint(69 + 12 * np.log2(frequencies[valid] / 440)).astype(int) % 12
        chroma = np.bincount(pitches, weights=spectrum[valid].mean(1), minlength=12)
        chroma -= chroma.mean()
        major = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
        minor = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
        names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
        candidates = [(float(np.dot(chroma, np.roll(profile-profile.mean(), key)) / np.linalg.norm(profile-profile.mean())), names[key]+' '+mode)
                      for mode, profile in [('major', major), ('minor', minor)] for key in range(12)]
        return (json.dumps({'bpm': max(40, min(240, tempo)), 'key': max(candidates)[1], 'estimated': True}),)

class PhotoStudioArrangementText:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'clip': ('CLIP',), 'metadata': ('STRING', {'forceInput': True}), 'description': ('STRING', {'multiline': True}),
                             'seconds': ('FLOAT', {'default': 60, 'min': 1, 'max': 60}), 'seed': ('INT', {'default': 0, 'min': 0, 'max': 0x7fffffffffffffff})}}
    RETURN_TYPES = ('CONDITIONING',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/ACE-Step 1.5'
    def execute(self, clip, metadata, description, seconds, seed):
        info = json.loads(metadata)
        tokens = clip.tokenize(description, lyrics='[Instrumental]', bpm=info['bpm'], duration=seconds, timesignature=4,
                               language='unknown', keyscale=info['key'], seed=seed, generate_audio_codes=False,
                               cfg_scale=2, temperature=.85, top_p=.9, top_k=0, min_p=0)
        return (clip.encode_from_tokens_scheduled(tokens),)

class PhotoStudioCoverText(PhotoStudioArrangementText):
    @classmethod
    def INPUT_TYPES(cls):
        inputs = super().INPUT_TYPES()
        inputs['required']['lyrics'] = ('STRING', {'multiline': True, 'default': ''})
        inputs['optional'] = {'language': (['unknown', 'vi', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ar'], {'default': 'unknown'})}
        return inputs

    def execute(self, clip, metadata, description, seconds, seed, lyrics='', language='unknown'):
        info = json.loads(metadata)
        lyrics = unicodedata.normalize('NFC', lyrics)
        tokens = clip.tokenize(description, lyrics=lyrics, bpm=info['bpm'], duration=seconds, timesignature=4,
                               language=language, keyscale=info['key'], seed=seed, generate_audio_codes=False,
                               cfg_scale=2, temperature=.85, top_p=.9, top_k=0, min_p=0)
        return (clip.encode_from_tokens_scheduled(tokens),)

class PhotoStudioFitAudio:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',), 'seconds': ('FLOAT', {'default': 60, 'min': .1, 'max': 605})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'
    def execute(self, audio, seconds):
        wave, rate = fit(audio, seconds)
        return ({'waveform': wave, 'sample_rate': rate},)

class PhotoStudioCrossfadeAudio:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio1': ('AUDIO',), 'audio2': ('AUDIO',), 'seconds': ('FLOAT', {'default': 2, 'min': 0, 'max': 5})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'
    def execute(self, audio1, audio2, seconds):
        left, rate = fit(audio1, audio1['waveform'].shape[-1] / audio1['sample_rate'])
        right, _ = fit(audio2, audio2['waveform'].shape[-1] / audio2['sample_rate'], rate)
        overlap = round(seconds * rate)
        if min(left.shape[-1], right.shape[-1]) < overlap:
            raise ValueError('Crossfade exceeds a segment.')
        if overlap == 0:
            # Keep the timeline and words intact; soften only the splice edges.
            left, right = left.clone(), right.clone()
            edge = min(round(rate * .005), left.shape[-1] // 2, right.shape[-1] // 2)
            if edge:
                left[..., -edge:] *= torch.linspace(1, 0, edge)
                right[..., :edge] *= torch.linspace(0, 1, edge)
            return ({'waveform': torch.cat((left, right), -1), 'sample_rate': rate},)
        weight = torch.linspace(0, 1, overlap).reshape(1, 1, -1)
        wave = torch.cat((left[..., :-overlap], left[..., -overlap:] * (1 - weight) + right[..., :overlap] * weight, right[..., overlap:]), -1)
        return ({'waveform': wave, 'sample_rate': rate},)

class PhotoStudioArrangementMix:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'vocals': ('AUDIO',), 'backing': ('AUDIO',), 'seconds': ('FLOAT', {'default': 60, 'min': 1, 'max': 600}),
                             'vocal_db': ('FLOAT', {'default': 0, 'min': -18, 'max': 6}), 'backing_db': ('FLOAT', {'default': 0, 'min': -24, 'max': 6})},
                'optional': {'preserve_rate': ('BOOLEAN', {'default': False})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'
    def execute(self, vocals, backing, seconds, vocal_db, backing_db, preserve_rate=False):
        rate = max(int(vocals['sample_rate']), int(backing['sample_rate'])) if preserve_rate else int(vocals['sample_rate'])
        voice, rate = fit(vocals, seconds, rate)
        music, _ = fit(backing, seconds, rate)
        # The vocal timeline is never shifted, replaced, stretched or resung.
        wave = voice * (10 ** (vocal_db / 20)) + music * (10 ** (backing_db / 20))
        peak = float(wave.abs().max())
        if peak > .98:
            wave = wave * (.98 / peak)
        return ({'waveform': wave, 'sample_rate': rate},)

class PhotoStudioArrangementMaster:
    """Level existing recordings with measured loudness, without composing audio."""
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',), 'target_lufs': ('FLOAT', {'default': -16, 'min': -24, 'max': -14})},
                'optional': {'mode': (['legacy', 'transparent'], {'default': 'legacy'})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'

    def execute(self, audio, target_lufs, mode='legacy'):
        if not math.isfinite(target_lufs) or not -24 <= target_lufs <= -14:
            raise ValueError('Invalid loudness target.')
        if mode not in ('legacy', 'transparent'):
            raise ValueError('Invalid mastering mode.')
        seconds = audio['waveform'].shape[-1] / audio['sample_rate']
        wave, rate = fit(audio, seconds)
        # Do not turn silence or near-silent noise into a loud track.
        if seconds < .4 or float(wave.abs().max()) < .0001:
            return ({'waveform': wave, 'sample_rate': rate},)
        binary = os.environ.get('FFMPEG_BIN') or shutil.which('ffmpeg')
        if not binary:
            raise RuntimeError('FFmpeg is required for arrangement loudness balancing.')
        def run(args):
            result = subprocess.run([binary, '-hide_banner', '-nostdin', '-y', *args], stdout=subprocess.DEVNULL,
                                    stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace',
                                    timeout=300, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            if result.returncode:
                raise RuntimeError('Arrangement loudness balancing failed.')
            return result.stderr
        with tempfile.TemporaryDirectory(prefix='photokia-master-') as temporary:
            source, output = (os.path.join(temporary, name) for name in ('source.wav', 'output.wav'))
            sf.write(source, wave[0].numpy().T, rate, subtype='FLOAT')
            analysis = run(['-i', source, '-af', f'loudnorm=I={target_lufs}:TP=-2:LRA=11:print_format=json', '-f', 'null', '-'])
            matches = re.findall(r'\{[^{}]*"input_i"[^{}]*\}', analysis)
            if not matches:
                raise RuntimeError('Could not measure arrangement loudness.')
            measured = json.loads(matches[-1])
            values = {key: float(measured[key]) for key in ('input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset')}
            if not all(math.isfinite(value) for value in values.values()):
                # EBU gating cannot measure silence or very short, sparse material.
                peak = float(wave.abs().max())
                return ({'waveform': wave * min(1, (10 ** (-2 / 20)) / peak), 'sample_rate': rate},)
            if mode == 'transparent':
                # One constant gain for the entire recording preserves quiet/loud
                # phrasing. Only short peaks trigger the linked stereo limiter.
                # Oversampling protects inter-sample peaks; compensated lookahead
                # keeps the original song timeline. No LRA compression or EQ.
                gain = min(target_lufs - values['input_i'], 12)
                filtering = (f'volume={gain}dB,aresample={max(rate, 192000)},'
                             'alimiter=limit=0.7943282347:attack=5:release=100:level=false:latency=true,'
                             f'aresample={rate}')
            else:
                # Retain the exact processing of queued version-3 requests.
                target = min(target_lufs, values['input_i'] + 12)
                offset = values['target_offset'] if target == target_lufs else 0
                filtering = (f'loudnorm=I={target}:TP=-2:LRA=11:measured_I={values["input_i"]}'
                             f':measured_TP={values["input_tp"]}:measured_LRA={values["input_lra"]}'
                             f':measured_thresh={values["input_thresh"]}:offset={offset}:linear=true')
            run(['-i', source, '-af', filtering, '-ar', str(rate), '-ac', '2', '-c:a', 'pcm_f32le', output])
            data, output_rate = sf.read(output, dtype='float32', always_2d=True)
        mastered, _ = fit({'waveform': torch.from_numpy(np.ascontiguousarray(data.T))[None], 'sample_rate': output_rate}, seconds, rate)
        return ({'waveform': mastered, 'sample_rate': rate},)

NODE_CLASS_MAPPINGS = {cls.__name__: cls for cls in (PhotoStudioArrangementMetadata, PhotoStudioArrangementText, PhotoStudioCoverText, PhotoStudioFitAudio, PhotoStudioCrossfadeAudio, PhotoStudioArrangementMix, PhotoStudioArrangementMaster)}
