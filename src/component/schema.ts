import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { vAttachment, vStatus, vTrackingSettings } from "./shared.js";

export default defineSchema({
  content: defineTable({
    content: v.bytes(),
    mimeType: v.string(),
  }),
  emails: defineTable({
    from: v.optional(v.string()),
    to: v.array(v.string()),
    cc: v.optional(v.array(v.string())),
    bcc: v.optional(v.array(v.string())),
    replyTo: v.optional(v.string()),
    subject: v.optional(v.string()),
    html: v.optional(v.id("content")),
    text: v.optional(v.id("content")),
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
    status: vStatus,
    attempts: v.number(),
    sequenzyId: v.optional(v.string()),
    jobId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    opened: v.boolean(),
    clicked: v.boolean(),
    complained: v.boolean(),
    finalizedAt: v.optional(v.number()),
    scheduledJobId: v.optional(v.id("_scheduled_functions")),
    onEmailEvent: v.optional(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_sequenzy_id", ["sequenzyId"]),
});
