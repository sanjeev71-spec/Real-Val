// A statement in PDF: the words and their places on each page are turned back into rows and columns. Pure.
// Written for Tally bank books / ledgers; a bank statement with one heading line (Date ... Debit / Credit) reads the same way.
// Scanned pages have no words and cannot be read.
import { amount, isoDate, type Cell, type Grid } from "./grid";

/** One piece of text: x = left edge, y = distance from the top of the page, w = width, h = letter height. */
export interface PdfWord { x: number; y: number; w: number; h: number; str: string }

export interface PdfStatement {
  /** heading row first, then one row for each entry; amounts are numbers, dates are filled on every row */
  grid: Grid;
  /** a bank / cash book of Tally, where the Debit column is money coming in */
  bankBook: boolean;
  /** how the entries read compare with the totals printed in the statement ("" when it prints none) */
  check: { ok: boolean; text: string } | null;
}

type Kind = "date" | "money" | "text";
interface Column { name: string; kind: Kind; x: number; right: number }
interface Piece { x: number; right: number; h: number; str: string }

const MONEY = /^\(?-?[\d,]+\.\d{2}\)?(\s?(dr|cr)\.?)?$/i;
const MONEY_HEAD = /debit|credit|withdraw|deposit|amount|balance|inflow|outflow|^(dr|cr)\.?$/i;

/** Words that sit on the same line, left to right. */
function linesOf(words: PdfWord[]): Piece[][] {
  const sorted = words.filter((w) => w.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { y: number; words: PdfWord[] }[] = [];
  for (const w of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(w.y - last.y) <= Math.max(2, w.h * 0.45)) last.words.push(w);
    else lines.push({ y: w.y, words: [w] });
  }
  return lines.map((l) => {
    const out: Piece[] = [];
    for (const w of l.words.sort((a, b) => a.x - b.x)) {
      const prev = out[out.length - 1], str = w.str.trim();
      // pieces closer than a letter are one phrase ("Vch" "No."); an amount is never glued to what is before it
      if (prev && w.x - prev.right < w.h * 0.7 && !MONEY.test(str) && !MONEY.test(prev.str)) {
        prev.str += `${w.x - prev.right > w.h * 0.1 ? " " : ""}${str}`;
        prev.right = w.x + w.w;
      } else out.push({ x: w.x, right: w.x + w.w, h: w.h, str });
    }
    return out;
  });
}

function headingOf(line: Piece[]): Column[] | null {
  if (!line.some((p) => /date/i.test(p.str)) || !line.some((p) => MONEY_HEAD.test(p.str))) return null;
  return line.map((p) => ({ name: p.str, x: p.x, right: p.right, kind: /date/i.test(p.str) ? "date" : MONEY_HEAD.test(p.str) ? "money" : "text" }));
}

/** The column a piece of text belongs to (amounts and numbers by their right edge, words by where they start). */
function columnOf(p: Piece, cols: Column[]): number {
  const nearest = (ok: (c: Column) => boolean) => {
    let best = -1, gap = Infinity;
    cols.forEach((c, i) => { const g = Math.abs(p.right - c.right); if (ok(c) && g < gap) { best = i; gap = g; } });
    return best;
  };
  if (MONEY.test(p.str)) return nearest((c) => c.kind === "money");
  // a voucher / bill number can start far left of its heading ("Vch No."): place it by where it ends
  if (/\d/.test(p.str) && !p.str.includes(" ")) { const i = nearest((c) => c.kind === "text" && /\b(no|number|ref)\b/i.test(c.name)); if (i >= 0 && Math.abs(p.right - cols[i].right) < p.h * 3) return i; }
  if (/^\d+$/.test(p.str)) { const i = nearest((c) => c.kind === "text"); if (i >= 0 && Math.abs(p.right - cols[i].right) < p.h * 4) return i; }
  let at = 0;
  cols.forEach((c, i) => { if (c.kind !== "money" && p.x >= c.x - p.h * 1.5) at = i; });
  return at;
}

