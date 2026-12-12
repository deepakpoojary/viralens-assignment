import bcrypt from "bcryptjs";
import { nanoid } from "nanoid";
import type { Request, Response } from "express";
import { db } from "../db";
import { signSession } from "../auth";

function credentials(req: Request) {
  return {
    email: String(req.body?.email ?? "").trim().toLowerCase(),
    password: String(req.body?.password ?? "")
  };
}

export async function signup(req: Request, res: Response) {
  const { email, password } = credentials(req);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 200) {
    return res.status(400).json({ error: "Use a valid email and a password of 8 to 200 characters." });
  }

  const exists = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
  if (exists.rows.length) {
    return res.status(409).json({ error: "An account with that email already exists." });
  }

  const id = nanoid();
  await db.execute({
    sql: "INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)",
    args: [id, email, await bcrypt.hash(password, 12), new Date().toISOString()]
  });
  return res.status(201).json({ token: signSession(id), user: { id, email } });
}

export async function login(req: Request, res: Response) {
  const { email, password } = credentials(req);
  const result = await db.execute({ sql: "SELECT id,email,password_hash FROM users WHERE email = ?", args: [email] });
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, String(user.password_hash)))) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  return res.json({ token: signSession(String(user.id)), user: { id: String(user.id), email: String(user.email) } });
}
