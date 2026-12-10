/**
 * @jest-environment node
 */

const entitlementMock = jest.fn();
const quotaMock = jest.fn();
const screeningQuotaMock = jest.fn();
jest.mock("@/lib/billing/entitlement", () => ({
  getEntitlement: (...a: any[]) => entitlementMock(...a),
  checkQuota: (...a: any[]) => quotaMock(...a),
  checkScreeningQuota: (...a: any[]) => screeningQuotaMock(...a),
  quotaExceededMessage: () => "over quota",
  upgradeUrl: () => "https://app.test/agents/org?upgrade=1",
}));

import { effectiveTier, planGate, quotaGate } from "../planGate";

beforeEach(() => {
  entitlementMock.mockReset();
  quotaMock.mockReset();
  screeningQuotaMock.mockReset();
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
    expect(await planGate("u1", "screening", "pro")).toEqual({
      ok: true,
      plan: "paid",
      tier: "pro",
    });
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("passes a free caller under quota on the free tier", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    quotaMock.mockResolvedValue({ allowed: true });
    expect(await planGate("u1", "lookup", "standard")).toEqual({
      ok: true,
      plan: "free",
      tier: "free",
    });
    expect(quotaMock).toHaveBeenCalledWith("u1", "lookup", "free");
  });

  it("402s a free caller over quota with the numbers and the upgrade link", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    quotaMock.mockResolvedValue({
      allowed: false,
      plan: "free",
      used: 10,
      limit: 10,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    const r = await planGate("u1", "screening", "standard");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.response.status).toBe(402);
    expect(r.response.headers.get("cache-control")).toBe("no-store");
    expect(await r.response.json()).toEqual({
      error: {
        code: "quota_exceeded",
        message: "over quota",
        requestId: null,
        used: 10,
        limit: 10,
        resetsAt: "2027-01-01T00:00:00.000Z",
        upgradeUrl: "https://app.test/agents/org?upgrade=1",
      },
    });
  });

  it("passes a degraded lookup (reported as comp) without counting", async () => {
    entitlementMock.mockResolvedValue({ plan: "comp", degraded: true });
    expect(await planGate("u1", "screening", "standard")).toEqual({
      ok: true,
      plan: "comp",
      tier: "standard",
    });
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("with kind null only resolves the plan (MCP checks quota per tool)", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    expect(await planGate("u1", null, "standard")).toEqual({
      ok: true,
      plan: "free",
      tier: "free",
    });
    expect(quotaMock).not.toHaveBeenCalled();
  });
});

describe("quotaGate", () => {
  it("is a no-op for paid and comp", async () => {
    expect(await quotaGate("u1", "screening", "paid")).toBeNull();
    expect(await quotaGate("u1", "screening", "comp")).toBeNull();
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("returns null for a free caller under quota", async () => {
    quotaMock.mockResolvedValue({ allowed: true });
    expect(await quotaGate("u1", "screening", "free")).toBeNull();
    expect(quotaMock).toHaveBeenCalledWith("u1", "screening", "free");
  });

  it("uses the follow-up-aware check for a screening with messages", async () => {
    screeningQuotaMock.mockResolvedValue({ allowed: true });
    const messages = [{ role: "user", content: "MRI knee" }];
    expect(await quotaGate("u1", "screening", "free", messages)).toBeNull();
    expect(screeningQuotaMock).toHaveBeenCalledWith("u1", messages, "free");
    expect(quotaMock).not.toHaveBeenCalled();
  });

  it("returns the 402 for a free caller over quota", async () => {
    quotaMock.mockResolvedValue({
      allowed: false,
      used: 10,
      limit: 10,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    const r = await quotaGate("u1", "screening", "free");
    expect(r?.status).toBe(402);
  });
});
