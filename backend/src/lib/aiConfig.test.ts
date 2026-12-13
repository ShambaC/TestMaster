// Needs the database: npx tsx --env-file=.env --test src/lib/aiConfig.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db.ts";
import { getAiConfig, updateAiSettings } from "./aiConfig.ts";

test("a saved OpenAI-compatible key is only sent to its saved base URL", async () => {
  const before = await prisma.setting.findMany({ where: { key: { startsWith: "ai." } } });
  after(async () => {
    await prisma.setting.deleteMany({ where: { key: { startsWith: "ai." } } });
    for (const r of before) await prisma.setting.create({ data: r });
    await prisma.$disconnect();
  });
  await updateAiSettings({ openai: { apiKey: "sk-saved-0000abcd", baseUrl: "https://openrouter.ai/api/v1" } });
  assert.equal((await getAiConfig({ provider: "openai", baseUrl: "https://openrouter.ai/api/v1/" })).apiKey, "sk-saved-0000abcd");
  await assert.rejects(getAiConfig({ provider: "openai", baseUrl: "https://evil.example/v1" }), /No API key/);
  assert.equal((await getAiConfig({ provider: "openai", baseUrl: "https://evil.example/v1", apiKey: "sk-typed" })).apiKey, "sk-typed");
});
