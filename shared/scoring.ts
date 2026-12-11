import type { Answer, NatRange, QStatus, QuestionType, Responses, ScoreResult, QuestionResult, SectionResult } from "./types.ts";

export interface ScoringQuestion {
  id: string;
  type: QuestionType;
  correct: string[] | NatRange;
  marks: number;
  negMarks: number;
  partialMarking: boolean;
}
export interface ScoringSection {
  id: string;
  name: string;
  maxAttempted: number | null;
  questions: ScoringQuestion[]; // in the order the candidate saw them
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

export function isEmptyAnswer(a: Answer | undefined): boolean {
  if (a == null) return true;
  if (Array.isArray(a)) return a.length === 0;
  return a.trim() === "";
}

/** Statuses whose saved answer is evaluated. */
export function isCounted(status: QStatus, markedAnsweredCounts: boolean): boolean {
  return status === "answered" || (status === "answered_marked" && markedAnsweredCounts);
}

/** Score for one evaluated answer. Returns [score, fullyCorrect]. */
export function scoreQuestion(q: ScoringQuestion, answer: Answer): [number, boolean] {
  if (q.type === "NAT") {
    const r = q.correct as NatRange;
    const v = Number(answer);
    const ok = typeof answer === "string" && answer.trim() !== "" && Number.isFinite(v) && v >= r.min - 1e-9 && v <= r.max + 1e-9;
    return ok ? [q.marks, true] : [-q.negMarks, false];
  }
  const correct = q.correct as string[];
  if (q.type === "MCQ") {
    // more than one key = all accepted (bonus / disputed questions)
    const ok = typeof answer === "string" && correct.includes(answer);
    return ok ? [q.marks, true] : [-q.negMarks, false];
  }
  // MSQ
  const chosen = new Set(Array.isArray(answer) ? answer : [answer as string]);
  const anyWrong = [...chosen].some((c) => !correct.includes(c));
  const all = !anyWrong && correct.every((c) => chosen.has(c));
  if (all) return [q.marks, true];
  if (anyWrong || !q.partialMarking) return [-q.negMarks, false];
  // JEE Advanced partial: +1 per correct option chosen, never reaching full marks
  return [Math.min(chosen.size, q.marks - 1), false];
}

export function scoreAttempt(sections: ScoringSection[], responses: Responses, markedAnsweredCounts: boolean): ScoreResult {
  const questions: Record<string, QuestionResult> = {};
  const secResults: SectionResult[] = [];
  for (const s of sections) {
    const sr: SectionResult = { sectionId: s.id, name: s.name, score: 0, maxScore: 0, correct: 0, wrong: 0, unattempted: 0 };
    let attempted = 0;
    for (const q of s.questions) {
      sr.maxScore += q.marks;
      const r = responses[q.id];
      const counts = r && isCounted(r.status, markedAnsweredCounts) && !isEmptyAnswer(r.answer);
      if (!counts || (s.maxAttempted != null && attempted >= s.maxAttempted)) {
        questions[q.id] = { questionId: q.id, evaluated: false, correct: null, score: 0 };
        sr.unattempted++;
        continue;
      }
      attempted++;
      const [score, ok] = scoreQuestion(q, r.answer);
      questions[q.id] = { questionId: q.id, evaluated: true, correct: ok, score: round(score, 4) };
      sr.score += score;
      if (ok) sr.correct++;
      else sr.wrong++;
    }
    // "attempt any N": max score only counts N questions (assumes equal marks within the section)
    if (s.maxAttempted != null && s.questions.length > s.maxAttempted && s.questions.length > 0)
      sr.maxScore = (sr.maxScore / s.questions.length) * s.maxAttempted;
    sr.score = round(sr.score, 2);
    sr.maxScore = round(sr.maxScore, 2);
    secResults.push(sr);
  }
  const sum = (k: "score" | "maxScore" | "correct" | "wrong" | "unattempted") => secResults.reduce((a, s) => a + s[k], 0);
  return {
    score: round(sum("score"), 2),
    maxScore: round(sum("maxScore"), 2),
    correct: sum("correct"),
    wrong: sum("wrong"),
    unattempted: sum("unattempted"),
    sections: secResults,
    questions,
  };
}

/** 0.33 / 0.67 / 0.666 typed or emitted by the AI -> exact thirds, so three wrong answers sum to exactly -1. */
export function snapThirds(x: number): number {
  const t = x * 3;
  return !Number.isInteger(x) && Math.abs(t - Math.round(t)) < 0.02 ? Math.round(t) / 3 : x;
}

/** "1/3" for thirds, "0.5" etc otherwise. GATE shows negative marks as fractions. */
export function formatMarks(x: number): string {
  if (Number.isInteger(x)) return String(x);
  const t = x * 3;
  if (Math.abs(t - Math.round(t)) < 1e-6) return `${Math.round(t)}/3`;
  return String(round(x, 2));
}
