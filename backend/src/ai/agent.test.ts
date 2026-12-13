// Needs the database: npx tsx --env-file=.env --test src/ai/agent.test.ts
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { prisma } from "../db.ts";
import type { AiConfig } from "../lib/aiConfig.ts";
import { MAX_TURNS, WEB_UNSUPPORTED, errorMessage, runGenerate, runImport, sources, type AnthropicCall, type OpenAICall } from "./agent.ts";
import { userPrompt } from "./prompt.ts";
import { toTestCreate, type Paper } from "./mapping.ts";
import { renderPages, type Page } from "./pages.ts";
import { tinyPdf } from "./pages.test.ts";

const params = { mode: "FULL" as const, fileNames: ["t.pdf"] };
const anthropic: AiConfig = { provider: "anthropic", apiKey: "sk-test-key-123456", model: "claude-opus-5-5", baseUrl: null };
const openai: AiConfig = { provider: "openai", apiKey: "none", model: "llava", baseUrl: "http://localhost:11434/v1" };
const created: string[] = [];
let pages: Page[];
before(async () => {
  pages = await renderPages([{ originalname: "t.pdf", mimetype: "application/pdf", buffer: tinyPdf() }]);
});
after(async () => {
  await prisma.asset.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

const paper = (text: string): Paper => ({
  title: "T",
  durationMin: null,
  calculator: false,
  instructions: "",
  sections: [{ name: "Physics", questions: [{ type: "NAT", text, options: [], correct: [], natMin: 1, natMax: 1, marks: 4, negMarks: 0, partialMarking: false, solution: "s", topic: "x", needsFigure: false, answerSource: "KEY", sourcePage: 1 }] }],
});
const msg = (content: unknown[], stop_reason = "tool_use") => ({ id: "m", type: "message", role: "assistant", model: "x", content, stop_reason, stop_sequence: null, usage: {} }) as unknown as Anthropic.Message;
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
// the rectangle of tinyPdf, in model px
const rect = () => {
  const s = pages[0].width / 595;
  return { page: 1, x0: 100 * s, y0: 392 * s, x1: 300 * s, y1: 542 * s, label: "Q1 figure" };
};

test("separate answer keys are paired with their own paper in the prompt", async () => {
  const pdf = (originalname: string) => ({ originalname, mimetype: "application/pdf", buffer: tinyPdf() });
  const three = await renderPages([pdf("p1.pdf"), pdf("k1.pdf"), pdf("p2.pdf")]);
  const p = { mode: "TOPIC" as const, fileNames: ["p1.pdf", "k1.pdf", "p2.pdf"], files: [{ paper: "p1.pdf", key: "k1.pdf" }, { paper: "p2.pdf" }] };
  const src = sources(three, p);
  assert.deepEqual(src, [{ paper: "p1.pdf", pages: "page 1", key: "k1.pdf", keyPages: "page 2" }, { paper: "p2.pdf", pages: "page 3" }]);
  const text = userPrompt(p, src);
  assert.match(text, /^- Paper 1: "p1\.pdf", page 1\. Its answer key: "k1\.pdf", page 2\.$/m);
  assert.match(text, /^- Paper 2: "p2\.pdf", page 3\.$/m);
  // jobs from before answer keys (fileNames only) still describe their files
  assert.deepEqual(sources(three.slice(0, 1), { mode: "FULL", fileNames: ["old.pdf"] }), [{ paper: "old.pdf", pages: "page 1" }]);
});

test("anthropic: crop, check the crop, submit; invented URLs are stripped", async () => {
  const progress: string[] = [];
  const assets: string[] = [];
  let turn = 0;
  const call: AnthropicCall = async (body) => {
    turn++;
    if (turn === 1) {
      assert.equal(body.tool_choice?.type, "auto");
      const first = body.messages[0].content as Anthropic.ContentBlockParam[];
      assert.match((first[0] as Anthropic.TextBlockParam).text, /^Page 1 \(\d+x\d+ px\)[\s\S]*Hello TestMaster/);
      assert.equal(first[1].type, "image");
      return msg([{ type: "thinking", thinking: "", signature: "sig" }, use("c1", "crop_figure", rect()), use("c2", "crop_figure", { ...rect(), page: 9 })]);
    }
    const results = body.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
    assert.equal(results.length, 2, "all results of a turn in one user message");
    assert.equal((body.messages.at(-2)!.content as Anthropic.ContentBlockParam[])[0].type, "thinking", "assistant content appended unchanged");
    const [ok, bad] = results;
    assert.equal(bad.is_error, true);
    assert.match(JSON.stringify(bad.content), /No page 9/);
    const content = ok.content as Anthropic.ContentBlockParam[];
    assert.equal(content[1].type, "image");
    const url = JSON.parse((content[0] as Anthropic.TextBlockParam).text.split("\n")[0]).url as string;
    return msg([use("s1", "submit_paper", paper(`Find x. ![Figure](${url}) ![Figure](/api/assets/invented)`))]);
  };
  const p = await runImport(anthropic, pages, params, (s) => progress.push(s), assets, call);
  created.push(...assets);
  assert.equal(assets.length, 1);
  const row = await prisma.asset.findUnique({ where: { id: assets[0] } });
  assert.equal(row?.mime, "image/png");
  assert.deepEqual(progress, ["AI step 1", "AI step 1 · 1 figure cropped", "AI step 2 · 1 figure cropped"]);
  const q = (toTestCreate(p, params, new Set(assets)).sections!.create as any[])[0].questions.create[0];
  assert.equal(q.text, `Find x. ![Figure](/api/assets/${assets[0]}) *Figure*`);
  assert.equal(q.needsFigure, true, "the invented figure is flagged for the admin");
});

test("anthropic: invalid paper gets error results, then fails after 2 retries", async () => {
  let turns = 0;
  const call: AnthropicCall = async () => (turns++, msg([use(`s${turns}`, "submit_paper", { title: 1 })]));
  await assert.rejects(runImport(anthropic, pages, params, () => {}, [], call), /malformed/);
  assert.equal(turns, 3);
});

test("turn cap and stop reasons", async () => {
  let turns = 0;
  const loop: AnthropicCall = async () => (turns++, msg([use(`u${turns}`, "nope", {})]));
  await assert.rejects(runImport(anthropic, pages, params, () => {}, [], loop), new RegExp(`after ${MAX_TURNS} model turns`));
  assert.equal(turns, MAX_TURNS);
  // max_tokens with a truncated submit_paper must not be executed
  await assert.rejects(runImport(anthropic, pages, params, () => {}, [], async () => msg([use("s", "submit_paper", {})], "max_tokens")), /too long/);
  await assert.rejects(runImport(anthropic, pages, params, () => {}, [], async () => msg([], "refusal")), /declined/);
  let n = 0;
  const lazy: AnthropicCall = async (b) => (n++, n === 2 && assert.equal(b.messages.at(-1)!.role, "user"), msg([{ type: "text", text: "Done!" }], "end_turn"));
  await assert.rejects(runImport(anthropic, pages, params, () => {}, [], lazy), /without submitting/);
  assert.equal(n, 2, "nudged once");
});

test("openai-compatible: crop images follow the tool messages; plain JSON answer is accepted", async () => {
  const assets: string[] = [];
  let turn = 0;
  const call: OpenAICall = async (body) => {
    turn++;
    assert.equal((body as { max_tokens?: number }).max_tokens, 32000, "non-OpenAI host uses max_tokens");
    const choice = (message: object, finish_reason = "stop") => ({ choices: [{ index: 0, finish_reason, message: { role: "assistant", content: null, ...message } }] }) as unknown as OpenAI.Chat.ChatCompletion;
    if (turn === 1) return choice({ tool_calls: [{ id: "t1", type: "function", function: { name: "crop_figure", arguments: JSON.stringify(rect()) } }, { id: "t2", type: "function", function: { name: "crop_figure", arguments: "{oops" } }] }, "tool_calls");
    const [tool1, tool2, imgs] = body.messages.slice(-3);
    assert.equal(tool1.role, "tool");
    assert.match(String(tool2.content), /^Error: Arguments were not valid JSON/);
    assert.equal(imgs.role, "user");
    assert.match(JSON.stringify(imgs.content), /Crop returned by tool call t1[\s\S]*data:image\/png;base64/);
    return choice({ content: "```json\n" + JSON.stringify(paper("Q")) + "\n```" });
  };
  const p = await runImport(openai, pages, params, () => {}, assets, call);
  created.push(...assets);
  assert.equal(assets.length, 1);
  assert.equal(p.sections[0].questions[0].text, "Q");
});

test("errors never contain the key", () => {
  assert.equal(errorMessage(new Error(`boom ${anthropic.apiKey}`), anthropic), "boom •••");
});

const web = { mode: "WEB" as const, prompt: "10 GATE CS questions on graphs", questionCount: 1 };
const webPaper = () => ({ ...paper("Q"), sections: [{ ...paper("Q").sections[0], questions: [{ ...paper("Q").sections[0].questions[0], answerSource: "KEY" as const, sourcePage: null }] }] });

test("web (anthropic): submit before searching is refused; pause_turn resumes with the container", async () => {
  const progress: string[] = [];
  const bodies: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const call: AnthropicCall = async (body) => {
    bodies.push({ ...body, messages: [...body.messages] });
    const t = bodies.length;
    if (t === 1) {
      const types = (body.tools ?? []).map((x) => ("type" in x && x.type ? x.type : x.name));
      assert.deepEqual(types, ["web_search_20260318", "web_fetch_20260318", "submit_paper"]);
      return msg([use("s0", "submit_paper", webPaper())]);
    }
    if (t === 2) {
      const last = body.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
      assert.equal(last[0].is_error, true);
      assert.match(JSON.stringify(last[0].content), /Search the web/);
      const search = [
        { type: "server_tool_use", id: "srv1", name: "web_search", input: { query: "gate graphs" } },
        { type: "web_search_tool_result", tool_use_id: "srv1", content: [{ type: "web_search_result", url: "https://example.org", title: "x", encrypted_content: "e", page_age: null }] },
      ];
      return { ...msg(search, "pause_turn"), container: { id: "cnt1", expires_at: "" } } as unknown as Anthropic.Message;
    }
    assert.equal(body.messages.at(-1)!.role, "assistant", "a paused turn is resent without a user message");
    assert.equal(body.container, "cnt1");
    return msg([use("s1", "submit_paper", webPaper())]);
  };
  const p = await runGenerate(anthropic, web, (s) => progress.push(s), call);
  assert.equal(bodies.length, 3);
  assert.deepEqual(progress, ["AI step 1", "AI step 2", "AI step 2 · 1 web search"]);
  const t = toTestCreate(p, { ...web, fileNames: [] });
  assert.deepEqual(t.tags, ["ai-web"]);
  assert.match(String(t.description), /web search: 10 GATE CS/);
  assert.equal(t.durationMin, 3, "WEB duration defaults to 3 min per question");
});

test("web (openai-compatible): host gate, built-in search, JSON answer with schema feedback", async () => {
  const local: AiConfig = { ...openai };
  assert.throws(() => runGenerate(local, web, () => {}), new RegExp(WEB_UNSUPPORTED.slice(0, 20)));
  const router: AiConfig = { provider: "openai", apiKey: "sk-or-test-123456", model: "x/y", baseUrl: "https://openrouter.ai/api/v1" };
  let turn = 0;
  const call: OpenAICall = async (body) => {
    turn++;
    assert.deepEqual((body as unknown as { plugins: unknown }).plugins, [{ id: "web" }]);
    assert.equal(body.tools, undefined);
    const choice = (content: string) => ({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content, annotations: [{ type: "url_citation", url_citation: { url: "https://example.org" } }] } }] }) as unknown as OpenAI.Chat.ChatCompletion;
    if (turn === 1) return choice("```json\n" + JSON.stringify({ title: "T" }) + "\n```");
    assert.match(String(body.messages.at(-1)!.content), /does not match the schema/);
    return choice("```json\n" + JSON.stringify(webPaper()) + "\n```");
  };
  const progress: string[] = [];
  const p = await runGenerate(router, web, (s) => progress.push(s), call);
  assert.equal(turn, 2);
  assert.ok(progress.includes("AI step 1 · 1 web search · fixing format problems (retry 1 of 2)"), progress.join(" | "));
  assert.equal(p.sections[0].questions[0].text, "Q");
});

