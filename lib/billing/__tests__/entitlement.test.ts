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
jest.mock("@/lib/supabaseAdmin", () => ({
  supabaseAdmin: { from: (t: string) => chain(t) },
}));

import {
  PAID_STATUSES,
  checkQuota,
  checkScreeningQuota,
  classifyRun,
  conversationKey,
  describeEntitlement,
  followupLimit,
  freeLimit,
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
  delete process.env.FREE_SCREENINGS_PER_MONTH;
  delete process.env.FREE_LOOKUPS_PER_MONTH;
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
  ])(
    "fails open when %s errors — %s must not cap a paying or comped user",
    async (table) => {
      const spy = jest.spyOn(console, "error").mockImplementation(() => {});
      results[table] = { data: null, error: { message: "boom" } };
      expect(await getEntitlement("u1")).toEqual({
        plan: "comp",
        subscription: null,
        degraded: true,
      });
      spy.mockRestore();
    },
  );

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

describe("freeLimit", () => {
  it("defaults to 10 screenings / 100 lookups", () => {
    expect(freeLimit("screening")).toBe(10);
    expect(freeLimit("lookup")).toBe(100);
  });

  it("reads the env override", () => {
    process.env.FREE_SCREENINGS_PER_MONTH = "3";
    process.env.FREE_LOOKUPS_PER_MONTH = "0";
    expect(freeLimit("screening")).toBe(3);
    expect(freeLimit("lookup")).toBe(0);
  });

  it.each(["abc", "-1", ""])("falls back to the default for %p", (v) => {
    process.env.FREE_SCREENINGS_PER_MONTH = v;
    expect(freeLimit("screening")).toBe(10);
  });
});

