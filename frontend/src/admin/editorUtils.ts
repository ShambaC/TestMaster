import type { AdminQuestion, AdminTest, NatRange, Option, QuestionType, TestSettings } from "@tm/shared";

const letter = (i: number) => String.fromCharCode(65 + i);

/** Re-letter options A,B,C.. in their current order; `correct` (old ids) follows the options it pointed at. */
export function relabel(options: Option[], correct: string[]) {
  const map = new Map(options.map((o, i) => [o.id, letter(i)]));
  return {
    options: options.map((o, i) => ({ id: letter(i), text: o.text })),
    correct: correct.map((c) => map.get(c)).filter((x): x is string => !!x).sort(),
  };
}

/** Apply a structural change to the option list (add/remove/move) and return the question patch. */
export function editOptions(q: AdminQuestion, fn: (o: Option[]) => Option[]): Partial<AdminQuestion> {
  return relabel(fn(q.options), Array.isArray(q.correct) ? q.correct : []);
}
export const newOption = (): Option => ({ id: "+", text: "" });

/** Patch for switching question type; resets `correct` to something valid for the new type. */
export function setType(q: AdminQuestion, type: QuestionType): Partial<AdminQuestion> {
  if (type === q.type) return {};
  if (type === "NAT") return { type, options: [], correct: [], partialMarking: false };
  const old = Array.isArray(q.correct) ? q.correct : [];
  const options = q.options.length ? q.options : ["A", "B", "C", "D"].map((id) => ({ id, text: "" }));
  return { type, options, correct: type === "MCQ" ? old.slice(0, 1) : old, partialMarking: type === "MSQ" && q.partialMarking };
}

/** "1/3", "-1/3", "0.25", "2" -> number; null if invalid. */
export function parseMarks(s: string): number | null {
  const t = s.trim().replace("−", "-");
  const m = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return +m[2] ? +m[1] / +m[2] : null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

export function isUnkeyed(q: AdminQuestion): boolean {
  const c = q.correct;
  if (q.type === "NAT") return Array.isArray(c) || !Number.isFinite(c.min) || !Number.isFinite(c.max);
  return !Array.isArray(c) || c.length === 0;
}
export const isFlagged = (q: AdminQuestion) => q.needsFigure || q.answerSource === "AI_SOLVED" || isUnkeyed(q);

export interface Preset {
  label: string;
  q: (q: AdminQuestion) => Partial<AdminQuestion>;
  settings?: Partial<TestSettings>;
}
export const PRESETS: Record<string, Preset> = {
  jeeMain: { label: "JEE Main (+4/−1)", q: () => ({ marks: 4, negMarks: 1, partialMarking: false }), settings: { calculator: false, lockSubmitUntilEnd: false } },
  gate: {
    label: "GATE (1 mark −1/3, 2 mark −2/3, MSQ/NAT no negative)",
    q: (q) => ({ partialMarking: false, negMarks: q.type === "MCQ" ? q.marks / 3 : 0 }),
    settings: { calculator: true, lockSubmitUntilEnd: true },
  },
  jeeAdv: {
    label: "JEE Advanced (partial marking)",
    q: (q) =>
      q.type === "MSQ" ? { marks: 4, negMarks: 2, partialMarking: true }
      : q.type === "NAT" ? { marks: 4, negMarks: 0, partialMarking: false }
      : { marks: 3, negMarks: 1, partialMarking: false },
    settings: { calculator: false, lockSubmitUntilEnd: false },
  },
  none: { label: "No negative marking", q: () => ({ negMarks: 0, partialMarking: false }) },
};

export function applyPreset(t: AdminTest, key: string): AdminTest {
  const p = PRESETS[key];
  return { ...t, ...p.settings, sections: t.sections.map((s) => ({ ...s, questions: s.questions.map((q) => ({ ...q, ...p.q(q) })) })) };
}

/** Questions, max marks (honours "attempt any N" by taking the N best), sum of section durations. */
export function totals(t: AdminTest) {
  let questions = 0, marks = 0, sectionSum = 0;
  for (const s of t.sections) {
    const m = s.questions.map((q) => q.marks).sort((a, b) => b - a).slice(0, s.maxAttempted ?? undefined);
    questions += s.questions.length;
    marks += m.reduce((a, b) => a + b, 0);
    sectionSum += s.durationMin ?? 0;
  }
  return { questions, marks, sectionSum };
}

export const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (s: string) => (s ? new Date(s).toISOString() : null);

export type { NatRange };
