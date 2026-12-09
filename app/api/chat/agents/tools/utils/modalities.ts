/**
 * Imaging modalities, rewritten to one token each BEFORE tokenizing, so "MRI
 * knee" meets "Magnetic Resonance Imaging" and the spelled-out words never
 * match on their own. Without the rewrite "magnetic" alone tied a knee MRI to
 * "Transcranial Magnetic Stimulation". Order matters: the more specific forms
 * come first. MR-guided procedures are not imaging studies ("MRgFUS" is a
 * focused-ultrasound ablation), and MRA is a different study from MRI.
 */
export const MODALITIES: Array<[RegExp, string]> = [
  [
    /\b(magnetic resonance|mr|mri)[\s-]*(image[\s-]*)?guided\b|\bmrgfus\b/g,
    " mrguided ",
  ],
  [/\bmagnetic resonance angiograph(y|ic)\b|\bmra\b/g, " mra "],
  [/\bmagnetic resonance( imaging| image)?\b|\bmri\b/g, " mri "],
  [/\bcomputed tomography angiograph(y|ic)\b|\bcta\b/g, " cta "],
  [/\bcomputed tomography\b|\bct\b/g, " ctscan "],
  [/\bpositron emission tomography\b|\bpet\b/g, " petscan "],
];

/** The tokens MODALITIES produces. */
export const MODALITY_TOKENS = new Set(MODALITIES.map(([, t]) => t.trim()));

/** Lowercases and rewrites each imaging modality to its single token. */
export function normalizeModalities(text: string | undefined): string {
  let s = ` ${(text ?? "").toLowerCase()} `;
  for (const [re, token] of MODALITIES) s = s.replace(re, token);
  return s;
}
