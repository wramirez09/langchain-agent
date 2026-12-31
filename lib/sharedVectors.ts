import { tryBulkRedis } from "./redis";
import { sha256Hex } from "./text";

/**
 * Title vectors shared by every server instance, in one Redis hash.
 *
 * Without this each new instance re-embeds the same Medicare titles. The hash
 * is keyed by the title's own digest, which is what keeps it simple:
 *  - A vector can't go stale. It depends only on its title and the model, so a
 *    renamed policy is a different field, not an outdated one.
 *  - States covered by the same Medicare contractor list the same policies, so
 *    each is stored once rather than once per state.
 *  - Instances filling it at the same moment write identical values.
 *
 * Published text only. See `embedMany`'s `shared` option.
 */

export interface VectorSpace {
  model: string;
  dims: number;
}

/**
 * Counted from the first write and never extended, so titles CMS has retired
 * are dropped with the hash instead of piling up.
 */
const TTL_SECONDS = 30 * 24 * 60 * 60;

const SCALE_BYTES = 4;
/** Embeddings are unit length; anything further off than this is damage. */
const NORM_TOLERANCE = 0.05;

function hashKey(space: VectorSpace): string {
  return `medicare:vectors:v1:${space.model}`;
}

function fieldFor(text: string): string {
  return sha256Hex(text).slice(0, 32);
}

/**
 * One byte per dimension plus a scale: about 2 KB, against 8 KB as floats and
 * 21 KB as a JSON array. At 21 KB a single state's articles would exceed
 * Upstash's 10 MB request limit. The rounding moves a cosine by well under
 * 0.01, far less than separates two titles.
 */
export function encodeVector(vec: ArrayLike<number>): string | null {
  let max = 0;
  for (let i = 0; i < vec.length; i++) max = Math.max(max, Math.abs(vec[i]));
  if (!Number.isFinite(max) || max === 0) return null;

  const scale = max / 127;
  const buf = Buffer.alloc(SCALE_BYTES + vec.length);
  buf.writeFloatLE(scale, 0);
  for (let i = 0; i < vec.length; i++) {
    buf.writeInt8(Math.round(vec[i] / scale), SCALE_BYTES + i);
  }
  return buf.toString("base64");
}

/** `null` for anything that isn't a sound vector, so the caller recomputes. */
export function decodeVector(
  value: unknown,
  dims: number,
): Float32Array | null {
  if (typeof value !== "string") return null;
  const buf = Buffer.from(value, "base64");
  if (buf.length !== SCALE_BYTES + dims) return null;

  const scale = buf.readFloatLE(0);
  const vec = new Float32Array(dims);
  let sumSquares = 0;
  for (let i = 0; i < dims; i++) {
    vec[i] = buf.readInt8(SCALE_BYTES + i) * scale;
    sumSquares += vec[i] * vec[i];
  }
  // Written so that a NaN norm is rejected too.
  return Math.abs(Math.sqrt(sumSquares) - 1) <= NORM_TOLERANCE ? vec : null;
}

/** Vectors in `texts` order, `null` where the caller has to compute one. */
export async function readSharedVectors(
  space: VectorSpace,
  texts: string[],
): Promise<(Float32Array | null)[]> {
  const fields = texts.map(fieldFor);
  const stored = await tryBulkRedis("shared vector read", (redis) =>
    redis.hmget<Record<string, unknown>>(hashKey(space), ...fields),
  );
  return fields.map((f) => decodeVector(stored?.[f], space.dims));
}

/** Best effort; never rejects. */
export async function writeSharedVectors(
  space: VectorSpace,
  texts: string[],
  vectors: ArrayLike<number>[],
): Promise<void> {
  const entries: Record<string, string> = {};
  texts.forEach((text, i) => {
    const vec = vectors[i];
    const encoded = vec?.length === space.dims ? encodeVector(vec) : null;
    if (encoded) entries[fieldFor(text)] = encoded;
  });
  if (Object.keys(entries).length === 0) return;

  await tryBulkRedis("shared vector write", (redis) =>
    redis
      .pipeline()
      .hset(hashKey(space), entries)
      .expire(hashKey(space), TTL_SECONDS, "NX")
      .exec(),
  );
}
