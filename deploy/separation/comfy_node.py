"""Install as custom_nodes/photo_studio_separation/__init__.py."""
import json
import os
import subprocess
import tempfile
import numpy as np
import soundfile as sf
import torch
import comfy.utils
import comfy.model_management

class PhotoStudioSeparateVocals:
    @classmethod
    def runtime(cls):
        return os.environ.get('PHOTO_STUDIO_SEPARATION_ROOT', r'C:\PhotoStudio-Separation'), 'worker.py'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',)}}

    RETURN_TYPES = ('AUDIO', 'AUDIO')
    RETURN_NAMES = ('vocals', 'instrumental')
    FUNCTION = 'separate'
    CATEGORY = 'Photokia Creative/Audio editing'

    def separate(self, audio):
        waveform = audio['waveform'][0].detach().cpu().float().numpy()
        rate = int(audio['sample_rate'])
        if not 0 < waveform.shape[-1] / rate <= 605:
            raise ValueError('Separation supports recordings up to 10 minutes.')
        runtime, worker_name = self.runtime()
        python = os.path.join(runtime, '.venv', 'Scripts', 'python.exe')
        worker = os.path.join(runtime, worker_name)
        if not os.path.isfile(python) or not os.path.isfile(worker):
            raise RuntimeError('Install the isolated Demucs runtime first.')
        comfy.model_management.unload_all_models()
        comfy.model_management.soft_empty_cache()
        progress = comfy.utils.ProgressBar(100)
        with tempfile.TemporaryDirectory(prefix='photo-studio-separate-') as temporary:
            source = os.path.join(temporary, 'source.wav')
            sf.write(source, waveform.T, rate, subtype='FLOAT')
            with open(os.path.join(temporary, 'errors.log'), 'w+', encoding='utf-8') as errors:
                process = subprocess.Popen([python, worker, '--audio', source, '--output', temporary],
                    stdout=subprocess.PIPE, stderr=errors, text=True, encoding='utf-8',
                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                    env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
                try:
                    for line in process.stdout:
                        try:
                            message = json.loads(line)
                            if 'progress' in message:
                                progress.update_absolute(int(message['progress']))
                        except ValueError:
                            continue
                    process.wait(timeout=30)
                    if process.returncode:
                        raise RuntimeError('Separation failed. Check the isolated Demucs runtime and model.')
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()
            results = []
            for name in ('vocals', 'instrumental'):
                data, sample_rate = sf.read(os.path.join(temporary, name + '.wav'), dtype='float32', always_2d=True)
                results.append({'waveform': torch.from_numpy(np.ascontiguousarray(data.T))[None], 'sample_rate': sample_rate})
        progress.update_absolute(100)
        return tuple(results)

NODE_CLASS_MAPPINGS = {'PhotoStudioSeparateVocals': PhotoStudioSeparateVocals}
NODE_DISPLAY_NAME_MAPPINGS = {'PhotoStudioSeparateVocals': 'Separate vocals + instrumental (Demucs)'}


class PhotoStudioSeparateVocalsBSRoformer(PhotoStudioSeparateVocals):
    @classmethod
    def runtime(cls):
        return os.environ.get('PHOTO_STUDIO_BS_ROFORMER_ROOT', r'C:\PhotoStudio-BSRoFormer'), 'bs_roformer_worker.py'


# Advertise high quality only after the isolated runtime and checkpoint validate.
_bs_root, _bs_worker = PhotoStudioSeparateVocalsBSRoformer.runtime()
if all(os.path.isfile(os.path.join(_bs_root, name)) for name in (
    '.venv/Scripts/python.exe', _bs_worker, 'ready.json',
    'models/model_bs_roformer_ep_317_sdr_12.9755.ckpt',
    'models/model_bs_roformer_ep_317_sdr_12.9755.yaml'
)):
    NODE_CLASS_MAPPINGS['PhotoStudioSeparateVocalsBSRoformer'] = PhotoStudioSeparateVocalsBSRoformer
    NODE_DISPLAY_NAME_MAPPINGS['PhotoStudioSeparateVocalsBSRoformer'] = 'Separate vocals + instrumental (BS-RoFormer ViperX)'
