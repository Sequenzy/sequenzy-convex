import {
  createFunctionHandle,
  internalMutationGeneric,
  type FunctionReference,
  type FunctionVisibility,
  type GenericActionCtx,
  type GenericDataModel,
  type GenericMutationCtx,
  type GenericQueryCtx,
} from "convex/server";
import { v, type VString } from "convex/values";
import type { ComponentApi } from "../component/_generated/component.js";
import {
  vAttachment,
  vEmailEvent,
  vStatus,
  vTrackingSettings,
  type Attachment,
  type EmailEvent,
  type RuntimeConfig,
  type Status,
  type TrackingSettings,
} from "../component/shared.js";
import {
  signSequenzyWebhookPayload,
  verifySequenzyWebhookSignature,
  type VerifyWebhookOptions,
} from "../component/webhook.js";

export type SequenzyComponent = ComponentApi;
export type EmailId = string & { __isEmailId: true };
export const vEmailId = v.string() as VString<EmailId>;
export const vOnEmailEventArgs = v.object({
  id: vEmailId,
  event: vEmailEvent,
});

export {
  signSequenzyWebhookPayload,
  verifySequenzyWebhookSignature,
  vAttachment,
  vEmailEvent,
  vStatus,
  vTrackingSettings,
};
export type {
  Attachment,
  EmailEvent,
  Status,
  TrackingSettings,
  VerifyWebhookOptions,
};

export type SequenzyOptions = {
  /** Sequenzy API key (defaults to `process.env.SEQUENZY_API_KEY`). */
  apiKey?: string;
  /** Optional API base URL override (defaults to `https://api.sequenzy.com`). */
  apiBaseUrl?: string;
  /** Webhook signing secret(s) (defaults to `process.env.SEQUENZY_WEBHOOK_SECRET`). */
  webhookSecret?: string | string[];
  /** Initial retry backoff in milliseconds for transient failures (default: 30000). */
  initialBackoffMs?: number;
  /** Max total delivery attempts including the first try (default: 5). */
  retryAttempts?: number;
  /** Optional mutation invoked when verified Sequenzy webhook events arrive. */
  onEmailEvent?: FunctionReference<
    "mutation",
    FunctionVisibility,
    { id: EmailId; event: EmailEvent }
  > | null;
};

export type SendEmailOptions = {
  from?: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
  subject: string;
  html?: string;
  text?: string;
  preview?: string;
  trackAs?: string;
  variables?: Record<string, unknown>;
  emailType?: string;
  subscriberExternalId?: string;
  trackingSettings?: TrackingSettings;
  deliver?: boolean;
  headers?: Record<string, string>;
  attachments?: Attachment[];
  idempotencyKey?: string;
};

export type SendTemplateEmailOptions = Omit<
  SendEmailOptions,
  "subject" | "html" | "text"
> & {
  slug: string;
  subject?: string;
};

type RunMutationCtx = Pick<
  GenericMutationCtx<GenericDataModel>,
  "runMutation"
>;
type RunQueryCtx = Pick<GenericQueryCtx<GenericDataModel>, "runQuery">;
type RunActionCtx = Pick<
  GenericActionCtx<GenericDataModel>,
  "runMutation" | "runQuery"
>;

function toList(value?: string | string[]): string[] | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [value];
}

export class Sequenzy {
  public readonly component: ComponentApi;
  private readonly options: SequenzyOptions;

  constructor(component: ComponentApi, options: SequenzyOptions = {}) {
    this.component = component;
    this.options = options;
  }

  private async resolveRuntimeConfig(): Promise<RuntimeConfig> {
    const apiKey = this.options.apiKey ?? process.env.SEQUENZY_API_KEY;
    if (!apiKey) {
      throw new Error(
        "SEQUENZY_API_KEY is not configured. Pass apiKey to new Sequenzy(components.sequenzy, { apiKey }) or set the SEQUENZY_API_KEY environment variable.",
      );
    }

    const onEmailEvent = this.options.onEmailEvent
      ? await createFunctionHandle(this.options.onEmailEvent)
      : undefined;

    return {
      apiKey,
      apiBaseUrl: this.options.apiBaseUrl ?? process.env.SEQUENZY_API_BASE_URL,
      initialBackoffMs: this.options.initialBackoffMs ?? 30_000,
      retryAttempts: this.options.retryAttempts ?? 5,
      onEmailEvent,
    };
  }

