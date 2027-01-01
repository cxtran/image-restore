param(
    [switch]$PrepareOnly
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Push-Location $PSScriptRoot
$bundle = Join-Path ([System.IO.Path]::GetTempPath()) ('polaris-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $bundle | Out-Null
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed with exit code $LASTEXITCODE" }
}
try {
    # Package current tracked working files, including edits not yet committed.
    $files = @(git -c core.quotepath=false ls-files)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot list project files.' }
    $files = @($files | Where-Object {
        $_ -notmatch '(^|/)(\.git|node_modules|uploads|data|infrastructure-audit)(/|$)' -and
        $_ -notmatch '(^|/)\.env($|\.)' -and
        $_ -notmatch '(^|/)(infrastructure-audit-.*\.zip|maintenance-results-.*\.md)$' -and
        $_ -notmatch '\.(log|pem|key)$' -and (Test-Path -LiteralPath $_ -PathType Leaf)
    })
    if ($files -notcontains 'Dockerfile') { throw 'Dockerfile missing from deployment bundle.' }
    $list = Join-Path $bundle 'files.txt'
    [System.IO.File]::WriteAllLines($list, $files, [System.Text.UTF8Encoding]::new($false))
    $archive = Join-Path $bundle 'source.tgz'
    Invoke-Checked tar @('-czf', $archive, '-T', $list)
    if ($PrepareOnly) {
        Write-Host "Verified deployment bundle: $($files.Count) files. No remote changes made."
        return
    }
    $release = 'release-' + (Get-Date -AsUTC -Format 'yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
    $remote = 'cxtran@10.0.0.4'
    $directory = '/volume1/docker/image-restore-polaris'
    Invoke-Checked ssh @('-o', 'BatchMode=yes', $remote, "mkdir -p '$directory/$release'")
    Invoke-Checked scp @('-O', $archive, "${remote}:$directory/$release/source.tgz")
    $script = @'
set -eu
cd /volume1/docker/image-restore-polaris
D=/var/packages/ContainerManager/target/usr/bin/docker
RELEASE=__RELEASE__
IMAGE=image-restore-polaris:$RELEASE
test -f .env
test -f compose.yml
# Never use the development database for this site.
grep -Eq '^[[:space:]]+DB_NAME: studio[[:space:]]*$' compose.yml
mkdir "$RELEASE/app"
tar -xzf "$RELEASE/source.tgz" -C "$RELEASE/app"
"$D" build -t "$IMAGE" "$RELEASE/app"
cp compose.yml "$RELEASE/compose.before.yml"
sed "s|^[[:space:]]*image: image-restore-polaris:.*|    image: $IMAGE|" compose.yml > "$RELEASE/compose.next.yml"
cp "$RELEASE/compose.next.yml" compose.yml
if ! "$D" compose config --quiet || ! "$D" compose up -d --no-deps app; then
    cp "$RELEASE/compose.before.yml" compose.yml
    "$D" compose up -d --no-deps app
    exit 1
fi
healthy=false
for attempt in $(seq 1 30); do
    if curl --fail --silent http://127.0.0.1:4011/ -o /dev/null; then healthy=true; break; fi
    sleep 1
done
if [ "$healthy" != true ]; then
    cp "$RELEASE/compose.before.yml" compose.yml
    "$D" compose up -d --no-deps app
    echo 'Health check failed; previous app image restored.' >&2
    exit 1
fi
# Keep previous source and release image available for rollback.
if [ -d app ]; then mv app "$RELEASE/app.before"; fi
mv "$RELEASE/app" app
"$D" compose ps app
echo "Deployed $IMAGE to Polaris."
'@
    $script = $script.Replace('__RELEASE__', $release).Replace("`r`n", "`n")
    $script | & ssh -o BatchMode=yes $remote 'sh -s'
    if ($LASTEXITCODE -ne 0) { throw 'Polaris deployment failed; review output above.' }
} finally {
    # Delete only the exact temporary files created by this script.
    foreach ($name in @('files.txt', 'source.tgz')) {
        $file = Join-Path $bundle $name
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
    Remove-Item -LiteralPath $bundle
    Pop-Location
}
