// Reads the text layer of a PDF in the browser. The file itself never leaves it.

const MAX_PAGES = 5;

export async function pdfText(file) {
  const pdfjs = await import(/* webpackIgnore: true */ `${window.location.origin}/vendor/pdfjs/pdf.js`);
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.js";
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PAGES) throw new Error(`That PDF has ${doc.numPages} pages. The limit is ${MAX_PAGES}.`);
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      pages.push(layout((await page.getTextContent()).items));
    }
    return pages.join("\n\n").trim();
  } catch (err) {
    if (err.name === "PasswordException") throw new Error("That PDF is password protected.");
    if (err.name === "InvalidPDFException") throw new Error("That file isn't a readable PDF.");
    throw err;
  } finally {
    task.destroy();
  }
}

// Put words back into rows, so a description stays beside its own amounts.
function layout(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const [x, y] = [it.transform[4], it.transform[5]];
    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) rows.push((row = { y, cells: [] }));
    row.cells.push({ x, end: x + it.width, str: it.str.trim() });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) =>
      r.cells
        .sort((a, b) => a.x - b.x)
        .reduce((out, c, i, all) => out + (i ? (c.x - all[i - 1].end > 8 ? "   " : " ") : "") + c.str, "")
    )
    .join("\n");
}
