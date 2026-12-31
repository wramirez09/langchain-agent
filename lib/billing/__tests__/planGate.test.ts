/**
 * @jest-environment node
 */

const entitlementMock = jest.fn();
const quotaMock = jest.fn();
jest.mock("@/lib/billing/entitlement", () => ({
  getEntitlement: (...a: any[]) => entitlementMock(...a),
  consumeQuery: (...a: any[]) => quotaMock(...a),
  quotaExceededMessage: () => "over quota",
  upgradeUrl: () => "https://app.test/agents/org?upgrade=1",
}));

import { effectiveTier, planGate, quotaGate } from "../planGate";

beforeEach(() => {
  entitlementMock.mockReset();
  quotaMock.mockReset();
});

describe("effectiveTier", () => {
  it("forces free users onto the free tier, whatever the key says", () => {
    expect(effectiveTier("free", "enterprise")).toBe("free");
  });
  it("keeps the key tier for paid and comp", () => {
    expect(effectiveTier("paid", "pro")).toBe("pro");
    expect(effectiveTier("comp", "standard")).toBe("standard");
  });
});

describe("planGate", () => {
  it("passes a paid caller without counting", async () => {
    entitlementMock.mockResolvedValue({ plan: "paid" });
    expect(await planGate("u1", "pro")).toEqual({
      ok: true,
      plan: "paid",
      tier: "pro",
    });
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("402s a free caller over quota with the numbers and the upgrade link", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    quotaMock.mockResolvedValue({
      allowed: false,
      plan: "free",
      used: 5,
      limit: 5,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    const r = await quotaGate("u1", "free");
    if (!r) throw new Error("Expected a denial");
    expect(r.status).toBe(402);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({
      error: {
        code: "quota_exceeded",
        message: "over quota",
        requestId: null,
        used: 5,
        limit: 5,
        resetsAt: "2027-01-01T00:00:00.000Z",
        upgradeUrl: "https://app.test/agents/org?upgrade=1",
      },
    });
  });

  it("returns 503 for a degraded plan instead of treating it as unlimited", async () => {
    entitlementMock.mockResolvedValue({ plan: "comp", degraded: true });
    const result = await planGate("u1", "standard");
    expect(!result.ok && result.response.status).toBe(503);
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("resolves the free plan without spending a query", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    expect(await planGate("u1", "standard")).toEqual({
      ok: true,
      plan: "free",
      tier: "free",
    });
    expect(quotaMock).not.toHaveBeenCalled();
  });
});

describe("quotaGate", () => {
  it("is a no-op for paid and comp", async () => {
    expect(await quotaGate("u1", "paid")).toBeNull();
    expect(await quotaGate("u1", "comp")).toBeNull();
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("returns null for a free caller under quota", async () => {
    quotaMock.mockResolvedValue({ allowed: true });
    expect(await quotaGate("u1", "free")).toBeNull();
    expect(quotaMock).toHaveBeenCalledWith("u1", "free");
  });

  it("returns 503 when quota is unavailable", async () => {
    quotaMock.mockResolvedValue({ allowed: false, unavailable: true });
    expect((await quotaGate("u1", "free"))?.status).toBe(503);
  });

  it("returns the 402 for a free caller over quota", async () => {
    quotaMock.mockResolvedValue({
      allowed: false,
      used: 5,
      limit: 5,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    const r = await quotaGate("u1", "free");
    expect(r?.status).toBe(402);
  });
});
