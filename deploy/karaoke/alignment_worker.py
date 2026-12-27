"""Force-align supplied lyrics to uploaded vocals; never generate missing words."""
import argparse
import json
import os
import threading
import unicodedata
from pathlib import Path

def key(text):
    return ''.join(c for c in unicodedata.normalize('NFC', text).casefold() if c.isalnum())

def restore_words(cues, segments, seconds):
    original = [token for cue in cues for token in cue['text'].split()]
    source = [word for segment in segments for word in segment.get('words', [])]
    wanted = ''.join(key(word) for word in original)
    received = ''.join(key(word.get('word', '')) for word in source)
    if not wanted or not received:
        raise ValueError('Alignment did not preserve the supplied lyrics. Review the lyric text and try again.')
    # The aligner can omit a failed segment entirely. Retain those supplied
    # words for review; accept only exact ordered text, never substitutions.
    if wanted == received:
        mapping = list(range(len(received)))
    else:
        from difflib import SequenceMatcher
        mapping = [None] * len(received)
        for operation, a, b, c, d in SequenceMatcher(None, wanted, received, autojunk=False).get_opcodes():
            if operation == 'equal':
                mapping[c:d] = range(a, b)
            # Inserted/replaced model characters remain unmapped and their
            # entire word is excluded from trusted timestamp candidates.
    spans, cursor = [], 0
    for word in source:
        length = len(key(word.get('word', '')))
        if length:
            positions = mapping[cursor:cursor + length]
            if all(position is not None for position in positions) and positions == list(range(positions[0], positions[0] + length)):
                spans.append((positions[0], positions[-1] + 1, word))
        cursor += length
    result, cursor, previous, bad = [], 0, 0.0, 0
    for text in original:
        finish = cursor + len(key(text))
        matches = [(a, b, word) for a, b, word in spans if a < finish and b > cursor]
        # Never divide one model word proportionally into several user words.
        valid = bool(matches) and all(a >= cursor and b <= finish for a, b, _ in matches) and sum(b-a for a, b, _ in matches) == finish-cursor
        start = min((float(word['start']) for _, _, word in matches), default=previous)
        end = max((float(word['end']) for _, _, word in matches), default=start)
        probability = min((float(word.get('probability', 0)) for _, _, word in matches), default=0)
        valid = valid and end > start and start >= previous - .03 and end <= seconds + .05 and probability >= .08
        start = max(previous, min(seconds, start))
        end = max(start, min(seconds, end))
        result.append({'text': text, 'start': round(start, 3), 'end': round(end, 3), 'probability': round(probability, 4), 'aligned': valid})
        bad += not valid
        previous = end
        cursor = finish
    if wanted != received and bad == len(original):
        raise ValueError('Too many lyrics could not be aligned to the singing. Correct the extracted words before exporting.')
    output, index = [], 0
    for cue in cues:
        count = len(cue['text'].split())
        words = result[index:index+count]
        index += count
        if not words:
            raise ValueError('A lyric line has no words. Review the words before exporting.')
        if words[-1]['end'] <= words[0]['start']:
            # Preserve the supplied line, but never invent individual word times.
            before = output[-1]['end'] if output else 0
            after = result[index]['start'] if index < len(result) else seconds
            start = max(before, min(seconds, float(cue.get('start', words[0]['start']))))
            end = min(after, seconds, float(cue.get('end', start)))
            if end <= start:
                start = end = max(before, min(after, words[0]['start']))
            for word in words:
                word.update(start=round(start, 3), end=round(start, 3), aligned=False)
            output.append({'start': round(start, 3), 'end': round(end, 3), 'text': cue['text'], 'words': words,
                           'word_timing': 'supplied-line-timing' if end > start else 'unavailable'})
        else:
            output.append({'start': words[0]['start'], 'end': words[-1]['end'], 'text': cue['text'], 'words': words, 'word_timing': 'forced-alignment'})
    return output, bad

def opening_window(cues, seconds):
    """Limit a second acoustic pass to the opening; later anchors stay fixed."""
    selected = []
    for cue in cues[:2]:
        if cue['end'] - cues[0]['start'] > 28:
            break
        selected.append(cue)
    if not selected:
        return None
    start = max(0, selected[0]['start'] - 3)
    end = min(seconds, selected[-1]['end'] + .25)
    if len(cues) > len(selected):
        end = min(end, cues[len(selected)]['start'])
    return len(selected), start, end

