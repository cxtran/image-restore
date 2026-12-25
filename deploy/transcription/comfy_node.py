"""Install as custom_nodes/photo_studio_transcription/__init__.py.

Inference dependencies live in a separate venv. No changes to ComfyUI's torch stack.
"""
import json
import os
import subprocess
import tempfile
import wave
import numpy as np
import comfy.utils
import comfy.model_management

class PhotoStudioTranscribeLyrics:
    @classmethod
    def INPUT_TYPES(cls):
        models = ['whisper-medium']
        runtime = os.environ.get('PHOTOKIA_ASR_ROOT', r'C:\Photokia-ASR')
        if os.path.isfile(os.path.join(runtime, 'extra_worker.py')) and os.path.isfile(os.path.join(runtime, '.venv', 'Scripts', 'python.exe')):
            for model in ('vietlyrics-large-v2', 'qwen3-asr-1.7b'):
                directory = os.path.join(runtime, 'models', model)
                try:
                    index = os.path.join(directory, 'model.safetensors.index.json')
                    if os.path.isfile(index):
                        with open(index, encoding='utf-8') as source:
                            files = set(json.load(source)['weight_map'].values())
                    else:
                        files = {'model.safetensors'}
                    if files and all(os.path.basename(name) == name and os.path.getsize(os.path.join(directory, name)) > 1024 * 1024 for name in files):
                        models.append(model)
                except (OSError, ValueError, KeyError):
                    pass
        return {'required': {'audio': ('AUDIO',), 'language': (['auto', 'vi', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ar'],)},
                'optional': {'model': (models, {'default':'whisper-medium'})}}

    RETURN_TYPES = ('STRING',)
    FUNCTION = 'transcribe'
    CATEGORY = 'Photokia Creative/Transcription'

    def transcribe(self, audio, language, model='whisper-medium'):
        if model not in ('whisper-medium', 'vietlyrics-large-v2', 'qwen3-asr-1.7b'):
            raise ValueError('Choose an installed transcription model.')
        waveform = audio['waveform'][0].detach().cpu().float().numpy()
        rate = int(audio['sample_rate'])
        duration = waveform.shape[-1] / rate
        if duration <= 0 or duration > 605:
            raise ValueError('Transcription supports recordings up to 10 minutes.')
        # Existing audio only: fold channels to mono without generating new material.
        mono = np.clip(waveform.mean(axis=0), -1, 1)
        runtime = os.environ.get('PHOTO_STUDIO_TRANSCRIPTION_ROOT', r'C:\PhotoStudio-Transcription') if model == 'whisper-medium' else os.environ.get('PHOTOKIA_ASR_ROOT', r'C:\Photokia-ASR')
        python = os.path.join(runtime, '.venv', 'Scripts', 'python.exe')
        worker = os.path.join(runtime, 'worker.py' if model == 'whisper-medium' else 'extra_worker.py')
        if not os.path.isfile(python) or not os.path.isfile(worker):
            raise RuntimeError('Install the Photokia Creative transcription runtime first.')
        arguments = [python, worker, '--audio']
        if model != 'whisper-medium':
            if not os.path.isdir(os.path.join(runtime, 'models', model)):
                raise RuntimeError('Download the selected ASR checkpoint on the AI server first.')
            comfy.model_management.unload_all_models()
            comfy.model_management.soft_empty_cache()
        progress = comfy.utils.ProgressBar(100)
        result = None
        with tempfile.TemporaryDirectory(prefix='photo-studio-transcribe-') as temporary:
            source = os.path.join(temporary, 'source.wav')
            with wave.open(source, 'wb') as output:
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(rate)
                output.writeframes((mono * 32767).astype('<i2').tobytes())
            with open(os.path.join(temporary, 'errors.log'), 'w+', encoding='utf-8') as errors:
                process = subprocess.Popen(arguments + [source, '--language', language] + ([] if model == 'whisper-medium' else ['--model', model]),
                    stdout=subprocess.PIPE, stderr=errors, text=True, encoding='utf-8',
                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                    env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
                try:
                    for line in process.stdout:
                        try:
                            message = json.loads(line)
                        except ValueError:
                            continue
                        if 'progress' in message:
                            progress.update_absolute(int(message['progress']))
                        if 'result' in message:
                            result = message['result']
                    process.wait(timeout=30)
                    if process.returncode != 0 or result is None:
                        raise RuntimeError('Transcription failed. Check the selected model and its isolated ASR runtime.')
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()
        progress.update_absolute(100)
        result['model'] = model
        result.setdefault('timing', 'segment')
        return (json.dumps(result, ensure_ascii=False),)

NODE_CLASS_MAPPINGS = {'PhotoStudioTranscribeLyrics': PhotoStudioTranscribeLyrics}
NODE_DISPLAY_NAME_MAPPINGS = {'PhotoStudioTranscribeLyrics': 'Extract song lyrics (Whisper / VietLyrics / Qwen3-ASR)'}