const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function pdfStatement(pages: PdfWord[][]): PdfStatement {
  if (!pages.some((p) => p.some((w) => w.str.trim()))) throw new Error("This PDF has no text in it (a scan or a photo), so it cannot be read. Ask for the PDF made by Tally / the bank, or an Excel file.");
  let heading: Column[] | null = null;
  let wordsCol = -1, bankBook = false;
  const rows: Cell[][] = [];
  let date = "", last: Cell[] | null = null, closed = false;
  const read: number[] = []; // total of each money column: entries plus the opening balance
  let printed: number[] | null = null;

  pages.forEach((page, pageNo) => {
    const lines = linesOf(page);
    const at = lines.findIndex((l) => headingOf(l));
    if (at < 0) return; // a page without the heading line holds no entries
    const cols = headingOf(lines[at])!;
    if (!heading) {
      heading = cols;
      wordsCol = cols.findIndex((c) => /particular|narration|description|remark|detail/i.test(c.name));
      if (wordsCol < 0) wordsCol = cols.findIndex((c) => c.kind === "text");
      const title = lines.slice(0, at).map((l) => l.map((p) => p.str).join(" ")).join("\n");
      bankBook = pageNo === 0 && /\b(bank|cash)\b[^\n]*\bbook\b/i.test(title);
    }
    if (cols.length !== heading.length) throw new Error(`Page ${pageNo + 1} has different column headings from the first page.`);

    for (const line of lines.slice(at + 1)) {
      const cells: Cell[] = cols.map(() => "");
      let hasMoney = false;
      for (const p of line) {
        let i = columnOf(p, cols);
        let str = p.str;
        if (cols[i].kind === "date" && !/^\S+$|^\d{1,2}[ ][A-Za-z]{3,9}[ ]\d{2,4}$/.test(str)) {
          const lead = /^(\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ]+\d{2,4})\s+(.*)$/.exec(str);
          if (lead && isoDate(lead[1])) { cells[i] = lead[1]; str = lead[2]; }
          if (wordsCol >= 0) i = wordsCol;
        }
        else if (cols[i].kind === "date" && !isoDate(str) && wordsCol >= 0) i = wordsCol;
        if (cols[i].kind === "money" && MONEY.test(str)) { cells[i] = amount(str); hasMoney = true; }
        else cells[i] = [cells[i], str].filter(Boolean).join(" ");
      }
      const said = line.map((p) => p.str).join(" ");
      if (/carried over|brought forward|^continued/i.test(said)) { last = null; continue; }

      const dateAt = cols.findIndex((c) => c.kind === "date");
      const own = isoDate(cells[dateAt]);
      if (own) date = String(cells[dateAt]);
      const words = wordsCol >= 0 ? String(cells[wordsCol]).replace(/^(dr|cr)\b\.?\s*/i, "") : "";
      if (wordsCol >= 0) cells[wordsCol] = words;
      const add = () => cells.forEach((v, i) => { if (typeof v === "number" && !/balance/i.test(cols[i].name)) read[i] = (read[i] ?? 0) + v; });

      if (/opening balance/i.test(said)) { add(); last = null; continue; }
      if (/closing balance/i.test(said)) { closed = true; last = null; continue; }
      // a cancelled voucher has no amount, and its narration must not join the entry above
      if (/\(cancelled\)/i.test(said)) { last = null; continue; }
      const onlyAmounts = hasMoney && cells.every((v) => v === "" || typeof v === "number" || /^(grand )?total ?:?$/i.test(String(v).trim()));
      if (onlyAmounts) { if (!closed && !printed) printed = cells.map((v) => (typeof v === "number" ? v : 0)); last = null; continue; }
      if (closed) continue;
      if (hasMoney && date) {
        cells[dateAt] = date; // Tally leaves the date blank for the next entry of the same day
        add();
        rows.push(cells);
        last = cells;
      } else if (last && !own && wordsCol >= 0) {
        // narration lines belong to the entry above; they run across the columns, so take the whole line
        last[wordsCol] = `${last[wordsCol]} ${said}`.trim();
      }
    }
  });

  if (!heading) throw new Error("No heading line found in this PDF. It needs a Date column and a Debit / Credit (or Deposit / Withdrawal, or Amount) column.");
  if (!rows.length) throw new Error("No entry with a date and an amount was found in this PDF.");

  const head = heading as Column[];
  let check: PdfStatement["check"] = null;
  const total = printed as number[] | null;
  if (total) {
    const parts = head.flatMap((c, i) => (c.kind === "money" && !/balance/i.test(c.name) && total[i] ? [{ name: c.name, read: read[i] ?? 0, printed: total[i] }] : []));
    if (parts.length) {
      const ok = parts.every((p) => Math.abs(p.read - p.printed) < 0.05);
      check = {
        ok,
        text: ok
          ? `Totals agree with the statement: ${parts.map((p) => `${p.name} ${inr(p.printed)}`).join(", ")} (opening balance included).`
          : `Totals do NOT agree with the statement, so some lines were misread: ${parts.map((p) => `${p.name} read ${inr(p.read)}, printed ${inr(p.printed)}`).join("; ")}.`,
      };
    }
  }
  return { grid: [head.map((c) => c.name), ...rows], bankBook, check };
}
