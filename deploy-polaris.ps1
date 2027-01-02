param(
    [switch]$PrepareOnly,
    [switch]$WithYoutubeAudio,
    [switch]$Backup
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
    # Include new module files without staging the user's working tree.
    $files = @(git -c core.quotepath=false ls-files --cached --others --exclude-standard)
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
WITH_AUDIO=__WITH_AUDIO__
BACKUP=__BACKUP__
if [ "$WITH_AUDIO" = true ]; then
    "$D" build -f "$RELEASE/app/deploy/youtube-audio/Dockerfile" -t "image-restore-polaris-audio:$RELEASE" "$RELEASE/app"
    "$D" run --rm --network none --cpuset-cpus 0-1 --memory 1536m --pids-limit 96 --init --read-only --tmpfs /tmp:size=64m,noexec,nosuid --cap-drop ALL --security-opt no-new-privileges:true --entrypoint node "image-restore-polaris-audio:$RELEASE" -e 'console.log("Worker runtime preflight passed.")' < /dev/null
fi
if [ "$WITH_AUDIO" = true ] || [ "$BACKUP" = true ]; then
    # Snapshot both the dedicated Studio database and its matching media.
    mkdir -m 700 "$RELEASE/backup"
    "$D" compose exec -T app node -e 'const quote = s => "\"" + s.replace(/\\/g,"\\\\").replace(/"/g,"\\\"") + "\""; process.stdout.write("[client]\nuser=" + quote(process.env.DB_USER) + "\npassword=" + quote(process.env.DB_PASSWORD) + "\n");' < /dev/null | "$D" exec -i mariadb-server sh -c 'set -eu; umask 077; f=$(mktemp); trap '\''rm -f "$f"'\'' EXIT; cat > "$f"; mariadb-dump --defaults-extra-file="$f" --single-transaction --triggers studio' > "$RELEASE/backup/studio.sql"
    test -s "$RELEASE/backup/studio.sql"
    "$D" compose exec -T app tar -C /app -czf - data uploads < /dev/null > "$RELEASE/backup/media.tgz"
    chmod 600 "$RELEASE/backup/studio.sql" "$RELEASE/backup/media.tgz"
fi
"$D" build -t "$IMAGE" "$RELEASE/app"
cp compose.yml "$RELEASE/compose.before.yml"
HAD_OVERRIDE=false
if [ -f compose.override.yml ]; then cp compose.override.yml "$RELEASE/compose.override.before.yml"; HAD_OVERRIDE=true; fi
ROLLOUT=false
SUCCESS=false
rollback() {
    if [ "$ROLLOUT" = true ] && [ "$SUCCESS" != true ]; then
        if [ "$WITH_AUDIO" = true ]; then "$D" compose stop youtube-audio-worker || true; fi
        cp "$RELEASE/compose.before.yml" compose.yml
        if [ "$HAD_OVERRIDE" = true ]; then cp "$RELEASE/compose.override.before.yml" compose.override.yml; else rm -f compose.override.yml; fi
        "$D" compose up -d --no-deps app
        if [ "$HAD_OVERRIDE" = true ] && [ "$WITH_AUDIO" = true ]; then "$D" compose up -d --no-deps youtube-audio-worker || true; fi
        echo 'Deployment failed; previous application configuration restored.' >&2
    fi
}
trap rollback EXIT
ROLLOUT=true
if [ "$WITH_AUDIO" = true ]; then
    # Refuse to overwrite an unrelated operator override.
    if [ "$HAD_OVERRIDE" = true ]; then grep -q 'Photokia YouTube Audio worker' compose.override.yml; fi
    sed "s|__AUDIO_RELEASE__|$RELEASE|g" "$RELEASE/app/deploy/polaris-youtube-audio.compose.yml" > compose.override.yml
fi
sed "s|^[[:space:]]*image: image-restore-polaris:.*|    image: $IMAGE|" compose.yml > "$RELEASE/compose.next.yml"
cp "$RELEASE/compose.next.yml" compose.yml
if [ "$WITH_AUDIO" = true ]; then "$D" compose config --images | grep -Fx "image-restore-polaris-audio:$RELEASE" > /dev/null; fi
if ! "$D" compose config --quiet || ! "$D" compose up -d --no-deps app; then
    cp "$RELEASE/compose.before.yml" compose.yml
    "$D" compose up -d --no-deps app
    exit 1
fi
healthy=false
for attempt in $(seq 1 30); do
    if curl --fail --silent http://127.0.0.1:4011/health -o /dev/null; then healthy=true; break; fi
    sleep 1
done
if [ "$healthy" != true ]; then
    cp "$RELEASE/compose.before.yml" compose.yml
    "$D" compose up -d --no-deps app
    echo 'Health check failed; previous app image restored.' >&2
    exit 1
fi
if [ "$WITH_AUDIO" = true ]; then
    "$D" compose up -d --no-deps youtube-audio-worker
    worker_healthy=false
    for attempt in $(seq 1 60); do
        if "$D" compose exec -T app node -e 'const fs=require("fs");try{process.exit(Date.now()-fs.statSync("/app/data/youtube-audio/.worker-heartbeat").mtimeMs<30000?0:1);}catch(_){process.exit(1);}' < /dev/null ; then worker_healthy=true; break; fi
        sleep 1
    done
    test "$worker_healthy" = true
    "$D" compose ps youtube-audio-worker
fi
# Keep previous source and release image available for rollback.
if [ -d app ]; then mv app "$RELEASE/app.before"; fi
mv "$RELEASE/app" app
"$D" compose ps app
SUCCESS=true
echo "Deployed $IMAGE to Polaris."
'@
    $script = $script.Replace('__RELEASE__', $release).Replace("`r`n", "`n")
    $script = $script.Replace('__WITH_AUDIO__', $(if ($WithYoutubeAudio) { 'true' } else { 'false' }))
    $script = $script.Replace('__BACKUP__', $(if ($Backup) { 'true' } else { 'false' }))
    # Upload the script instead of streaming it on stdin: Docker exec must not
    # consume the shell's remaining deployment instructions.
    $scriptPath = Join-Path $bundle 'deploy.sh'
    [System.IO.File]::WriteAllText($scriptPath, $script, [System.Text.UTF8Encoding]::new($false))
    Invoke-Checked scp @('-O', $scriptPath, "${remote}:$directory/$release/deploy.sh")
    Invoke-Checked ssh @('-o', 'BatchMode=yes', $remote, "sh '$directory/$release/deploy.sh' < /dev/null")
} finally {
    # Delete only the exact temporary files created by this script.
    foreach ($name in @('files.txt', 'source.tgz', 'deploy.sh')) {
        $file = Join-Path $bundle $name
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
    Remove-Item -LiteralPath $bundle
    Pop-Location
}
