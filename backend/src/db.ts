import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

export const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), "data"));
export const uploadDir = path.join(dataDir, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

export const db = createClient({ url: `file:${path.join(dataDir, "viralens.db")}` });

/** Deletes a stored upload. Refuses any path outside the upload directory. */
export async function removeUpload(filePath: string) {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(uploadDir + path.sep)) return;
  await fs.promises.rm(resolved, { force: true });
}

async function hasColumn(table: string, column: string) {
  const info = await db.execute(`PRAGMA table_info(${table})`);
  return info.rows.some((row) => row.name === column);
}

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
      embedding TEXT NOT NULL,
      embedding_model TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      turn_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations TEXT,
      created_at TEXT NOT NULL
    )`
  ], "write");
  await migrateLegacySchema();
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)`);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS docs_owner_title ON documents(user_id, lower(title))`);
  await db.execute(`CREATE INDEX IF NOT EXISTS docs_owner_status ON documents(user_id, status)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS chunks_owner_doc ON chunks(user_id, document_id)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS messages_owner_turn ON messages(user_id, turn_id)`);
}

/** Brings databases created by the first version of the app up to the current schema. */
async function migrateLegacySchema() {
  if (!(await hasColumn("chunks", "embedding_model"))) {
    await db.execute("ALTER TABLE chunks ADD COLUMN embedding_model TEXT NOT NULL DEFAULT 'local-hash-256'");
    // Legacy chunks with non-256-dim vectors came from OpenAI under an unknown model: never compare them.
    await db.execute("UPDATE chunks SET embedding_model='unknown' WHERE json_array_length(embedding) <> 256");
  }
  if (!(await hasColumn("messages", "turn_id"))) {
    await db.execute("ALTER TABLE messages ADD COLUMN turn_id TEXT");
    await db.execute("UPDATE messages SET turn_id=id WHERE turn_id IS NULL");
  }

  // Superseded versions (and duplicate versions left by concurrent uploads) must be physically gone.
  const stale = await db.execute(`
    SELECT d.id, d.file_path FROM documents d
    WHERE d.status <> 'active' OR EXISTS (
      SELECT 1 FROM documents n
      WHERE n.user_id=d.user_id AND lower(n.title)=lower(d.title) AND n.id <> d.id
        AND (n.version > d.version OR (n.version = d.version AND n.created_at > d.created_at))
    )`);
  for (const row of stale.rows) {
    await db.batch([
      { sql: "DELETE FROM chunks WHERE document_id=?", args: [String(row.id)] },
      { sql: "DELETE FROM documents WHERE id=?", args: [String(row.id)] }
    ], "write");
    await removeUpload(String(row.file_path));
  }
}
