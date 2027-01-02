"""Offline FFmpeg and metadata integration tests using generated silence, never remote media."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('processor', Path(__file__).resolve().parents[1] / 'deploy/youtube-audio/processor.py')
processor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(processor)


class ProcessorTests(unittest.TestCase):
    def test_errors_are_actionable_and_never_expose_signed_urls_or_paths(self):
        from yt_dlp.utils import DownloadError
        cases = [
            (DownloadError('HTTP Error 403: Forbidden https://media.example/audio?sig=SECRET'), 'downloading', 'YOUTUBE_ACCESS_DENIED'),
            (DownloadError('HTTP Error 429: Too Many Requests'), 'inspecting', 'YOUTUBE_RATE_LIMIT'),
            (DownloadError('Sign in to confirm you are not a bot'), 'inspecting', 'YOUTUBE_SIGN_IN_REQUIRED'),
            (DownloadError('Private video'), 'inspecting', 'YOUTUBE_RESTRICTED'),
            (DownloadError('This video is not available in your country'), 'inspecting', 'YOUTUBE_REGION_RESTRICTED'),
            (FileNotFoundError('ffmpeg not found at /private/SECRET'), 'converting', 'WORKER_DEPENDENCY_ERROR'),
            (PermissionError(13, '/private/SECRET'), 'downloading', 'WORKER_STORAGE_ERROR'),
            (RuntimeError('SECRET https://media.example/audio?sig=SECRET'), 'tagging', 'METADATA_ERROR'),
            (RuntimeError('SECRET'), 'artwork', 'ARTWORK_ERROR'),
            (DownloadError('SECRET'), 'downloading', 'MEDIA_DOWNLOAD_ERROR'),
        ]
        for exc, stage, expected in cases:
            with self.subTest(expected=expected):
                code, message = processor.failure_info(exc, stage)
                self.assertEqual(code, expected)
                self.assertNotIn('SECRET', message)
                self.assertNotIn('https://', message)

    def test_all_formats_encode_and_embed_metadata_and_artwork(self):
        from mutagen import File
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            raw, cover = root / 'silence.wav', root / 'cover.jpg'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '1', str(raw)], check=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64', '-frames:v', '1', str(cover)], check=True)
            for fmt in ['mp3', 'wav', 'flac', 'm4a', 'opus']:
                for bitrate in ([192] if fmt in ('wav', 'flac') else [128, 192, 256, 320]):
                    with self.subTest(fmt=fmt, bitrate=bitrate):
                        output = root / ('encoded-' + str(bitrate) + '.' + fmt)
                        events = []
                        with patch.object(processor, 'emit', lambda **data: events.append(data)):
                            processor.convert(raw, output, fmt, bitrate, 1, 0, 1)
                        processor.embed(output, fmt, {'title': 'Offline test', 'artist': 'Photokia', 'album': 'Validation'}, cover.read_bytes())
                        audio = File(output)
                        self.assertTrue(.9 < audio.info.length < 1.2)
                        self.assertTrue(events)
                        if fmt in ('mp3', 'wav'):
                            self.assertEqual(str(audio.tags['TIT2']), 'Offline test')
                            self.assertTrue(audio.tags.getall('APIC'))
                        elif fmt == 'm4a':
                            self.assertEqual(audio['\xa9nam'], ['Offline test'])
                            self.assertTrue(audio['covr'])
                        else:
                            self.assertEqual(audio['title'], ['Offline test'])
                            self.assertTrue(audio.pictures if fmt == 'flac' else audio['metadata_block_picture'])

    def test_invalid_source_and_settings_never_reach_extractor(self):
        for url in ['https://localhost/', 'file:///etc/passwd', '--exec calc']:
            with self.assertRaises(ValueError):
                processor.main({'url': url, 'kind': 'download', 'format': 'mp3', 'bitrate': 192})
        with self.assertRaises(ValueError):
            processor.main({'url': 'https://www.youtube.com/watch?v=abcdefghijk', 'kind': 'download', 'format': 'mp3;calc', 'bitrate': 192})

    def test_live_and_invalid_sources_rejected_without_downloading(self):
        config = {'url': 'https://www.youtube.com/watch?v=abcdefghijk', 'kind': 'download', 'format': 'mp3', 'bitrate': 192}
        for info in [{'is_live': True}, {'duration': -1}, {'duration': float('inf')}]:
            with patch.object(processor.yt_dlp, 'YoutubeDL') as cls:
                cls.return_value.__enter__.return_value.extract_info.return_value = info
                with self.assertRaises(ValueError):
                    processor.main(config)
                self.assertEqual(cls.return_value.__enter__.return_value.extract_info.call_count, 1)

    def test_long_playlists_and_long_or_unknown_durations_are_not_capped(self):
        config = {'url': 'https://www.youtube.com/playlist?list=PL0123456789', 'kind': 'inspect', 'format': 'mp3', 'bitrate': 192}
        entries = [{'id': str(i).zfill(11)} for i in range(125)]
        with patch.object(processor.yt_dlp, 'YoutubeDL') as cls, patch.object(processor, 'emit') as emit:
            extract = cls.return_value.__enter__.return_value.extract_info
            extract.side_effect = [{'entries': entries}] + [{'id': item['id'], 'title': 'Long source', 'duration': 36000 if i else None} for i,item in enumerate(entries)]
            processor.main(config)
            result = emit.call_args.kwargs
            self.assertEqual(len(result['items']), 125)
            self.assertEqual(result['items'][1]['duration'], 36000)
            self.assertIsNone(result['items'][0]['duration'])
            self.assertNotIn('playlistend', cls.call_args_list[0].args[0])
            self.assertTrue(all(call.kwargs['download'] is False for call in extract.call_args_list))

    def test_metadata_preview(self):
        config = {'url': 'https://www.youtube.com/playlist?list=PL0123456789', 'kind': 'inspect', 'format': 'mp3', 'bitrate': 192}
        with patch.object(processor.yt_dlp, 'YoutubeDL') as cls, patch.object(processor, 'emit') as emit:
            extract = cls.return_value.__enter__.return_value.extract_info
            extract.side_effect = [{'entries': [{'id': 'abcdefghijk'}]}, {'id': 'abcdefghijk', 'title': 'Example', 'duration': 60,
                                  'formats': [{'format_id': '251', 'ext': 'webm', 'acodec': 'opus', 'vcodec': 'none', 'abr': 128}]}]
            processor.main(config)
            result = emit.call_args.kwargs
            self.assertEqual(result['items'][0]['formats'][0]['codec'], 'opus')
            self.assertTrue(all(call.kwargs['download'] is False for call in extract.call_args_list))

    def test_conversion_preserves_audio_beyond_ten_minutes(self):
        from mutagen import File
        with tempfile.TemporaryDirectory() as folder:
            raw, output = Path(folder) / 'long.wav', Path(folder) / 'long.flac'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '601', str(raw)], check=True)
            with patch.object(processor, 'emit'):
                processor.convert(raw, output, 'flac', 192, 601, 0, 1)
            self.assertAlmostEqual(File(output).info.length, 601, places=1)

    def test_rf64_wav_tags_do_not_require_loading_the_audio_into_memory(self):
        from io import BytesIO
        from mutagen.id3 import ID3
        import struct
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'rf64.wav'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '1', '-rf64', 'always', str(output)], check=True)
            processor.embed(output, 'wav', {'title': 'Large WAV support', 'artist': 'Photokia'}, None)
            data = output.read_bytes()
            self.assertEqual(data[:4], b'RF64')
            self.assertEqual(struct.unpack('<Q',data[20:28])[0],len(data)-8)
            position = data.rfind(b'id3 ')
            self.assertGreater(position, 0)
            length = struct.unpack('<I', data[position+4:position+8])[0]
            tags = ID3(BytesIO(data[position+8:position+8+length]))
            self.assertEqual(str(tags['TIT2']), 'Large WAV support')
            probe = subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(output)])
            self.assertAlmostEqual(float(json.loads(probe)['format']['duration']),1,places=1)

    def test_full_playlist_pipeline_publishes_audio_and_removes_source_files(self):
        import shutil
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source, thumbnail = root / 'fixture.webm', root / 'fixture.webp'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '1', '-c:a', 'libopus', str(source)], check=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1280x720', '-frames:v', '1', str(thumbnail)], check=True)
            class Extractor:
                def __init__(self, options):
                    self.options = options
                def __enter__(self):
                    return self
                def __exit__(self, *args):
                    pass
                def extract_info(self, url, download=False):
                    if '/playlist?' in url:
                        return {'entries': [{'id': 'abcdefghijk'}, {'id': 'lmnopqrstuv'}]}
                    info = {'id': url.split('=')[1], 'title': 'Offline fixture', 'duration': 1}
                    if download:
                        name = self.options['outtmpl'].replace('%(ext)s', 'webm')
                        shutil.copyfile(source, name)
                        shutil.copyfile(thumbnail, self.options['outtmpl'].replace('%(ext)s', 'webp'))
                        info['file'] = name
                    return info
                def prepare_filename(self, info):
                    return info['file']
            prior = Path.cwd()
            try:
                os.chdir(root)
                with patch.object(processor.yt_dlp, 'YoutubeDL', Extractor), patch.object(processor, 'emit') as emit:
                    processor.main({'url': 'https://www.youtube.com/playlist?list=PL0123456789', 'kind': 'download', 'format': 'mp3', 'bitrate': 192})
                result = emit.call_args.kwargs
                self.assertEqual(len(result['items']), 2)
                self.assertTrue(all(item['artwork_embedded'] for item in result['items']))
                self.assertEqual(result['stored_bytes'], sum((root / item['file']).stat().st_size for item in result['items']))
                self.assertFalse(list(root.glob('source-*')))
                self.assertTrue((root / '0.mp3').is_file())
                self.assertTrue((root / '1.mp3').is_file())
            finally:
                os.chdir(prior)


if __name__ == '__main__':
    unittest.main()
