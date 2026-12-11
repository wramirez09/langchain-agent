import { emailHasAccount } from "../existingAccount";

function fakeSupabase({
  profiles = [] as { id: string; email: string }[],
  authUsers = [] as { id: string; email: string }[],
  profileError = null as unknown,
  authError = null as unknown,
} = {}) {
  const limit = jest.fn().mockResolvedValue({
    data: profileError ? null : profiles,
    error: profileError,
  });
  const from = jest.fn(() => ({
    select: () => ({ ilike: () => ({ limit }) }),
  }));
  const listUsers = jest.fn().mockResolvedValue({
    data: authError ? null : { users: authUsers },
    error: authError,
  });
  return {
    client: { from, auth: { admin: { listUsers } } } as never,
    from,
    listUsers,
  };
}

describe("emailHasAccount", () => {
  it("is true for a profile, without scanning auth users", async () => {
    const f = fakeSupabase({
      profiles: [{ id: "p1", email: "Taken@b.com" }],
    });
    await expect(emailHasAccount(f.client, "taken@b.com")).resolves.toBe(true);
    expect(f.listUsers).not.toHaveBeenCalled();
  });

  it("is true for an auth user with no profile", async () => {
    const f = fakeSupabase({ authUsers: [{ id: "u1", email: "taken@b.com" }] });
    await expect(emailHasAccount(f.client, "taken@b.com")).resolves.toBe(true);
    expect(f.listUsers).toHaveBeenCalled();
  });

  it("is false when neither exists", async () => {
    const f = fakeSupabase({ authUsers: [{ id: "u1", email: "other@b.com" }] });
    await expect(emailHasAccount(f.client, "new@b.com")).resolves.toBe(false);
  });

  it("does not treat _ as a wildcard", async () => {
    const f = fakeSupabase({
      profiles: [{ id: "p1", email: "john@b.com" }],
      authUsers: [{ id: "u1", email: "john@b.com" }],
    });
    await expect(emailHasAccount(f.client, "j_hn@b.com")).resolves.toBe(false);
  });

  it("propagates a profiles error", async () => {
    const err = new Error("db down");
    const f = fakeSupabase({ profileError: err });
    await expect(emailHasAccount(f.client, "a@b.com")).rejects.toBe(err);
  });

  it("propagates an auth error", async () => {
    const err = new Error("auth down");
    const f = fakeSupabase({ authError: err });
    await expect(emailHasAccount(f.client, "a@b.com")).rejects.toBe(err);
  });
});
