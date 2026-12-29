import { currentUser } from "@/lib/auth";
import { accountSummary } from "@/lib/accountSummary";
import { accountSummaryWorkbook } from "@/lib/accountSummaryExcel";
import { getDb, schema as s } from "@/lib/db";
import { XLSX_TYPE, stampDate } from "@/lib/excelExport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The Account summary on screen (same dates), as .xlsx. Master / Admin. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  if (user.role !== "master" && user.role !== "admin") return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const db = await getDb();
  const e = s.expEntries;
  const entries = await db.select({ payDate: e.payDate, valueDate: e.valueDate, mode: e.mode, head: e.head, rp: e.rp, gross: e.gross }).from(e);
  const r = accountSummary(entries, { from: sp.get("from") ?? "", to: sp.get("to") ?? "", basis: sp.get("basis") ?? "", modes: sp.getAll("mode") });
  return new Response(new Uint8Array(await accountSummaryWorkbook(r)), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="Mode Wise Summary ${stampDate()}.xlsx"` },
  });
}
