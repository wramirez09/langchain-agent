> Historical design brief. Current free plan terms supersede the old allowances below. See `lib/billing/freeLimits.ts` and `docs/PUBLIC_API_LAUNCH.md`.

# NoteDoctor.AI landing and sign-up pages: build brief for Claude Code

Replace the app's home page (`app/page.tsx`) with the approved landing page, and redesign `/auth/sign-up` as one sign-up / subscribe page. Both come in light and dark themes. Both designs were approved on Dec 12.

## Changes since the first build (Dec 12)

The page is already built on `feat/free-tier` (`components/landing/*`). Bring it in line with the updated design:

1. **Remove all PHI and redaction copy.**
   - `Hero.tsx`: drop the "PHI redacted in your browser" trust item.
   - `HowItWorks.tsx`: drop the "Identifiers stay on your device" step, so there are three steps (01–03).
   - Replace `NotePreview` with `RequestPreview`: a static copy of the app's real Request Details card (`components/prior-auth/PriorAuthFormPanel.tsx`), filled in for the sample case. Guidelines "Commercial"; State greyed out with "State selection not required for Commercial guidelines"; Pre-Auth Request "MRI lumbar spine"; CPT/HCPCS "72148"; Diagnosis "Low back pain radiating to the left leg for 8 weeks"; "Patient(s) Medical History" and "Relevant Medical History" collapsed; "Generate Authorization" and "Cancel" buttons. Use the field icons and colours from `components/prior-auth/fieldIcons.ts` and the app's own card, border and input colours, so the card follows light and dark the way the app does. Delete `NotePreview.tsx`.
   - `ReportPreview.tsx`: remove "4 identifiers removed before screening" and right-align the two footer buttons.
   - `app/page.tsx`: remove the "Does patient information leave my browser?" FAQ item.
2. **Remove the API & MCP section.** Delete `Developers.tsx` and its use in `app/page.tsx`, and drop the "Developers" link from `LandingHeader`'s nav. Keep the footer's "API Docs" link, the API and MCP lines in the pricing cards, and the FAQ item about Claude and Cursor.
3. **No pill eyebrows.** In `Hero.tsx`, show the eyebrow as plain uppercase text with its glowing dot: no border, background, padding or rounded container. Nothing else uses `Pill` after step 2, so remove it from `shared.tsx`.
4. **Section backgrounds.** Without Developers, Features and Pricing would both sit on `--nd-bg2` and run together. Put `Pricing` on the base background and `Faq` on `--nd-bg2`.
5. **Copy edits made on the canvas.**
   - How It Works step 01: "Use the easy-to-use interface or just chat. Attach a clinical note as a PDF or text file, or enter the CPT/HCPCS and ICD-10 codes, payer and state."
   - Step 02 ends "…and checks your pre-auth request against them."
   - The hero's sample report shows the payer as "Commercial", not "Commercial PPO".
6. **Match the markup.** `docs/landing-page-design.dc.html` has the updated design for all of the above.

Then build the sign-up page (next section), run `yarn test`, `yarn typecheck` and `yarn lint`, and push to `feat/free-tier`.

## Sign-up / subscribe page (`/auth/sign-up`)

New design, approved Dec 12: `docs/signup-page-design.dc.html` (canvas artboards "Sign up — Light (Free selected)" and "Sign up — Dark (Pro selected)"). Its `theme`, `plan` and `agreed` props only set up the preview.

One page replaces today's two steps (`/auth/sign-up`, then `/auth/accept-terms`). People pick a plan, enter their name and email and accept the three agreements here, then go straight to the email link (Free) or Stripe Checkout (Pro).

**Layout**
- Header: logo + "NoteDoctor.AI" linking to `/`, the theme toggle, "Already have an account?" and Sign In. Hide `TopBar` and `Footer` on this route, as on `/`.
- Heading: eyebrow "Get started", H1 "Create Your Account", then "Start free with no credit card, or subscribe to Pro for unlimited screening. You can switch plans anytime."
- Two columns that stack on a phone: the form card, and a plan summary panel that stays dark in both themes.
- Footer: copyright, Terms of Service, Privacy Policy, Contact.

