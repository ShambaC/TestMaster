import type { AiModelsRequest, AiProvider, AiSettings, AiSettingsUpdate } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError } from "../auth.ts";
import { decrypt, encrypt, isEncrypted, secretsReady } from "./secrets.ts";

// Setting table keys. API keys are stored encrypted (see secrets.ts).
const K = {
  provider: "ai.provider",
  anthropicKey: "ai.anthropic.key",
  anthropicModel: "ai.anthropic.model",
  openaiKey: "ai.openai.key",
  openaiModel: "ai.openai.model",
  openaiBaseUrl: "ai.openai.baseUrl",
};
const DEFAULTS = { anthropicModel: "claude-opus-5-5", openaiModel: "gpt-5.2", openaiBaseUrl: "https://api.openai.com/v1" };

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
  model: string;
  baseUrl: string | null; // openai-compatible only
}

async function rows() {
  // one-time migration of the first release's plaintext key
  const legacy = await prisma.setting.findUnique({ where: { key: "anthropicApiKey" } });
  if (legacy && secretsReady()) {
    await prisma.$transaction([
      prisma.setting.upsert({ where: { key: K.anthropicKey }, update: {}, create: { key: K.anthropicKey, value: encrypt(legacy.value) } }),
      prisma.setting.deleteMany({ where: { key: { in: ["anthropicApiKey"] } } }),
    ]);
  }
  const list = await prisma.setting.findMany({ where: { key: { startsWith: "ai." } } });
  const legacyModel = await prisma.setting.findUnique({ where: { key: "aiModel" } });
  const m = new Map(list.map((r) => [r.key, r.value]));
  if (legacyModel && !m.has(K.anthropicModel)) m.set(K.anthropicModel, legacyModel.value);
  return m;
}

const reveal = (v: string | undefined) => {
  if (!v) return "";
  if (!isEncrypted(v)) return ""; // never trust a plaintext row
  try {
    return decrypt(v);
  } catch {
    return ""; // SECRETS_KEY changed: key must be re-entered
  }
};
const preview = (k: string) => (k ? `••••${k.slice(-4)}` : null);

export async function getAiSettings(): Promise<AiSettings> {
  const m = await rows();
  const ak = reveal(m.get(K.anthropicKey)) || process.env.ANTHROPIC_API_KEY?.trim() || "";
  const ok = reveal(m.get(K.openaiKey)) || process.env.OPENAI_API_KEY?.trim() || "";
  return {
    provider: (m.get(K.provider) as AiProvider) || "anthropic",
    encryptionReady: secretsReady(),
    anthropic: { hasKey: !!ak, keyPreview: preview(ak), model: m.get(K.anthropicModel) || DEFAULTS.anthropicModel },
    openai: {
      hasKey: !!ok,
      keyPreview: preview(ok),
      model: m.get(K.openaiModel) || DEFAULTS.openaiModel,
      baseUrl: m.get(K.openaiBaseUrl) || DEFAULTS.openaiBaseUrl,
    },
  };
}

/**
 * Decrypted config of the selected provider, for AI jobs. Throws 400 when unusable.
 * `o` overrides the provider, key and base URL with unsaved values (model list in Settings).
 */
export async function getAiConfig(o?: AiModelsRequest): Promise<AiConfig> {
  const m = await rows();
  const provider = o?.provider ?? ((m.get(K.provider) as AiProvider) || "anthropic");
  if (provider === "anthropic") {
    const apiKey = o?.apiKey?.trim() || reveal(m.get(K.anthropicKey)) || process.env.ANTHROPIC_API_KEY?.trim() || "";
    if (!apiKey) throw new HttpError(400, "No Anthropic API key configured. Add one in Admin > Settings.");
    return { provider, apiKey, model: m.get(K.anthropicModel) || DEFAULTS.anthropicModel, baseUrl: null };
  }
  const saved = m.get(K.openaiBaseUrl) || DEFAULTS.openaiBaseUrl;
  const baseUrl = o?.baseUrl?.trim().replace(/\/+$/, "") || saved;
  // the stored key belongs to the saved base URL: never send it to another host
  const stored = baseUrl === saved ? reveal(m.get(K.openaiKey)) || process.env.OPENAI_API_KEY?.trim() || "" : "";
  const apiKey = o?.apiKey?.trim() || stored;
  // local servers (Ollama, LM Studio) accept any key
  if (!apiKey && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(baseUrl)) throw new HttpError(400, "No API key configured for the OpenAI-compatible provider. Add one in Admin > Settings.");
  return { provider, apiKey: apiKey || "none", model: m.get(K.openaiModel) || DEFAULTS.openaiModel, baseUrl };
}

export async function updateAiSettings(b: AiSettingsUpdate): Promise<AiSettings> {
  const set = (key: string, value: string) => prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  const del = (key: string) => prisma.setting.deleteMany({ where: { key } });
  const secret = async (key: string, v: string | undefined) => {
    if (v === undefined) return;
    if (v === "") return void (await del(key));
    if (!secretsReady()) throw new HttpError(400, "Server is missing SECRETS_KEY, so API keys cannot be stored safely. Set it in the server environment and restart.");
    await set(key, encrypt(v));
  };
  if (b.provider) await set(K.provider, b.provider);
  await secret(K.anthropicKey, b.anthropic?.apiKey);
  await secret(K.openaiKey, b.openai?.apiKey);
  if (b.anthropic?.model) await set(K.anthropicModel, b.anthropic.model);
  if (b.openai?.model) await set(K.openaiModel, b.openai.model);
  if (b.openai?.baseUrl) await set(K.openaiBaseUrl, b.openai.baseUrl.replace(/\/+$/, ""));
  return getAiSettings();
}
