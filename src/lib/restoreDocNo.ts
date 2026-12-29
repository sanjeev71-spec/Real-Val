// Before 30-12-2026 a merge renumbered the entries. The change log holds the DocNo each one had; this works out what to put back.
import { homeOf, ofDocument } from "./docNo";

export interface MergeLog { id: number; lines: { id?: number; docNo?: string | null }[] }
export interface DocEntry { id: number; docNo: string | null; docBase: string | null; lineNo: number | null }
export interface RestoreRow {
  id: number; now: string; old: string;
  /** Where the entry belongs after the restore (changes only for an entry that now stands alone). */
  docBase: string; lineNo: number | null;
  /** Why it cannot be restored; blank when it can. */
  problem: string;
}

/** One row for each entry whose DocNo a merge changed and that does not have its old one. `entries` is the whole of Exp. */
export function planRestore(merges: MergeLog[], entries: DocEntry[]): RestoreRow[] {
  const first = new Map<number, string>(); // the DocNo before the first merge that took the entry
  for (const m of [...merges].sort((a, b) => a.id - b.id))
    for (const l of m.lines) if (l.id !== undefined && l.docNo && !first.has(l.id)) first.set(l.id, l.docNo);

  const rows: RestoreRow[] = [];
  for (const e of entries) {
    const old = first.get(e.id), now = e.docNo ?? "", base = e.docBase ?? now;
    if (!old || !now || now.toLowerCase() === old.toLowerCase()) continue;
    if (!ofDocument(now, base)) continue; // not a number that merging or splitting hands out
    const alone = e.lineNo === null && now === base; // split out since: it goes back under the old number
    const home = homeOf(old);
    rows.push({ id: e.id, now, old, docBase: alone ? home.base : base, lineNo: alone ? home.line : e.lineNo, problem: "" });
  }

  const moving = new Set(rows.map((r) => r.id));
  const staying = entries.filter((e) => !moving.has(e.id));
  const wanted = new Map<string, number>();
  for (const r of rows) wanted.set(r.old.toLowerCase(), (wanted.get(r.old.toLowerCase()) ?? 0) + 1);
  for (const r of rows) {
    const k = r.old.toLowerCase();
    if (wanted.get(k)! > 1) r.problem = "Two entries had this number";
    else if (staying.some((e) => e.docNo?.toLowerCase() === k || e.docBase?.toLowerCase() === k)) r.problem = "The old number is now used by another entry";
  }
  return rows.sort((a, b) => a.now.localeCompare(b.now));
}
