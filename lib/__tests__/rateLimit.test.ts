// Mock Upstash so no network is touched. The Ratelimit instance's `.limit()`
// delegates to a programmable mock shared across org + key limiters.
const limitMock = jest.fn();

jest.mock("@upstash/redis", () => ({ Redis: class {} }));
jest.mock("@upstash/ratelimit", () => {
  class Ratelimit {
    limit(key: string) {
      return limitMock(key);
    }
  }
  (Ratelimit as any).slidingWindow = () => "sliding-window";
  return { Ratelimit };
});

function loadModule(): typeof import("@/lib/rateLimit") {
  let mod!: typeof import("@/lib/rateLimit");
  jest.isolateModules(() => {
    mod = require("@/lib/rateLimit");
  });
  return mod;
}

describe("checkRateLimit", () => {
  beforeEach(() => {
    limitMock.mockReset();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it("fails open when Upstash is not configured", async () => {
    const { checkRateLimit } = loadModule();
    const r = await checkRateLimit("org-1", "key-1", "standard");
    expect(r.success).toBe(true);
    expect(limitMock).not.toHaveBeenCalled();
  });

  it("allows a request under the limit", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    limitMock.mockResolvedValue({ success: true, limit: 60, remaining: 59, reset: Date.now() + 1000 });

    const { checkRateLimit } = loadModule();
    const r = await checkRateLimit("org-1", "key-1", "standard");
    expect(r.success).toBe(true);
    expect(limitMock).toHaveBeenCalledTimes(2); // org + per-key
  });

  it("blocks with a Retry-After when over the limit", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    limitMock.mockResolvedValue({ success: false, limit: 60, remaining: 0, reset: Date.now() + 5000 });

    const { checkRateLimit } = loadModule();
    const r = await checkRateLimit("org-1", "key-1", "standard");
    expect(r.success).toBe(false);
    expect(r.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    // X-RateLimit-Reset is unix *seconds*, not the limiter's millisecond reset.
    expect(r.resetAtSeconds).toBeCloseTo(Math.ceil((Date.now() + 5000) / 1000), -1);
  });

  it("reports a reset one window out when failing open", async () => {
    const { checkRateLimit } = loadModule();
    const r = await checkRateLimit("org-1", "key-1", "standard");
    // standard tier is a 60s window; the header must still be a sane future time.
    expect(r.resetAtSeconds).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("fails open if the limiter throws", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    limitMock.mockRejectedValue(new Error("redis down"));

    const { checkRateLimit } = loadModule();
    const r = await checkRateLimit("org-1", "key-1", "standard");
    expect(r.success).toBe(true);
  });
});

describe("checkSubjectLimit", () => {
  beforeEach(() => {
    limitMock.mockReset();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });
  const configure = () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
  };

  it("fails open when Upstash is not configured", async () => {
    const { checkSubjectLimit } = loadModule();
    expect(await checkSubjectLimit("free-signup", "1.2.3.4", 5, 3600)).toEqual({
      success: true,
      retryAfterSeconds: 0,
    });
    expect(limitMock).not.toHaveBeenCalled();
  });

  it("limits on the subject it is given", async () => {
    configure();
    limitMock.mockResolvedValue({ success: true, reset: Date.now() + 1000 });
    const { checkSubjectLimit } = loadModule();
    expect((await checkSubjectLimit("free-signup", "1.2.3.4", 5, 3600)).success).toBe(true);
    expect(limitMock).toHaveBeenCalledWith("1.2.3.4");
  });

  it("reports Retry-After when over the limit", async () => {
    configure();
    limitMock.mockResolvedValue({ success: false, reset: Date.now() + 60_000 });
    const { checkSubjectLimit } = loadModule();
    const r = await checkSubjectLimit("free-signup", "1.2.3.4", 5, 3600);
    expect(r.success).toBe(false);
    expect(r.retryAfterSeconds).toBeGreaterThanOrEqual(59);
  });

  it("fails open on a limiter error", async () => {
    configure();
    limitMock.mockRejectedValue(new Error("redis down"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { checkSubjectLimit } = loadModule();
    expect((await checkSubjectLimit("free-signup", "1.2.3.4", 5, 3600)).success).toBe(true);
    warn.mockRestore();
  });
});