**Form**
1. "Choose a plan": two radio cards in a fieldset.
   - Free: $0 / month, a "No credit card" badge, "{freeLimit('screening')} screenings a month". Selected by default.
   - Pro: $25 / month, an "Unlimited" badge, "+ $0.02 per AI screening call".
   - `?plan=paid` preselects Pro. Point the landing page's "Choose Pro" button at `/auth/sign-up?plan=paid`.
2. Display name (placeholder "Jane Smith") and Work email ("you@yourpractice.com").
3. Agreements: Terms of Service, Privacy Policy and AI Subscription Agreement, with the descriptions `TermsAcceptanceForm` uses. Each row opens the existing `LegalDocumentModal`, accepted at its bottom as today, and shows "Review →" or "✓ Accepted". "N of 3 accepted" sits above the list.
4. Submit: "Create Free Account" (Free) or "Continue to Checkout" (Pro). It stays disabled until there is a name, a valid email and all three agreements. The line under it says what is missing ("Accept all three agreements to continue.") or what happens next; the Pro line keeps today's authorization wording. Exact copy is in the design file.

**Behaviour**
- Free: `POST /api/auth/free-signup` with `{ email, name, termsAccepted: true }`, then swap the form for the "Check Your Email" state:
  - the address it was sent to;
  - "Open the link in this browser. It won't work on another device or browser." The PKCE verifier cookie exists only in this browser.
  - "Use a different email", back to the form;
  - the spam-folder hint.
  - Show the endpoint's 400 and 429 messages under the button.
- Pro: `POST /api/stripe/create-checkout-session` with `{ email, name }` and redirect to its `url`, as `/auth/accept-terms` does now.
- `/api/accept-terms` stores nothing: acceptance is saved by `free-signup` (user metadata, written to `profiles` by `complete-signup`) and by the checkout session's metadata. Drop that call.
- Keep old `/auth/accept-terms` links working, or redirect them to `/auth/sign-up` with the same `email`, `name` and `plan`.

**Summary panel** (updates with the plan): "Your plan" with the name and price, four included items, and "What happens next" in three steps.
- Free: verify your email (open the link in this browser), set your password, screen your first request.
- Pro: pay on Stripe, set your password, screen your first request.
- Read the Free numbers from `freeLimits.ts`. The design shows the defaults: 10 screenings and 10 API and MCP lookups a month.

**Styling**: the same `--nd-*` variables as the landing page, plus input and unselected plan-card borders that reach 3:1 against the card: `rgba(15,23,42,0.46)` light, `rgba(255,255,255,0.34)` dark. The selected plan card gets a `#2563eb` border, a 3px ring of `rgba(37,99,235,0.14)` (light) or `rgba(59,130,246,0.18)` (dark), and a light blue fill. No PHI or HIPAA wording on this page.

**Tests**: update `components/__tests__/sign-up-form.test.tsx`, `components/ui/__tests__/SubscribeButton.test.tsx` and `components/__tests__/TermsAcceptanceForm.test.tsx` to the new flow, or remove the ones whose components go away.

## Source of truth

- **Design canvas (approved):** https://claude.ai/code/artifact/ed62295d-2aac-4667-88bd-66d1c5f67b21. Its landing artboards are "Landing page — Light" and "Landing page — Dark"; its sign-up artboards are "Sign up — Light (Free selected)" and "Sign up — Dark (Pro selected)". Each pair renders one file; the dark one passes `theme="dark"`.
- **`docs/landing-page-design.dc.html`** and **`docs/signup-page-design.dc.html`** are those files. It holds the exact markup, copy and inline styles. `{{t.*}}` values come from the `LIGHT` and `DARK` objects in the `<script>` at the bottom. Copy the values exactly; don't round spacing or type sizes.
- **Design system:** NoteDoctor.AI, from `wramirez09/note-doctor-marketing`. Light is the site's "Classic" theme and dark is its "Midnight" theme (`src/styles/index.css`). Inter, weights 400–800.

## Branch

