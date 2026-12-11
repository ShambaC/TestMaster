// @ts-nocheck -- node:test types are not in the frontend tsconfig; run with tsx (see editorUtils.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AdminQuestion, AdminTest } from "@tm/shared";
import { applyPreset, editOptions, isUnkeyed, newOption, parseMarks, relabel, setType, totals } from "./editorUtils.ts";

const q = (p: Partial<AdminQuestion> = {}): AdminQuestion => ({
  id: "q", order: 0, type: "MSQ", text: "", options: ["A", "B", "C", "D"].map((id) => ({ id, text: id.toLowerCase() })),
  correct: ["B", "D"], marks: 2, negMarks: 0, partialMarking: true, solution: "", topic: "", needsFigure: false, answerSource: "KEY", sourcePage: null, ...p,
});

test("relabel keeps correct on the same option after removal", () => {
  const r = editOptions(q(), (o) => o.filter((x) => x.id !== "A"));
  assert.deepEqual(r.options!.map((o) => o.text), ["b", "c", "d"]);
  assert.deepEqual(r.correct, ["A", "C"]); // b->A, d->C
});
test("move + add + drop of deleted correct", () => {
  const moved = editOptions(q(), (o) => [o[1], o[0], o[2], o[3]]);
  assert.deepEqual(moved.correct, ["A", "D"]);
  const added = editOptions(q(), (o) => [...o, newOption()]);
  assert.equal(added.options!.at(-1)!.id, "E");
  assert.deepEqual(editOptions(q(), (o) => o.filter((x) => x.id !== "B")).correct, ["C"]);
  assert.deepEqual(relabel([], ["A"]).correct, []);
});
test("parseMarks", () => {
  assert.equal(parseMarks("1/3"), 1 / 3);
  assert.equal(parseMarks("-2/3"), -2 / 3);
  assert.equal(parseMarks("0.25"), 0.25);
  assert.equal(parseMarks("1"), 1);
  assert.equal(parseMarks("abc"), null);
  assert.equal(parseMarks("1/0"), null);
  assert.equal(parseMarks(""), null);
});
test("setType resets correct", () => {
  assert.deepEqual(setType(q(), "MCQ").correct, ["B"]);
  const nat = setType(q(), "NAT");
  assert.deepEqual([nat.options, nat.correct, nat.partialMarking], [[], [], false]);
  const back = setType(q({ type: "NAT", options: [], correct: { min: 1, max: 2 } }), "MCQ");
  assert.equal(back.options!.length, 4);
  assert.deepEqual(back.correct, []);
});
test("presets", () => {
  const t = { sections: [{ maxAttempted: null, durationMin: null, questions: [q({ type: "MCQ", marks: 2 }), q({ type: "NAT", marks: 1, correct: { min: 1, max: 1 } })] }], calculator: false, lockSubmitUntilEnd: false } as unknown as AdminTest;
  const g = applyPreset(t, "gate");
  assert.equal(g.sections[0].questions[0].negMarks, 2 / 3);
  assert.equal(g.sections[0].questions[1].negMarks, 0);
  assert.equal(g.sections[0].questions[0].marks, 2);
  assert.ok(g.calculator && g.lockSubmitUntilEnd);
  assert.equal(applyPreset(t, "jeeAdv").sections[0].questions[0].marks, 4 - 1);
});
test("unkeyed + totals", () => {
  assert.ok(isUnkeyed(q({ correct: [] })));
  assert.ok(isUnkeyed(q({ type: "NAT", correct: [] })));
  assert.ok(!isUnkeyed(q({ type: "NAT", correct: { min: 1, max: 1 } })));
  const t = { sections: [{ maxAttempted: 1, durationMin: 10, questions: [q({ marks: 1 }), q({ marks: 4 })] }] } as unknown as AdminTest;
  assert.deepEqual(totals(t), { questions: 2, marks: 4, sectionSum: 10 });
});
