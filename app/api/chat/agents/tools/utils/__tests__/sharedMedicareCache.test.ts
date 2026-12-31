/** @jest-environment node */

/**
 * The Medicare lists and title vectors that server instances share through
 * Redis, exercised through the real NCD tool. `cache.clear()` stands in for a
 * new instance: its memory is empty and Redis is not.
 */

const mockStore = new Map<string, any>();
const mockTtl = new Map<string, number>();
let mockRedisDown = false;
const mockCalls: string[] = [];

jest.mock("@upstash/redis", () => {
  const run = async (name: string, fn: () => any) => {
    mockCalls.push(name);
    if (mockRedisDown) throw new Error("upstash down");
    return fn();
  };
  class Redis {
    get = (k: string) => run("get", () => mockStore.get(k) ?? null);
    set = (k: string, v: any, opts: { ex: number }) =>
      run("set", () => {
        mockStore.set(k, v);
        mockTtl.set(k, opts.ex);
      });
    hmget = (k: string, ...fields: string[]) =>
      run("hmget", () => {
        const hash = mockStore.get(k);
        if (!hash || !fields.some((f) => f in hash)) return null;
        return Object.fromEntries(fields.map((f) => [f, hash[f] ?? null]));
      });
    pipeline() {
      const ops: Array<() => void> = [];
      const p = {
        hset: (k: string, v: any) => {
          ops.push(() => mockStore.set(k, { ...mockStore.get(k), ...v }));
          return p;
        },
        expire: (k: string, ttl: number, mode: string) => {
          ops.push(() => {
            if (mode !== "NX" || !mockTtl.has(k)) mockTtl.set(k, ttl);
          });
          return p;
        },
        exec: () => run("pipeline", () => ops.forEach((op) => op())),
      };
      return p;
    }
  }
  return { Redis };
});

const mockEmbedDocuments = jest.fn();
const mockEmbedQuery = jest.fn();
jest.mock("@langchain/openai", () => ({
  OpenAIEmbeddings: class {
    embedDocuments = (...a: any[]) => mockEmbedDocuments(...a);
    embedQuery = (...a: any[]) => mockEmbedQuery(...a);
  },
}));

import { cache, TTL } from "@/lib/cache";
import { resetRedisForTests } from "@/lib/redis";
import { NCDCoverageSearchTool } from "../../NCDCoverageSearchTool";
import { getCmsList, putCmsList } from "../cmsListCache";

const LIST_KEY = "medicare:list:v1:cms-ncd-raw-data";
const VECTOR_KEY = "medicare:vectors:v1:text-embedding-3-small";
const PATIENT_TEXT = "wheelchair for a patient who fell in March";

/** A unit vector along one axis, chosen by the text. */
function fakeVector(text: string): number[] {
  const v = new Array(1536).fill(0);
  v[[...text].reduce((n, c) => n + c.charCodeAt(0), 0) % 1536] = 1;
  return v;
}

const ncd = (id: number, title: string, version = 1) => ({
  document_id: id,
  document_version: version,
  document_display_id: `${id}.1`,
  title,
});

let cmsList: any;
let originalFetch: typeof fetch;
let warn: jest.SpyInstance;

