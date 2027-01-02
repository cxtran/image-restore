# Polaris deployment

From PowerShell in the local project folder, deploy with:

```powershell
pwsh -NoProfile -File .\deploy-polaris.ps1
```

This uploads tracked working files and new non-ignored files (including uncommitted edits),
builds a versioned image on Polaris, and recreates only the app. Secrets, persistent media,
dependencies and infrastructure reports are excluded. SSH key authentication is
required. The existing host Compose configuration and Studio database are retained.
An HTTP health check restores the previous image if startup fails; previous source
and Compose files remain in the release directory. This command does not deploy
to Hetzner. Use `-PrepareOnly` to verify packaging without remote changes.

For app changes that add or change stored data, pass `-Backup` to take a private
database/media backup before rollout without rebuilding or restarting the audio
worker: `pwsh -NoProfile -File .\deploy-polaris.ps1 -Backup`.

To install or update the dedicated YouTube Audio worker as well:

```powershell
pwsh -NoProfile -File .\deploy-polaris.ps1 -WithYoutubeAudio
```

This builds both images before replacing the app, backs up the dedicated `studio`
database and app media in the private release directory, and installs
`deploy/polaris-youtube-audio.compose.yml` as `compose.override.yml`. Both services
share a separate private audio volume. The worker connects only to the `studio`
database on the existing external database network. It has no public port. The
worker is pinned to CPUs 0–1 because Polaris's Synology kernel does not
support CPU CFS quotas; memory and filesystem restrictions remain enabled.
The kernel also lacks the PIDs controller, so Docker reports that the requested
PID limit is discarded. Processing remains sequential with two FFmpeg encoder
threads, bounded memory/storage/time and cancellation of the child process tree.
The deployment tests this runtime configuration and the resolved image tag before
replacing the app. App health and worker heartbeat must pass; failure restores the previous Compose
configuration. Existing named media volumes and the Cloudflare tunnel are retained.
Future ordinary app-only deployments keep the worker override; use the switch when
worker code or dependencies change. Rollback snapshots contain private user data
and must remain on Polaris, outside the source tree and public app paths.

## YouTube Audio release, January 1, 2027 (Pacific time)

Initial release `release-20270102T001601Z-c3e772e3` was deployed at
`https://studio.photokia.com/youtube-audio.html` with these images:

- App: `image-restore-polaris:release-20270102T001601Z-c3e772e3`
- Worker: `image-restore-polaris-audio:release-20270102T001601Z-c3e772e3`

The app and worker are running; the worker has zero restarts and a fresh heartbeat
visible from the app's shared private audio volume. The 14-column
`youtube_audio_jobs` table is present in database `studio`. Public page/assets and
`/health` return 200; unauthenticated download/history/status APIs return 401.
The live browser check passed navigation, assets, signed-out protection and
desktop/mobile layout. Inside the Linux worker image, all 25 targeted Node tests
and all 5 offline Python conversion/metadata tests passed with networking disabled.
No external media was downloaded for deployment validation.

Database and media backups are retained in
`/volume1/docker/image-restore-polaris/release-20270102T001601Z-c3e772e3/backup/`:
`studio.sql` and `media.tgz`. Their directory is mode 700 and files are mode 600;
the SQL completion marker and compressed media archive integrity were checked.
Previous app configuration is in the release's `compose.before.yml`, and previous
source is in `app.before/`. The original app image remains available. This release
introduced `compose.override.yml`; restoring its prior base configuration requires
stopping the audio worker and moving that override aside before recreating the app.
The additive table and private audio volume can remain during rollback.

Follow-up app release `release-20270102T002011Z-f8d5f63a` fixes duplicate empty
history messages during polling. Release `release-20270102T002843Z-5f238be8`
updates both app and worker with stage-specific failure messages and safe diagnostic
codes. Its Linux-image checks passed all 11 downloader Node tests and 6 offline
Python tests, including WebM/OPUS source conversion, WebP artwork and tagged playlist
outputs. Existing generic history errors are retained; their discarded exception
details cannot be recovered. During investigation, metadata and HEAD-only checks of
the latest failed source succeeded (325 seconds, format 251, HTTP 200). No audio
bytes were fetched by those checks and no failed download was automatically retried.

App release `release-20270102T012329Z-e014f3dd` adds the polished workspace with
track-owned mini players and replaces Audio preview with a playlist. Play playlist
advances through the inline players, with repeat-one/all and one-at-a-time playback.
Deleted tasks are excluded from the server history query and immediately removed
from the UI, playlist and player cache. All 12 downloader Node tests and both the
downloader and Music Video Studio browser suites passed. The downloader browser
suite also passed against deployed public assets with fixture APIs and generated
silence (no production mutations or remote media downloads). The real Studio
database history query returned zero visible deleted tasks. The audio worker was
left running on `release-20270102T002843Z-5f238be8` throughout the app update.

App and worker release `release-20270102T013508Z-66f87a94` removes the former
playlist count, track-duration, file-size, storage-quota and seven-day expiry caps.
FFmpeg no longer truncates at 600 seconds; large WAV output uses RF64 with metadata
support. The worker no longer applies a per-job duration or temporary/output-size
cap, and completed files are retained until deleted. File indices above 99 are
supported for larger playlists. Rate controls, authentication, cancellation, safe
paths, temporary/orphan cleanup and the container resource configuration remain.
All 13 downloader Node tests and 9 offline Python tests passed in the deployed
Linux image, including 125 tracks, 601-second audio and RF64 tags. The browser suite
also passed against deployed assets. Real Studio storage reports `quota: null` and
`retention_days: null`, with a fresh worker heartbeat.

App release `release-20270102T015318Z-ec04ec65` adds saved playlist creation and
editing: names, searchable downloaded-track selection, ordering, removal and safe
playlist deletion. The additive `youtube_audio_playlists` table uses UTF-8, private
owner records, idempotent creation and optimistic revisions. `-Backup` saved the
Studio database and matching media before app rollout; the audio worker remained
running. All 19 targeted Node tests, the existing Studio browser suite and the
saved-playlist browser workflow passed, including the workflow against deployed
public assets with fixture APIs. A real MySQL transaction verified Unicode create,
idempotency, source references, rename, stale-edit rejection and deletion; all test
records were rolled back. The app and worker are healthy, and downloader caps remain
removed.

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
