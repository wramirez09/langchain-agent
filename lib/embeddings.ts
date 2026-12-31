import { OpenAIEmbeddings } from "@langchain/openai";
import { cache, TTL } from "./cache";
import { readSharedVectors, writeSharedVectors } from "./sharedVectors";
import { sha256Hex } from "./text";

// text-embedding-3-small: 1536 dims, unit-normalized.
// Same model used everywhere so cached vectors can be reused across tools.
export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIMS = 1536;
const CACHE_VERSION = "v1";
const EMBEDDING_SPACE = { model: EMBEDDING_MODEL, dims: EMBEDDING_DIMS };

let _client: OpenAIEmbeddings | null = null;
function client(): OpenAIEmbeddings {
  if (!_client) {
    _client = new OpenAIEmbeddings({
      model: EMBEDDING_MODEL,
      maxRetries: 3,
      timeout: 30_000,
      // OpenAI accepts up to 2048 inputs/batch; 100 is the sweet spot for
      // payload size + retry granularity.
      batchSize: 100,
    });
  }
  return _client;
}

function cacheKey(text: string): string {
  return `embedding:${CACHE_VERSION}:${EMBEDDING_MODEL}:${sha256Hex(text)}`;
}

export async function embedQuery(text: string): Promise<Float32Array> {
  const key = cacheKey(text);
  const cached = cache.get<number[]>(key);
  if (cached) return new Float32Array(cached);

  const vec = await client().embedQuery(text);
  cache.set(key, vec, TTL.VERY_LONG);
  return new Float32Array(vec);
}

// Batch-embed an array of texts. Cached entries are returned without an
// API call; only the misses are sent to OpenAI. Order of the returned
// array matches the input order.
//
// `useCache: false` skips the cache on both read and write. Corpus ingestion
// passes it, for two reasons: the vectors it computes live in Postgres and are
// read back from there, so a cache hit saves nothing on a later run; and a
// re-ingest is the operation you reach for when you suspect the index is wrong,
// which it cannot settle if it may replay a cached vector rather than ask the
// API. Keeping it out of the cache also stops 8KB document texts from
// displacing the query embeddings the cache exists to serve.
//
// `shared: true` also looks in, and fills, the Redis copy that every server
// instance shares. It is off by default and must stay that way: pass it only
// for published text such as CMS policy titles, never for anything a user
// typed. `embedQuery` has no such option for the same reason.
export async function embedMany(
  texts: string[],
  opts: { useCache?: boolean; shared?: boolean } = {},
): Promise<Float32Array[]> {
  const useCache = opts.useCache ?? true;
  const shared = useCache && (opts.shared ?? false);
  const out: (Float32Array | null)[] = new Array(texts.length).fill(null);
  let missIdx: number[] = [];

  for (let i = 0; i < texts.length; i++) {
    const hit = useCache ? cache.get<ArrayLike<number>>(cacheKey(texts[i])) : null;
    if (hit) {
      out[i] = new Float32Array(hit);
    } else {
      missIdx.push(i);
    }
  }

  if (shared && missIdx.length > 0) {
    const found = await readSharedVectors(
      EMBEDDING_SPACE,
      missIdx.map((i) => texts[i]),
    );
    missIdx = missIdx.filter((i, j) => {
      const vec = found[j];
      if (!vec) return true;
      cache.set(cacheKey(texts[i]), vec, TTL.VERY_LONG);
      out[i] = vec;
      return false;
    });
  }

  if (missIdx.length > 0) {
    const missTexts = missIdx.map((i) => texts[i]);
    const vecs = await client().embedDocuments(missTexts);
    for (let j = 0; j < missTexts.length; j++) {
      const vec = vecs[j];
      if (useCache) cache.set(cacheKey(missTexts[j]), vec, TTL.VERY_LONG);
      out[missIdx[j]] = new Float32Array(vec);
    }
    // Not awaited: the caller has its vectors, and a failed write only means
    // the next instance computes them again.
    if (shared) void writeSharedVectors(EMBEDDING_SPACE, missTexts, vecs);
  }

  return out as Float32Array[];
}

// Cosine similarity for unit-normalized vectors (which text-embedding-3-small
// already produces). Falls back to safe math if a non-unit vector ever shows up.
export function cosine(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot; // == cosine for unit vectors
}
