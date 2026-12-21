/**
 * @jest-environment node
 */
import { FREE_MONTHS, FREE_OFFER, FREE_QUERIES } from "../freeLimits";

it("publishes five queries in each of five months", () => {
  expect(FREE_QUERIES).toBe(5);
  expect(FREE_MONTHS).toBe(5);
  expect(FREE_OFFER).toBe("5 queries a month for 5 months");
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
});
