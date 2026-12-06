import { currentUser } from "@/lib/auth";
import { employeesWithCalc } from "@/lib/data";
import { EMP_FILTER_KEYS, filterEmployees } from "@/lib/empFilter";
import { empWorkbook } from "@/lib/excelExport";

export const dynamic = "force-dynamic";

/**
 * Emp table in the same column layout as the Excel Emp sheet (Master and HR only — contains personal data).
 * With the Emp tab's filters in the query string: only the employees shown there, one row each (their latest period).
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303); // signed out (sessions last 12 hours): sign in again
  if ((user.role !== "hr" && user.role !== "master")) return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const f = Object.fromEntries(EMP_FILTER_KEYS.map((k) => [k, sp.get(k) ?? ""]).filter(([, v]) => v));
  const isList = Object.keys(f).length > 0;
  const rows = isList ? (await filterEmployees(f)).shown : await employeesWithCalc();
  const day = new Date().toISOString().slice(0, 10);
  return new Response(await empWorkbook(rows), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${isList ? "Emp-list" : "Emp"}-${day}.xlsx"`,
    },
  });
}
