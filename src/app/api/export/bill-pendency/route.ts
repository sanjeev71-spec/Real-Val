import ExcelJS from "exceljs";
import { currentUser } from "@/lib/auth";
import { billPendency, type BpEntry } from "@/lib/billPendency";
import { COMPANY } from "@/lib/company";
import { expWithCalc } from "@/lib/data";
import { XLSX_TYPE, stampDate } from "@/lib/excelExport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const date = (v: string) => (v ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : null);
const NUM = "#,##0;(#,##0);-";

/** The Bill pendency report on screen (same filters), as .xlsx in whole rupees. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  if (user.role !== "master" && user.role !== "admin") return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const today = stampDate();
  const r = billPendency(await expWithCalc(), { builder: sp.get("builder") ?? undefined, project: sp.get("project") ?? undefined, show: sp.get("show") ?? undefined }, today);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Bill pendency");
  ws.addRow([`${COMPANY.key === "trpl" ? "TRPL" : "RealV"} - Bill pendency as on ${today}`]).font = { bold: true, size: 13 };
  ws.addRow(["Billed = Brokerage Recd in Mode Billing; Received = Billed and Recd with the same Bill No; on account = Billed and Recd with a Project but no matching Bill No. Amounts are Gross + GST - TDS."]);
  ws.addRow([]);
  const head = ws.addRow(["Project / Bill No", "Bill date", "Age (days)", "Client", "BkgID", "Director", "Billed", "Received", "Outstanding"]);
  head.font = { bold: true };
  const paint = (row: ExcelJS.Row, argb: string) => row.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb } }; });
  paint(head, "FFD9D9D9");
  const put = (cells: ExcelJS.CellValue[], bold = false, fill?: string) => {
    const row = ws.addRow(cells);
    if (bold) row.font = { bold: true };
    if (fill) paint(row, fill);
    for (const i of [7, 8, 9]) row.getCell(i).numFmt = NUM;
    return row;
  };
  const sums = (a: number, b: number, c: number) => [Math.round(a), Math.round(b), Math.round(c)];
  for (const p of r.projects) {
    put([p.builder ? `${p.project} · ${p.builder}` : p.project, "", "", "", "", "", "", "", ""], true, "FFE2E8F0");
    for (const b of p.bills) {
      const row = put([b.note ? `   ${b.billNo} (${b.note})` : `   ${b.billNo}`, date(b.date), b.age, b.client, b.bkgIds, b.director, ...sums(b.billed, b.received, b.balance)]);
      row.getCell(2).numFmt = "dd-mm-yyyy";
    }
    put([`Bills of ${p.project}`, "", "", "", "", "", ...sums(p.billed, p.received, p.outstanding)], true);
    if (Math.abs(p.onAccount) >= 0.5) put(["Less: received on account", "", "", "", "", "", "", "", -Math.round(p.onAccount)]);
    put([`Net outstanding ${p.project}`, "", "", "", "", "", "", "", Math.round(p.net)], true, "FFF1F5F9");
  }
  put(["TOTAL BILLS", "", "", "", "", "", ...sums(r.total.billed, r.total.received, r.total.outstanding)], true, "FFE2E8F0");
  put(["Less: received on account", "", "", "", "", "", "", "", -Math.round(r.total.onAccount)], true);
  put(["NET OUTSTANDING", "", "", "", "", "", "", "", Math.round(r.total.net)], true, "FFFDE68A");
  [42, 12, 10, 34, 18, 20, 14, 14, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", zoomScale: 90, ySplit: 4, xSplit: 1 }];

  const list = (name: string, rows: (BpEntry & { head?: string })[]) => {
    if (!rows.length) return;
    const s = wb.addWorksheet(name);
    const h = s.addRow(["DocNo", "Pay date", "Head", "Mode", "Bill No", "Project", "Narration", "Amount"]);
    h.font = { bold: true };
    paint(h, "FFD9D9D9");
    for (const e of rows) {
      const row = s.addRow([e.docNo, date(e.date), e.head ?? "Billed and Recd", e.mode, e.billNo, e.project, e.narration, Math.round(e.amount)]);
      row.getCell(2).numFmt = "dd-mm-yyyy";
      row.getCell(8).numFmt = NUM;
    }
    [18, 12, 18, 14, 20, 26, 60, 14].forEach((w, i) => (s.getColumn(i + 1).width = w));
    s.views = [{ state: "frozen", zoomScale: 90, ySplit: 1 }];
  };
  list("On account", r.projects.flatMap((p) => p.onAccountRows));
  list("Not adjusted", r.unadjusted);
  list("Other head", r.otherHead);

  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="Bill-pendency-${today}.xlsx"` } });
}
