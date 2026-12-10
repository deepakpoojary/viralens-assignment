import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

export const dataDir = path.resolve(process.cwd(), "data");
export const uploadDir = path.join(dataDir, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

export const db = createClient({ url: `file:${path.join(dataDir, "viralens.db")}` });

export async function initDb() {
  await db.batch([
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      page_number INTEGER,
      text TEXT NOT NULL,
      embedding TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations TEXT,
      created_at TEXT NOT NULL
    )`
  ]);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS docs_owner_status ON documents(user_id, status)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS chunks_owner_doc ON chunks(user_id, document_id)`);
}
