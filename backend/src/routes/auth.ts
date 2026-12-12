import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { AuthResult } from "@tm/shared";
import { prisma } from "../db.ts";
import { HttpError, requireAuth, signToken } from "../auth.ts";

const r = Router();
const COST = 12;
// Compared against when the email is unknown so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", COST);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
// bcrypt ignores everything past 72 bytes
const password = z.string().min(8).refine((p) => Buffer.byteLength(p) <= 72, "Password must be at most 72 bytes");

const result = (u: { id: string; email: string; name: string; role: "STUDENT" | "ADMIN" }): AuthResult => ({
  token: signToken({ id: u.id, role: u.role, name: u.name }),
  user: { id: u.id, email: u.email, name: u.name, role: u.role },
});

r.post("/register", async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1).max(100), email, password }).parse(req.body);
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw new HttpError(409, "Email already registered");
  const user = await prisma.user.create({ data: { name: b.name, email: b.email, passwordHash: await bcrypt.hash(b.password, COST) } });
  res.json(result(user));
});

r.post("/login", async (req, res) => {
  const b = z.object({ email, password: z.string().max(1024) }).safeParse(req.body);
  const user = b.success ? await prisma.user.findUnique({ where: { email: b.data.email } }) : null;
  const ok = await bcrypt.compare(b.success ? b.data.password : "", user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, "Invalid email or password");
  res.json(result(user));
});

r.get("/me", requireAuth, async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!u) throw new HttpError(401, "Account no longer exists");
  res.json(result(u).user);
});

export default r;