def merge_opening(cues, segments, seconds, count, offset):
    """Accept verified local word alignment, never a fixed/global time shift."""
    shifted = []
    for segment in segments:
        shifted.append({'words': [{**word, 'start': float(word['start']) + offset,
                                  'end': float(word['end']) + offset}
                                 for word in segment.get('words', [])]})
    candidate, bad = restore_words(cues[:count], shifted, seconds)
    old_words = [w for cue in cues[:count] for w in cue['words']]
    new_words = [w for cue in candidate for w in cue['words']]
    if bad or any(abs(a[edge] - b[edge]) > 3 for a, b in zip(old_words, new_words) for edge in ('start', 'end')):
        raise ValueError('Opening words need timing review.')
    if sum(w['probability'] for w in new_words) < sum(w['probability'] for w in old_words) - .1 * len(new_words):
        raise ValueError('Opening alignment did not retain word confidence.')
    if count < len(cues) and candidate[-1]['end'] > cues[count]['start']:
        raise ValueError('Opening alignment crossed the next lyric anchor.')
    return candidate + cues[count:]

def opening_phrase_window(audio, rate, cues):
    """Use vocal silence only to crop context, never to guess word times."""
    words = cues[0]['words']
    if len(words) < 5:
        return None
    step = max(1, round(rate * .02))
    origin = max(0, words[0]['start'] - 3)
    stop = min(len(audio) / rate, cues[0]['end'])
    frames = [(i / rate, (sum(float(v) ** 2 for v in audio[i:i+step]) / len(audio[i:i+step])) ** .5)
              for i in range(round(origin * rate), round(stop * rate), step)]
    threshold = max(.002, max((rms for _, rms in frames), default=0) * .05)
    quiet = None
    for time, rms in frames:
        if time < words[0]['start'] + 2:
            continue
        if rms < threshold:
            if quiet is None:
                quiet = time
            continue
        if quiet is not None and time - quiet >= .65:
            # A pause identifies a phrase boundary; the model supplies all
            # word timestamps inside the independently aligned audio crop.
            for index in range(3, len(words) - 1):
                if words[index]['start'] < quiet and words[index+1]['start'] >= time - .2:
                    return index + 1, origin, (quiet + time) / 2
        quiet = None
    return None

def refine_first_phrase(model, audio, rate, cues, language):
    window = opening_phrase_window(audio, rate, cues)
    if window is None:
        return cues, False
    count, start, end = window
    original = cues[0]['words'][:count]
    text = ' '.join(w['text'] for w in original)
    local = model.align(audio[round(start * rate):round(end * rate)], text, language=language,
                        original_split=True, regroup=False, verbose=None, vad=False,
                        max_word_dur=8.0, word_dur_factor=None, failure_threshold=.25)
    if local is None:
        raise ValueError('Review the opening phrase before exporting.')
    prefix = {'text': text, 'start': original[0]['start'], 'end': original[-1]['end'], 'words': original}
    suffix = {**cues[0], 'start': cues[0]['words'][count]['start']}
    updated = merge_opening([prefix, suffix], local.to_dict()['segments'], len(audio) / rate, 1, start)[0]['words']
    first = {**cues[0], 'words': updated + cues[0]['words'][count:], 'start': updated[0]['start']}
    return [first] + cues[1:], True

def refine_opening(model, audio, rate, cues, language):
    window = opening_window(cues, len(audio) / rate)
    if window is None:
        return cues, {'status': 'review-needed', 'reason': 'Opening phrase exceeds local alignment window.'}
    count, start, end = window
    local = model.align(audio[round(start * rate):round(end * rate)],
                        '\n'.join(c['text'] for c in cues[:count]), language=language,
                        original_split=True, regroup=False, verbose=None, vad=False,
                        max_word_dur=8.0, word_dur_factor=None, failure_threshold=.25)
    if local is None:
        raise ValueError('The opening lyrics could not be aligned. Review the opening words.')
    merged = merge_opening(cues, local.to_dict()['segments'], len(audio) / rate, count, start)
    merged, phrase = refine_first_phrase(model, audio, rate, merged, language)
    return merged, {'status': 'applied', 'method': 'opening-context-forced-alignment', 'lines': count, 'vocal_phrase_refined': phrase}

def alignment_windows(cues, seconds):
    groups, current = [], []
    for cue in cues:
        if current and (cue['end'] - current[0]['start'] > 22 or sum(len(c['text'].split()) for c in current) + len(cue['text'].split()) > 40):
            groups.append(current)
            current = []
        current.append(cue)
    if current:
        groups.append(current)
    return [(group, max(0, group[0]['start'] - 5), min(seconds, group[-1]['end'] + 5)) for group in groups]

