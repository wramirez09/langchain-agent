import { type Message } from "ai";
import {
  looksLikeArtifact,
  messageText,
  parseArtifactText,
} from "@/lib/priorAuth/extractArtifact";
import { redactArtifact } from "@/lib/priorAuth/redactArtifact";

/**
 * "What the review asks for": the latest report's `summary.missingItems`,
 * counted on the Request tab beside Diagnosis ("N needed") until Diagnosis
 * answers them and the screening is re-run.
 *
 * An item is answered on its own line as `<item>: <detail>`. The status of an
 * item is read back out of the text rather than stored, so it survives tab
 * switches, saved-query restores and hand edits without any bookkeeping:
 *
 *   open     the item is not in the history yet
 *   started  the item is there but nothing follows it on its line
 *   done     the item is there with a detail after it
 *
 * Only `done` counts as addressed. Inserting the label alone must not turn the
 * status green, or a request could go back out with empty answers.
 */
export type ReviewItemState = "open" | "started" | "done";

/**
 * The missing items of the newest report in the conversation, as the report
 * card shows them: run through the same `redactArtifact` scrub, trimmed, and
 * de-duplicated case-insensitively.
 *
 * Walks back past plain-text follow-up answers to the newest message that is
 * a report, so asking a follow-up question does not take the items away. The
 * caller passes `[]` while a run is in flight; a newer report is on its way.
 */
export function latestMissingItems(messages: readonly Message[]): string[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    const text = messageText(m);
    if (!text || !looksLikeArtifact(text)) continue;
    const parsed = parseArtifactText(text);
    if (!parsed || typeof parsed !== "object") continue;
    const { artifact } = redactArtifact(parsed, { notice: false });
    return cleanItems(artifact.summary?.missingItems);
  }
  return [];
}

/** Trimmed, non-empty, case-insensitively unique strings, in order. */
export function cleanItems(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== "string") continue;
    const item = collapse(raw);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * One state per item, in the order given. Each line of the history belongs to
 * the longest item it contains, so "X-ray results, if completed: " is read as
 * the start of that item and never as a finished "X-ray results".
 */
export function reviewItemStates(
  history: string,
  items: readonly string[],
): ReviewItemState[] {
  const states: ReviewItemState[] = items.map(() => "open");
  for (const line of ownedLines(history, items)) {
    if (line.rest) states[line.owner] = "done";
    else if (states[line.owner] === "open") states[line.owner] = "started";
  }
  return states;
}

/** Items the history does not answer yet — what the "N needed" badge counts. */
export function outstandingReviewItems(
  history: string,
  items: readonly string[],
): string[] {
  const states = reviewItemStates(history, items);
  return items.filter((_, i) => states[i] !== "done");
}

interface OwnedLine {
  owner: number;
  /** whatever follows the item on its line, minus separators */
  rest: string;
}

function ownedLines(history: string, items: readonly string[]): OwnedLine[] {
  const keys = items.map((item) => collapse(item).toLowerCase());
  const out: OwnedLine[] = [];
  for (const line of history.split("\n")) {
    const norm = collapse(line).toLowerCase();
    let owner = -1;
    let at = -1;
    keys.forEach((key, i) => {
      if (!key) return;
      const found = norm.indexOf(key);
      if (found === -1) return;
      if (owner === -1 || key.length > keys[owner].length) {
        owner = i;
        at = found;
      }
    });
    if (owner !== -1) {
      const rest = norm
        .slice(at + keys[owner].length)
        .replace(LEADING_SEPARATORS, "");
      out.push({ owner, rest });
    }
  }
  return out;
}

const LEADING_SEPARATORS = /^[\s:;,.\-–—]+/;

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
