// Which back-to-back Emp history rows hold the same details and can be one row. Kept free of the database so the page, the action and the tests share it.
export interface MergeRow { id: number; changeDateFrom: string; changeDateTo: string | null; exitDate?: string | null }

// these differ between two periods by their nature (or are recalculated); every other field must be the same
const PERIOD_ONLY = new Set(["id", "seq", "changeDateFrom", "changeDateTo", "exitDate", "daysWorked", "manMonths", "seatCost", "derivedOn", "calc"]);

const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
const val = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

function sameDetails(a: object, b: object) {
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => PERIOD_ONLY.has(k) || val(x[k]) === val(y[k]));
}

/** `b` carries straight on from `a`: the next day, no separate exit in between, same details. */
const continues = <T extends MergeRow>(a: T, b: T) =>
  a.changeDateTo !== null && b.changeDateFrom === nextDay(a.changeDateTo) && (!a.exitDate || a.exitDate === a.changeDateTo) && sameDetails(a, b);

/** Runs of two or more such rows of ONE employee. In each, the latest row stays and starts where the first one did. */
export function mergePlan<T extends MergeRow>(periods: T[]): { keep: T; from: string; remove: T[] }[] {
  const p = [...periods].sort((a, b) => a.changeDateFrom.localeCompare(b.changeDateFrom));
  const out: { keep: T; from: string; remove: T[] }[] = [];
  for (let i = 0; i < p.length; ) {
    let j = i;
    while (j + 1 < p.length && continues(p[j], p[j + 1])) j++;
    if (j > i) out.push({ keep: p[j], from: p[i].changeDateFrom, remove: p.slice(i, j) });
    i = j + 1;
  }
  return out;
}
