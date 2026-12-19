import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { vEmailId, vStatus } from "@sequenzy/convex";

export default defineSchema({
  sentEmails: defineTable({
    emailId: vEmailId,
    to: v.array(v.string()),
    kind: v.union(v.literal("html"), v.literal("template")),
    subject: v.optional(v.string()),
    slug: v.optional(v.string()),
    status: vStatus,
    sequenzyId: v.optional(v.string()),
    opened: v.boolean(),
    clicked: v.boolean(),
    complained: v.boolean(),
    errorMessage: v.optional(v.string()),
    lastEventType: v.optional(v.string()),
    lastEventAt: v.optional(v.string()),
  }).index("by_emailId", ["emailId"]),

  emailEvents: defineTable({
    emailId: vEmailId,
    eventId: v.string(),
    type: v.string(),
    createdAt: v.string(),
    recipient: v.optional(v.string()),
    subject: v.optional(v.string()),
  })
    .index("by_emailId", ["emailId"])
    .index("by_eventId", ["eventId"]),
});
