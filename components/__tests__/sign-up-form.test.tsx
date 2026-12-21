// The real modal makes you scroll a long document before its checkbox
// unlocks; that is LegalDocumentModal's own test. Here it is a button that
// accepts the document.
jest.mock("../LegalDocumentModal", () => ({
  LegalDocumentModal: ({ isOpen, title, onAcceptedChange, onClose }: any) =>
    isOpen ? (
      <div role="dialog" aria-label={title}>
        <button
          onClick={() => {
            onAcceptedChange(true);
            onClose();
          }}
        >
          Accept {title}
        </button>
      </div>
    ) : null,
}));

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignUpForm, submitNote } from "../sign-up-form";

const limits = { screenings: 10, lookups: 10 };
const DOCS = [
  "Terms of Service",
  "Privacy Policy",
  "AI Subscription Agreement",
];

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

async function acceptAll(user: ReturnType<typeof userEvent.setup>) {
  for (const doc of DOCS) {
    await user.click(screen.getByRole("button", { name: new RegExp(doc) }));
    await user.click(screen.getByRole("button", { name: `Accept ${doc}` }));
  }
}

async function fillAndAccept(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Display name"), "Jane Smith");
  await user.type(screen.getByLabelText("Work email"), "jane@practice.com");
  await acceptAll(user);
}

const submitButton = () =>
  screen.getByRole("button", {
    name: /Create Free Account|Continue to Checkout|Creating|Opening/,
  });

