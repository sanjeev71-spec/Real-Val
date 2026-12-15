// READ-ONLY check: every booking's CoRev / DirectorRevenue / AssociateRevenue worked out from the old CSlab + CSlabType
// columns and again from the single readable slab text. Reads only (one SELECT, or a JSON file); writes nothing.
//   DATABASE_URL=<neon url> npx tsx scripts/slab-compare.ts            (online database)
//   npx tsx scripts/slab-compare.ts bookings.json                      ([{ bkgId, data }, ...])
import "./load-env";
import { readFileSync, writeFileSync } from "node:fs";
import { computeBooking, type BookingInput, type CalcContext } from "../src/lib/calc/booking";
import { Hierarchy } from "../src/lib/calc/hierarchy";
import { slabToText } from "../src/lib/calc/slabText";

async function rows(): Promise<{ bkgId: string; data: Record<string, unknown> }[]> {
  const file = process.argv[2];
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL!);
  return (await sql`select bkg_id as "bkgId", data from bookings order by bkg_id`) as never;
}

async function main() {
  const list = await rows();
  const ctx: CalcContext = { hierarchy: new Hierarchy([]), exp: [], rcra: [], overrides: [], allBkgIds: [] };
  const out = { bookings: list.length, checked: 0, differences: [] as unknown[], unconvertible: [] as unknown[], notesRead: 0, notesKeptAsAmount: 0, keptAsAmount: {} as Record<string, number>, types: {} as Record<string, number> };
  const result = { CSlab: "CoRev", DSlab: "DirectorRevenue", ASlab: "AssociateRevenue" } as const;
  const pairs = [["CSlab", "CSlabType"], ["DSlab", "DSlabType"], ["ASlab", "ASlabType"]] as const;
  for (const b of list) {
    const input = { ...b.data, BkgID: b.bkgId } as BookingInput;
    const conv: BookingInput = { ...input };
    const first = computeBooking(input, ctx);
    let ok = true;
    for (const [s, t] of pairs) {
      const ty = input[t];
      const key = `${s[0]}:${typeof ty === "number" ? "(amount)" : String(ty ?? "").trim().toUpperCase().replace(/^=.*/, "(formula)") || "(blank)"}`;
      out.types[key] = (out.types[key] ?? 0) + 1;
      let text = slabToText(input[s], ty);
      if (text === null) { out.unconvertible.push({ id: b.bkgId, col: s, slab: input[s], type: ty }); ok = false; continue; }
      if (typeof ty === "number" && typeof input[s] === "string" && String(input[s]).trim() !== "") {
        // the explanation stays in the slab cell when it works out the same revenue; otherwise  amount [explanation]
        const note = String(input[s]).trim();
        const alone = computeBooking({ ...input, [s]: note, [t]: null }, ctx);
        const col = result[s];
        if (Math.abs(Number(alone[col]) - Number(first[col])) < 0.5) { text = note; out.notesRead++; }
        else { text = `${ty} [${note}]`; out.notesKeptAsAmount++; out.keptAsAmount[note.slice(0, 50)] = (out.keptAsAmount[note.slice(0, 50)] ?? 0) + 1; }
      }
      conv[s] = text === "" ? null : text;
      conv[t] = null;
    }
    if (!ok) continue;
    const a = first, c = computeBooking(conv, ctx);
    out.checked++;
    for (const k of Object.keys(a)) {
      if (k === "CSlab" || k === "CSlabType" || k === "DSlab" || k === "DSlabType" || k === "ASlab" || k === "ASlabType") continue;
      if (a[k] !== c[k] && !(typeof a[k] === "number" && typeof c[k] === "number" && Math.abs((a[k] as number) - (c[k] as number)) < 1e-9)) out.differences.push({ id: b.bkgId, column: k, old: a[k], readable: c[k] });
    }
  }
  const dest = process.env.OUTFILE;
  if (dest) writeFileSync(dest, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ...out, differences: out.differences.length, sampleDifferences: out.differences.slice(0, 5), unconvertible: out.unconvertible.length, sampleUnconvertible: out.unconvertible.slice(0, 5) }, null, 1));
  process.exit(0);
}
main();
