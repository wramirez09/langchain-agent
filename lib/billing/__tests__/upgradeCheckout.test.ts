/**
 * @jest-environment node
 */

const retrieve = jest.fn();
const list = jest.fn();
const create = jest.fn();
const sessionsCreate = jest.fn();
jest.mock("@/lib/stripe", () => ({
  getStripe: () => ({
    customers: { retrieve, list, create },
    checkout: { sessions: { create: sessionsCreate } },
  }),
}));

let profile: unknown = null;
jest.mock("@/lib/supabaseAdmin", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: profile }) }),
      }),
    }),
  },
}));

import { createUpgradeCheckout } from "../upgradeCheckout";

beforeEach(() => {
  jest.clearAllMocks();
  profile = null;
  process.env.NEXT_PUBLIC_SITE_URL = "https://app.test";
  process.env.STRIPE_SUBSCRIPTION_PRICE_ID = "price_base";
  process.env.STRIPE_METERED_PRICE_ID = "price_metered";
  sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
});

describe("createUpgradeCheckout", () => {
  it("names the user so the webhook links by id, and returns to /agents", async () => {
    list.mockResolvedValue({ data: [] });
    create.mockResolvedValue({ id: "cus_new" });

    const url = await createUpgradeCheckout({ id: "u1", email: "a@b.co" });
    expect(url).toBe("https://checkout.stripe.test/s");

    const args = sessionsCreate.mock.calls[0][0];
    expect(args).toMatchObject({
      mode: "subscription",
      customer: "cus_new",
      client_reference_id: "u1",
      metadata: { user_id: "u1" },
      subscription_data: { metadata: { user_id: "u1" } },
      success_url: "https://app.test/agents?upgraded=1",
    });
    expect(args.line_items).toEqual([
      { price: "price_base", quantity: 1 },
      { price: "price_metered" },
    ]);
    // Repeated clicks reuse one session instead of opening a second checkout.
    expect(sessionsCreate.mock.calls[0][1]).toEqual({
      idempotencyKey: expect.stringMatching(
        /^upgrade:u1:cus_[^:]+:\d{4}-\d{2}-\d{2}$/,
      ),
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "a@b.co", metadata: { user_id: "u1" } }),
    );
  });

  it("reuses a returning subscriber's customer from their profile", async () => {
    profile = { stripe_customer_id: "cus_old" };
    retrieve.mockResolvedValue({ id: "cus_old" });
    await createUpgradeCheckout({ id: "u1", email: "a@b.co" });
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sessionsCreate.mock.calls[0][0].customer).toBe("cus_old");
  });

  it.each([
    [
      "deleted",
      () => retrieve.mockResolvedValue({ id: "cus_old", deleted: true }),
    ],
    [
      "in the other Stripe environment",
      () => retrieve.mockRejectedValue(new Error("No such customer")),
    ],
  ])(
    "falls back to email lookup when the profile customer is %s",
    async (_l, arrange) => {
      profile = { stripe_customer_id: "cus_old" };
      arrange();
      list.mockResolvedValue({ data: [{ id: "cus_by_email" }] });
      await createUpgradeCheckout({ id: "u1", email: "a@b.co" });
      expect(sessionsCreate.mock.calls[0][0].customer).toBe("cus_by_email");
    },
  );

  it("refuses an account with no email", async () => {
    await expect(
      createUpgradeCheckout({ id: "u1", email: null }),
    ).rejects.toThrow(/no email/);
  });

  it("throws when Stripe returns no URL", async () => {
    list.mockResolvedValue({ data: [{ id: "cus_1" }] });
    sessionsCreate.mockResolvedValue({ url: null });
    await expect(
      createUpgradeCheckout({ id: "u1", email: "a@b.co" }),
    ).rejects.toThrow(/checkout URL/);
  });
});
