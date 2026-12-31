/** @jest-environment node */
import { decodeVector, encodeVector } from "@/lib/sharedVectors";

const DIMS = 1536;

/** Deterministic unit vector, so a failure reproduces. */
function unitVector(seed: number): Float32Array {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648 - 0.5;
  };
  const v = new Float32Array(DIMS).map(next);
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
}

const dot = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, x, i) => sum + x * b[i], 0);

describe("shared vector encoding", () => {
  it("keeps cosines close to the original at about 2 KB a vector", () => {
    const query = unitVector(1);
    for (let seed = 2; seed < 30; seed++) {
      const vec = unitVector(seed);
      const encoded = encodeVector(vec)!;
      const decoded = decodeVector(encoded, DIMS)!;

      expect(encoded.length).toBeLessThan(2100);
      expect(Math.abs(dot(query, decoded) - dot(query, vec))).toBeLessThan(
        0.005,
      );
    }
  });

  it("refuses to encode a vector with no length", () => {
    expect(encodeVector(new Float32Array(DIMS))).toBeNull();
    expect(encodeVector([NaN, 1])).toBeNull();
  });

  it.each([
    ["nothing stored", null],
    ["another type", 42],
    ["text that isn't a vector", "not a vector"],
    ["a truncated vector", encodeVector(unitVector(3))!.slice(0, 400)],
    [
      "bytes of the right length but the wrong content",
      Buffer.alloc(4 + DIMS, 7).toString("base64"),
    ],
    ["an unreadable scale", Buffer.alloc(4 + DIMS, 255).toString("base64")],
  ])("treats %s as missing", (_label, value) => {
    expect(decodeVector(value, DIMS)).toBeNull();
  });
});