describe("SignUpForm", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("starts on the Free plan and shows the free limits", () => {
    render(<SignUpForm limits={{ screenings: 3, lookups: 1 }} />);
    expect(screen.getByRole("radio", { name: /Free/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Pro/ })).not.toBeChecked();
    expect(screen.getAllByText("3 screenings a month")).toHaveLength(2);
    expect(
      screen.getByText("1 API and MCP lookup a month"),
    ).toBeInTheDocument();
    expect(screen.getByText("Verify your email")).toBeInTheDocument();
    expect(submitButton()).toHaveTextContent("Create Free Account");
  });

  it("preselects Pro and prefills from props", () => {
    render(
      <SignUpForm
        limits={limits}
        initialPlan="paid"
        initialEmail="a@b.com"
        initialName="Al"
      />,
    );
    expect(screen.getByRole("radio", { name: /Pro/ })).toBeChecked();
    expect(screen.getByText("NoteDoctor Pro")).toBeInTheDocument();
    expect(screen.getByText("Pay on Stripe")).toBeInTheDocument();
    expect(screen.getByLabelText("Work email")).toHaveValue("a@b.com");
    expect(screen.getByLabelText("Display name")).toHaveValue("Al");
    expect(submitButton()).toHaveTextContent("Continue to Checkout");
  });

  it("switches the summary when the plan changes", async () => {
    const user = userEvent.setup();
    render(<SignUpForm limits={limits} />);
    await user.click(screen.getByRole("radio", { name: /Pro/ }));
    expect(screen.getByText("NoteDoctor Pro")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /Free/ }));
    expect(screen.getByText("Verify your email")).toBeInTheDocument();
  });

  it("keeps submit disabled until name, email and all agreements are in", async () => {
    const user = userEvent.setup();
    render(<SignUpForm limits={limits} />);
    expect(submitButton()).toBeDisabled();
    expect(screen.getByText("0 of 3 accepted")).toBeInTheDocument();

    await acceptAll(user);
    expect(screen.getByText("3 of 3 accepted")).toBeInTheDocument();
    expect(screen.getAllByText("✓ Accepted")).toHaveLength(3);
    expect(submitButton()).toBeDisabled();
    expect(
      screen.getByText("Enter your name and work email to continue."),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Display name"), "Jane");
    await user.type(screen.getByLabelText("Work email"), "not-an-email");
    expect(submitButton()).toBeDisabled();
    expect(
      screen.getByText("Enter a valid work email to continue."),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Work email"));
    await user.type(screen.getByLabelText("Work email"), "jane@practice.com");
    expect(submitButton()).toBeEnabled();
  });

  it("Free: sends the email link and shows Check Your Email", async () => {
    const fetchMock = jest.fn(() => jsonResponse(200, { ok: true }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<SignUpForm limits={limits} />);

    await fillAndAccept(user);
    await user.click(submitButton());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/free-signup",
      expect.objectContaining({ method: "POST" }),
    );
    const body = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
    expect(body).toEqual({
      email: "jane@practice.com",
      name: "Jane Smith",
      termsAccepted: true,
    });

    const heading = await screen.findByRole("heading", {
      name: "Check Your Email",
    });
    expect(heading).toHaveFocus();
    expect(screen.getByText("jane@practice.com")).toBeInTheDocument();
    expect(
      screen.getByText(/Open the link in this browser/),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Use a different email" }),
    );
    expect(screen.getByLabelText("Work email")).toHaveValue(
      "jane@practice.com",
    );
  });

  it("Free: shows the endpoint error under the button", async () => {
    global.fetch = jest.fn(() =>
      jsonResponse(429, {
        error: "Too many signups from this network. Try again later.",
      }),
    ) as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<SignUpForm limits={limits} />);

    await fillAndAccept(user);
    await user.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many signups from this network. Try again later.",
    );
    expect(submitButton()).toBeEnabled();
  });

  it("Free: falls back to a generic error when the body has none", async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: () => Promise.reject(new Error("not json")),
      }),
    ) as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<SignUpForm limits={limits} />);

    await fillAndAccept(user);
    await user.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not start your free account.",
    );
  });

  describe("Pro", () => {
    const goToCheckout = jest.fn();
    beforeEach(() => goToCheckout.mockClear());

    it("goes to Stripe Checkout", async () => {
      const fetchMock = jest.fn(() =>
        jsonResponse(200, { url: "https://checkout.stripe.com/c/pay/x" }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;
      const user = userEvent.setup();
      render(
        <SignUpForm
          limits={limits}
          initialPlan="paid"
          goToCheckout={goToCheckout}
        />,
      );

      await fillAndAccept(user);
      await user.click(submitButton());

      await waitFor(() =>
        expect(goToCheckout).toHaveBeenCalledWith(
          "https://checkout.stripe.com/c/pay/x",
        ),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/stripe/create-checkout-session",
        expect.objectContaining({
          body: JSON.stringify({
            email: "jane@practice.com",
            name: "Jane Smith",
          }),
        }),
      );
    });

    it("offers sign-in and password reset instead of checkout for an existing account", async () => {
      global.fetch = jest.fn(() =>
        jsonResponse(409, { code: "account_exists" }),
      ) as unknown as typeof fetch;
      const user = userEvent.setup();
      render(
        <SignUpForm limits={limits} initialPlan="paid" goToCheckout={goToCheckout} />,
      );
      await fillAndAccept(user);
      await user.click(submitButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "An account with this email already exists.",
      );
      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
        "href", "/auth/login",
      );
      expect(screen.getByRole("link", { name: "reset your password" })).toHaveAttribute(
        "href", "/auth/forgot-password",
      );
      expect(goToCheckout).not.toHaveBeenCalled();
    });

    it("reports a failed checkout and clears it on a plan change", async () => {
      global.fetch = jest.fn(() =>
        jsonResponse(500, {}),
      ) as unknown as typeof fetch;
      const user = userEvent.setup();
      render(<SignUpForm limits={limits} initialPlan="paid" />);

      await fillAndAccept(user);
      await user.click(submitButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Could not start checkout. Please try again.",
      );
      await user.click(screen.getByRole("radio", { name: /Free/ }));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("treats a response without a url as a failure", async () => {
      global.fetch = jest.fn(() =>
        jsonResponse(200, {}),
      ) as unknown as typeof fetch;
      const user = userEvent.setup();
      render(
        <SignUpForm
          limits={limits}
          initialPlan="paid"
          goToCheckout={goToCheckout}
        />,
      );

      await fillAndAccept(user);
      await user.click(submitButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Could not start checkout.",
      );
      expect(goToCheckout).not.toHaveBeenCalled();
    });
  });
});

describe("submitNote", () => {
  const ok = { allAccepted: true, hasName: true, validEmail: true };

  it("asks for the agreements first", () => {
    expect(submitNote("free", { ...ok, allAccepted: false })).toBe(
      "Accept all three agreements to continue.",
    );
  });

  it("says which field is missing", () => {
    expect(submitNote("free", { ...ok, hasName: false })).toBe(
      "Enter your name to continue.",
    );
    expect(submitNote("free", { ...ok, validEmail: false })).toBe(
      "Enter a valid work email to continue.",
    );
  });

  it("says what happens next for each plan", () => {
    expect(submitNote("free", ok)).toMatch(/No payment method required/);
    expect(submitNote("paid", ok)).toMatch(
      /authorize NoteDoctor\.AI to charge your payment method/,
    );
  });
});
