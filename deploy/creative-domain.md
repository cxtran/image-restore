# Photokia Creative hostname

The public app name is **Photokia Creative** and its canonical public URL is
`https://creative.photokia.com`. App routes and stored project data remain at
their existing paths. The Docker service, database, persistent volumes and
browser storage keys retain their internal names to preserve existing data.

## DNS and tunnel routing

The public server uses a locally configured Cloudflare Tunnel. Its ingress must
include both hostnames pointing to the same app:

```yaml
ingress:
  - hostname: creative.photokia.com
    service: http://localhost:4011
  - hostname: image-restore.photokia.com
    service: http://localhost:4011
  # Retain all other existing ingress rules and the final fallback.
```

In Cloudflare DNS, add the proxied CNAME named **creative**, using the same
tunnel target as the current **image-restore** record (the tunnel UUID followed
by `.cfargotunnel.com`). Keep the old record during migration so existing
slideshow links continue to open. A CNAME by itself is not sufficient without
the matching tunnel hostname rule. This change does not affect the separate
ComfyUI or restoration API hostnames.

The new tunnel ingress route is prepared on the public server. Validate ingress
before restarting the tunnel, and preserve the other hosted apps' rules. Keep
the old hostname serving the same app rather than immediately redirecting it;
this retains existing login sessions and shared links during the migration.

## Application configuration

Set these public values in the server's `.env` before the next app deployment:

```dotenv
PUBLIC_APP_URL=https://creative.photokia.com
MAIL_FROM_NAME=Photokia Creative
```

`MAIL_FROM` can remain `slideshows@photokia.com`. SMTP credentials do not change.
Restart/recreate the app as part of its normal deployment to load these values.
Email links then use the new hostname. Browser-generated share links use the
hostname currently opened by the user. No emails should be sent as a migration
test without an explicit request.

The new hostname has a separate browser origin. Users may need to sign in again
and choose their preferred theme; account-owned photos, tracks, slideshows and
projects remain in the same database and persistent storage.
