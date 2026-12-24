import type ExcelJS from "exceljs";

/** The values the Action column of an Emp upload accepts (blank = reference row). */
export const EMP_ACTION_CHOICES = ["New", "Change", "Correct", "Exit", "Rejoin"] as const;

/** Drop-down of the Emp actions on an Action column, from row 2 down to `lastRow` (leave room for new rows added at the bottom). */
export function addEmpActionList(ws: ExcelJS.Worksheet, col: number, lastRow: number) {
  const letter = ws.getColumn(col).letter;
  (ws as unknown as { dataValidations: { add: (range: string, rule: ExcelJS.DataValidation) => void } }).dataValidations.add(`${letter}2:${letter}${Math.max(lastRow, 2)}`, {
    type: "list",
    allowBlank: true,
    formulae: [`"${EMP_ACTION_CHOICES.join(",")}"`],
    showErrorMessage: true,
    errorStyle: "stop",
    errorTitle: "Action",
    error: `Pick one of ${EMP_ACTION_CHOICES.join(", ")} - or leave blank for a reference row`,
    showInputMessage: true,
    promptTitle: "Action",
    prompt: "Blank = reference only. New / Change / Correct / Exit / Rejoin = applied on upload.",
  });
}

/** Sheet order of Emp history: employees as listed, each one's latest row first (the row an Action goes on). */
export function latestFirst<T extends { emp: string; changeDateFrom: string }>(rows: T[]): T[] {
  const order = new Map<string, number>();
  for (const r of rows) if (!order.has(r.emp)) order.set(r.emp, order.size);
  return [...rows].sort((a, b) => order.get(a.emp)! - order.get(b.emp)! || b.changeDateFrom.localeCompare(a.changeDateFrom));
}
