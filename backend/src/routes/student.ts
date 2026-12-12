import { Router } from "express";
import { z } from "zod";
import { isCounted, isEmptyAnswer, type AttemptResult, type AttemptView, type ExamQuestion, type NatRange, type Option, type Response, type ScoreResult } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAuth } from "../auth.ts";
import { attemptSummary, effectiveDuration, finalize, findAttempt, loadAttempt, sectionWindows, summaryInclude, testSummary, type Layout } from "../lib/attempts.ts";

const r = Router();
r.use(requireAuth);

const GRACE = 5000;
const shuffle = <T>(a: T[]): T[] => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

r.get("/tests", async (req, res) => {
  const now = new Date();
  const tests = await prisma.test.findMany({
    where: { published: true, AND: [{ OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] }, { OR: [{ availableUntil: null }, { availableUntil: { gte: now } }] }] },
    include: summaryInclude,
    orderBy: { createdAt: "desc" },
  });
  const counts = await prisma.attempt.groupBy({ by: ["testId"], where: { userId: req.user!.id }, _count: true });
  const mine = new Map(counts.map((c) => [c.testId, c._count]));
  res.json(tests.map((t) => testSummary(t, mine.get(t.id) ?? 0)));
});

r.get("/tests/:id", async (req, res) => {
  const t = await prisma.test.findUnique({ where: { id: req.params.id }, include: summaryInclude });
  if (!t || (!t.published && req.user!.role !== "ADMIN")) throw new HttpError(404, "Test not found");
  const myAttempts = await prisma.attempt.count({ where: { userId: req.user!.id, testId: t.id } });
  res.json({
    ...testSummary(t, myAttempts),
    instructions: t.instructions,
    sectionTimed: t.sectionTimed,
    calculator: t.calculator,
    markedAnsweredCounts: t.markedAnsweredCounts,
    sections: t.sections.map((s) => ({ name: s.name, questionCount: s.questions.length, durationMin: s.durationMin, maxAttempted: s.maxAttempted })),
  });
});

r.post("/tests/:id/attempts", async (req, res) => {
  const user = req.user!;
  const t = await prisma.test.findUnique({
    where: { id: req.params.id },
    include: { sections: { orderBy: { order: "asc" }, include: { questions: { orderBy: { order: "asc" }, select: { id: true, type: true, options: true, marks: true } } } } },
  });
  if (!t || (!t.published && user.role !== "ADMIN")) throw new HttpError(404, "Test not found");

  const open = await prisma.attempt.findFirst({ where: { userId: user.id, testId: t.id, status: "IN_PROGRESS" } });
  if (open) {
    if (open.deadline.getTime() > Date.now()) return void res.json({ attemptId: open.id });
    await finalize((await findAttempt(open.id))!, open.deadline);
  }

  const now = new Date();
  // admins preview without window / attempt limits
  if (user.role !== "ADMIN") {
    if (t.availableFrom && now < t.availableFrom) throw new HttpError(403, "This test is not open yet");
    if (t.availableUntil && now > t.availableUntil) throw new HttpError(403, "This test is closed");
    if (t.maxAttempts != null && (await prisma.attempt.count({ where: { userId: user.id, testId: t.id } })) >= t.maxAttempts)
      throw new HttpError(403, "No attempts left for this test");
  }
  if (!t.sections.some((s) => s.questions.length)) throw new HttpError(409, "This test has no questions");

  const layout: Layout = {
    sections: t.sections.map((s) => {
      const qs = t.shuffleQuestions ? shuffle(s.questions) : s.questions;
      return {
        id: s.id,
        questionIds: qs.map((q) => q.id),
        optionOrder: Object.fromEntries(
          qs.filter((q) => t.shuffleOptions && q.type !== "NAT").map((q) => [q.id, shuffle((q.options as unknown as Option[]).map((o) => o.id))]),
        ),
      };
    }),
  };
  const a = await prisma.attempt.create({
    data: { userId: user.id, testId: t.id, layout: layout as object, deadline: new Date(now.getTime() + effectiveDuration(t, t.sections) * 60000) },
  });
  res.json({ attemptId: a.id });
});

