"""One cancellable job per process. JSON input/output only; never accepts command fragments."""
import base64
import json
import math
import os
from pathlib import Path
import re
import subprocess
import struct
import sys
import time

import yt_dlp

CURRENT_STAGE = 'starting'


class ProcessingError(ValueError):
    pass


def emit(**data):
    global CURRENT_STAGE
    if data.get('event') == 'progress':
        CURRENT_STAGE = data.get('stage', CURRENT_STAGE)
    print(json.dumps(data, ensure_ascii=True), flush=True)


def failure_info(exc, stage):
    """Classify exceptions without exposing remote bodies, signed URLs or paths."""
    if isinstance(exc, ProcessingError):
        return 'PROCESSING_ERROR', str(exc)
    if isinstance(exc, (ImportError, FileNotFoundError)):
        return 'WORKER_DEPENDENCY_ERROR', 'A required audio-worker component is unavailable. Please contact the administrator.'
    text = str(exc).lower()
    if re.search(r'\bhttp(?: error)?[ :]+429\b', text) or 'too many requests' in text:
        return 'YOUTUBE_RATE_LIMIT', 'YouTube temporarily rate-limited this server (HTTP 429). Wait before retrying.'
    if re.search(r'\bhttp(?: error)?[ :]+403\b', text) or 'forbidden' in text:
        return 'YOUTUBE_ACCESS_DENIED', 'YouTube denied access to this media (HTTP 403). It may be restricted or temporarily unavailable.'
    if any(s in text for s in ["not a bot", 'confirm your age', 'sign in', 'login required', 'authentication required']):
        return 'YOUTUBE_SIGN_IN_REQUIRED', 'YouTube requires sign-in or verification for this source. This downloader does not access account-restricted content.'
    if any(s in text for s in ['private video', 'members-only', 'members only', 'premium-only', 'premium only']):
        return 'YOUTUBE_RESTRICTED', 'This source is private, members-only or otherwise account-restricted.'
    if any(s in text for s in ['not available in your country', 'geo restricted', 'geo-restricted']):
        return 'YOUTUBE_REGION_RESTRICTED', 'YouTube does not make this source available in the server’s region.'
    if any(s in text for s in ['video unavailable', 'has been removed', 'copyright', '404', 'not found']):
        return 'YOUTUBE_UNAVAILABLE', 'This source is unavailable, removed or restricted by YouTube.'
    if isinstance(exc, (TimeoutError, subprocess.TimeoutExpired)) or any(s in text for s in ['timed out', 'timeout', 'name resolution', 'network is unreachable', 'connection reset', 'unable to download webpage']):
        return 'SOURCE_NETWORK_ERROR', 'The worker could not reach the source reliably. Retry when the connection is available.'
    if isinstance(exc, OSError) and exc.errno in (13, 28, 30):
        return 'WORKER_STORAGE_ERROR', 'The audio worker cannot write its temporary files or has insufficient storage. Please contact the administrator.'
    if stage == 'artwork':
        return 'ARTWORK_ERROR', 'The source cover artwork could not be processed. Retry this source or choose a different source.'
    if stage == 'tagging':
        return 'METADATA_ERROR', 'Audio conversion finished, but the file metadata could not be saved. Please report this job to the administrator.'
    if stage == 'converting':
        return 'CONVERSION_ERROR', 'The downloaded audio could not be converted. Try another output format.'
    if stage == 'downloading':
        return 'MEDIA_DOWNLOAD_ERROR', 'Source information was available, but the audio transfer failed. Retry later if this source remains available.'
    return 'SOURCE_INSPECTION_ERROR', 'The source could not be inspected. Verify that the video or playlist is publicly accessible and retry later.'


def report_failure(exc):
    code, message = failure_info(exc, CURRENT_STAGE)
    emit(event='error', message=message, code=code, stage=CURRENT_STAGE, exception=type(exc).__name__)


def video_url(video_id):
    if not re.fullmatch(r'[A-Za-z0-9_-]{11}', str(video_id)):
        raise ProcessingError('Invalid YouTube video identifier.')
    return 'https://www.youtube.com/watch?v=' + video_id


class QuietLogger:
    def debug(self, message):
        pass

    def warning(self, message):
        pass

    def error(self, message):
        pass


def options():
    opts = {'quiet': True, 'no_warnings': True, 'logger': QuietLogger(),
            'socket_timeout': 20, 'retries': 2, 'fragment_retries': 2,
            'noplaylist': True, 'cachedir': False, 'ignoreerrors': False,
            'overwrites': False, 'restrictfilenames': True,
            'extractor_args': {'youtube': {'skip': ['hls', 'dash']}},
            'remote_components': set(), 'js_runtimes': {'node': {}}}
    if os.environ.get('FFMPEG_BIN'):
        opts['ffmpeg_location'] = os.environ['FFMPEG_BIN']
    return opts