/** Let the writes nobody awaits finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function search(query = "wheelchair") {
  const out = await new NCDCoverageSearchTool()._call({
    query,
    maxResults: 10,
  });
  await settle();
  return JSON.parse(out);
}

beforeEach(() => {
  process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  resetRedisForTests();
  cache.clear();
  mockStore.clear();
  mockTtl.clear();
  mockCalls.length = 0;
  mockRedisDown = false;
  mockEmbedDocuments
    .mockReset()
    .mockImplementation(async (t: string[]) => t.map(fakeVector));
  mockEmbedQuery
    .mockReset()
    .mockImplementation(async (t: string) => fakeVector(t));

  cmsList = {
    meta: { status: { id: 200 } },
    data: [
      ncd(280, "Mobility Assistive Equipment wheelchair"),
      ncd(220, "Magnetic Resonance Imaging"),
    ],
  };
  originalFetch = global.fetch;
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => cmsList,
  })) as any;
  jest.spyOn(console, "log").mockImplementation(() => {});
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  resetRedisForTests();
  jest.restoreAllMocks();
});

describe("shared Medicare cache", () => {
  it("lets a new instance answer without CMS or the title embeddings", async () => {
    const first = await search();
    cache.clear();
    const second = await search();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockEmbedDocuments).toHaveBeenCalledTimes(1);
    expect(second.topMatches.map((m: any) => m.id)).toEqual(
      first.topMatches.map((m: any) => m.id),
    );
    expect(second.topMatches[0].id).toBe("280-1");
  });

  it("never stores what the user searched for", async () => {
    await search(PATIENT_TEXT);

    const { createHash } = await import("crypto");
    const digest = createHash("sha256")
      .update(PATIENT_TEXT)
      .digest("hex")
      .slice(0, 32);
    expect([...mockStore.keys()].sort()).toEqual([LIST_KEY, VECTOR_KEY].sort());
    expect(Object.keys(mockStore.get(VECTOR_KEY))).toHaveLength(
      cmsList.data.length,
    );
    expect(mockStore.get(VECTOR_KEY)).not.toHaveProperty(digest);
    expect(JSON.stringify([...mockStore])).not.toContain("March");
  });

  it("embeds only the policies CMS added, and serves the new version", async () => {
    await search();
    cache.clear();
    mockStore.delete(LIST_KEY); // its 30 minutes are up
    cmsList = {
      ...cmsList,
      data: [
        ncd(280, "Mobility Assistive Equipment wheelchair", 2),
        ncd(220, "Magnetic Resonance Imaging"),
        ncd(150, "Lumbar Artificial Disc Replacement"),
      ],
    };

    const out = await search();

    expect(mockEmbedDocuments).toHaveBeenLastCalledWith([
      "Lumbar Artificial Disc Replacement 150.1",
    ]);
    expect(out.topMatches[0].id).toBe("280-2");
  });

  it("serves a revised policy within one instance even if the count is unchanged", async () => {
    await search();
    cache.delete("cms-ncd-raw-data");
    mockStore.delete(LIST_KEY);
    cmsList = {
      ...cmsList,
      data: [ncd(280, cmsList.data[0].title, 2), cmsList.data[1]],
    };

    const out = await search("wheelchair equipment");

    expect(out.topMatches[0].id).toBe("280-2");
  });

  it("answers as before when Redis is failing, and stops asking it", async () => {
    mockRedisDown = true;

    const out = await search();

    expect(out.topMatches[0].id).toBe("280-1");
    expect(mockCalls).toEqual(["get"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("answers as before with no Redis configured", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    resetRedisForTests();

    const out = await search();

    expect(out.topMatches[0].id).toBe("280-1");
    expect(mockCalls).toEqual([]);
  });

  it("rebuilds damaged entries instead of using them", async () => {
    await search();
    const intact = structuredClone(mockStore.get(VECTOR_KEY));
    cache.clear();
    const [field] = Object.keys(intact);
    mockStore.get(VECTOR_KEY)[field] = "damaged";
    mockStore.set(LIST_KEY, { fetchedAt: Date.now(), gz: "damaged" });

    const out = await search();

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockEmbedDocuments.mock.calls[1][0]).toHaveLength(1);
    expect(mockStore.get(VECTOR_KEY)).toEqual(intact);
    expect(out.topMatches[0].id).toBe("280-1");
  });

  it("copes with several new instances filling it at once", async () => {
    const results = await Promise.all([
      search("wheelchair"),
      search("wheelchair a"),
      search("wheelchair b"),
    ]);

    for (const r of results) expect(r.topMatches[0].id).toBe("280-1");
    expect(Object.keys(mockStore.get(VECTOR_KEY))).toHaveLength(2);
  });

  it("gives the vectors 30 days from the first write, not the latest", async () => {
    await search();
    expect(mockTtl.get(VECTOR_KEY)).toBe(30 * 24 * 60 * 60);

    mockTtl.set(VECTOR_KEY, 5);
    cache.clear();
    mockStore.delete(LIST_KEY);
    cmsList.data.push(ncd(150, "Lumbar Artificial Disc Replacement"));
    await search();

    expect(mockTtl.get(VECTOR_KEY)).toBe(5);
  });
});

describe("shared list age", () => {
  it("counts the 30 minutes from the CMS fetch, not from the pick-up", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000_000);
    await putCmsList("k", cmsList);
    expect(mockTtl.get("medicare:list:v1:k")).toBe(TTL.LONG / 1000);

    // Another instance picks it up 20 minutes later…
    cache.clear();
    now.mockReturnValue(1_000_000_000 + 20 * 60_000);
    expect(await getCmsList("k")).toEqual(cmsList);

    // …and lets go of it 30 minutes after the fetch.
    now.mockReturnValue(1_000_000_000 + 31 * 60_000);
    expect(await getCmsList("k")).toBeNull();
  });

  it("ignores an entry with no usable timestamp", async () => {
    await putCmsList("k", cmsList);
    const entry = mockStore.get("medicare:list:v1:k");
    for (const fetchedAt of [undefined, "soon", Date.now() + 60 * 60_000]) {
      cache.clear();
      mockStore.set("medicare:list:v1:k", { ...entry, fetchedAt });
      expect(await getCmsList("k")).toBeNull();
    }
  });

  it.each([
    ["an error page", { meta: { status: { id: 500 } }, data: [{}] }],
    ["an empty list", { data: [] }],
    ["an unexpected shape", { message: "hello" }],
  ])("does not share %s", async (_label, data) => {
    await putCmsList("k", data);
    expect(mockStore.size).toBe(0);
  });
});