r.get("/attempts", async (req, res) => {
  const list = await prisma.attempt.findMany({ where: { userId: req.user!.id }, include: { test: { include: summaryInclude } }, orderBy: { startedAt: "desc" } });
  // a hidden-result test must not leak its score through the history list
  const admin = req.user!.role === "ADMIN";
  res.json(list.map((a) => ({ ...attemptSummary(a), ...(a.test.showResult || admin || a.status !== "SUBMITTED" ? {} : { score: null }) })));
});

/** Candidate-safe question: never copies correct/solution. */
const examQuestion = (q: { id: string; type: "MCQ" | "MSQ" | "NAT"; text: string; options: unknown; marks: number; negMarks: number }, order?: string[]): ExamQuestion => {
  let options = q.options as Option[];
  if (order) options = order.flatMap((id) => options.filter((o) => o.id === id));
  return { id: q.id, type: q.type, text: q.text, options: options.map((o) => ({ id: o.id, text: o.text })), marks: q.marks, negMarks: q.negMarks };
};

/** Sections in layout order; questions deleted from the test since the attempt began are skipped. */
const layoutSections = (a: NonNullable<Awaited<ReturnType<typeof findAttempt>>>) => {
  const layout = a.layout as unknown as Layout;
  return layout.sections.flatMap((ls) => {
    const s = a.test.sections.find((x) => x.id === ls.id);
    if (!s) return [];
    const qs = ls.questionIds.flatMap((id) => s.questions.find((q) => q.id === id) ?? []);
    return [{ s, ls, qs }];
  });
};

r.get("/attempts/:id", async (req, res) => {
  const a = await loadAttempt(req.params.id, req.user!);
  const t = a.test;
  const win = sectionWindows(a.startedAt, t.sections);
  const view: AttemptView = {
    id: a.id,
    status: a.status,
    serverNow: new Date().toISOString(),
    startedAt: a.startedAt.toISOString(),
    deadline: a.deadline.toISOString(),
    candidateName: a.user.name,
    test: { id: t.id, title: t.title, instructions: t.instructions, sectionTimed: t.sectionTimed, calculator: t.calculator, lockSubmitUntilEnd: t.lockSubmitUntilEnd, markedAnsweredCounts: t.markedAnsweredCounts, showResult: t.showResult },
    sections: layoutSections(a).map(({ s, ls, qs }) => ({
      id: s.id,
      name: s.name,
      durationMin: s.durationMin,
      maxAttempted: s.maxAttempted,
      questions: qs.map((q) => examQuestion(q, ls.optionOrder[q.id])),
      opensAt: t.sectionTimed ? new Date(win.get(s.id)!.opens).toISOString() : null,
      closesAt: t.sectionTimed ? new Date(win.get(s.id)!.closes).toISOString() : null,
    })),
    responses: a.responses as unknown as AttemptView["responses"],
  };
  res.json(view);
});

const responseBody = z.object({
  answer: z.union([z.string(), z.array(z.string()), z.null()]),
  status: z.enum(["not_visited", "not_answered", "answered", "marked", "answered_marked"]),
  timeSpent: z.number().min(0),
});

