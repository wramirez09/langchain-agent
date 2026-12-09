/** @jest-environment node */
import { parsePprrvu, splitCsvLine } from "../build";

describe("splitCsvLine", () => {
  it("handles quoted commas and doubled quotes", () => {
    expect(splitCsvLine('a,"b, c","say ""hi""",')).toEqual([
      "a",
      "b, c",
      'say "hi"',
      "",
    ]);
  });
});

describe("parsePprrvu", () => {
  const csv = [
    ",,2027 National Physician Fee Schedule Relative Value File January Release,,",
    ",,CPT codes and descriptions only are copyright 2027 American Medical Association. All Rights Reserved.,,",
    ",,RELEASED 12/08/2026,,",
    ",,,STATUS,MEDICARE",
    "HCPCS,MOD,DESCRIPTION,CODE,PAYMENT",
    "0001F,,Heart failure composite,I,",
    "00100,,Anes px salivary gland w/bx,J,",
    '73721,,"Mri jnt of lwr extre w/o dye",A,',
    "73721,26,Mri jnt of lwr extre w/o dye,A,",
    "73721,TC,Mri jnt of lwr extre w/o dye,A,",
    "A7030,,Cpap full face mask,X,",
    "99499,,Unlisted e&m service,C,",
    "BAD,,Not a code,A,",
    "",
  ].join("\r\n");

  it("keeps one unmodified row per code, with useful statuses only", () => {
    const { rows, notice } = parsePprrvu(csv);
    expect(rows).toEqual([
      ["73721", "Mri jnt of lwr extre w/o dye", "A"],
      ["A7030", "Cpap full face mask", "X"],
      ["99499", "Unlisted e&m service", "C"],
    ]);
    expect(notice).toMatch(
      /^CPT codes and descriptions only are copyright 2027 American Medical Association/,
    );
  });

  it("fails loudly without the header row", () => {
    expect(() => parsePprrvu("<!DOCTYPE html><html>")).toThrow(
      /header row not found/,
    );
  });
});
