import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('alignment_worker', pathlib.Path(__file__).with_name('alignment_worker.py'))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class AlignmentTests(unittest.TestCase):
    def test_original_accents_and_real_pauses_are_preserved(self):
        cues = [{'text': 'Tiếng Việt.'}]
        segments = [{'words': [{'word': ' Tiếng', 'start': 1.2, 'end': 1.6, 'probability': .9}, {'word': ' Việt.', 'start': 2.5, 'end': 3.1, 'probability': .95}]}]
        aligned, bad = worker.restore_words(cues, segments, 4)
        self.assertEqual(bad, 0)
        self.assertEqual(aligned[0]['start'], 1.2)
        self.assertEqual(aligned[0]['words'][1]['start'], 2.5)
        self.assertEqual(aligned[0]['text'], 'Tiếng Việt.')

    def test_rewritten_words_are_rejected(self):
        with self.assertRaises(ValueError):
            worker.restore_words([{'text': 'Tiếng Việt.'}], [{'words': [{'word': 'Other words', 'start': 0, 'end': 2}]}], 4)

    def test_one_model_span_is_not_distributed_into_guessed_word_times(self):
        aligned, bad = worker.restore_words([{'text': 'Tiếng Việt.'}], [{'words': [{'word': 'Tiếng Việt.', 'start': 1, 'end': 2, 'probability': .95}]}], 4)
        self.assertEqual(bad, 2)
        self.assertFalse(any(w['aligned'] for w in aligned[0]['words']))

    def test_opening_pass_restores_audio_origin_and_keeps_later_anchors(self):
        cues = [{'text': 'Tiếng Việt.', 'start': 13, 'end': 16, 'words': [
            {'text': 'Tiếng', 'start': 13, 'end': 14, 'probability': .9},
            {'text': 'Việt.', 'start': 14, 'end': 16, 'probability': .9}]},
            {'text': 'Sau đó', 'start': 20, 'end': 24, 'words': []}]
        segments = [{'words': [{'word': 'Tiếng', 'start': 2.4, 'end': 3.4, 'probability': .95},
                               {'word': 'Việt.', 'start': 3.5, 'end': 5.5, 'probability': .95}]}]
        result = worker.merge_opening(cues, segments, 30, 1, 10)
        self.assertEqual(result[0]['start'], 12.4)
        self.assertEqual(result[0]['words'][1]['start'], 13.5)
        self.assertIs(result[1], cues[1])
        self.assertEqual(worker.opening_window(cues, 30), (2, 10, 24.25))
        segments[0]['words'][0]['start'] = 0
        with self.assertRaises(ValueError):
            worker.merge_opening(cues, segments, 30, 1, 0)

    def test_silence_crops_opening_phrase_without_distributing_word_times(self):
        audio = [0.1] * 1800
        audio[1200:1300] = [0.0001] * 100
        words = [{'text': str(i), 'start': 5 + i, 'end': 6 + i} for i in range(10)]
        words[7]['start'] = 11.9
        words[8]['start'] = 13.1
        cues = [{'start': 5, 'end': 16, 'words': words}]
        window = worker.opening_phrase_window(audio, 100, cues)
        self.assertEqual(window[0], 8)
        self.assertEqual(window[1], 2)
        self.assertAlmostEqual(window[2], 12.5)
        audio[1200:1300] = [0.1] * 100
        self.assertIsNone(worker.opening_phrase_window(audio, 100, cues))

    def test_unaligned_tail_keeps_supplied_line_without_fabricated_word_times(self):
        cues = [{'text': 'one two three four', 'start': 0, 'end': 4}, {'text': 'unknown', 'start': 5, 'end': 8}]
        words = [{'word': text, 'start': i, 'end': i+1, 'probability': .95} for i, text in enumerate(cues[0]['text'].split())]
        words.append({'word': 'unknown', 'start': 10, 'end': 10, 'probability': .001})
        result, bad = worker.restore_words(cues, [{'words': words}], 10)
        self.assertEqual(bad, 1)
        self.assertEqual(result[1]['word_timing'], 'supplied-line-timing')
        self.assertEqual((result[1]['start'], result[1]['end']), (5, 8))
        self.assertEqual(result[1]['words'][0]['start'], result[1]['words'][0]['end'])
        self.assertFalse(result[1]['words'][0]['aligned'])
        cues[1].update(start=1, end=3)
        result, _ = worker.restore_words(cues, [{'words': words}], 10)
        self.assertEqual(result[1]['word_timing'], 'unavailable')
        self.assertEqual(result[1]['start'], result[1]['end'])

    def test_dropped_model_segment_is_retained_for_review_without_word_reconstruction(self):
        cues = [{'text': 'one two three four', 'start': 0, 'end': 4}, {'text': 'missing', 'start': 5, 'end': 6}, {'text': 'later words', 'start': 7, 'end': 9}]
        segments = [{'words': [{'word': word, 'start': i, 'end': i+1, 'probability': .95} for i, word in enumerate(cues[0]['text'].split())]},
                    {'words': [{'word': 'later', 'start': 7, 'end': 8, 'probability': .95}, {'word': 'words', 'start': 8, 'end': 9, 'probability': .95}]}]
        result, bad = worker.restore_words(cues, segments, 10)
        self.assertEqual(bad, 1)
        self.assertEqual(result[1]['text'], 'missing')
        self.assertEqual(result[1]['word_timing'], 'supplied-line-timing')
        self.assertFalse(result[1]['words'][0]['aligned'])
        self.assertEqual(result[2]['start'], 7)

    def test_small_model_rewrite_does_not_replace_supplied_text_or_invent_word_timing(self):
        cues = [{'text': 'one two three four five six', 'start': 0, 'end': 8}]
        words = [{'word': word, 'start': i, 'end': i+1, 'probability': .95} for i, word in enumerate('one two OTHER four five six'.split())]
        result, bad = worker.restore_words(cues, [{'words': words}], 10)
        self.assertEqual(result[0]['text'], cues[0]['text'])
        self.assertEqual(result[0]['words'][2]['text'], 'three')
        self.assertFalse(result[0]['words'][2]['aligned'])
        self.assertEqual(result[0]['words'][2]['start'], result[0]['words'][2]['end'])
        self.assertEqual(result[0]['words'][3]['start'], 3)

    def test_partial_alignment_can_export_without_inventing_uncertain_timestamps(self):
        cues = [{'text': 'one two three four five six', 'start': 0, 'end': 9}]
        words = [{'word': text, 'start': i, 'end': i+1, 'probability': .95 if i < 3 else .001} for i, text in enumerate(cues[0]['text'].split())]
        result, bad = worker.restore_words(cues, [{'words': words}], 10)
        self.assertEqual(bad, 3)
        self.assertEqual(sum(w['aligned'] for w in result[0]['words']), 3)
        self.assertEqual(result[0]['text'], cues[0]['text'])

    def test_section_windows_bound_drift_and_keep_supplied_text(self):
        cues = [{'start': 30, 'end': 40, 'text': 'one two'}, {'start': 40, 'end': 48, 'text': 'three four'}, {'start': 48, 'end': 60, 'text': 'five six'}]
        windows = worker.alignment_windows(cues, 65)
        self.assertEqual(len(windows), 2)
        self.assertEqual(windows[0][1:], (25, 53))
        self.assertEqual(windows[1][1:], (43, 65))
        self.assertEqual([c['text'] for group, _, _ in windows for c in group], [c['text'] for c in cues])

if __name__ == '__main__':
    unittest.main()
