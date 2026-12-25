param(
  [string]$RuntimeRoot='C:\Photokia-ASR',
  [string]$ComfyFiles='C:\ComfyUI-Files'
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
New-Item -ItemType Directory -Force -Path $RuntimeRoot | Out-Null
$python=Join-Path $RuntimeRoot '.venv\Scripts\python.exe'
if(!(Test-Path -LiteralPath $python)){
  & (Join-Path $ComfyFiles '.venv\Scripts\python.exe') -m venv (Join-Path $RuntimeRoot '.venv')
  if($LASTEXITCODE -ne 0){throw 'Could not create the separate ASR environment'}
}
Set-Content -LiteralPath (Join-Path $RuntimeRoot '.venv\Lib\site-packages\comfy-torch.pth') -Value (Join-Path $ComfyFiles '.venv\Lib\site-packages')
& $python -m pip install -r (Join-Path $PSScriptRoot 'extra-requirements.txt') hf_xet
if($LASTEXITCODE -ne 0){throw 'Could not install the isolated ASR dependencies'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'extra_worker.py') -Destination (Join-Path $RuntimeRoot 'extra_worker.py') -Force
$env:PHOTOKIA_ASR_ROOT=$RuntimeRoot
$env:HF_HUB_DOWNLOAD_TIMEOUT='120'
$env:HF_XET_HIGH_PERFORMANCE='1'
& $python -c "import os; from pathlib import Path; from huggingface_hub import snapshot_download; root=Path(os.environ['PHOTOKIA_ASR_ROOT'])/'models'; models=[('kelvinbksoh/whisper-large-v2-vietnamese-lyrics-transcription','vietlyrics-large-v2'),('Qwen/Qwen3-ASR-1.7B','qwen3-asr-1.7b')]; [snapshot_download(repo,local_dir=str(root/name),allow_patterns=['*.json','*.txt','*.safetensors','README.md','LICENSE*'],max_workers=3) for repo,name in models]; from qwen_asr import Qwen3ASRModel; print('Additional ASR models and runtime ready')"
if($LASTEXITCODE -ne 0){throw 'Additional ASR checkpoint setup failed'}
Write-Output 'Install the updated comfy_node.py and restart ComfyUI only when its queue is idle.'
