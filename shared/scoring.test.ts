import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreAttempt, formatMarks, snapThirds, type ScoringSection } from "./scoring.ts";
import { nextStatus } from "./palette.ts";
import type { Responses } from "./types.ts";

const sec = (questions: ScoringSection["questions"], maxAttempted: number | null = null): ScoringSection => ({ id: "s", name: "S", maxAttempted, questions });
const r = (answer: any, status: any = "answered") => ({ answer, status, timeSpent: 0 });

test("GATE MCQ 1-mark with -1/3, three wrong sums to exactly -1", () => {
  const qs = [1, 2, 3].map((i) => ({ id: "q" + i, type: "MCQ" as const, correct: ["A"], marks: 1, negMarks: 1 / 3, partialMarking: false }));
  const res = scoreAttempt([sec(qs)], { q1: r("B"), q2: r("C"), q3: r("D") }, true);
  assert.equal(res.score, -1);
  assert.equal(res.wrong, 3);
  assert.equal(formatMarks(1 / 3), "1/3");
  assert.equal(formatMarks(2 / 3), "2/3");
  assert.equal(formatMarks(4), "4");
  assert.equal(snapThirds(0.33), 1 / 3);
  assert.equal(snapThirds(0.67), 2 / 3);
  assert.equal(snapThirds(0.5), 0.5);
  assert.equal(snapThirds(1), 1);
});

test("MSQ all-or-nothing and JEE Advanced partial", () => {
  const q = { id: "m", type: "MSQ" as const, correct: ["A", "C", "D"], marks: 4, negMarks: 0, partialMarking: false };
  assert.equal(scoreAttempt([sec([q])], { m: r(["A", "C", "D"]) }, true).score, 4);
  assert.equal(scoreAttempt([sec([q])], { m: r(["A", "C"]) }, true).score, 0);
  const p = { ...q, negMarks: 2, partialMarking: true };
  assert.equal(scoreAttempt([sec([p])], { m: r(["A", "C"]) }, true).score, 2);
  assert.equal(scoreAttempt([sec([p])], { m: r(["A", "B"]) }, true).score, -2);
  assert.equal(scoreAttempt([sec([p])], { m: r(["D", "C", "A"]) }, true).score, 4);
});

test("NAT range inclusive, garbage is wrong", () => {
  const q = { id: "n", type: "NAT" as const, correct: { min: 1.5, max: 1.6 }, marks: 2, negMarks: 0, partialMarking: false };
  assert.equal(scoreAttempt([sec([q])], { n: r("1.6") }, true).score, 2);
  assert.equal(scoreAttempt([sec([q])], { n: r("1.61") }, true).score, 0);
  assert.equal(scoreAttempt([sec([q])], { n: r("-") }, true).questions.n.correct, false);
});

test("answered_marked counts only when enabled; marked-only never counts", () => {
  const q = { id: "a", type: "MCQ" as const, correct: ["A"], marks: 4, negMarks: 1, partialMarking: false };
  const resp: Responses = { a: r("A", "answered_marked") };
  assert.equal(scoreAttempt([sec([q])], resp, true).score, 4);
  assert.equal(scoreAttempt([sec([q])], resp, false).score, 0);
  assert.equal(scoreAttempt([sec([q])], { a: r(null, "marked") }, true).unattempted, 1);
});

test("attempt any N: only first N evaluated", () => {
  const qs = [1, 2, 3].map((i) => ({ id: "q" + i, type: "MCQ" as const, correct: ["A"], marks: 4, negMarks: 1, partialMarking: false }));
  const res = scoreAttempt([sec(qs, 2)], { q1: r("A"), q2: r("B"), q3: r("A") }, true);
  assert.equal(res.score, 3);
  assert.equal(res.maxScore, 8);
});

test("palette transitions", () => {
  assert.deepEqual(nextStatus("not_visited", "visit", null), { status: "not_answered", answer: null });
  assert.deepEqual(nextStatus("not_answered", "save", "B"), { status: "answered", answer: "B" });
  assert.deepEqual(nextStatus("not_answered", "save", null), { status: "not_answered", answer: null });
  assert.deepEqual(nextStatus("not_answered", "mark", []), { status: "marked", answer: null });
  assert.deepEqual(nextStatus("marked", "mark", ["A"]), { status: "answered_marked", answer: ["A"] });
  assert.deepEqual(nextStatus("answered_marked", "clear", "A"), { status: "marked", answer: null });
  assert.deepEqual(nextStatus("answered", "clear", "A"), { status: "not_answered", answer: null });
  assert.deepEqual(nextStatus("answered", "visit", "A"), { status: "answered", answer: "A" });
});
