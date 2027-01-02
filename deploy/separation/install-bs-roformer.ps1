param(
    [string]$RuntimeRoot='C:\PhotoStudio-BSRoFormer',
    [string]$ComfyFiles='C:\ComfyUI-Files',
    [string]$ComfyUrl='http://127.0.0.1:8000'
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$queue=Invoke-RestMethod ($ComfyUrl.TrimEnd('/')+'/queue')
if(@($queue.queue_running).Count -or @($queue.queue_pending).Count){throw 'Wait for the ComfyUI queue to become idle before installing.'}
New-Item -ItemType Directory -Force -Path $RuntimeRoot | Out-Null
$python=Join-Path $RuntimeRoot '.venv\Scripts\python.exe'
if(!(Test-Path -LiteralPath $python)){
    & (Join-Path $ComfyFiles '.venv\Scripts\python.exe') -m venv (Join-Path $RuntimeRoot '.venv')
    if($LASTEXITCODE -ne 0){throw 'Could not create the isolated BS-RoFormer environment.'}
}
# Reuse the installed CUDA torch without changing ComfyUI or the Demucs runtime.
Set-Content -LiteralPath (Join-Path $RuntimeRoot '.venv\Lib\site-packages\comfy-torch.pth') -Value (Join-Path $ComfyFiles '.venv\Lib\site-packages')
& $python -m pip --disable-pip-version-check install -r (Join-Path $PSScriptRoot 'bs-roformer-requirements.txt')
if($LASTEXITCODE -ne 0){throw 'BS-RoFormer dependency installation failed.'}
& $python -c "import torch; assert torch.cuda.is_available(), 'CUDA is unavailable in the BS-RoFormer runtime'; print('CUDA runtime validated:', torch.cuda.get_device_name(0))"
if($LASTEXITCODE -ne 0){throw 'BS-RoFormer CUDA validation failed; the ComfyUI node was not changed.'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bs_roformer_worker.py') -Destination (Join-Path $RuntimeRoot 'bs_roformer_worker.py') -Force
$queue=Invoke-RestMethod ($ComfyUrl.TrimEnd('/')+'/queue')
if(@($queue.queue_running).Count -or @($queue.queue_pending).Count){throw 'ComfyUI became busy; checkpoint validation is deferred until the queue is idle.'}
$env:PHOTO_STUDIO_BS_ROFORMER_INSTALL_ROOT=$RuntimeRoot
& $python -c "import os,json; from pathlib import Path; from audio_separator.separator import Separator; root=Path(os.environ['PHOTO_STUDIO_BS_ROFORMER_INSTALL_ROOT']); s=Separator(model_file_dir=str(root/'models'),output_dir=str(root/'validation'),use_autocast=True,mdxc_params={'segment_size':256,'override_model_segment_size':False,'batch_size':1,'overlap':8,'pitch_shift':0}); s.load_model('model_bs_roformer_ep_317_sdr_12.9755.ckpt'); (root/'ready.json').write_text(json.dumps({'model':'bs-roformer','checkpoint':'model_bs_roformer_ep_317_sdr_12.9755.ckpt','audio_separator':'0.49.2'})); print('BS-RoFormer checkpoint and runtime validated')"
if($LASTEXITCODE -ne 0){throw 'BS-RoFormer checkpoint validation failed.'}
$node=Join-Path $ComfyFiles 'custom_nodes\photo_studio_separation\__init__.py'
if(Test-Path -LiteralPath $node){Copy-Item -LiteralPath $node -Destination ($node+'.before-bs-roformer.bak') -Force}
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $node) | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'comfy_node.py') -Destination $node -Force
if($RuntimeRoot -ne 'C:\PhotoStudio-BSRoFormer'){
    Write-Output "Set PHOTO_STUDIO_BS_ROFORMER_ROOT=$RuntimeRoot in the ComfyUI launch environment."
}
Write-Output 'Installed. Restart ComfyUI when its queue is idle, then click Refresh models in Separate vocals.'
