import { v, type Infer } from "convex/values";

export const DEFAULT_API_BASE_URL = "https://api.sequenzy.com";
export const TRANSACTIONAL_SEND_PATH = "/api/v1/transactional/send";

export const vStatus = v.union(
  v.literal("queued"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("delivery_delayed"),
  v.literal("bounced"),
  v.literal("failed"),
  v.literal("cancelled"),
);
export type Status = Infer<typeof vStatus>;

export const vAttachment = v.object({
  filename: v.string(),
  content: v.optional(v.string()),
  path: v.optional(v.string()),
  contentType: v.optional(v.string()),
  contentId: v.optional(v.string()),
});
export type Attachment = Infer<typeof vAttachment>;

export const vTrackingSettings = v.object({
  openTracking: v.optional(v.boolean()),
  clickTracking: v.optional(v.boolean()),
  replyTracking: v.optional(v.boolean()),
});
export type TrackingSettings = Infer<typeof vTrackingSettings>;

export const vRuntimeConfig = v.object({
  apiKey: v.string(),
  apiBaseUrl: v.optional(v.string()),
  initialBackoffMs: v.number(),
  retryAttempts: v.number(),
  onEmailEvent: v.optional(v.string()),
});
export type RuntimeConfig = Infer<typeof vRuntimeConfig>;

export const vEmailEventType = v.union(
  v.literal("email.sent"),
  v.literal("email.delivered"),
  v.literal("email.delivery_delayed"),
  v.literal("email.bounced"),
  v.literal("email.failed"),
  v.literal("email.complained"),
  v.literal("email.opened"),
  v.literal("email.clicked"),
  v.literal("email.replied"),
  v.literal("email.unsubscribed"),
);
export type EmailEventType = Infer<typeof vEmailEventType>;

export const vEmailEvent = v.object({
  id: v.string(),
  type: vEmailEventType,
  created_at: v.string(),
  data: v.object({
    emailSendId: v.string(),
    recipient: v.optional(v.string()),
    subject: v.optional(v.string()),
    bounce: v.optional(v.any()),
    complaint: v.optional(v.any()),
    deliveryDelay: v.optional(v.any()),
    failure: v.optional(v.any()),
    click: v.optional(v.any()),
    open: v.optional(v.any()),
  }),
});
export type EmailEvent = Infer<typeof vEmailEvent>;

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : DEFAULT_API_BASE_URL;
}

export function redactSecret(message: string, secret: string): string {
  if (!secret) return message;
  return message.split(secret).join("[REDACTED]");
}
