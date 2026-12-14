import { v } from "convex/values";
import type { FunctionHandle } from "convex/server";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server.js";
import { internal } from "./_generated/api.js";
import type { Id } from "./_generated/dataModel.js";
import {
  TRANSACTIONAL_SEND_PATH,
  escapeHtml,
  normalizeBaseUrl,
  redactSecret,
  vAttachment,
  vEmailEvent,
  vRuntimeConfig,
  vStatus,
  vTrackingSettings,
  type EmailEvent,
  type Status,
} from "./shared.js";

const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

const TERMINAL_STATUSES = new Set<Status>([
  "delivered",
  "bounced",
  "failed",
  "cancelled",
]);

function encodeUtf8(value: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(value);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

function decodeUtf8(buffer: ArrayBuffer): string {
  return new TextDecoder().decode(buffer);
}

export const sendEmail = mutation({
  args: {
    config: vRuntimeConfig,
    from: v.optional(v.string()),
    to: v.array(v.string()),
    cc: v.optional(v.array(v.string())),
    bcc: v.optional(v.array(v.string())),
    replyTo: v.optional(v.string()),
    subject: v.optional(v.string()),
    html: v.optional(v.string()),
    text: v.optional(v.string()),
    slug: v.optional(v.string()),
    variables: v.optional(v.record(v.string(), v.any())),
    preview: v.optional(v.string()),
    trackAs: v.optional(v.string()),
    emailType: v.optional(v.string()),
    subscriberExternalId: v.optional(v.string()),
    trackingSettings: v.optional(vTrackingSettings),
    deliver: v.optional(v.boolean()),
    headers: v.optional(v.record(v.string(), v.string())),
    attachments: v.optional(v.array(vAttachment)),
    idempotencyKey: v.optional(v.string()),
  },
  returns: v.id("emails"),
  handler: async (ctx, args) => {
    if (args.to.length === 0) {
      throw new Error("Sequenzy sendEmail requires at least one recipient");
    }
    if (!args.slug && !args.subject) {
      throw new Error("Sequenzy sendEmail requires either subject or slug");
    }
    if (!args.slug && !args.html && !args.text) {
      throw new Error(
        "Sequenzy sendEmail requires html, text, or a template slug",
      );
    }

    let htmlId: Id<"content"> | undefined;
    if (args.html !== undefined) {
      htmlId = await ctx.db.insert("content", {
        content: encodeUtf8(args.html),
        mimeType: "text/html",
      });
    }

    let textId: Id<"content"> | undefined;
    if (args.text !== undefined) {
      textId = await ctx.db.insert("content", {
        content: encodeUtf8(args.text),
        mimeType: "text/plain",
      });
    }

    const emailId = await ctx.db.insert("emails", {
      from: args.from,
      to: args.to,
      cc: args.cc,
      bcc: args.bcc,
      replyTo: args.replyTo,
      subject: args.subject,
      html: htmlId,
      text: textId,
      slug: args.slug,
      variables: args.variables,
      preview: args.preview,
      trackAs: args.trackAs,
      emailType: args.emailType,
      subscriberExternalId: args.subscriberExternalId,
      trackingSettings: args.trackingSettings,
      deliver: args.deliver,
      headers: args.headers,
      attachments: args.attachments,
      idempotencyKey: args.idempotencyKey,
      status: "queued",
      attempts: 0,
      opened: false,
      clicked: false,
      complained: false,
      onEmailEvent: args.config.onEmailEvent,
    });

    const scheduledJobId = await ctx.scheduler.runAfter(
      0,
      internal.lib.deliverEmail,
      {
        emailId,
        config: args.config,
      },
    );

    await ctx.db.patch(emailId, { scheduledJobId });
    return emailId;
  },
});

export const cancelEmail = mutation({
  args: {
    emailId: v.id("emails"),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const email = await ctx.db.get(args.emailId);
    if (!email || email.status !== "queued") {
      return false;
    }
    if (email.scheduledJobId) {
      try {
        await ctx.scheduler.cancel(email.scheduledJobId);
      } catch {
        // Job may have already started or finished
      }
    }
    await ctx.db.patch(args.emailId, {
      status: "cancelled",
      finalizedAt: Date.now(),
      scheduledJobId: undefined,
    });
    return true;
  },
});

export const getStatus = query({
  args: {
    emailId: v.id("emails"),
  },
  returns: v.union(
    v.null(),
    v.object({
      status: vStatus,
      attempts: v.number(),
      sequenzyId: v.optional(v.string()),
      jobId: v.optional(v.string()),
      errorMessage: v.optional(v.string()),
      opened: v.boolean(),
      clicked: v.boolean(),
      complained: v.boolean(),
      finalizedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    const email = await ctx.db.get(args.emailId);
    if (!email) return null;
    return {
      status: email.status,
      attempts: email.attempts,
      sequenzyId: email.sequenzyId,
      jobId: email.jobId,
      errorMessage: email.errorMessage,
      opened: email.opened,
      clicked: email.clicked,
      complained: email.complained,
      finalizedAt: email.finalizedAt,
    };
  },
});

export const getEmailForDelivery = internalQuery({
  args: {
    emailId: v.id("emails"),
  },
  returns: v.union(
    v.null(),
    v.object({
      id: v.id("emails"),
      status: vStatus,
      attempts: v.number(),
      from: v.optional(v.string()),
      to: v.array(v.string()),
      cc: v.optional(v.array(v.string())),
      bcc: v.optional(v.array(v.string())),
      replyTo: v.optional(v.string()),
      subject: v.optional(v.string()),
      html: v.optional(v.string()),
      text: v.optional(v.string()),
      slug: v.optional(v.string()),
      variables: v.optional(v.record(v.string(), v.any())),
      preview: v.optional(v.string()),
      trackAs: v.optional(v.string()),
      emailType: v.optional(v.string()),
      subscriberExternalId: v.optional(v.string()),
      trackingSettings: v.optional(vTrackingSettings),
      deliver: v.optional(v.boolean()),
      headers: v.optional(v.record(v.string(), v.string())),
      attachments: v.optional(v.array(vAttachment)),
      idempotencyKey: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, args) => {
    const email = await ctx.db.get(args.emailId);
    if (!email) return null;

    const htmlDoc = email.html ? await ctx.db.get(email.html) : null;
    const textDoc = email.text ? await ctx.db.get(email.text) : null;

    return {
      id: email._id,
      status: email.status,
      attempts: email.attempts,
      from: email.from,
      to: email.to,
      cc: email.cc,
      bcc: email.bcc,
      replyTo: email.replyTo,
      subject: email.subject,
      html: htmlDoc ? decodeUtf8(htmlDoc.content) : undefined,
      text: textDoc ? decodeUtf8(textDoc.content) : undefined,
      slug: email.slug,
      variables: email.variables,
      preview: email.preview,
      trackAs: email.trackAs,
      emailType: email.emailType,
      subscriberExternalId: email.subscriberExternalId,
      trackingSettings: email.trackingSettings,
      deliver: email.deliver,
      headers: email.headers,
      attachments: email.attachments,
      idempotencyKey: email.idempotencyKey,
    };
  },
});

export const recordDeliveryResult = internalMutation({
  args: {
    emailId: v.id("emails"),
    config: vRuntimeConfig,
    attempts: v.number(),
    ok: v.boolean(),
    retryable: v.optional(v.boolean()),
    sequenzyId: v.optional(v.string()),
    jobId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const email = await ctx.db.get(args.emailId);
    if (!email || email.status !== "queued") {
      return null;
    }

    if (args.ok && args.sequenzyId) {
      await ctx.db.patch(args.emailId, {
        status: "sent",
        attempts: args.attempts,
        sequenzyId: args.sequenzyId,
        jobId: args.jobId,
        errorMessage: undefined,
        scheduledJobId: undefined,
      });
      return null;
    }

    if (args.retryable && args.attempts < args.config.retryAttempts) {
      const backoffMs =
        args.config.initialBackoffMs * Math.pow(2, Math.max(0, args.attempts - 1));
      const scheduledJobId = await ctx.scheduler.runAfter(
        backoffMs,
        internal.lib.deliverEmail,
        {
          emailId: args.emailId,
          config: args.config,
        },
      );
      await ctx.db.patch(args.emailId, {
        attempts: args.attempts,
        errorMessage: args.errorMessage,
        scheduledJobId,
      });
      return null;
    }

    await ctx.db.patch(args.emailId, {
      status: "failed",
      attempts: args.attempts,
      errorMessage: args.errorMessage ?? "Sequenzy delivery failed",
      finalizedAt: Date.now(),
      scheduledJobId: undefined,
    });
    return null;
  },
});

export const deliverEmail = internalAction({
  args: {
    emailId: v.id("emails"),
    config: vRuntimeConfig,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const email = await ctx.runQuery(internal.lib.getEmailForDelivery, {
      emailId: args.emailId,
    });
    if (!email || email.status !== "queued") {
      return null;
    }

    const attempt = email.attempts + 1;
    const url = `${normalizeBaseUrl(args.config.apiBaseUrl)}${TRANSACTIONAL_SEND_PATH}`;

    const payload: Record<string, unknown> = {
      to: email.to.length === 1 ? email.to[0] : email.to,
    };
    if (email.from) payload.from = email.from;
    if (email.cc && email.cc.length > 0) payload.cc = email.cc;
    if (email.bcc && email.bcc.length > 0) payload.bcc = email.bcc;
    if (email.replyTo) payload.replyTo = email.replyTo;
    if (email.subject) payload.subject = email.subject;
    if (email.slug) {
      payload.slug = email.slug;
    } else {
      const bodyHtml =
        email.html && email.html.length > 0
          ? email.html
          : email.text
            ? `<pre>${escapeHtml(email.text)}</pre>`
            : undefined;
      if (bodyHtml) payload.body = bodyHtml;
    }
    if (email.variables) payload.variables = email.variables;
    if (email.preview) payload.preview = email.preview;
    if (email.trackAs) payload.trackAs = email.trackAs;
    if (email.emailType) payload.emailType = email.emailType;
    if (email.subscriberExternalId) {
      payload.subscriberExternalId = email.subscriberExternalId;
    }
    if (email.trackingSettings) {
      payload.trackingSettings = email.trackingSettings;
    }
    if (typeof email.deliver === "boolean") payload.deliver = email.deliver;
    if (email.headers) payload.headers = email.headers;
    if (email.attachments && email.attachments.length > 0) {
      payload.attachments = email.attachments;
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${args.config.apiKey}`,
          "Idempotency-Key": email.idempotencyKey ?? String(email.id),
        },
        body: JSON.stringify(payload),
      });

      const rawText = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (
        response.ok &&
        parsed?.success === true &&
        typeof parsed.emailSendId === "string" &&
        parsed.emailSendId.length > 0
      ) {
        await ctx.runMutation(internal.lib.recordDeliveryResult, {
          emailId: args.emailId,
          config: args.config,
          attempts: attempt,
          ok: true,
          sequenzyId: parsed.emailSendId,
          jobId: typeof parsed.jobId === "string" ? parsed.jobId : undefined,
        });
        return null;
      }

      const apiError =
        typeof parsed?.error === "string"
          ? parsed.error
          : response.ok
            ? "Sequenzy API returned 2xx without explicit success and emailSendId"
            : `Sequenzy API error (HTTP ${response.status})`;
      const retryable = !response.ok && RETRYABLE_STATUS_CODES.has(response.status);

      await ctx.runMutation(internal.lib.recordDeliveryResult, {
        emailId: args.emailId,
        config: args.config,
        attempts: attempt,
        ok: false,
        retryable,
        errorMessage: redactSecret(apiError, args.config.apiKey),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await ctx.runMutation(internal.lib.recordDeliveryResult, {
        emailId: args.emailId,
        config: args.config,
        attempts: attempt,
        ok: false,
        retryable: true,
        errorMessage: redactSecret(msg, args.config.apiKey),
      });
    }

    return null;
  },
});

export const handleEmailEvent = mutation({
  args: {
    event: vEmailEvent,
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const email = await ctx.db
      .query("emails")
      .withIndex("by_sequenzy_id", (q) =>
        q.eq("sequenzyId", args.event.data.emailSendId),
      )
      .first();

    if (!email) {
      return false;
    }

    const patch: Partial<{
      status: Status;
      opened: boolean;
      clicked: boolean;
      complained: boolean;
      errorMessage: string;
      finalizedAt: number;
    }> = {};

    const isTerminal = TERMINAL_STATUSES.has(email.status);

    switch (args.event.type) {
      case "email.sent":
        if (!isTerminal && email.status === "queued") {
          patch.status = "sent";
        }
        break;
      case "email.delivery_delayed":
        if (!isTerminal) {
          patch.status = "delivery_delayed";
        }
        break;
      case "email.delivered":
        if (!isTerminal) {
          patch.status = "delivered";
          patch.finalizedAt = Date.now();
        }
        break;
      case "email.bounced":
        if (!isTerminal) {
          patch.status = "bounced";
          patch.finalizedAt = Date.now();
          const diag = args.event.data.bounce?.diagnosticCode;
          if (typeof diag === "string") {
            patch.errorMessage = diag;
          }
        }
        break;
      case "email.failed":
        if (!isTerminal) {
          patch.status = "failed";
          patch.finalizedAt = Date.now();
          const diag = args.event.data.failure?.diagnosticCode;
          if (typeof diag === "string") {
            patch.errorMessage = diag;
          }
        }
        break;
      case "email.complained":
        patch.complained = true;
        break;
      case "email.opened":
        patch.opened = true;
        break;
      case "email.clicked":
        patch.clicked = true;
        break;
      case "email.replied":
      case "email.unsubscribed":
        break;
    }

    if (Object.keys(patch).length > 0) {
      await ctx.db.patch(email._id, patch);
    }

    if (email.onEmailEvent) {
      const handle = email.onEmailEvent as FunctionHandle<
        "mutation",
        { id: string; event: EmailEvent }
      >;
      await ctx.scheduler.runAfter(0, handle, {
        id: String(email._id),
        event: args.event,
      });
    }

    return true;
  },
});
