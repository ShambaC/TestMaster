import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import type { AiImportFile, AiImportParams, AiJob } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";
import { getAiConfig, type AiConfig } from "../lib/aiConfig.ts";
import { toTestCreate } from "./mapping.ts";
import { renderPages } from "./pages.ts";
import { errorMessage, listModels, openaiWebSearch, runGenerate, runImport, WEB_UNSUPPORTED } from "./agent.ts";
import type { Paper } from "./mapping.ts";

const r = Router();
r.use(requireAdmin);

const MIMES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_PAPERS = 10;
// paperN plus its optional answer key keyN, one file each, so the admin decides which key belongs to which paper
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: MAX_PAPERS * 2 },
  fileFilter: (_req, f, cb) =>
    MIMES.includes(f.mimetype) ? cb(null, true) : cb(new HttpError(400, `Unsupported file type: ${f.originalname}`)),
}).fields(Array.from({ length: MAX_PAPERS }, (_, i) => [{ name: `paper${i}`, maxCount: 1 }, { name: `key${i}`, maxCount: 1 }]).flat());

const num = z.coerce.number().int().positive();
const paramsSchema = z.object({
  mode: z.enum(["FULL", "TOPIC"]),
  title: z.string().max(200).optional(),
  topics: z.string().max(1000).optional(),
  questionCount: num.max(200).optional(),
  durationMin: num.max(1440).optional(),
  notes: z.string().max(5000).optional(),
});
const webSchema = z.object({
  mode: z.literal("WEB"),
  prompt: z.string().trim().min(3).max(5000),
  questionCount: num.max(100).optional(),
  title: z.string().max(200).optional(),
  durationMin: num.max(1440).optional(),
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
  const got = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
  const entries: { paper: Express.Multer.File; key?: Express.Multer.File }[] = [];
  for (let i = 0; i < MAX_PAPERS; i++) {
    const paper = got[`paper${i}`]?.[0], key = got[`key${i}`]?.[0];
    if (key && !paper) throw new HttpError(400, `Answer key ${key.originalname} has no question paper`);
    if (paper) entries.push({ paper, key });
  }
  if (!entries.length) throw new HttpError(400, "Upload a question paper (PDF or image)");
  // Empty form fields would coerce to 0.
  const fields = Object.fromEntries(Object.entries(req.body ?? {}).filter(([, v]) => v !== ""));
  const parsed = paramsSchema.parse(fields);
  if (parsed.mode === "FULL" && entries.length > 1) throw new HttpError(400, "FULL mode takes one question paper. Use TOPIC mode for several.");
  // upload order: paper 1, its key, paper 2, its key, ... (runImport relies on it)
  const files = entries.flatMap((e) => (e.key ? [e.paper, e.key] : [e.paper]));
  const pairs: AiImportFile[] = entries.map((e) => ({ paper: e.paper.originalname, ...(e.key ? { key: e.key.originalname } : {}) }));
  const params = { ...parsed, fileNames: files.map((f) => f.originalname), files: pairs };
  const job = await prisma.aiJob.create({ data: { mode: params.mode, params } });
  active.add(job.id);
  res.json(toJob(job));
  const assets: string[] = [];
  run(job.id, files, params, cfg, assets)
    .catch((e) => fail(job.id, e, cfg, assets))
    .finally(() => active.delete(job.id));
});

r.post("/generate", async (req, res) => {
  const cfg = await getAiConfig();
  const params = { ...webSchema.parse(req.body ?? {}), fileNames: [] as string[] };
  if (cfg.provider === "openai" && !openaiWebSearch(cfg)) throw new HttpError(400, WEB_UNSUPPORTED);
  const job = await prisma.aiJob.create({ data: { mode: params.mode, params } });
  active.add(job.id);
  res.json(toJob(job));
  const progress = (p: string) => prisma.aiJob.update({ where: { id: job.id }, data: { progress: p } });
  (async () => {
    await prisma.aiJob.update({ where: { id: job.id }, data: { status: "RUNNING", progress: "Searching the web…" } });
    await finish(job.id, await runGenerate(cfg, params, progress), params, []);
  })()
    .catch((e) => fail(job.id, e, cfg, []))
    .finally(() => active.delete(job.id));
});

const modelsSchema = z.object({
  provider: z.enum(["anthropic", "openai"]),
  apiKey: z.string().max(500).optional(),
  baseUrl: z.string().url().regex(/^https?:\/\//).max(500).optional(),
});
r.post("/models", async (req, res) => {
  const cfg = await getAiConfig(modelsSchema.parse(req.body ?? {}));
  try {
    res.json({ models: await listModels(cfg) });
  } catch (e) {
    const notFound = (e as { status?: number }).status === 404;
    throw new HttpError(502, notFound ? "This provider has no model list; type the model name instead." : errorMessage(e, cfg));
  }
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

async function run(id: string, files: Express.Multer.File[], params: AiImportParams & { fileNames: string[]; files?: AiImportFile[] }, cfg: AiConfig, assets: string[]) {
  const progress = (p: string) => prisma.aiJob.update({ where: { id }, data: { progress: p } });
  await prisma.aiJob.update({ where: { id }, data: { status: "RUNNING", progress: "Reading files…" } });
  const pages = await renderPages(files, progress);
  await progress("Reading pages…");
  await finish(id, await runImport(cfg, pages, params, progress, assets), params, assets);
}

export async function finish(id: string, paper: Paper, params: AiImportParams & { fileNames: string[] }, assets: string[]) {
  const count = paper.sections.reduce((n, s) => n + s.questions.length, 0);
  await prisma.aiJob.update({ where: { id }, data: { progress: `Saving test: ${plural(count, "question")}…` } });
  const data = toTestCreate(paper, params, new Set(assets));
  const test = await prisma.test.create({ data, select: { id: true } });
  // the test now owns its figures: a later failure must not delete them
  const used = JSON.stringify(data);
  const unused = assets.splice(0).filter((a) => !used.includes(`/api/assets/${a}`)); // superseded re-crops, unused figures
  const figures = new Set(used.match(/\/api\/assets\/\w+/g)).size;
  // kept on the finished job: what to check before publishing
  const qs = await prisma.question.findMany({ where: { section: { testId: test.id } }, select: { needsFigure: true, answerSource: true } });
  const missing = qs.filter((q) => q.needsFigure).length;
  const solved = qs.filter((q) => q.answerSource === "AI_SOLVED").length;
  const summary = [
    plural(qs.length, "question"),
    plural(figures, "figure"),
    missing ? `${plural(missing, "figure")} to upload` : "",
    solved ? `${solved} answered by the AI` : "",
  ].filter(Boolean).join(" · ");
  await prisma.aiJob.update({ where: { id }, data: { status: "DONE", testId: test.id, error: null, progress: summary } });
  if (unused.length) await prisma.asset.deleteMany({ where: { id: { in: unused } } });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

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
