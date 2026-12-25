"""Editing only: no synthesizers, oscillators, notes or model inference here.

ACE-Step nodes generate the accompaniment; these nodes edit their existing samples.
Install as custom_nodes/photo_studio_arrangement/__init__.py.
"""
import json
import numpy as np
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
        return {'required': {'audio1': ('AUDIO',), 'audio2': ('AUDIO',), 'seconds': ('FLOAT', {'default': 2, 'min': .01, 'max': 5})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'
    def execute(self, audio1, audio2, seconds):
        left, rate = fit(audio1, audio1['waveform'].shape[-1] / audio1['sample_rate'])
        right, _ = fit(audio2, audio2['waveform'].shape[-1] / audio2['sample_rate'], rate)
        overlap = round(seconds * rate)
        if min(left.shape[-1], right.shape[-1]) < overlap:
            raise ValueError('Crossfade exceeds a segment.')
        weight = torch.linspace(0, 1, overlap).reshape(1, 1, -1)
        wave = torch.cat((left[..., :-overlap], left[..., -overlap:] * (1 - weight) + right[..., :overlap] * weight, right[..., overlap:]), -1)
        return ({'waveform': wave, 'sample_rate': rate},)

class PhotoStudioArrangementMix:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'vocals': ('AUDIO',), 'backing': ('AUDIO',), 'seconds': ('FLOAT', {'default': 60, 'min': 1, 'max': 600}),
                             'vocal_db': ('FLOAT', {'default': 0, 'min': -18, 'max': 6}), 'backing_db': ('FLOAT', {'default': -6, 'min': -24, 'max': 6})}}
    RETURN_TYPES = ('AUDIO',)
    FUNCTION = 'execute'
    CATEGORY = 'Photokia Creative/Audio editing'
    def execute(self, vocals, backing, seconds, vocal_db, backing_db):
        voice, rate = fit(vocals, seconds)
        music, _ = fit(backing, seconds, rate)
        # The vocal timeline is never shifted, replaced, stretched or resung.
        wave = voice * (10 ** (vocal_db / 20)) + music * (10 ** (backing_db / 20))
        peak = float(wave.abs().max())
        if peak > .98:
            wave = wave * (.98 / peak)
        return ({'waveform': wave, 'sample_rate': rate},)

NODE_CLASS_MAPPINGS = {cls.__name__: cls for cls in (PhotoStudioArrangementMetadata, PhotoStudioArrangementText, PhotoStudioFitAudio, PhotoStudioCrossfadeAudio, PhotoStudioArrangementMix)}
