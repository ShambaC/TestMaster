import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import type { AiImportParams, AiJob } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";
import { getAiConfig, type AiConfig } from "../lib/aiConfig.ts";
import { toTestCreate } from "./mapping.ts";
import { renderPages } from "./pages.ts";
import { errorMessage, runImport } from "./agent.ts";

const r = Router();
r.use(requireAdmin);

const MIMES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, f, cb) =>
    MIMES.includes(f.mimetype) ? cb(null, true) : cb(new HttpError(400, `Unsupported file type: ${f.originalname}`)),
}).array("files", 10);

const num = z.coerce.number().int().positive();
const paramsSchema = z.object({
  mode: z.enum(["FULL", "TOPIC"]),
  title: z.string().max(200).optional(),
  topics: z.string().max(1000).optional(),
  questionCount: num.max(200).optional(),
  durationMin: num.max(1440).optional(),
  notes: z.string().max(5000).optional(),
});

type Row = { id: string; status: string; mode: string; params: unknown; error: string | null; progress: string | null; testId: string | null; createdAt: Date; updatedAt: Date };
const toJob = (j: Row): AiJob => ({
  ...j,
  status: j.status as AiJob["status"],
  mode: j.mode as AiJob["mode"],
  params: j.params as AiJob["params"],
  createdAt: j.createdAt.toISOString(),
  updatedAt: j.updatedAt.toISOString(),
});

// Jobs being processed by this process; anything else left PENDING/RUNNING was orphaned by a restart.
const active = new Set<string>();

r.post("/import", async (req: Request, res: Response) => {
  const cfg = await getAiConfig();
  await new Promise<void>((ok, fail) =>
    upload(req, res, (e: unknown) => (e instanceof multer.MulterError ? fail(new HttpError(400, e.message)) : e ? fail(e) : ok())),
  );
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw new HttpError(400, "Upload at least one PDF or image");
  // Empty form fields would coerce to 0.
  const fields = Object.fromEntries(Object.entries(req.body ?? {}).filter(([, v]) => v !== ""));
  const params = { ...paramsSchema.parse(fields), fileNames: files.map((f) => f.originalname) };
  const job = await prisma.aiJob.create({ data: { mode: params.mode, params } });
  active.add(job.id);
  res.json(toJob(job));
  const assets: string[] = [];
  run(job.id, files, params, cfg, assets)
    .catch((e) => fail(job.id, e, cfg, assets))
    .finally(() => active.delete(job.id));
});

r.get("/jobs", async (_req, res) => {
  await prisma.aiJob.updateMany({
    where: { status: { in: ["PENDING", "RUNNING"] }, updatedAt: { lt: new Date(Date.now() - 30 * 60_000) }, id: { notIn: [...active] } },
    data: { status: "FAILED", error: "Server restarted during import", progress: null },
  });
  const jobs = await prisma.aiJob.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  res.json(jobs.map(toJob));
});

r.get("/jobs/:id", async (req, res) => {
  const job = await prisma.aiJob.findUnique({ where: { id: req.params.id } });
  if (!job) throw new HttpError(404, "Job not found");
  res.json(toJob(job));
});

async function run(id: string, files: Express.Multer.File[], params: AiImportParams & { fileNames: string[] }, cfg: AiConfig, assets: string[]) {
  const progress = (p: string) => prisma.aiJob.update({ where: { id }, data: { progress: p } });
  await prisma.aiJob.update({ where: { id }, data: { status: "RUNNING", progress: "Reading files…" } });
  const pages = await renderPages(files, progress);
  await progress("Reading pages…");
  const paper = await runImport(cfg, pages, params, progress, assets);
  await progress("Saving test…");
  const data = toTestCreate(paper, params, new Set(assets));
  const test = await prisma.test.create({ data, select: { id: true } });
  // the test now owns its figures: a later failure must not delete them
  const used = JSON.stringify(data);
  const unused = assets.splice(0).filter((a) => !used.includes(`/api/assets/${a}`)); // superseded re-crops, unused figures
  await prisma.aiJob.update({ where: { id }, data: { status: "DONE", testId: test.id, error: null, progress: null } });
  if (unused.length) await prisma.asset.deleteMany({ where: { id: { in: unused } } });
}

function fail(id: string, e: unknown, cfg: AiConfig, assets: string[]) {
  const error = errorMessage(e, cfg);
  // the raw error can echo part of the key (OpenAI 401s do), so log only the safe message for API errors
  console.error(`AI import ${id} failed: ${error}`, e instanceof Error && !("status" in e) ? e.stack : "");
  return Promise.all([
    prisma.aiJob.update({ where: { id }, data: { status: "FAILED", error, progress: null } }),
    assets.length ? prisma.asset.deleteMany({ where: { id: { in: assets } } }) : null,
  ]).catch(console.error);
}

export default r;
