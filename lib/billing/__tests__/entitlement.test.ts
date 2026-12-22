/**
 * @jest-environment node
 */

// A chainable Supabase stub: every builder method records its call and returns
// the chain; awaiting the chain (or `.maybeSingle()`) resolves to the result
// configured for that table.
type Result = { data?: unknown; count?: number | null; error?: unknown };
const results: Record<string, Result> = {};
const calls: Array<{ table: string; method: string; args: unknown[] }> = [];

function chain(table: string) {
  const c: any = {};
  for (const m of ["select", "eq", "in", "gte", "order", "limit", "or"]) {
    c[m] = (...args: unknown[]) => {
      calls.push({ table, method: m, args });
      return c;
    };
  }
  c.maybeSingle = () => Promise.resolve(results[table] ?? { data: null });
  c.then = (res: any, rej: any) =>
    Promise.resolve(results[table] ?? { count: 0 }).then(res, rej);
  return c;
}
const mockRpc = jest.fn();
jest.mock("@/lib/supabaseAdmin", () => ({
  supabaseAdmin: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (t: string) => chain(t),
  },
}));

import {
  PAID_STATUSES,
  consumeQuery,
  classifyRun,
  conversationKey,
  describeEntitlement,
  getActiveSubscription,
  getEntitlement,
  monthWindow,
  quotaExceededMessage,
  upgradeUrl,
} from "../entitlement";

const SUB = {
  status: "active",
  stripe_customer_id: "cus_1",
  stripe_subscription_id: "sub_1",
  metered_item_id: "mi_1",
};

beforeEach(() => {
  for (const k of Object.keys(results)) delete results[k];
  calls.length = 0;
  mockRpc.mockReset();
  process.env.NEXT_PUBLIC_SITE_URL = "https://app.test";
});

describe("getActiveSubscription", () => {
  it("filters to paid statuses and takes the latest period, so canceled history never shadows a live row", async () => {
    results.subscriptions = { data: SUB };
    expect(await getActiveSubscription("u1")).toEqual(SUB);

    const sub = calls.filter((c) => c.table === "subscriptions");
    expect(sub).toContainEqual({
      table: "subscriptions",
      method: "eq",
      args: ["user_id", "u1"],
    });
    expect(sub).toContainEqual({
      table: "subscriptions",
      method: "in",
      args: ["status", ["active", "trialing", "past_due"]],
    });
    expect(sub.find((c) => c.method === "order")?.args[0]).toBe(
      "current_period_end",
    );
    expect(sub).toContainEqual({
      table: "subscriptions",
      method: "limit",
      args: [1],
    });
  });

  it("returns null when there is no live subscription", async () => {
    expect(await getActiveSubscription("u1")).toBeNull();
  });

  it("treats past_due as paid (dunning grace)", () => {
    expect(PAID_STATUSES).toContain("past_due");
    expect(PAID_STATUSES).not.toContain("canceled");
  });
});

describe("getEntitlement", () => {
  it("paid when a live subscription exists", async () => {
    results.subscriptions = { data: SUB };
    expect(await getEntitlement("u1")).toEqual({
      plan: "paid",
      subscription: SUB,
    });
  });

  it("paid wins over a comp override", async () => {
    results.subscriptions = { data: SUB };
    results.plan_overrides = { data: { plan: "comp" } };
    expect((await getEntitlement("u1")).plan).toBe("paid");
  });

  it("comp for an admin-created account", async () => {
    results.plan_overrides = { data: { plan: "comp" } };
    expect(await getEntitlement("u1")).toEqual({
      plan: "comp",
      subscription: null,
    });
  });

  it.each([
    ["subscriptions", "the subscription lookup"],
    ["plan_overrides", "the override lookup (e.g. table not migrated yet)"],
  ])("marks plan resolution degraded when %s errors in %s", async (table) => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    results[table] = { data: null, error: { message: "boom" } };
    expect(await getEntitlement("u1")).toEqual({
      plan: "comp",
      subscription: null,
      degraded: true,
    });
    spy.mockRestore();
  });

  it("a failed override lookup does not hide a live subscription", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    results.subscriptions = { data: SUB };
    results.plan_overrides = { data: null, error: { message: "boom" } };
    expect(await getEntitlement("u1")).toEqual({
      plan: "paid",
      subscription: SUB,
    });
    spy.mockRestore();
  });

  it("free otherwise — including a canceled subscriber (filtered out by status)", async () => {
    expect(await getEntitlement("u1")).toEqual({
      plan: "free",
      subscription: null,
    });
  });
});

