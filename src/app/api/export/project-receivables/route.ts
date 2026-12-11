import { currentUser } from "@/lib/auth";
import { computedBookings } from "@/lib/data";
import { XLSX_TYPE, stampDate } from "@/lib/excelExport";
import { projectReceivables, projectReceivablesWorkbook } from "@/lib/projectReceivables";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Project Receivables of the chosen project / builder as an Excel file. Master / Admin. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  if (user.role !== "master" && user.role !== "admin") return new Response("Not allowed", { status: 403 });
  const q = new URL(req.url).searchParams;
  const filter = { project: q.get("project") ?? "", builder: q.get("builder") ?? "" };
  const result = projectReceivables(await computedBookings(), filter);
  const label = (filter.project || filter.builder || "All projects").replace(/[^\w .&()-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const data = await projectReceivablesWorkbook(result, filter, stampDate());
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="Project Receivables ${label} ${stampDate()}.xlsx"` },
  });
}
