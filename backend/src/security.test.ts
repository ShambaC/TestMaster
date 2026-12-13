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
