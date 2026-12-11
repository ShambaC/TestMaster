import { Router } from "express";
import multer from "multer";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";

const r = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, f, cb) => (f.mimetype.startsWith("image/") ? cb(null, true) : cb(new HttpError(400, "Images only"))),
});

r.post("/", requireAdmin, upload.single("file"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "Missing file");
  const a = await prisma.asset.create({ data: { mime: req.file.mimetype, data: new Uint8Array(req.file.buffer) } });
  res.json({ id: a.id, url: `/api/assets/${a.id}` });
});

r.get("/:id", async (req, res) => {
  const a = await prisma.asset.findUnique({ where: { id: req.params.id } });
  if (!a) throw new HttpError(404, "Not found");
  res.set({ "Content-Type": a.mime, "Cache-Control": "public, max-age=31536000, immutable" }).send(Buffer.from(a.data));
});

export default r;
