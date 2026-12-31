/** @jest-environment node */
import {
  getRedis,
  isRedisConfigured,
  resetRedisForTests,
  tryBulkRedis,
} from "@/lib/redis";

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

describe("tryBulkRedis", () => {
  const T0 = 1_000_000_000;
  let now: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = "https://a.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    now = jest.spyOn(Date, "now").mockReturnValue(T0);
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it("resolves to null without calling anything when unconfigured", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    const op = jest.fn();
    expect(await tryBulkRedis("read", op)).toBeNull();
    expect(op).not.toHaveBeenCalled();
  });

  it("skips Redis for a moment after a failure, then tries again", async () => {
    const op = jest.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue("ok");
    expect(await tryBulkRedis("read", op)).toBeNull();
    expect(await tryBulkRedis("read", op)).toBeNull();
    expect(op).toHaveBeenCalledTimes(1);

    now.mockReturnValue(T0 + 11_000);
    expect(await tryBulkRedis("read", op)).toBe("ok");
  });

  it("does not blame Redis for a call that slept with its instance", async () => {
    const op = jest
      .fn()
      .mockImplementationOnce(async () => {
        now.mockReturnValue(T0 + 60_000);
        throw new Error("aborted");
      })
      .mockResolvedValue("ok");
    expect(await tryBulkRedis("read", op)).toBeNull();
    expect(await tryBulkRedis("read", op)).toBe("ok");
  });

  it("keeps the command Upstash quotes in its errors out of the log", async () => {
    await tryBulkRedis("write", async () => {
      throw new Error(`too large, command was: ${"x".repeat(5_000)}`);
    });
    expect(warn.mock.calls[0][0].length).toBeLessThan(300);
  });
});
