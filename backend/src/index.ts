import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { ZodError } from "zod";
import multer from "multer";
import { prisma } from "./db.ts";
import { HttpError } from "./auth.ts";
import authRoutes from "./routes/auth.ts";
import studentRoutes from "./routes/student.ts";
import adminRoutes from "./routes/admin.ts";
import assetRoutes from "./routes/assets.ts";
import aiRoutes from "./ai/routes.ts";

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", authRoutes);
app.use("/api/assets", assetRoutes);
app.use("/api/admin/ai", aiRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api", studentRoutes);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

// Production: serve the built frontend from the same origin.
const dist = path.resolve(import.meta.dirname, "../../frontend/dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

async function ensureAdmin() {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password) return console.warn("ADMIN_EMAIL/ADMIN_PASSWORD not set: no admin account created");
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { email: email.toLowerCase() },
    update: { role: "ADMIN", passwordHash },
    create: { email: email.toLowerCase(), name: "Admin", role: "ADMIN", passwordHash },
  });
}

const port = Number(process.env.PORT ?? 4000);
await ensureAdmin();
app.listen(port, () => console.log(`API on http://localhost:${port}`));
