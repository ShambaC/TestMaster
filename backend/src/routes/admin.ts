import { randomUUID } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { AdminSection, AdminTest, NatRange, Option } from "@tm/shared";
import { getAiSettings, updateAiSettings } from "../lib/aiConfig.ts";
import { snapThirds } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAdmin } from "../auth.ts";
import { COST, email, name, password } from "./auth.ts";
import { attemptSummary, summaryInclude, testSummary } from "../lib/attempts.ts";

const r = Router();
r.use(requireAdmin);

const iso = z.iso.datetime({ offset: true }).nullable().default(null);
const settingsSchema = z.object({
  title: z.string().trim().min(1).default("Untitled test"),
  description: z.string().default(""),
  instructions: z.string().default(""),
  published: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  durationMin: z.number().int().min(1).default(180),
  sectionTimed: z.boolean().default(false),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  calculator: z.boolean().default(false),
  lockSubmitUntilEnd: z.boolean().default(false),
  markedAnsweredCounts: z.boolean().default(true),
  showResult: z.boolean().default(true),
  showSolutions: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).nullable().default(null),
  availableFrom: iso,
  availableUntil: iso,
});

const questionSchema = z
  .object({
    id: z.string().optional(),
    type: z.enum(["MCQ", "MSQ", "NAT"]),
    text: z.string().default(""),
    options: z.array(z.object({ id: z.string().min(1), text: z.string() })).default([]),
    correct: z.union([z.array(z.string()), z.object({ min: z.number(), max: z.number() })]).default([]),
    marks: z.number().min(0).default(1),
    negMarks: z.number().min(0).default(0).transform(snapThirds),
    partialMarking: z.boolean().default(false),
    solution: z.string().default(""),
    topic: z.string().default(""),
    needsFigure: z.boolean().default(false),
    answerSource: z.enum(["KEY", "AI_SOLVED", "MANUAL"]).default("MANUAL"),
    sourcePage: z.number().int().nullable().default(null),
  })
  .superRefine((q, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: "custom", message });
    if (q.type === "NAT") {
      const c = q.correct;
      // [] = unkeyed draft (e.g. AI could not solve it); publishing is blocked by `unkeyed`
      if (Array.isArray(c) ? c.length > 0 : c.min > c.max) bad("NAT needs correct {min,max} with min <= max");
      return;
    }
    const ids = q.options.map((o) => o.id);
    if (q.options.length < 2 || new Set(ids).size !== ids.length) bad("Needs at least 2 options with unique ids");
    if (!Array.isArray(q.correct) || q.correct.some((c) => !ids.includes(c))) bad("correct must list existing option ids");
  });

const bodySchema = settingsSchema.extend({
  sections: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().trim().min(1),
        durationMin: z.number().int().min(1).nullable().default(null),
        maxAttempted: z.number().int().min(1).nullable().default(null),
        questions: z.array(questionSchema).default([]),
      }),
    )
    .default([]),
});

const unkeyed = (q: z.infer<typeof questionSchema>) => Array.isArray(q.correct) && q.correct.length === 0;
const d = (s: string | null) => (s ? new Date(s) : null);
const settingsData = (b: z.infer<typeof settingsSchema>) => {
  const { sections: _s, ...rest } = b as typeof b & { sections?: unknown };
  return { ...rest, availableFrom: d(b.availableFrom), availableUntil: d(b.availableUntil) };
};

const fullInclude = { sections: { orderBy: { order: "asc" }, include: { questions: { orderBy: { order: "asc" } } } } } as const;

async function adminTest(id: string): Promise<AdminTest> {
  const t = await prisma.test.findUnique({ where: { id }, include: fullInclude });
  if (!t) throw new HttpError(404, "Test not found");
  return {
    ...t,
    availableFrom: t.availableFrom?.toISOString() ?? null,
    availableUntil: t.availableUntil?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    sections: t.sections.map((s): AdminSection => ({
      id: s.id,
      name: s.name,
      order: s.order,
      durationMin: s.durationMin,
      maxAttempted: s.maxAttempted,
      questions: s.questions.map((q) => ({
        id: q.id,
        order: q.order,
        type: q.type,
        text: q.text,
        options: q.options as unknown as Option[],
        correct: q.correct as unknown as string[] | NatRange,
        marks: q.marks,
        negMarks: q.negMarks,
        partialMarking: q.partialMarking,
        solution: q.solution,
        topic: q.topic,
        needsFigure: q.needsFigure,
        answerSource: q.answerSource as AdminSection["questions"][number]["answerSource"],
        sourcePage: q.sourcePage,
      })),
    })),
  };
}

r.get("/tests", async (_req, res) => {
  const tests = await prisma.test.findMany({ include: summaryInclude, orderBy: { createdAt: "desc" } });
  res.json(tests.map((t) => testSummary(t)));
});

r.post("/tests", async (req, res) => {
  const t = await prisma.test.create({ data: settingsData(settingsSchema.parse(req.body ?? {})) });
  res.json(await adminTest(t.id));
});

r.get("/tests/:id", async (req, res) => res.json(await adminTest(req.params.id)));

