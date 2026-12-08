import { z } from "zod";

/**
 * A model picks the billing article for a request.
 *
 * Word rules could not tell a knee MRI from "Knee Orthoses" (shared body part)
 * or from "Transcranial Magnetic Stimulation" (shared word) without a growing
 * list of special cases. Choosing which of ~15 CMS titles is about the
 * requested service is a small, bounded judgement, so a cheap model makes it.
 *
 * The model answers with a candidate's NUMBER, never free text, so it cannot
 * name an article that was not offered. "None" is a first-class answer: a
 * state's contractor often publishes no article for a service, and the closest
 * wrong article is worse than no codes.
 *
 * Returns `undefined` whenever the choice cannot be trusted (disabled, timeout,
 * error, malformed or out-of-range answer); the caller then falls back to the
 * deterministic rules.
 */

export interface ArticleCandidate {
  documentId: string;
  title: string;
}

export interface ArticleChoice {
  /** null when no candidate is about the requested service */
  documentId: string | null;
  reason: string;
}

export interface ArticleRequest {
  treatment?: string;
  diagnosis?: string;
}

/** The structured-output model, injectable for tests. */
export interface SelectorModel {
  invoke(messages: Array<{ role: string; content: string }>): Promise<unknown>;
}

export const ARTICLE_SELECTOR_TIMEOUT_MS = 12_000;

const ChoiceSchema = z.object({
  choice: z
    .number()
    .int()
    .nullable()
    .describe(
      "The number of the article about the requested service, or null if none is.",
    ),
  reason: z.string().describe("One short sentence explaining the choice."),
});

export const ARTICLE_SELECTOR_SYSTEM = [
  "You choose the Medicare billing and coding article that lists the codes for a requested service.",
  "You get the requested service, the diagnosis, and numbered article titles from the patient's Medicare contractor.",
  "",
  "Pick the ONE article whose subject is the requested service itself: the procedure, test, or item being requested.",
  "- Sharing the body part is not enough. An article about a different service for the same body part does not qualify (a knee brace article is not about a knee MRI).",
  "- Different imaging studies are different services. MRI, MRA, CT, CT angiography, PET, ultrasound, and MR-guided procedures are not interchangeable.",
  "- A general article for the service type qualifies when it covers the body part requested (an MRI of the lower extremities article covers a knee MRI).",
  "- Prefer a 'Billing and Coding' article over a policy article when both are about the service.",
  "- If no article is about the requested service, answer null. null is a correct and common answer; never pick the closest article instead.",
].join("\n");

export function buildSelectorPrompt(
  candidates: readonly ArticleCandidate[],
  request: ArticleRequest,
): string {
  return [
    `Requested service: ${request.treatment?.trim() || "(not given)"}`,
    `Diagnosis: ${request.diagnosis?.trim() || "(not given)"}`,
    "",
    "Articles:",
    ...candidates.map((c, i) => `${i + 1}. ${c.title}`),
  ].join("\n");
}

async function defaultModel(): Promise<SelectorModel> {
  const { llmArticleSelector } = await import("@/lib/llm");
  return llmArticleSelector().withStructuredOutput(ChoiceSchema, {
    name: "choose_billing_article",
  }) as unknown as SelectorModel;
}

export async function selectArticleWithLlm(
  candidates: readonly ArticleCandidate[],
  request: ArticleRequest,
  opts: { model?: SelectorModel; timeoutMs?: number } = {},
): Promise<ArticleChoice | undefined> {
  if (process.env.ARTICLE_SELECTOR_MODEL === "off") return undefined;
  if (candidates.length === 0) {
    return { documentId: null, reason: "No candidate articles." };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const model = opts.model ?? (await defaultModel());
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("article selector timed out")),
        opts.timeoutMs ?? ARTICLE_SELECTOR_TIMEOUT_MS,
      );
    });
    const raw = await Promise.race([
      model.invoke([
        { role: "system", content: ARTICLE_SELECTOR_SYSTEM },
        { role: "user", content: buildSelectorPrompt(candidates, request) },
      ]),
      timeout,
    ]);

    const parsed = ChoiceSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn("[ArticleSelector] Malformed answer; using rules");
      return undefined;
    }
    const { choice, reason } = parsed.data;
    if (choice === null) return { documentId: null, reason };
    if (choice < 1 || choice > candidates.length) {
      console.warn(
        `[ArticleSelector] Answer ${choice} is not one of ${candidates.length} candidates; using rules`,
      );
      return undefined;
    }
    return { documentId: candidates[choice - 1].documentId, reason };
  } catch (err: unknown) {
    console.warn(
      `[ArticleSelector] Failed (${err instanceof Error ? err.message : String(err)}); using rules`,
    );
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
