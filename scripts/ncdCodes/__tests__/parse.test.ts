/** @jest-environment node */
import { strToU8, zipSync } from "fflate";
import {
  crFromText,
  decodeXml,
  newestPerNcd,
  normalizeIcd10,
  parseCrZip,
  parseNcdWorkbook,
  readXlsx,
  zipLinksFromPdfText,
  type NcdEntry,
} from "../parse";

type Rows = (string | number)[][];

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A minimal .xlsx: strings go through sharedStrings, numbers stay inline. */
function xlsx(sheets: Record<string, Rows>): Uint8Array {
  const shared: string[] = [];
  const files: Record<string, Uint8Array> = {};
  const names = Object.keys(sheets);
  names.forEach((name, i) => {
    const rows = sheets[name]
      .map((row, r) => {
        const cells = row
          .map((v, c) => {
            if (v === "") return "";
            const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
            if (typeof v === "number") return `<c r="${ref}"><v>${v}</v></c>`;
            shared.push(v);
            return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
          })
          .join("");
        return `<row r="${r + 1}">${cells}</row>`;
      })
      .join("");
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    );
  });
  files["xl/workbook.xml"] = strToU8(
    `<workbook><sheets>${names
      .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `<Relationships>${names
      .map((_, i) =>
        i === 0
          ? `<Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/>`
          : `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join("")}</Relationships>`,
  );
  files["xl/sharedStrings.xml"] = strToU8(
    `<sst>${shared.map((s) => `<si><r><t xml:space="preserve">${esc(s)}</t></r></si>`).join("")}</sst>`,
  );
  return zipSync(files);
}

const header = (ncd: string, title: string): Rows => [
  ["NCD:", ncd],
  ["NCD Title:", title],
  ["IOM:", "https://www.cms.gov/manual.pdf"],
  ["MCD:", "http://www.cms.gov/mcd/ncd-details.aspx?NCDId=129&ncdver=1&DocID=250.4"],
];

const actinic = () =>
  xlsx({
    "CPT HCPCS": [
      ...header("250.4", "Treatment of Actinic Keratosis"),
      ["CPT/HCPCS", "CPT/HCPCS Description"],
      ["11300", "Shaving of epidermal lesion"],
      [17000, "Destruction premalignant lesion"],
    ],
    "ICD Diagnosis": [
      ...header(" 250.4", "Treatment of Actinic Keratosis"),
      ["", "CMS reserves the right to add or remove codes associated with its NCDs"],
      ["ICD-10 CM", "ICD-10 DX Description"],
      ["L570", "Actinic keratosis"],
      ["Non-covered"],
      ["L57.1", "Actinic reticuloid & more"],
    ],
    "ICD Procedures": [
      ...header("250.4", "Treatment of Actinic Keratosis"),
      ["ICD-10 PCS", "ICD-10 PCS Description"],
      ["3E00XTZ", "Introduction of Destructive Agent"],
    ],
    " Rule Description": [
      ["NCD:", "250.4 (CR7818, CR14356)"],
      ["NCD Title:", "Treatment of Actinic Keratosis (CR7818, CR14356)"],
      ["Part A", "Rule Description Part A", "Proposed HCPCS/CPT Part A", "TOB"],
      ["Part A", "Pay for destruction", "17000 17003-17004 G0123", "11X"],
      ["Revision History", "CR9252: Delete expired CPT 19102"],
      ["", "", "19102"],
    ],
  });

describe("readXlsx", () => {
  it("reads shared strings, inline numbers, and both rels target forms", () => {
    const sheets = readXlsx(actinic());
    expect(sheets.map((s) => s.name)).toEqual([
      "CPT HCPCS",
      "ICD Diagnosis",
      "ICD Procedures",
      " Rule Description",
    ]);
    expect(sheets[0].rows[0]).toEqual(["NCD:", "250.4"]);
    expect(sheets[0].rows[6]).toEqual(["17000", "Destruction premalignant lesion"]);
  });

  it("reads inline strings and leaves gaps for skipped columns", () => {
    const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="C1"><v>3</v></c><c r="D1"/></row></sheetData></worksheet>`;
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(`<workbook><sheet name="S" r:id="r1"/><sheet name="Gone" r:id="r9"/></workbook>`),
      "xl/_rels/workbook.xml.rels": strToU8(`<Relationship Id="r1" Target="worksheets/s.xml"/>`),
      "xl/worksheets/s.xml": strToU8(sheet),
    });
    expect(readXlsx(bytes)).toEqual([{ name: "S", rows: [["a", "", "3", ""]] }]);
  });
});

describe("parseNcdWorkbook", () => {
  it("reads the NCD, title, internal id, CPT tab, rule column, and dx groups", () => {
    const [e] = parseNcdWorkbook(readXlsx(actinic()), "CR14356");
    expect(e.ncd).toBe("250.4");
    expect(e.title).toBe("Treatment of Actinic Keratosis");
    expect(e.ncdId).toBe(129);
    expect(e.sourceCr).toBe("CR14356");
    // Tab codes keep their descriptions; the rule column adds G0123 and the
    // 17003-17004 range; revision history (19102) is ignored.
    expect(e.cpt).toEqual([
      { code: "11300", description: "Shaving of epidermal lesion" },
      { code: "17000", description: "Destruction premalignant lesion" },
      { code: "17003", description: "" },
      { code: "17004", description: "" },
      { code: "G0123", description: "" },
    ]);
    expect(e.icd10).toEqual([
      { code: "L57.0", description: "Actinic keratosis" },
      { code: "L57.1", description: "Actinic reticuloid & more", group: "Non-covered" },
    ]);
  });

  it("accepts labels without a colon and splits a multi-NCD workbook", () => {
    const sheets = readXlsx(
      xlsx({
        "ICD-10 CM Codes": [
          ["NCD", "80.2 Photodynamic Therapy"],
          ["NCD", "80.3.1 Verteporfin"],
          ["MCD", "x?NCDId=5"],
          ["ICD-10 CM", "ICD-10 CM Description"],
          ["H35.32", "Exudative AMD"],
        ],
        "Rule Description": [
          ["Part B", "Rule", "Proposed HCPCS/CPT Part B"],
          ["Part B", "Pay", "67221, J3396"],
        ],
      }),
    );
    const entries = parseNcdWorkbook(sheets, "CR13939");
    expect(entries.map((e) => [e.ncd, e.title, e.ncdId])).toEqual([
      ["80.2", "Photodynamic Therapy", undefined],
      ["80.3.1", "Verteporfin", undefined],
    ]);
    expect(entries[0].cpt.map((c) => c.code)).toEqual(["67221", "J3396"]);
    expect(entries[1].icd10.map((c) => c.code)).toEqual(["H35.32"]);
  });

  it("groups codes by tab when there are several dx tabs", () => {
    const tab = (code: string): Rows => [
      ["NCD:", "110.24"],
      ["ICD-10 CM", "Descriptor"],
      [code, "x"],
    ];
    const [e] = parseNcdWorkbook(
      readXlsx(xlsx({ "ICD-10 CM Yescarta": tab("C83.30"), "ICD-10 CM Kymriah": tab("C91.00") })),
      "CR1",
    );
    expect(e.icd10).toEqual([
      { code: "C83.30", description: "x", group: "Yescarta" },
      { code: "C91.00", description: "x", group: "Kymriah" },
    ]);
  });

  it("skips lab-NCD delta tabs and workbooks without an NCD header", () => {
    const delta = xlsx({
      "ICD Diagnosis": [
        ["NCD:", "190.18"],
        ["ICD-10 CM", "Descriptor", "Task"],
        ["C759", "x", "The module developer shall add"],
      ],
    });
    expect(parseNcdWorkbook(readXlsx(delta), "CR1")[0].icd10).toEqual([]);
    expect(parseNcdWorkbook(readXlsx(xlsx({ S: [["hello"]] })), "CR1")).toEqual([]);
  });

  it("does not take a big or reversed range as a span", () => {
    const [e] = parseNcdWorkbook(
      readXlsx(
        xlsx({
          "Rule Description": [
            ["NCD:", "1.1"],
            ["", "", "Proposed HCPCS/CPT"],
            ["", "", "10000-19999 20005-20001 A0001-B0002"],
          ],
        }),
      ),
      "CR1",
    );
    expect(e.cpt.map((c) => c.code)).toEqual(["10000", "19999", "20005", "20001", "A0001", "B0002"]);
  });
});

describe("parseCrZip", () => {
  it("walks nested ZIPs, reports binary .xls and junk, ignores folders", () => {
    const inner = zipSync({ "250.4 AK.xlsx": actinic() });
    const outer = zipSync({
      "nested.zip": inner,
      "old/": new Uint8Array(),
      "old/20.4 ICD.xls": strToU8("binary"),
      "__MACOSX/._x.xlsx": strToU8("x"),
      "blank.xlsx": xlsx({ S: [["nothing"]] }),
      "broken.xlsx": strToU8("not a zip"),
      "readme.txt": strToU8("hi"),
    });
    const { entries, skipped } = parseCrZip(outer, "CR14356");
    expect(entries.map((e) => e.ncd)).toEqual(["250.4"]);
    expect(skipped).toEqual(
      expect.arrayContaining([
        "old/20.4 ICD.xls (binary .xls)",
        "blank.xlsx (no NCD header)",
        expect.stringMatching(/^broken\.xlsx \(/),
      ]),
    );
    expect(skipped).toHaveLength(3);
  });
});

describe("newestPerNcd", () => {
  const e = (ncd: string, sourceCr: string) =>
    ({ ncd, sourceCr, title: "", cpt: [], icd10: [] }) as NcdEntry;

  it("keeps the highest change request per NCD and sorts by NCD number", () => {
    const out = newestPerNcd([e("220.6.17", "CR9861"), e("20.4", "CR14570"), e("220.6.17", "CR14570"), e("220.6.17", "CR12000")]);
    expect(out.map((x) => `${x.ncd}@${x.sourceCr}`)).toEqual(["20.4@CR14570", "220.6.17@CR14570"]);
  });
});

describe("text helpers", () => {
  it("normalizes ICD-10 codes", () => {
    expect(normalizeIcd10("l570")).toBe("L57.0");
    expect(normalizeIcd10("M54.50")).toBe("M54.50");
    expect(normalizeIcd10("C61")).toBe("C61");
  });

  it("decodes XML entities", () => {
    expect(decodeXml("a &amp; b &lt;c&gt; &#233; &#xE9; &quot;&apos; &bogus;")).toBe(
      "a & b <c> é é \"' &bogus;",
    );
  });

  it("finds ZIP links even when the PDF wrapped them", () => {
    const text = "See https://www.cms.gov/Medicare/Coverage/Determinat\nionProcess/downloads/CR13070.zip, and https://www.cms.gov/x.pdf";
    expect(zipLinksFromPdfText(text)).toEqual([
      "https://www.cms.gov/Medicare/Coverage/DeterminationProcess/downloads/CR13070.zip",
    ]);
  });

  it("reads the change request number", () => {
    expect(crFromText("Change Request 13288 SUBJECT")).toBe("CR13288");
    expect(crFromText("per CR 14356.")).toBe("CR14356");
    expect(crFromText("nothing here")).toBeUndefined();
  });
});
