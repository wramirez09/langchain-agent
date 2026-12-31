import { gunzipSync, gzipSync } from "zlib";

import { cache, TTL } from "@/lib/cache";
import { tryBulkRedis } from "@/lib/redis";

/**
 * The raw CMS policy lists (NCD, and LCD/LCA per state): this instance's memory
 * first, then the copy in Redis that all instances share.
 *
 * Sharing does not make a list any older than it could be before. The shared
 * copy carries the time it was fetched from CMS, and an instance that picks it
 * up keeps it only for what is left of the same 30 minutes. Coverage rules
 * change, and a list decides which version of a policy the agent opens.
 */

const MAX_AGE_MS = TTL.LONG;
/** Servers' clocks may disagree a little; a later timestamp than this is wrong. */
const CLOCK_SKEW_MS = 60_000;

interface SharedList {
  fetchedAt: number;
  gz: string;
}

function sharedKey(key: string): string {
  return `medicare:list:v1:${key}`;
}

/** An error page or an empty list must not be handed to every other instance. */
function isUsable(data: any): boolean {
  return (
    Array.isArray(data?.data) &&
    data.data.length > 0 &&
    !(data.meta?.status?.id >= 400)
  );
}

function decode(entry: SharedList | null): any | null {
  if (typeof entry?.gz !== "string") return null;
  try {
    const data = JSON.parse(
      gunzipSync(Buffer.from(entry.gz, "base64")).toString("utf8"),
    );
    return isUsable(data) ? data : null;
  } catch {
    return null;
  }
}

/** The list under `key`, or `null` when the caller has to fetch it from CMS. */
export async function getCmsList(key: string): Promise<any | null> {
  const local = cache.get<any>(key);
  if (local) return local;

  const entry = await tryBulkRedis("Medicare list read", (redis) =>
    redis.get<SharedList>(sharedKey(key)),
  );
  const age = Date.now() - Number(entry?.fetchedAt);
  if (!(age >= -CLOCK_SKEW_MS && age < MAX_AGE_MS)) return null;

  const data = decode(entry);
  if (data) cache.set(key, data, Math.min(MAX_AGE_MS - age, MAX_AGE_MS));
  return data;
}

/**
 * Keep a list just fetched from CMS. The memory copy is set before this
 * returns; the shared write is best effort and need not be awaited.
 */
export async function putCmsList(key: string, data: any): Promise<void> {
  cache.set(key, data, MAX_AGE_MS);
  if (!isUsable(data)) return;

  const entry: SharedList = {
    fetchedAt: Date.now(),
    gz: gzipSync(JSON.stringify(data)).toString("base64"),
  };
  await tryBulkRedis("Medicare list write", (redis) =>
    redis.set(sharedKey(key), entry, { ex: MAX_AGE_MS / 1000 }),
  );
}
