const DEFAULT_TOLERANCE_SECONDS = 300;

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return toHex(signature);
}

/**
 * Signs an outbound webhook payload using Sequenzy's `v1:<timestamp>:<body>`
 * HMAC-SHA256 format. Useful for testing and verification.
 */
export async function signSequenzyWebhookPayload(
  secret: string | string[],
  timestampSeconds: number,
  rawBody: string,
): Promise<string> {
  const secrets = Array.isArray(secret) ? secret : [secret];
  const signedPayload = `v1:${timestampSeconds}:${rawBody}`;
  const parts = await Promise.all(
    secrets.map(async (s) => `v1=${await hmacSha256Hex(s, signedPayload)}`),
  );
  return parts.join(",");
}

export interface VerifyWebhookOptions {
  /** Allowed clock skew / replay window in seconds (default: 300). */
  toleranceSeconds?: number;
  /** Override current time in Unix seconds (for testing). */
  nowSeconds?: number;
}

/**
 * Verifies Sequenzy's `X-Sequenzy-Signature` and `X-Sequenzy-Timestamp` headers.
 * Supports rotated comma-separated `v1=<hex>` signatures and multiple candidate secrets.
 */
export async function verifySequenzyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
  webhookSecret: string | string[],
  options?: VerifyWebhookOptions,
): Promise<boolean> {
  if (!signatureHeader || !timestampHeader) return false;

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || !Number.isInteger(timestamp)) {
    return false;
  }

  const tolerance = options?.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > tolerance) {
    return false;
  }

  const presentedSignatures = signatureHeader
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3).toLowerCase())
    .filter((hex) => /^[0-9a-f]{64}$/.test(hex));

  if (presentedSignatures.length === 0) return false;

  const secrets = (
    Array.isArray(webhookSecret) ? webhookSecret : [webhookSecret]
  ).filter((s) => s.length > 0);
  if (secrets.length === 0) return false;

  const signedPayload = `v1:${timestamp}:${rawBody}`;
  for (const secret of secrets) {
    const expected = await hmacSha256Hex(secret, signedPayload);
    for (const presented of presentedSignatures) {
      if (timingSafeEqualHex(expected, presented)) {
        return true;
      }
    }
  }

  return false;
}
