import path from "node:path";
import { createRequire } from "node:module";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";

// Claude's high-res tier (Claude 4.7+). Images within it are not resized, so model coordinates are exact; it is also
// under the 3000 px limit for requests with more than 20 images.
// shortcut: OpenAI-compatible providers resize by their own rules, so their coordinates may be off; the returned crop lets the model re-crop.
export const MAX_EDGE = 2576;
export const MAX_TOKENS = 4784;
export const MAX_PAGES = 100;
const HIRES_EDGE = 4000;
const MAX_TEXT = 8000; // chars of text layer per page
const MAX_REQUEST_B64 = 64 * 1024 * 1024; // the Claude API caps a request at 128 MB; leave room for crops and history

export interface Page {
  n: number; // 1-based across all files
  file: number; // index of the upload it came from
  width: number; // model image size
  height: number;
  jpeg: Buffer; // model image
  text: string; // PDF text layer ("" for images)
  hires: Buffer; // PNG, ~2x the model image, for cropping
  hiresW: number;
  hiresH: number;
}
export interface Upload {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

const roundHalfEven = (x: number) => {
  const f = Math.floor(x);
  const d = x - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
};

/** Port of Claude's vision resize rule (keeps Python's banker's rounding, as the API does). */
export function resizedSize(width: number, height: number, maxEdge = MAX_EDGE, maxTokens = MAX_TOKENS): [number, number] {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge && Math.ceil(h / 28) * 28 <= maxEdge && Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return [width, height];
  if (height > width) {
    const [h, w] = resizedSize(height, width, maxEdge, maxTokens);
    return [w, h];
  }
  const aspect = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(roundHalfEven(lo / aspect), 1)];
}

// Factory "URLs" are read with fs.readFile in Node: plain paths with a trailing slash.
const dir = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
const PDF_OPTS = {
  standardFontDataUrl: `${dir}/standard_fonts/`,
  cMapUrl: `${dir}/cmaps/`,
  cMapPacked: true,
  wasmUrl: `${dir}/wasm/`,
  isEvalSupported: false, // uploaded PDFs are untrusted
  verbosity: pdfjs.VerbosityLevel.ERRORS,
};

const hiresSize = (w: number, h: number, factor: number) => {
  const f = Math.min(factor, HIRES_EDGE / Math.max(w, h));
  return [Math.max(1, Math.round(w * f)), Math.max(1, Math.round(h * f))] as const;
};

async function renderPdfPage(page: pdfjs.PDFPageProxy, w: number, h: number) {
  const unit = page.getViewport({ scale: 1 });
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  // pdfjs types expect DOM canvases; @napi-rs/canvas is its supported Node canvas
  await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport: page.getViewport({ scale: w / unit.width }) }).promise;
  return canvas;
}

