import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { z } from "zod";
import type { AiImportParams } from "@tm/shared";
import type { AiConfig } from "../lib/aiConfig.ts";
import { prisma } from "../db.ts";
import { paperJsonSchema, paperSchema, type Paper } from "./mapping.ts";
import { SYSTEM_PROMPT, userPrompt } from "./prompt.ts";
import { cropFigure, type Page } from "./pages.ts";

export const MAX_TURNS = 40;
export const MAX_CROPS = 100;
const MAX_SUBMIT_RETRIES = 2;

type Params = AiImportParams & { fileNames: string[] };
const BAD_JSON = Symbol("bad json");
interface Call {
  id: string;
  name: string;
  input: unknown; // BAD_JSON when the provider sent unparseable arguments
}
interface Result {
  id: string;
  text: string;
  image?: Buffer; // PNG
  isError?: boolean;
}
interface Turn {
  calls: Call[];
  text: string;
  stop: "ok" | "length" | "refusal";
}
/** One conversation with one provider; the loop in runLoop is shared. */
interface Provider {
  next(): Promise<Turn>;
  reply(results: Result[]): void;
  nudge(text: string): void;
}

const TOOLS = [
  {
    name: "crop_figure",
    description:
      "Crop a figure (diagram, graph, circuit, structure, figure option) from a page image and save it. Coordinates are absolute pixels on that page's image as given to you. Returns the figure's URL for Markdown ![Figure](url) and shows you the crop so you can check it.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["page", "x0", "y0", "x1", "y1", "label"],
      properties: {
        page: { type: "integer", description: "1-based page number" },
        x0: { type: "number", description: "left edge, px" },
        y0: { type: "number", description: "top edge, px" },
        x1: { type: "number", description: "right edge, px" },
        y1: { type: "number", description: "bottom edge, px" },
        label: { type: "string", description: "what the figure is, e.g. 'Q12 circuit' or 'Q30 option C'" },
      },
    },
  },
  {
    name: "submit_paper",
    description:
      "Submit the complete paper. Call exactly once, at the end. Question, option and solution text may contain ![Figure](url) with URLs returned by crop_figure.",
    parameters: paperJsonSchema,
  },
];
const cropInput = z.object({ page: z.number().int(), x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(), label: z.string() });

interface Ctx {
  pages: Page[];
  assets: string[];
  submitErrors: number;
  paper?: Paper;
  onProgress: (p: string) => unknown;
}
const issues = (e: z.ZodError) =>
  e.issues
    .slice(0, 20)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");

async function execute(ctx: Ctx, c: Call): Promise<Result> {
  const err = (text: string): Result => ({ id: c.id, text, isError: true });
  if (c.input === BAD_JSON) return err("Arguments were not valid JSON; call the tool again.");
  if (c.name === "crop_figure") {
    const a = cropInput.safeParse(c.input);
    if (!a.success) return err(issues(a.error));
    const page = ctx.pages[a.data.page - 1];
    if (!page) return err(`No page ${a.data.page}; pages are 1-${ctx.pages.length}.`);
    if (ctx.assets.length >= MAX_CROPS) return err(`Crop limit (${MAX_CROPS}) reached. Describe the remaining figures and set needsFigure: true.`);
    let crop;
    try {
      crop = await cropFigure(page, a.data);
    } catch (e) {
      return err((e as Error).message);
    }
    const asset = await prisma.asset.create({ data: { mime: "image/png", data: new Uint8Array(crop.png) }, select: { id: true } });
    ctx.assets.push(asset.id);
    await ctx.onProgress(`Cropped figure ${ctx.assets.length}`);
    const out = { url: `/api/assets/${asset.id}`, width: crop.width, height: crop.height };
    return { id: c.id, text: `${JSON.stringify(out)}\nThe crop is shown. If anything is cut off or it includes unrelated text, crop again.`, image: crop.preview };
  }
  if (c.name === "submit_paper") {
    const p = paperSchema.safeParse(c.input);
    if (p.success) {
      ctx.paper = p.data;
      return { id: c.id, text: "Received." };
    }
    if (++ctx.submitErrors > MAX_SUBMIT_RETRIES) throw new Error("The model returned malformed data; try again");
    return err(`The paper does not match the schema. Fix these and call submit_paper again:\n${issues(p.error)}`);
  }
  return err(`Unknown tool ${c.name}`);
}

