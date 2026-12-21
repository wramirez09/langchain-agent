import { parseQuotaExceeded } from "../quotaError";

const BODY = {
  error: "QUOTA_EXCEEDED",
  requestId: null,
  used: 10,
  limit: 10,
  resetsAt: "2027-01-01T00:00:00.000Z",
  upgradeUrl: "https://app.test/agents/org?upgrade=1",
};
const PARSED = {
  expired: false,
  used: 10,
  limit: 10,
  resetsAt: "2027-01-01T00:00:00.000Z",
  upgradeUrl: "https://app.test/agents/org?upgrade=1",
};

describe("parseQuotaExceeded", () => {
  it("reads the body out of an Error message (how useChat surfaces it)", () => {
    expect(parseQuotaExceeded(new Error(JSON.stringify(BODY)))).toEqual(PARSED);
  });

  it("accepts a raw string or a parsed object", () => {
    expect(parseQuotaExceeded(JSON.stringify(BODY))).toEqual(PARSED);
    expect(parseQuotaExceeded(BODY)).toEqual(PARSED);
  });

  it("distinguishes expiry from the last monthly cap", () => {
    expect(
      parseQuotaExceeded({ ...BODY, expired: true, resetsAt: null })?.expired,
    ).toBe(true);
  });

  it("tolerates missing numbers", () => {
    expect(parseQuotaExceeded({ error: "QUOTA_EXCEEDED" })).toEqual({
      expired: false,
      used: null,
      limit: null,
      resetsAt: null,
      upgradeUrl: null,
    });
  });

  it.each([
    ["another error code", { error: "RATE_LIMIT_EXCEEDED" }],
    ["plain text", new Error("HTTP 500")],
    ["null", null],
    ["a number", 42],
  ])("ignores %s", (_label, input) => {
    expect(parseQuotaExceeded(input)).toBeNull();
  });
});
