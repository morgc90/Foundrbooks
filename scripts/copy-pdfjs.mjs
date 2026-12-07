/**
 * Copies pdf.js into public/ so the invoice checker can load it on demand.
 *
 * It is only needed once someone drops in a PDF, so it stays out of the main
 * bundle. Self-hosting it means no third-party script on the page. The files
 * are saved as .js because some hosts serve .mjs with the wrong content type.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "node_modules", "pdfjs-dist", "legacy", "build");
const to = path.join(root, "public", "vendor", "pdfjs");

await fs.mkdir(to, { recursive: true });
await fs.copyFile(path.join(from, "pdf.min.mjs"), path.join(to, "pdf.js"));
await fs.copyFile(path.join(from, "pdf.worker.min.mjs"), path.join(to, "pdf.worker.js"));
