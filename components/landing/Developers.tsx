import Link from "next/link";
import { cn } from "@/utils/cn";
import { LINKS, Pill, accent, border, linkFocus, mono, muted } from "./shared";

const CLIENTS = ["Claude Code", "Claude Desktop", "Cursor", "any MCP client"];

const docLink = cn(
  "rounded-sm py-1.5 text-[15px] font-semibold no-underline hover:underline",
  accent,
  linkFocus,
);

export function Developers() {
  return (
    <section
      id="developers"
      className="relative scroll-mt-[88px] overflow-hidden px-6 py-24"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 left-[10%] h-[420px] w-[700px] bg-[radial-gradient(ellipse_at_50%_50%,var(--nd-glow)_0%,transparent_70%)]"
      />
      <div className="relative mx-auto grid max-w-[1100px] grid-cols-1 items-center gap-14 lg:grid-cols-2">
        <div className="min-w-0">
          <Pill>API &amp; MCP</Pill>
          <h2 className="mb-3.5 mt-[18px] text-[clamp(26px,3.4vw,38px)] font-extrabold leading-[1.12] tracking-[-0.03em]">
            The Screening Engine,{" "}
            <span className="nd-grad-text">Wherever You Work.</span>
          </h2>
          <p
            className={cn("m-0 max-w-[520px] text-base leading-[1.65]", muted)}
          >
            Call it from your EHR or internal tools with the REST API, or
            connect the MCP server once and ask coverage questions from your AI
            assistant. Every plan includes access, and the free plan draws on
            its monthly allowance.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {CLIENTS.map((c) => (
              <span
                key={c}
                className={cn(
                  "rounded-full border bg-[var(--nd-card)] px-3 py-1.5 text-[12.5px]",
                  border,
                  muted,
                )}
              >
                {c}
              </span>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-x-7 gap-y-2">
            <Link href={LINKS.apiDocs} className={docLink}>
              Read the API docs →
            </Link>
            <a href={LINKS.mcpGuide} className={docLink}>
              How to connect MCP →
            </a>
          </div>
        </div>

        <figure
          aria-label="Connecting the NoteDoctor.AI MCP server in Claude Code"
          className="m-0 min-w-0 overflow-hidden rounded-xl border border-[rgba(255,255,255,0.08)] bg-[#0b0f19] text-[#f0f4ff] [box-shadow:0_24px_60px_-30px_rgba(0,0,0,0.7)]"
        >
          <div className="flex items-center gap-2 border-b border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.03)] px-3.5 py-2.5">
            <span
              className={cn(
                "rounded-md bg-[rgba(255,255,255,0.08)] px-2.5 py-1 text-[11.5px] text-[#f0f4ff]",
                mono,
              )}
            >
              claude code
            </span>
          </div>
          {/* Same snippet as notedoctor.ai. */}
          <pre
            tabIndex={0}
            className={cn(
              "m-0 overflow-x-auto p-[18px] text-[12.5px] leading-[1.75] tracking-[-0.01em] text-[#f0f4ff]",
              mono,
            )}
          >
            <span className="text-[#8b98ad]">
              # Connect once — remote server, nothing to install
            </span>
            {"\n"}claude mcp add --transport http{" "}
            <span className="text-[#60a5fa]">notedoctor</span> \{"\n"}
            {"  "}https://app.notedoctor.ai/api/mcp \{"\n"}
            {"  "}--header{" "}
            <span className="text-[#4ade80]">
              &quot;Authorization: Bearer $ND_API_KEY&quot;
            </span>
            {"\n\n"}
            <span className="text-[rgba(240,244,255,0.6)]">&gt;</span> Does BCBS
            TX require prior auth for a lumbar MRI{"\n"}
            {"  "}after 6 weeks of failed conservative therapy?{"\n\n"}
            <span className="text-[#8b98ad]">
              # =&gt; determination · criteria · codes · documentation
            </span>
          </pre>
        </figure>
      </div>
    </section>
  );
}
