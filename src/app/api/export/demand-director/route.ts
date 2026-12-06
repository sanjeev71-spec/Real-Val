import JSZip from "jszip";
import { currentUser } from "@/lib/auth";
import { demandRows, pnlDirectorInfo } from "@/lib/data";
import { buildDirectorDemand } from "@/lib/demandPack";
import { demandDirectorList, nameOf } from "@/lib/demandDirector";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const safe = (s: string) => s.replace(/[^A-Za-z0-9 _.-]+/g, "_").trim();

/** Director-wise Demand file(s): ?d=<Name~Code> (repeatable) → one .xlsx, or a .zip with a file per Director when several (d=all: every Director). */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303); // signed out (sessions last 12 hours): sign in again
  if (!["master", "admin", "sales"].includes(user.role)) return new Response("Not allowed", { status: 403 });
  const sales = user.role === "sales";
  const [rows, info] = await Promise.all([demandRows(sales ? user.empCode : null, false), pnlDirectorInfo()]); // sales: own bookings only, as on the Demand page
  const all = demandDirectorList(info, rows, sales).map((d) => d.name);
  const asked = new URL(req.url).searchParams.getAll("d");
  const chosen = asked.includes("all") ? all : asked.filter((d) => all.includes(d));
  if (!chosen.length) return new Response("Choose a Director", { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const asOf = `${today.slice(8, 10)}-${today.slice(5, 7)}-${today.slice(0, 4)}`;
  const files: { name: string; data: Buffer }[] = [];
  for (const d of chosen) files.push({ name: `Demand - ${safe(nameOf(d))} - ${today}.xlsx`, data: await buildDirectorDemand(d, rows, asOf) });
  if (files.length === 1) {
    return new Response(new Uint8Array(files[0].data), { headers: { "Content-Type": XLSX, "Content-Disposition": `attachment; filename="${files[0].name}"` } });
  }
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.data);
  return new Response(await zip.generateAsync({ type: "arraybuffer" }), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="Demand - Director-wise - ${today}.zip"` },
  });
}
