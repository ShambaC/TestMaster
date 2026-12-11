import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import type { AiImportParams, AiJob } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";
import { paperJsonSchema, paperSchema, toTestCreate } from "./mapping.ts";
import { SYSTEM_PROMPT, userPrompt } from "./prompt.ts";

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

type Row = { id: string; status: string; mode: string; params: unknown; error: string | null; testId: string | null; createdAt: Date; updatedAt: Date };
const toJob = (j: Row): AiJob => ({
  ...j,
  status: j.status as AiJob["status"],
  mode: j.mode as AiJob["mode"],
  params: j.params as AiJob["params"],
  createdAt: j.createdAt.toISOString(),
  updatedAt: j.updatedAt.toISOString(),
});

async function aiConfig() {
  const rows = await prisma.setting.findMany({ where: { key: { in: ["anthropicApiKey", "aiModel"] } } });
  const get = (k: string) => rows.find((s) => s.key === k)?.value.trim();
  return { apiKey: get("anthropicApiKey") || process.env.ANTHROPIC_API_KEY?.trim() || "", model: get("aiModel") || "claude-opus-5-5" };
}

// Jobs being processed by this process; anything else left PENDING/RUNNING was orphaned by a restart.
const active = new Set<string>();

r.post("/import", async (req: Request, res: Response) => {
  const { apiKey, model } = await aiConfig();
  if (!apiKey) throw new HttpError(400, "No Anthropic API key configured. Add one in Admin > Settings.");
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
  run(job.id, files, params, apiKey, model)
    .catch((e) => fail(job.id, e, model))
    .finally(() => active.delete(job.id));
});

r.get("/jobs", async (_req, res) => {
  await prisma.aiJob.updateMany({
    where: { status: { in: ["PENDING", "RUNNING"] }, updatedAt: { lt: new Date(Date.now() - 30 * 60_000) }, id: { notIn: [...active] } },
    data: { status: "FAILED", error: "Server restarted during import" },
  });
  const jobs = await prisma.aiJob.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  res.json(jobs.map(toJob));
});

r.get("/jobs/:id", async (req, res) => {
  const job = await prisma.aiJob.findUnique({ where: { id: req.params.id } });
  if (!job) throw new HttpError(404, "Job not found");
  res.json(toJob(job));
});

async function run(id: string, files: Express.Multer.File[], params: AiImportParams & { fileNames: string[] }, apiKey: string, model: string) {
  await prisma.aiJob.update({ where: { id }, data: { status: "RUNNING" } });
  const client = new Anthropic({ apiKey, timeout: 20 * 60 * 1000 });
  const blocks: Anthropic.ContentBlockParam[] = files.map((f) => {
    const data = f.buffer.toString("base64");
    return f.mimetype === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: f.mimetype as "image/png", data } };
  });
  const stream = client.messages.stream({
    model,
    max_tokens: 128000, // full JEE/GATE papers (65-90 questions + solutions) need the room
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: { type: "json_schema", schema: paperJsonSchema } },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: [...blocks, { type: "text", text: userPrompt(params, params.fileNames) }] }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "max_tokens" || msg.stop_reason === "model_context_window_exceeded")
    throw new Error("Paper too long for one import; split the PDF and import parts separately");
  if (msg.stop_reason === "refusal") throw new Error("The model declined this request");
  if (msg.stop_reason !== "end_turn") throw new Error(`Unexpected stop reason: ${msg.stop_reason}`);
  const text = msg.content.find((b) => b.type === "text")?.text;
  if (!text) throw new Error("The model returned no output");
  const paper = paperSchema.safeParse(JSON.parse(text));
  if (!paper.success) throw new Error("The model returned malformed data; try again");
  const test = await prisma.test.create({ data: toTestCreate(paper.data, params), select: { id: true } });
  await prisma.aiJob.update({ where: { id }, data: { status: "DONE", testId: test.id, error: null } });
}

function message(e: unknown, model: string): string {
  if (e instanceof Anthropic.AuthenticationError) return "Invalid API key";
  if (e instanceof Anthropic.PermissionDeniedError) return "The API key is not allowed to use this model";
  if (e instanceof Anthropic.NotFoundError) return `Model not found: ${model}. Check the model in Admin > Settings.`;
  if (e instanceof Anthropic.ContentTooLargeError) return "Files too large for one request; split them and import parts separately";
  if (e instanceof Anthropic.RateLimitError) return "Rate limited by Anthropic; try again in a few minutes";
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "The request to Anthropic timed out";
  if (e instanceof Anthropic.APIConnectionError) return "Could not reach the Anthropic API";
  if (e instanceof Anthropic.APIError) return `Anthropic API error ${e.status ?? ""}: ${e.message}`.slice(0, 500);
  if (e instanceof SyntaxError) return "The model returned invalid JSON; try again";
  return e instanceof Error ? e.message.slice(0, 500) : String(e);
}

function fail(id: string, e: unknown, model: string) {
  console.error(`AI import ${id} failed`, e);
  return prisma.aiJob.update({ where: { id }, data: { status: "FAILED", error: message(e, model) } }).catch(console.error);
}

export default r;
