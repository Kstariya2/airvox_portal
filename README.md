# AIRVOX Logistics Business Portal

An authenticated AIRVOX Logistics operations portal, built with plain HTML, CSS and JavaScript and hosted on Cloudflare Workers. The Worker root URL redirects to /portal.html; no public marketing homepage is hosted in this repository.

## Private business portal

Open /portal.html and create the first administrator using the one-time setup token configured on the Worker.

- Private admin login using a hashed password and HTTP-only session cookie.
- Quote enquiry inbox with status updates.
- Gmail SMTP configuration using a Google App Password, not the normal Google account password.
- Zoho Mail SMTP configuration with selectable provider and supported regional SMTP hosts.
- Credentials encrypted with AES-GCM before storage in D1. The encryption key remains a Cloudflare Worker secret.
- Campaign creation, per-recipient delivery queue, campaign history and per-recipient status tracking.
- Optional, opt-in open detection with a visible email disclosure; stores only the first detected timestamp (no IP, location or device fingerprint). Open detection is not proof of reading and may be inaccurate because of email privacy proxies.
- 100 unique addresses per campaign maximum.
- Unsubscribe links and suppression list.
- Sends only after an explicit recipient-permission confirmation. Do not use scraped, purchased or unsolicited bulk lists.

## Cloudflare resources

- Worker: airvox-business-portal
- D1 database: airvox-business-portal
- Queue: airvox-email-jobs
- Worker secret names: CREDENTIAL_ENCRYPTION_KEY, SETUP_TOKEN, UNSUBSCRIBE_SECRET

Secret values must never be committed to GitHub. Set them as Worker secrets through the Cloudflare dashboard or secret API.

## Deployment

GitHub Actions runs the Worker/asset dry-run, applies unapplied remote D1 migrations, then deploys the Worker with its asset bundle and D1/Queue bindings.

Add the repository Actions secret CLOUDFLARE_API_TOKEN with permissions to deploy Workers, read/write D1 migrations and configure Queues.

## Local development

Run npm install and npm run dev.

For local API development, create a local .dev.vars from .dev.vars.example with development-only secret values. Never commit .dev.vars.

## Email provider setup

In the private portal, open Email settings and choose Gmail or Zoho Mail. Use a provider-specific app password, not your normal account password. Save the settings and run Test connection; the test validates SMTP authentication but sends no email.

Campaigns are sent one recipient at a time through the Queue. Sender-provider quotas and anti-abuse policies still apply.