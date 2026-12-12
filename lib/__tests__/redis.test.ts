/** @jest-environment node */
import { getRedis, isRedisConfigured, resetRedisForTests } from "@/lib/redis";

const VARS = [
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
] as const;

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const v of VARS) {
    saved[v] = process.env[v];
    delete process.env[v];
  }
  resetRedisForTests();
});

afterEach(() => {
  for (const v of VARS) {
    if (saved[v] === undefined) delete process.env[v];
    else process.env[v] = saved[v];
  }
  resetRedisForTests();
});

describe("lib/redis credentials", () => {
  it("is unconfigured with no credentials", () => {
    expect(isRedisConfigured()).toBe(false);
    expect(getRedis()).toBeNull();
  });

  it("reads the UPSTASH_REDIS_REST_* pair", () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://a.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    expect(isRedisConfigured()).toBe(true);
    expect(getRedis()).not.toBeNull();
  });

  it("reads the KV_REST_API_* pair the Vercel integration sets", () => {
    process.env.KV_REST_API_URL = "https://b.upstash.io";
    process.env.KV_REST_API_TOKEN = "t";
    expect(isRedisConfigured()).toBe(true);
    expect(getRedis()).not.toBeNull();
  });

  it("never mixes a URL from one name with a token from the other", () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://a.upstash.io";
    process.env.KV_REST_API_TOKEN = "t";
    expect(isRedisConfigured()).toBe(false);
    expect(getRedis()).toBeNull();
  });
});