describe("monthWindow", () => {
  it("spans the UTC calendar month", () => {
    const { start, resetsAt } = monthWindow(new Date("2026-12-31T23:59:59Z"));
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(resetsAt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("shared free queries", () => {
  const current = {
    allowed: true,
    expired: false,
    used: 5,
    resetsAt: "2027-01-16T09:00:00Z",
    expiresAt: "2027-02-16T09:00:00Z",
  };

  it.each(["paid", "comp"] as const)(
    "never reserves a query for %s",
    async (plan) => {
      expect((await consumeQuery("u1", plan)).allowed).toBe(true);
      expect(await describeEntitlement("u1", plan)).toEqual({ plan });
      expect(mockRpc).not.toHaveBeenCalled();
    },
  );

  it("allows the fifth query but blocks the next one", async () => {
    mockRpc
      .mockResolvedValueOnce({ data: current })
      .mockResolvedValueOnce({ data: { ...current, allowed: false } });
    expect(await consumeQuery("u1")).toEqual({ ...current, limit: 5 });
    expect(mockRpc).toHaveBeenCalledWith("free_query_quota", {
      p_user_id: "u1",
      p_consume: true,
    });
    const blocked = await consumeQuery("u1", "free");
    expect(blocked.allowed).toBe(false);
    expect(quotaExceededMessage(blocked)).toContain(current.resetsAt);
    expect(quotaExceededMessage(blocked)).toContain(upgradeUrl());
  });

  it("does not promise another reset in month two or after expiry", async () => {
    for (const expired of [false, true]) {
      mockRpc.mockResolvedValue({
        data: { ...current, allowed: false, expired, resetsAt: null },
      });
      const denied = await consumeQuery("u1", "free");
      expect(denied.allowed).toBe(false);
      expect(quotaExceededMessage(denied)).toContain(
        expired ? "2-month free plan has ended" : "final free month",
      );
      expect(quotaExceededMessage(denied)).not.toContain("null");
    }
  });

  it("shows one shared count and the signup-based dates without consuming", async () => {
    mockRpc.mockResolvedValue({ data: { ...current, used: 3 } });
    const summary = await describeEntitlement("u1", "free");
    expect(summary.quotas).toEqual({
      screening: { used: 3, limit: 5 },
      lookup: { used: 3, limit: 5 },
    });
    expect(summary.expiresAt).toBe(current.expiresAt);
    expect(summary.resetsAt).toBe(current.resetsAt);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("free_query_quota", {
      p_user_id: "u1",
      p_consume: false,
    });
  });

  it("blocks execution if the plan or reservation cannot be verified", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      results.subscriptions = { error: { message: "offline" } };
      expect((await consumeQuery("u1")).unavailable).toBe(true);
      expect(mockRpc).not.toHaveBeenCalled();
      mockRpc
        .mockResolvedValueOnce({ error: { code: "offline" } })
        .mockRejectedValueOnce(new Error("timeout"));
      for (let i = 0; i < 2; i++) {
        const q = await consumeQuery("u1", "free");
        expect(q).toMatchObject({ allowed: false, unavailable: true });
        expect(quotaExceededMessage(q)).toContain("try again");
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe("conversationKey", () => {
  const first = { role: "user", content: "MRI knee, Medicare, IL" };

  it("keys on the first user message, salted by user", () => {
    const a = conversationKey("u1", [first]);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    // Same conversation, later turns appended: same key.
    expect(
      conversationKey("u1", [
        first,
        { role: "assistant", content: "..." },
        { role: "user", content: "what about Aetna?" },
      ]),
    ).toBe(a);
    // Another user with the same text: a different key.
    expect(conversationKey("u2", [first])).not.toBe(a);
  });

  it("reads the useChat parts shape", () => {
    expect(
      conversationKey("u1", [
        {
          role: "user",
          parts: [{ type: "text", text: "MRI knee, Medicare, IL" }],
        },
      ]),
    ).toBe(conversationKey("u1", [first]));
  });

  it("is null with no user text", () => {
    expect(conversationKey("u1", [])).toBeNull();
    expect(conversationKey("u1", [{ role: "user", content: "  " }])).toBeNull();
  });

  it("never contains the message text", () => {
    expect(conversationKey("u1", [first])).not.toContain("MRI");
  });
});

describe("classifyRun", () => {
  const NOW = new Date("2026-12-10T12:00:00Z");
  const opener = [{ role: "user", content: "MRI knee" }];
  const followUp = [
    ...opener,
    { role: "assistant", content: "Prior auth required." },
    { role: "user", content: "And for CPT 73721?" },
  ];

  it("a first message is never a follow-up, and needs no query", async () => {
    expect(await classifyRun("u1", opener, NOW)).toEqual({
      conversation: conversationKey("u1", opener),
      followup: false,
    });
    expect(calls.some((c) => c.table === "usage_logs")).toBe(false);
  });

  it("a later turn of a conversation the server already ran is a follow-up", async () => {
    results.usage_logs = { count: 1 };
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(true);
    expect(calls).toContainEqual({
      table: "usage_logs",
      method: "eq",
      args: ["metadata->>conversation", conversationKey("u1", followUp)],
    });
  });

  it("a made-up history with no server-side run is a new screening", async () => {
    results.usage_logs = { count: 0 };
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(false);
  });

  it("a failed count reads as not a follow-up", async () => {
    results.usage_logs = { count: null, error: { message: "boom" } };
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(false);
  });
});
