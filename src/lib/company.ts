// Per-company settings. One codebase serves RealV and TRPL; the deployment picks one with
// NEXT_PUBLIC_COMPANY=realv|trpl (default realv). Safe to import from server and browser code.
export interface Company {
  key: "realv" | "trpl";
  /** App name in the header, page title and e-mails. */
  name: string;
  /** Legal name used in the form undertaking. */
  legalName: string;
  /** Short label of the sale form: SCD or SIF. */
  form: string;
  formLong: string;
  /** BkgID prefix; new IDs continue from the highest existing one. */
  idPrefix: string;
  idDigits: number;
  /** Employee code at the very top of the chain (the fallback Director). */
  topCode: string;
  /** Value stored in Emp.Company for new employees. */
  empCompany: string;
  /** Example ID for hints. */
  idExample: string;
  /** GST charged on the total cost of a new booking (0.12 = 12%). */
  gstRate: number;
  /** true = GST is a typed amount on the booking (blank = 0), not a calculated column. */
  gstManual: boolean;
  defaultPartners: string[];
  /** true = Project, Unit, Builder, Area and the price-list fields are typed on the booking (masters only suggest them). */
  manualMasters: boolean;
  /** true = DSlab / DSlabType are typed on the booking like CSlab and ASlab (the price list only suggests them for a blank one). */
  manualSlabs: boolean;
  /** true = UnitNo may be blank and the same unit may be on several bookings (no unit checks). */
  freeUnits: boolean;
  /** Seat cost charged per month per seat (0 = not charged yet: the mechanism runs at 0 and reports do not mention seat cost). */
  seatCostPerMonth: number;
  /** false = the dashboard leaves out ShareAmt (RealV: every Director is the top of the chain, so ShareAmt is just CoRev - BrokerAmt - CreditNoteAmt). */
  dashShowShare: boolean;
  /** true = F&F = (DirectorRevenue + Incentives) - Paid Exp; false = F&F = ShareAmt - Paid Exp. */
  ffFromRevenue: boolean;
  /** Exp Head of payments to outside brokers (Broker Paid on the dashboards). */
  brokerHead: string;
  /**
   * Company dashboard: the Director code whose expenses are the company's own, and the people (Name~Code) whose salary
   * goes to the Top management P&L instead. null = no Company dashboard.
   */
  companyDash: { director: string; top: string[] } | null;
  /** Annexure: the two last usage rows. "typed" is entered by hand; "rest" takes what is left of SPD. */
  annexRecdBy: { typed: string; rest: string };
  /** Annexure: Exp modes in which a Comm Paid line counts as paid whichever side (R/P) it is booked on. */
  annexCommModes: string[];
  /** Account summary: Exp Modes (columns) and account heads (rows) always shown, in this order. Others in the data follow. */
  accountModes: string[];
  accountHeads: string[];
}

const COMPANIES: Record<Company["key"], Company> = {
  realv: {
    key: "realv", name: "Realty Vault", legalName: "Realty Vault Pvt. Ltd.", form: "SCD", formLong: "Sale Confirmation Dossier",
    idPrefix: "RV", idDigits: 4, topCode: "200001", empCompany: "RV", idExample: "RV0001", gstRate: 0.12, gstManual: false, manualMasters: false, manualSlabs: true, freeUnits: false, seatCostPerMonth: 0, dashShowShare: false, ffFromRevenue: true, brokerHead: "Outside Broker",
    annexRecdBy: { typed: "Recd by partner", rest: "Recd by RealV" }, annexCommModes: ["spd"], accountModes: [], accountHeads: [],
    companyDash: { director: "200001", top: ["Pratham Goyal~100031", "Pawan Bedi~200001", "Tarun Kumar~100030", "Aditya Goel~200002", "Simran Rastogi~100051"] },
    defaultPartners: ["Pratham Goyal~100031", "Pawan Bedi~200001", "Tarun Kumar~100030", "Aditya Goel~200002"],
  },
  trpl: {
    key: "trpl", name: "Truevisory Realty", legalName: "Truevisory Realty Pvt. Ltd.", form: "SIF", formLong: "Sales Information Form",
    idPrefix: "TRPL", idDigits: 4, topCode: "TV0022", empCompany: "Truevisory Realty Pvt Ltd", idExample: "TRPL5200", gstRate: 0, gstManual: true, manualMasters: true, manualSlabs: true, freeUnits: true, seatCostPerMonth: 5000, dashShowShare: true, ffFromRevenue: false, brokerHead: "Outside Broker", companyDash: null,
    annexRecdBy: { typed: "Recd by Aman Jain", rest: "Recd by Sachin" }, annexCommModes: ["aman jain"],
    accountModes: ["SPD", "GGN-SPD", "Indus-TRPL", "YES-TRPL", "CIH-TRPL", "Aman Jain", "Builder Chq", "TV-Indus", "TV-CIH", "IC-SPD", "Bank-TV", "NOC"],
    accountHeads: ["Recd From Client", "Form Revised", "Brokerage Recd", "Additional Brokerage", "Misc Income", "IC", "Loan", "Contra", "Builder Deposit", "Comm Paid",
      "Outside Broker", "Client Discount", "Salary Paid", "F&F", "Incentive", "Office Exp", "Drawings", "Refund", "Advtg", "Car", "Rent", "Capital", "GST Payable", "TDS Paid",
      "Loan Taken", "Loan Given", "Electricity", "Travel", "RERA Exp", "Security Deposit", "Property", "Cost Adjusted", "Seat Cost", "?", "? Sachin"],
    defaultPartners: ["Aman Jain~TV0022"],
  },
};

const key = (process.env.NEXT_PUBLIC_COMPANY === "trpl" ? "trpl" : "realv") as Company["key"];
export const COMPANY: Company = COMPANIES[key];
export const idPattern = new RegExp(`^${COMPANY.idPrefix}\\d{${COMPANY.idDigits},}$`);

/** true once seat cost is charged (seatCostPerMonth > 0): only then do the dashboard, P&L and downloads show it. */
/** F&F of a Director from their DirectorRevenue + Incentives or their ShareAmt (per company), less paid expenses. */
export const ffOf = (revInc: number, share: number, exp: number) => (COMPANY.ffFromRevenue ? revInc : share) - exp;
/** How F&F is worked out, for headings (ASCII minus, also used in Excel downloads). */
export const FF_LABEL = COMPANY.ffFromRevenue ? "F&F (DirectorRevenue + Incentives - Paid Exp)" : "F&F (ShareAmt - Paid Exp)";

export const SEAT_CHARGED = COMPANY.seatCostPerMonth > 0;
