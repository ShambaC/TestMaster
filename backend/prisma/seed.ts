import { prisma } from "../src/db.ts";

const title = "Sample GATE-style Mock";
const opts = (...t: string[]) => t.map((text, i) => ({ id: "ABCD"[i]!, text }));
type Q = { type: "MCQ" | "MSQ" | "NAT"; text: string; options?: { id: string; text: string }[]; correct: string[] | { min: number; max: number }; marks: number; negMarks?: number; solution: string; topic: string };
const mcq = (text: string, o: string[], key: string, marks: number, topic: string, solution: string): Q => ({ type: "MCQ", text, options: opts(...o), correct: [key], marks, negMarks: marks / 3, solution, topic });
const msq = (text: string, o: string[], keys: string[], marks: number, topic: string, solution: string): Q => ({ type: "MSQ", text, options: opts(...o), correct: keys, marks, solution, topic });
const nat = (text: string, min: number, max: number, marks: number, topic: string, solution: string): Q => ({ type: "NAT", text, correct: { min, max }, marks, solution, topic });

const sections: { name: string; questions: Q[] }[] = [
  {
    name: "General Aptitude",
    questions: [
      mcq("Choose the word most similar in meaning to **frugal**.", ["Wasteful", "Thrifty", "Generous", "Careless"], "B", 1, "Verbal", "Frugal means careful with money, i.e. thrifty."),
      mcq("The ratio of boys to girls in a class is 3:2. If there are 30 students, how many are girls?", ["10", "12", "15", "18"], "B", 1, "Ratio", "Girls = $30 \\times \\frac{2}{5} = 12$."),
      mcq(
        "The table shows the monthly sales (in units) of a shop.\n\n| Month | Jan | Feb | Mar |\n|-------|-----|-----|-----|\n| Sales | 120 | 150 | 180 |\n\nBy what percentage did sales rise from January to March?",
        ["30%", "40%", "50%", "60%"], "C", 2, "Data Interpretation", "Rise = $(180-120)/120 = 50\\%$.",
      ),
      nat("A train 150 m long crosses a pole in 10 s. What is its speed in km/h?", 54, 54, 1, "Speed", "Speed = 15 m/s = $15 \\times 3.6 = 54$ km/h."),
      msq("Which of the following are prime numbers?", ["2", "9", "11", "15"], ["A", "C"], 2, "Number Theory", "9 = 3x3 and 15 = 3x5 are composite; 2 and 11 are prime."),
    ],
  },
  {
    name: "Technical",
    questions: [
      mcq("Evaluate $\\int_0^1 x^2\\,dx$.", ["$\\frac{1}{2}$", "$\\frac{1}{3}$", "$\\frac{1}{4}$", "$1$"], "B", 1, "Calculus", "$\\int_0^1 x^2\\,dx = \\left[\\frac{x^3}{3}\\right]_0^1 = \\frac{1}{3}$."),
      mcq("What is the worst-case time complexity of binary search on $n$ sorted elements?", ["$O(n)$", "$O(\\log n)$", "$O(n \\log n)$", "$O(1)$"], "B", 2, "Algorithms", "The search space halves every step, giving $O(\\log n)$."),
      mcq("Which data structure follows the LIFO principle?", ["Queue", "Stack", "Heap", "Linked list"], "B", 1, "Data Structures", "A stack pops the most recently pushed element first."),
      msq("Which of the following sorting algorithms are stable?", ["Merge sort", "Quick sort", "Insertion sort", "Heap sort"], ["A", "C"], 2, "Algorithms", "Merge and insertion sort preserve the order of equal keys; standard quick and heap sort do not."),
      nat("A full binary tree has 10 leaves. How many internal nodes does it have?", 9, 9, 2, "Trees", "In a full binary tree, internal nodes = leaves - 1 = 9."),
      nat("Compute $\\det\\begin{pmatrix}2 & 1\\\\ 1 & 3\\end{pmatrix}$.", 4.99, 5.01, 1, "Linear Algebra", "$2\\cdot 3 - 1\\cdot 1 = 5$."),
    ],
  },
];

if (await prisma.test.findFirst({ where: { title } })) console.log("Seed skipped: test already exists");
else {
  await prisma.test.create({
    data: {
      title,
      description: "A short demo mock in the GATE style: MCQ, MSQ and NAT questions.",
      instructions: "- The clock counts down; the test ends automatically at zero.\n- MCQ wrong answers carry negative marks (1/3 of the marks); MSQ and NAT carry none.\n- Use the on-screen calculator where needed.",
      published: true,
      tags: ["GATE", "Demo"],
      durationMin: 30,
      calculator: true,
      sections: {
        create: sections.map((s, i) => ({
          name: s.name,
          order: i,
          questions: { create: s.questions.map(({ options, ...q }, j) => ({ ...q, options: options ?? [], order: j, negMarks: q.negMarks ?? 0, answerSource: "MANUAL" })) },
        })),
      },
    },
  });
  console.log("Seeded:", title);
}
await prisma.$disconnect();