test("a finished job keeps a summary of what to review", async () => {
  const { finish } = await import("./routes.ts");
  const fig = await prisma.asset.create({ data: { mime: "image/png", data: new Uint8Array([1]) }, select: { id: true } });
  const spare = await prisma.asset.create({ data: { mime: "image/png", data: new Uint8Array([1]) }, select: { id: true } });
  const p = paper(`see ![Figure](/api/assets/${fig.id})`);
  const q = p.sections[0].questions[0];
  p.sections[0].questions.push({ ...q, text: "Q2", needsFigure: true, answerSource: "AI_SOLVED" }, { ...q, text: "Q3", answerSource: "AI_SOLVED" });
  const job = await prisma.aiJob.create({ data: { mode: "FULL", params: {} } });
  await finish(job.id, p, params, [fig.id, spare.id]);
  const done = await prisma.aiJob.findUniqueOrThrow({ where: { id: job.id } });
  await prisma.test.delete({ where: { id: done.testId! } });
  await prisma.aiJob.delete({ where: { id: job.id } });
  await prisma.asset.deleteMany({ where: { id: { in: [fig.id, spare.id] } } });
  assert.equal(done.status, "DONE");
  assert.equal(done.progress, "3 questions · 1 figure · 1 figure to upload · 2 answered by the AI");
});