describe("monthWindow", () => {
  it("spans the UTC calendar month", () => {
    const { start, resetsAt } = monthWindow(new Date("2026-12-31T23:59:59Z"));
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(resetsAt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("checkQuota", () => {
  const NOW = new Date("2026-12-10T12:00:00Z");

  it("never counts for paid or comp", async () => {
    expect(await checkQuota("u1", "screening", "paid", NOW)).toEqual({
      allowed: true,
      plan: "paid",
      used: null,
      limit: null,
      resetsAt: null,
    });
    expect((await checkQuota("u1", "screening", "comp", NOW)).allowed).toBe(
      true,
    );
    expect(calls.some((c) => c.table === "usage_logs")).toBe(false);
  });

  it("allows a free user under the cap, counting only this month and this kind", async () => {
    results.usage_logs = { count: 9 };
    const q = await checkQuota("u1", "screening", "free", NOW);
    expect(q).toEqual({
      allowed: true,
      plan: "free",
      used: 9,
      limit: 10,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    const logs = calls.filter((c) => c.table === "usage_logs");
    expect(logs).toContainEqual({
      table: "usage_logs",
      method: "eq",
      args: ["user_id", "u1"],
    });
    expect(logs).toContainEqual({
      table: "usage_logs",
      method: "in",
      args: ["usage_type", ["orchestrator"]],
    });
    expect(logs).toContainEqual({
      table: "usage_logs",
      method: "gte",
      args: ["created_at", "2026-12-01T00:00:00.000Z"],
    });
  });

  it("refuses a free user at the cap", async () => {
    results.usage_logs = { count: 10 };
    expect((await checkQuota("u1", "screening", "free", NOW)).allowed).toBe(
      false,
    );
  });

  it("counts chat and MCP lookups against the lookup quota", async () => {
    results.usage_logs = { count: 100 };
    const q = await checkQuota("u1", "lookup", "free", NOW);
    expect(q.allowed).toBe(false);
    expect(calls).toContainEqual({
      table: "usage_logs",
      method: "in",
      args: ["usage_type", ["chat", "mcp_tool", "mcp_extract", "mcp_resource"]],
    });
  });

  it("resolves the plan itself when not given one", async () => {
    results.subscriptions = { data: SUB };
    expect((await checkQuota("u1", "screening", undefined, NOW)).plan).toBe(
      "paid",
    );
  });

  it("fails open on a database error", async () => {
    results.usage_logs = { count: null, error: { message: "boom" } };
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    const q = await checkQuota("u1", "screening", "free", NOW);
    expect(q.allowed).toBe(true);
    expect(q.used).toBeNull();
    err.mockRestore();
  });
});

describe("describeEntitlement", () => {
  it("is just the plan for paid and comp", async () => {
    expect(await describeEntitlement("u1", "paid")).toEqual({ plan: "paid" });
    expect(await describeEntitlement("u1", "comp")).toEqual({ plan: "comp" });
  });

  it("carries both quotas for free", async () => {
    results.usage_logs = { count: 4 };
    expect(
      await describeEntitlement("u1", "free", new Date("2026-12-10T00:00:00Z")),
    ).toEqual({
      plan: "free",
      quotas: {
        screening: { used: 4, limit: 10 },
        lookup: { used: 4, limit: 100 },
      },
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
  });
});

describe("messages", () => {
  it("points at the upgrade page and names the reset", () => {
    expect(upgradeUrl()).toBe("https://app.test/agents/org?upgrade=1");
    const msg = quotaExceededMessage("screening", {
      allowed: false,
      plan: "free",
      used: 10,
      limit: 10,
      resetsAt: "2027-01-01T00:00:00.000Z",
    });
    expect(msg).toContain("10/10 screenings");
    expect(msg).toContain("https://app.test/agents/org?upgrade=1");
    expect(msg).toContain("2027-01-01");
  });
});

describe("screening count excludes free follow-ups", () => {
  it("filters out rows tagged followup, keeping untagged ones", async () => {
    results.usage_logs = { count: 2 };
    await checkQuota(
      "u1",
      "screening",
      "free",
      new Date("2026-12-10T12:00:00Z"),
    );
    expect(
      calls.find((c) => c.table === "usage_logs" && c.method === "or")?.args[0],
    ).toBe("metadata->>followup.is.null,metadata->>followup.neq.true");
  });

  it("does not apply the follow-up filter to lookups", async () => {
    results.usage_logs = { count: 2 };
    await checkQuota("u1", "lookup", "free", new Date("2026-12-10T12:00:00Z"));
    expect(calls.some((c) => c.method === "or")).toBe(false);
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

  it("past the per-conversation cap, a turn counts as a screening again", async () => {
    process.env.FREE_FOLLOWUPS_PER_SCREENING = "3";
    results.usage_logs = { count: 3 }; // opener + 2 follow-ups so far
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(true);
    results.usage_logs = { count: 4 }; // opener + 3 follow-ups: cap reached
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(false);
    delete process.env.FREE_FOLLOWUPS_PER_SCREENING;
  });

  it("a failed count reads as not a follow-up", async () => {
    results.usage_logs = { count: null, error: { message: "boom" } };
    expect((await classifyRun("u1", followUp, NOW)).followup).toBe(false);
  });

  it("followupLimit defaults to 20 and honours the env var", () => {
    expect(followupLimit()).toBe(20);
    process.env.FREE_FOLLOWUPS_PER_SCREENING = "5";
    expect(followupLimit()).toBe(5);
    process.env.FREE_FOLLOWUPS_PER_SCREENING = "nope";
    expect(followupLimit()).toBe(20);
    delete process.env.FREE_FOLLOWUPS_PER_SCREENING;
  });
});

describe("checkScreeningQuota", () => {
  const NOW = new Date("2026-12-10T12:00:00Z");
  const followUp = [
    { role: "user", content: "MRI knee" },
    { role: "assistant", content: "Prior auth required." },
    { role: "user", content: "And for CPT 73721?" },
  ];

  it("lets a free follow-up through even at the cap", async () => {
    // Both counts read the same stub: 1 prior run in this conversation is a
    // follow-up, so the monthly count is never consulted.
    results.usage_logs = { count: 1 };
    process.env.FREE_SCREENINGS_PER_MONTH = "1";
    const q = await checkScreeningQuota("u1", followUp, "free", NOW);
    expect(q.allowed).toBe(true);
    expect(q.plan).toBe("free");
    expect(calls.some((c) => c.method === "or")).toBe(false);
  });

  it("falls back to the monthly count for a new screening", async () => {
    results.usage_logs = { count: 10 };
    const q = await checkScreeningQuota(
      "u1",
      [{ role: "user", content: "CT head" }],
      "free",
      NOW,
    );
    expect(q).toMatchObject({ allowed: false, used: 10, limit: 10 });
  });

  it("never classifies for paid users", async () => {
    const q = await checkScreeningQuota("u1", followUp, "paid", NOW);
    expect(q.allowed).toBe(true);
    expect(calls.some((c) => c.table === "usage_logs")).toBe(false);
  });

  it("resolves the plan when not given", async () => {
    results.subscriptions = { data: SUB };
    expect((await checkScreeningQuota("u1", followUp)).plan).toBe("paid");
  });
});
