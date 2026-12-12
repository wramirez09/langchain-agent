/**
 * @jest-environment node
 */
import { followupLimit, freeLimit } from "@/lib/billing/freeLimits";

const ENV_KEYS = [
  "FREE_SCREENINGS_PER_MONTH",
  "FREE_LOOKUPS_PER_MONTH",
  "FREE_FOLLOWUPS_PER_SCREENING",
] as const;

const saved: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("freeLimit", () => {
  it("defaults to 10 screenings and 100 lookups", () => {
    expect(freeLimit("screening")).toBe(10);
    expect(freeLimit("lookup")).toBe(100);
  });

  it("reads each kind from its own env var", () => {
    process.env.FREE_SCREENINGS_PER_MONTH = "25";
    process.env.FREE_LOOKUPS_PER_MONTH = "0";
    expect(freeLimit("screening")).toBe(25);
    expect(freeLimit("lookup")).toBe(0);
  });

  it("floors fractional values", () => {
    process.env.FREE_SCREENINGS_PER_MONTH = "7.9";
    expect(freeLimit("screening")).toBe(7);
  });

  it.each(["", "abc", "-1", "Infinity"])(
    "falls back to the default for %j",
    (raw) => {
      process.env.FREE_SCREENINGS_PER_MONTH = raw;
      expect(freeLimit("screening")).toBe(10);
    },
  );
});

describe("followupLimit", () => {
  it("defaults to 20", () => {
    expect(followupLimit()).toBe(20);
  });

  it("honours FREE_FOLLOWUPS_PER_SCREENING", () => {
    process.env.FREE_FOLLOWUPS_PER_SCREENING = "5";
    expect(followupLimit()).toBe(5);
  });

  it("falls back to the default when invalid", () => {
    process.env.FREE_FOLLOWUPS_PER_SCREENING = "nope";
    expect(followupLimit()).toBe(20);
  });
});

describe("module boundary", () => {
  it("loads without the Supabase admin client or its env", () => {
    // The landing page imports this module; it must never pull in
    // lib/supabaseAdmin, which throws at import without its key.
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        expect(() => require("@/lib/billing/freeLimits")).not.toThrow();
      });
    } finally {
      if (key !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    }
  });

  it("is what entitlement re-exports", () => {
    jest.isolateModules(() => {
      jest.doMock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: {} }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const entitlement = require("@/lib/billing/entitlement");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const limits = require("@/lib/billing/freeLimits");
      expect(entitlement.freeLimit).toBe(limits.freeLimit);
      expect(entitlement.followupLimit).toBe(limits.followupLimit);
    });
  });
});
