import {
  CHECKOUT_SESSION_METADATA_KEY,
  checkoutAppMetadata,
  findAuthUserByEmail,
  wasCreatedByCheckout,
} from "../checkoutAccount";

function adminWith(pages: any[][]) {
  const listUsers = jest.fn(async ({ page }: { page: number }) => ({
    data: { users: pages[page - 1] ?? [] },
    error: null,
  }));
  return { listUsers } as any;
}

describe("checkoutAppMetadata / wasCreatedByCheckout", () => {
  it("round-trips the session id", () => {
    const user = { app_metadata: checkoutAppMetadata("cs_1") } as any;
    expect(user.app_metadata).toEqual({
      [CHECKOUT_SESSION_METADATA_KEY]: "cs_1",
    });
    expect(wasCreatedByCheckout(user, "cs_1")).toBe(true);
  });

  it("rejects a different session", () => {
    const user = { app_metadata: checkoutAppMetadata("cs_1") } as any;
    expect(wasCreatedByCheckout(user, "cs_2")).toBe(false);
  });

  it.each([
    ["missing app_metadata", {}],
    ["no tag", { app_metadata: { provider: "email" } }],
    [
      "consumed tag",
      { app_metadata: { [CHECKOUT_SESSION_METADATA_KEY]: null } },
    ],
    ["empty tag", { app_metadata: { [CHECKOUT_SESSION_METADATA_KEY]: "" } }],
  ])("rejects %s", (_label, user) => {
    expect(wasCreatedByCheckout(user as any, "")).toBe(false);
    expect(wasCreatedByCheckout(user as any, "cs_1")).toBe(false);
  });
});

describe("findAuthUserByEmail", () => {
  it("returns null for a blank email without calling the API", async () => {
    const admin = adminWith([]);
    await expect(findAuthUserByEmail(admin, "  ")).resolves.toBeNull();
    expect(admin.listUsers).not.toHaveBeenCalled();
  });

  it("finds a match on the first page, case-insensitively", async () => {
    const admin = adminWith([[{ id: "u1", email: "A@B.com" }]]);
    await expect(findAuthUserByEmail(admin, " a@b.COM ")).resolves.toEqual({
      id: "u1",
      email: "A@B.com",
    });
    expect(admin.listUsers).toHaveBeenCalledTimes(1);
  });

  it("walks pages until it finds the user", async () => {
    const admin = adminWith([
      [{ id: "x", email: "x@x" }, { id: "y" }],
      [
        { id: "z", email: "z@z" },
        { id: "u1", email: "a@b" },
      ],
      [{ id: "q", email: "q@q" }],
    ]);
    const hit = await findAuthUserByEmail(admin, "a@b", { perPage: 2 });
    expect(hit?.id).toBe("u1");
    expect(admin.listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 2 });
  });

  it("stops at a short page", async () => {
    const admin = adminWith([
      [
        { id: "x", email: "x@x" },
        { id: "y", email: "y@y" },
      ],
      [{ id: "z", email: "z@z" }],
    ]);
    await expect(
      findAuthUserByEmail(admin, "a@b", { perPage: 2 }),
    ).resolves.toBeNull();
    expect(admin.listUsers).toHaveBeenCalledTimes(2);
  });

  it("stops at maxPages", async () => {
    const full = [{ id: "x", email: "x@x" }];
    const admin = adminWith([full, full, full, full]);
    await expect(
      findAuthUserByEmail(admin, "a@b", { perPage: 1, maxPages: 3 }),
    ).resolves.toBeNull();
    expect(admin.listUsers).toHaveBeenCalledTimes(3);
  });

  it("treats a null data payload as an empty page", async () => {
    const admin = {
      listUsers: jest.fn().mockResolvedValue({ data: null, error: null }),
    } as any;
    await expect(findAuthUserByEmail(admin, "a@b")).resolves.toBeNull();
  });

  it("throws the API error", async () => {
    const err = new Error("boom");
    const admin = {
      listUsers: jest.fn().mockResolvedValue({ data: null, error: err }),
    } as any;
    await expect(findAuthUserByEmail(admin, "a@b")).rejects.toBe(err);
  });
});
