/**
 * @jest-environment node
 */

const getUser = jest.fn();
jest.mock("@/utils/server", () => ({
  createClient: jest.fn(async () => ({ auth: { getUser: () => getUser() } })),
}));
const entitlementMock = jest.fn();
jest.mock("@/lib/billing/entitlement", () => ({
  getEntitlement: (...a: any[]) => entitlementMock(...a),
}));
const checkoutMock = jest.fn();
jest.mock("@/lib/billing/upgradeCheckout", () => ({
  createUpgradeCheckout: (...a: any[]) => checkoutMock(...a),
}));

import { POST } from "../route";

beforeEach(() => {
  getUser.mockReset();
  entitlementMock.mockReset();
  checkoutMock.mockReset();
  getUser.mockResolvedValue({ data: { user: { id: "u1", email: "a@b.co" } } });
});

describe("POST /api/stripe/upgrade", () => {
  it("401 without a session", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST()).status).toBe(401);
  });

  it("503 when the plan lookup failed, rather than risk a second subscription", async () => {
    entitlementMock.mockResolvedValue({ plan: "comp", degraded: true });
    const r = await POST();
    expect(r.status).toBe(503);
    expect(checkoutMock).not.toHaveBeenCalled();
  });

  it("returns a checkout URL for a free user", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    checkoutMock.mockResolvedValue("https://checkout.stripe.test/s");
    const r = await POST();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.test/s" });
    expect(checkoutMock).toHaveBeenCalledWith({ id: "u1", email: "a@b.co" });
  });

  it.each(["paid", "comp"])(
    "409 for a %s user — no second subscription",
    async (plan) => {
      entitlementMock.mockResolvedValue({ plan });
      expect((await POST()).status).toBe(409);
      expect(checkoutMock).not.toHaveBeenCalled();
    },
  );

  it("500 when Stripe fails", async () => {
    entitlementMock.mockResolvedValue({ plan: "free" });
    checkoutMock.mockRejectedValue(new Error("stripe down"));
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST()).status).toBe(500);
    err.mockRestore();
  });
});
