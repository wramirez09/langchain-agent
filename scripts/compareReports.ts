/*
 * Compare reports written with REPORT_WRITE_ONCE on and off.
 *
 * For each made-up request below:
 *
 *   1. research it once and write the report with the old instructions
 *   2. write it again from the SAME retrieved policies, old instructions
 *   3. write it again from the same policies, new instructions
 *
 * 1 against 2 shows how much the model varies with nothing changed. 1 against 3
 * is only a concern where it differs more than that. Reusing one set of
 * retrieved policies keeps a different search result from looking like a
 * difference in the writing.
 *
 * Calls OpenAI three times or more per request with the configured agent model,
 * and reads the policy sources the app reads. Writes no chat, usage or billing
 * record. The full reports go to compare-reports.json for reading side by side.
 *
 * Run: yarn compare:reports          every request
 *      yarn compare:reports knee     only requests whose name contains "knee"
 */
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.development.local" });
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { writeFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";

import type { PartialPriorAuthArtifact } from "../lib/priorAuth/artifactSchema";
import type { ReportDiff } from "../lib/priorAuth/diffReports";
import type { FillStats } from "../lib/priorAuth/writeOnce";
import type { QueryFields } from "../lib/priorAuth/serializeQuery";

// ts-node does not read tsconfig `paths`, and the handlers import through "@/".
const root = path.resolve(__dirname, "..");
const loader = Module as unknown as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request, ...rest) {
  const target = request.startsWith("@/")
    ? path.join(root, request.slice(2))
    : request;
  return resolve.call(this, target, ...rest);
};

const OUT_FILE = "compare-reports.json";
const AT_ONCE = 3;

/** Invented requests. Never put a real patient's note here. */
const CASES: Record<string, Partial<QueryFields>> = {
  "medicare knee MRI": {
    guidelines: "Medicare",
    state: "Illinois",
    treatment: "MRI of the right knee without contrast",
    diagnosis: "Right knee pain, suspected meniscal tear",
    patientHistory:
      "Knee pain for 8 weeks after a twisting injury. Locking twice a week. 6 weeks of physical therapy and naproxen without relief. X-ray normal.",
  },
  "medicare acupuncture": {
    guidelines: "Medicare",
    state: "California",
    treatment: "Acupuncture for low back pain",
    diagnosis: "Chronic low back pain",
    patientHistory:
      "Low back pain for 5 months, no surgery, no cancer or infection. Ibuprofen and home exercise tried.",
  },
  "medicare knee replacement": {
    guidelines: "Medicare",
    state: "Texas",
    treatment: "Total knee arthroplasty",
    diagnosis: "Primary osteoarthritis of the left knee",
    patientHistory:
      "Pain with every step for 2 years. Bone-on-bone on X-ray. Two steroid injections and 12 weeks of physical therapy failed. BMI 31.",
  },
  "medicare glucose monitor": {
    guidelines: "Medicare",
    state: "Florida",
    treatment: "Continuous glucose monitor",
    cptCodes: "E2103",
    diagnosis: "Type 2 diabetes on insulin",
    patientHistory:
      "Basal insulin nightly. Two readings below 54 mg/dL last month. Visit with the prescriber 3 weeks ago.",
  },
  "medicare lumbar injection": {
    guidelines: "Medicare",
    state: "New York",
    treatment: "Lumbar epidural steroid injection",
    diagnosis: "Lumbar radiculopathy",
    patientHistory:
      "Leg pain 7/10 for 10 weeks. Disc herniation at L4-L5 on MRI. 6 weeks of physical therapy did not help.",
  },
  "commercial cervical laminectomy": {
    guidelines: "Commercial",
    treatment: "Cervical laminectomy C3 to C5",
    diagnosis: "Cervical spinal stenosis with myelopathy",
    patientHistory:
      "Hand clumsiness and gait imbalance for 4 months. MRI shows cord compression at C3-C5.",
  },
  "commercial lumbar MRI": {
    guidelines: "Commercial",
    treatment: "MRI of the lumbar spine without contrast",
    diagnosis: "Low back pain with left leg numbness",
    patientHistory:
      "Symptoms for 3 weeks. No red flags. No treatment tried yet.",
  },
  "commercial calcium scoring": {
    guidelines: "Commercial",
    treatment: "Coronary artery calcium scoring CT",
    diagnosis: "Hyperlipidemia, intermediate cardiovascular risk",
    patientHistory:
      "Age 54, LDL 142 mg/dL, 10-year ASCVD risk 9%. No symptoms.",
  },
};