  /**
   * Queues a transactional HTML or plain-text email for durable delivery via Sequenzy.
   */
  async sendEmail(
    ctx: RunMutationCtx,
    options: SendEmailOptions,
  ): Promise<EmailId> {
    const config = await this.resolveRuntimeConfig();
    const id = await ctx.runMutation(this.component.lib.sendEmail, {
      config,
      from: options.from,
      to: toList(options.to) ?? [],
      cc: toList(options.cc),
      bcc: toList(options.bcc),
      replyTo: options.replyTo,
      subject: options.subject,
      html: options.html,
      text: options.text,
      preview: options.preview,
      trackAs: options.trackAs,
      variables: options.variables,
      emailType: options.emailType,
      subscriberExternalId: options.subscriberExternalId,
      trackingSettings: options.trackingSettings,
      deliver: options.deliver,
      headers: options.headers,
      attachments: options.attachments,
      idempotencyKey: options.idempotencyKey,
    });
    return id as EmailId;
  }

  /**
   * Queues a dashboard-managed Sequenzy transactional template by slug.
   */
  async sendTemplateEmail(
    ctx: RunMutationCtx,
    options: SendTemplateEmailOptions,
  ): Promise<EmailId> {
    const config = await this.resolveRuntimeConfig();
    const id = await ctx.runMutation(this.component.lib.sendEmail, {
      config,
      from: options.from,
      to: toList(options.to) ?? [],
      cc: toList(options.cc),
      bcc: toList(options.bcc),
      replyTo: options.replyTo,
      subject: options.subject,
      slug: options.slug,
      variables: options.variables,
      preview: options.preview,
      trackAs: options.trackAs,
      emailType: options.emailType,
      subscriberExternalId: options.subscriberExternalId,
      trackingSettings: options.trackingSettings,
      deliver: options.deliver,
      headers: options.headers,
      attachments: options.attachments,
      idempotencyKey: options.idempotencyKey,
    });
    return id as EmailId;
  }

  /**
   * Cancels a queued email if delivery has not completed yet.
   */
  async cancelEmail(ctx: RunMutationCtx, emailId: EmailId): Promise<boolean> {
    return await ctx.runMutation(this.component.lib.cancelEmail, { emailId });
  }

  /**
   * Returns current delivery status and engagement flags for an email.
   */
  async status(ctx: RunQueryCtx, emailId: EmailId) {
    return await ctx.runQuery(this.component.lib.getStatus, { emailId });
  }

  /**
   * Verifies an incoming Sequenzy webhook HTTP request and updates email state.
   */
  async handleSequenzyEventWebhook(
    ctx: RunActionCtx,
    req: Request,
    verifyOptions?: VerifyWebhookOptions,
  ): Promise<Response> {
    const webhookSecret =
      this.options.webhookSecret ?? process.env.SEQUENZY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return new Response("SEQUENZY_WEBHOOK_SECRET is not configured", {
        status: 500,
      });
    }

    const rawBody = await req.text();
    const signature = req.headers.get("X-Sequenzy-Signature");
    const timestamp = req.headers.get("X-Sequenzy-Timestamp");

    const valid = await verifySequenzyWebhookSignature(
      rawBody,
      signature,
      timestamp,
      webhookSecret,
      verifyOptions,
    );
    if (!valid) {
      return new Response("Invalid Sequenzy webhook signature", {
        status: 401,
      });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return new Response("Invalid JSON payload", { status: 400 });
    }

    const data = payload.data as Record<string, unknown> | undefined;
    const type = payload.type;
    if (
      typeof payload.id !== "string" ||
      typeof type !== "string" ||
      !type.startsWith("email.") ||
      typeof data?.emailSendId !== "string"
    ) {
      return new Response(null, { status: 204 });
    }

    const createdAt =
      typeof payload.created_at === "string"
        ? payload.created_at
        : new Date().toISOString();

    await ctx.runMutation(this.component.lib.handleEmailEvent, {
      event: {
        id: payload.id,
        type: type as EmailEvent["type"],
        created_at: createdAt,
        data: {
          emailSendId: data.emailSendId,
          recipient:
            typeof data.recipient === "string" ? data.recipient : undefined,
          subject: typeof data.subject === "string" ? data.subject : undefined,
          bounce: data.bounce,
          complaint: data.complaint,
          deliveryDelay: data.deliveryDelay,
          failure: data.failure,
          click: data.click,
          open: data.open,
        },
      },
    });

    return new Response(null, { status: 200 });
  }

  /**
   * Helper to define a strongly typed `onEmailEvent` internalMutation handler.
   */
  defineOnEmailEventHandler(
    handler: (
      ctx: GenericMutationCtx<GenericDataModel>,
      args: { id: EmailId; event: EmailEvent },
    ) => Promise<void>,
  ) {
    return internalMutationGeneric({
      args: vOnEmailEventArgs,
      handler,
    });
  }
}
