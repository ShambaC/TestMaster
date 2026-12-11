import { z } from "zod";
import type { AiImportParams } from "@tm/shared";
import { snapThirds } from "@tm/shared";
import type { Prisma } from "../generated/prisma/client.ts";

// Hand-written: structured outputs need additionalProperties:false and every property required on each object.
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const str = { type: "string" };

export const paperJsonSchema = obj({
  title: str,
  durationMin: { type: ["integer", "null"] },
  calculator: { type: "boolean" },
  instructions: str,
  sections: {
    type: "array",
    items: obj({
      name: str,
      questions: {
        type: "array",
        items: obj({
          type: { type: "string", enum: ["MCQ", "MSQ", "NAT"] },
          text: str,
          options: { type: "array", items: obj({ id: str, text: str }) },
          correct: { type: "array", items: str },
          natMin: { type: ["number", "null"] },
          natMax: { type: ["number", "null"] },
          marks: { type: "number" },
          negMarks: { type: "number" },
          partialMarking: { type: "boolean" },
          solution: str,
          topic: str,
          needsFigure: { type: "boolean" },
          answerSource: { type: "string", enum: ["KEY", "AI_SOLVED"] },
          sourcePage: { type: ["integer", "null"] },
        }),
      },
    }),
  },
});

// Structural check only; repairs happen in toTestCreate.
export const paperSchema = z.object({
  title: z.string(),
  durationMin: z.number().nullable(),
  calculator: z.boolean(),
  instructions: z.string(),
  sections: z.array(
    z.object({
      name: z.string(),
      questions: z.array(
        z.object({
          type: z.enum(["MCQ", "MSQ", "NAT"]),
          text: z.string(),
          options: z.array(z.object({ id: z.string(), text: z.string() })),
          correct: z.array(z.string()),
          natMin: z.number().nullable(),
          natMax: z.number().nullable(),
          marks: z.number(),
          negMarks: z.number(),
          partialMarking: z.boolean(),
          solution: z.string(),
          topic: z.string(),
          needsFigure: z.boolean(),
          answerSource: z.enum(["KEY", "AI_SOLVED"]),
          sourcePage: z.number().nullable(),
        }),
      ),
    }),
  ),
});
export type Paper = z.infer<typeof paperSchema>;
type Q = Paper["sections"][number]["questions"][number];

function question(q: Q, order: number): Prisma.QuestionCreateWithoutSectionInput {
  const isNat = q.type === "NAT";
  const options = isNat ? [] : q.options.map((o) => ({ id: o.id.trim().toUpperCase(), text: o.text.trim() }));
  const ids = new Set(options.map((o) => o.id));
  let correct: string[] | { min: number; max: number } = isNat
    ? []
    : [...new Set(q.correct.map((c) => c.trim().toUpperCase()))].filter((c) => ids.has(c));
  if (isNat) {
    const lo = q.natMin ?? q.natMax;
    const hi = q.natMax ?? q.natMin;
    // Both null: leave unkeyed ([]) for the admin rather than inventing a value.
    if (lo !== null && hi !== null) correct = { min: Math.min(lo, hi), max: Math.max(lo, hi) };
  }
  const page = q.sourcePage === null ? null : Math.round(q.sourcePage);
  return {
    order,
    type: q.type,
    text: q.text.trim(),
    options,
    correct,
    marks: q.marks > 0 ? q.marks : 4,
    negMarks: snapThirds(Math.abs(q.negMarks)),
    partialMarking: q.type === "MSQ" && q.partialMarking,
    solution: q.solution.trim(),
    topic: q.topic.trim(),
    needsFigure: q.needsFigure,
    answerSource: q.answerSource,
    sourcePage: page !== null && page >= 1 ? page : null,
  };
}

/** Maps validated model output to a nested Prisma create. Throws if nothing usable remains. */
export function toTestCreate(p: Paper, params: AiImportParams & { fileNames: string[] }): Prisma.TestCreateInput {
  const sections = p.sections
    .map((s) => ({ name: s.name.trim() || "Section", questions: s.questions.filter((q) => q.text.trim()) }))
    .filter((s) => s.questions.length);
  if (!sections.length) throw new Error("No questions found in the uploaded files");
  const count = sections.reduce((n, s) => n + s.questions.length, 0);
  const duration = Math.round(params.durationMin ?? p.durationMin ?? (params.mode === "TOPIC" ? count * 3 : 180));
  return {
    title: params.title?.trim() || p.title.trim() || "AI import",
    description: `AI import (${params.mode}) from ${params.fileNames.join(", ")}`,
    instructions: p.instructions.trim(),
    published: false,
    tags: ["ai-import"],
    durationMin: duration >= 1 ? duration : 180,
    calculator: p.calculator,
    sections: {
      create: sections.map((s, i) => ({
        name: s.name,
        order: i,
        questions: { create: s.questions.map(question) },
      })),
    },
  };
}
