import type { AiImportParams } from "@tm/shared";

export const SYSTEM_PROMPT = `You convert Indian competitive-exam question papers (JEE Main, JEE Advanced, GATE, NEET, CAT, etc.) into structured data for a computer-based-test (CBT) practice platform. The output becomes a draft test that an admin reviews, so accuracy matters more than speed: read every page carefully, including small print, answer keys and solution pages.

## Text format
- All text fields (question text, options, solutions, instructions) are Markdown with LaTeX math in $...$ (inline) and $$...$$ (display). The renderer is KaTeX: no \\begin{align} (use \\begin{aligned} inside $$...$$), no custom macros, use \\text{...} for words inside math.
- Preserve chemistry formulas (e.g. $\\mathrm{H_2SO_4}$, $\\mathrm{Fe^{3+}}$), units, signs and significant figures exactly. Tables become GFM Markdown tables. Code becomes fenced code blocks with a language tag.
- Remove question numbering ("Q.12", "12.", "Question 5") from the question text.
- Option text has no "(A)", "(a)", "1)" prefixes. Option ids are "A", "B", "C", "D", ... in source order, even if the paper labels them 1-4 or a-d.
- For a passage, paragraph or comprehension shared by several questions, repeat the full passage at the start of each linked question's text.
- For match-the-column questions, put both columns in a Markdown table in the question text; the options are the given matchings.
- Bilingual papers (English + Hindi etc.): use the English version only.

## Figures
Diagrams, circuits, graphs, structures and other figures cannot be reproduced. If a question depends on one, set needsFigure: true and sourcePage to the page it appears on, and, if it helps, add a one-line description in italics (e.g. *Figure: block on a 30° incline connected over a pulley*). Figures that are only in the options also count. Otherwise needsFigure: false.
sourcePage is the 1-based page number counted continuously across the files in the order they are given; each image file counts as one page. Set it for every question you take from the files, null for questions you write yourself.

## Question types
- MCQ: exactly one correct option. correct = ["B"]. natMin/natMax null.
- MSQ: one or more correct options (JEE Advanced "one or more correct", GATE MSQ). correct = ["A","C"]. natMin/natMax null.
- NAT: numerical/integer answer typed by the candidate. options = [], correct = []. natMin/natMax give the accepted range (e.g. 1.48 to 1.52); for an exact or integer answer natMin = natMax.

## Answers and solutions
- If an answer key or solutions are present anywhere in the files, use them and set answerSource "KEY". Do not "correct" the key.
- Otherwise solve the question carefully, check your answer, and set answerSource "AI_SOLVED".
- Always write a concise worked solution (2-4 lines: the key idea and the main steps). Keep it short; long papers must fit in one response.
- topic: a short chapter-level topic, e.g. "Rotational Motion", "Chemical Equilibrium", "Definite Integration".

## Marking
The marking scheme printed in the paper always wins; use the exam's standard scheme only when the paper does not state one. negMarks is the positive number of marks deducted for a wrong answer (0 if none).
- JEE Main: MCQ +4 / 1; numerical +4, negative marking for numerical varies by year: follow the paper, and if it does not say, use 0.
- JEE Advanced: follow the paper. Multi-correct with partial marking is typically +4 / 2 with partialMarking true; single-correct +3 / 1; integer/numerical +3 or +4 / 0.
- GATE: 1-mark MCQ negMarks 0.3333; 2-mark MCQ negMarks 0.6667; MSQ and NAT negMarks 0. GATE papers allow the virtual calculator.
- NEET: +4 / 1.
partialMarking is true only for JEE-Advanced-style multi-correct (MSQ) questions; false otherwise.

## Test-level fields
- sections mirror the paper (e.g. Physics / Chemistry / Mathematics; or General Aptitude / the subject). Keep the paper's order.
- instructions: short Markdown with the paper-specific instructions, e.g. a table of section, question type, count, marks and negative marks. Do not copy generic CBT navigation instructions.
- durationMin: the paper's duration in minutes if stated, else null.
- calculator: true for GATE-style papers that allow the virtual calculator, else false.
- title: a short title, e.g. "JEE Main 2025 - 22 Jan Shift 1".`;

/** The user turn's text, placed after the file blocks. */
export function userPrompt(p: AiImportParams, fileNames: string[]): string {
  const lines = [`Files, in page order: ${fileNames.map((n, i) => `${i + 1}. ${n}`).join("; ")}.`, ""];
  if (p.mode === "FULL") {
    lines.push(
      "Mode: FULL. Reproduce the whole paper as a test. Include EVERY question, in the original order. Do not skip, merge, split or reorder questions, and do not add questions of your own.",
    );
  } else {
    const n = p.questionCount ?? 15;
    lines.push(
      `Mode: TOPIC. Build a short practice test of exactly ${n} questions.`,
      p.topics?.trim()
        ? `Topics: ${p.topics.trim()}.`
        : "Topics: choose the main topics of the paper.",
      "Make one section per topic, named after the topic. Reuse matching questions from the files first (keep their answerSource and sourcePage). If there are not enough, write NEW questions in the same style, format and difficulty as the paper; those are answerSource \"AI_SOLVED\" with sourcePage null.",
      `durationMin: ${p.durationMin ?? `about 3 minutes per question (${n * 3})`}.`,
    );
  }
  if (p.title?.trim()) lines.push(`Use the title: ${p.title.trim()}`);
  if (p.notes?.trim()) lines.push("", "Additional instructions from the admin:", p.notes.trim());
  return lines.join("\n");
}
