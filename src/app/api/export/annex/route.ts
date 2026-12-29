import { currentUser } from "@/lib/auth";
import { computedBookings } from "@/lib/data";
import JSZip from "jszip";
import { inArray, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { EXP_LINES, annexFiles, annexWorkbook, asShown } from "@/lib/annexExcel";
import { XLSX_TYPE, stampDate } from "@/lib/excelExport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BOOKINGS = 200;

/**
 * Annexure of the ticked bookings. output=sheets: one file, a sheet each. output=files: a separate file each (sent as a zip).
 * The bookings in "club" are added into one column, which is one sheet / one file. Master / Admin.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  if (user.role !== "master" && user.role !== "admin") return new Response("Not allowed", { status: 403 });
  const form = await req.formData();
  const list = (key: string) => [...new Set(String(form.get(key) ?? "").split(",").map((x) => x.trim()).filter(Boolean))];
  const ids = list("ids");
  const club = list("club").filter((id) => ids.includes(id));
  const separate = form.get("output") === "files";
  if (!ids.length) return new Response("Tick at least one booking", { status: 400 });
  if (club.length === 1) return new Response("Club two or more bookings, or none", { status: 400 });
  if (ids.length > MAX_BOOKINGS) return new Response(`Tick at most ${MAX_BOOKINGS} bookings at a time`, { status: 400 });
  const byId = new Map((await computedBookings()).map((r) => [String(r.BkgID), r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) return new Response(`Not found in Bkg: ${missing.join(", ")}`, { status: 400 });
  const db = await getDb();
  const exp = await db.select({ bkgId: s.expEntries.bkgId, head: s.expEntries.head, mode: s.expEntries.mode, rp: s.expEntries.rp, gross: s.expEntries.gross })
    .from(s.expEntries).where(inArray(sql`upper(${s.expEntries.bkgId})`, ids.map((id) => id.toUpperCase())));
  const rows = ids.map((id) => ({ ...asShown(byId.get(id)!), [EXP_LINES]: exp.filter((e) => String(e.bkgId).toUpperCase() === id.toUpperCase()) }));
  const send = (data: Uint8Array, type: string, name: string) =>
    new Response(new Uint8Array(data), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"` } });
  const label = `Annexure ${ids.length === 1 ? ids[0].replace(/[^\w-]/g, "") : `${ids.length} bookings`} ${stampDate()}`;
  if (!separate) return send(await annexWorkbook(rows, club), XLSX_TYPE, `${label}.xlsx`);
  const files = await annexFiles(rows, club);
  if (files.length === 1) return send(files[0].data, XLSX_TYPE, files[0].name); // nothing to zip
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.data);
  return send(await zip.generateAsync({ type: "uint8array" }), "application/zip", `${label}.zip`);
}
