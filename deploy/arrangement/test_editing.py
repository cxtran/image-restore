"""Numerical editing checks. No playable audio files are generated."""
import importlib.util
import os
import unittest
import torch

spec = importlib.util.spec_from_file_location('editing', os.path.join(os.path.dirname(__file__), 'comfy_node.py'))
editing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(editing)

class EditingTests(unittest.TestCase):
    def test_original_vocal_samples_and_timing_are_retained(self):
        samples = torch.zeros(1, 2, 1000)
        samples[..., 311] = .25
        source = {'waveform': samples, 'sample_rate': 1000}
        silence = {'waveform': torch.zeros_like(samples), 'sample_rate': 1000}
        result = editing.PhotoStudioArrangementMix().execute(source, silence, 1, 0, -6)[0]
        self.assertTrue(torch.equal(result['waveform'], samples))

    def test_crossfade_duration_and_samples(self):
        left = {'waveform': torch.zeros(1, 2, 2000), 'sample_rate': 1000}
        right = {'waveform': torch.ones(1, 2, 2000) * .2, 'sample_rate': 1000}
        result = editing.PhotoStudioCrossfadeAudio().execute(left, right, .5)[0]['waveform']
        self.assertEqual(result.shape[-1], 3500)
        self.assertEqual(float(result[..., 1000].max()), 0)
        self.assertAlmostEqual(float(result[..., -1].mean()), .2, places=6)

    def test_missing_material_is_rejected(self):
        with self.assertRaises(ValueError):
            editing.fit({'waveform': torch.zeros(1, 2, 1000), 'sample_rate': 1000}, 4)

    def test_peak_protection(self):
        audio = {'waveform': torch.ones(1, 2, 1000) * .8, 'sample_rate': 1000}
        result = editing.PhotoStudioArrangementMix().execute(audio, audio, 1, 0, 0)[0]
        self.assertLessEqual(float(result['waveform'].abs().max()), .981)

if __name__ == '__main__':
    unittest.main()
