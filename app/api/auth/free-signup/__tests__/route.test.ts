/**
 * @jest-environment node
 */

const signInWithOtp = jest.fn();
jest.mock("@/utils/server", () => ({
  createClient: jest.fn(async () => ({
    auth: { signInWithOtp: (...a: any[]) => signInWithOtp(...a) },
  })),
}));
const limitMock = jest.fn();
jest.mock("@/lib/rateLimit", () => ({
  checkSubjectLimit: (...a: any[]) => limitMock(...a),
}));

import { POST } from "../route";

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://app.test/api/auth/free-signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const GOOD = { email: " Ann@Example.com ", name: "Ann", termsAccepted: true };

beforeEach(() => {
  signInWithOtp.mockReset();
  limitMock.mockReset();
  limitMock.mockResolvedValue({ success: true, retryAfterSeconds: 0 });
  signInWithOtp.mockResolvedValue({ error: null });
  process.env.NEXT_PUBLIC_SITE_URL = "https://app.test";
});

describe("POST /api/auth/free-signup", () => {
  it("sends a sign-up link that verifies the email and lands on the password form", async () => {
    const r = await POST(req(GOOD, { "x-forwarded-for": "1.2.3.4, 10.0.0.1" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });

    expect(limitMock).toHaveBeenCalledWith("free-signup", "1.2.3.4", 5, 3600);
    const arg = signInWithOtp.mock.calls[0][0];
    expect(arg.email).toBe("ann@example.com");
    expect(arg.options.shouldCreateUser).toBe(true);
    expect(arg.options.emailRedirectTo).toBe(
      "https://app.test/auth/callback?next=%2Fauth%2Fupdate-password%3Fwelcome%3D1",
    );
    expect(arg.options.data).toMatchObject({
      full_name: "Ann",
      plan_selected: "free",
    });
    expect(typeof arg.options.data.terms_accepted_at).toBe("string");
  });

  it("links back to the origin the signup started on, not the configured site URL", async () => {
    // The PKCE verifier cookie lives on the requesting origin; a link to
    // production from a preview signup can never be exchanged.
    process.env.NEXT_PUBLIC_SITE_URL = "https://app.notedoctor.ai";
    const preview = new Request(
      "https://preauthproduction-git-x-notedoctorai.vercel.app/api/auth/free-signup",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(GOOD),
      },
    );
    expect((await POST(preview)).status).toBe(200);
    expect(signInWithOtp.mock.calls[0][0].options.emailRedirectTo).toBe(
      "https://preauthproduction-git-x-notedoctorai.vercel.app/auth/callback?next=%2Fauth%2Fupdate-password%3Fwelcome%3D1",
    );
  });

  it.each([
    ["terms not accepted", { ...GOOD, termsAccepted: false }],
    ["a bad email", { ...GOOD, email: "nope" }],
    ["no name", { ...GOOD, name: "" }],
    ["malformed JSON", "{"],
  ])("400 on %s, and sends nothing", async (_l, body) => {
    const r = await POST(req(body));
    expect(r.status).toBe(400);
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("429 when this network has signed up too often", async () => {
    limitMock.mockResolvedValue({ success: false, retryAfterSeconds: 120 });
    const r = await POST(req(GOOD));
    expect(r.status).toBe(429);
    expect(r.headers.get("Retry-After")).toBe("120");
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("passes Supabase's own email throttle through as 429", async () => {
    signInWithOtp.mockResolvedValue({
      error: { status: 429, message: "rate" },
    });
    expect((await POST(req(GOOD))).status).toBe(429);
  });

  it("400 with a fixable message when Supabase rejects the address", async () => {
    signInWithOtp.mockResolvedValue({
      error: {
        status: 400,
        code: "email_address_invalid",
        message: 'Email address "x@testemail.com" is invalid',
      },
    });
    const r = await POST(req(GOOD));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/can't receive mail/);
  });

  it("502 when the email could not be sent", async () => {
    signInWithOtp.mockResolvedValue({
      error: { status: 500, message: "smtp" },
    });
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req(GOOD))).status).toBe(502);
    err.mockRestore();
  });
});
