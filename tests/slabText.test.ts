import { describe, expect, it } from "vitest";
import { readSlabText, slabPair, slabToText } from "../src/lib/calc/slabText";
import { slabValue } from "../src/lib/calc/booking";

// TRPL4757: Area x (BSPPSF - InaugralDiscountPSF) = 1,040,000; CoRev = 11% of 750000 - OnFormDiscountPSF x Area
const p = { A: 1000, b: 1300, ig: 260, NP: 0, Sc: 0, fr: 0, AR: 0, of: 50, TC: 1200 };
const value = (text: string) => { const q = slabPair(text, ""); return slabValue(p, typeof q.slab === "number" ? q.slab : 0, q.type, { Area: p.A, OnFormDiscountPSF: p.of }); };

describe("one readable slab entry", () => {
  it("works out 11% of 750000 less the on-form discount", () => {
    expect(value("11% of 750000")).toBe(0.11 * 750000 - 50 * 1000);
    expect(value("11% of 7,50,000")).toBe(0.11 * 750000 - 50 * 1000);
  });
  it("reads the old types", () => {
    expect(value("4% of BSP")).toBe(slabValue(p, 0.04, "%BSP"));
    expect(value("4% of TC")).toBe(slabValue(p, 0.04, "%TC"));
    expect(value("250 psf")).toBe(slabValue(p, 250, "PSF"));
    expect(value("500000 fix")).toBe(slabValue(p, 500000, "FIX"));
    expect(value("tlc 3000000")).toBe(slabValue(p, 3000000, "TLC"));
    expect(value("lpsf 1200")).toBe(slabValue(p, 1200, "LPSF"));
    expect(value("lpsfb 1200")).toBe(slabValue(p, 1200, "LPSFB"));
    expect(value("750000")).toBe(750000);
  });
  it("turns an old slab + type into the same text and back", () => {
    for (const [slab, type] of [[0.0425, "%BSP"], [0.04, "%TC"], [250, "PSF"], [500000, "FIX"], [3000000, "TLC"], [1200, "LPSF"], [1200, "LPSFB"]] as const) {
      const text = slabToText(slab, type)!;
      expect(value(text)).toBe(slabValue(p, slab, type));
    }
  });
  it("says what it cannot read", () => {
    expect(() => readSlabText("11% of the moon")).toThrow(/use BSP, TC or an amount/);
    expect(() => readSlabText("about five percent")).toThrow(/Cannot read the slab/);
  });
  it("leaves the old two columns alone when a slab type is typed", () => {
    expect(slabPair(0.04, "%BSP")).toEqual({ slab: 0.04, type: "%BSP" });
  });
});

// Explanations written in the slab cell, each checked against the revenue that was worked out by hand for a real booking.
import { evalSlabFormula } from "../src/lib/calc/slabFormula";
import { noteFormula } from "../src/lib/calc/slabNotes";

describe("explanations in the slab cell", () => {
  const vars = (o: Record<string, number>) => ({ Area: 0, BSPPSF: 0, InaugralDiscountPSF: 0, FormRevisedPSF: 0, AgreementRevisedPSF: 0, OnFormDiscountPSF: 0, PLCPSF: 0, OtherChargesPSF: 0, PaymentPlanDiscountPSF: 0, IFMSPSF: 0, SinkingFundClubPSF: 0, PowerBackupPSF: 0, ...o });
  const worth = (note: string, o: Record<string, number>) => evalSlabFormula(noteFormula(note)!, vars(o));

  it("N% + amount + amount psf", () => {
    // ICTV123: 1138 sq ft at BSP 9601
    expect(worth("5% + 100000 + 0 PDF", { Area: 1138, BSPPSF: 9601 })).toBeCloseTo(646296.9, 1);
    expect(worth("4% + 80000", { Area: 1138, BSPPSF: 9601 })).toBeCloseTo(517037.52, 1);
    expect(worth("3.0% + 99K", { Area: 1537, BSPPSF: 3278.8100195185425 })).toBeCloseTo(250186, 0);
  });
  it("tiers: one rate up to a price per sq ft, another above it", () => {
    expect(worth("12% of 7250/- + 50% of over 7250/-", { Area: 409, BSPPSF: 7500, InaugralDiscountPSF: 125.91687041564819 })).toBeCloseTo(381205, 0);
    expect(worth("12% of 7250/- + 200% of over 7250/-", { Area: 834, BSPPSF: 7500, InaugralDiscountPSF: 200 })).toBeCloseTo(808980, 0);
  });
  it("PSF + PLC, landing price + PLC, PSF + share of BSP over a limit", () => {
    expect(worth("6000 + PLC over 2400", { Area: 176.43, BSPPSF: 29000, OnFormDiscountPSF: 3000, PLCPSF: 2600 })).toBeCloseTo(564576, 0);
    expect(worth("28000 + 50% of PLC", { Area: 111, BSPPSF: 35500, OnFormDiscountPSF: 4000 })).toBeCloseTo(388500, 0);
    expect(worth("2k PSF + 70% of BSP over 22250/-", { Area: 100, BSPPSF: 25000 })).toBeCloseTo(392500, 0);
  });
  it("two rates less a deduction, and the landing-price note", () => {
    expect(worth("(15%+22.5%)-500000", { Area: 320, BSPPSF: 11990, InaugralDiscountPSF: 2815 })).toBeCloseTo(601000, 0);
    expect(worth("LP BSP 5250 + OC 300/- psf + Club 125000+ifms 50/- psf + Power 25K per kw ( 3 kw for 570 and 5 kw for 815 units)",
      { Area: 570, BSPPSF: 6599, OtherChargesPSF: 300, IFMSPSF: 50, PowerBackupPSF: 75000 / 570, SinkingFundClubPSF: 125000 / 570 })).toBeCloseTo(768930, 0);
  });
  it("zero revenue notes, amount [note], and what it cannot read", () => {
    expect(worth("Zero Revenue", {})).toBe(0);
    expect(slabPair("750000 [3 months free brokerage]", "").type).toBe(750000);
    expect(noteFormula("something nobody wrote before")).toBeNull();
    expect(() => readSlabText("something nobody wrote before")).toThrow(/Cannot read the slab/);
  });
});
