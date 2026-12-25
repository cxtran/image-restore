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

class PhotoStudioTranscribeLyrics:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',), 'language': (['auto', 'vi', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ar'],)}}

    RETURN_TYPES = ('STRING',)
    FUNCTION = 'transcribe'
    CATEGORY = 'Photokia Creative/Transcription'

    def transcribe(self, audio, language):
        waveform = audio['waveform'][0].detach().cpu().float().numpy()
        rate = int(audio['sample_rate'])
        duration = waveform.shape[-1] / rate
        if duration <= 0 or duration > 605:
            raise ValueError('Transcription supports recordings up to 10 minutes.')
        # Existing audio only: fold channels to mono without generating new material.
        mono = np.clip(waveform.mean(axis=0), -1, 1)
        runtime = os.environ.get('PHOTO_STUDIO_TRANSCRIPTION_ROOT', r'C:\PhotoStudio-Transcription')
        python = os.path.join(runtime, '.venv', 'Scripts', 'python.exe')
        worker = os.path.join(runtime, 'worker.py')
        if not os.path.isfile(python) or not os.path.isfile(worker):
            raise RuntimeError('Install the Photokia Creative transcription runtime first.')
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
                process = subprocess.Popen([python, worker, '--audio', source, '--language', language],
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
                        raise RuntimeError('Transcription failed. Check the isolated Whisper runtime and cached model.')
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()
        progress.update_absolute(100)
        return (json.dumps(result, ensure_ascii=False),)

NODE_CLASS_MAPPINGS = {'PhotoStudioTranscribeLyrics': PhotoStudioTranscribeLyrics}
NODE_DISPLAY_NAME_MAPPINGS = {'PhotoStudioTranscribeLyrics': 'Extract song lyrics (Whisper)'}
