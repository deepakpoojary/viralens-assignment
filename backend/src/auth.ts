import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

export type AuthRequest = Request & { userId?: string };

const PLACEHOLDER_SECRETS = new Set(["development-only-change-me", "replace-with-a-long-random-secret"]);

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET ?? "";
  if (secret.length < 32 || PLACEHOLDER_SECRETS.has(secret)) {
    throw new Error("JWT_SECRET must be a random string of at least 32 characters (run `npm run dev` to generate one).");
  }
  return secret;
}

export function signSession(userId: string) {
  return jwt.sign({ sub: userId }, jwtSecret(), { algorithm: "HS256", expiresIn: "7d" });
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    const payload = jwt.verify(token, jwtSecret(), { algorithms: ["HS256"] });
    if (typeof payload !== "object" || typeof payload.sub !== "string" || !payload.sub) {
      throw new Error("Invalid session subject");
    }
    req.userId = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}

/** Small fixed-window limiter keyed by client IP (no external dependency). */
export function rateLimit(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
    }
    const key = req.ip ?? "unknown";
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > limit) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: "Too many attempts. Try again shortly." });
    }
    next();
  };
}
