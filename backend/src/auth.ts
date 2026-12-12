import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@tm/shared";
import { prisma } from "./db.ts";

export interface AuthUser { id: string; role: Role; name: string }
declare global {
  namespace Express { interface Request { user?: AuthUser } }
}

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return s;
};

export const signToken = (u: AuthUser) => jwt.sign({ id: u.id, role: u.role, name: u.name }, secret(), { algorithm: "HS256", expiresIn: "7d" });

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  if (!token) return void res.status(401).json({ error: "Not signed in" });
  let id: unknown;
  try {
    ({ id } = jwt.verify(token, secret(), { algorithms: ["HS256"] }) as { id?: unknown });
  } catch {
    return void res.status(401).json({ error: "Session expired, sign in again" });
  }
  // The DB is the source of truth, so deleted or demoted users lose access at once.
  const u = typeof id === "string" ? await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, name: true } }) : null;
  if (!u) return void res.status(401).json({ error: "Session expired, sign in again" });
  req.user = u;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  return requireAuth(req, res, () => (req.user!.role === "ADMIN" ? next() : void res.status(403).json({ error: "Admins only" })));
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
