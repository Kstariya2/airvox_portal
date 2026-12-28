# AIRVOX Business Portal

Private AIRVOX Logistics portal interface built with plain **HTML, CSS and JavaScript**. It has no React, Vite or frontend framework runtime.

## Current live release

- Responsive overview dashboard.
- Email campaign draft composer with recipient syntax checks and a 100-address limit.
- Message preview.
- Campaign draft history.
- Portal settings/status page.
- Drafts are stored locally in the current browser using localStorage.

Live login, server-side database records, SMTP configuration and actual sending are **not enabled in this static frontend release**. The send action is deliberately unavailable until the authenticated API Worker is reattached and verified. Saving a draft does not send an email.

## Files

- `public/index.html`: page shell.
- `public/app.css`: responsive styling.
- `public/app.js`: frontend navigation, validation, previews and local draft history.
- `worker/index.ts`: earlier Cloudflare API implementation, retained as source for the next backend integration phase.
- `migrations/0001_init.sql`: D1 schema.

## Local development

Install Node.js 20+ and run:

```bash
npm install
npm run dev
```

## Deployment

The static site is deployed to the Cloudflare Worker:

https://airvox-business-portal.hacker2-0indiaofficial.workers.dev/

GitHub Actions validates the static asset deployment. For automatic deploys on future pushes, add a Cloudflare API token as the repository Actions secret named `CLOUDFLARE_API_TOKEN`.

## Backend follow-up

The D1 database and email queue were provisioned earlier, but are not attached to the static-only Worker at present. The next phase is to reattach the authenticated API, restore encrypted runtime secrets, run the D1 migration, and verify the email queue consumer before enabling any send action.

Only contact people who agreed to receive business communication or where an appropriate existing business relationship permits it. Do not use scraped, purchased or unsolicited bulk email lists.
