import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@tm/shared";

export interface AuthUser { id: string; role: Role; name: string }
declare global {
  namespace Express { interface Request { user?: AuthUser } }
}

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return s;
};

export const signToken = (u: AuthUser) => jwt.sign(u, secret(), { expiresIn: "30d" });

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  if (!token) return res.status(401).json({ error: "Not signed in" });
  try {
    const { id, role, name } = jwt.verify(token, secret()) as AuthUser;
    req.user = { id, role, name };
    next();
  } catch {
    res.status(401).json({ error: "Session expired, sign in again" });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, () => (req.user!.role === "ADMIN" ? next() : res.status(403).json({ error: "Admins only" })));
}

/** Wraps async handlers so thrown errors reach the error middleware (express 5 does this natively, kept for clarity of contract). */
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
