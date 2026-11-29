import { isSold, type DBk, type DExp } from "./dashScope";
import { codeOf } from "./excel";

const lc = (s: string | undefined) => (s ?? "").trim().toLowerCase();

/** The company's own figures for a period: margin on the sold bookings, the company's expenses, the Top management costs. */
export function companyFigures(bks: DBk[], exps: DExp[], from: number, to: number, cfg: { director: string; top: string[] }) {
  const sold = bks.filter((b) => isSold(b.status) && b.month >= from && b.month <= to);
  const coRev = sold.reduce((s, b) => s + b.coRev, 0);
  const dirRev = sold.reduce((s, b) => s + b.rev, 0);
  const broker = sold.reduce((s, b) => s + (b.broker ?? 0), 0);
  const margin = coRev - dirRev - broker;

  const heads = new Map<string, number>(); // company expenses by Head (paid = positive)
  const top = new Map<string, number>(cfg.top.map((t) => [t, 0])); // salary of each Top person
  let commPaid = 0;
  for (const e of exps) {
    const d = e.valueDate ?? 0;
    if (d < from || d > to || lc(e.expType) !== "expense" || lc(codeOf(e.director ?? "")) !== lc(cfg.director)) continue;
    const paid = -e.signed;
    if (lc(e.head) === "comm paid") { commPaid += paid; continue; }
    const person = cfg.top.find((t) => lc(codeOf(t)) === lc(codeOf(e.emp ?? "")));
    if (/salary/i.test(e.head) && person) { top.set(person, (top.get(person) ?? 0) + paid); continue; }
    heads.set(e.head, (heads.get(e.head) ?? 0) + paid);
  }
  const expense = [...heads.values()].reduce((s, v) => s + v, 0);
  const companyPl = margin - expense;
  const topCost = [...top.values()].reduce((s, v) => s + v, 0) + commPaid;
  return { sold: sold.length, coRev, dirRev, broker, margin, heads, expense, companyPl, top, commPaid, topCost, topPl: companyPl - topCost };
}