The first build landed directly on `feat/free-tier` (`app/page.tsx`, `components/landing/`, `lib/billing/freeLimits.ts`). Make the changes above on that branch. This brief and `landing-page-design.dc.html` sit untracked in `langchain-agent-free/docs/`.

## Landing page order

1. **Header** (sticky): logo + "NoteDoctor.AI", anchor nav (How It Works, Features, Pricing, FAQ), theme toggle, Sign In, Sign Up Free.
2. **Hero:**
   - Eyebrow, plain text with a glowing dot (no pill): "Free plan · No credit card required".
   - H1: "Catch What's Missing / Before the Payer Does." (second clause in the blue gradient).
   - Lead paragraph, then Sign Up Free and "See how it works →".
   - Trust row: free screenings per month, no credit card.
   - **Sample readiness report** panel: a lumbar MRI case, labelled "Sample".
3. **The Problem** (bg2): three stat cards (53M / 81% / 13 hrs) with the KFF and AMA source line.
4. **How It Works** (`#how`): three numbered steps, plus a copy of the app's Request Details card.
5. **Features** (bg2, `#features`): six cards in a 1px-gap grid.
6. **Pricing** (`#pricing`, base background):
   - Free is the featured card, with a "No credit card" badge.
   - Pro is $25/mo + $0.02 per AI screening call.
   - Enterprise is Custom.
7. **FAQ** (bg2, `#faq`): five items, an accordion with the first item open.
8. **Closing CTA panel**: "Ready to Start Delivering Care Faster?" with Sign Up Free and Sign In.
9. **Footer**: copyright, Terms of Service, Privacy Policy, API Docs, Contact.

## Constraints from this codebase

1. **Keep the server logic in `app/page.tsx`.** The `?code=` param still forwards to `/auth/callback?code=…`, and a signed-in session still redirects to `/agents`. Only the rendered JSX changes.
2. **Scrolling.** `app/layout.tsx` renders the body at `100dvh` and wraps children in `<div className="flex-1 overflow-hidden">`, so a long page won't scroll on its own.
   - Make the landing root `h-full overflow-y-auto` and put the sticky header inside it.
   - Add `scroll-mt-[88px]` to each anchored section so jumps land below the header.
3. **Header and footer.** The layout renders `TopBar` and `Footer` on every route, and the landing page has its own of both.
   - Hide `TopBar` and `Footer` when `pathname === '/'`. `Footer` already returns null for `/agents` and `/protected`; `TopBar` has `SIDEBAR_ROUTES`.
   - In the landing header, reuse `components/theme/ThemeToggle` (sun / moon / system) instead of rebuilding the toggle from the mockup.
4. **Theme.** next-themes puts `.dark` on `<html>`.
   - Don't map the page onto the app's shadcn tokens. The app's light `--primary` is the logo blue (~#238ed3), while the landing page's light theme is the marketing Classic palette.
   - Instead, add scoped variables to `app/globals.css` (table below) and use them through Tailwind arbitrary values such as `bg-[var(--nd-bg)]`, or a few small classes.
   - The report panel and the closing CTA panel **stay dark in both themes**, the same as notedoctor.ai's `.midnight` panels. The Request Details card follows the theme with the app's own colours, as it does in the app.
5. **Free-plan numbers come from code, not literals.** The page shows the monthly screening count, the lookup count and the follow-up cap per case.
   - They are `freeLimit('screening')` (default 10, `FREE_SCREENINGS_PER_MONTH`), `freeLimit('lookup')` (default 10, `FREE_LOOKUPS_PER_MONTH`) and `followupLimit()` (default 20, `FREE_FOLLOWUPS_PER_SCREENING`), all in `lib/billing/entitlement.ts`.
   - That module imports `lib/supabaseAdmin`, which **throws at import** without `SUPABASE_SERVICE_ROLE_KEY`. Move the three pure functions into e.g. `lib/billing/freeLimits.ts` and re-export them from `entitlement.ts`, so nothing else changes.
   - Read them in `app/page.tsx` (a server component) and pass them down as props. Add a jest test for `freeLimits.ts`, since `lib/**` sits under the 80% coverage gate.
