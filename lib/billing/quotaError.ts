/**
 * Recognise the free-plan 402 from `/api/chat/agents` in whatever shape the
 * chat client surfaces it. The `ai` package's useChat throws
 * `new Error(await response.text())`, so the JSON body arrives as the message;
 * a caller may also hand over the already-parsed body or the raw string.
 */
export type QuotaExceeded = {
  expired?: boolean;
  used: number | null;
  limit: number | null;
  resetsAt: string | null;
  upgradeUrl: string | null;
};

export function parseQuotaExceeded(error: unknown): QuotaExceeded | null {
  let body: unknown = error;
  if (error instanceof Error) body = error.message;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.error !== "QUOTA_EXCEEDED") return null;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    expired: b.expired === true,
    used: num(b.used),
    limit: num(b.limit),
    resetsAt: str(b.resetsAt),
    upgradeUrl: str(b.upgradeUrl),
  };
}
