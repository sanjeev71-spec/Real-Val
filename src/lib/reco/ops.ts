// The Operations team's bookings file (AllBkg + BkgDetail) against live Exp client receipts (TRPL). Pure.
// Rule: a booking is OK when its live "Recd From Client", Mode Chq total equals AllBkg "Total Amount Received"; only for the others
// are the cheques compared one by one, and only differences in amount are reported (a cheque number alone differing is ignored).
import { amount, dayGap, isoDate, subset, text, upper, type Cell, type Grid, type Result } from "./grid";

export interface OpsBooking { erp: string; total: number; status: string; client: string; project: string; builder: string }
export interface OpsReceipt { row: number; erp: string; no: string; date: string; amount: number }
export interface LiveBooking { bkgId: string; erp: string; client: string; project: string; builder: string; unit: string; director: string; status: string }
/** "Recd From Client" Exp lines of all modes. amount = Gross + GST, unsigned; rp tells the direction. */
export interface LiveReceipt { doc: string; bkgId: string; mode: string; rp: string; amount: number; no: string; chqDate: string; payDate: string }

const heading = (g: Grid, sheet: string, wanted: string[]) => {
  const head = (g[0] ?? []).map((c) => text(c).toLowerCase());
  return wanted.map((w) => {
    const i = head.indexOf(w.toLowerCase());
    if (i < 0) throw new Error(`Sheet ${sheet}: column "${w}" is missing.`);
    return i;
  });
};