r.put("/tests/:id", async (req, res) => {
  const id = req.params.id;
  const b = bodySchema.parse(req.body);
  const all = b.sections.flatMap((s) => s.questions);
  if (b.published && (!all.length || all.some(unkeyed))) throw new HttpError(422, "Cannot publish: the test needs questions and every question needs an answer key");

  // Replace the sections and questions with a handful of batched queries: one query per question was a
  // round trip each and broke the 5 s transaction limit on remote databases (Neon) for long tests.
  // Existing ids are kept, because attempts store section and question ids in their layout JSON.
  await prisma.$transaction(
    async (tx) => {
      const old = await tx.test.findUnique({ where: { id }, include: { sections: { include: { questions: { select: { id: true } } } } } });
      if (!old) throw new HttpError(404, "Test not found");
      // only ids that already belong to this test are reused, so a request cannot take over another test's rows
      const oldSections = new Set(old.sections.map((s) => s.id));
      const oldQuestions = new Set(old.sections.flatMap((s) => s.questions.map((q) => q.id)));
      const taken = new Set<string>();
      const keep = (cid: string | undefined, known: Set<string>) => {
        const out = cid && known.has(cid) && !taken.has(cid) ? cid : randomUUID(); // a repeated id gets a fresh one
        taken.add(out);
        return out;
      };
      const sections = b.sections.map((s, i) => ({ id: keep(s.id, oldSections), testId: id, name: s.name, order: i, durationMin: s.durationMin, maxAttempted: s.maxAttempted }));
      const questions = b.sections.flatMap((s, i) =>
        s.questions.map(({ id: qid, ...rest }, j) => ({
          ...rest,
          id: keep(qid, oldQuestions),
          sectionId: sections[i].id,
          order: j,
          options: (rest.type === "NAT" ? [] : rest.options) as object,
          correct: rest.correct as object,
        })),
      );
      await tx.test.update({ where: { id }, data: settingsData(b) });
      await tx.section.deleteMany({ where: { testId: id } }); // cascades to the questions
      await tx.section.createMany({ data: sections });
      if (questions.length) await tx.question.createMany({ data: questions });
    },
  );
  res.json(await adminTest(id));
});

r.delete("/tests/:id", async (req, res) => {
  await prisma.test.delete({ where: { id: req.params.id } }).catch(() => {
    throw new HttpError(404, "Test not found");
  });
  res.json({ ok: true });
});

r.post("/tests/:id/duplicate", async (req, res) => {
  const t = await adminTest(req.params.id);
  const copy = await prisma.test.create({
    data: {
      ...settingsData(settingsSchema.parse(t)),
      title: `${t.title} (copy)`,
      published: false,
      sections: {
        create: t.sections.map((s) => ({
          name: s.name,
          order: s.order,
          durationMin: s.durationMin,
          maxAttempted: s.maxAttempted,
          questions: { create: s.questions.map(({ id: _id, ...q }) => ({ ...q, options: q.options as object[], correct: q.correct as object })) },
        })),
      },
    },
  });
  res.json(await adminTest(copy.id));
});

r.get("/attempts", async (req, res) => {
  const testId = z.string().optional().parse(req.query.testId);
  const list = await prisma.attempt.findMany({
    where: testId ? { testId } : {},
    include: { test: { include: summaryInclude }, user: { select: { name: true } } },
    orderBy: { startedAt: "desc" },
  });
  res.json(list.map(attemptSummary));
});

r.get("/users", async (_req, res) => {
  const users = await prisma.user.findMany({ include: { _count: { select: { attempts: true } } }, orderBy: { createdAt: "desc" } });
  res.json(users.map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.createdAt.toISOString(), attempts: u._count.attempts })));
});

// No public sign-up: admins create accounts and hand out the credentials.
r.post("/users", async (req, res) => {
  const b = z.object({ name, email, password }).parse(req.body);
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw new HttpError(409, "Email already registered");
  const u = await prisma.user.create({ data: { name: b.name, email: b.email, passwordHash: await bcrypt.hash(b.password, COST) } });
  res.json({ id: u.id, email: u.email, name: u.name, role: u.role });
});

r.put("/users/:id/password", async (req, res) => {
  const b = z.object({ password }).parse(req.body);
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, "User not found");
  if (target.role === "ADMIN" && b.password.length < 12) throw new HttpError(400, "Admin passwords must be at least 12 characters");
  await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await bcrypt.hash(b.password, COST) } });
  res.json({ ok: true });
});

r.put("/users/:id", async (req, res) => {
  const { role } = z.object({ role: z.enum(["STUDENT", "ADMIN"]) }).parse(req.body);
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, "User not found");
  if (role !== "ADMIN" && target.role === "ADMIN") {
    if (target.id === req.user!.id) throw new HttpError(400, "You can't demote yourself");
    if ((await prisma.user.count({ where: { role: "ADMIN" } })) <= 1) throw new HttpError(400, "Can't demote the last admin");
  }
  const u = await prisma.user.update({ where: { id: target.id }, data: { role } });
  res.json({ id: u.id, email: u.email, name: u.name, role: u.role });
});

r.get("/settings", async (_req, res) => res.json(await getAiSettings()));

r.put("/settings", async (req, res) => {
  const key = z.string().trim().max(500).optional();
  const model = z.string().trim().min(1).max(200).optional();
  const b = z
    .object({
      provider: z.enum(["anthropic", "openai"]).optional(),
      anthropic: z.object({ apiKey: key, model }).optional(),
      openai: z.object({ apiKey: key, model, baseUrl: z.string().trim().url().regex(/^https?:\/\//, "must be http(s)").optional() }).optional(),
    })
    .parse(req.body);
  res.json(await updateAiSettings(b));
});

export default r;
