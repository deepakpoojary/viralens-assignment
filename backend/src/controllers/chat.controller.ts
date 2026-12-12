import { nanoid } from "nanoid";
import type { Response } from "express";
import { db } from "../db";
import type { AuthRequest } from "../auth";
import {
  ABSTAIN, answerWithOpenAi, cosine, embeddingModel, embedTexts, termCoverage, verifyCitations, type Source
} from "../rag";

const TOP_K = 6;
const MAX_QUESTION_CHARS = 2000;

export async function getChatHistory(req: AuthRequest, res: Response) {
  const userId = req.userId!;
  const [messages, documents] = await Promise.all([
    db.execute({
      sql: "SELECT id,role,content,citations,created_at FROM messages WHERE user_id=? ORDER BY created_at ASC, role DESC",
      args: [userId]
    }),
    db.execute({ sql: "SELECT id FROM documents WHERE user_id=?", args: [userId] })
  ]);
  const liveIds = new Set(documents.rows.map((row) => String(row.id)));
  return res.json({
    messages: messages.rows.map((row) => {
      const citations = row.citations ? (JSON.parse(String(row.citations)) as Array<{ documentId: string }>) : [];
      // A cited document that no longer exists was replaced by a newer version.
      return { ...row, citations: citations.map((c) => ({ ...c, stale: !liveIds.has(c.documentId) })) };
    })
  });
}

export async function chat(req: AuthRequest, res: Response) {
  const userId = req.userId!;
  const question = String(req.body?.question ?? "").trim();
  if (!question || question.length > MAX_QUESTION_CHARS) {
    return res.status(400).json({ error: `Ask a question of up to ${MAX_QUESTION_CHARS} characters.` });
  }

  const result = await db.execute({
    sql: `SELECT c.document_id,c.page_number,c.text,c.embedding,d.title,d.original_name,d.version
          FROM chunks c JOIN documents d ON d.id=c.document_id
          WHERE c.user_id=? AND d.user_id=? AND d.status='active' AND c.embedding_model=?`,
    args: [userId, userId, embeddingModel()]
  });
  if (!result.rows.length) {
    const anyDocs = await db.execute({ sql: "SELECT 1 FROM documents WHERE user_id=? LIMIT 1", args: [userId] });
    const answer = anyDocs.rows.length
      ? "Your documents were indexed with a different embedding model. Re-upload them to search them."
      : "Upload at least one PDF before asking a question.";
    return res.json({ answer, citations: [] });
  }

  const useOpenAi = Boolean(process.env.OPENAI_API_KEY);
  const minScore = Number(process.env.RAG_MIN_SCORE ?? 0.3);
  const minCoverage = Number(process.env.RAG_MIN_COVERAGE ?? 0.5);
  const [queryEmbedding] = await embedTexts([question]);

  const sources: Source[] = result.rows
    .map((row) => {
      const text = String(row.text);
      const similarity = cosine(queryEmbedding, JSON.parse(String(row.embedding)) as number[]);
      // Local hashed vectors shrink with chunk length, so local mode gates on question-term coverage instead.
      const coverage = useOpenAi ? 1 : termCoverage(question, text);
      const relevant = useOpenAi ? similarity >= minScore : coverage >= minCoverage;
      return { row, text, relevant, rank: coverage + similarity };
    })
    .filter((hit) => hit.relevant)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, TOP_K)
    .map(({ row, text }, index) => ({
      number: index + 1,
      documentId: String(row.document_id),
      documentTitle: String(row.title),
      originalName: String(row.original_name),
      version: Number(row.version),
      page: Number(row.page_number || 1),
      text
    }));

  let answer = ABSTAIN;
  let used: Source[] = [];
  if (sources.length && useOpenAi) {
    ({ answer, used } = verifyCitations(await answerWithOpenAi(question, sources), sources));
  } else if (sources.length) {
    const top = sources[0];
    used = [top];
    const quote = top.text.length > 650 ? `${top.text.slice(0, 650)}…` : top.text;
    answer = `Closest matching passage (quoted, not summarized) from ${top.originalName} v${top.version}, page ${top.page}: “${quote}” [1]`;
  }

  const citations = used.map(({ text, ...citation }) => ({ ...citation, excerpt: text.slice(0, 600) }));
  const turnId = nanoid();
  const now = new Date().toISOString();
  await db.batch([
    {
      sql: "INSERT INTO messages (id,user_id,turn_id,role,content,citations,created_at) VALUES (?,?,?,?,?,?,?)",
      args: [nanoid(), userId, turnId, "user", question, null, now]
    },
    {
      sql: "INSERT INTO messages (id,user_id,turn_id,role,content,citations,created_at) VALUES (?,?,?,?,?,?,?)",
      args: [nanoid(), userId, turnId, "assistant", answer, JSON.stringify(citations), now]
    }
  ], "write");
  return res.json({ answer, citations });
}
