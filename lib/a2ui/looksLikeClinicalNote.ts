/**
 * Decide whether text typed into the chat is a clinical note to turn into a
 * request form, or a question for the assistant.
 *
 * A wrong "note" costs an extraction call, and the caller falls back to
 * sending the text as a chat message when nothing could be extracted, so this
 * leans toward notes for long, structured text and toward questions for short
 * or interrogative text.
 */

const CLINICAL_CUES = [
  /\b(?:hpi|history of present illness|chief complaint|cc:|assessment|plan|a\/p|impression|exam|physical exam|ros)\b/i,
  /\b(?:pt|patient)\b.{0,40}\b(?:presents|reports|complains|c\/o|denies|with)\b/i,
  /\b(?:y\/o|yo|year[- ]old)\b/i,
  /\b(?:hx|h\/o|pmh|psh|meds|medications|allergies|failed|tried|weeks? of|months? of)\b/i,
  /\b(?:cpt|hcpcs|icd-?10)\b/i,
  /\b\d{5}\b/, // a CPT-shaped code
  /\b[A-TV-Z]\d{2}(?:\.\d{1,4})?\b/, // an ICD-10-shaped code
  /\b(?:mri|ct|x-?ray|pt\b|physical therapy|injection|arthroscopy|replacement|surgery)\b/i,
];

export function looksLikeClinicalNote(text: string): boolean {
  const t = text.trim();
  if (t.length < 120) return false;

  const cues = CLINICAL_CUES.filter((re) => re.test(t)).length;
  const lines = t.split(/\n/).filter((l) => l.trim()).length;
  const isQuestion = /\?\s*$/.test(t) && lines <= 2;

  if (isQuestion && t.length < 400) return false;
  if (lines >= 3 && cues >= 2) return true;
  return cues >= 3;
}