def align_sections(model, audio, rate, cues, language):
    seconds = len(audio) / rate
    output = []
    for group, start, end in alignment_windows(cues, seconds):
        local = model.align(audio[round(start*rate):round(end*rate)], '\n'.join(c['text'] for c in group),
                            language=language, original_split=True, regroup=False, verbose=None, vad=False,
                            max_word_dur=8.0, word_dur_factor=None, failure_threshold=.25)
        segments = [] if local is None else local.to_dict()['segments']
        shifted = [{'words': [{**w, 'start': w['start']+start, 'end': w['end']+start} for w in segment.get('words', [])]} for segment in segments]
        try:
            restored, _ = restore_words(group, shifted, seconds)
        except ValueError:
            restored = [{**cue, 'word_timing': 'supplied-line-timing', 'words': [
                {'text': text, 'start': cue['start'], 'end': cue['start'], 'probability': 0, 'aligned': False}
                for text in cue['text'].split()]} for cue in group]
        output.extend(restored)
    # An uncertain line must not consume the next section's singing anchor.
    for index, cue in enumerate(output):
        if cue['word_timing'] != 'forced-alignment':
            before = next((c['end'] for c in reversed(output[:index]) if c['word_timing']=='forced-alignment'), 0)
            after = next((c['start'] for c in output[index+1:] if c['word_timing']=='forced-alignment'), seconds)
            cue['start'] = max(before, cue['start'])
            cue['end'] = min(after, cue['end'])
            if cue['end'] <= cue['start']:
                cue['start'] = cue['end'] = max(before, min(after, cue['start']))
                cue['word_timing'] = 'unavailable'
            for word in cue['words']:
                word.update(start=round(cue['start'], 3), end=round(cue['start'], 3), aligned=False)
    previous = 0
    for cue in output:
        if cue['word_timing'] == 'forced-alignment':
            for word in cue['words']:
                if word['start'] < previous:
                    word.update(start=previous, end=max(previous, word['end']), aligned=False)
                previous = word['end']
            cue.update(start=cue['words'][0]['start'], end=cue['words'][-1]['end'])
        else:
            previous = max(previous, cue['end'])
    return output

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--audio', required=True)
    parser.add_argument('--lyrics', required=True)
    parser.add_argument('--language', required=True)
    args = parser.parse_args()
    watchdog = threading.Timer(1800, lambda: os._exit(124))
    watchdog.daemon = True
    watchdog.start()
    import numpy as np
    import soundfile as sf
    import torch
    import stable_whisper
    audio, rate = sf.read(args.audio, dtype='float32', always_2d=True)
    if rate != 16000 or not 0 < len(audio) / rate <= 605 or not np.isfinite(audio).all():
        raise ValueError('Alignment needs a valid recording up to ten minutes.')
    with open(args.lyrics, encoding='utf-8') as source:
        cues = json.load(source)
    if not isinstance(cues, list) or not 0 < len(cues) <= 1200 or sum(len(c['text']) for c in cues) > 30000:
        raise ValueError('Invalid alignment lyrics.')
    torch.set_num_threads(6)
    model = stable_whisper.load_model('medium', device='cuda' if torch.cuda.is_available() else 'cpu', download_root=str(Path(__file__).parent / 'models'))
    print(json.dumps({'progress': 15}), flush=True)
    result = model.align(audio.mean(axis=1), '\n'.join(c['text'] for c in cues), language=args.language,
                         original_split=True, regroup=False, verbose=None, vad=False,
                         max_word_dur=8.0, word_dur_factor=None, failure_threshold=.25)
    aligned, review, strategy = None, sum(len(c['text'].split()) for c in cues), 'full-recording'
    if result is not None:
        try:
            aligned, review = restore_words(cues, result.to_dict()['segments'], len(audio) / rate)
        except ValueError:
            pass
    if aligned is None or review > sum(len(c['text'].split()) for c in cues) * .2:
        sectioned = align_sections(model, audio.mean(axis=1), rate, cues, args.language)
        section_review = sum(not w['aligned'] for c in sectioned for w in c['words'])
        if aligned is None or section_review < review:
            aligned, review, strategy = sectioned, section_review, 'bounded-sections'
    if aligned is None:
        raise ValueError('The lyrics could not be aligned to this vocal recording.')
    try:
        aligned, opening = refine_opening(model, audio.mean(axis=1), rate, aligned, args.language)
    except ValueError as error:
        opening = {'status': 'review-needed', 'reason': str(error)}
    review = sum(not w['aligned'] for c in aligned for w in c['words'])
    print(json.dumps({'result': {'alignment_strategy': strategy, 'opening_alignment': opening, 'method': 'whisper-medium-forced-alignment', 'language': args.language, 'review_words': review, 'review_lines': [{'line': i + 1, 'text': c['text'], 'timing': c['word_timing'] if c['word_timing'] != 'forced-alignment' else 'partial-word-alignment'} for i, c in enumerate(aligned) if c['word_timing'] != 'forced-alignment' or any(not w['aligned'] for w in c['words'])], 'cues': aligned}}, ensure_ascii=False), flush=True)
    watchdog.cancel()

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        import traceback
        with open(Path(__file__).parent / 'last_alignment_error.log', 'w', encoding='utf-8') as log:
            traceback.print_exc(file=log)
        message = str(error)[:300] if isinstance(error, ValueError) else 'The alignment runtime failed. Check the AI server diagnostic log.'
        print(json.dumps({'result': {'error': {'code': 'alignment-review' if isinstance(error, ValueError) else 'alignment-runtime', 'message': message}}}, ensure_ascii=False), flush=True)

