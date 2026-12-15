// Readers for the explanations people have written in the CSlab / DSlab / ASlab cell, for example
//   5% + 100000 + 0 PDF      12% of 7250/- + 50% of over 7250/-      6000 + PLC over 2400      2k PSF + 70% of BSP over 22250/-
// Each family is turned into a slab formula (the same formulas slabValue already evaluates), so one explanation gives
// one revenue. Text that matches no family returns null: the caller rejects it, or the entry is written as  amount [explanation].
// X below is the price per sq ft after the inaugural discount: BSPPSF - InaugralDiscountPSF.

/** Booking fields the formulas use; slabVars fills any of them that a booking does not carry with 0. */
export const NOTE_FIELDS = ["Area", "BSPPSF", "InaugralDiscountPSF", "FormRevisedPSF", "AgreementRevisedPSF", "OnFormDiscountPSF", "PLCPSF", "OtherChargesPSF", "PaymentPlanDiscountPSF", "IFMSPSF", "SinkingFundClubPSF", "PowerBackupPSF"];

const NUM = "(\\d+(?:\\.\\d+)?)";
const X = "(BSPPSF-InaugralDiscountPSF)";
const OF = "OnFormDiscountPSF";

/** Lower case, "/-" and rupee signs removed, "11K" -> 11000, "5 Lac" -> 500000. */
export function normaliseNote(text: string): string {
  return text
    .toLowerCase()
    .replace(/₹|\brs\.?/g, "")
    .replace(/\/-/g, "")
    .replace(/,/g, "")
    .replace(/(\d+(?:\.\d+)?)\s*(?:lacs?|lakhs?)\b/g, (_m, n) => String(Number(n) * 100000))
    .replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_m, n) => String(Number(n) * 1000))
    .replace(/\s+/g, " ")
    .trim();
}

const n = (s: string | undefined) => (s === undefined ? 0 : Number(s));
const pct = (s: string) => `${Number(s)}/100`;

type Family = { re: RegExp; make: (m: RegExpExecArray) => string };

