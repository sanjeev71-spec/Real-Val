import ExcelJS from "exceljs";
import { currentUser } from "@/lib/auth";
import { BR_COLUMNS, BR_FIELDS, builderReceivable, type BrTotals } from "@/lib/builderReceivable";
import { XLSX_TYPE } from "@/lib/excelExport";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The Builder receivable report on screen (same filters), as .xlsx in whole rupees. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303); // signed out (sessions last 12 hours): sign in again
  if ((user.role !== "master" && user.role !== "admin")) return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const r = await builderReceivable({ builder: sp.get("builder") ?? undefined, project: sp.get("project") ?? undefined, director: sp.get("director") ?? undefined, show: sp.get("show") ?? undefined });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Builder receivable");
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  ws.addRow([`${COMPANY.key === "trpl" ? "TRPL" : "RealV"} - Builder receivable as on ${today}`]).font = { bold: true, size: 13 };
  ws.addRow([`Live and Not Live bookings. Earned = revenue payable on the RA basis; Pending due = Earned - receipts (Client money, Brokerage, NOC, Billing; less Builder paid, shown positive); Billed outstanding = billed (net of GST/TDS) not yet paid.${(sp.get("show") ?? "pending") !== "all" ? " Only bookings with something due." : ""}`]);
  ws.addRow([]);
  const head = ws.addRow(["Builder / Project / Booking", "Client", "Unit", "Director", "Status", "RC / RA", "RA %", ...BR_COLUMNS.map(([, h]) => h)]);
  head.font = { bold: true };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
  const nums = (t: BrTotals) => BR_FIELDS.map((k) => Math.round(t[k]));
  const put = (cells: (string | number)[], style?: { bold?: boolean; fill?: string }) => {
    const row = ws.addRow(cells);
    if (style?.bold) row.font = { bold: true };
    if (style?.fill) row.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: style.fill! } }; });
    for (let i = 8; i < 8 + BR_FIELDS.length; i++) row.getCell(i).numFmt = "#,##0;(#,##0);-";
  };
  for (const b of r.builders) {
    put([b.name, "", "", "", "", "", "", ...nums(b.tot)], { bold: true, fill: "FFE2E8F0" });
    for (const p of b.projects) {
      put(["   " + p.name, "", "", "", "", "", "", ...nums(p.tot)], { bold: true, fill: "FFF1F5F9" });
      for (const x of p.rows) put(["      " + x.bkgId, x.client, x.unit, x.director, x.status, x.rcra, x.raPct ? `${Math.round(x.raPct * 100)}%` : "", ...nums(x)]);
    }
    put([`Total ${b.name}`, "", "", "", "", "", "", ...nums(b.tot)], { bold: true, fill: "FFE2E8F0" });
  }
  put(["GRAND TOTAL", "", "", "", "", "", "", ...nums(r.total)], { bold: true, fill: "FFFDE68A" });
  [34, 26, 10, 18, 10, 10, 7, ...BR_COLUMNS.map(() => 16)].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: 4, xSplit: 1 }];

  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="Builder-receivable-${today}.xlsx"` } });
}
