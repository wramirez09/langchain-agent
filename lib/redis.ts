import { Redis } from "@upstash/redis";

/**
 * Single shared Upstash Redis client for the public API.
 *
 * Everything that touches Redis (rate limiting, the API-key auth cache,
 * idempotency, the shared Medicare cache) goes through here so there is one
 * connection config and one place that decides what happens when Upstash isn't
 * configured: we return `null` and every caller degrades gracefully rather than
 * throwing. Redis is a performance and safety layer here, never the source of
 * truth.
 */

let client: Redis | null = null;

/**
 * REST credentials, under either name. `UPSTASH_REDIS_REST_*` is what an
 * Upstash console database gives you; the Vercel Marketplace "Upstash for
 * Redis" integration injects `KV_REST_API_*` instead. Accepting both means
 * connecting the database to the project is the whole setup. A URL and token
 * are only used as a pair from the same name, so they never mix.
 */
function redisCredentials(): { url: string; token: string } | null {
  const pairs: Array<[string | undefined, string | undefined]> = [
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
  ];
  for (const [url, token] of pairs) {
    if (url && token) return { url, token };
  }
  return null;
}

export function getRedis(): Redis | null {
  if (client) return client;
  const creds = redisCredentials();
  if (!creds) return null;
  client = new Redis(creds);
  return client;
}

/** True when Upstash credentials are present (under either name). */
export function isRedisConfigured(): boolean {
  return redisCredentials() !== null;
}

/** How long a bulk call may take before the caller falls back. */
const BULK_TIMEOUT_MS = 2_000;
/** After a bulk failure, skip Redis this long so one run pays at most once. */
const BULK_COOLDOWN_MS = 10_000;

let bulkClient: Redis | null = null;
let bulkDownUntil = 0;

/**
 * Run one cache operation that moves a lot of data (the shared Medicare lists
 * and title vectors). Resolves to `null` when Redis is unconfigured, slow or
 * failing, and never rejects: the caller always has a slower source of truth.
 *
 * It has its own client because its needs differ from the rate limiter's.
 * There are no retries and a hard timeout, since rebuilding locally beats
 * waiting, and replies come back unencoded: the SDK's default base64 wrapper
 * would add a third to every download, which counts against the plan's monthly
 * bandwidth.
 */
export async function tryBulkRedis<T>(
  label: string,
  op: (redis: Redis) => Promise<T>,
): Promise<T | null> {
  const creds = redisCredentials();
  if (!creds || Date.now() < bulkDownUntil) return null;
  bulkClient ??= new Redis({
    ...creds,
    retry: false,
    responseEncoding: false,
    signal: () => AbortSignal.timeout(BULK_TIMEOUT_MS),
  });

  const startedAt = Date.now();
  try {
    return await op(bulkClient);
  } catch (err) {
    // A call that "took" far longer than its timeout was suspended with its
    // serverless instance. That says nothing about Redis, so don't cool down.
    if (Date.now() - startedAt < 2 * BULK_TIMEOUT_MS) {
      bulkDownUntil = Date.now() + BULK_COOLDOWN_MS;
    }
    // Upstash's error text quotes the whole command, which here can be megabytes.
    const reason = String((err as Error)?.message ?? err).slice(0, 200);
    console.warn(`[redis] ${label} failed, continuing without it: ${reason}`);
    return null;
  }
}

/** Test seam — drop the memoized clients so env changes take effect. */
export function resetRedisForTests(): void {
  client = null;
  bulkClient = null;
  bulkDownUntil = 0;
}
