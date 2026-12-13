import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import type { Server } from "node:http";

process.loadEnvFile(new URL("../.env", import.meta.url));
process.env.JWT_SECRET ||= "x".repeat(40);
// imported after the env is loaded: db.ts reads DATABASE_URL at import time
const { app } = await import("./app.ts");
const { prisma } = await import("./db.ts");
const { signToken } = await import("./auth.ts");

let server: Server, base: string, adminId: string, token: string;
const createdIds: string[] = [];
const email = `sec-test-${Date.now()}@example.com`;
const assetIds: string[] = [];

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${(server.address() as { port: number }).port}`;
  const u = await prisma.user.create({ data: { email, name: "Sec Test", role: "ADMIN", passwordHash: "x" } });
  adminId = u.id;
  token = signToken({ id: u.id, role: "ADMIN", name: u.name });
});
after(async () => {
  server.close();
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, ...createdIds] } } });
  await prisma.$disconnect();
});

const upload = (bytes: Uint8Array, name: string, type: string) => {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
  return fetch(`${base}/api/assets`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
};
const login = (e: string, password: string) =>
  fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: e, password }) });

test("first-run setup is closed once an admin exists", async () => {
  assert.deepEqual(await (await fetch(`${base}/api/auth/setup`)).json(), { needsSetup: false });
  const r = await fetch(`${base}/api/auth/setup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "X", email: `takeover-${Date.now()}@example.com`, password: "a-long-password-123" }) });
  assert.equal(r.status, 409);
});

