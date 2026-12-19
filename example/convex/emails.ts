import {
  Sequenzy,
  vEmailId,
  vOnEmailEventArgs,
  vTrackingSettings,
} from "@sequenzy/convex";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";

export const sequenzy: Sequenzy = new Sequenzy(components.sequenzy, {
  onEmailEvent: internal.emails.handleEmailEvent,
});

/**
 * Queues a transactional HTML or plain-text email through Sequenzy and records
 * an app-level row in `sentEmails` so webhook callbacks can keep it up to date.
 */
export const sendHtmlEmail = internalMutation({
  args: {
    to: v.union(v.string(), v.array(v.string())),
    subject: v.string(),
    html: v.optional(v.string()),
    text: v.optional(v.string()),
    from: v.optional(v.string()),
    replyTo: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    trackingSettings: v.optional(vTrackingSettings),
  },
  returns: vEmailId,
  handler: async (ctx, args) => {
    const emailId = await sequenzy.sendEmail(ctx, {
      from: args.from,
      to: args.to,
      replyTo: args.replyTo,
      subject: args.subject,
      html: args.html,
      text: args.text,
      idempotencyKey: args.idempotencyKey,
      trackingSettings: args.trackingSettings,
    });

    await ctx.db.insert("sentEmails", {
      emailId,
      to: Array.isArray(args.to) ? args.to : [args.to],
      kind: "html",
      subject: args.subject,
      status: "queued",
      opened: false,
      clicked: false,
      complained: false,
    });

    return emailId;
  },
});

/**
 * Queues a dashboard-managed Sequenzy template by slug and variable payload.
 */
export const sendTemplateEmail = internalMutation({
  args: {
    to: v.union(v.string(), v.array(v.string())),
    slug: v.string(),
    subject: v.optional(v.string()),
    from: v.optional(v.string()),
    replyTo: v.optional(v.string()),
    variables: v.optional(v.record(v.string(), v.any())),
    idempotencyKey: v.optional(v.string()),
    trackingSettings: v.optional(vTrackingSettings),
  },
  returns: vEmailId,
  handler: async (ctx, args) => {
    const emailId = await sequenzy.sendTemplateEmail(ctx, {
      from: args.from,
      to: args.to,
      replyTo: args.replyTo,
      slug: args.slug,
      subject: args.subject,
      variables: args.variables,
      idempotencyKey: args.idempotencyKey,
      trackingSettings: args.trackingSettings,
    });

    await ctx.db.insert("sentEmails", {
      emailId,
      to: Array.isArray(args.to) ? args.to : [args.to],
      kind: "template",
      subject: args.subject,
      slug: args.slug,
      status: "queued",
      opened: false,
      clicked: false,
      complained: false,
    });

    return emailId;
  },
});

/**
 * Cancels a queued email before delivery completes.
 */
export const cancelEmail = internalMutation({
  args: {
    emailId: vEmailId,
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const cancelled = await sequenzy.cancelEmail(ctx, args.emailId);
    if (cancelled) {
      const record = await ctx.db
        .query("sentEmails")
        .withIndex("by_emailId", (q) => q.eq("emailId", args.emailId))
        .first();
      if (record) {
        await ctx.db.patch(record._id, { status: "cancelled" });
      }
    }
    return cancelled;
  },
});

/**
 * Returns live component delivery status alongside the app's tracking record
 * and webhook event audit trail.
 */
export const getEmailStatus = internalQuery({
  args: {
    emailId: vEmailId,
  },
  handler: async (ctx, args) => {
    const [componentStatus, record, events] = await Promise.all([
      sequenzy.status(ctx, args.emailId),
      ctx.db
        .query("sentEmails")
        .withIndex("by_emailId", (q) => q.eq("emailId", args.emailId))
        .first(),
      ctx.db
        .query("emailEvents")
        .withIndex("by_emailId", (q) => q.eq("emailId", args.emailId))
        .collect(),
    ]);

    return {
      componentStatus,
      record,
      events,
    };
  },
});

/**
 * Lists recent emails recorded by the example app (newest first), enriched with
 * live delivery status from the `@sequenzy/convex` component so status updates
 * (`sent`, `failed`, etc.) appear even before webhooks are configured.
 */
export const listSentEmails = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const rawLimit = args.limit ?? 20;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
      : 20;
    const rows = await ctx.db.query("sentEmails").order("desc").take(limit);
    return await Promise.all(
      rows.map(async (row) => {
        const live = await sequenzy.status(ctx, row.emailId);
        if (!live) return row;
        return {
          ...row,
          status: live.status,
          sequenzyId: live.sequenzyId ?? row.sequenzyId,
          opened: live.opened,
          clicked: live.clicked,
          complained: live.complained,
          errorMessage: live.errorMessage ?? row.errorMessage,
        };
      }),
    );
  },
});

/**
 * Webhook callback invoked by `@sequenzy/convex` after verifying the
 * `X-Sequenzy-Signature` header and updating component state.
 */
export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    const existingEvent = await ctx.db
      .query("emailEvents")
      .withIndex("by_eventId", (q) => q.eq("eventId", args.event.id))
      .first();

    if (!existingEvent) {
      await ctx.db.insert("emailEvents", {
        emailId: args.id,
        eventId: args.event.id,
        type: args.event.type,
        createdAt: args.event.created_at,
        recipient: args.event.data.recipient,
        subject: args.event.data.subject,
      });
    }

    const record = await ctx.db
      .query("sentEmails")
      .withIndex("by_emailId", (q) => q.eq("emailId", args.id))
      .first();

    if (record) {
      const latest = await sequenzy.status(ctx, args.id);
      if (latest) {
        const isNewerEvent =
          !record.lastEventAt || args.event.created_at >= record.lastEventAt;
        await ctx.db.patch(record._id, {
          status: latest.status,
          sequenzyId: latest.sequenzyId,
          opened: latest.opened,
          clicked: latest.clicked,
          complained: latest.complained,
          errorMessage: latest.errorMessage,
          ...(isNewerEvent
            ? {
                lastEventType: args.event.type,
                lastEventAt: args.event.created_at,
              }
            : {}),
        });
      }
    }

    return null;
  },
});
