/**
 * Does typed chat text ask to be walked through a new request ("start a new
 * request", "help me fill out a prior auth", "guide me")? Kept narrow: a
 * question about prior auth must still reach the assistant.
 */
export function wantsGuidedRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 120) return false;
  if (/^(guide me|walk me through( it)?|step by step)[.!]?$/.test(t)) return true;
  return (
    /\b(start|begin|create|new|open|fill( out| in)?|make|submit|build|guide me|walk me)\b/.test(t) &&
    /\b(request|prior[- ]?auth(orization)?|pa|authorization|form)\b/.test(t) &&
    !/\?\s*$/.test(t.replace(/^(can you|could you|will you)\b.*/, ""))
  );
}
