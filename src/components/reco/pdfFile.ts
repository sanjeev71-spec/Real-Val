// Reads the words of a PDF in the browser (the file never goes to the server).
import { pdfStatement, type PdfStatement, type PdfWord } from "@/lib/reco/pdf";

export async function readPdfStatement(file: File): Promise<PdfStatement> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise.catch((e: Error) => {
      throw new Error(e.name === "PasswordException" ? "This PDF is locked with a password. Save a copy without the password and choose that." : `Could not open this PDF: ${e.message}`);
    });
    const pages: PdfWord[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      pages.push(items.flatMap((item) => {
        if (!("str" in item)) return [];
        const [, , c, d, x, y] = pdfjs.Util.transform(view.transform, item.transform);
        return [{ x, y, w: item.width, h: Math.hypot(c, d), str: item.str }];
      }));
    }
    return pdfStatement(pages);
  } finally {
    await task.destroy();
  }
}
