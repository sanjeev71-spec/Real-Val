import ExcelJS from "exceljs";
import { currentUser } from "@/lib/auth";
import { COMPANY } from "@/lib/company";
import { expWithCalc } from "@/lib/data";
import { XLSX_TYPE, stampDate } from "@/lib/excelExport";
import { nocBalance, type NocSums } from "@/lib/nocBalance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const date = (v: string) => (v ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : null);
const NUM = "#,##0;(#,##0);-";

/** The NOC balance report on screen (same filters), as .xlsx in whole rupees, with the Exp lines behind it. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  if (user.role !== "master" && user.role !== "admin") return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const today = stampDate();
  const r = nocBalance(await expWithCalc(), { builder: sp.get("builder") ?? undefined, project: sp.get("project") ?? undefined, show: sp.get("show") ?? undefined }, today);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("NOC balance");
  ws.addRow([`${COMPANY.key === "trpl" ? "TRPL" : "RealV"} - NOC balance as on ${today}`]).font = { bold: true, size: 13 };
  ws.addRow(["NOC No from Bill No (else Doc No). Receipts +, payments in brackets; WIP / Missing without a NOC No are netted per booking. NOCs with nothing pending are left out. Amounts are Gross."]);
  ws.addRow([]);
  const paint = (row: ExcelJS.Row, argb: string) => row.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb } }; });
  const head = ws.addRow(["Project / NOC No", "First date", "Age (days)", "Client", "BkgID", "Brokerage Recd", "Builder Deposit", "Cost Adjusted", "Other heads", "NOC balance", "WIP balance"]);
  head.font = { bold: true };
  paint(head, "FFD9D9D9");
  const sums = (s: NocSums) => [s.brokerage, s.deposit, s.adjusted, s.other, s.noc, s.wip].map((v) => Math.round(v));
  const put = (cells: ExcelJS.CellValue[], bold = false, fill?: string) => {
    const row = ws.addRow(cells);
    if (bold) row.font = { bold: true };
    if (fill) paint(row, fill);
    for (const i of [6, 7, 8, 9, 10, 11]) row.getCell(i).numFmt = NUM;
    return row;
  };
  for (const p of r.projects) {
    put([p.builder ? `${p.project} · ${p.builder}` : p.project, "", "", "", "", "", "", "", "", "", ""], true, "FFE2E8F0");
    for (const i of p.nocs) {
      const row = put([i.note ? `   ${i.nocNo} (${i.note})` : `   ${i.nocNo}`, date(i.date), i.age, i.clients.join(", "), i.bkgIds.join(", "), ...sums(i)]);
      row.getCell(2).numFmt = "dd-mm-yyyy";
    }
    put([`Total ${p.project} (${p.nocs.length})`, "", "", "", "", ...sums(p)], true, "FFF1F5F9");
  }
  put([`TOTAL (${r.count})`, "", "", "", "", ...sums(r.total)], true, "FFFDE68A");
  [42, 12, 10, 34, 18, 16, 16, 16, 14, 14, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", zoomScale: 90, ySplit: 4, xSplit: 1 }];

  const s = wb.addWorksheet("Lines");
  const h = s.addRow(["NOC No", "DocNo", "Pay date", "Head", "Mode", "R/P", "Amount", "Project", "BkgID", "Client", "Narration"]);
  h.font = { bold: true };
  paint(h, "FFD9D9D9");
  for (const p of r.projects) for (const i of p.nocs) for (const l of i.lines) {
    const row = s.addRow([i.nocNo, l.docNo, date(l.date), l.head, l.mode, l.rp, Math.round(l.amount), l.project, l.bkgId, l.client, l.narration]);
    row.getCell(3).numFmt = "dd-mm-yyyy";
    row.getCell(7).numFmt = NUM;
  }
  [22, 18, 12, 18, 12, 10, 14, 24, 12, 28, 50].forEach((w, i) => (s.getColumn(i + 1).width = w));
  s.views = [{ state: "frozen", zoomScale: 90, ySplit: 1, xSplit: 1 }];
  s.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 11 } };

  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="NOC-balance-${today}.xlsx"` } });
}
