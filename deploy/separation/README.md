# Vocal separation models

The Studio Separate vocals panel supports Demucs (Fast, existing default) and
ViperX BS-RoFormer (High quality). A job snapshots its model; retry keys cannot
be reused with a different model. Old jobs remain Demucs and keep their files.
There is no automatic model substitution and no automatic reprocessing of songs.

## Activate BS-RoFormer on the AI server

The application deployment does not install GPU workers on 10.0.0.20. Copy this
entire directory to that machine, open PowerShell there and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-bs-roformer.ps1
```

The installer requires an idle ComfyUI queue.
The default ComfyUI endpoint is `http://127.0.0.1:8000`, matching the AI server;
override `-ComfyUrl` for another installation. CUDA availability is checked before
publishing the node.

The installer creates
`C:\PhotoStudio-BSRoFormer\.venv`, installs pinned audio-separator 0.49.2, downloads
the ViperX ep317 vocal checkpoint and its config through the package's model
registry, and validates loading the model. Its `.pth` reuses the existing CUDA
torch from ComfyUI without installing into ComfyUI or the Demucs environment.
The updated custom node is copied only after model loading succeeds; the previous
node is backed up. Non-default paths are supported by script parameters and
`PHOTO_STUDIO_BS_ROFORMER_ROOT` in the ComfyUI launch environment.

Restart ComfyUI when idle, then click **Refresh models** in Separate vocals.
The high-quality option is enabled only when the AI server advertises the typed
`PhotoStudioSeparateVocalsBSRoformer` node, which requires the runtime, worker,
checkpoint, config and ready marker to be present. Before installation it is
shown as unavailable; requesting it directly is rejected before accepting a job.

## Processing and validation

Installed and activated on POWERSPEC (10.0.0.20) January 2, 2027 UTC:
audio-separator 0.49.2, ViperX ep317 checkpoint (639,331,213 bytes), isolated runtime
at `C:\PhotoStudio-BSRoFormer`. Existing CUDA PyTorch 2.9.1+cu130 is reused;
ComfyUI and Demucs packages were not modified. The previous node is retained as
`__init__.py.before-bs-roformer.bak`. ComfyUI was restarted using its existing
scheduled task only after two idle-queue checks. Both Creative and Polaris report
Demucs and BS-RoFormer available through their normal model-discovery controller.

Validation included the two Python worker contract tests, both backend separation
model tests, and real RTX 5070 Ti inference on three seconds of synthetic noise
with a silent intro. GPU execution took 6.2 seconds including model loading;
both stems retained all 132,300 stereo frames at 44.1 kHz, and reconstruction error
was below 6e-11. This is a functional test, not a music quality benchmark. Optional
ONNX CUDA-provider warnings do not affect this PyTorch-based BS-RoFormer model;
the existing CUDA stack was retained. No user songs were processed during setup.

BS-RoFormer processes the existing upload with batch size 1, overlap 8, and the
checkpoint's segment length, using autocast on compatible hardware. It preserves
the source timeline and relative levels; quiet intros are retained. Instrumental
is source minus the estimated vocals, with one shared peak scale if necessary.
Both stems use the existing private MP3 output/download/reference workflow.
There is no synthesis, silence gate, leading trim, or generation of missing audio.
Separation artifacts and instrument bleed may remain.

Backend and browser tests cover model routing, ownership, retries, unavailable
workers, legacy results, downloading and voice references. Python contract tests
cover duration, channel layout, silent intro and mixture reconstruction using a
stubbed model. GPU speed, memory use and quality must be checked after installation
on the target GPU; CPU contract tests are not an inference benchmark.

Sources: [ViperX checkpoint listing](https://github.com/ZFTurbo/Music-Source-Separation-Training/blob/main/docs/pretrained_models.md),
[audio-separator](https://github.com/nomadkaraoke/python-audio-separator).
