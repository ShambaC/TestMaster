import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { MAX_PAGES, cropFigure, cropRect, renderPages, resizedSize, type Page } from "./pages.ts";

/** A one-page A4 PDF with a text line and a black 200x150 pt rectangle at (100, 300) from the bottom left. */
export function tinyPdf(): Buffer {
  const content = "BT /F1 24 Tf 72 760 Td (Hello TestMaster) Tj ET\n0 0 0 rg 100 300 200 150 re f\n";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test("resizedSize matches Claude's resize rule", () => {
  assert.deepEqual(resizedSize(1920, 1080, 1568, 1568), [1456, 819]);
  assert.deepEqual(resizedSize(1075, 1520, 1568, 1568), [924, 1307]);
  assert.deepEqual(resizedSize(800, 600, 1568, 1568), [800, 600], "fits: unchanged");
  // A4 portrait at 300 dpi on the high-res tier (expected values from the Python helper)
  assert.deepEqual(resizedSize(2480, 3508, 2576, 4784), [1623, 2296]);
  assert.deepEqual(resizedSize(5950, 8420, 2576, 4784), [1622, 2296]);
  assert.deepEqual(resizedSize(5950, 8420), [1622, 2296], "default: high-res tier");
});

test("renders a PDF page with its text layer at the model size", async () => {
  const [p, ...rest] = await renderPages([{ originalname: "t.pdf", mimetype: "application/pdf", buffer: tinyPdf() }]);
  assert.equal(rest.length, 0);
  assert.equal(p.n, 1);
  assert.deepEqual([p.width, p.height], resizedSize(5950, 8420));
  assert.match(p.text, /Hello TestMaster/);
  const img = await loadImage(p.jpeg);
  assert.deepEqual([img.width, img.height], [p.width, p.height]);
  assert.equal(p.hiresH, Math.min(2 * p.height, 4000), "hi-res: 2x, capped at 4000 px");

  // the rectangle is black, the corner white
  const c = createCanvas(p.width, p.height).getContext("2d");
  c.drawImage(img, 0, 0);
  const s = p.width / 595;
  const px = (x: number, y: number) => [...c.getImageData(Math.round(x * s), Math.round((842 - y) * s), 1, 1).data.slice(0, 3)];
  assert.ok(px(200, 375).every((v) => v < 40), "rectangle rendered");
  assert.ok(px(10, 10).every((v) => v > 215), "background white");

  // crop the rectangle (box in model px), result comes from the hi-res render
  const box = { x0: 100 * s, y0: (842 - 450) * s, x1: 300 * s, y1: (842 - 300) * s };
  const crop = await cropFigure(p, box);
  assert.ok(Math.abs(crop.width - 200 * s * (p.hiresW / p.width)) < 20);
  assert.ok((await loadImage(crop.preview)).width <= 1024);
});

test("image upload becomes one page; too many pages is a clear error", async () => {
  const canvas = createCanvas(3000, 1000);
  canvas.getContext("2d").fillRect(0, 0, 10, 10);
  const [p] = await renderPages([{ originalname: "a.png", mimetype: "image/png", buffer: await canvas.encode("png") }]);
  assert.deepEqual([p.width, p.height], resizedSize(3000, 1000));
  assert.deepEqual([p.hiresW, p.hiresH], [3000, 1000]);
  const pdf = { originalname: "t.pdf", mimetype: "application/pdf", buffer: tinyPdf() };
  await assert.rejects(renderPages(Array(MAX_PAGES + 1).fill(pdf)), new RegExp(`Too many pages \\(${MAX_PAGES + 1}\\)`));
  await assert.rejects(renderPages([{ ...pdf, buffer: Buffer.from("nope") }]), /Could not read t\.pdf/);
});

test("cropRect clamps, pads, scales, and rejects tiny boxes", () => {
  const p = { n: 2, width: 1000, height: 1400, hiresW: 2000, hiresH: 2800 } as Page;
  assert.deepEqual(cropRect(p, { x0: 100, y0: 200, x1: 300, y1: 400 }), { x: 192, y: 392, w: 416, h: 416 });
  assert.deepEqual(cropRect(p, { x0: 1200, y0: 1500, x1: 900, y1: 1300 }), { x: 1792, y: 2592, w: 208, h: 208 }, "swapped + clamped");
  assert.throws(() => cropRect(p, { x0: 10, y0: 10, x1: 15, y1: 200 }), /too small.*page 2 is 1000x1400/);
  assert.throws(() => cropRect(p, { x0: 2000, y0: 10, x1: 2500, y1: 200 }), /outside/);
});
