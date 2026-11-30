"use server";
import { requireUser } from "@/lib/auth";
import { deleteKhatu, parseColumns, saveKhatu } from "@/lib/khatu";

export async function saveKhatuAction(input: { id?: number | null; title: string; columns: string; status: "Draft" | "Final"; state: Record<string, unknown>; summary: Record<string, number> }) {
  const user = await requireUser(["master", "admin"]);
  try {
    const r = await saveKhatu(user, { id: input.id, title: input.title, cols: parseColumns(input.columns), status: input.status === "Final" ? "Final" : "Draft", state: input.state, summary: input.summary });
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function deleteKhatuAction(id: number) {
  await requireUser(["master"]);
  await deleteKhatu(id);
  return { ok: true as const };
}
