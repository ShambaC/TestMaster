// Needs the database: npx tsx --env-file=.env --test src/lib/assets.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db.ts";
import { cleanupAssets } from "./assets.ts";

test("unused images older than a day are deleted; used and recent ones stay", async () => {
  const old = new Date(Date.now() - 2 * 86400_000);
  const mk = (createdAt?: Date) => prisma.asset.create({ data: { mime: "image/png", data: new Uint8Array([1]), ...(createdAt ? { createdAt } : {}) } });
  const [orphan, inText, inOption, inInstructions, fresh] = await Promise.all([mk(old), mk(old), mk(old), mk(old), mk()]);
  const url = (a: { id: string }) => `/api/assets/${a.id}`;
  const t = await prisma.test.create({
    data: {
      title: `asset-cleanup-${Date.now()}`, instructions: `![](${url(inInstructions)})`,
      sections: { create: { name: "S", order: 0, questions: { create: { order: 0, text: `see ![](${url(inText)})`, options: [{ id: "A", text: `![](${url(inOption)})` }] } } } },
    },
  });
  after(async () => {
    await prisma.test.deleteMany({ where: { id: t.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [orphan, inText, inOption, inInstructions, fresh].map((a) => a.id) } } });
    await prisma.$disconnect();
  });

  await cleanupAssets();
  const left = new Set((await prisma.asset.findMany({ where: { id: { in: [orphan, inText, inOption, inInstructions, fresh].map((a) => a.id) } }, select: { id: true } })).map((a) => a.id));
  assert.equal(left.has(orphan.id), false);
  assert.ok(left.has(inText.id) && left.has(inOption.id) && left.has(inInstructions.id), "referenced images kept");
  assert.ok(left.has(fresh.id), "recent upload kept");

  // deleting the test frees its images
  await prisma.test.delete({ where: { id: t.id } });
  await prisma.asset.updateMany({ where: { id: fresh.id }, data: { createdAt: old } });
  await cleanupAssets();
  assert.equal(await prisma.asset.count({ where: { id: { in: [inText, inOption, inInstructions, fresh].map((a) => a.id) } } }), 0);
});
