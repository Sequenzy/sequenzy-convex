/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * To regenerate, run `npx convex codegen --component-dir ./src/component`.
 * @module
 */

import type { FunctionReference } from "convex/server";
import type {
  Attachment,
  EmailEvent,
  RuntimeConfig,
  Status,
  TrackingSettings,
} from "../shared.js";

export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    lib: {
      sendEmail: FunctionReference<
        "mutation",
        "internal",
        {
          config: RuntimeConfig;
          from?: string;
          to: Array<string>;
          cc?: Array<string>;
          bcc?: Array<string>;
          replyTo?: string;
          subject?: string;
          html?: string;
          text?: string;
          slug?: string;
          variables?: Record<string, any>;
          preview?: string;
          trackAs?: string;
          emailType?: string;
          subscriberExternalId?: string;
          trackingSettings?: TrackingSettings;
          deliver?: boolean;
          headers?: Record<string, string>;
          attachments?: Array<Attachment>;
          idempotencyKey?: string;
        },
        string,
        Name
      >;
      cancelEmail: FunctionReference<
        "mutation",
        "internal",
        { emailId: string },
        boolean,
        Name
      >;
      getStatus: FunctionReference<
        "query",
        "internal",
        { emailId: string },
        {
          status: Status;
          attempts: number;
          sequenzyId?: string;
          jobId?: string;
          errorMessage?: string;
          opened: boolean;
          clicked: boolean;
          complained: boolean;
          finalizedAt?: number;
        } | null,
        Name
      >;
      handleEmailEvent: FunctionReference<
        "mutation",
        "internal",
        { event: EmailEvent },
        boolean,
        Name
      >;
    };
  };
