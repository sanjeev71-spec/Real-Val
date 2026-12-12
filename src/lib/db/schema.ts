import { sql } from "drizzle-orm";
import {
  boolean, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["master", "admin", "sales", "hr"]);
export const submissionStatus = pgEnum("submission_status", [
  "pending_admin", // sales user submitted, waiting for an Admin
  "pending_master", // admin approved (or admin submitted), waiting for Master
  "returned", // sent back to the submitter for changes
  "rejected",
  "approved", // written to Bkg
]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: roleEnum("role").notNull(),
  empCode: text("emp_code"), // "Name~Code" as in Emp
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const otpCodes = pgTable("otp_codes", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("otp_email_idx").on(t.email)]);

// ---- masters (mirrors the Excel Master / Emp / Exp sheets)
export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  seq: integer("seq").notNull(), // row order in Excel (matters for first-match lookups)
  emp: text("emp").notNull(),
  reportingHead: text("reporting_head").notNull(),
  revShare: doublePrecision("rev_share"),
  expShare: doublePrecision("exp_share"),
  branch: text("branch"),
  status: text("status"),
  type: text("type"),
  designation: text("designation"),
  email: text("email"), // Personal Mail ID
  changeDateFrom: date("change_date_from").notNull(),
  changeDateTo: date("change_date_to"), // null = current period (treated as today)
  exitDate: date("exit_date"), // DOExit/Change — set on the period that was closed
  applicable: text("applicable"), // Y/N — seat cost applies
  gender: text("gender"),
  doj: date("doj"),
  company: text("company"),
  department: text("department"),
  remarks: text("remarks"),
  seatChargeStart: date("seat_charge_start"),
  // personal data — visible to Master and HR only
  mobile: text("mobile"),
  dob: date("dob"),
  salary: text("salary"),
  minSalary: text("min_salary"),
  fatherName: text("father_name"),
  motherName: text("mother_name"),
  permanentAddress: text("permanent_address"),
  currentAddress: text("current_address"),
  pan: text("pan"),
  aadhaar: text("aadhaar"),
  bankName: text("bank_name"),
  bankAccount: text("bank_account"),
  ifsc: text("ifsc"),
  // derived on every Emp change (and daily for open periods) - replaces the Excel EmpChainMap / Emp formulas
  director: text("director"), // Director as of the period start, "Name~Code"
  chainPath: text("chain_path"), // reporting-head codes upwards from the period start, e.g. TV0015>TV0022
  daysWorked: integer("days_worked"),
  manMonths: doublePrecision("man_months"),
  seatCost: doublePrecision("seat_cost"),
  derivedOn: date("derived_on"),
}, (t) => [index("emp_emp_idx").on(t.emp)]);

