// Shared by the Annexure server code and page (safe in the browser).
import { COMPANY } from "./company";

export const USAGE_ROWS = [
  { key: "comm", label: "Comm Paid" },
  { key: "broker", label: "Broker Paid" },
  { key: "builder", label: "Builder Paid" },
  { key: "refund", label: "Refund to Client" },
  { key: "ft", label: "Transferred out (FT)" },
  { key: "other", label: "Other payments" },
  { key: "aman", label: COMPANY.annexRecdBy.typed }, // typed by hand
  { key: "sachin", label: COMPANY.annexRecdBy.rest }, // what is left of SPD
] as const;
export type UsageKey = (typeof USAGE_ROWS)[number]["key"];
