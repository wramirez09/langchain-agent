/**
 * @jest-environment node
 */

const getUser = jest.fn();
jest.mock("@/utils/server", () => ({
  createClient: jest.fn(async () => ({ auth: { getUser: () => getUser() } })),
}));
const upsert = jest.fn();
const from = jest.fn(() => ({ upsert: (...a: any[]) => upsert(...a) }));
jest.mock("@/lib/supabaseAdmin", () => ({
  supabaseAdmin: { from: (t: string) => (from as any)(t) },
}));

import { POST } from "../route";

beforeEach(() => {
  getUser.mockReset();
  upsert.mockReset();
  from.mockClear();
  upsert.mockResolvedValue({ error: null });
});

describe("POST /api/auth/complete-signup", () => {
  it("401 without a session", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST()).status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("writes the profile, persisting terms acceptance from the signup metadata", async () => {
    getUser.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          email: "ann@example.com",
          user_metadata: {
            full_name: "Ann",
            terms_accepted_at: "2026-12-10T00:00:00Z",
          },
        },
      },
    });
    const r = await POST();
    expect(r.status).toBe(200);
    expect(from).toHaveBeenCalledWith("profiles");
    const [row, opts] = upsert.mock.calls[0];
    expect(row).toMatchObject({
      id: "u1",
      email: "ann@example.com",
      full_name: "Ann",
      term_of_agreement: true,
    });
    expect(opts).toEqual({ onConflict: "id" });
  });

  it("never touches Stripe columns, and leaves terms alone when none were accepted", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "u1", email: "a@b.co", user_metadata: {} } },
    });
    await POST();
    const [row] = upsert.mock.calls[0];
    expect(Object.keys(row).sort()).toEqual(["email", "id", "updated_at"]);
  });

  it("500 when the write fails", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "u1", email: "a@b.co" } },
    });
    upsert.mockResolvedValue({ error: { message: "denied" } });
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST()).status).toBe(500);
    err.mockRestore();
  });
});
