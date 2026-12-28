"""Install only the two official ACE XL diffusion weights; no runtime changes.

Run with ComfyUI's Python on PowerSpec. Downloads are resumable and become
visible to loaders only after their published size and SHA-256 match.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import time
import urllib.request

ROOT = Path(r"C:\ComfyUI-Files\models\diffusion_models")
MODELS = [
    ("acestep_v1.5_xl_turbo_bf16.safetensors", 9974719892,
     "86a1afb0a1f711f0e3304ff65d874df3ae6783db683dcf982513fb9b6d14ae71"),
    ("acestep_v1.5_xl_sft_bf16.safetensors", 9974719930,
     "3c05ae268353b3540fb1fd7db4fd77ffbda9802ec641b624e15648e030ecf3ce"),
]
BASE = "https://huggingface.co/Comfy-Org/ace_step_1.5_ComfyUI_files/resolve/main/split_files/diffusion_models/"


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(8 * 1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    required = sum(size for name, size, _ in MODELS if not (ROOT / name).exists())
    if shutil.disk_usage(ROOT).free < required + 10 * 1024**3:
        raise RuntimeError("Insufficient free space for models plus 10 GiB reserve")
    for name, size, sha in MODELS:
        target = ROOT / name
        partial = ROOT / (name + ".partial")
        if target.exists():
            if target.stat().st_size != size or digest(target) != sha:
                raise RuntimeError("Existing model does not match official hash: " + name)
            print(json.dumps({"model": name, "status": "already verified"}), flush=True)
            continue
        for attempt in range(8):
            try:
                offset = partial.stat().st_size if partial.exists() else 0
                if offset > size:
                    raise RuntimeError("Oversized partial file: " + name)
                if offset < size:
                    request = urllib.request.Request(BASE + name + "?download=true",
                        headers={"Range": "bytes=%d-" % offset} if offset else {})
                    with urllib.request.urlopen(request, timeout=90) as response:
                        if offset and response.status != 206:
                            offset = 0  # Server ignored Range: safely restart partial.
                        last = time.monotonic()
                        with partial.open("ab" if offset else "wb") as output:
                            while chunk := response.read(8 * 1024 * 1024):
                                output.write(chunk)
                                offset += len(chunk)
                                if offset > size:
                                    raise RuntimeError("Response exceeds official size")
                                if time.monotonic() - last >= 15:
                                    print(json.dumps({"model": name, "bytes": offset,
                                        "percent": round(offset / size * 100, 1)}), flush=True)
                                    last = time.monotonic()
                if partial.stat().st_size != size:
                    raise RuntimeError("Incomplete download")
                print(json.dumps({"model": name, "status": "verifying SHA-256"}), flush=True)
                if digest(partial) != sha:
                    raise RuntimeError("SHA-256 mismatch; partial retained for inspection")
                os.rename(partial, target)
                print(json.dumps({"model": name, "status": "installed", "sha256": sha}), flush=True)
                break
            except Exception as error:
                print(json.dumps({"model": name, "attempt": attempt + 1,
                    "error": str(error)}), flush=True)
                if attempt == 7 or "SHA-256" in str(error):
                    raise
                time.sleep(min(30, 2 ** attempt))
    print("ACE XL installation complete; existing models/runtime unchanged.", flush=True)


if __name__ == "__main__":
    main()
