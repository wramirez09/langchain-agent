# NoteDoctor.AI landing page: build brief for Claude Code

Replace the app's home page (`app/page.tsx`, the "Welcome to NoteDoctorAi" screen) with the approved landing page, in light and dark themes.

## Source of truth

- **Design canvas (approved):** https://claude.ai/code/artifact/ed62295d-2aac-4667-88bd-66d1c5f67b21. It has two artboards: "Landing page — Light" and "Landing page — Dark". Both render the same file; the dark one passes `theme="dark"`.
- **`landing-page-design.dc.html`** (attached) is that file. It holds the exact markup, copy and inline styles. `{{t.*}}` values come from the `LIGHT` and `DARK` objects in the `<script>` at the bottom. Copy the values exactly; don't round spacing or type sizes.
- **Design system:** NoteDoctor.AI, from `wramirez09/note-doctor-marketing`. Light is the site's "Classic" theme and dark is its "Midnight" theme (`src/styles/index.css`). Inter, weights 400–800.

## Branch and worktree

Base the work on `feat/free-tier`, because the free sign-up flow the page sells is on that branch (`/api/auth/free-signup`, the free option in `sign-up-form.tsx`).

Do it in a **separate worktree**. Switching branches inside `~/repos/langchain-agent-free` would disturb the free-tier work that's checked out there:

```
git worktree add ../langchain-agent-landing -b feat/landing-page feat/free-tier
```

This brief and `landing-page-design.dc.html` were dropped, untracked, into `langchain-agent-free/docs/`. Copy them into the new worktree's `docs/` if you want them committed with the branch, and delete them from `langchain-agent-free`.

Push `feat/landing-page` and open a PR. Don't push straight to `dev`.

## Page order

1. **Header** (sticky): logo + "NoteDoctor.AI", anchor nav (How It Works, Features, Pricing, Developers, FAQ), theme toggle, Sign In, Sign Up Free.
2. **Hero:**
   - Eyebrow pill: "Free plan · No credit card required".
   - H1: "Catch What's Missing / Before the Payer Does." (second clause in the blue gradient).
   - Lead paragraph, then Sign Up Free and "See how it works →".
   - Trust row: free screenings per month, no credit card, PHI redacted in your browser.
   - **Sample readiness report** panel: a lumbar MRI case, labelled "Sample".
3. **The Problem** (bg2): three stat cards (53M / 81% / 13 hrs) with the KFF and AMA source line.
4. **How It Works** (`#how`): four numbered steps, plus the redacted-note panel.
5. **Features** (bg2, `#features`): six cards in a 1px-gap grid.
6. **Developers** (`#developers`): API & MCP copy, client chips, and the `claude mcp add` terminal panel. This is the same snippet as notedoctor.ai.
7. **Pricing** (bg2, `#pricing`):
   - Free is the featured card, with a "No credit card" badge.
   - Pro is $25/mo + $0.02 per AI screening call.
   - Enterprise is Custom.
8. **FAQ** (`#faq`): six items, an accordion with the first item open.
9. **Closing CTA panel**: "Ready to Start Delivering Care Faster?" with Sign Up Free and Sign In.
10. **Footer**: copyright, Terms of Service, Privacy Policy, API Docs, Contact.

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
   - The report panel, the note panel, the terminal and the closing CTA panel **stay dark in both themes**, the same as notedoctor.ai's `.midnight` panels.
5. **Free-plan numbers come from code, not literals.** The page shows the monthly screening count, the lookup count and the follow-up cap per case.
   - They are `freeLimit('screening')` (default 10, `FREE_SCREENINGS_PER_MONTH`), `freeLimit('lookup')` (default 100, `FREE_LOOKUPS_PER_MONTH`) and `followupLimit()` (default 20, `FREE_FOLLOWUPS_PER_SCREENING`), all in `lib/billing/entitlement.ts`.
   - That module imports `lib/supabaseAdmin`, which **throws at import** without `SUPABASE_SERVICE_ROLE_KEY`. Move the three pure functions into e.g. `lib/billing/freeLimits.ts` and re-export them from `entitlement.ts`, so nothing else changes.
   - Read them in `app/page.tsx` (a server component) and pass them down as props. Add a jest test for `freeLimits.ts`, since `lib/**` sits under the 80% coverage gate.
6. **Links.** Use `next/link` with relative paths. The mockup uses absolute URLs only because it's a mockup.
   - Sign up → `/auth/sign-up`
   - Sign in → `/auth/login`
   - API docs → `/api/v1/docs`
   - Terms → `/legal/terms-of-service`
   - Privacy → `/legal/privacy-policy`
   - Contact and Contact Sales → `https://notedoctor.ai/contact`
   - MCP guide → `https://notedoctor.ai/developers/mcp`
7. **Logo.** Use the round circuit mark that `TopBar` already imports, or `nd_logo.svg` from the marketing repo. The wordmark is "NoteDoctor.AI".
8. **Structure.**
   - Put the sections in `components/landing/`: `LandingHeader`, `Hero`, `ReportPreview`, `Problem`, `HowItWorks`, `NotePreview`, `Features`, `Developers`, `Pricing`, `Faq`, `ClosingCta`, `LandingFooter`.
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
    - The FAQ uses real `<button>`s with `aria-expanded`. The decorative report and note panels are `<figure>`s with an `aria-label`.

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

- **No "HIPAA Compliant" badge.** The current home page shows one, but `CLAUDE.md` and `documents/privacy-policy.md` both say the product is not a Business Associate. The design uses "PHI redacted in your browser" instead, which `lib/phi` backs up. Don't bring the badge back unless counsel signs off. The layout's JSON-LD FAQ also says "designed for HIPAA compliance", so review that separately.
- **Stats are current and sourced:**
  - KFF, 2024 Medicare Advantage data: nearly 53M requests; 11.5% of denials appealed; 80.7% of appeals overturned.
  - AMA 2025 Prior Authorization Physician Survey: 13 hours a week; 94% say prior auth contributes to burnout.
  - Keep both source links.
  - notedoctor.ai still shows the older "50M+ / 80% of denials / 2hrs" numbers. Update it to match.
- **Prices** come from notedoctor.ai/pricing: Pro $25/mo + $0.02 per AI screening call; Enterprise is custom.
- **The hero's sample report is fictional and labelled "Sample".** It shows no patient identifiers. The note panel shows `[NAME]`, `[DATE]` and `[MRN]`, which are real `lib/phi/redact.ts` placeholders.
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
- [ ] `feat/landing-page` is pushed and a PR is open. Vercel builds a preview from the branch.
