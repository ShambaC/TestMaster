import { scoreAttempt, type AttemptSummary, type NatRange, type Responses, type ScoringSection, type TestSummary } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError } from "../auth.ts";

export interface Layout {
  sections: { id: string; questionIds: string[]; optionOrder: Record<string, string[]> }[];
}

type Sec = { maxAttempted: number | null; durationMin: number | null; questions: { marks: number }[] };

export const effectiveDuration = (t: { sectionTimed: boolean; durationMin: number }, secs: Sec[]) =>
  t.sectionTimed ? secs.reduce((a, s) => a + (s.durationMin ?? 0), 0) : t.durationMin;

/** "attempt any N" sections count N questions (average marks x N). */
export const totalMarks = (secs: Sec[]) =>
  Math.round(
    secs.reduce((sum, s) => {
      const total = s.questions.reduce((a, q) => a + q.marks, 0);
      const n = s.questions.length;
      return sum + (s.maxAttempted != null && n > s.maxAttempted ? (total / n) * s.maxAttempted : total);
    }, 0) * 100,
  ) / 100;

export const summaryInclude = { sections: { orderBy: { order: "asc" }, include: { questions: { select: { marks: true } } } } } as const;
export const fullInclude = {
  test: { include: { sections: { orderBy: { order: "asc" }, include: { questions: { orderBy: { order: "asc" } } } } } },
  user: { select: { name: true } },
} as const;

export function testSummary(
  t: { id: string; title: string; description: string; tags: string[]; durationMin: number; sectionTimed: boolean; published: boolean; availableFrom: Date | null; availableUntil: Date | null; maxAttempts: number | null; sections: Sec[] },
  myAttempts?: number,
): TestSummary {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    tags: t.tags,
    durationMin: effectiveDuration(t, t.sections),
    questionCount: t.sections.reduce((a, s) => a + s.questions.length, 0),
    totalMarks: totalMarks(t.sections),
    published: t.published,
    availableFrom: t.availableFrom?.toISOString() ?? null,
    availableUntil: t.availableUntil?.toISOString() ?? null,
    maxAttempts: t.maxAttempts,
    ...(myAttempts === undefined ? {} : { myAttempts }),
  };
}

export const attemptSummary = (a: {
  id: string; testId: string; status: "IN_PROGRESS" | "SUBMITTED"; startedAt: Date; submittedAt: Date | null; score: number | null;
  test: { title: string; sections: Sec[] }; user?: { name: string };
}): AttemptSummary => ({
  id: a.id,
  testId: a.testId,
  testTitle: a.test.title,
  ...(a.user ? { userName: a.user.name } : {}),
  status: a.status,
  startedAt: a.startedAt.toISOString(),
  submittedAt: a.submittedAt?.toISOString() ?? null,
  score: a.score,
  totalMarks: totalMarks(a.test.sections),
});

type FullAttempt = NonNullable<Awaited<ReturnType<typeof findAttempt>>>;
export const findAttempt = (id: string) => prisma.attempt.findUnique({ where: { id }, include: fullInclude });

/** Score + mark SUBMITTED (no-op if already submitted). */
export async function finalize(a: FullAttempt, at: Date) {
  const questions = new Map(a.test.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  const layout = a.layout as unknown as Layout;
  const sections: ScoringSection[] = layout.sections.flatMap((ls) => {
    const s = a.test.sections.find((x) => x.id === ls.id);
    if (!s) return [];
    return [{
      id: s.id,
      name: s.name,
      maxAttempted: s.maxAttempted,
      questions: ls.questionIds.flatMap((id) => {
        const q = questions.get(id);
        return q ? [{ id, type: q.type, correct: q.correct as string[] | NatRange, marks: q.marks, negMarks: q.negMarks, partialMarking: q.partialMarking }] : [];
      }),
    }];
  });
  const result = scoreAttempt(sections, a.responses as unknown as Responses, a.test.markedAnsweredCounts);
  await prisma.attempt.updateMany({
    where: { id: a.id, status: "IN_PROGRESS" },
    data: { status: "SUBMITTED", submittedAt: at, score: result.score, result: result as object },
  });
}

/** Loads an attempt for its owner (or an admin unless ownerOnly), finalizing it first if the deadline passed. */
export async function loadAttempt(id: string, user: { id: string; role: string }, ownerOnly = false) {
  let a = await findAttempt(id);
  if (!a || (a.userId !== user.id && (ownerOnly || user.role !== "ADMIN"))) throw new HttpError(404, "Attempt not found");
  if (a.status === "IN_PROGRESS" && Date.now() > a.deadline.getTime()) {
    await finalize(a, a.deadline);
    a = (await findAttempt(id))!;
  }
  return a;
}

/** sectionTimed: each section opens when the previous one's clock ends. */
export function sectionWindows(startedAt: Date, sections: { id: string; durationMin: number | null }[]) {
  let t = startedAt.getTime();
  return new Map(sections.map((s) => {
    const opens = t;
    t += (s.durationMin ?? 0) * 60000;
    return [s.id, { opens, closes: t }] as const;
  }));
}
