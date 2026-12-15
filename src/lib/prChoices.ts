// The linked Project / Builder lists of Project Receivables. Each list shows what goes with the choice made in the other.
export interface PrPair { project: string; builder: string }
export interface PrChoice { project: string; builder: string; auto: "project" | "builder" | null }
type Side = "project" | "builder";

const other = (side: Side): Side => (side === "project" ? "builder" : "project");

/** The names on one side that go with a name on the other side (all of them when nothing is chosen there). */
export function related(pairs: PrPair[], side: Side, chosen: string): string[] {
  const c = chosen.toLowerCase();
  const names = pairs.filter((p) => !c || p[other(side)].toLowerCase() === c).map((p) => p[side]).filter(Boolean);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/** What a list offers: narrowed by the other box only when that one was chosen by the user, not filled in for them. */
export const listFor = (pairs: PrPair[], c: PrChoice, side: Side) => related(pairs, side, c.auto === other(side) ? "" : c[other(side)]);

/** The user picks a name: the other box keeps its own choice if it still fits, and is filled in when only one name goes with it. */
export function choose(pairs: PrPair[], c: PrChoice, side: Side, value: string): PrChoice {
  const o = other(side);
  const fits = value ? related(pairs, o, value) : [];
  const kept = c.auto === o ? "" : c[o];
  if (kept && (!value || fits.includes(kept))) return { ...c, [side]: value, [o]: kept, auto: null };
  const only = fits.length === 1 ? fits[0] : "";
  return { ...c, [side]: value, [o]: only, auto: only ? o : null };
}

/** The boxes as a search left them. */
export function startChoice(pairs: PrPair[], project: string, builder: string): PrChoice {
  if (project && builder) {
    const auto = related(pairs, "builder", project).length === 1 ? "builder" : related(pairs, "project", builder).length === 1 ? "project" : null;
    return { project, builder, auto };
  }
  const empty: PrChoice = { project: "", builder: "", auto: null };
  return project ? choose(pairs, empty, "project", project) : builder ? choose(pairs, empty, "builder", builder) : empty;
}
