# AIRVOX Business Portal

Private internal workspace for AIRVOX Logistics. Phase 1 focuses on administrator access, email outreach, SMTP configuration, campaign history, and recipient-level status.

## Included in this release

- React + Vite + Tailwind responsive admin interface.
- First-run administrator setup and login with PBKDF2 password hashing.
- HttpOnly, SameSite session cookie; login attempt throttling.
- Cloudflare Worker API, D1 database, and Queues integration.
- Gmail / Zoho SMTP settings using a mailbox app password.
- AES-256-GCM encryption for the saved SMTP app password. The secret is held as a Worker secret and the password is never returned to the browser.
- Up to 100 unique recipients per campaign, processed one at a time with recipient-level status.
- Suppression list and signed unsubscribe link.
- Optional CTA and hosted PDF/document link.

Direct binary PDF uploads are not included yet. They will be added with Cloudflare R2 after it is enabled for the account.

## Infrastructure already provisioned

The connected Cloudflare account has these resources created for this project:

- D1 database: `airvox-business-portal`
- Queue: `airvox-email-jobs`

The D1 tables have been created and checked. The email queue has been created. The dedicated Worker `airvox-business-portal` and its `workers.dev` hostname have also been provisioned. It currently serves a temporary deployment-pending response until the application deployment runs. The three runtime secrets (`CREDENTIAL_ENCRYPTION_KEY`, `SETUP_TOKEN`, and `UNSUBSCRIBE_SECRET`) are already stored as encrypted Worker secrets.

## Requirements

- Node.js 20 or newer
- npm
- Cloudflare account with Workers, D1 and Queues access

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars
```

Generate the local secrets. Do not reuse example values:

```bash
openssl rand -base64 32
openssl rand -hex 32
openssl rand -hex 32
```

Use the generated values for `CREDENTIAL_ENCRYPTION_KEY`, `SETUP_TOKEN`, and `UNSUBSCRIBE_SECRET` in `.dev.vars` respectively. The encryption key must decode from base64 to exactly 32 bytes.

```bash
# Terminal 1: run the API + queue worker
npm run dev:worker

# Terminal 2: run the React + Tailwind UI
npm run dev
```

The Vite development server proxies `/api/*` requests to the local Worker at `http://127.0.0.1:8787`. Never commit `.dev.vars`.

## Cloudflare deployment

The `wrangler.jsonc` file already points to the project D1 database and Queue. It does not include any Gmail or Zoho credentials.

The Worker is provisioned and its three runtime secrets are already stored in Cloudflare as encrypted secrets. For automated deployment, create a Cloudflare account API token with **Workers Editor** access scoped to the existing `airvox-business-portal` Worker. Add it to the private GitHub repository as an Actions secret named `CLOUDFLARE_API_TOKEN`.

In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**. Save the token there; do not commit it or paste it into chat. Then open **Actions → Build and deploy AIRVOX Portal → Run workflow**. The workflow installs dependencies, builds the frontend, validates the Worker bundle, and deploys the app while preserving the existing encrypted runtime secrets.

The D1 schema was initialized through the Cloudflare API already. The migration uses `CREATE TABLE IF NOT EXISTS`, so applying it registers the schema migration without replacing existing records.

After the first successful administrator setup, remove the one-time `SETUP_TOKEN` Worker secret from Cloudflare's Worker settings. The one-time setup endpoint is also blocked after the first administrator has been created.

The account's `workers.dev` subdomain is already enabled. The portal will be served over HTTPS.

## First administrator login

1. Open the deployed portal.
2. On the first-run screen, enter the administrator email, a strong password (12+ characters), and the `SETUP_TOKEN` value you generated.
3. Remove the `SETUP_TOKEN` Worker secret after setup.
4. Sign in using the admin email and password.

The one-time setup endpoint stops working after the first admin exists.

## Configure Gmail or Zoho

Open **Settings → Sending account**. Select Gmail or Zoho, enter the sender mailbox address, and enter an app-specific password. Do not enter the mailbox's normal password. Click **Save configuration**, then **Test connection**. The test authenticates with SMTP but does not send an email.

Gmail defaults to `smtp.gmail.com:465`. Zoho defaults to `smtp.zoho.in:465`. The Settings screen also offers the global `.com` and Europe `.eu` endpoints; choose the region where your mailbox is hosted.

Sending is limited by the mailbox provider's own policies and rate limits. Only send to people who have agreed to receive the message or where a suitable existing business relationship permits it. Do not use scraped, purchased, or unsolicited bulk lists. The campaign interface requires an explicit permission confirmation and the messages include an unsubscribe link.

## Important limitations

- One Queue message handles one recipient at a time; the consumer is configured with batch size 1 and concurrency 1.
- SMTP acceptance means the provider accepted the message for processing. It is not a guarantee of inbox delivery.
- Automatic retry is deliberately conservative to reduce duplicate sends after an uncertain SMTP response. Check the sender mailbox before manually retrying a failed recipient.
- Hosted PDF/document links are supported. Actual file upload/attachment requires R2 and is a later enhancement.
- The first release creates one initial administrator. Team-member invites and role management are a later enhancement.
- No campaign sends until SMTP is configured and the administrator explicitly confirms recipient permission.
- Do not place secrets in source files, GitHub commits, screenshots, or chat messages.

## Future roadmap

AI-assisted lead research, PDF generation, R2 uploads, CRM, contact history, and analytics are intentionally not part of Phase 1.