def metadata(info):
    thumbs = info.get('thumbnails') or []
    thumb = next((t.get('url') for t in reversed(thumbs)
                  if re.match(r'^https://(?:i|img)\d?\.ytimg\.com/', t.get('url', ''))), None)
    return {'id': info['id'], 'url': video_url(info['id']),
            'title': str(info.get('track') or info.get('title') or 'Untitled')[:300],
            'artist': str(info.get('artist') or info.get('uploader') or '')[:300],
            'album': str(info.get('album') or '')[:300], 'thumbnail': thumb,
            'duration': info.get('duration'),
            'formats': [{'id': f.get('format_id'), 'extension': f.get('ext'),
                         'codec': f.get('acodec'), 'bitrate': f.get('abr'),
                         'sample_rate': f.get('asr')}
                        for f in info.get('formats', []) if f.get('acodec') not in (None, 'none')
                        and f.get('vcodec') == 'none'][:100]}


def embed(file, fmt, meta, artwork):
    from mutagen import File
    from mutagen.id3 import TIT2, TPE1, TALB, APIC
    from mutagen.flac import Picture
    from mutagen.mp4 import MP4Cover
    if fmt == 'wav':
        with open(file, 'rb') as probe:
            rf64 = probe.read(4) == b'RF64'
        if rf64:
            # Mutagen's WAVE reader supports RIFF, not RF64. Append the same
            # standard ID3 chunk without loading a >4 GiB audio file into memory.
            from io import BytesIO
            from mutagen.id3 import ID3
            tags = ID3()
            for key, cls in [('title', TIT2), ('artist', TPE1), ('album', TALB)]:
                if meta.get(key):
                    tags.add(cls(encoding=3, text=[meta[key]]))
            if artwork:
                tags.add(APIC(encoding=3, mime='image/jpeg', type=3, desc='Cover', data=artwork))
            buffer = BytesIO()
            tags.save(buffer, v2_version=4, padding=lambda _: 0)
            data = buffer.getvalue()
            with open(file, 'r+b') as wave:
                wave.seek(12)
                if wave.read(4) != b'ds64':
                    raise ProcessingError('The large WAV header could not be tagged.')
                wave.seek(0, os.SEEK_END)
                if wave.tell() % 2:
                    wave.write(b'\0')
                wave.write(b'id3 ' + struct.pack('<I', len(data)) + data)
                if len(data) % 2:
                    wave.write(b'\0')
                length = wave.tell()
                wave.seek(20)
                wave.write(struct.pack('<Q', length - 8))
            return
    if fmt in ('mp3', 'wav'):
        audio = File(file)
        if audio.tags is None:
            audio.add_tags()
        for key, cls in [('title', TIT2), ('artist', TPE1), ('album', TALB)]:
            if meta.get(key):
                audio.tags.add(cls(encoding=3, text=[meta[key]]))
        if artwork:
            audio.tags.add(APIC(encoding=3, mime='image/jpeg', type=3, desc='Cover', data=artwork))
    elif fmt == 'm4a':
        audio = File(file)
        for key, tag in [('title', '\xa9nam'), ('artist', '\xa9ART'), ('album', '\xa9alb')]:
            if meta.get(key):
                audio[tag] = [meta[key]]
        if artwork:
            audio['covr'] = [MP4Cover(artwork, imageformat=MP4Cover.FORMAT_JPEG)]
    else:
        audio = File(file)
        for key in ['title', 'artist', 'album']:
            if meta.get(key):
                audio[key] = [meta[key]]
        if artwork:
            pic = Picture()
            pic.type, pic.mime, pic.desc, pic.data = 3, 'image/jpeg', 'Cover', artwork
            if fmt == 'flac':
                audio.add_picture(pic)
            else:
                audio['metadata_block_picture'] = [base64.b64encode(pic.write()).decode('ascii')]
    audio.save()


def convert(raw, output, fmt, bitrate, seconds, index, total):
    ffmpeg = os.environ.get('FFMPEG_BIN', 'ffmpeg')
    codec = {'mp3': 'libmp3lame', 'wav': 'pcm_s16le', 'flac': 'flac', 'm4a': 'aac', 'opus': 'libopus'}[fmt]
    args = [ffmpeg, '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
            '-protocol_whitelist', 'file,pipe', '-i', str(raw), '-map', '0:a:0', '-vn',
            '-map_metadata', '-1', '-threads', '2', '-c:a', codec]
    if fmt not in ('wav', 'flac'):
        args += ['-b:a', str(bitrate) + 'k']
    if fmt == 'm4a':
        args += ['-movflags', '+faststart']
    if fmt == 'wav':
        args += ['-rf64', 'auto']
    args += ['-progress', 'pipe:1', '-nostats', str(output)]
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True) as proc:
        for line in proc.stdout:
            if line.startswith('out_time_us='):
                try:
                    percent = min(99, int(line.strip().split('=')[1]) / 1000000 / seconds * 100) if seconds else None
                    emit(event='progress', stage='converting', percent=percent, index=index, total=total)
                except ValueError:
                    pass
        if proc.wait() != 0:
            raise ProcessingError('Audio conversion failed. Verify the FFmpeg encoders on the worker.')


