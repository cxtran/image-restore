"""CPU contract tests; model inference is stubbed, not a GPU quality benchmark."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

import numpy as np

sf = types.ModuleType('soundfile')
sys.modules['soundfile'] = sf
spec = importlib.util.spec_from_file_location('worker', Path(__file__).with_name('bs_roformer_worker.py'))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class WorkerContract(unittest.TestCase):
    def test_stems_preserve_timeline_and_sum_to_original_without_amplifying_quiet_audio(self):
        source = np.zeros((44100, 2), dtype=np.float32)
        source[22050:, :] = .25
        estimate = source * .4
        writes = {}

        class Separator:
            def __init__(self, **options):
                self.options = options
                assert options['output_single_stem'] == 'Vocals'
                assert options['amplification_threshold'] == 0
                assert options['mdxc_params']['batch_size'] == 1

            def load_model(self, name):
                assert name == worker.MODEL

            def separate(self, source, custom_output_names):
                return ['isolated-vocals.wav']

        module = types.ModuleType('audio_separator.separator')
        module.Separator = Separator
        def read(path, **kwargs):
            return (estimate if 'isolated-vocals' in str(path) else source).copy(), 44100
        def write(path, data, rate, **kwargs):
            self.assertEqual(rate, 44100)
            self.assertEqual(kwargs['subtype'], 'FLOAT')
            writes[Path(path).name] = data
        with tempfile.TemporaryDirectory() as folder, patch.dict(sys.modules, {
            'audio_separator': types.ModuleType('audio_separator'), 'audio_separator.separator': module
        }), patch.object(sf, 'read', read, create=True), patch.object(sf, 'write', write, create=True):
            root = Path(folder)
            for name in (worker.MODEL, worker.MODEL.replace('.ckpt', '.yaml')):
                (root / name).touch()
            worker.run('existing-upload.wav', folder, folder)
        np.testing.assert_allclose(writes['vocals.wav'], estimate)
        np.testing.assert_allclose(writes['vocals.wav'] + writes['instrumental.wav'], source)
        self.assertEqual(writes['vocals.wav'].shape, source.shape)
        self.assertFalse(writes['vocals.wav'][:22050].any())

    def test_resampling_keeps_original_duration_and_rejects_large_mismatch(self):
        source = np.zeros((48000, 2), dtype=np.float32)
        self.assertEqual(worker.aligned_mix(source, 48000, 44100, 44099).shape, (44100, 2))
        with self.assertRaisesRegex(ValueError, 'timeline'):
            worker.aligned_mix(source, 48000, 44100, 30000)


if __name__ == '__main__':
    unittest.main()