const FAMILIES: Family[] = [
  // no revenue
  { re: /^(zero revenue|rev closed out of books|settled as per aj)$/, make: () => "=0" },
  // 5% + 100000 + 0 PDF   |   3%+0+00psf   |   3% + 100000 Incentive   (a percentage of BSP, plus an amount, plus an amount per sq ft)
  {
    re: new RegExp(`^${NUM}%(?:\\s*\\+\\s*${NUM})?(?:\\s*\\+\\s*${NUM}\\s*(?:psf|pdf))?(?:\\s*incentive)?$`),
    make: (m) => `=Area*((${X}-FormRevisedPSF)*${pct(m[1])}-${OF}+FormRevisedPSF+AgreementRevisedPSF)+${n(m[2])}+${n(m[3])}*Area`,
  },
  // LP BSP 5250 + OC 300/- psf + Club 125000+ifms 50/- psf + Power 25K per kw ( 3 kw for 570 and 5 kw for 815 units)
  // The landing price: revenue is what the client pays less what the builder is paid (BSP, other charges, club, IFMS, power backup).
  {
    re: new RegExp(`^lp bsp ${NUM} \\+ oc ${NUM} psf \\+ club ${NUM} ?\\+ ?ifms ${NUM} psf \\+ power ${NUM} per kw \\( ?${NUM} kw for ${NUM} and ${NUM} kw for ${NUM} units ?\\)$`),
    make: (m) => {
      const [kw1, a1, kw2, a2] = [m[6], m[7], m[8], m[9]];
      const cut = (Number(a1) + Number(a2)) / 2; // an area up to the middle of the two listed sizes uses the first power rating
      const kw = Number(a1) <= Number(a2) ? `IF(Area<=${cut},${kw1},${kw2})` : `IF(Area<=${cut},${kw2},${kw1})`;
      return `=Area*(${X}-${OF}-${m[1]})+Area*(OtherChargesPSF-${m[2]})+(SinkingFundClubPSF*Area-${m[3]})+Area*(IFMSPSF-${m[4]})+(PowerBackupPSF*Area-${m[5]}*${kw})`;
    },
  },
  // 12% of 7250/- + 50% of over 7250/-   (one rate up to a price per sq ft, another rate above it)
  {
    re: new RegExp(`^${NUM}% of ${NUM} \\+ ${NUM}% of over ${NUM}$`),
    make: (m) => `=Area*(${pct(m[1])}*MIN(${X},${m[2]})+${pct(m[3])}*MAX(${X}-${m[4]},0)-${OF})`,
  },
  // 28000 + 50% of PLC   |   31000 + 100% of PLC + 50% OC   (landing price, plus a share of PLC and of other charges)
  {
    re: new RegExp(`^${NUM} \\+ ${NUM}% of plc(?: \\+ ${NUM}% oc)?$`),
    make: (m) => `=Area*(${X}-${OF}-${m[1]}+${pct(m[2])}*PLCPSF+${m[3] === undefined ? 0 : pct(m[3])}*OtherChargesPSF)`,
  },
  // 6000 + PLC over 2400   |   6000 + PLC   (an amount per sq ft, plus the PLC above a limit)
  {
    re: new RegExp(`^${NUM} \\+ plc(?: over ${NUM})?$`),
    make: (m) => `=Area*(${m[1]}-${OF}+MAX(PLCPSF-${n(m[2])},0))`,
  },
  // 2k PSF + 70% of BSP over 22250/-
  {
    re: new RegExp(`^${NUM} psf \\+ ${NUM}% of bsp over ${NUM}$`),
    make: (m) => `=Area*(${m[1]}-${OF}+${pct(m[2])}*MAX(BSPPSF-${m[3]},0))`,
  },
  // 2.5% of (BSP +PLC)
  {
    re: new RegExp(`^${NUM}% of \\(bsp ?\\+ ?plc\\)$`),
    make: (m) => `=Area*(BSPPSF+PLCPSF)*${pct(m[1])}-Area*${OF}`,
  },
  // 7% of 11K+1K capex   (a rate up to a price per sq ft; everything above it is kept in full)
  {
    re: new RegExp(`^${NUM}% of ${NUM} ?\\+ ?${NUM} capex$`),
    make: (m) => `=Area*(${pct(m[1])}*MIN(${X},${m[2]})+MAX(${X}-${m[2]},0)-${OF})`,
  },
  // 1160 psf on 12K   (an amount per sq ft agreed on a price per sq ft; the revenue moves with the actual price)
  {
    re: new RegExp(`^${NUM} psf on ${NUM}$`),
    make: (m) => `=Area*(${m[1]}+${X}-${m[2]}-${OF})`,
  },
  // 1050 + 500/- sold over and above
  {
    re: new RegExp(`^${NUM} \\+ ${NUM} sold over and above$`),
    make: (m) => `=Area*(${m[1]}+${m[2]}-${OF})`,
  },
  // (15%+22.5%)-500000   |   11%+22.5%- 5 Lac Dent   (two rates on the price per sq ft, less a deduction)
  {
    re: new RegExp(`^\\(?${NUM}% ?\\+ ?${NUM}%\\)? ?- ?${NUM}(?: dent)?$`),
    make: (m) => `=Area*${X}*(${pct(m[1])}+${pct(m[2])})-${m[3]}`,
  },
  // 15% of BSP + 359201 AR not Passed - 499000 Dent for ...
  {
    re: new RegExp(`^${NUM}% of bsp \\+ ${NUM} ar not passed - ${NUM} dent.*$`),
    make: (m) => `=Area*${X}*${pct(m[1])}+${m[2]}-${m[3]}`,
  },
  // 11% + NPV not Passed   (the rate on the price per sq ft, plus the discount that was not passed on to the client)
  {
    re: new RegExp(`^${NUM}% \\+ npv not passed$`),
    make: (m) => `=Area*(${X}*${pct(m[1])}+FormRevisedPSF+PaymentPlanDiscountPSF)`,
  },
];

/** The slab formula (starting with =) for a written explanation, or null when no family fits. */
export function noteFormula(text: string): string | null {
  const t = normaliseNote(text);
  for (const f of FAMILIES) {
    const m = f.re.exec(t);
    if (m) return f.make(m);
  }
  return null;
}

/** "750000 [explanation]" -> the amount and the explanation. */
export function amountWithNote(text: string): { amount: number; note: string } | null {
  const m = /^\s*([-+]?[\d,]+(?:\.\d+)?)\s*\[(.*)\]\s*$/s.exec(text);
  return m ? { amount: Number(m[1].replace(/,/g, "")), note: m[2].trim() } : null;
}