/** Some OpenAI-compatible models ignore tools and answer with the JSON itself. */
function paperFromText(text: string): Paper | undefined {
  const json = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? text;
  const start = json.indexOf("{");
  if (start < 0) return;
  try {
    const p = paperSchema.safeParse(JSON.parse(json.slice(start, json.lastIndexOf("}") + 1)));
    return p.success ? p.data : undefined;
  } catch {
    return;
  }
}

export async function runLoop(provider: Provider, ctx: Ctx): Promise<Paper> {
  let nudged = false;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const t = await provider.next();
    // before running tools: a cut-off response may carry a truncated submit_paper
    if (t.stop === "length") throw new Error("Paper too long for one import; split the PDF and import parts separately");
    if (t.stop === "refusal") throw new Error("The model declined this request");
    if (t.calls.length) {
      const results: Result[] = [];
      for (const c of t.calls) results.push(await execute(ctx, c));
      if (ctx.paper) return ctx.paper;
      provider.reply(results);
      continue;
    }
    const p = paperFromText(t.text);
    if (p) return p;
    if (nudged) throw new Error("The model stopped without submitting the paper; try again");
    nudged = true;
    provider.nudge("You have not called submit_paper. Finish the remaining work, then call submit_paper with the complete paper.");
  }
  throw new Error(`No result after ${MAX_TURNS} model turns; try again or split the PDF`);
}

const label = (p: Page) => `Page ${p.n} (${p.width}x${p.height} px). Text layer:\n${p.text || "(none)"}`;

export type AnthropicCall = (body: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

function anthropicProvider(cfg: AiConfig, pages: Page[], params: Params, call?: AnthropicCall): Provider {
  const client = new Anthropic({ apiKey: cfg.apiKey, timeout: 20 * 60 * 1000 });
  const send = call ?? ((body) => client.messages.stream(body).finalMessage());
  const tools: Anthropic.Tool[] = TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters as Anthropic.Tool.InputSchema,
    eager_input_streaming: true, // submit_paper input is large; validated in execute()
  }));
  const intro: Anthropic.ContentBlockParam[] = pages.flatMap((p): Anthropic.ContentBlockParam[] => [
    { type: "text", text: label(p) },
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.jpeg.toString("base64") } },
  ]);
  // breakpoint on the last block of the pages message, so every later turn re-reads the pages from cache
  intro.push({ type: "text", text: userPrompt(params, params.fileNames), cache_control: { type: "ephemeral" } });
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: intro }];
  return {
    async next() {
      const msg = await send({
        model: cfg.model,
        max_tokens: 128000,
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        system: SYSTEM_PROMPT,
        tools,
        tool_choice: { type: "auto" }, // forced tool_choice 400s on current models
        cache_control: { type: "ephemeral" }, // also cache the growing conversation
        messages,
      });
      messages.push({ role: "assistant", content: msg.content });
      const stop = msg.stop_reason === "max_tokens" || msg.stop_reason === "model_context_window_exceeded" ? "length" : msg.stop_reason === "refusal" ? "refusal" : "ok";
      return {
        stop,
        text: msg.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
        calls: msg.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : [])),
      };
    },
    reply(results) {
      messages.push({
        role: "user",
        content: results.map((r) => ({
          type: "tool_result" as const,
          tool_use_id: r.id,
          is_error: r.isError,
          content: [
            { type: "text" as const, text: r.text },
            ...(r.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: r.image.toString("base64") } }] : []),
          ],
        })),
      });
    },
    nudge(text) {
      messages.push({ role: "user", content: text });
    },
  };
}

export type OpenAICall = (body: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming) => Promise<OpenAI.Chat.ChatCompletion>;

