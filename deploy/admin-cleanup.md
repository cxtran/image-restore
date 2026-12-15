# Admin storage cleanup

Administration → Storage cleanup scans without deleting. Choose categories,
review counts and example filenames, then confirm the scanned cleanup. Plans are
bound to the administrator and expire after ten minutes. Only scanned items are
eligible; files and references are checked again before removal.

Photos and temporary files must be at least 24 hours old. Only recognized app
filenames are scanned. Database originals, current images, saved versions, icon
paths, slideshow assets, recipe source images, and in-memory job files are kept.
Expired finished session records and orphaned session buffers can be removed;
active jobs, saved generation recipes and legacy archive files are preserved.
Arbitrary directories, uploaded music, model weights, database files and Docker
volumes are never cleaned. A subsequent scan can identify additional unused
photos after expired sessions no longer reference them.

## Enable Docker image cleanup on the Linux Docker host

On an existing deployment, the setup script configures the private token, starts
the helper and updates `deploy_patch.sh` to retain both compose files on future
patch deployments:

```sh
bash deploy/enable-docker-maintenance.sh /srv/docker/image-restore .env
```

Use `.env.hetzner` as the last argument if that is the deployment's env file.
The script keeps owner-only backups, never prints the token, and verifies a
read-only scan. It does not delete any Docker images or application files.
The manual equivalent is described below.

File/cache cleanup needs no additional configuration. Docker cleanup is disabled
until the internal helper is enabled. It removes only dangling, untagged images
older than 24 hours, rechecks the scanned image IDs and uses non-forced deletion.
Tagged images (including rollback images) and images referenced by containers
are retained. It does not prune containers, volumes or build cache.

1. Generate a token: `openssl rand -hex 32`.
2. Add `DOCKER_MAINTENANCE_TOKEN=<generated token>` to the server's env file.
3. From the project root, run:

   ```sh
   docker compose --env-file .env.hetzner -f docker-compose.yml -f deploy/docker-maintenance.compose.yml up -d --build
   ```

The helper receives Docker socket access; the web app does not. Its only routes
are authenticated scan and cleanup. It has no published port, runs on a private
internal network, and cannot accept shell commands, paths or arbitrary Docker API
requests. Keep the helper and Docker host restricted to trusted administrators.
The optional override is separate so existing deployments continue working
without enabling host maintenance access.
