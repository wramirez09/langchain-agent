# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
yarn dev          # Start development server
yarn build        # Production build
yarn start        # Start production server
yarn lint         # Run ESLint
yarn format       # Prettier-format the app/ directory
```

```bash
yarn test         # Jest
yarn test:coverage
yarn typecheck    # tsc --noEmit
yarn e2e          # Playwright
```

Tests are gated, not optional. `.husky/pre-commit` runs jest; `.husky/pre-push`
runs jest, then `yarn typecheck`, then `yarn lint`, plus `yarn build` when the
target is `main` or `dev`. `jest.config.js` collects coverage from `lib/**`,
`app/api/chat/agents/tools/**`, `utils/**` and an explicit component allowlist
at 80% lines/functions/statements and 60% branches -- anything new under `lib/`
is covered by that gate automatically.

## Tech Stack

- **Framework**: Next.js (App Router), React, TypeScript strict mode
- **AI**: LangChain/LangGraph (`createReactAgent`) + OpenAI (gpt-5 for agents, gpt-4o for summarization)
- **Auth**: Supabase SSR (cookie-based for web, Bearer token for mobile)
- **Database**: Supabase PostgreSQL — direct client queries, no ORM
- **Payments**: Stripe metered billing
- **UI**: shadcn/ui + Radix UI primitives, Tailwind CSS, Framer Motion
- **PDF**: `pdf-parse` (server-side parsing), `@react-pdf/renderer` (generation)

## Architecture

NoteDoctorAiis a healthcare prior authorization (PA) readiness screening platform. An AI agent helps providers determine PA requirements from Medicare and commercial payers.

### Application Flow

1. Public landing (`/`) → `/auth/sign-up` (plan, name, email and the three
   agreements on one page) → Free: email link, or Pro: Stripe checkout →
   password setup. `/auth/accept-terms` only redirects to `/auth/sign-up`.
2. Authenticated users land at `/agents` — the main protected dashboard

### Key Directories

- `app/agents/` — Main protected dashboard. `AppSidebar` controls a three-view layout (`auth` / `upload` / `export`) toggled via CSS display, not routing.
- `app/api/chat/agents/` — LangChain agent streaming endpoint (180s Vercel timeout).
- `app/api/mcp/` — MCP (Model Context Protocol) endpoint; transport edge only, logic in `lib/mcp/`.
- `app/api/stripe/` — Checkout, webhooks, billing portal, usage reporting.
- `components/` — All reusable UI. State for the PA flow lives in `PriorAuthProvider` (context).
- `lib/` — Auth utilities (`getUserFromRequest`), LLM config, error tracking, caching, retry logic (exponential backoff), PDF generation, usage reporting.
- `data/` — Static Medicare NCD options (pre-fetched from CMS API), commercial guidelines loaded at module scope.
- `documents/` — Implementation guides and legal documents (not served by Next.js directly).

### LangChain Agent (`app/api/chat/agents/`)

Uses `createReactAgent` (LangGraph) with these tools:
- `NCDCoverageSearchTool` — queries Medicare NCD data
- `CommercialGuidelineSearchTool` — searches commercial payer guidelines
- `PolicyContentExtractorTool` — extracts content from uploaded policy documents
- `localLcdSearchTool` — LCD (Local Coverage Determination) lookup
- SerpAPI — web search fallback

Responses stream via Vercel AI SDK `StreamingTextResponse`.

`createAgentTools()` in `lib/handlers/runAgent.ts` is the registry. `FileUploadTool`
exists in the tools directory but is **not** registered and does not work
(relative fetch URL, wrong response key, and it parses a Gemini-shaped response
from an OpenAI call).

**Report repeats.** A Medicare report states most policy criteria in two
sections and every suggested code in two. The model writes each once, with
`{ title, ref }` or a bare code standing in for the other copy, and
`lib/priorAuth/writeOnce.ts` fills it in before review, storage or any client
sees it; `REPORT_WRITE_ONCE=off` has the model write both. Stored and API data
therefore stay complete, and `lib/priorAuth/showOnce.ts` drops the second copy
at render time. A new renderer must go through `showOnce`. After changing the
report instructions, run `yarn compare:reports` (calls OpenAI).

**PHI.** The system prompt asks the model to strip identifiers, but an
instruction inside the request cannot protect the request — the text has
already reached OpenAI by the time it is read. The actual control is `lib/phi`,
which runs in the browser:

- `lib/phi/redact.ts` de-identifies text before it crosses the network. Rules
  report spans against the original string and one pass applies them, so
  offsets stay stable and the UI can highlight exactly what was removed.
- `lib/phi/detect.ts` re-scans the result. It backs the confirm gate in the UI
  and the tripwire in `POST /api/notes/extract`, and reports categories and
  counts only — never matched text.
- Names are two-tier on purpose: anchored forms (honorific, credential, label)
  and a given-name-plus-surname pair are redacted; a lone capitalised token is
  soft-flagged for a human, because a bare-token gazetteer cannot tell
  "Parkinson" the diagnosis from "Parkinson" the patient.
- `components/prior-auth/UserRequestFields.tsx` scrubs the echoed request too;
  that card is the surface most likely to be displaying PHI at any moment.
- Display surfaces use `redactPhiForDisplay`, which also removes soft-flagged
  words that are gazetteer names or follow a first name ("Wayne Rooney") —
  on screen a false positive costs one word. Never use it on text bound for
  the model. `lib/priorAuth/redactArtifact` applies it to the request-echo
  fields of an artifact and the base rules elsewhere; the web report card,
  the PDF and the MCP result all render through it.

- `lib/phi/outgoing.ts` runs the same model-bound `redactPhi` pass over every
  typed request (PA form, chat box, pending message) in `PriorAuthView` just
  before `chat.append`; a toast reports the count removed.

This does not make the product a Business Associate.
`documents/privacy-policy.md` still disclaims that, and raw note text is never
sent. `runAgent` (web, mobile, `/api/v1/agents` and the MCP screening) and
`runChat` (`/api/v1/chat`) also run every user turn through
`redactUserMessages` server-side, before the model and, in `runAgent`, before
`chat_messages` persistence. The MCP lookup tools skip both, so
`lib/mcp/scrub.ts` runs the same rules over their text arguments
(`callStructuredTool` and `search`). It never rejects and logs counts only. All
of these passes are rule-based, not a guarantee: an unanchored name the rules
miss still goes out.

### Note ingest (`lib/phi`, `lib/noteIngest`, `app/api/notes/extract`)

A clinician attaches a clinical note from the paperclip in the chat input and
gets a screening. The whole design follows from one constraint:
`documents/privacy-policy.md` disclaims Business Associate status, so the raw
note must never cross the network.

```
 browser                                        server
 file -> extractTextFromFile   (txt/md/pdf, all lazily imported)
      -> redactPhi             (lib/phi)
      -> confirm gate          (NoteIngestDialog; the user ticks a box)
      -> POST redacted text ----> /api/notes/extract
                                    auth -> detectPhi tripwire (422)
                                    -> deterministic fields (codes/state/payer)
                                    -> llmExtractor() for the narrative
                                    -> serializeQuery()
      <- query string <--------------'
      -> chat.append -> screening runs
```

- `lib/noteIngest/codes.ts` has its own cue-gated CPT/ICD extractors. The ones
  in `commercialGuidelineTypes.ts` are tuned for a curated corpus where every
  five-digit number is a CPT code; on note prose they read `T12` (a vertebra)
  as ICD-10 T12.
- `lib/priorAuth/serializeQuery.ts` is the only place a request becomes a
  string. The form path and the note path both call it, because
  `UserRequestFields` parses that string back by regex and the two must not
  drift. The `"CPT/HCPCS : "` spacing is load-bearing.
- `.docx` and images are recognised and rejected by name; neither is
  implemented. Images need OCR, which would run in the browser and brings a
  real risk of its own: OCR errors can mangle an identifier past the point
  where a regex still matches it.

### MCP Server (`app/api/mcp` + `lib/mcp/`)

`POST /api/mcp` publishes the retrieval tools, the full screening, and key/usage
introspection to MCP clients (Claude Code, Claude Desktop, Cursor) over
`@modelcontextprotocol/server` (pinned exactly at `2.0.0`).

- `app/api/mcp/route.ts` is **transport edge only** — it runs the same
  auth → scope → plan → rate-limit → `touchApiKey` stages as
  `app/api/v1/agents/route.ts`, in the same order, then calls
  `getHandler().fetch(req, { authInfo })`. Auth sits entirely in front of the
  SDK, so every public-API contract is unchanged. Logic lives in `lib/mcp/**`
  because `jest.config.js` collects coverage from `lib/**` at 80%.
- **Tool definitions are a hand-written static registry** (`lib/mcp/tools/`),
  not `createAgentTools()`. The LangChain descriptions encode our internal
  orchestration policy and would be wrong — and leaky — published to a third
  party, and the iterated list includes `SerpAPI`, which stays unexposed.
- **Every tool implementation is lazily imported** inside its handler. Static
  imports would fire `startCmsWarmup()` and construct LLM/Supabase clients on
  every `initialize` and `tools/list`, and several modules throw at import time
  without their env vars. Only pure zod schema modules are imported statically.
  `app/api/mcp/__tests__/handler.test.ts` asserts this.
- **Scopes reuse `agents`/`chat`; there is no `mcp` scope** (see `lib/mcp/policy.ts`
  for why). A tool the caller lacks scope for is not registered at all.
- **Metering:** `mcp_tool` / `mcp_extract` / `mcp_resource`, rolled up as `mcp`
  by `getUsageSummaryByOrgId`. `run_prior_auth_screening` adds nothing —
  `runAgent` already meters `orchestrator`.
- Guideline resources (`notedoctor://guideline/{corpusId}`) are gated behind
  `MCP_EXPOSE_GUIDELINE_RESOURCES` and **off by default**.
- **OAuth (claude.ai / ChatGPT connectors).** `lib/mcp/auth.ts` branches on
  token shape: `sk_` keys go through `resolveApiAuth` unchanged; anything else
  is a Supabase OAuth 2.1 server access token, checked by
  `lib/mcp/oauth/verifyToken.ts`. The authorization server is Supabase's (beta,
  enabled per project in the dashboard; consent UI at `app/oauth/consent`,
  discovery at `app/.well-known/oauth-protected-resource`). Its tokens carry
  `aud: "authenticated"` like any session JWT, so the `client_id` claim is what
  tells them apart — a plain browser session token is refused. OAuth callers
  get `agents`+`chat`, `apiKeyId: null` (`usage_logs.api_key_id` is an FK), and
  a rate-limit bucket of `oauth:<client>:<user>`. Supabase offers DCR only (no
  CIMD) and no `iss` in the authorize response, so ChatGPT uses its per-app
  callback URL rather than the stable one. `proxy.ts` excludes `.well-known`
  and `utils/middleware.ts` allowlists `/oauth`; both are load-bearing.
- `search` / `fetch` exist for ChatGPT deep research. `fetch` on a guideline
  returns an excerpt unless `MCP_EXPOSE_GUIDELINE_RESOURCES` is on — it is as
  bulk-readable as a resource.
- **MCP Apps view.** `run_prior_auth_screening` links `ui://notedoctor/prior-auth-summary.html`
  (`lib/mcp/apps/`), which hosts with `io.modelcontextprotocol/ui` render inline
  from `structuredContent`. Source is `mcp-apps/prior-auth-summary/` (Vite +
  singlefile); `yarn build:mcp-app` (also `prebuild`) writes the checked-in
  string module `lib/mcp/apps/generated/priorAuthSummaryHtml.ts` — rebuild it
  after editing the view. Result `content[0]` stays the legacy JSON;
  `content[1]` is `renderPriorAuthMarkdown(artifact)`, the same string as the
  view's "Copy as markdown". `@modelcontextprotocol/ext-apps` is ESM-only, so
  it sits in both `transpilePackages` and jest's `transformIgnorePatterns`
  allowlist — next/jest applies each list separately.
- Client timeouts are the known sharp edge: a screening takes 45-65s, so
  document `MCP_TOOL_TIMEOUT=300000`.

`lib/mcp/__tests__/*` must carry `/** @jest-environment node */` — the default
`jsdom` environment resolves the SDK's `_shims` browser condition.

### Auth Pattern

`getUserFromRequest()` in `lib/auth` validates requests server-side:
- Web: reads Supabase session from cookies
- Mobile: reads Bearer token from `Authorization` header

All `/agents/*` and `/protected/*` routes require authentication. Terms acceptance is stored as `term_of_agreement` boolean on the `profiles` table.

### Plans and billing (`lib/billing/`)

`entitlement.ts` is the single source of truth for both "what plan is this
user on" and "which subscription do we bill" — `getActiveSubscription()` feeds
`getEntitlement()` and `reportUsage()` alike, so **metered ⇔ paid**.

- **paid**: a `subscriptions` row in `active`/`trialing`/`past_due`.
- **comp**: a `plan_overrides` row (admin-created accounts) — unlimited,
  never metered. Set it in the Supabase dashboard for new admin-created users.
- **free** — all other accounts, including canceled subscribers. Each user gets
  five queries per month for two consecutive months from account creation.
  Screenings, follow-ups, chat and MCP lookups use one shared balance.
  The UTC signup anniversary anchors each reset. Shorter months use their
  last day. The second period has no further reset.

Apply `supabase/migrations/20261222120000_two_month_free_plan.sql` before deploying
the app. It requires `20261221120000_free_query_quota.sql` and preserves all usage.
Free access ends two months after the original signup for existing accounts too.
Do not rerun the original free-tier backfill. It would grant comp
access to newer free accounts. The old quota environment variables are unused.

The service-role RPC `free_query_quota` reserves one slot per accepted request
after validation and idempotency replay checks, before starting work. Requests
that have started still count if interrupted. On first use in a period, existing
usage logs in that period count toward the cap. Reading the balance never spends
a slot. A denied query returns HTTP 402 or an MCP tool error. If the plan or
quota cannot be verified, query execution stops. Upgrades remain available.

Free signup skips Stripe: `/api/auth/free-signup` (Supabase email link,
per-IP limited) → `/auth/callback` → password form with `?welcome=1` →
`/api/auth/complete-signup` writes the profile. Upgrades go through
`upgradeCheckout.ts`, which sets `client_reference_id` so the webhook links by
user id; `/api/stripe/billing` hands free users that checkout instead of a 404.

## Environment Variables

See `.env.example` for the full contract — every variable with a one-line
purpose. Copy it to `.env.development.local` / `.env.production.local`.

The deployed source of truth is Vercel (Production / Preview / Development);
keep `.env.example` in sync when adding or removing a variable.

`EXTRACTOR_MODEL` (note -> PA fields, defaults to `gpt-4o-mini`) and
`NOTE_EXTRACT_RATE_LIMIT_PER_DAY` (defaults to 200) belong to the note-ingest
path.

Five that fail quietly and are worth knowing:
- `STRIPE_SECRET_KEY` — one key per environment, the environment decides live
  vs test. A test key in production resolves customers but never matches
  webhooks, so no subscription is ever provisioned.
- `STRIPE_METER_EVENT_NAME` — unset means requests are served and logged but
  never billed.
- `UPSTASH_REDIS_REST_URL` / `_TOKEN` — unset means the rate limiter fails
  OPEN, the API-key cache is bypassed, and `Idempotency-Key` is ignored. On the
  MCP surface it also disables the derived idempotency key, so a client that
  times out on a screening retries into a second billed run. The Medicare
  lists and title vectors are then rebuilt by every new instance instead of
  shared. Only published CMS text may go in that shared copy
  (`embedMany(…, { shared: true })`), never anything a user typed.
- `MCP_EXPOSE_GUIDELINE_RESOURCES` — `true` publishes full commercial-payer
  guideline bodies as MCP resources. Default off; reported by `/api/debug` as
  `flags.mcpGuidelineResources` (a sibling of `checks`, deliberately — a
  false-by-default flag inside `checks` would make `publicApiReady` false).
- `NEXT_PUBLIC_SITE_URL` — needed in *every* environment, not just production:
  it is the Stripe portal `return_url` and the org invite-email redirect base.

Verify a deployment with `GET /api/debug` (admin session required): it returns
per-dependency booleans plus `publicApiReady` and `stripeKeyMode`, and a
separate `flags` object for feature switches whose healthy value is `false`.

## Code Conventions

- Prettier: **defaults** — semicolons, double quotes, 2-space indent, 80-char
  line width, `trailingComma: "all"`. Two configs exist and the one that wins is
  the surprising one: `.prettierrc.json` is `{}` and takes precedence over
  `prettier.config.js` (which asks for no semicolons and single quotes and is
  never applied). Verify with `npx prettier --find-config-path <file>`.
- Client components must have `"use client"` at the top
- Path alias `@/*` maps to repo root
- New shadcn components: `npx shadcn-ui@latest add <component>`

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
