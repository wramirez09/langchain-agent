import { Redis } from "@upstash/redis";

/**
 * Single shared Upstash Redis client for the public API.
 *
 * Everything that touches Redis (rate limiting, the API-key auth cache,
 * idempotency) goes through here so there is one connection config and one
 * place that decides what happens when Upstash isn't configured: we return
 * `null` and every caller degrades gracefully rather than throwing. Redis is a
 * performance and safety layer here, never the source of truth.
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

/** Test seam — drop the memoized client so env changes take effect. */
export function resetRedisForTests(): void {
  client = null;
}