def main(config):
    if config.get('kind') == 'check':
        import mutagen
        encoders = subprocess.check_output([os.environ.get('FFMPEG_BIN', 'ffmpeg'), '-hide_banner', '-encoders'], stderr=subprocess.DEVNULL).decode()
        for codec in ['libmp3lame', 'pcm_s16le', 'flac', 'aac', 'libopus', 'mjpeg']:
            if codec not in encoders:
                raise ProcessingError('Missing FFmpeg encoder: ' + codec)
        emit(event='result', items=[], stored_bytes=0)
        return
    url, kind = config['url'], config['kind']
    # Defense in depth: only canonical coordinator URLs reach the extractor.
    if not re.fullmatch(r'https://www\.youtube\.com/(?:watch\?v=[A-Za-z0-9_-]{11}|playlist\?list=[A-Za-z0-9_-]{10,100})', url):
        raise ProcessingError('Invalid source URL.')
    if config['format'] not in ('mp3', 'wav', 'flac', 'm4a', 'opus') or config['bitrate'] not in (128, 192, 256, 320):
        raise ProcessingError('Invalid audio settings.')
    emit(event='progress', stage='inspecting', percent=0)
    opts = options()
    if '/playlist?' in url:
        opts.update(extract_flat='in_playlist', noplaylist=False)
        with yt_dlp.YoutubeDL(opts) as ydl:
            playlist = ydl.extract_info(url, download=False)
        entries = list(playlist.get('entries') or [])
        if not entries:
            raise ProcessingError('This playlist has no accessible videos.')
        urls = [video_url(e.get('id')) for e in entries if e]
        if len(urls) != len(entries):
            raise ProcessingError('This playlist contains inaccessible entries.')
    else:
        urls = [url]
    items, stored = [], 0
    for index, source in enumerate(urls):
        opts = options()
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(source, download=False)
        if info.get('is_live') or info.get('live_status') in ('is_live', 'is_upcoming'):
            raise ProcessingError('Live and upcoming streams are not supported.')
        seconds = info.get('duration')
        if seconds is not None and (not isinstance(seconds, (int, float)) or not math.isfinite(seconds) or seconds <= 0):
            raise ProcessingError('This source has an invalid duration.')
        meta = metadata(info)
        if kind == 'inspect':
            items.append(meta)
            emit(event='progress', stage='inspecting', percent=(index + 1) / len(urls) * 100, index=index, total=len(urls))
            continue
        last = [0]

        def progress(data):
            downloaded = data.get('downloaded_bytes') or 0
            if time.monotonic() - last[0] < 0.5 and data['status'] != 'finished':
                return
            last[0] = time.monotonic()
            total = data.get('total_bytes') or data.get('total_bytes_estimate')
            emit(event='progress', stage='downloading', percent=min(100, downloaded / total * 100) if total else None,
                 bytes=downloaded, index=index, total=len(urls))

        stem = 'source-' + str(index)
        emit(event='progress', stage='downloading', percent=None, index=index, total=len(urls))
        opts.update(format='bestaudio/best', outtmpl=stem + '.%(ext)s',
                    writethumbnail=True, progress_hooks=[progress])
        with yt_dlp.YoutubeDL(opts) as ydl:
            downloaded = ydl.extract_info(source, download=True)
            raw = Path(ydl.prepare_filename(downloaded))
        if not raw.is_file():
            raise ProcessingError('The source did not return an audio file.')
        output = Path(str(index) + '.' + config['format'])
        emit(event='progress', stage='converting', percent=0, index=index, total=len(urls))
        convert(raw, output, config['format'], config['bitrate'], seconds, index, len(urls))
        artwork = None
        thumbnails = [p for p in Path('.').glob(stem + '.*') if p.suffix.lower() in ('.jpg', '.jpeg', '.png', '.webp') and p != raw]
        if thumbnails:
            emit(event='progress', stage='artwork', percent=None, index=index, total=len(urls))
            cover = Path('cover.jpg')
            subprocess.run([os.environ.get('FFMPEG_BIN', 'ffmpeg'), '-nostdin', '-v', 'error', '-y',
                            '-protocol_whitelist', 'file,pipe', '-i', str(thumbnails[0]),
                            '-vf', 'scale=600:600:force_original_aspect_ratio=decrease', '-frames:v', '1', str(cover)],
                           check=True, timeout=30, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            artwork = cover.read_bytes()
            cover.unlink()
        emit(event='progress', stage='tagging', percent=99, index=index, total=len(urls))
        embed(output, config['format'], meta, artwork)
        stored += output.stat().st_size
        meta.update(file=output.name, bytes=output.stat().st_size, artwork_embedded=bool(artwork))
        items.append(meta)
        for p in Path('.').glob(stem + '.*'):
            p.unlink()
    emit(event='result', items=items, stored_bytes=stored)


if __name__ == '__main__':
    try:
        main(json.load(sys.stdin))
    except Exception as exc:
        report_failure(exc)
        sys.exit(1)
