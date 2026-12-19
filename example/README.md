# Example Convex App for `@sequenzy/convex`

This example demonstrates how to wire `@sequenzy/convex` into a Convex backend:

- [`convex/convex.config.ts`](./convex/convex.config.ts) — mounts the `@sequenzy/convex` component.
- [`convex/schema.ts`](./convex/schema.ts) — defines app-level `sentEmails` and `emailEvents` tables indexed by `emailId` and `eventId`.
- [`convex/emails.ts`](./convex/emails.ts) — exposes internal functions for sending HTML/text emails (`sendHtmlEmail`), sending dashboard templates (`sendTemplateEmail`), cancelling queued emails (`cancelEmail`), checking delivery status (`getEmailStatus`, `listSentEmails`), and syncing verified webhook events (`handleEmailEvent`).
- [`convex/http.ts`](./convex/http.ts) — exposes `POST /sequenzy-webhook` with automatic `X-Sequenzy-Signature` verification.
- [`emails.test.ts`](./emails.test.ts) — end-to-end `convex-test` suite covering delivery, templates, cancellation, webhook verification, and event deduplication.

> **Security note:** Send and cancel functions are defined as `internalMutation` so deploying this example does not expose an unauthenticated public email relay. Invoke them from the Convex Dashboard, via `npx convex run`, or from your own authenticated app functions.

## Run locally against Convex

From the repository root:

1. Install dependencies and build the component:
   ```bash
   npm install
   npm run build
   ```
2. Start a Convex dev deployment (this reads `convex.json`, which points to `example/convex`):
   ```bash
   npx convex dev
   ```
3. Set your Sequenzy credentials in your Convex deployment environment:
   ```bash
   npx convex env set SEQUENZY_API_KEY seq_live_...
   # Optional: required to verify incoming delivery/open/click webhooks
   npx convex env set SEQUENZY_WEBHOOK_SECRET whsec_...
   ```
4. Queue an HTML email from the CLI (or from the Convex Dashboard **Functions** tab):
   ```bash
   npx convex run emails:sendHtmlEmail '{
     "to": "you@example.com",
     "subject": "Hello from Convex + Sequenzy",
     "html": "<h1>It works!</h1><p>Sent via @sequenzy/convex.</p>"
   }'
   ```
5. Or send a dashboard-managed Sequenzy template:
   ```bash
   npx convex run emails:sendTemplateEmail '{
     "to": "you@example.com",
     "slug": "welcome-email",
     "variables": { "name": "Ada" }
   }'
   ```
6. Inspect delivery status and recorded webhook events:
   ```bash
   npx convex run emails:listSentEmails '{}'
   npx convex run emails:getEmailStatus '{ "emailId": "<returned-email-id>" }'
   ```
7. To receive live delivery, bounce, open, and click webhooks, add your Convex HTTP Actions URL in the Sequenzy dashboard:
   ```text
   https://<your-deployment>.convex.site/sequenzy-webhook
   ```

## Run the test suite offline

```bash
npm run check
```
