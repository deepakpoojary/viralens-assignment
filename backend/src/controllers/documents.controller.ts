import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import type { Response } from "express";
import { db, removeUpload } from "../db";
import type { AuthRequest } from "../auth";
import { chunkPages, embeddingModel, embedTexts, extractPages } from "../rag";

export async function listDocuments(req: AuthRequest, res: Response) {
  const result = await db.execute({
    sql: "SELECT id,title,original_name,size_bytes,status,version,created_at,updated_at FROM documents WHERE user_id=? AND status='active' ORDER BY created_at DESC",
    args: [req.userId!]
  });
  return res.json({ documents: result.rows });
}

export async function uploadDocument(req: AuthRequest, res: Response) {
  if (!req.file) return res.status(400).json({ error: "Upload a PDF file." });
  const userId = req.userId!;
  const file = req.file;

  try {
    const buffer = await fs.promises.readFile(file.path);
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      await removeUpload(file.path);
      return res.status(415).json({ error: "That file is not a PDF." });
    }
    const chunks = chunkPages(await extractPages(buffer));
    if (!chunks.length) {
      await removeUpload(file.path);
      return res.status(422).json({ error: "No readable text was found in this PDF." });
    }

    // 1. All slow or failure-prone work runs before any existing data is touched.
    const embeddings = await embedTexts(chunks.map((chunk) => chunk.text));
    const model = embeddingModel();

    const title = path.parse(file.originalname).name.trim() || "Untitled";
    const id = nanoid();
    const now = new Date().toISOString();
    let version = 1;
    let replacedPaths: string[] = [];

    // 2. Swap versions in one write transaction: all-or-nothing, and concurrent uploads are serialized.
    const tx = await db.transaction("write");
    try {
      const prior = await tx.execute({
        sql: "SELECT id,version,file_path FROM documents WHERE user_id=? AND lower(title)=lower(?)",
        args: [userId, title]
      });
      version = Math.max(0, ...prior.rows.map((row) => Number(row.version))) + 1;
      replacedPaths = prior.rows.map((row) => String(row.file_path));
      for (const row of prior.rows) {
        await tx.execute({ sql: "DELETE FROM chunks WHERE document_id=? AND user_id=?", args: [String(row.id), userId] });
        await tx.execute({ sql: "DELETE FROM documents WHERE id=? AND user_id=?", args: [String(row.id), userId] });
      }
      await tx.execute({
        sql: "INSERT INTO documents (id,user_id,title,original_name,mime_type,size_bytes,file_path,status,version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        args: [id, userId, title, file.originalname, "application/pdf", file.size, file.path, "active", version, now, now]
      });
      for (let i = 0; i < chunks.length; i++) {
        await tx.execute({
          sql: "INSERT INTO chunks (id,document_id,user_id,chunk_index,page_number,text,embedding,embedding_model) VALUES (?,?,?,?,?,?,?,?)",
          args: [nanoid(), id, userId, i, chunks[i].pageNumber, chunks[i].text, JSON.stringify(embeddings[i]), model]
        });
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    } finally {
      tx.close();
    }

    // 3. Only after commit: physically remove the superseded files.
    await Promise.all(replacedPaths.map(removeUpload));
    return res.status(201).json({
      document: { id, title, original_name: file.originalname, status: "active", version, chunk_count: chunks.length, replaced: replacedPaths.length > 0 }
    });
  } catch (error) {
    await removeUpload(file.path);
    console.error("Upload failed:", error instanceof Error ? error.message : "Unknown error");
    return res.status(500).json({ error: "Could not read or index this PDF." });
  }
}

export async function deleteDocument(req: AuthRequest, res: Response) {
  const userId = req.userId!;
  const documentId = String(req.params.id);
  const found = await db.execute({
    sql: "SELECT title,file_path FROM documents WHERE id=? AND user_id=?",
    args: [documentId, userId]
  });
  const row = found.rows[0];
  if (!row) return res.status(404).json({ error: "Document not found." });

  const tx = await db.transaction("write");
  try {
    // Chat turns quoting this document, in this or any earlier version (same title), are derived
    // data: remove both the question and the answer.
    await tx.execute({
      sql: `DELETE FROM messages WHERE user_id=? AND turn_id IN (
              SELECT m.turn_id FROM messages m, json_each(m.citations) j
              WHERE m.user_id=? AND m.citations IS NOT NULL
                AND (json_extract(j.value, '$.documentId')=? OR lower(json_extract(j.value, '$.documentTitle'))=lower(?)))`,
      args: [userId, userId, documentId, String(row.title)]
    });
    await tx.execute({ sql: "DELETE FROM chunks WHERE document_id=? AND user_id=?", args: [documentId, userId] });
    await tx.execute({ sql: "DELETE FROM documents WHERE id=? AND user_id=?", args: [documentId, userId] });
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  } finally {
    tx.close();
  }
  await removeUpload(String(row.file_path));
  return res.status(204).end();
}