export function parseOps(allBkg: Grid, detail: Grid): { bookings: OpsBooking[]; receipts: OpsReceipt[] } {
  const [e, t, s, c, p, b] = heading(allBkg, "AllBkg", ["Booking Trpl Id", "Total Amount Received", "Booking Status", "Client Name", "Project Name", "Builder Name"]);
  const [de, dn, dd, da] = heading(detail, "BkgDetail", ["Booking Trpl Id", "Payment Tran No", "Payment Date", "Amount Received"]);
  return {
    bookings: allBkg.slice(1).map((r) => ({ erp: upper(r[e]), total: amount(r[t]), status: text(r[s]), client: text(r[c]), project: text(r[p]), builder: text(r[b]) })).filter((x) => x.erp),
    receipts: detail.slice(1).map((r, i) => ({ row: i + 2, erp: upper(r[de]), no: text(r[dn]).replace(/^'/, ""), date: isoDate(r[dd]), amount: amount(r[da]) })).filter((x) => x.erp && x.amount),
  };
}

const tokens = (v: string) => [...new Set(v.toUpperCase().split(/\/|,|&|\+/).map((x) => x.replace(/[^A-Z0-9]/g, "").replace(/^0+/, "")).filter(Boolean))];

interface O extends OpsReceipt { u: string[]; m?: boolean }
interface L extends LiveReceipt { u: string[]; m?: boolean; reversedBy?: string; used?: boolean }
interface Row { os: O[]; ls: L[]; type: string; note: string }

const signed = (l: LiveReceipt) => (/payment/i.test(l.rp) ? -l.amount : l.amount);
const shares = (a: { u: string[] }, b: { u: string[] }) => a.u.some((x) => b.u.includes(x));
const total = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
const TOL = 1;

/** The cheque-by-cheque comparison of one booking. */
function lineUp(ops: O[], mine: L[], strongIndex: Map<string, L[]>, ids: string[]): Row[] {
  const rows: Row[] = [];
  const chq = mine.filter((l) => l.mode === "Chq");
  // a Chq payment (bounced / refunded) cancels one receipt of the same amount
  for (const p of chq.filter((l) => /payment/i.test(l.rp))) {
    const free = chq.filter((l) => !/payment/i.test(l.rp) && !l.reversedBy && Math.abs(l.amount - p.amount) < TOL);
    const r = free.find((l) => shares(l, p)) ?? free.sort((a, b) => dayGap(a.payDate, p.payDate) - dayGap(b.payDate, p.payDate))[0];
    if (r) { r.reversedBy = p.doc; p.used = true; }
  }
  const L = chq.filter((l) => !/payment/i.test(l.rp) && !l.reversedBy);
  const other = mine.filter((l) => l.mode !== "Chq" && !/payment/i.test(l.rp) && l.amount > 0);
  const take = (os: O[], ls: L[], type: string, note = "") => { os.forEach((o) => (o.m = true)); ls.forEach((l) => (l.m = true)); rows.push({ os, ls, type, note }); };
  const freeO = () => ops.filter((o) => !o.m), freeL = () => L.filter((l) => !l.m);
  const pair = (ok: (o: O, l: L) => boolean, type: string, note = "") => {
    for (const o of ops) {
      if (o.m) continue;
      const c = freeL().filter((l) => ok(o, l)).sort((a, b) => dayGap(a.chqDate, o.date) - dayGap(b.chqDate, o.date))[0];
      if (c) take([o], [c], type, note);
    }
  };
  const eq = (o: O, l: L) => Math.abs(o.amount - l.amount) < TOL;
  pair((o, l) => eq(o, l) && shares(o, l), "Matched");
  pair(eq, "Matched", "Chq / UTR no. differs");
  for (const l of freeL()) { const set = subset(freeO(), (o) => o.amount, l.amount); if (set) take(set, [l], "Matched", "Several BkgDetail lines entered as one line in live"); }
  for (const o of freeO()) { const set = subset(freeL(), (l) => l.amount, o.amount); if (set) take([o], set, "Matched", "One BkgDetail line entered as several lines in live"); }
  pair((o, l) => Math.abs(o.amount - l.amount * 1.12) <= 2 && (shares(o, l) || dayGap(o.date, l.chqDate) <= 5), "Live amount is less 12% GST");
  pair(shares, "Amount differs", "Same Chq / UTR no.");
  for (const o of freeO()) {
    const rev = chq.find((l) => l.reversedBy && Math.abs(l.amount - o.amount) < TOL && shares(o, l));
    if (rev) { take([o], [rev], "Reversed in live", `Receipt reversed by ${rev.reversedBy}`); continue; }
    const held = other.filter((l) => !l.m);
    const one = held.find((l) => eq(o, l));
    const set = one ? [one] : subset(held, (l) => l.amount, o.amount);
    if (set) { take([o], set, "In live under another mode", `Mode ${[...new Set(set.map((l) => l.mode))].join(" / ")}`); continue; }
    const elsewhere = o.u.filter((k) => k.length >= 6).flatMap((k) => strongIndex.get(k) ?? []).filter((l) => !ids.includes(l.bkgId));
    if (elsewhere.length) { take([o], [], "In live on another booking", `${elsewhere[0].doc} on ${elsewhere[0].bkgId}, Rs ${elsewhere[0].amount}`); continue; }
    take([o], [], "Missing in live");
  }
  for (const l of freeL()) {
    const dup = L.find((x) => x !== l && x.m && Math.abs(x.amount - l.amount) < TOL && shares(x, l));
    take([], [l], dup ? "Possible duplicate in live" : "Extra in live (not in BkgDetail)", dup ? `Same no. and amount as ${dup.doc}` : "");
  }
  for (const p of chq.filter((l) => /payment/i.test(l.rp) && !l.used)) take([], [p], "Reversal without matching receipt");
  return rows;
}

export function reconcileOps(
  file: { bookings: OpsBooking[]; receipts: OpsReceipt[] },
  live: { bookings: LiveBooking[]; receipts: LiveReceipt[] },
  filter: { builder?: string; erps?: string[] } = {},
): Result {
  const group = <T,>(list: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of list) { const k = key(x); const g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
    return m;
  };
  const liveByErp = group(live.bookings.filter((b) => /^TRPL-\d/.test(upper(b.erp))), (b) => upper(b.erp));
  const detail = group(file.receipts, (r) => r.erp);
  const liveRec: L[] = live.receipts.map((r) => ({ ...r, bkgId: upper(r.bkgId), u: tokens(r.no) }));
  const byBkg = group(liveRec, (l) => l.bkgId);
  const strongIndex = new Map<string, L[]>();
  for (const l of liveRec) if (!/payment/i.test(l.rp)) for (const k of l.u) if (k.length >= 6) strongIndex.set(k, [...(strongIndex.get(k) ?? []), l]);

  const wanted = filter.builder?.trim().toLowerCase();
  const only = filter.erps?.length ? new Set(filter.erps.map(upper)) : null;
  const seen = new Set<string>();
  const bad: Cell[][] = [], diffs: Cell[][] = [], ok: Cell[][] = [], missing: Cell[][] = [];
  let sumFile = 0, sumLive = 0;

  for (const a of file.bookings) {
    if (seen.has(a.erp) || (only && !only.has(a.erp))) continue;
    seen.add(a.erp);
    const mineB = liveByErp.get(a.erp) ?? [];
    const b = mineB[0];
    if (wanted && !(b?.builder ?? a.builder).toLowerCase().includes(wanted) && !a.builder.toLowerCase().includes(wanted)) continue;
    if (!b) {
      if (a.total) missing.push([a.erp, a.client, a.project, a.builder, a.status, a.total]);
      continue;
    }
    const ids = mineB.map((x) => upper(x.bkgId));
    const mine = ids.flatMap((id) => byBkg.get(id) ?? []);
    const liveT = Math.round(total(mine.filter((l) => l.mode === "Chq"), signed) * 100) / 100;
    if (!a.total && !liveT) continue;
    sumFile += a.total; sumLive += liveT;
    const info: Cell[] = [b.project, ids.join(", "), b.client, b.director.split("~")[0], b.status];
    if (Math.abs(liveT - a.total) <= TOL) { ok.push([...info, a.total, liveT, a.erp]); continue; }

    const ops: O[] = (detail.get(a.erp) ?? []).map((o) => ({ ...o, u: tokens(o.no) }));
    const lines = lineUp(ops, mine.map((l) => ({ ...l })), strongIndex, ids);
    let explained = 0, n = 0;
    for (const r of lines) {
      const o = total(r.os, (x) => x.amount);
      const here = total(r.ls.filter((l) => l.mode === "Chq"), signed);
      const d = Math.round((here - o) * 100) / 100;
      if (Math.abs(d) <= TOL) continue;
      explained += d; n++;
      diffs.push([b.project, ids.join(", "), b.client, r.type, r.os.map((x) => x.no).join(" + "), r.os[0]?.date ?? "", r.os.length ? o : null, r.os.map((x) => x.row).join(", "),
        r.ls.map((x) => x.doc).join(" + "), r.ls.map((x) => x.no).join(" + "), r.ls[0]?.chqDate ?? "", r.ls.length ? here : null, d, r.note, a.erp]);
    }
    const diff = Math.round((liveT - a.total) * 100) / 100;
    const others = Math.round(total(mine.filter((l) => l.mode !== "Chq"), signed) * 100) / 100;
    bad.push([...info, a.total, liveT, diff, others, n, Math.abs(diff - explained) > 5 ? "Not fully explained by the cheque lines (check the AllBkg total against BkgDetail)" : "", a.erp]);
  }
  bad.sort((x, y) => Math.abs(Number(y[7])) - Math.abs(Number(x[7])));

  return {
    title: "Operations file vs live receipts",
    warnings: [],
    summary: [
      ["Bookings compared", ok.length + bad.length],
      ["Totals agree", ok.length],
      ["Totals differ", bad.length],
      ["AllBkg Total Amount Received (compared bookings)", Math.round(sumFile)],
      ["Live Recd From Client, Mode Chq (Gross + GST)", Math.round(sumLive)],
      ["Live minus AllBkg", Math.round(sumLive - sumFile)],
      ["With money in the file but not in live Bkg", missing.length],
    ],
    sheets: [
      { name: "Bookings not matching", head: ["Project", "BkgID", "Client", "Director", "Status", "AllBkg total received", "Live Chq total", "Live minus AllBkg", "Live other modes (SPD etc.)", "Cheque differences", "Remark", "Booking Trpl Id"], rows: bad, money: [5, 6, 7, 8] },
      { name: "Cheque differences", head: ["Project", "BkgID", "Client", "Difference", "Operations Chq / UTR no.", "Operations date", "Operations amount", "BkgDetail row", "Live DocNo", "Live Chq / UTR no.", "Live Chq date", "Live amount", "Live minus Operations", "Explanation", "Booking Trpl Id"], rows: diffs, money: [6, 11, 12], dates: [5, 10] },
      { name: "Not in live Bkg", head: ["Booking Trpl Id", "Client", "Project", "Builder", "Operations status", "AllBkg total received"], rows: missing, money: [5], note: "No live booking carries this Booking Trpl Id in ERPID." },
      { name: "Totals agree", head: ["Project", "BkgID", "Client", "Director", "Status", "AllBkg total received", "Live Chq total", "Booking Trpl Id"], rows: ok, money: [5, 6] },
    ],
  };
}
