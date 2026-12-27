"""Check Cover text inputs without model loading or audio generation."""
import ast
import json
from pathlib import Path
import unittest
import unicodedata

source = Path(__file__).with_name('comfy_node.py').read_text(encoding='utf-8')
classes = ast.Module(body=[item for item in ast.parse(source).body if isinstance(item, ast.ClassDef)
                          and item.name in ('PhotoStudioArrangementText', 'PhotoStudioCoverText')], type_ignores=[])
namespace = {'json': json, 'unicodedata': unicodedata}
exec(compile(classes, 'comfy_node.py', 'exec'), namespace)


class Clip:
    def tokenize(self, description, **values):
        return values

    def encode_from_tokens_scheduled(self, tokens):
        return tokens


class CoverLanguageTests(unittest.TestCase):
    def test_language_and_user_words_are_forwarded(self):
        node = namespace['PhotoStudioCoverText']()
        result, = node.execute(Clip(), json.dumps({'bpm': 100, 'key': 'C major'}),
                               'Acoustic cover', 20, 12, 'User supplied words', 'vi')
        self.assertEqual(result['language'], 'vi')
        self.assertEqual(result['lyrics'], 'User supplied words')
        self.assertIn('vi', node.INPUT_TYPES()['optional']['language'][0])

    def test_vietnamese_diacritics_are_normalized_without_transliteration(self):
        words = 'Tiếng Việt có dấu'
        result, = namespace['PhotoStudioCoverText']().execute(Clip(), json.dumps({'bpm': 100, 'key': 'C major'}), 'Cover', 20, 12, unicodedata.normalize('NFD', words), 'vi')
        self.assertEqual(result['lyrics'], words)

    def test_legacy_jobs_keep_the_default_language(self):
        result, = namespace['PhotoStudioCoverText']().execute(
            Clip(), json.dumps({'bpm': 100, 'key': 'C major'}), 'Acoustic cover', 20, 12)
        self.assertEqual(result['language'], 'unknown')


if __name__ == '__main__':
    unittest.main()