function openaiProvider(cfg: AiConfig, pages: Page[], params: Params, call?: OpenAICall): Provider {
  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl ?? undefined, timeout: 20 * 60 * 1000 });
  const send = call ?? ((body) => client.chat.completions.create(body));
  // api.openai.com rejects max_tokens for reasoning models; most other servers only know max_tokens
  const limit = new URL(cfg.baseUrl ?? "https://api.openai.com").hostname === "api.openai.com" ? { max_completion_tokens: 64000 } : { max_tokens: 32000 };
  const tools: OpenAI.Chat.ChatCompletionTool[] = TOOLS.map((t) => ({ type: "function", function: t }));
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        ...pages.flatMap((p): OpenAI.Chat.ChatCompletionContentPart[] => [
          { type: "text", text: label(p) },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${p.jpeg.toString("base64")}`, detail: "high" } },
        ]),
        { type: "text", text: userPrompt(params, params.fileNames) },
      ],
    },
  ];
  return {
    async next() {
      const r = await send({ model: cfg.model, messages, tools, ...limit });
      const choice = r.choices[0];
      if (!choice) throw new Error("The provider returned no answer");
      const m = choice.message;
      const toolCalls = (m.tool_calls ?? []).filter((t) => t.type === "function");
      messages.push({ role: "assistant", content: m.content ?? "", ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
      const parse = (s: string) => {
        try {
          return JSON.parse(s || "{}") as unknown;
        } catch {
          return BAD_JSON;
        }
      };
      return {
        stop: choice.finish_reason === "length" ? "length" : choice.finish_reason === "content_filter" ? "refusal" : "ok",
        text: m.content ?? "",
        calls: toolCalls.map((t) => ({ id: t.id, name: t.function.name, input: parse(t.function.arguments) })),
      };
    },
    reply(results) {
      for (const r of results) messages.push({ role: "tool", tool_call_id: r.id, content: r.isError ? `Error: ${r.text}` : r.text });
      // tool messages carry text only, so the crops follow in one user message
      const imgs = results.filter((r) => r.image);
      if (imgs.length)
        messages.push({
          role: "user",
          content: imgs.flatMap((r): OpenAI.Chat.ChatCompletionContentPart[] => [
            { type: "text", text: `Crop returned by tool call ${r.id}:` },
            { type: "image_url", image_url: { url: `data:image/png;base64,${r.image!.toString("base64")}` } },
          ]),
        });
    },
    nudge(text) {
      messages.push({ role: "user", content: text });
    },
  };
}

/**
 * Runs the tool-calling import. Crops are saved as Asset rows and their ids pushed to `assets`
 * (also on failure, so the caller can delete them). `call` replaces the provider request (tests).
 */
export function runImport(cfg: AiConfig, pages: Page[], params: Params, onProgress: (p: string) => unknown, assets: string[], call?: AnthropicCall | OpenAICall): Promise<Paper> {
  const provider = cfg.provider === "anthropic" ? anthropicProvider(cfg, pages, params, call as AnthropicCall) : openaiProvider(cfg, pages, params, call as OpenAICall);
  return runLoop(provider, { pages, assets, submitErrors: 0, onProgress });
}

/** A job error safe to show the admin: readable, and never containing the key. */
export function errorMessage(e: unknown, cfg: Pick<AiConfig, "model" | "apiKey">): string {
  const m = cfg.model;
  let s: string;
  if (e instanceof Anthropic.AuthenticationError || e instanceof OpenAI.AuthenticationError) s = "Invalid API key";
  else if (e instanceof Anthropic.PermissionDeniedError || e instanceof OpenAI.PermissionDeniedError) s = "The API key is not allowed to use this model";
  else if (e instanceof Anthropic.NotFoundError) s = `Model not found: ${m}. Check the model in Admin > Settings.`;
  else if (e instanceof OpenAI.NotFoundError) s = `Model not found: ${m}, or wrong base URL. Check Admin > Settings.`;
  else if (e instanceof Anthropic.ContentTooLargeError) s = "Files too large for one request; split them and import parts separately";
  else if (e instanceof Anthropic.RateLimitError || e instanceof OpenAI.RateLimitError) s = "Rate limited by the AI provider; try again in a few minutes";
  else if (e instanceof Anthropic.APIConnectionTimeoutError || e instanceof OpenAI.APIConnectionTimeoutError) s = "The request to the AI provider timed out";
  else if (e instanceof Anthropic.APIConnectionError || e instanceof OpenAI.APIConnectionError) s = "Could not reach the AI provider";
  else if (e instanceof OpenAI.BadRequestError && /image|vision|multimodal/i.test(e.message)) s = `The model ${m} does not accept images. Choose a vision model in Admin > Settings.`;
  else if (e instanceof OpenAI.BadRequestError && /tool|function/i.test(e.message)) s = `The model ${m} does not support tool calling. Choose another model in Admin > Settings.`;
  else if (e instanceof Anthropic.APIError || e instanceof OpenAI.APIError) s = `AI provider error ${e.status ?? ""}: ${e.message}`;
  else s = e instanceof Error ? e.message : String(e);
  if (cfg.apiKey.length > 8) s = s.replaceAll(cfg.apiKey, "•••");
  return s.slice(0, 500);
}