function drawScaled(img: Image, w: number, h: number) {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/** Turns uploads into page images, in upload order. Throws readable errors. */
export async function renderPages(files: Upload[], onProgress: (p: string) => unknown = () => {}): Promise<Page[]> {
  const docs = await Promise.all(
    files.map(async (f) => {
      if (f.mimetype !== "application/pdf") return null;
      try {
        // pdfjs rejects Buffer; it also detaches what it gets, so pass a copy
        return await pdfjs.getDocument({ ...PDF_OPTS, data: new Uint8Array(f.buffer) }).promise;
      } catch {
        throw new Error(`Could not read ${f.originalname} (damaged or password-protected PDF)`);
      }
    }),
  );
  try {
    const total = docs.reduce((n, d) => n + (d ? d.numPages : 1), 0);
    if (total > MAX_PAGES) throw new Error(`Too many pages (${total}); the limit is ${MAX_PAGES} per import. Split the files and import parts separately.`);
    await onProgress(`Rendering ${total} page${total === 1 ? "" : "s"}`);
    const pages: Page[] = [];
    let b64 = 0;
    for (const [i, f] of files.entries()) {
      const doc = docs[i];
      if (doc) {
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const unit = page.getViewport({ scale: 1 });
          // points * 10 so resizedSize returns the largest size that fits
          const [width, height] = resizedSize(Math.round(unit.width * 10), Math.round(unit.height * 10));
          const [hiresW, hiresH] = hiresSize(width, height, 2);
          const jpeg = await (await renderPdfPage(page, width, height)).encode("jpeg", 90);
          const hires = await (await renderPdfPage(page, hiresW, hiresH)).encode("png");
          const tc = await page.getTextContent();
          const text = tc.items
            .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
            .join("")
            .replace(/[ \t]+/g, " ")
            .trim()
            .slice(0, MAX_TEXT);
          page.cleanup();
          pages.push({ n: pages.length + 1, file: i, width, height, jpeg, text, hires, hiresW, hiresH });
          b64 += jpeg.length * 1.34;
        }
      } else {
        let img: Image;
        try {
          img = await loadImage(f.buffer);
        } catch {
          throw new Error(`Could not read image ${f.originalname}`);
        }
        const [width, height] = resizedSize(img.width, img.height);
        const [hiresW, hiresH] = hiresSize(img.width, img.height, 1);
        const jpeg = await drawScaled(img, width, height).encode("jpeg", 90);
        const hires = await drawScaled(img, hiresW, hiresH).encode("png");
        pages.push({ n: pages.length + 1, file: i, width, height, jpeg, text: "", hires, hiresW, hiresH });
        b64 += jpeg.length * 1.34;
      }
      if (b64 > MAX_REQUEST_B64) throw new Error("Files too large for one request; split them and import parts separately");
    }
    return pages;
  } finally {
    await Promise.all(docs.map((d) => d?.loadingTask.destroy()));
  }
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const MIN_SIDE = 12; // model px
const PAD = 4; // model px

/** Maps a model-image box to a padded, clamped hi-res rectangle. Throws a message meant for the model. */
export function cropRect(p: Pick<Page, "n" | "width" | "height" | "hiresW" | "hiresH">, b: Box) {
  const where = `page ${p.n} is ${p.width}x${p.height} px`;
  if ([b.x0, b.y0, b.x1, b.y1].some((v) => !Number.isFinite(v))) throw new Error("Coordinates must be numbers");
  const x0 = Math.max(0, Math.min(b.x0, b.x1));
  const y0 = Math.max(0, Math.min(b.y0, b.y1));
  const x1 = Math.min(p.width, Math.max(b.x0, b.x1));
  const y1 = Math.min(p.height, Math.max(b.y0, b.y1));
  if (x1 - x0 < MIN_SIDE || y1 - y0 < MIN_SIDE) throw new Error(`Box too small or outside the page (${where}); give absolute pixel coordinates on that page image`);
  const sx = p.hiresW / p.width;
  const sy = p.hiresH / p.height;
  const left = Math.max(0, Math.floor((x0 - PAD) * sx));
  const top = Math.max(0, Math.floor((y0 - PAD) * sy));
  const right = Math.min(p.hiresW, Math.ceil((x1 + PAD) * sx));
  const bottom = Math.min(p.hiresH, Math.ceil((y1 + PAD) * sy));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

// Parallel crop calls usually hit the same page; decoding a 4000 px PNG each time is slow.
let decoded: { src: Buffer; img: Image } | null = null;

/** Crops a figure from the hi-res render: the PNG to store, and a small preview for the model to check. */
export async function cropFigure(p: Page, b: Box) {
  const r = cropRect(p, b);
  if (decoded?.src !== p.hires) decoded = { src: p.hires, img: await loadImage(p.hires) };
  const canvas = createCanvas(r.w, r.h);
  canvas.getContext("2d").drawImage(decoded.img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const png = await canvas.encode("png");
  const f = Math.min(1, 1024 / Math.max(r.w, r.h));
  const pw = Math.max(1, Math.round(r.w * f));
  const ph = Math.max(1, Math.round(r.h * f));
  const small = createCanvas(pw, ph);
  small.getContext("2d").drawImage(canvas, 0, 0, pw, ph);
  return { png, width: r.w, height: r.h, preview: f < 1 ? await small.encode("png") : png };
}
