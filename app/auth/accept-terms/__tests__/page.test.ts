/** @jest-environment node */
const mockRedirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
jest.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

import AcceptTermsPage from "../page";

const visit = (params: Record<string, string>) =>
  AcceptTermsPage({ searchParams: Promise.resolve(params) });

describe("/auth/accept-terms", () => {
  beforeEach(() => mockRedirect.mockClear());

  it("forwards an old free link to the sign-up page, prefilled", async () => {
    await expect(
      visit({ email: "a@b.com", name: "Al Smith", plan: "free" }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith(
      "/auth/sign-up?plan=free&email=a%40b.com&name=Al+Smith",
    );
  });

  it("treats a link without a plan as the paid flow, as it always was", async () => {
    await expect(visit({ email: "a@b.com" })).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith(
      "/auth/sign-up?plan=paid&email=a%40b.com",
    );
  });

  it("redirects a bare visit to the sign-up page", async () => {
    await expect(visit({})).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/auth/sign-up?plan=paid");
  });
});
