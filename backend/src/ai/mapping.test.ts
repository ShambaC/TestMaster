import { test } from "node:test";
import assert from "node:assert/strict";
import { paperSchema, toTestCreate, type Paper } from "./mapping.ts";

const base = {
  options: [] as { id: string; text: string }[],
  correct: [] as string[],
  natMin: null,
  natMax: null,
  marks: 4,
  negMarks: 1,
  partialMarking: false,
  solution: " s ",
  topic: "Kinematics",
  needsFigure: false,
  answerSource: "KEY" as const,
  sourcePage: 1,
};
const opts = ["A", "B", "C", "D"].map((id) => ({ id, text: `opt ${id}` }));

const sample: Paper = {
  title: "JEE Main Mock",
  durationMin: null,
  calculator: false,
  instructions: "+4/-1",
  sections: [
    {
      name: "Physics",
      questions: [
        { ...base, type: "MCQ", text: "MCQ $x^2$", options: opts, correct: ["b"] },
        { ...base, type: "MSQ", text: "MSQ", options: opts, correct: ["A", "C", "C"], partialMarking: true, negMarks: -2 },
        { ...base, type: "NAT", text: "NAT", options: opts, natMin: 5, natMax: null, negMarks: 0, sourcePage: 0 },
        { ...base, type: "MCQ", text: "Broken MCQ", options: opts, correct: ["E"], partialMarking: true, marks: 0, needsFigure: true, sourcePage: 3 },
        { ...base, type: "NAT", text: "Unkeyed NAT", answerSource: "AI_SOLVED" },
        { ...base, type: "MCQ", text: "   " },
      ],
    },
    { name: "Empty", questions: [] },
  ],
};

test("maps model output to a Prisma create input", () => {
  assert.ok(paperSchema.safeParse(sample).success);
  const out = toTestCreate(sample, { mode: "FULL", fileNames: ["paper.pdf"] });
  assert.equal(out.title, "JEE Main Mock");
  assert.equal(out.durationMin, 180);
  assert.equal(out.published, false);
  assert.deepEqual(out.tags, ["ai-import"]);
  const secs = out.sections!.create as any[];
  assert.equal(secs.length, 1, "empty section dropped");
  const [mcq, msq, nat, broken, unkeyed, ...rest] = secs[0].questions.create;
  assert.equal(rest.length, 0, "blank question dropped");

  assert.deepEqual(mcq.correct, ["B"]);
  assert.equal(mcq.solution, "s");
  assert.equal(mcq.order, 0);

  assert.deepEqual(msq.correct, ["A", "C"]);
  assert.equal(msq.partialMarking, true);
  assert.equal(msq.negMarks, 2);

  assert.deepEqual(nat.options, []);
  assert.deepEqual(nat.correct, { min: 5, max: 5 });
  assert.equal(nat.sourcePage, null);

  assert.deepEqual(broken.correct, []);
  assert.equal(broken.answerSource, "KEY");
  assert.equal(broken.partialMarking, false);
  assert.equal(broken.marks, 4);
  assert.equal(broken.needsFigure, true);
  assert.equal(broken.sourcePage, 3);
  assert.equal(broken.order, 3);

  assert.deepEqual(unkeyed.correct, []);
});

test("params override model values; TOPIC defaults to 3 min per question", () => {
  const p = { ...sample, durationMin: 60 };
  assert.equal(toTestCreate(p, { mode: "FULL", title: "Mine", durationMin: 90, fileNames: [] }).title, "Mine");
  assert.equal(toTestCreate(p, { mode: "FULL", durationMin: 90, fileNames: [] }).durationMin, 90);
  assert.equal(toTestCreate(sample, { mode: "TOPIC", fileNames: [] }).durationMin, 15);
});

test("no questions throws", () => {
  assert.throws(() => toTestCreate({ ...sample, sections: [] }, { mode: "FULL", fileNames: [] }), /No questions/);
});

test("keeps only images cropped by this job; invented ones are stripped and flagged", () => {
  const q = { ...base, type: "MCQ" as const, correct: ["A"], sourcePage: 2 };
  const p: Paper = {
    ...sample,
    sections: [{ name: "S", questions: [
      { ...q, text: "See ![Figure](/api/assets/ok1)", options: [{ id: "A", text: "![Figure](/api/assets/ok2)" }, { id: "B", text: "x" }] },
      { ...q, text: "Graph ![Graph of v vs t](https://evil.example/x.png)", options: [{ id: "A", text: "![](/api/assets/made-up)" }] },
      { ...q, text: "![Fig [1]](https://evil.example/x.png) ![x][r]\n\n[r]: https://evil.example/y.png", options: [{ id: "A", text: "a" }] },
    ] }],
  };
  const out = toTestCreate(p, { mode: "FULL", fileNames: [] }, new Set(["ok1", "ok2"]));
  const [kept, bad, tricky] = (out.sections!.create as any[])[0].questions.create;
  assert.equal(kept.text, "See ![Figure](/api/assets/ok1)");
  assert.equal(kept.options[0].text, "![Figure](/api/assets/ok2)");
  assert.equal(kept.needsFigure, false);
  assert.equal(bad.text, "Graph *Graph of v vs t*");
  assert.equal(bad.options[0].text, "");
  assert.equal(bad.needsFigure, true);
  assert.doesNotMatch(tricky.text, /!\[/, "nested-alt and reference-style images neutralized");
  assert.equal(tricky.needsFigure, true);
});