test("no public sign-up; admins create accounts and reset passwords", async () => {
  const post = (path: string, body: unknown, auth?: string) =>
    fetch(`${base}/api${path}`, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body) });
  const student = { name: "Made By Admin", email: `made-${Date.now()}@example.com`, password: "Generated-pw-1" };
  assert.ok([401, 404].includes((await post("/auth/register", student)).status)); // route gone: unknown /api paths need auth
  const r = await post("/admin/users", student, token);
  assert.equal(r.status, 200);
  const u = await r.json();
  createdIds.push(u.id);
  assert.equal(u.role, "STUDENT");
  assert.equal((await post("/admin/users", student, token)).status, 409);
  // a student cannot create accounts
  const studentToken = signToken({ id: u.id, role: "STUDENT", name: u.name });
  assert.equal((await post("/admin/users", { ...student, email: `x${student.email}` }, studentToken)).status, 403);
  const put = (password: string) => fetch(`${base}/api/admin/users/${u.id}/password`, { method: "PUT", headers: { "content-type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ password }) });
  assert.equal((await put("short")).status, 400);
  assert.equal((await put("New-generated-pw-2")).status, 200);
  assert.equal((await login(student.email, "New-generated-pw-2")).status, 200);
});

test("AI import: an answer key needs its paper; FULL takes one paper", async () => {
  // validation runs after the AI config is resolved, so give it a key; no request reaches a provider
  const saved = { a: process.env.ANTHROPIC_API_KEY, o: process.env.OPENAI_API_KEY };
  process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = "sk-test-not-used";
  try {
    const pdf = () => new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" });
    const send = async (fields: Record<string, string>, files: string[]) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.append(k, v);
      for (const f of files) fd.append(f, pdf(), `${f}.pdf`);
      const r = await fetch(`${base}/api/admin/ai/import`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      return { status: r.status, error: ((await r.json()) as { error?: string }).error ?? "" };
    };
    const keyOnly = await send({ mode: "TOPIC" }, ["paper0", "key1"]);
    assert.equal(keyOnly.status, 400);
    assert.match(keyOnly.error, /key1\.pdf has no question paper/);
    const twoFull = await send({ mode: "FULL" }, ["paper0", "paper1"]);
    assert.equal(twoFull.status, 400);
    assert.match(twoFull.error, /FULL mode takes one question paper/);
    assert.equal((await send({ mode: "TOPIC" }, ["files"])).status, 400); // the old multi-file field is gone
  } finally {
    for (const [k, v] of [["ANTHROPIC_API_KEY", saved.a], ["OPENAI_API_KEY", saved.o]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test("saving a test: batched, keeps ids, never takes another test's rows", async () => {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/admin${path}`, { method, headers: { "content-type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    assert.equal(r.status, 200, `${method} ${path}: ${r.status}`);
    return r.json() as Promise<{ id: string; sections: { id: string; name: string; questions: { id: string; text: string }[] }[] }>;
  };
  const mcq = (text: string, id?: string) => ({ id, type: "MCQ", text, options: [{ id: "A", text: "a" }, { id: "B", text: "b" }], correct: ["A"] });
  const a = await call("POST", "/tests", { title: "save-test A" });
  const other = await call("POST", "/tests", { title: "save-test B" });
  try {
    const otherQ = (await call("PUT", `/tests/${other.id}`, { title: "save-test B", sections: [{ name: "X", questions: [mcq("other")] }] })).sections[0].questions[0];
    const big = Array.from({ length: 80 }, (_, i) => mcq(`q${i}`));
    const first = await call("PUT", `/tests/${a.id}`, { title: "save-test A", sections: [{ name: "S1", questions: big.slice(0, 40) }, { name: "S2", questions: big.slice(40) }] });
    assert.deepEqual(first.sections.map((s) => s.questions.length), [40, 40]);
    const [s1, s2] = first.sections;
    // reorder sections, drop s1's first question, edit one, add one, and try to claim the other test's question
    const second = await call("PUT", `/tests/${a.id}`, {
      title: "save-test A",
      sections: [
        { id: s2.id, name: "S2", questions: s2.questions.map((q) => mcq(q.text, q.id)) },
        { id: s1.id, name: "S1", questions: [mcq("edited", s1.questions[1].id), ...s1.questions.slice(2).map((q) => mcq(q.text, q.id)), mcq("new"), mcq("stolen", otherQ.id)] },
      ],
    });
    assert.deepEqual(second.sections.map((s) => s.id), [s2.id, s1.id]);
    assert.deepEqual(second.sections[0].questions.map((q) => q.id), s2.questions.map((q) => q.id));
    const qs = second.sections[1].questions;
    assert.equal(qs.length, 41);
    assert.deepEqual([qs[0].id, qs[0].text], [s1.questions[1].id, "edited"]);
    assert.ok(!qs.some((q) => q.id === s1.questions[0].id), "dropped question is gone");
    assert.notEqual(qs.at(-1)!.id, otherQ.id, "another test's question id is not reused");
    assert.deepEqual((await call("GET", `/tests/${other.id}`)).sections[0].questions.map((q) => [q.id, q.text]), [[otherQ.id, "other"]]);
  } finally {
    await prisma.test.deleteMany({ where: { id: { in: [a.id, other.id] } } });
  }
});

test("security headers", async () => {
  const r = await fetch(`${base}/api/health`);
  assert.match(r.headers.get("content-security-policy")!, /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-powered-by"), null);
});

test("bad, forged and alg:none tokens are rejected", async () => {
  const get = (t: string) => fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${t}` } });
  assert.equal((await get("garbage")).status, 401);
  assert.equal((await get(jwt.sign({ id: adminId, role: "ADMIN", name: "x" }, "wrong-secret-wrong-secret-wrong-secret"))).status, 401);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  assert.equal((await get(`${b64({ alg: "none", typ: "JWT" })}.${b64({ id: adminId, role: "ADMIN", name: "x" })}.`)).status, 401);
  assert.equal((await get(token)).status, 200);
  // valid signature but user no longer exists
  assert.equal((await get(signToken({ id: "gone", role: "ADMIN", name: "x" }))).status, 401);
});

test("uploads: sniffed by magic bytes", async () => {
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal((await upload(svg, "x.svg", "image/svg+xml")).status, 400);
  assert.equal((await upload(svg, "x.png", "image/png")).status, 400); // lying mimetype
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const ok = await upload(png, "x.svg", "image/svg+xml"); // lying name/type, real PNG
  assert.equal(ok.status, 200);
  const { id, url } = (await ok.json()) as { id: string; url: string };
  assetIds.push(id);
  const got = await fetch(base + url);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.match(got.headers.get("content-security-policy")!, /default-src 'none'/);
});

test("login: same message for wrong password and unknown email; then rate limited", async () => {
  const a = await login("nobody@example.com", "whatever123");
  const b = await login(email, "wrong-password");
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.deepEqual(await a.json(), await b.json());
  let last = 0;
  for (let i = 0; i < 12 && last !== 429; i++) last = (await login("nobody@example.com", "whatever123")).status;
  assert.equal(last, 429);
});
