/**
 * Builds data/cptDescriptors.json from the CMS Physician Fee Schedule
 * relative value file (PPRRVU), the public list of every CPT/HCPCS code
 * Medicare prices, with its short descriptor and Medicare status.
 *
 *   yarn build:cpt-descriptors [--zip <local RVU zip>] [--out <file>]
 *
 * Without --zip it downloads the newest "RVUyyA"-style release listed on the
 * CMS relative value files page.
 *
 * CPT codes and descriptors are copyright the American Medical Association;
 * the file keeps CMS's notice in `notice`.
 */
import fs from "fs";
import path from "path";
import { strFromU8, unzipSync } from "fflate";

const ORIGIN = "https://www.cms.gov";
const INDEX = `${ORIGIN}/medicare/payment/fee-schedules/physician/pfs-relative-value-files`;
const UA = "notedoctor-cpt-descriptors-builder/1.0";

/**
 * Statuses kept. Dropped: I (not valid for Medicare), M (quality measures),
 * J (anesthesia services). N, X, E and P are kept because "Medicare does not
 * pay this code" is worth saying, not hiding.
 */
export const KEPT_STATUSES = new Set([
  "A",
  "R",
  "T",
  "C",
  "N",
  "B",
  "X",
  "E",
  "P",
]);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Minimal RFC 4180 line splitter: quoted fields may hold commas and "". */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export type DescriptorRow = [code: string, description: string, status: string];

/** One row per code (the unmodified line), from the PPRRVU CSV text. */
export function parsePprrvu(csv: string): {
  rows: DescriptorRow[];
  notice: string;
} {
  const lines = csv.split(/\r?\n/);
  const notice =
    lines
      .slice(0, 8)
      .map((l) => splitCsvLine(l).find((c) => /copyright/i.test(c)) ?? "")
      .find((c) => /American Medical Association/i.test(c)) ?? "";
  const header = lines.findIndex((l) => /^HCPCS,MOD,DESCRIPTION,/i.test(l));
  if (header < 0) throw new Error("PPRRVU header row not found");

  const seen = new Set<string>();
  const rows: DescriptorRow[] = [];
  for (const line of lines.slice(header + 1)) {
    const [code, mod, description, status] = splitCsvLine(line).map((c) =>
      c.trim(),
    );
    if (!code || mod || seen.has(code) || !/^[0-9A-Z]{5}$/.test(code)) continue;
    if (!KEPT_STATUSES.has(status)) continue;
    seen.add(code);
    rows.push([code, description, status]);
  }
  return { rows, notice: notice.trim() };
}

async function latestZip(): Promise<{ url: string; release: string }> {
  const html = await fetch(INDEX, { headers: { "user-agent": UA } }).then((r) =>
    r.text(),
  );
  const m = /href="([^"]*\/(rvu\d{2}[a-d][^"/]*))"/i.exec(html);
  if (!m) throw new Error("no RVU release link on the CMS page");
  const page = await fetch(new URL(m[1], ORIGIN), {
    headers: { "user-agent": UA },
  }).then((r) => r.text());
  const z = /href="([^"]+\.zip)"/i.exec(page);
  if (!z) throw new Error(`no ZIP on ${m[1]}`);
  return { url: new URL(z[1], ORIGIN).toString(), release: m[2].toUpperCase() };
}

async function main() {
  const out =
    arg("--out") ??
    path.join(__dirname, "..", "..", "data", "cptDescriptors.json");
  let bytes: Uint8Array;
  let release: string;
  let source: string;
  const local = arg("--zip");
  if (local) {
    bytes = new Uint8Array(fs.readFileSync(local));
    release = (
      /rvu\d{2}[a-d]/i.exec(path.basename(local))?.[0] ?? "local"
    ).toUpperCase();
    source = path.basename(local);
  } else {
    const z = await latestZip();
    console.log(`downloading ${z.url}`);
    const res = await fetch(z.url, { headers: { "user-agent": UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${z.url}`);
    bytes = new Uint8Array(await res.arrayBuffer());
    release = z.release;
    source = z.url;
  }

  const files = unzipSync(bytes);
  const csvName = Object.keys(files).find((n) => /PPRRVU.*\.csv$/i.test(n));
  if (!csvName)
    throw new Error(`no PPRRVU*.csv in ${source} (is it an HTML page?)`);
  const { rows, notice } = parsePprrvu(strFromU8(files[csvName]));

  const head = { source, release, file: csvName, notice };
  const body = rows.map((r) => JSON.stringify(r)).join(",\n");
  fs.writeFileSync(
    out,
    `${JSON.stringify(head).slice(0, -1)},"codes":[\n${body}\n]}\n`,
  );
  console.log(`${rows.length} codes from ${csvName} (${release}) -> ${out}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