r.put("/attempts/:id/responses/:questionId", async (req, res) => {
  const body: Response = responseBody.parse(req.body);
  const { id, questionId } = req.params;
  const a = await findAttempt(id);
  if (!a || a.userId !== req.user!.id) throw new HttpError(404, "Attempt not found");
  const now = Date.now();
  if (a.status !== "IN_PROGRESS" || now > a.deadline.getTime() + GRACE) throw new HttpError(409, "This attempt is closed");

  const section = a.test.sections.find((s) => s.questions.some((q) => q.id === questionId));
  const inLayout = (a.layout as unknown as Layout).sections.some((ls) => ls.id === section?.id && ls.questionIds.includes(questionId));
  const q = section?.questions.find((x) => x.id === questionId);
  if (!section || !q || !inLayout) throw new HttpError(404, "Question not in this attempt");

  if (a.test.sectionTimed) {
    const w = sectionWindows(a.startedAt, a.test.sections).get(section.id)!;
    if (now < w.opens - GRACE || now > w.closes + GRACE) throw new HttpError(409, "This section is not open");
  }

  const ids = (q.options as unknown as Option[]).map((o) => o.id);
  const ans = body.answer;
  const valid =
    ans === null ||
    (q.type === "MCQ" && typeof ans === "string" && ids.includes(ans)) ||
    (q.type === "MSQ" && Array.isArray(ans) && new Set(ans).size === ans.length && ans.every((x) => ids.includes(x))) ||
    (q.type === "NAT" && typeof ans === "string" && ans.length <= 15 && /^-?\d*\.?\d*$/.test(ans));
  if (!valid) throw new HttpError(400, `Invalid answer for a ${q.type} question`);

  const counted = (x: Response | undefined) => !!x && isCounted(x.status, a.test.markedAnsweredCounts) && !isEmptyAnswer(x.answer);
  if (section.maxAttempted != null && counted(body)) {
    const saved = a.responses as unknown as Record<string, Response>;
    const others = section.questions.filter((x) => x.id !== questionId && counted(saved[x.id])).length;
    if (others + 1 > section.maxAttempted) throw new HttpError(422, `You can attempt only ${section.maxAttempted} question${section.maxAttempted === 1 ? "" : "s"} in this section.`);
  }

  // atomic per-key write: concurrent PUTs for different questions can't overwrite each other
  const n = await prisma.$executeRaw`UPDATE "Attempt" SET responses = jsonb_set(responses, ARRAY[${questionId}]::text[], ${JSON.stringify(body)}::jsonb) WHERE id = ${id} AND status = 'IN_PROGRESS'`;
  if (!n) throw new HttpError(409, "This attempt is closed");
  res.json({ ok: true, serverNow: new Date().toISOString() });
});

r.post("/attempts/:id/submit", async (req, res) => {
  const a = await loadAttempt(req.params.id, req.user!, true);
  if (a.status === "IN_PROGRESS") {
    const now = Date.now();
    if (a.test.lockSubmitUntilEnd && now < a.deadline.getTime() - GRACE) throw new HttpError(409, "Submit is enabled only when time is over.");
    await finalize(a, new Date(Math.min(now, a.deadline.getTime())));
  }
  res.json({ ok: true });
});

r.get("/attempts/:id/result", async (req, res) => {
  const a = await loadAttempt(req.params.id, req.user!);
  if (a.status === "IN_PROGRESS") throw new HttpError(409, "Attempt is still in progress");
  const admin = req.user!.role === "ADMIN";
  if (!a.test.showResult && !admin) throw new HttpError(403, "Results are not available for this test");
  const showSolutions = a.test.showSolutions || admin;
  const responses = a.responses as unknown as Record<string, Response>;
  const out: AttemptResult = {
    attempt: attemptSummary({ ...a, test: { title: a.test.title, sections: a.test.sections } }),
    result: a.result as unknown as ScoreResult,
    timeTakenSec: Math.round((a.submittedAt!.getTime() - a.startedAt.getTime()) / 1000),
    showSolutions,
    sections: layoutSections(a).map(({ s, ls, qs }) => ({
      id: s.id,
      name: s.name,
      durationMin: s.durationMin,
      maxAttempted: s.maxAttempted,
      questions: qs.map((q) => ({
        ...examQuestion(q, ls.optionOrder[q.id]),
        topic: q.topic,
        response: responses[q.id] ?? null,
        ...(showSolutions ? { correct: q.correct as string[] | NatRange, solution: q.solution } : {}),
      })),
    })),
  };
  res.json(out);
});

export default r;
