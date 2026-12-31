/**
 * @jest-environment node
 */
const reportUsageMock = jest.fn();
const waitUntilMock = jest.fn();

jest.mock("@/lib/usage", () => ({ reportUsage: (...a: any[]) => reportUsageMock(...a) }));
jest.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => waitUntilMock(p) }));

import type { ApiAuthContext } from "@/lib/auth/resolveApiAuth";
import { buildCallContext, MCP_USAGE_TYPES } from "../context";

const auth: ApiAuthContext = {
  orgId: "org-1",
  createdBy: "u1",
  apiKeyId: "k1",
  environment: "test",
  scopes: ["agents"],
  tier: "pro",
};

beforeEach(() => {
  reportUsageMock.mockReset();
  waitUntilMock.mockReset();
  reportUsageMock.mockResolvedValue(null);
});

describe("buildCallContext", () => {
  it("bills the key's creator, attributes the org and key, and does not await", async () => {
    const ctx = buildCallContext(auth);
    ctx.meter("mcp_tool");

    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    await waitUntilMock.mock.calls[0][0];

    expect(reportUsageMock).toHaveBeenCalledWith({
      userId: "u1",
      orgId: "org-1",
      apiKeyId: "k1",
      source: "api",
      usageType: "mcp_tool",
      // A test key still burns real compute, so it still meters.
      environment: "test",
    });
  });

  it("swallows a metering failure rather than failing the tool call", async () => {
    reportUsageMock.mockRejectedValue(new Error("stripe down"));
    buildCallContext(auth).meter("mcp_tool");
    await expect(waitUntilMock.mock.calls[0][0]).resolves.toBeUndefined();
  });

  it("names every usage type the endpoint reports", () => {
    expect([...MCP_USAGE_TYPES]).toEqual(["mcp_tool", "mcp_extract", "mcp_resource"]);
  });
});

describe("ctx.quota", () => {
  const checkQuotaMock = jest.fn();
  beforeAll(() => {
    jest.doMock("@/lib/billing/entitlement", () => ({
      consumeQuery: (...a: any[]) => checkQuotaMock(...a),
      quotaExceededMessage: () => "Free plan limit reached",
    }));
  });
  beforeEach(() => checkQuotaMock.mockReset());

  it("never queries for a paid or comp caller", async () => {
    expect(await buildCallContext({ ...auth, plan: "paid" }).quota("screening")).toBeNull();
    expect(await buildCallContext({ ...auth, plan: "comp" }).quota("lookup")).toBeNull();
    expect(checkQuotaMock).not.toHaveBeenCalled();
  });

  it("lets a free caller under quota through", async () => {
    checkQuotaMock.mockResolvedValue({ allowed: true });
    expect(await buildCallContext({ ...auth, plan: "free" }).quota("lookup")).toBeNull();
    expect(checkQuotaMock).toHaveBeenCalledWith("u1", "free");
  });

  it("returns a tool-error message for a free caller over quota", async () => {
    checkQuotaMock.mockResolvedValue({ allowed: false });
    expect(await buildCallContext({ ...auth, plan: "free" }).quota("screening")).toBe(
      "Free plan limit reached",
    );
  });

  it("reserves exactly the same unit for a screening as for a lookup", async () => {
    checkQuotaMock.mockResolvedValue({ allowed: true });
    const ctx = buildCallContext({ ...auth, plan: "free" });
    await ctx.quota("screening");
    await ctx.quota("lookup");
    expect(checkQuotaMock.mock.calls).toEqual([["u1", "free"], ["u1", "free"]]);
  });

  it("resolves the plan itself when the route did not", async () => {
    checkQuotaMock.mockResolvedValue({ allowed: true });
    await buildCallContext(auth).quota("lookup");
    expect(checkQuotaMock).toHaveBeenCalledWith("u1", undefined);
  });
});
