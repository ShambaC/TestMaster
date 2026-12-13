import { prisma } from "../db.ts";

/** Uploads younger than this are kept even if unused: an editor image may not be saved yet, an AI import may still be running. */
const GRACE_HOURS = 24;

/**
 * Deletes images that no test or question mentions any more (deleted tests, replaced or removed images).
 * Whole rows are searched as JSON, so every text field counts and duplicated tests keep shared images.
 * shortcut: scans every question per asset, fine for thousands of rows; add a reference table if it gets slow.
 */
export async function cleanupAssets(): Promise<number> {
  const cutoff = new Date(Date.now() - GRACE_HOURS * 3600_000);
  return prisma.$executeRaw`
    DELETE FROM "Asset" a
    WHERE a."createdAt" < ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM "Question" q WHERE row_to_json(q)::text LIKE '%/api/assets/' || a.id || '%')
      AND NOT EXISTS (SELECT 1 FROM "Test" t WHERE row_to_json(t)::text LIKE '%/api/assets/' || a.id || '%')`;
}

/** Runs the cleanup now and every 6 hours. Failures are logged, never fatal. */
export function scheduleAssetCleanup() {
  const run = () =>
    cleanupAssets().then(
      (n) => n && console.log(`Deleted ${n} unused image${n === 1 ? "" : "s"}`),
      (e) => console.error("Image cleanup failed:", (e as Error).message),
    );
  void run();
  setInterval(run, 6 * 3600_000).unref();
}
