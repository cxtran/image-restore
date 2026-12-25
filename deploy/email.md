# In-app slideshow email

Photokia Creative uses Nodemailer on the server. The email icon opens an in-app compose
dialog; no desktop mail app is launched. Delivery uses an authenticated SMTP relay.
The app does not run an internet-facing mail server or receive incoming email.

## Recommended starting configuration

Resend SMTP is a provider-neutral SMTP option with a free transactional plan.
Create the account at https://resend.com, verify a sender domain, then create a
send-capable API key. Domain verification requires the DNS records shown by Resend.
Do not replace existing inbound MX records or existing SPF records indiscriminately.

Set these in `/srv/docker/image-restore/.env` (or the local app's ignored `.env`):

```dotenv
PUBLIC_APP_URL=https://creative.photokia.com
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=resend
SMTP_PASSWORD=YOUR_RESEND_API_KEY
MAIL_FROM=slideshows@photokia.com
MAIL_FROM_NAME=Photokia Creative
```

The sender must use a domain verified in that Resend account. The API key stays
server-side; never put it in the repository, browser, or chat. A different SMTP
provider can be used by replacing the host, credentials and sender.

References:
- https://nodemailer.com/smtp — SMTP configuration, TLS and verify behavior.
- https://resend.com/docs/send-with-smtp — relay hostname, ports and credentials.
- https://resend.com/pricing — current free-plan limits.
- https://docs.hetzner.com/cloud/servers/faq/#why-can-i-not-send-any-mails-from-my-server — use submission port 587 when direct mail ports are blocked.

## Activate and verify

Deploy frontend, backend, package lock, and compose changes together. Recreate the
app container after updating environment variables, retaining the deployment's
existing compose overrides:

```sh
docker compose --env-file .env -f docker-compose.yml -f deploy/docker-maintenance.compose.yml up -d --build app
docker compose --env-file .env -f docker-compose.yml -f deploy/docker-maintenance.compose.yml exec -T app npm run email:verify
```

Verification checks connection, TLS and authentication without sending a message.
It does not prove the provider will accept a particular sender or that a recipient
will receive a message. A real send should only be done to a recipient explicitly
chosen by the user in the app. A success response means the relay accepted the
message, not an inbox-delivery guarantee.

## Behavior and limits

Only an authenticated slideshow owner can send its link. One recipient is accepted
per message. The public URL is generated from PUBLIC_APP_URL on the server; client
supplied links are ignored. Subject length is limited to 200 characters, message
length to 2,000, with header-injection checks and escaped HTML. Message attachments
and remote/file access are disabled.

The app permits 20 attempts per user per hour and 100 total per hour in the current
single-app deployment. Request IDs prevent duplicate sends for ten minutes,
including concurrent retries. These limits and duplicate records are in memory;
restarts clear them. There are no automatic retries after uncertain SMTP failures.
Multiple app replicas should share a durable rate-limit/idempotency store first.

No sender account or API key is bundled. Until a valid SMTP configuration is
provided, the app retains the draft and leaves Send disabled rather than claiming
delivery. A provider-verified sender and an API key are required for activation.