6. **Links.** Use `next/link` with relative paths. The mockup uses absolute URLs only because it's a mockup.
   - Sign up → `/auth/sign-up`
   - Sign in → `/auth/login`
   - API docs → `/api/v1/docs`
   - Terms → `/legal/terms-of-service`
   - Privacy → `/legal/privacy-policy`
   - Contact and Contact Sales → `https://notedoctor.ai/contact`
7. **Logo.** Use the round circuit mark that `TopBar` already imports, or `nd_logo.svg` from the marketing repo. The wordmark is "NoteDoctor.AI".
8. **Structure.**
   - Put the sections in `components/landing/`: `LandingHeader`, `Hero`, `ReportPreview`, `Problem`, `HowItWorks`, `RequestPreview`, `Features`, `Pricing`, `Faq`, `ClosingCta`, `LandingFooter`.
   - Everything is a server component except the header (theme toggle) and the FAQ (accordion state, `aria-expanded`).
   - Icons: lucide-react equivalents at stroke 1.8 are fine (Layers, ClipboardCheck, TriangleAlert, Hash, MessageCircle, FileDown, ChevronDown, Check).
9. **Responsive.**
   - The mockup's `repeat(auto-fit, minmax(min(Npx, 100%), 1fr))` grids become `grid-cols-1 md:grid-cols-2/3`.
   - Hide the nav links below `md`; keep Sign In and Sign Up Free.
   - The H1 clamps from 40px to 72px.
   - At 390px wide there should be no horizontal scroll.
10. **Accessibility** (deliberate departures from the raw brand tokens):
    - Primary button fill is `#2563eb` in **both** themes. White on it is 5.2:1; the brand's `#3b82f6` gives only 3.7:1.
    - In light mode, small accent text (eyebrows, pill text, step numbers) is `#1d4ed8`.
    - Never use the brand's `faint` token for text.
    - The FAQ uses real `<button>`s with `aria-expanded`. The decorative report and request panels are `<figure>`s with an `aria-label`.

### Theme variables

| Variable | Light (Classic) | Dark (Midnight) |
|---|---|---|
| `--nd-bg` | `#f6f8fc` | `#0c0f1a` |
| `--nd-bg2` | `#eef2f9` | `#0f1522` |
| `--nd-card` | `#ffffff` | `#131929` |
| `--nd-border` | `rgba(15,23,42,0.1)` | `rgba(255,255,255,0.07)` |
| `--nd-header-bg` | `rgba(255,255,255,0.92)` | `#050508` |
| `--nd-header-border` | `rgba(15,23,42,0.1)` | `rgba(255,255,255,0.1)` |
| `--nd-text` | `#0b1220` | `#f0f4ff` |
| `--nd-muted` | `rgba(11,18,32,0.62)` | `rgba(240,244,255,0.5)` |
| `--nd-nav` | `rgba(11,18,32,0.78)` | `rgba(255,255,255,0.8)` |
| `--nd-blue` (fills) | `#2563eb` | `#2563eb` |
| `--nd-blue-mid` (accent text) | `#1d4ed8` | `#60a5fa` |
| `--nd-blue-dim` | `rgba(37,99,235,0.08)` | `rgba(59,130,246,0.12)` |
| `--nd-blue-border` | `rgba(37,99,235,0.22)` | `rgba(59,130,246,0.2)` |
| `--nd-glow` | `rgba(37,99,235,0.14)` | `rgba(59,130,246,0.18)` |
| `--nd-grad-from` / `--nd-grad-to` | `#3b82f6` / `#1d4ed8` | `#60a5fa` / `#3b82f6` |
| `--nd-surface` | `rgba(15,23,42,0.03)` | `rgba(255,255,255,0.04)` |
| `--nd-dot` (36px dot grid) | `rgba(37,99,235,0.09)` | `rgba(59,130,246,0.1)` |
| `--nd-ok` / `--nd-ok-dim` / `--nd-ok-border` | `#15803d` / `rgba(21,128,61,0.1)` / `rgba(21,128,61,0.28)` | `#4ade80` / `rgba(74,222,128,0.15)` / `rgba(74,222,128,0.3)` |
| `--nd-featured-bg` | `linear-gradient(145deg,#eaf1ff 0%,#ffffff 100%)` | `linear-gradient(145deg,#131d35 0%,#0f1522 100%)` |
| `--nd-btn-glow` | `0 0 28px rgba(37,99,235,0.28)` | `0 0 32px rgba(59,130,246,0.35)` |
| `--nd-panel-shadow` | `0 30px 80px -30px rgba(15,23,42,0.45)` | `0 30px 80px -30px rgba(0,0,0,0.8)` |
| Sign In button (bg / text) | `#0b1220` / `#ffffff` | `#ffffff` / `#0f172a` |

