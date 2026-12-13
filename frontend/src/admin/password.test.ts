// @ts-nocheck -- node:test types are not in the frontend tsconfig; run with tsx
import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePassword } from "./password.ts";

test("generatePassword: length, alphabet, uniqueness", () => {
  const all = Array.from({ length: 2000 }, () => generatePassword());
  for (const p of all) assert.match(p, /^[A-HJ-NP-Za-km-np-z2-9]{14}$/);
  assert.equal(new Set(all).size, all.length);
  assert.equal(generatePassword(20).length, 20);
  // every symbol shows up: no byte range is silently dropped
  assert.equal(new Set(all.join("")).size, 56);
});
