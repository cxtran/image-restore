# Polaris deployment

From PowerShell in the local project folder, deploy with:

```powershell
pwsh -NoProfile -File .\deploy-polaris.ps1
```

This uploads the current tracked working files (including uncommitted edits),
builds a versioned image on Polaris, and recreates only the app. Add new files
with `git add` before deploying so they are included. Secrets, persistent media,
dependencies and infrastructure reports are excluded. SSH key authentication is
required. The existing host Compose configuration and Studio database are retained.
An HTTP health check restores the previous image if startup fails; previous source
and Compose files remain in the release directory. This command does not deploy
to Hetzner. Use `-PrepareOnly` to verify packaging without remote changes.

Public hostname: `https://studio.photokia.com`.
The previous `creative-polaris.photokia.com` hostname remains an alias.
Host: Polaris (`10.0.0.4`), directory `/volume1/docker/image-restore-polaris`.
The deployed source is in `app/`; the initial image is
`image-restore-polaris:968bd4f`, built from revision
`968bd4f3ebbb363a7e8a3494951802d95f03897e`.

`polaris.compose.yml` is installed as `compose.yml` on the host. It provides the
app and restartable Cloudflare connector. The app uses the existing
`mariadb-server` container and the separate `studio` database through the external
`shared-net` Docker network (`DB_NETWORK` can override the network name).
The app listens on host loopback port 4011. Named volumes persist uploads and
private app data. Studio starts with a fresh database; development accounts and media are not imported. SMTP is not configured.
AI requests use the existing remote ComfyUI and restoration endpoints.

Cloudflare tunnel `creative-polaris` has ID
`0b320d8d-505d-4211-9dd9-ac9a872af5cc`. The proxied CNAME points to
`0b320d8d-505d-4211-9dd9-ac9a872af5cc.cfargotunnel.com`.
Host `tunnel.yml` routes the public hostname to `http://127.0.0.1:4011`.
Credentials remain on Polaris; `.env` contains the dedicated `studio` database user password
and JWT secret. The database user has privileges only on `studio.*`;
no database root password is required by this deployment. Do not copy these files into Git.

From an SSH shell on Polaris:

```sh
cd /volume1/docker/image-restore-polaris
DOCKER=/var/packages/ContainerManager/target/usr/bin/docker
$DOCKER compose ps
$DOCKER compose logs --tail 100 app tunnel
$DOCKER compose up -d
```

For updates, upload source excluding secrets, local dependencies, uploads, data,
and infrastructure reports. Build a new versioned image, retain the previous tag,
update the app image in host `compose.yml`, and recreate only the app. Back up
the database and matching media before an update that changes stored data.
To stop this deployment, use `docker compose stop` with the Docker binary above.
Do not remove its named volumes unless intentionally deleting its data.

Studio uses database `studio` and user `studio`; `image_restore` belongs to the
development environment and must never be used by this deployment. The Studio
user has no access to that development database. The initial shared-database
configuration was corrected on December 31. Private previous configuration files
are retained on the host in `studio-switch-20270101T005943Z/`; those files point
to development and must not be used for rollback. An earlier development database
backup is in `migration-20270101T005555Z/`.

The former `image-restore-polaris-db-1` container is stopped with restart disabled;
its database volume remains intact. The external network and shared database
server are managed independently of this app's Compose project.

For a fresh host setup, provision database `studio` and user `studio` in the
existing database server, granting access only to `studio.*`. Initialize the
schema from `app/scripts/create_tables.sql` after replacing its database creation
and `USE image_restore` statements with `studio`. Set `DB_PASSWORD` in the host
`.env` to the Studio user's password. Confirm `mariadb-server` is attached to
`shared-net` before starting the app. Never run the unmodified schema script
against the development database as part of Studio setup.

Studio image `image-restore-polaris:long-audio-20261231` raises song and instrumental
duration to 600 seconds. The previous image and host `compose.before-long-audio.yml`
are retained for rollback. Duration validation and served assets were verified;
no long generation was submitted as part of deployment.
