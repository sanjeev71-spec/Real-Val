"use server";
import { requireUser } from "@/lib/auth";
import { COMPANY } from "@/lib/company";
import { reconcileExp, reconcileOperations, type ExpFilter } from "@/lib/reco/live";
import type { Result } from "@/lib/reco/grid";
import type { OpsBooking, OpsReceipt } from "@/lib/reco/ops";
import type { StLine } from "@/lib/reco/statement";

export type RecoReply = { ok: true; result: Result } | { ok: false; message: string };

const run = async (f: () => Promise<Result>): Promise<RecoReply> => {
  try { return { ok: true, result: await f() }; } catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Could not reconcile" }; }
};

export async function statementRecoAction(lines: StLine[], filter: ExpFilter, days: number): Promise<RecoReply> {
  await requireUser(["master", "admin"]);
  return run(() => reconcileExp(lines, filter, Math.min(60, Math.max(0, Math.round(days) || 0))));
}

export async function opsRecoAction(file: { bookings: OpsBooking[]; receipts: OpsReceipt[] }, filter: { builder?: string; erps?: string[] }): Promise<RecoReply> {
  await requireUser(["master", "admin"]);
  if (COMPANY.key !== "trpl") return { ok: false, message: "The Operations file belongs to TRPL." };
  return run(() => reconcileOperations(file, filter));
}
