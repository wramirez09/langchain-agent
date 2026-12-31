import { redirect } from "next/navigation";
import AcceptTermsPage from "../page";

jest.mock("next/navigation", () => ({ redirect: jest.fn() }));

describe("AcceptTermsPage", () => {
  it("forwards legacy paid links to the combined signup form", async () => {
    await AcceptTermsPage({
      searchParams: Promise.resolve({ email: "a+b@example.com", name: "A B" }),
    });
    expect(redirect).toHaveBeenCalledWith(
      "/auth/sign-up?plan=paid&email=a%2Bb%40example.com&name=A+B",
    );
  });

  it("keeps an explicit free plan", async () => {
    await AcceptTermsPage({ searchParams: Promise.resolve({ plan: "free" }) });
    expect(redirect).toHaveBeenCalledWith("/auth/sign-up?plan=free");
  });
});
