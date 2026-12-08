import { normalizeText } from "@/lib/text";

/**
 * Coarse body regions, for telling "MRI of the knee" apart from "MRI of the
 * head and neck".
 *
 * The Medicare ranker scores titles only — embedding similarity plus BM25 —
 * and imaging titles share almost every word but the body part. A knee MRI
 * request shares "magnetic resonance imaging" with the head-and-neck billing
 * article just as much as with the lower-extremity one, and nothing in the
 * title tells BM25 that "knee" lives in "lower extremity". This module does.
 *
 * Deliberately coarse: a region match or mismatch is a strong signal; finer
 * anatomy is the embedding's job.
 */
export type BodyRegion =
  | "head_neck"
  | "spine"
  | "upper_extremity"
  | "lower_extremity"
  | "thorax"
  | "breast"
  | "abdomen_pelvis";

/**
 * Phrases whose words would otherwise land in the wrong region. Checked
 * first and removed from the text, so "femoral neck fracture" is a hip and
 * never a neck, and "cervical spine" is spine while a bare "cervical" (cervix
 * or spine — ambiguous) counts as nothing.
 */
const PHRASES: Array<[RegExp, BodyRegion[]]> = [
  [/\b(femoral (neck|head)|(neck|head) of (the )?femur)\b/g, ["lower_extremity"]],
  [/\b(humeral head|head of (the )?humerus)\b/g, ["upper_extremity"]],
  [/\b(radial head|head of (the )?radius)\b/g, ["upper_extremity"]],
  [/\b(lower (extremity|extremities|limb|limbs))\b/g, ["lower_extremity"]],
  [/\b(upper (extremity|extremities|limb|limbs))\b/g, ["upper_extremity"]],
  [/\b((cervical|thoracic|lumbar) spine|back pain|low back)\b/g, ["spine"]],
  [/\b(rotator cuff)\b/g, ["upper_extremity"]],
];

const WORDS: Record<BodyRegion, string[]> = {
  head_neck: [
    "head", "brain", "skull", "cranial", "intracranial", "orbit", "orbits",
    "face", "facial", "sinus", "sinuses", "neck", "pituitary",
  ],
  spine: [
    "spine", "spinal", "lumbar", "lumbosacral", "sacral", "sacrum",
    "vertebra", "vertebrae", "vertebral", "intervertebral", "sciatica",
    "radiculopathy",
  ],
  upper_extremity: [
    "shoulder", "shoulders", "elbow", "elbows", "wrist", "wrists", "hand",
    "hands", "finger", "fingers", "arm", "arms", "forearm", "humerus",
  ],
  lower_extremity: [
    "knee", "knees", "ankle", "ankles", "foot", "feet", "hip", "hips", "leg",
    "legs", "thigh", "femur", "tibia", "tibial", "fibula", "patella",
    "patellar", "meniscus", "meniscal", "toe", "toes", "heel",
  ],
  thorax: ["chest", "thorax", "thoracic", "lung", "lungs", "pulmonary", "cardiac", "heart"],
  breast: ["breast", "breasts", "mammogram", "mammography"],
  abdomen_pelvis: [
    "abdomen", "abdominal", "pelvis", "pelvic", "liver", "hepatic", "kidney",
    "kidneys", "renal", "bladder", "prostate", "bowel", "colon",
  ],
};

/** A bare "extremity" (e.g. "Extremity Imaging") could be either limb. */
const EITHER_LIMB = new Set(["extremity", "extremities", "limb", "limbs"]);

const WORD_TO_REGION = new Map<string, BodyRegion>();
for (const [region, words] of Object.entries(WORDS) as [BodyRegion, string[]][]) {
  for (const w of words) WORD_TO_REGION.set(w, region);
}

/** True for a single lowercase word that names a body part or limb. */
export function isAnatomyWord(word: string): boolean {
  return WORD_TO_REGION.has(word) || EITHER_LIMB.has(word);
}

export function bodyRegions(text: string | undefined): Set<BodyRegion> {
  const regions = new Set<BodyRegion>();
  let s = ` ${normalizeText(text ?? "")} `;
  for (const [re, found] of PHRASES) {
    if (re.test(s)) {
      found.forEach((r) => regions.add(r));
      re.lastIndex = 0;
      s = s.replace(re, " ");
    }
  }
  for (const word of s.split(/\s+/)) {
    const region = WORD_TO_REGION.get(word);
    if (region) regions.add(region);
    else if (EITHER_LIMB.has(word)) {
      regions.add("upper_extremity");
      regions.add("lower_extremity");
    }
  }
  return regions;
}

export type RegionFit = "match" | "mismatch" | "unknown";

/**
 * "unknown" when either side names no region — a generic title ("Magnetic
 * Resonance Angiography") or a request with no body part says nothing either
 * way and must not be penalised.
 */
export function regionFit(
  request: Set<BodyRegion>,
  title: Set<BodyRegion>,
): RegionFit {
  if (request.size === 0 || title.size === 0) return "unknown";
  for (const r of request) if (title.has(r)) return "match";
  return "mismatch";
}
