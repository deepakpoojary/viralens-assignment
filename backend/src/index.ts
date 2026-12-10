import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { nanoid } from "nanoid";
import fs from "node:fs";
import path from "node:path";
import pdfParse from "pdf-parse";
import { db, initDb, uploadDir } from "./db";
import { AuthRequest, jwtSecret, requireAuth } from "./auth";
import { answerWithOpenAi, chunkText, cosine, localEmbedding, openAiEmbedding } from "./rag";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${nanoid()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`)
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf"));
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.post("/api/auth/signup", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return res.status(400).json({ error: "Use a valid email and a password of at least 8 characters." });
  }
  const exists = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
  if (exists.rows.length) return res.status(409).json({ error: "An account with that email already exists." });
  const id = nanoid();
  await db.execute({
    sql: "INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)",
    args: [id, email, await bcrypt.hash(password, 12), new Date().toISOString()]
  });
  const token = jwt.sign({ sub: id }, jwtSecret(), { expiresIn: "7d" });
  res.status(201).json({ token, user: { id, email } });
});

app.post("/api/auth/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const result = await db.execute({ sql: "SELECT * FROM users WHERE email = ?", args: [email] });
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, String(user.password_hash)))) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  const token = jwt.sign({ sub: String(user.id) }, jwtSecret(), { expiresIn: "7d" });
  res.json({ token, user: { id: String(user.id), email: String(user.email) } });
});

app.get("/api/documents", requireAuth, async (req: AuthRequest, res) => {
  const result = await db.execute({
    sql: "SELECT id,title,original_name,size_bytes,status,version,created_at,updated_at FROM documents WHERE user_id=? AND status='active' ORDER BY created_at DESC",
    args: [req.userId!]
  });
  res.json({ documents: result.rows });
});

app.post("/api/documents/upload", requireAuth, upload.single("file"), async (req: AuthRequest, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a PDF file." });
  try {
    const buffer = fs.readFileSync(req.file.path);
    const parsed = await pdfParse(buffer);
    const chunks = chunkText(parsed.text || "", parsed.numpages || 1);
    if (!chunks.length) {
      fs.unlinkSync(req.file.path);
      return res.status(422).json({ error: "No readable text was found in this PDF." });
    }

    const originalName = req.file.originalname;
    const title = path.parse(originalName).name;
    const existing = await db.execute({
      sql: "SELECT id,version,file_path FROM documents WHERE user_id=? AND status='active' AND lower(title)=lower(?) ORDER BY created_at DESC LIMIT 1",
      args: [req.userId!, title]
    });
    const existingRow = existing.rows[0];

    if (existingRow) {
      await db.execute({
        sql: "UPDATE documents SET status='superseded',updated_at=? WHERE id=?",
        args: [new Date().toISOString(), String(existingRow.id)]
      });
      await db.execute({ sql: "DELETE FROM chunks WHERE document_id=?", args: [String(existingRow.id)] });
      if (fs.existsSync(String(existingRow.file_path))) fs.unlinkSync(String(existingRow.file_path));
    }

    const id = nanoid();
    const now = new Date().toISOString();
    const version = existingRow ? Number(existingRow.version) + 1 : 1;
    await db.execute({
      sql: "INSERT INTO documents (id,user_id,title,original_name,mime_type,size_bytes,file_path,status,version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      args: [id, req.userId!, title, originalName, req.file.mimetype, req.file.size, req.file.path, "active", version, now, now]
    });

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const embedding = await openAiEmbedding(chunk.text) || localEmbedding(chunk.text);
      await db.execute({
        sql: "INSERT INTO chunks (id,document_id,user_id,chunk_index,page_number,text,embedding) VALUES (?,?,?,?,?,?,?)",
        args: [nanoid(), id, req.userId!, i, chunk.pageNumber, chunk.text, JSON.stringify(embedding)]
      });
    }
    res.status(201).json({ document: { id, title, original_name: originalName, status: "active", version, chunk_count: chunks.length } });
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    console.error(error);
    res.status(500).json({ error: "Could not read or index this PDF." });
  }
});

app.delete("/api/documents/:id", requireAuth, async (req: AuthRequest, res) => {
  const documentId = String(req.params.id);
  const result = await db.execute({
    sql: "SELECT file_path FROM documents WHERE id=? AND user_id=?",
    args: [documentId, String(req.userId)]
  });
  const row = result.rows[0];
  if (!row) return res.status(404).json({ error: "Document not found." });
  await db.execute({ sql: "DELETE FROM chunks WHERE document_id=? AND user_id=?", args: [documentId, String(req.userId)] });
  await db.execute({ sql: "DELETE FROM documents WHERE id=? AND user_id=?", args: [documentId, String(req.userId)] });
  if (fs.existsSync(String(row.file_path))) fs.unlinkSync(String(row.file_path));
  res.status(204).end();
});

app.get("/api/chat/history", requireAuth, async (req: AuthRequest, res) => {
  const result = await db.execute({
    sql: "SELECT id,role,content,citations,created_at FROM messages WHERE user_id=? ORDER BY created_at ASC",
    args: [req.userId!]
  });
  res.json({ messages: result.rows.map((row) => ({
    ...row,
    citations: row.citations ? JSON.parse(String(row.citations)) : []
  })) });
});

app.post("/api/chat", requireAuth, async (req: AuthRequest, res) => {
  const question = String(req.body.question || "").trim();
  if (!question) return res.status(400).json({ error: "Question is required." });
  const result = await db.execute({
    sql: "SELECT c.id,c.document_id,c.page_number,c.text,c.embedding,d.title,d.original_name FROM chunks c JOIN documents d ON d.id=c.document_id WHERE c.user_id=? AND d.status='active'",
    args: [req.userId!]
  });
  if (!result.rows.length) {
    return res.status(200).json({ answer: "Upload at least one PDF before asking a question.", citations: [] });
  }
  const queryEmbedding = await openAiEmbedding(question) || localEmbedding(question);
  const scored = result.rows.map((row) => {
    let embedding: number[] = [];
    try { embedding = JSON.parse(String(row.embedding || "[]")); } catch {}
    return { row, score: cosine(queryEmbedding, embedding) };
  }).sort((a, b) => b.score - a.score).slice(0, 6);

  const citations = scored.map((item, index) => ({
    number: index + 1,
    documentId: String(item.row.document_id),
    documentTitle: String(item.row.title),
    originalName: String(item.row.original_name),
    page: Number(item.row.page_number || 1),
    excerpt: String(item.row.text).slice(0, 420)
  }));
  const context = citations.map((citation) =>
    `[${citation.number}] ${citation.documentTitle}, page ${citation.page}: ${citation.excerpt}`
  ).join("\n\n");
  const aiAnswer = await answerWithOpenAi(question, context);
  const answer = aiAnswer || (() => {
    const top = citations[0];
    const relevant = top.excerpt.replace(/\s+/g, " ").trim();
    return `I found this directly relevant passage in ${top.originalName}, page ${top.page}: “${relevant.slice(0, 650)}${relevant.length > 650 ? "..." : ""}” [1]`;
  })();

  const now = new Date().toISOString();
  await db.execute({
    sql: "INSERT INTO messages (id,user_id,role,content,citations,created_at) VALUES (?,?,?,?,?,?)",
    args: [nanoid(), req.userId!, "user", question, null, now]
  });
  await db.execute({
    sql: "INSERT INTO messages (id,user_id,role,content,citations,created_at) VALUES (?,?,?,?,?,?)",
    args: [nanoid(), req.userId!, "assistant", answer, JSON.stringify(citations), now]
  });
  res.json({ answer, citations });
});

const port = Number(process.env.PORT || 4000);

initDb().then(() => {
  app.listen(port, "0.0.0.0", () => console.log(`API listening on http://localhost:${port}`));
}).catch((error) => {
  console.error("Failed to initialize database", error);
  process.exit(1);
});