interface Written {
  report: PartialPriorAuthArtifact;
  /** first to last piece of the answer */
  seconds: number;
  characters: number;
  outputTokens: number;
  valid: boolean;
  fill: FillStats;
}

async function main() {
  // Loaded here because they read the environment and resolve "@/" on import.
  const { createReactAgent } = await import("@langchain/langgraph/prebuilt");
  const { HumanMessage, SystemMessage } =
    await import("@langchain/core/messages");
  const { createAgentTools } = await import("../lib/handlers/runAgent");
  const { llmAgent } = await import("../lib/llm");
  const { buildAgentSystemContent } =
    await import("../app/api/chat/agents/agentPrompt");
  const { priorAuthArtifactSchema } =
    await import("../lib/priorAuth/artifactSchema");
  const { collectToolMessages } =
    await import("../lib/priorAuth/backfillCodes");
  const { diffReports } = await import("../lib/priorAuth/diffReports");
  const { parsePartialJson } = await import("../lib/priorAuth/partialJson");
  const { serializeQuery } = await import("../lib/priorAuth/serializeQuery");
  const { fillRepeats } = await import("../lib/priorAuth/writeOnce");

  type Messages = InstanceType<typeof HumanMessage>[];

  /** Run the agent from `messages` until it has written a report. */
  async function write(messages: Messages, writeOnce: boolean) {
    const agent = createReactAgent({
      llm: llmAgent(),
      tools: createAgentTools(),
      messageModifier: new SystemMessage(buildAgentSystemContent(writeOnce)),
    });
    let message: string | undefined;
    let first = 0;
    let last = 0;
    let all: Messages = messages;
    const stream = await agent.stream(
      { messages },
      { recursionLimit: 50, streamMode: ["messages", "values"] },
    );
    for await (const [mode, data] of stream as AsyncIterable<
      [string, unknown]
    >) {
      if (mode === "values") {
        all = (data as { messages: Messages }).messages;
        continue;
      }
      const [chunk] = data as [
        { getType(): string; id?: string; content: unknown },
      ];
      if (chunk.getType() !== "ai" || !chunk.content?.toString()) continue;
      last = Date.now();
      // Time the report itself, not a remark made before a tool call.
      if (!first || chunk.id !== message) first = last;
      message = chunk.id;
    }

    const answer = all[all.length - 1];
    const text = String(answer.content);
    const parsed = parsePartialJson<PartialPriorAuthArtifact>(text);
    if (!parsed?.requestOverview) {
      throw new Error(`no report came back: ${text.slice(0, 200)}`);
    }
    const { artifact, stats } = fillRepeats(parsed, collectToolMessages(all));
    const written: Written = {
      report: artifact,
      seconds: (last - first) / 1000,
      characters: text.length,
      outputTokens:
        (answer as { usage_metadata?: { output_tokens?: number } })
          .usage_metadata?.output_tokens ?? 0,
      valid: priorAuthArtifactSchema.safeParse(artifact).success,
      fill: stats,
    };
    return { written, transcript: all.slice(0, -1) };
  }

  const only = process.argv[2]?.toLowerCase() ?? "";
  const names = Object.keys(CASES).filter((n) =>
    n.toLowerCase().includes(only),
  );
  if (names.length === 0) throw new Error(`No request matches "${only}"`);
  console.log(
    `Comparing ${names.length} requests. This takes a few minutes.\n`,
  );

  type Row = {
    name: string;
    old: Written;
    oldAgain: Written;
    new: Written;
    usual: ReportDiff;
    change: ReportDiff;
  };
  const rows: Row[] = [];
  const failed: string[] = [];

  const queue = [...names];
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      try {
        const ask = [new HumanMessage(serializeQuery(CASES[name]))];
        const { written: old, transcript } = await write(ask, false);
        const again = (await write(transcript, false)).written;
        const next = (await write(transcript, true)).written;
        rows.push({
          name,
          old,
          oldAgain: again,
          new: next,
          usual: diffReports(old.report, again.report),
          change: diffReports(old.report, next.report),
        });
        console.log(`  done: ${name}`);
      } catch (e) {
        failed.push(name);
        console.error(`  FAILED: ${name}: ${(e as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));

  writeFileSync(OUT_FILE, JSON.stringify({ rows, failed }, null, 2));

  const describe = (d: ReportDiff) =>
    [
      `decision ${d.determination ? d.determination.join(" -> ") : "same"}`,
      `prior auth ${d.priorAuthRequired ? d.priorAuthRequired.join(" -> ") : "same"}`,
      `codes -${d.codesLost.length} +${d.codesGained.length}`,
      `criteria -${d.criteriaLost.length} +${d.criteriaGained.length}`,
      `figures -${d.numbersLost.length}`,
      `statuses ${d.statusChanged.length}`,
    ].join(", ");

  for (const r of rows) {
    console.log(`\n${r.name}`);
    console.log(`  old against old: ${describe(r.usual)}`);
    console.log(`  old against new: ${describe(r.change)}`);
    for (const c of r.change.codesLost) console.log(`    code lost: ${c}`);
    for (const c of r.change.criteriaLost) {
      console.log(`    criterion lost: ${c.slice(0, 160)}`);
    }
    const oldSeconds = (r.old.seconds + r.oldAgain.seconds) / 2;
    console.log(
      `  writing: ${oldSeconds.toFixed(1)}s -> ${r.new.seconds.toFixed(1)}s, ` +
        `${r.old.outputTokens} -> ${r.new.outputTokens} tokens` +
        (r.new.valid ? "" : ", NEW REPORT IS NOT VALID"),
    );
    const { unresolvedCodes, unresolvedRefs, doubtfulRefs } = r.new.fill;
    if (unresolvedCodes || unresolvedRefs || doubtfulRefs) {
      console.log(
        `  CHECK: ${unresolvedCodes} codes and ${unresolvedRefs} criteria could not be filled in, ${doubtfulRefs} look mismatched`,
      );
    }
  }

  const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
  const per = (n: number) => (n / Math.max(rows.length, 1)).toFixed(1);
  const totals = (key: "usual" | "change") =>
    `decisions changed ${sum((r) => (r[key].determination ? 1 : 0))}, ` +
    `prior auth changed ${sum((r) => (r[key].priorAuthRequired ? 1 : 0))}, ` +
    `codes lost ${sum((r) => r[key].codesLost.length)}, ` +
    `criteria lost ${sum((r) => r[key].criteriaLost.length)}, ` +
    `figures lost ${sum((r) => r[key].numbersLost.length)}`;

  console.log(`\n${rows.length} compared, ${failed.length} failed`);
  console.log(`  old against old: ${totals("usual")}`);
  console.log(`  old against new: ${totals("change")}`);
  console.log(
    `  average writing time: ${per(sum((r) => (r.old.seconds + r.oldAgain.seconds) / 2))}s -> ${per(sum((r) => r.new.seconds))}s`,
  );
  console.log(`\nFull reports: ${OUT_FILE}`);

  // Only what is wrong whatever the model's usual variation is.
  const broken = rows.some(
    (r) =>
      !r.new.valid || r.new.fill.unresolvedRefs || r.new.fill.unresolvedCodes,
  );
  // Explicit exit: the shared Redis client keeps the process open.
  process.exit(broken || failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