**Always-dark panels** (the same in both themes):

- Ground `#0b0f19`; text `#f0f4ff`; muted `rgba(240,244,255,0.6)`.
- Labels `#60a5fa`; ok `#4ade80`; warning `#fbbf24` (always with a ✓ or ⚠ glyph).
- Hairlines `rgba(255,255,255,0.07)`; tags `rgba(255,255,255,0.08)`; terminal comments `#8b98ad`.
- The closing CTA panel uses `linear-gradient(135deg,#0d1a3a 0%,#0c1020 100%)` with one radial glow.

## Copy decisions to keep

- **No HIPAA or PHI claims.** Don't add a "HIPAA Compliant" badge, "PHI redacted" wording or any other claim about how patient data is handled unless counsel signs off. `CLAUDE.md` and `documents/privacy-policy.md` both say the product is not a Business Associate. The layout's JSON-LD FAQ also says "designed for HIPAA compliance", so review that separately.
- **Stats are current and sourced:**
  - KFF, 2024 Medicare Advantage data: nearly 53M requests; 11.5% of denials appealed; 80.7% of appeals overturned.
  - AMA 2025 Prior Authorization Physician Survey: 13 hours a week; 94% say prior auth contributes to burnout.
  - Keep both source links.
  - notedoctor.ai still shows the older "50M+ / 80% of denials / 2hrs" numbers. Update it to match.
- **Prices** come from notedoctor.ai/pricing: Pro $25/mo + $0.02 per AI screening call; Enterprise is custom.
- **The hero's sample report is fictional and labelled "Sample".** The Request Details card in How It Works shows the same case: Commercial guidelines, MRI lumbar spine, CPT 72148.
- **Product name:** "NoteDoctor.AI" everywhere on the page. The app currently says "NoteDoctorAi" elsewhere; leave those for now.

## Spotted while reading the code (outside this task)

- `components/Footer.tsx` links `mailto:sales@notedoctor.ai.com`, which isn't a valid domain.
- `app/layout.tsx` sets `BASE_URL = "https://app.NoteDoctorAI"`, which has no TLD. That breaks `metadataBase`, the canonical URL and OG URLs.

## Done when

- [ ] Logged out, `/` shows the landing page in light and dark. The toggle works and follows the system setting when set to system.
- [ ] Logged in, `/` still redirects to `/agents`; `/?code=…` still forwards to `/auth/callback`.
- [ ] `/` doesn't show a second header or footer; other routes look the same as before.
- [ ] The free-plan numbers on the page change with the env vars.
- [ ] The page scrolls, and anchor links land below the sticky header.
- [ ] No horizontal scroll at 390px wide.
- [ ] `yarn test`, `yarn typecheck` and `yarn lint` pass, including the new `freeLimits` test.
- [ ] `/` has no PHI, redaction or HIPAA wording, no API & MCP section, no "Developers" nav link and no pill-shaped eyebrows.
- [ ] `/auth/sign-up` shows the new page in light and dark, and `?plan=paid` preselects Pro.
- [ ] Free: submitting sends the email link and shows "Check Your Email", with no separate terms page.
- [ ] Pro: submitting lands on Stripe Checkout.
- [ ] Submit stays disabled until there is a name, a valid email and all three agreements.
- [ ] Old `/auth/accept-terms` links still work.
- [ ] The changes are pushed to `feat/free-tier`, and its Vercel preview shows them.
