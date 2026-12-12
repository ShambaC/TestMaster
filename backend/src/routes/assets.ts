import { Router } from "express";
import multer from "multer";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const startsWith = (b: Buffer, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
/** Detects the real type from magic bytes; the client-sent mimetype is never trusted. SVG is deliberately unsupported (script risk). */
function sniff(b: Buffer): string | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a") return "image/gif";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}
const SAFE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

r.post("/", requireAdmin, upload.single("file"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "Missing file");
  const mime = sniff(req.file.buffer);
  if (!mime) throw new HttpError(400, "Only PNG, JPEG, WebP or GIF images are allowed");
  const a = await prisma.asset.create({ data: { mime, data: new Uint8Array(req.file.buffer) } });
  res.json({ id: a.id, url: `/api/assets/${a.id}` });
});

r.get("/:id", async (req, res) => {
  const a = await prisma.asset.findUnique({ where: { id: req.params.id } });
  if (!a) throw new HttpError(404, "Not found");
  res
    .set({
      "Content-Type": SAFE.has(a.mime) ? a.mime : "application/octet-stream", // legacy rows with other types never render
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      "Content-Disposition": SAFE.has(a.mime) ? "inline" : "attachment",
      "Cache-Control": "public, max-age=31536000, immutable",
    })
    .send(Buffer.from(a.data));
});

export default r;
