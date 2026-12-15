// Excel-style formula typed in a SlabType cell, e.g.  =Area*(TotalCostPSF-6000)+PLCPSF*Area
// Field names are booking columns (any case); Slab = this row's slab. Functions: MIN, MAX, ROUND, ABS, IF.
// Operators: + - * / ^ ( ) and the comparisons = <> < > <= >= (inside IF).
// Nothing is executed as code: the text is parsed into numbers and operators only.

export const isFormula = (v: unknown): boolean => typeof v === "string" && v.trim().startsWith("=");

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?%?/i.exec(src.slice(i));
    if (num) {
      const raw = num[0];
      const v = Number(raw.replace("%", ""));
      out.push({ t: "num", v: raw.endsWith("%") ? v / 100 : v });
      i += raw.length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_%]*/.exec(src.slice(i));
    if (id) { out.push({ t: "id", v: id[0] }); i += id[0].length; continue; }
    const op = /^(<=|>=|<>|[-+*/^(),<>=])/.exec(src.slice(i));
    if (op) { out.push({ t: "op", v: op[0] }); i += op[0].length; continue; }
    throw new Error(`Cannot read "${c}" in the formula`);
  }
  return out;
}

type Vars = Record<string, number>;
const FUNCS = ["MIN", "MAX", "ROUND", "ABS", "IF"];

/** Evaluates a slab formula. vars keys are matched without regard to case. Throws a readable error. */
export function evalSlabFormula(formula: string, vars: Vars): number {
  const lower = new Map(Object.entries(vars).map(([k, v]) => [k.toLowerCase(), v]));
  const toks = tokenize(formula.trim().replace(/^=/, ""));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new Error(`"${v}" expected in the formula`); p++; };

  const compare = (): number => {
    let a = additive();
    while (peek()?.t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(String(peek()!.v))) {
      const op = (toks[p++].v as string), b = additive();
      a = Number(op === "=" ? a === b : op === "<>" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b);
    }
    return a;
  };
  const additive = (): number => {
    let a = term();
    while (isOp("+") || isOp("-")) { const op = (toks[p++].v as string); const b = term(); a = op === "+" ? a + b : a - b; }
    return a;
  };
  const term = (): number => {
    let a = power();
    while (isOp("*") || isOp("/")) { const op = (toks[p++].v as string); const b = power(); a = op === "*" ? a * b : b === 0 ? 0 : a / b; }
    return a;
  };
  const power = (): number => {
    const a = unary();
    if (isOp("^")) { p++; return a ** power(); }
    return a;
  };
  const unary = (): number => {
    if (isOp("-")) { p++; return -unary(); }
    if (isOp("+")) { p++; return unary(); }
    return atom();
  };
  const atom = (): number => {
    const tk = toks[p++];
    if (!tk) throw new Error("The formula ends too early");
    if (tk.t === "num") return tk.v;
    if (tk.t === "op" && tk.v === "(") { const v = compare(); expect(")"); return v; }
    if (tk.t === "id") {
      const name = tk.v.toUpperCase();
      if (isOp("(")) {
        if (!FUNCS.includes(name)) throw new Error(`Unknown function ${tk.v} (use MIN, MAX, ROUND, ABS, IF)`);
        p++;
        const args: number[] = [];
        if (!isOp(")")) { args.push(compare()); while (isOp(",")) { p++; args.push(compare()); } }
        expect(")");
        switch (name) {
          case "MIN": return Math.min(...args);
          case "MAX": return Math.max(...args);
          case "ABS": return Math.abs(args[0] ?? 0);
          case "ROUND": { const f = 10 ** (args[1] ?? 0); return Math.round((args[0] ?? 0) * f) / f; }
          default: return args[0] ? (args[1] ?? 0) : (args[2] ?? 0); // IF
        }
      }
      const v = lower.get(tk.v.toLowerCase());
      if (v === undefined) throw new Error(`Unknown field "${tk.v}" in the formula`);
      return v;
    }
    throw new Error(`Unexpected "${tk.v}" in the formula`);
  };

  if (!toks.length) throw new Error("The formula is empty");
  const v = compare();
  if (p < toks.length) throw new Error(`Unexpected "${(toks[p] as { v: unknown }).v}" in the formula`);
  return Number.isFinite(v) ? v : 0;
}
