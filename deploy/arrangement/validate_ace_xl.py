"""Check installed XL architecture support without inference or GPU allocation."""
import json
from pathlib import Path
import sys

variants = sys.argv[1:] or ["turbo", "sft"]
if any(variant not in ("turbo", "sft") for variant in variants):
    raise ValueError("Choose turbo or sft")
sys.argv = [sys.argv[0], "--cpu"]
sys.path.insert(0, r"C:\Users\cxtra\ComfyUI-Installs\ComfyUI\ComfyUI")

import torch
from safetensors import safe_open
from comfy import model_detection

ROOT = Path(r"C:\ComfyUI-Files\models\diffusion_models")
for variant in variants:
    filename = "acestep_v1.5_xl_%s_bf16.safetensors" % variant
    path = ROOT / filename
    if not path.exists():
        raise RuntimeError("Model installation is incomplete: " + filename)
    with safe_open(path, framework="pt", device="cpu") as source:
        # Shape-only meta tensors let native ComfyUI detect the architecture
        # without loading 10 GB of weights or competing with an active GPU job.
        state = {key: torch.empty(source.get_slice(key).get_shape(),
                                  dtype=torch.bfloat16, device="meta")
                 for key in source.keys()}
        config = model_detection.model_config_from_unet(state, "", metadata=source.metadata())
    if config is None or "ace" not in type(config).__name__.lower():
        raise RuntimeError("Native ComfyUI did not recognize ACE model: " + filename)
    print(json.dumps({"model": filename, "architecture": type(config).__name__,
                      "tensor_count": len(state), "gpu_inference": False}), flush=True)
