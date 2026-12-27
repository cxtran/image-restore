"""Install as custom_nodes/photo_studio_karaoke/__init__.py."""
import json
import os
import subprocess
import tempfile
import wave
import numpy as np
import comfy.utils
import comfy.model_management

class PhotoStudioAlignLyrics:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',), 'cues_json': ('STRING', {'multiline': True}),
                             'language': (['vi', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ar'],)}}
    RETURN_TYPES = ('STRING',)
    FUNCTION = 'align'
    CATEGORY = 'Photokia Creative/Karaoke'

    def align(self, audio, cues_json, language):
        cues = json.loads(cues_json)
        if not isinstance(cues, list) or not 0 < len(cues) <= 1200 or sum(len(c['text']) for c in cues) > 30000:
            raise ValueError('Invalid lyric lines.')
        rate = int(audio['sample_rate'])
        mono = audio['waveform'][0].detach().cpu().float().numpy().mean(axis=0)
        if not 0 < len(mono) / rate <= 605 or not np.isfinite(mono).all():
            raise ValueError('Use a valid recording up to ten minutes.')
        if rate != 16000:
            mono = np.interp(np.arange(round(len(mono) * 16000 / rate)) * rate / 16000, np.arange(len(mono)), mono)
        runtime = os.environ.get('PHOTOKIA_KARAOKE_ROOT', r'C:\Photokia-Karaoke')
        python = os.path.join(runtime, '.venv', 'Scripts', 'python.exe')
        worker = os.path.join(runtime, 'alignment_worker.py')
        if not os.path.isfile(python) or not os.path.isfile(worker):
            raise RuntimeError('Install the karaoke forced-alignment runtime first.')
        comfy.model_management.unload_all_models()
        comfy.model_management.soft_empty_cache()
        progress, result = comfy.utils.ProgressBar(100), None
        with tempfile.TemporaryDirectory(prefix='photokia-align-') as directory:
            source, lyrics = os.path.join(directory, 'vocals.wav'), os.path.join(directory, 'lyrics.json')
            with wave.open(source, 'wb') as output:
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(16000)
                output.writeframes((np.clip(mono, -1, 1) * 32767).astype('<i2').tobytes())
            with open(lyrics, 'w', encoding='utf-8') as output:
                json.dump(cues, output, ensure_ascii=False)
            with open(os.path.join(directory, 'errors.log'), 'w+', encoding='utf-8') as errors:
                process = subprocess.Popen([python, worker, '--audio', source, '--lyrics', lyrics, '--language', language],
                    stdout=subprocess.PIPE, stderr=errors, text=True, encoding='utf-8', creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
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
                    if process.returncode or result is None:
                        raise RuntimeError('Forced alignment failed. Review the lyric words or check the isolated karaoke runtime.')
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()
        progress.update_absolute(100)
        return (json.dumps(result, ensure_ascii=False),)

NODE_CLASS_MAPPINGS = {'PhotoStudioAlignLyrics': PhotoStudioAlignLyrics}
NODE_DISPLAY_NAME_MAPPINGS = {'PhotoStudioAlignLyrics': 'Align karaoke words to original singing'}
