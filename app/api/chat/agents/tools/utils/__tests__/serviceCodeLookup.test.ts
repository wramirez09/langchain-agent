jest.mock("@/data/cptDescriptors.json", () => ({
  release: "RVU27A",
  codes: [
    ["27369", "Njx cntrst kne arthg/ct/mri", "A"],
    ["70551", "Mri brain stem w/o dye", "A"],
    ["73221", "Mri joint upr extrem w/o dye", "A"],
    ["73721", "Mri jnt of lwr extre w/o dye", "A"],
    ["73722", "Mri joint of lwr extr w/dye", "A"],
    ["73723", "Mri joint lwr extr w/o&w/dye", "A"],
    ["97161", "Pt eval low complex 20 min", "A"],
    ["97810", "Acup 1/> wo estim 1st 15 min", "A"],
    ["A7030", "Cpap full face mask", "X"],
    ["94660", "Cpap initiation&mgmt", "A"],
    ["45378", "Diagnostic colonoscopy", "A"],
    ["44388", "Colonoscopy thru stoma spx", "C"],
  ],
}));

import codesFile from "@/data/cptDescriptors.json";
import {
  buildServiceCodePrompt,
  lookupServiceCodes,
  matchWeight,
  resetServiceCodeLookup,
  selectServiceCodes,
  serviceCandidates,
  words,
  type DescriptorRow,
} from "../serviceCodeLookup";

const codes = (codesFile as unknown as { codes: DescriptorRow[] }).codes;
const model = (answer: unknown) => ({
  invoke: jest.fn().mockResolvedValue(answer),
});
const codesOf = (treatment: string) =>
  serviceCandidates(codes, treatment).map((c) => c.code);

describe("words", () => {
  it("expands descriptor abbreviations and modalities", () => {
    expect(words("Mri jnt of lwr extre w/o dye")).toEqual([
      "mri",
      "joint",
      "of",
      "lower",
      "extremity",
      "without",
      "dye",
    ]);
    expect(words("Magnetic resonance imaging of the knee")).toContain("mri");
    expect(words("X-ray exam knee")).toContain("xray");
  });

  it('reads "Pt eval" as physical therapy, not a patient', () => {
    expect(words("Pt eval low complex").join(" ")).toContain(
      "physical therapy evaluation",
    );
    expect(words("Ot re-eval").join(" ")).toContain(
      "occupational therapy reevaluation",
    );
    expect(words("Psytx w pt 30 minutes")).toContain("pt");
  });
});

describe("matchWeight", () => {
  it.each([
    ["knee", "knee", 3],
    ["arthroscopy", "arthro", 2],
    ["lumbar", "lmbr", 1],
    ["mri", "mra", 0],
    ["lumbar", "ab", 0],
    ["cervical", "lmbr", 0],
  ])("%s vs %s = %d", (r, d, w) => {
    expect(matchWeight(r, d)).toBe(w);
  });
});

describe("serviceCandidates", () => {
  it("keeps same-modality codes for the body region and drops other regions", () => {
    const got = codesOf("Magnetic Resonance Imaging (MRI) of the knee");
    expect(got).toEqual(expect.arrayContaining(["73721", "73722", "73723"]));
    expect(got).not.toContain("70551"); // brain
    expect(got).not.toContain("73221"); // upper extremity
    expect(got).not.toContain("97161"); // no MRI
  });

  it("ranks a rare decisive word above a common one", () => {
    expect(codesOf("CPAP device")[0]).toBe("94660");
  });

  it("puts the plainer descriptor first on a tie", () => {
    expect(codesOf("Colonoscopy")).toEqual(["45378", "44388"]);
  });

  it("finds abbreviated services", () => {
    expect(codesOf("Acupuncture")).toEqual(["97810"]);
    expect(codesOf("Physical therapy evaluation")).toContain("97161");
  });

  it("returns nothing when the request names no procedure", () => {
    expect(codesOf("knee")).toEqual([]);
    expect(codesOf("")).toEqual([]);
    expect(serviceCandidates(codes, undefined)).toEqual([]);
  });

  it("honors the limit", () => {
    expect(serviceCandidates(codes, "MRI knee", 2)).toHaveLength(2);
  });
});

