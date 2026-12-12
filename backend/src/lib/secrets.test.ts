import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.SECRETS_KEY = crypto.randomBytes(32).toString("hex");
const { encrypt, decrypt, isEncrypted } = await import("./secrets.ts");

test("round trip, random IV, tamper detected", () => {
  const a = encrypt("sk-ant-secret");
  assert.ok(isEncrypted(a) && !a.includes("sk-ant"));
  assert.notEqual(a, encrypt("sk-ant-secret"));
  assert.equal(decrypt(a), "sk-ant-secret");
  const parts = a.split(":");
  parts[4] = Buffer.from("x" + Buffer.from(parts[4], "base64").toString()).toString("base64");
  assert.throws(() => decrypt(parts.join(":")));
});

test("wrong key fails", () => {
  const a = encrypt("k");
  process.env.SECRETS_KEY = crypto.randomBytes(32).toString("hex");
  assert.throws(() => decrypt(a));
});