export const expEntries = pgTable("exp_entries", {
  id: serial("id").primaryKey(),
  docNo: text("doc_no"), // line number of the document, e.g. NOC-0419-07
  docBase: text("doc_base"), // the document: NOC-0419 (= docNo for a one-line document)
  lineNo: integer("line_no"),
  payDate: date("pay_date"),
  valueDate: date("value_date"),
  head: text("head"),
  mode: text("mode"),
  rp: text("rp"),
  gross: doublePrecision("gross"),
  gst: doublePrecision("gst"),
  tds: doublePrecision("tds"),
  branch: text("branch"),
  bkgId: text("bkg_id"),
  project: text("project"),
  narration: text("narration"),
  remarks: text("remarks"),
  emp: text("emp"), // "Name~Code"; defaults from the booking, can be changed
  relatedEmpName: text("related_emp_name"),
  expMonth: text("exp_month"), // yyyy-mm typed on upload; blank = taken from PayDate
  billNo: text("bill_no"), // bill / invoice number (Mode Billing); the document number stays automatic
  // cheque / UTR details (used when Mode = Chq)
  purpose: text("purpose"),
  paymentMode: text("payment_mode"),
  instrNo: text("instr_no"),
  instrDate: date("instr_date"),
  chqBank: text("bank_name"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
}, (t) => [index("exp_bkg_idx").on(t.bkgId), uniqueIndex("exp_docno_idx").on(t.docNo), index("exp_docbase_idx").on(t.docBase)]);

/** Mode master — the dropdown for Exp Mode. */
export const modes = pgTable("modes", {
  name: text("name").primaryKey(),
  active: boolean("active").notNull().default(true),
});

/** Admin/HR changes to Exp and Emp that wait for Master approval. */
export const changeRequests = pgTable("change_requests", {
  id: serial("id").primaryKey(),
  entity: text("entity").notNull(), // exp | emp
  action: text("action").notNull(), // exp: create|update|delete   emp: create|change|correct|exit
  targetId: integer("target_id"), // exp_entries.id or employees.id
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  before: jsonb("before").$type<Record<string, unknown> | null>(),
  status: text("status").notNull(), // pending | approved | rejected | returned
  requestedBy: integer("requested_by").notNull(),
  decidedBy: integer("decided_by"),
  comment: text("comment"),
  resultRef: text("result_ref"), // e.g. DocNo or Emp code created
  lastNudgeAt: timestamp("last_nudge_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (t) => [index("cr_status_idx").on(t.status)]);

// One row per project: its Builder and Location.
export const projects = pgTable("projects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  location: text("location"),
  builder: text("builder"),
}, (t) => [uniqueIndex("projects_name_uq").on(t.name)]);

export const inventory = pgTable("inventory", {
  id: serial("id").primaryKey(),
  project: text("project").notNull(),
  unitNo: text("unit_no").notNull(),
  area: doublePrecision("area"),
}, (t) => [uniqueIndex("inv_unit_idx").on(t.project, t.unitNo)]);

export const priceList = pgTable("price_list", {
  id: serial("id").primaryKey(),
  project: text("project").notNull(),
  dateFrom: date("date_from").notNull(),
  dateTo: date("date_to"), // null = open-ended (Excel used TODAY())
  bsp: doublePrecision("bsp"),
  oc: doublePrecision("oc"),
  paymentPlan: text("payment_plan"),
  slab: doublePrecision("slab"), // DSlab
  slabType: text("slab_type"), // DSlabType
  structureDate: date("structure_date"),
  possessionDate: date("possession_date"),
});

export const rcRa = pgTable("rc_ra", {
  name: text("name").primaryKey(),
  rc: doublePrecision("rc"),
  ra: doublePrecision("ra"),
});

export const expHeads = pgTable("exp_heads", {
  head: text("head").primaryKey(),
  type: text("type"),
});

export const overrideRules = pgTable("override_rules", {
  id: serial("id").primaryKey(),
  overrideEmployee: text("override_employee").notNull(),
  sharePct: doublePrecision("share_pct"),
  branch: text("branch"),
  excludeDirector: text("exclude_director"),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  active: text("active"),
  targetDirector: text("target_director"),
  targetDownline: text("target_downline"),
});

// ---- Bkg: input columns only (keyed by the Excel headers); calculated columns are computed on read.
export const bookings = pgTable("bookings", {
  id: serial("id").primaryKey(),
  bkgId: text("bkg_id").notNull().unique(),
  data: jsonb("data").$type<Record<string, string | number | null>>().notNull(),
  source: text("source").notNull(), // scd | bulk | excel
  submissionId: integer("submission_id"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("bkg_project_unit_idx").on(sql`(${t.data}->>'Project')`, sql`(${t.data}->>'UnitNo')`),
  index("bkg_emp_idx").on(sql`(${t.data}->>'Emp')`),
]);

// ---- SCD submissions and their approval trail
export const submissions = pgTable("submissions", {
  id: serial("id").primaryKey(),
  data: jsonb("data").$type<Record<string, string | number | null>>().notNull(),
  status: submissionStatus("status").notNull(),
  submittedBy: integer("submitted_by").notNull(),
  bkgId: text("bkg_id"),
  lastNudgeAt: timestamp("last_nudge_at", { withTimezone: true }),
  superiorEmail: text("superior_email"),
  superiorTokenHash: text("superior_token_hash"),
  superiorTokenExpires: timestamp("superior_token_expires", { withTimezone: true }),
  superiorDecision: text("superior_decision"), // approved | rejected
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sub_status_idx").on(t.status)]);

export const approvalEvents = pgTable("approval_events", {
  id: serial("id").primaryKey(),
  submissionId: integer("submission_id").notNull(),
  actorUserId: integer("actor_user_id"),
  actorLabel: text("actor_label").notNull(),
  action: text("action").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("evt_sub_idx").on(t.submissionId)]);

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  action: text("action").notNull(),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Yearly targets per employee; spread equally over the months by the Projection report. */
export const projections = pgTable("projections", {
  id: serial("id").primaryKey(),
  year: integer("year").notNull(),
  seq: integer("seq").notNull().default(0),
  empCode: text("emp_code").notNull(),
  manMonths: doublePrecision("man_months"),
  bkgCount: doublePrecision("bkg_count"),
  directorRevenue: doublePrecision("director_revenue"),
  remarks: text("remarks"),
}, (t) => [index("proj_year_idx").on(t.year)]);

/** A half-entered Exp document saved by its author (header + lines as typed). */
export const expDrafts = pgTable("exp_drafts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  title: text("title").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("draft_user_idx").on(t.userId)]);

/** Files attached to an Exp document (cheque image, NOC copy ...). The file is kept base64-encoded in the database. */
export const expAttachments = pgTable("exp_attachments", {
  id: serial("id").primaryKey(),
  docBase: text("doc_base").notNull(),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: text("data").notNull(),
  uploadedBy: integer("uploaded_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("att_doc_idx").on(t.docBase)]);

/** Clean-up proposals shown to the Master; nothing changes until a proposal is approved. */
export const cleanupRuns = pgTable("cleanup_runs", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
  affected: integer("affected").notNull().default(0),
  appliedBy: integer("applied_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * Last known state of every booking (what the event sync compares against). parts = per Director code:
 * [DirectorRevenue + incentives, ShareAmt, ShareAmt x RA%] the way the Director-wise P&L counts them.
 */
export const bookingSnapshots = pgTable("booking_snapshots", {
  bkgId: text("bkg_id").primaryKey(),
  status: text("status"),
  sold: boolean("sold").notNull(),
  raClosed: boolean("ra_closed").notNull(),
  director: text("director"),
  parts: jsonb("parts").$type<Record<string, [number, number, number]>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What happened to a booking and when: booked, cancel, reinstate, RA close / reopen, revision, transfer, status.
 * One row per Director whose figures moved (rev / share / shareRA are the change, + or -); marker events carry zeros.
 * captured_on = the day the site saw the change (never edited); effective_date = the month it counts in (Master / Admin may correct it).
 */
export const bookingEvents = pgTable("booking_events", {
  id: serial("id").primaryKey(),
  grp: text("grp").notNull(), // the rows of one change share this key (a date correction moves them together)
  bkgId: text("bkg_id").notNull(),
  kind: text("kind").notNull(),
  director: text("director"), // Name~Code whose figures moved
  rev: doublePrecision("rev").notNull().default(0),
  share: doublePrecision("share").notNull().default(0),
  shareRA: doublePrecision("share_ra").notNull().default(0),
  detail: text("detail"),
  effectiveDate: date("effective_date").notNull(),
  capturedOn: date("captured_on").notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
  dateConfirmed: boolean("date_confirmed").notNull().default(true), // false = guessed when the history was filled in: please confirm
  source: text("source").notNull(), // site | history
  originalEffective: date("original_effective"),
  correctedBy: integer("corrected_by"),
  correctedAt: timestamp("corrected_at", { withTimezone: true }),
}, (t) => [index("bev_bkg_idx").on(t.bkgId), index("bev_eff_idx").on(t.effectiveDate), index("bev_grp_idx").on(t.grp)]);

/** Saved Khatu annexures (how the SPD of each booking was used): the booking columns, typed overrides and a copy of the figures at the last save. */
export const khatuAnnexures = pgTable("khatu_annexures", {
  id: serial("id").primaryKey(),
  caseNo: text("case_no").notNull().unique(),
  title: text("title").notNull().default(""),
  columns: text("columns").notNull(), // "TRPL662, TRPL995+TRPL1002, ..."
  status: text("status").notNull().default("Draft"), // Draft | Final
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  summary: jsonb("summary").$type<Record<string, number>>().notNull(),
  createdBy: integer("created_by"),
  updatedBy: integer("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
