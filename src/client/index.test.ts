import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { defineSchema } from "convex/server";
import component from "../test.js";
import {
  Sequenzy,
  signSequenzyWebhookPayload,
  verifySequenzyWebhookSignature,
} from "./index.js";

const testSchema = defineSchema({});
const clientModules = import.meta.glob("./_generated/*.ts");

function setupTest() {
  const t = convexTest(testSchema, clientModules);
  const sequenzyComponent = component.register(t);
  return { t, sequenzyComponent };
}

describe("@sequenzy/convex", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it("queues and delivers an HTML email with idempotency key and updates status", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_test_key",
      initialBackoffMs: 100,
    });

    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = vi.fn(async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          success: true,
          emailSendId: "send_123",
          jobId: "job_456",
          status: "queued",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const emailId = await t.run(async (ctx) => {
      return await sequenzy.sendEmail(ctx, {
        from: "App <noreply@example.com>",
        to: "user@example.com",
        replyTo: "support@example.com",
        subject: "Welcome",
        html: "<h1>Welcome!</h1>",
        trackAs: "welcome",
        trackingSettings: { openTracking: false, clickTracking: false },
      });
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const status = await t.run(async (ctx) => {
      return await sequenzy.status(ctx, emailId);
    });

    expect(capturedUrl).toBe(
      "https://api.sequenzy.com/api/v1/transactional/send",
    );
    expect(capturedHeaders.Authorization).toBe("Bearer seq_live_test_key");
    expect(capturedHeaders["Idempotency-Key"]).toBe(String(emailId));
    expect(capturedBody).toEqual({
      from: "App <noreply@example.com>",
      to: "user@example.com",
      replyTo: "support@example.com",
      subject: "Welcome",
      body: "<h1>Welcome!</h1>",
      trackAs: "welcome",
      trackingSettings: { openTracking: false, clickTracking: false },
    });
    expect(status).toMatchObject({
      status: "sent",
      attempts: 1,
      sequenzyId: "send_123",
      jobId: "job_456",
      opened: false,
      clicked: false,
      complained: false,
    });
  });

  it("escapes plain-text fallback when html is omitted", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_test_key",
    });

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_text" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    await t.run(async (ctx) => {
      await sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "OTP",
        text: "Code <1234> & done",
      });
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(capturedBody.body).toBe("<pre>Code &lt;1234&gt; &amp; done</pre>");
  });

  it("sends dashboard-managed template emails via slug and variables", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_test_key",
    });

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_tpl" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const emailId = await t.run(async (ctx) => {
      return await sequenzy.sendTemplateEmail(ctx, {
        to: "user@example.com",
        slug: "welcome-email",
        variables: { firstName: "Ada" },
      });
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status = await t.run((ctx) => sequenzy.status(ctx, emailId));
    expect(capturedBody).toEqual({
      to: "user@example.com",
      slug: "welcome-email",
      variables: { firstName: "Ada" },
    });
    expect(status?.status).toBe("sent");
    expect(status?.sequenzyId).toBe("send_tpl");
  });

  it("retries transient 503 responses and succeeds on retry", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_secret_token",
      initialBackoffMs: 100,
      retryAttempts: 3,
    });

    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: "Temporary outage" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_recovered" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const emailId = await t.run((ctx) =>
      sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "Retry test",
        html: "<p>Hello</p>",
      }),
    );

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status = await t.run((ctx) => sequenzy.status(ctx, emailId));
    expect(calls).toBe(2);
    expect(status?.status).toBe("sent");
    expect(status?.attempts).toBe(2);
    expect(status?.sequenzyId).toBe("send_recovered");
  });

  it("marks failed without leaking API key on 401 or unconfirmed 200", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_super_secret",
      retryAttempts: 2,
    });

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "Rejected token seq_live_super_secret" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const emailId = await t.run((ctx) =>
      sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "Auth fail",
        html: "<p>Hi</p>",
      }),
    );

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status = await t.run((ctx) => sequenzy.status(ctx, emailId));
    expect(status?.status).toBe("failed");
    expect(status?.attempts).toBe(1);
    expect(status?.errorMessage).not.toContain("seq_live_super_secret");
    expect(status?.errorMessage).toContain("[REDACTED]");

    // Unconfirmed 200 without success: true
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const emailId2 = await t.run((ctx) =>
      sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "Malformed 200",
        html: "<p>Hi</p>",
      }),
    );

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status2 = await t.run((ctx) => sequenzy.status(ctx, emailId2));
    expect(status2?.status).toBe("failed");
  });

  it("cancels a queued email before scheduled delivery runs", async () => {
    const { t, sequenzyComponent } = setupTest();
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_test_key",
    });

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const emailId = await t.run((ctx) =>
      sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "Cancel me",
        html: "<p>Cancel</p>",
      }),
    );

    const cancelled = await t.run((ctx) => sequenzy.cancelEmail(ctx, emailId));
    expect(cancelled).toBe(true);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status = await t.run((ctx) => sequenzy.status(ctx, emailId));
    expect(status?.status).toBe("cancelled");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("verifies X-Sequenzy-Signature webhooks and updates delivery & engagement state", async () => {
    const { t, sequenzyComponent } = setupTest();
    const secret = "whsec_test_signing_secret";
    const sequenzy = new Sequenzy(sequenzyComponent, {
      apiKey: "seq_live_test_key",
      webhookSecret: secret,
    });

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_webhook_1" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const emailId = await t.run((ctx) =>
      sequenzy.sendEmail(ctx, {
        to: "user@example.com",
        subject: "Webhook test",
        html: "<p>Hello</p>",
      }),
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const nowSeconds = 1_750_000_000;
    const deliveredBody = JSON.stringify({
      id: "evt_1",
      type: "email.delivered",
      object: "event",
      created_at: "2026-12-14T15:00:00Z",
      data: { emailSendId: "send_webhook_1", recipient: "user@example.com" },
    });

    // Rejects invalid signature
    const badReq = new Request("https://example.convex.site/sequenzy-webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sequenzy-Timestamp": String(nowSeconds),
        "X-Sequenzy-Signature": `v1=${"0".repeat(64)}`,
      },
      body: deliveredBody,
    });
    const badStatus = await t.run(async (ctx) => {
      const res = await sequenzy.handleSequenzyEventWebhook(ctx, badReq, {
        nowSeconds,
      });
      return res.status;
    });
    expect(badStatus).toBe(401);

    // Accepts valid signature (including rotated multi-signature header)
    const rotatedSig = await signSequenzyWebhookPayload(
      ["whsec_old_secret", secret],
      nowSeconds,
      deliveredBody,
    );
    const goodReq = new Request(
      "https://example.convex.site/sequenzy-webhook",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sequenzy-Timestamp": String(nowSeconds),
          "X-Sequenzy-Signature": rotatedSig,
        },
        body: deliveredBody,
      },
    );
    const goodStatus = await t.run(async (ctx) => {
      const res = await sequenzy.handleSequenzyEventWebhook(ctx, goodReq, {
        nowSeconds,
      });
      return res.status;
    });
    expect(goodStatus).toBe(200);

    // Process opened event
    const openedBody = JSON.stringify({
      id: "evt_2",
      type: "email.opened",
      object: "event",
      created_at: "2026-12-14T15:01:00Z",
      data: { emailSendId: "send_webhook_1", recipient: "user@example.com" },
    });
    const openedSig = await signSequenzyWebhookPayload(
      secret,
      nowSeconds,
      openedBody,
    );
    const openedReq = new Request(
      "https://example.convex.site/sequenzy-webhook",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sequenzy-Timestamp": String(nowSeconds),
          "X-Sequenzy-Signature": openedSig,
        },
        body: openedBody,
      },
    );
    const openedStatus = await t.run(async (ctx) => {
      const res = await sequenzy.handleSequenzyEventWebhook(ctx, openedReq, {
        nowSeconds,
      });
      return res.status;
    });
    expect(openedStatus).toBe(200);

    const status = await t.run((ctx) => sequenzy.status(ctx, emailId));
    expect(status?.status).toBe("delivered");
    expect(status?.opened).toBe(true);
    expect(status?.finalizedAt).toBeTypeOf("number");

    // Rejects expired timestamp
    const expiredValid = await verifySequenzyWebhookSignature(
      deliveredBody,
      rotatedSig,
      String(nowSeconds - 600),
      secret,
      { nowSeconds },
    );
    expect(expiredValid).toBe(false);
  });
});
