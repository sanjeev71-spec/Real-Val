// One readable entry for a slab, in place of the CSlab number + CSlabType pair.
//   4% of BSP      4% of TC       11% of 750000     250 psf     500000 fix
//   tlc 3000000    lpsf 1200      lpsfb 1200        =Area*(TotalCostPSF-6000)     (a formula, as before)
//   750000         (a plain amount: the revenue itself)
// readSlabText turns the text into the (slab, slabType) pair slabValue already understands, so the arithmetic
// stays in one place. slabToText does the opposite for a booking that still has the old two columns.
import { N, round, type Cell } from "./excel";
import { isFormula } from "./slabFormula";
import { amountWithNote, noteFormula } from "./slabNotes";

export interface SlabPair { slab: Cell; type: Cell }

const AMOUNT = /^[-+]?(\d[\d,]*)(\.\d+)?$/;
const toNumber = (s: string) => Number(s.replace(/[,\s₹]/g, ""));
/** A percentage as it is typed (4.25) -> the fraction the slab arithmetic uses (0.0425). */
const fraction = (pct: number) => round(pct / 100, 6);

/** Reads a slab entry. Returns null for a blank entry; throws a readable Error for text it cannot read. */
export function readSlabText(text: Cell): SlabPair | null {
  if (text === null || text === undefined) return null;
  if (typeof text === "number") return { slab: 0, type: text }; // an amount: the revenue itself
  const t = String(text).trim();
  if (t === "") return null;
  if (isFormula(t)) return { slab: 0, type: t };
  if (AMOUNT.test(t)) return { slab: 0, type: toNumber(t) };

  const withNote = amountWithNote(t); // 750000 [what it was worked out from]
  if (withNote) return { slab: 0, type: withNote.amount };
  const fromNote = noteFormula(t); // an explanation written in one of the known ways
  if (fromNote) return { slab: 0, type: fromNote };

  const s = t.replace(/\s+/g, " ");
  // 4% of BSP | 4% of TC | 11% of 750000 | 11% of 7,50,000
  let m = /^([\d.,]+)\s*%\s*of\s+(.+)$/i.exec(s);
  if (m && Number.isFinite(toNumber(m[1]))) {
    const frac = fraction(toNumber(m[1]));
    const base = m[2].trim().toUpperCase();
    if (base === "BSP") return { slab: frac, type: "%BSP" };
    if (base === "TC") return { slab: frac, type: "%TC" };
    if (AMOUNT.test(m[2].trim())) return { slab: frac, type: `=Slab*${toNumber(m[2])}-OnFormDiscountPSF*Area` };
    throw new Error(`"of ${m[2]}": use BSP, TC or an amount (for example 11% of 750000)`);
  }
  // 250 psf | 500000 fix | tlc 3000000 | lpsf 1200 | lpsfb 1200 (the type may come before or after the number)
  m = /^([\d.,]+)\s*(psf|fix|tlc|lpsfb|lpsf)$/i.exec(s) ?? /^(psf|fix|tlc|lpsfb|lpsf)\s*([\d.,]+)$/i.exec(s);
  if (m) {
    const [a, b] = [m[1], m[2]];
    const numTxt = /^[\d.,]+$/.test(a) ? a : b;
    const kind = (numTxt === a ? b : a).toUpperCase();
    if (Number.isFinite(toNumber(numTxt))) return { slab: toNumber(numTxt), type: kind };
  }
  throw new Error(`Cannot read the slab "${t}". Examples: 4% of BSP, 4% of TC, 11% of 750000, 250 psf, 500000 fix, tlc 3000000, lpsf 1200, lpsfb 1200, or a formula starting with =`);
}

const fmt = (n: number) => String(round(n, 6));
const pctText = (frac: number) => `${fmt(round(frac * 100, 4))}%`;

/** The readable entry for an old slab + slab type pair. Returns "" when the pair gives no revenue (blank type with a slab),
 *  and null when the pair cannot be written as text (the caller reports it). */
export function slabToText(slab: Cell, slabType: Cell): string | null {
  const sl = round(N(slab), 6);
  if (typeof slabType === "number") return String(slabType); // the amount as it is, every decimal kept
  const ty = typeof slabType === "string" ? slabType.trim() : "";
  if (ty === "") return sl === 0 ? "0" : ""; // a blank type with no slab is a zero revenue; with a slab it gives no revenue
  if (isFormula(ty)) return ty;
  if (AMOUNT.test(ty)) return String(toNumber(ty)); // a number saved as text
  switch (ty.toUpperCase()) {
    case "%BSP": return `${pctText(sl)} of BSP`;
    case "%TC": return `${pctText(sl)} of TC`;
    case "PSF": return `${fmt(sl)} psf`;
    case "FIX": return `${fmt(sl)} fix`;
    case "TLC": return `${fmt(sl)} tlc`;
    case "LPSF": return `${fmt(sl)} lpsf`;
    case "LPSFB": return `${fmt(sl)} lpsfb`;
    default: return null;
  }
}

/** The pair slabValue should use for a booking: when SlabType is blank and the slab cell holds an entry (for example
 *  "11% of 750000", or just an amount), that entry is read; otherwise the two columns are used as they are. */
export function slabPair(slab: Cell, slabType: Cell): SlabPair {
  const blankType = slabType === null || slabType === undefined || String(slabType).trim() === "";
  if (blankType && slab !== null && slab !== undefined && String(slab).trim() !== "") {
    try { const p = readSlabText(slab); if (p) return p; } catch { /* unreadable text: treated as a blank slab type, as before */ }
  }
  return { slab, type: slabType };
}
