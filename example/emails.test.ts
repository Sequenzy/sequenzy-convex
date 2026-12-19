import { signSequenzyWebhookPayload } from "@sequenzy/convex";
import sequenzyTest from "@sequenzy/convex/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./convex/_generated/api";
import schema from "./convex/schema";

const modules = import.meta.glob("./convex/**/!(*.*.*)*.*s");

function createExampleTest() {
  const t = convexTest(schema, modules);
  sequenzyTest.register(t);
  return t;
}

describe("Sequenzy Convex example app", () => {
  const originalApiKey = process.env.SEQUENZY_API_KEY;
  const originalWebhookSecret = process.env.SEQUENZY_WEBHOOK_SECRET;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    process.env.SEQUENZY_API_KEY = "seq_test_example_key";
    process.env.SEQUENZY_WEBHOOK_SECRET = "whsec_example_secret";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.SEQUENZY_API_KEY;
    } else {
      process.env.SEQUENZY_API_KEY = originalApiKey;
    }
    if (originalWebhookSecret === undefined) {
      delete process.env.SEQUENZY_WEBHOOK_SECRET;
    } else {
      process.env.SEQUENZY_WEBHOOK_SECRET = originalWebhookSecret;
    }
  });

  it("queues and delivers an HTML email and records it in sentEmails", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_html_123" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock;

    const t = createExampleTest();
    const emailId = await t.mutation(internal.emails.sendHtmlEmail, {
      from: "App <noreply@example.com>",
      to: "user@example.com",
      subject: "Welcome to Sequenzy",
      html: "<h1>Welcome!</h1><p>Thanks for signing up.</p>",
      idempotencyKey: "welcome-user-1",
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.sequenzy.com/api/v1/transactional/send");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer seq_test_example_key");
    expect(headers["Idempotency-Key"]).toBe("welcome-user-1");

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      from: "App <noreply@example.com>",
      to: "user@example.com",
      subject: "Welcome to Sequenzy",
      body: "<h1>Welcome!</h1><p>Thanks for signing up.</p>",
    });

    const details = await t.query(internal.emails.getEmailStatus, { emailId });
    expect(details.componentStatus).toMatchObject({
      status: "sent",
      sequenzyId: "send_html_123",
      attempts: 1,
    });
    expect(details.record).toMatchObject({
      emailId,
      to: ["user@example.com"],
      kind: "html",
      subject: "Welcome to Sequenzy",
      status: "queued",
    });

    const recent = await t.query(internal.emails.listSentEmails, { limit: 5 });
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({
      emailId,
      status: "sent",
      sequenzyId: "send_html_123",
    });
  });

  it("queues and delivers a dashboard template email by slug", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_tpl_456" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock;

    const t = createExampleTest();
    const emailId = await t.mutation(internal.emails.sendTemplateEmail, {
      to: ["ada@example.com", "grace@example.com"],
      slug: "welcome-email",
      variables: { name: "Ada", plan: "Pro" },
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      to: ["ada@example.com", "grace@example.com"],
      slug: "welcome-email",
      variables: { name: "Ada", plan: "Pro" },
    });

    const details = await t.query(internal.emails.getEmailStatus, { emailId });
    expect(details.componentStatus?.status).toBe("sent");
    expect(details.record).toMatchObject({
      kind: "template",
      slug: "welcome-email",
      to: ["ada@example.com", "grace@example.com"],
    });
  });

  it("cancels a queued email before delivery and updates sentEmails", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({ success: true, emailSendId: "should_not_send" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock;

    const t = createExampleTest();
    const emailId = await t.mutation(internal.emails.sendHtmlEmail, {
      to: "cancel@example.com",
      subject: "Cancel me",
      text: "This should be cancelled before sending.",
    });

    const cancelled = await t.mutation(internal.emails.cancelEmail, { emailId });
    expect(cancelled).toBe(true);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).not.toHaveBeenCalled();

    const details = await t.query(internal.emails.getEmailStatus, { emailId });
    expect(details.componentStatus?.status).toBe("cancelled");
    expect(details.record?.status).toBe("cancelled");
  });

  it("verifies signed webhooks, updates sentEmails via onEmailEvent, and deduplicates events", async () => {
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({ success: true, emailSendId: "send_wh_789" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const t = createExampleTest();
    const emailId = await t.mutation(internal.emails.sendHtmlEmail, {
      to: "webhook@example.com",
      subject: "Webhook test",
      html: "<p>Hello!</p>",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Invalid signature is rejected with 401
    const badRes = await t.fetch("/sequenzy-webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sequenzy-Signature": "v1=0000000000000000",
        "X-Sequenzy-Timestamp": String(Math.floor(Date.now() / 1000)),
      },
      body: JSON.stringify({
        id: "evt_bad",
        type: "email.delivered",
        created_at: new Date().toISOString(),
        data: { emailSendId: "send_wh_789" },
      }),
    });
    expect(badRes.status).toBe(401);

    async function sendSignedWebhook(event: Record<string, unknown>) {
      const rawBody = JSON.stringify(event);
      const timestampSeconds = Math.floor(Date.now() / 1000);
      const signature = await signSequenzyWebhookPayload(
        "whsec_example_secret",
        timestampSeconds,
        rawBody,
      );
      return await t.fetch("/sequenzy-webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sequenzy-Signature": signature,
          "X-Sequenzy-Timestamp": String(timestampSeconds),
        },
        body: rawBody,
      });
    }

    const deliveredEvent = {
      id: "evt_delivered_1",
      type: "email.delivered",
      created_at: "2026-12-19T04:30:00.000Z",
      data: {
        emailSendId: "send_wh_789",
        recipient: "webhook@example.com",
        subject: "Webhook test",
      },
    };

    // Send delivered webhook twice to confirm idempotent event audit logging
    expect((await sendSignedWebhook(deliveredEvent)).status).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await sendSignedWebhook(deliveredEvent)).status).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Send opened and clicked webhooks
    expect(
      (
        await sendSignedWebhook({
          id: "evt_opened_1",
          type: "email.opened",
          created_at: "2026-12-19T04:31:00.000Z",
          data: { emailSendId: "send_wh_789", recipient: "webhook@example.com" },
        })
      ).status,
    ).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(
      (
        await sendSignedWebhook({
          id: "evt_clicked_1",
          type: "email.clicked",
          created_at: "2026-12-19T04:32:00.000Z",
          data: { emailSendId: "send_wh_789", recipient: "webhook@example.com" },
        })
      ).status,
    ).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const details = await t.query(internal.emails.getEmailStatus, { emailId });
    expect(details.componentStatus).toMatchObject({
      status: "delivered",
      opened: true,
      clicked: true,
      complained: false,
    });
    expect(details.record).toMatchObject({
      status: "delivered",
      sequenzyId: "send_wh_789",
      opened: true,
      clicked: true,
      complained: false,
      lastEventType: "email.clicked",
      lastEventAt: "2026-12-19T04:32:00.000Z",
    });
    expect(details.events.map((e) => e.eventId)).toEqual([
      "evt_delivered_1",
      "evt_opened_1",
      "evt_clicked_1",
    ]);
  });
});
