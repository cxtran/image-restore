"""Numerical editing checks. No playable audio files are generated."""
import importlib.util
import os
import json
import shutil
import subprocess
import tempfile
import unittest
import torch
import soundfile as sf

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

    def test_zero_overlap_join_preserves_duration_and_inputs(self):
        left = {'waveform': torch.ones(1, 2, 1000) * .2, 'sample_rate': 1000}
        right = {'waveform': torch.ones(1, 2, 1000) * .3, 'sample_rate': 1000}
        joined = editing.PhotoStudioCrossfadeAudio().execute(left, right, 0)[0]['waveform']
        self.assertEqual(joined.shape[-1], 2000)
        self.assertAlmostEqual(float(joined[..., 400].mean()), .2, places=6)
        self.assertAlmostEqual(float(joined[..., 1400].mean()), .3, places=6)
        self.assertTrue(torch.equal(left['waveform'], torch.ones(1, 2, 1000) * .2))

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

    def test_mix_retains_higher_sample_rate(self):
        voice = {'waveform': torch.zeros(1, 2, 44100), 'sample_rate': 44100}
        backing = {'waveform': torch.zeros(1, 2, 48000), 'sample_rate': 48000}
        result = editing.PhotoStudioArrangementMix().execute(voice, backing, 1, 0, 0, True)[0]
        self.assertEqual(result['sample_rate'], 48000)
        self.assertEqual(result['waveform'].shape, (1, 2, 48000))

    def test_mastering_keeps_silence_silent(self):
        audio = {'waveform': torch.zeros(1, 2, 48000), 'sample_rate': 48000}
        result = editing.PhotoStudioArrangementMaster().execute(audio, -16)[0]
        self.assertTrue(torch.equal(result['waveform'], audio['waveform']))

    @unittest.skipUnless(shutil.which('ffmpeg'), 'FFmpeg is required for the measured loudness test')
    def test_mastering_meets_loudness_and_peak_target_without_changing_duration(self):
        # Nonmusical noise, used only for numerical signal-processing verification.
        samples = torch.randn((1, 2, 240000), generator=torch.Generator().manual_seed(17)) * .05
        original = samples.clone()
        result = editing.PhotoStudioArrangementMaster().execute({'waveform': samples, 'sample_rate': 48000}, -16)[0]
        self.assertTrue(torch.equal(samples, original))
        self.assertEqual(result['waveform'].shape, samples.shape)
        self.assertEqual(result['sample_rate'], 48000)
        self.assertTrue(torch.isfinite(result['waveform']).all())
        with tempfile.TemporaryDirectory() as temporary:
            filename = os.path.join(temporary, 'measured.wav')
            sf.write(filename, result['waveform'][0].numpy().T, 48000, subtype='FLOAT')
            process = subprocess.run([shutil.which('ffmpeg'), '-hide_banner', '-nostdin', '-i', filename,
                                      '-af', 'loudnorm=I=-16:TP=-2:LRA=11:print_format=json', '-f', 'null', '-'],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=60)
            measured = json.loads(process.stderr[process.stderr.rfind('{'):process.stderr.rfind('}')+1])
        self.assertAlmostEqual(float(measured['input_i']), -16, delta=.6)
        self.assertLessEqual(float(measured['input_tp']), -1.9)

    @unittest.skipUnless(shutil.which('ffmpeg'), 'FFmpeg is required for transparent mastering')
    def test_transparent_master_preserves_quiet_loud_phrasing(self):
        block = torch.randn((1, 2, 48000), generator=torch.Generator().manual_seed(21)) * .01
        samples = torch.cat([block * .2, block * .2, block, block, block * .2], -1)
        result = editing.PhotoStudioArrangementMaster().execute({'waveform': samples, 'sample_rate': 48000}, -16, 'transparent')[0]
        def contrast(wave):
            quiet = wave[..., 4800:43200].square().mean().sqrt()
            loud = wave[..., 100800:139200].square().mean().sqrt()
            return float(20 * torch.log10(loud / quiet))
        self.assertAlmostEqual(contrast(result['waveform']), contrast(samples), delta=.1)
        self.assertEqual(result['waveform'].shape, samples.shape)

    @unittest.skipUnless(shutil.which('ffmpeg'), 'FFmpeg is required for transparent mastering')
    def test_transparent_limiter_keeps_peak_timing_and_bounds_amplification(self):
        samples = torch.randn((1, 2, 144000), generator=torch.Generator().manual_seed(22)) * .001
        samples[..., 48000] = .9
        result = editing.PhotoStudioArrangementMaster().execute({'waveform': samples, 'sample_rate': 48000}, -16, 'transparent')[0]['waveform']
        self.assertEqual(result.shape, samples.shape)
        self.assertLessEqual(abs(int(result[0, 0].abs().argmax()) - 48000), 1)
        self.assertLessEqual(float(result.abs().max()), .8)
        before = samples[..., 96000:120000].square().mean().sqrt()
        after = result[..., 96000:120000].square().mean().sqrt()
        self.assertLessEqual(float(20 * torch.log10(after / before)), 12.1)

if __name__ == '__main__':
    unittest.main()
