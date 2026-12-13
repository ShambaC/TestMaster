import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import fs from "node:fs";
import { ZodError } from "zod";
import multer from "multer";
import { HttpError } from "./auth.ts";
import authRoutes from "./routes/auth.ts";
import studentRoutes from "./routes/student.ts";
import adminRoutes from "./routes/admin.ts";
import assetRoutes from "./routes/assets.ts";
import aiRoutes from "./ai/routes.ts";

const prod = process.env.NODE_ENV === "production";
export const app = express();
app.disable("x-powered-by");
// Set TRUST_PROXY=1 behind one reverse proxy (Render, Railway...) so rate limits see the real client IP.
const proxy = process.env.TRUST_PROXY;
if (proxy) app.set("trust proxy", /^\d+$/.test(proxy) ? Number(proxy) : proxy);

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"], // KaTeX / React inline styles
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    strictTransportSecurity: prod,
  }),
);

// shortcut: in-memory counters are per process, so with several instances use a shared store (e.g. Redis) instead.
const limiter = (windowMs: number, limit: number) =>
  rateLimit({ windowMs, limit, standardHeaders: "draft-7", legacyHeaders: false, handler: (_req, res) => void res.status(429).json({ error: "Too many requests, try again later" }) });
const authLimit = limiter(15 * 60_000, 10);

app.use("/api", limiter(60_000, 600));
app.use("/api/auth/login", authLimit);
app.use("/api/auth/register", authLimit);
app.post("/api/auth/setup", authLimit); // POST only: the status GET runs on every page load
app.use(["/api/admin/ai/import", "/api/admin/ai/generate"], limiter(60 * 60_000, 20)); // one shared budget for paid AI jobs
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
  // body-parser errors (bad JSON, too large) carry a 4xx status; never echo their text
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) return res.status(status).json({ error: status === 413 ? "Request too large" : "Bad request" });
  console.error(err instanceof Error ? err.stack : "Unknown error"); // no request data is logged
  res.status(500).json({ error: "Server error" });
});
