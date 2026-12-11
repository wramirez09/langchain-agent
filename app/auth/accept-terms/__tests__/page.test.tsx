import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const push = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () =>
    new URLSearchParams({ email: "taken@b.com", name: "Taken" }),
}));

// The form's own checkbox flow is covered by its tests; here it only needs to
// hand control back to the page.
jest.mock("@/components/TermsAcceptanceForm", () => ({
  TermsAcceptanceForm: ({ onAccepted }: { onAccepted: () => void }) => (
    <button onClick={onAccepted}>accept</button>
  ),
}));

import AcceptTermsPage from "../page";

const fetchMock = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe("AcceptTermsPage", () => {
  it("tells an existing account holder to sign in instead of paying", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: "An account with this email already exists.",
        code: "account_exists",
        redirect: "/auth/login",
      }),
    });
    render(<AcceptTermsPage />);
    fireEvent.click(await screen.findByText("accept"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "An account with this email already exists.",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/auth/login",
    );
    expect(
      screen.getByRole("link", { name: "reset your password" }),
    ).toHaveAttribute("href", "/auth/forgot-password");
  });

  it("shows no message for a new email", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ url: null }),
    });
    render(<AcceptTermsPage />);
    fireEvent.click(await screen.findByText("accept"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
