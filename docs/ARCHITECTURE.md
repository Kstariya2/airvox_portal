# Architecture

```text
Browser
  └── React + Tailwind SPA (Cloudflare Worker Static Assets)
        └── /api/* → Cloudflare Worker
              ├── D1: users, sessions, campaigns, recipients, SMTP settings, suppression list
              └── Queue producer → airvox-email-jobs
                    └── Queue consumer (batch size 1, concurrency 1)
                          └── SMTP over TLS :465 → Gmail / Zoho
```

## Secrets

- `CREDENTIAL_ENCRYPTION_KEY`: base64 encoding of exactly 32 random bytes. Used with AES-256-GCM for app-password encryption.
- `SETUP_TOKEN`: one-time first-admin setup token. Delete it once the first admin is created.
- `UNSUBSCRIBE_SECRET`: HMAC secret used to sign unsubscribe links.

## Delivery model

Campaign creation writes the campaign and recipient rows to D1, then sends one campaign job to Queues. The consumer claims one pending recipient, submits one SMTP message, records the result, and enqueues the next step with a one-second delay. Recipient addresses are not disclosed to one another.

A Worker interruption while a recipient is in `sending` is marked as an uncertain failed result when the queue job resumes. This avoids automatically sending the same recipient again when the original SMTP result cannot be confirmed.
