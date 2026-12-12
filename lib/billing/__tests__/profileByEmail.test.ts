import {
  escapeLikePattern,
  findProfileIdByEmail,
  normalizeEmail,
} from "../profileByEmail";

type Row = { id?: unknown; email?: unknown };

function fakeSupabase(result: { data: Row[] | null; error: unknown }) {
  const limit = jest.fn().mockResolvedValue(result);
  const ilike = jest.fn(() => ({ limit }));
  const select = jest.fn(() => ({ ilike }));
  const from = jest.fn(() => ({ select }));
  return { client: { from } as never, from, select, ilike, limit };
}

describe("escapeLikePattern", () => {
  it("escapes _, % and backslash", () => {
    expect(escapeLikePattern("a_b%c\\d@x.com")).toBe("a\\_b\\%c\\\\d@x.com");
  });

  it("leaves an ordinary address alone", () => {
    expect(escapeLikePattern("john.doe+tag@example.com")).toBe(
      "john.doe+tag@example.com",
    );
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  John@Example.COM ")).toBe("john@example.com");
  });
});

describe("findProfileIdByEmail", () => {
  it("queries profiles with an escaped, normalised pattern", async () => {
    const f = fakeSupabase({ data: [], error: null });
    await findProfileIdByEmail(f.client, " J_hn@Example.com ");
    expect(f.from).toHaveBeenCalledWith("profiles");
    expect(f.select).toHaveBeenCalledWith("id, email");
    expect(f.ilike).toHaveBeenCalledWith("email", "j\\_hn@example.com");
    expect(f.limit).toHaveBeenCalledWith(5);
  });

  it("returns the id of an exact match, ignoring case", async () => {
    const f = fakeSupabase({
      data: [{ id: "u1", email: "John@Example.com" }],
      error: null,
    });
    await expect(
      findProfileIdByEmail(f.client, "john@example.com"),
    ).resolves.toBe("u1");
  });

  it("rejects a row that only matches as a wildcard", async () => {
    // What an unescaped `j_hn@example.com` pattern would have returned.
    const f = fakeSupabase({
      data: [{ id: "victim", email: "john@example.com" }],
      error: null,
    });
    await expect(
      findProfileIdByEmail(f.client, "j_hn@example.com"),
    ).resolves.toBeNull();
  });

  it("skips the query for an email containing *", async () => {
    const f = fakeSupabase({ data: [], error: null });
    await expect(
      findProfileIdByEmail(f.client, "a*b@example.com"),
    ).resolves.toBeNull();
    expect(f.from).not.toHaveBeenCalled();
  });

  it("returns null for a blank email without querying", async () => {
    const f = fakeSupabase({ data: [], error: null });
    await expect(findProfileIdByEmail(f.client, "   ")).resolves.toBeNull();
    expect(f.from).not.toHaveBeenCalled();
  });

  it("refuses to choose between rows that differ only in case", async () => {
    const f = fakeSupabase({
      data: [
        { id: "u1", email: "john@example.com" },
        { id: "u2", email: "JOHN@example.com" },
      ],
      error: null,
    });
    await expect(
      findProfileIdByEmail(f.client, "john@example.com"),
    ).resolves.toBeNull();
  });

  it("ignores malformed rows", async () => {
    const f = fakeSupabase({
      data: [
        { id: 7, email: "john@example.com" },
        { id: "u2", email: null },
        { id: "u3", email: "john@example.com" },
      ],
      error: null,
    });
    await expect(
      findProfileIdByEmail(f.client, "john@example.com"),
    ).resolves.toBe("u3");
  });

  it("returns null when there is no data", async () => {
    const f = fakeSupabase({ data: null, error: null });
    await expect(
      findProfileIdByEmail(f.client, "john@example.com"),
    ).resolves.toBeNull();
  });

  it("throws on a query error", async () => {
    const err = new Error("db down");
    const f = fakeSupabase({ data: null, error: err });
    await expect(
      findProfileIdByEmail(f.client, "john@example.com"),
    ).rejects.toBe(err);
  });
});