describe("selectServiceCodes", () => {
  const candidates = serviceCandidates(codes, "MRI of the knee");
  const request = { treatment: "MRI of the knee", diagnosis: "knee pain" };
  const n = (code: string) => candidates.findIndex((c) => c.code === code) + 1;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    delete process.env.ARTICLE_SELECTOR_MODEL;
  });

  it("maps the chosen numbers to codes, deduplicated", async () => {
    const m = model({
      choices: [n("73721"), n("73722"), n("73721")],
      reason: "knee MRI",
    });
    expect(await selectServiceCodes(candidates, request, { model: m })).toEqual(
      {
        codes: ["73721", "73722"],
        reason: "knee MRI",
      },
    );
    const [system, user] = m.invoke.mock.calls[0][0];
    expect(system.content).toMatch(/never pick the closest code/);
    expect(user.content).toBe(buildServiceCodePrompt(candidates, request));
  });

  it('accepts an empty answer as "none"', async () => {
    expect(
      await selectServiceCodes(candidates, request, {
        model: model({ choices: [], reason: "no" }),
      }),
    ).toEqual({
      codes: [],
      reason: "no",
    });
  });

  it("distrusts out-of-range, malformed, failing, slow, or disabled selectors", async () => {
    expect(
      await selectServiceCodes(candidates, request, {
        model: model({ choices: [99], reason: "" }),
      }),
    ).toBeUndefined();
    expect(
      await selectServiceCodes(candidates, request, {
        model: model({ pick: 1 }),
      }),
    ).toBeUndefined();
    const failing = { invoke: jest.fn().mockRejectedValue(new Error("boom")) };
    expect(
      await selectServiceCodes(candidates, request, { model: failing }),
    ).toBeUndefined();
    const slow = { invoke: () => new Promise(() => {}) };
    expect(
      await selectServiceCodes(candidates, request, {
        model: slow,
        timeoutMs: 5,
      }),
    ).toBeUndefined();
    process.env.ARTICLE_SELECTOR_MODEL = "off";
    expect(
      await selectServiceCodes(candidates, request, {
        model: model({ choices: [1], reason: "" }),
      }),
    ).toBeUndefined();
  });

  it("needs no model when there are no candidates", async () => {
    expect(await selectServiceCodes([], request)).toEqual({
      codes: [],
      reason: "No candidate codes.",
    });
  });

  it("caps the pick", async () => {
    const many = serviceCandidates(codes, "MRI", 30);
    const m = model({ choices: many.map((_, i) => i + 1), reason: "" });
    expect(
      (await selectServiceCodes(many, request, { model: m }))!.codes,
    ).toHaveLength(Math.min(6, many.length));
  });
});

describe("lookupServiceCodes", () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    resetServiceCodeLookup();
    log = jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  it("returns the chosen codes labelled as fee-schedule codes", async () => {
    const candidates = serviceCandidates(codes, "MRI of the knee");
    const pick = candidates.findIndex((c) => c.code === "73721") + 1;
    const r = await lookupServiceCodes(
      { treatment: "MRI of the knee", diagnosis: "knee pain" },
      { model: model({ choices: [pick], reason: "joint MRI" }) },
    );
    expect(r).toEqual({
      documentType: "fee-schedule",
      source: "CMS Physician Fee Schedule RVU27A",
      title: "CPT/HCPCS codes for MRI of the knee",
      cptCodes: [
        {
          code: "73721",
          description: "Mri jnt of lwr extre w/o dye",
          context:
            "CMS Physician Fee Schedule RVU27A code set, not a coverage policy",
        },
      ],
      icd10Codes: [],
      note: expect.stringMatching(/do not show coverage/),
      selectionReason: "joint MRI",
    });
  });

  it("flags codes Medicare does not pay under the fee schedule", async () => {
    const r = await lookupServiceCodes(
      { treatment: "CPAP mask" },
      {
        model: model({
          choices: [
            serviceCandidates(codes, "CPAP mask").findIndex(
              (c) => c.code === "A7030",
            ) + 1,
          ],
          reason: "",
        }),
      },
    );
    expect(r!.cptCodes[0].context).toMatch(/status X/);
    expect(r!.selectionReason).toBeUndefined();
    expect(r!.title).toBe("CPT/HCPCS codes for CPAP mask");
  });

  it("returns null when nothing matches or the selector declines", async () => {
    expect(await lookupServiceCodes({ treatment: "knee" })).toBeNull();
    expect(
      await lookupServiceCodes(
        { treatment: "MRI knee" },
        { model: model({ choices: [], reason: "none" }) },
      ),
    ).toBeNull();
    expect(
      await lookupServiceCodes(
        { treatment: "MRI knee" },
        { model: model({ bad: true }) },
      ),
    ).toBeNull();
  });
});
