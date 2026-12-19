# @sequenzy/convex

Official [Sequenzy](https://sequenzy.com) transactional email component for [Convex](https://convex.dev).

- **Durable queueing & retries:** Queue emails inside Convex mutations; delivery runs asynchronously with automatic exponential backoff on transient `429` / `5xx` / network failures.
- **Idempotency:** Sends `Idempotency-Key` automatically so retries never double-send.
- **HTML, plain-text, templates & attachments:** Supports inline HTML, HTML-escaped plain-text fallback, Sequenzy dashboard templates (`slug` + `variables`), `cc`/`bcc`/`replyTo`, custom headers, Base64/URL attachments, and per-send `trackingSettings`.
- **Signed webhook tracking:** Built-in `X-Sequenzy-Signature` (`v1=<hmac-sha256>`) verification using Web Crypto with replay-window checks, secret-rotation support, automatic status updates (`delivered`, `bounced`, `failed`, `opened`, `clicked`, `complained`), and optional `onEmailEvent` callbacks.

## Installation

```bash
npm install @sequenzy/convex
```

Register the component in `convex/convex.config.ts`:

```ts
import { defineApp } from "convex/server";
import sequenzy from "@sequenzy/convex/convex.config";

const app = defineApp();
app.use(sequenzy);

export default app;
```

Set your environment variables in Convex:

```bash
npx convex env set SEQUENZY_API_KEY seq_live_...
# Optional, for delivery/open/click webhook tracking:
npx convex env set SEQUENZY_WEBHOOK_SECRET whsec_...
```

## Usage

### Sending emails from a mutation

```ts
import { components } from "./_generated/api";
import { Sequenzy } from "@sequenzy/convex";
import { mutation } from "./_generated/server";
import { v } from "convex/values";

export const sequenzy = new Sequenzy(components.sequenzy);

export const sendWelcome = mutation({
  args: { to: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const emailId = await sequenzy.sendEmail(ctx, {
      from: "Acme <hello@acme.com>",
      to: args.to,
      subject: "Welcome to Acme",
      html: `<p>Hi ${args.name}, welcome aboard!</p>`,
      trackAs: "welcome",
    });
    return emailId;
  },
});
```

### Sending dashboard templates by slug

```ts
await sequenzy.sendTemplateEmail(ctx, {
  to: "user@example.com",
  slug: "welcome-email",
  variables: { firstName: "Ada" },
});
```

### Checking status & cancelling queued emails

```ts
const status = await sequenzy.status(ctx, emailId);
const cancelled = await sequenzy.cancelEmail(ctx, emailId);
```

### Receiving Sequenzy webhooks

Mount an HTTP action in `convex/http.ts`:

```ts
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { sequenzy } from "./emails";

const http = httpRouter();

http.route({
  path: "/sequenzy-webhook",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    return await sequenzy.handleSequenzyEventWebhook(ctx, req);
  }),
});

export default http;
```

## Example App

See [`example/`](./example) for a complete runnable Convex app with `sentEmails` and `emailEvents` tables, HTML and template sends, cancellation, signed webhook handling, and `convex-test` integration tests.

## Testing with `convex-test`

```ts
import { convexTest } from "convex-test";
import sequenzyTest from "@sequenzy/convex/test";

const t = convexTest(schema, modules);
sequenzyTest.register(t);
```

## License

MIT
