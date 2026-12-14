#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${1:-/srv/docker/image-restore}"
ENV_FILE="${2:-.env}"
case "$ENV_FILE" in .env|.env.hetzner) ;; *) echo 'Use .env or .env.hetzner'; exit 1 ;; esac
cd "$APP_DIR"
test -f docker-compose.yml
test -f deploy/docker-maintenance.compose.yml
test -f deploy/docker-maintenance.js
test -f "$ENV_FILE"

# Keep secrets on the host. Backups and newly written env files are owner-only.
python3 - "$ENV_FILE" <<'PY'
import os, pathlib, secrets, shutil, stat, sys, tempfile
env = pathlib.Path(sys.argv[1])
if not stat.S_ISREG(env.lstat().st_mode):
    raise SystemExit('The env file must be a regular file.')
deploy = pathlib.Path('deploy_patch.sh')
marker = 'docker compose -f "$COMPOSE_FILE"'
if deploy.exists() and marker not in deploy.read_text() and 'deploy/docker-maintenance.compose.yml' not in deploy.read_text():
    raise SystemExit('Unrecognized deployment script; no configuration was changed.')
text = env.read_text()
values = [line.split('=', 1)[1].strip().strip('"\'') for line in text.splitlines() if line.startswith('DOCKER_MAINTENANCE_TOKEN=')]
if values and (len(values) != 1 or len(values[0]) < 32):
    raise SystemExit('The existing maintenance token must be at least 32 characters.')
backup = env.with_name(env.name + '.before-docker-maintenance')
if not backup.exists():
    shutil.copy2(env, backup)
os.chmod(backup, 0o600)
if not values:
    text = text.rstrip() + '\n\nDOCKER_MAINTENANCE_TOKEN=' + secrets.token_hex(32) + '\n'
fd, name = tempfile.mkstemp(prefix=env.name + '.maintenance-', dir='.')
with os.fdopen(fd, 'w') as handle:
    handle.write(text)
os.replace(name, env)
os.chmod(env, 0o600)
print('Maintenance credentials configured without displaying the token.')
PY

COMPOSE=(docker compose --env-file "$ENV_FILE" -f docker-compose.yml -f deploy/docker-maintenance.compose.yml)
"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" up -d --build

# Only scan Docker metadata; this setup never runs cleanup.
"${COMPOSE[@]}" exec -T app node -e '
(async () => {
  const response = await fetch(process.env.DOCKER_MAINTENANCE_URL + "/scan", {
    headers: {Authorization: "Bearer " + process.env.DOCKER_MAINTENANCE_TOKEN},
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Maintenance scan failed: HTTP " + response.status);
  const result = await response.json();
  console.log(JSON.stringify({dockerCleanup: "ready", eligibleImages: result.images.length}));
})().catch(error => { console.error(error.message); process.exit(1); });
'

python3 - "$ENV_FILE" <<'PY'
import os, pathlib, shutil, sys, tempfile
deploy = pathlib.Path('deploy_patch.sh')
if not deploy.exists():
    print('No deploy_patch.sh found; continue using both compose files for deployments.')
    raise SystemExit(0)
text = deploy.read_text()
marker = 'docker compose -f "$COMPOSE_FILE"'
replacement = 'docker compose --env-file ' + sys.argv[1] + ' -f "$COMPOSE_FILE" -f deploy/docker-maintenance.compose.yml'
if marker in text:
    backup = deploy.with_name('deploy_patch.sh.before-docker-maintenance')
    if not backup.exists():
        shutil.copy2(deploy, backup)
    mode = deploy.stat().st_mode & 0o777
    fd, name = tempfile.mkstemp(prefix='deploy_patch.maintenance-', dir='.')
    with os.fdopen(fd, 'w') as handle:
        handle.write(text.replace(marker, replacement))
    os.chmod(name, mode)
    os.replace(name, deploy)
print('Future patch deployments will retain the maintenance helper.')
PY
"${COMPOSE[@]}" ps
