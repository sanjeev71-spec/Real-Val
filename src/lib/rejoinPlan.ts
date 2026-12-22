// Which Emp history rows an "Undo rejoin" removes. Kept free of the database so the page, the action and the tests share it.
export interface StintRow { id: number; changeDateFrom: string; changeDateTo: string | null }

const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/** The last stint = the rows after the last break in one employee's history. Null when there is no break (they never rejoined). */
export function rejoinPlan<T extends StintRow>(periods: T[]): { keep: T; remove: T[] } | null {
  const p = [...periods].sort((a, b) => a.changeDateFrom.localeCompare(b.changeDateFrom));
  for (let i = p.length - 1; i > 0; i--) {
    const end = p[i - 1].changeDateTo;
    if (end !== null && p[i].changeDateFrom > nextDay(end)) return { keep: p[i - 1], remove: p.slice(i) };
  }
  return null;
}
