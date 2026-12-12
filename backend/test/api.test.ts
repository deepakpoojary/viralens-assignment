import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { contractPdf } from "./fixtures/pdf";

// Isolated, fully local environment: temp data dir, random secret, no OpenAI.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viralens-test-"));
process.env.DATA_DIR = dataDir;
process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;

let server: Server;
let base = "";
let closeDb: () => void = () => {};
let count: (sql: string, args: string[]) => Promise<number>;
const uploads = () => fs.readdirSync(path.join(dataDir, "uploads"));

before(async () => {
  const { db, initDb } = await import("../src/db");
  const { createApp } = await import("../src/app");
  await initDb();
  closeDb = () => db.close();
  count = async (sql, args) => Number((await db.execute({ sql, args })).rows[0].n);
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/api`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  // Windows can hold the SQLite file briefly after close; a leftover temp dir is harmless.
  try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
});

async function signup(email: string) {
  const response = await fetch(`${base}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "correct horse battery" })
  });
  assert.equal(response.status, 201);
  const body = (await response.json()) as { token: string; user: { id: string } };
  return { token: body.token, id: body.user.id, auth: { Authorization: `Bearer ${body.token}` } };
}

async function upload(auth: Record<string, string>, bytes: Buffer, name = "contract.pdf") {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), name);
  return fetch(`${base}/documents/upload`, { method: "POST", headers: auth, body: form });
}

async function ask(auth: Record<string, string>, question: string) {
  const response = await fetch(`${base}/chat`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ question })
  });
  assert.equal(response.status, 200);
  return (await response.json()) as {
    answer: string;
    citations: Array<{ documentId: string; originalName: string; version: number; page: number; excerpt: string }>;
  };
}

test("isolation, versioning, grounded citations, abstention and hard delete", async () => {
  const alice = await signup("alice@example.com");
  const bob = await signup("bob@example.com");

  // Upload v1.
  const first = await upload(alice.auth, contractPdf(90));
  assert.equal(first.status, 201);
  const v1 = ((await first.json()) as { document: { id: string; version: number } }).document;
  assert.equal(v1.version, 1);

  // Answers cite exact document, version, page and snippet.
  const answer1 = await ask(alice.auth, "What is the renewal notice period?");
  assert.equal(answer1.citations.length, 1);
  assert.deepEqual(
    { name: answer1.citations[0].originalName, version: answer1.citations[0].version, page: answer1.citations[0].page },
    { name: "contract.pdf", version: 1, page: 2 }
  );
  assert.match(answer1.citations[0].excerpt, /Renewal notice period \| 90 days/);

  // Bob sees nothing of Alice's.
  const bobDocs = (await (await fetch(`${base}/documents`, { headers: bob.auth })).json()) as { documents: unknown[] };
  assert.equal(bobDocs.documents.length, 0);
  assert.equal((await fetch(`${base}/documents/${v1.id}`, { method: "DELETE", headers: bob.auth })).status, 404);
  const bobAnswer = await ask(bob.auth, "What is the renewal notice period?");
  assert.equal(bobAnswer.citations.length, 0);
  assert.doesNotMatch(bobAnswer.answer, /90 days/);
  const bobHistory = (await (await fetch(`${base}/chat/history`, { headers: bob.auth })).json()) as { messages: Array<{ content: string }> };
  assert.ok(bobHistory.messages.every((m) => !m.content.includes("90 days")));

  // Upload v2 under the same name: old version is physically gone.
  const second = await upload(alice.auth, contractPdf(60));
  assert.equal(second.status, 201);
  const v2 = ((await second.json()) as { document: { id: string; version: number } }).document;
  assert.equal(v2.version, 2);
  assert.equal(uploads().length, 1);
  assert.equal(await count("SELECT count(*) n FROM documents WHERE user_id=?", [alice.id]), 1);
  assert.equal(await count("SELECT count(*) n FROM chunks WHERE document_id=?", [v1.id]), 0);

  const answer2 = await ask(alice.auth, "What is the renewal notice period?");
  assert.ok(answer2.citations.length > 0);
  assert.ok(answer2.citations.every((c) => c.version === 2 && c.documentId === v2.id));
  assert.match(answer2.answer, /60 days/);
  assert.doesNotMatch(answer2.answer, /90 days/);

  // History marks citations from the replaced version as stale.
  const history = (await (await fetch(`${base}/chat/history`, { headers: alice.auth })).json()) as {
    messages: Array<{ role: string; citations: Array<{ documentId: string; stale: boolean }> }>;
  };
  const staleFlags = history.messages.flatMap((m) => m.citations.map((c) => [c.documentId, c.stale]));
  assert.deepEqual(staleFlags, [[v1.id, true], [v2.id, false]]);

  // Unsupported questions abstain with no sources.
  const unrelated = await ask(alice.auth, "When does the cafeteria close?");
  assert.equal(unrelated.answer, "I don't have enough information in your active documents to answer that.");
  assert.equal(unrelated.citations.length, 0);

  // Hard delete: file, rows, chunks and chat turns quoting the document are gone.
  assert.equal((await fetch(`${base}/documents/${v2.id}`, { method: "DELETE", headers: alice.auth })).status, 204);
  assert.equal(uploads().length, 0);
  assert.equal(await count("SELECT count(*) n FROM documents WHERE user_id=?", [alice.id]), 0);
  assert.equal(await count("SELECT count(*) n FROM chunks WHERE user_id=?", [alice.id]), 0);
  const afterDelete = (await (await fetch(`${base}/chat/history`, { headers: alice.auth })).json()) as {
    messages: Array<{ content: string; citations: unknown[] }>;
  };
  assert.ok(afterDelete.messages.every((m) => !m.content.includes("60 days") && m.citations.length === 0));
});

test("rejects non-PDF uploads and forged tokens", async () => {
  const carol = await signup("carol@example.com");
  const fake = await upload(carol.auth, Buffer.from("not a pdf"), "fake.pdf");
  assert.equal(fake.status, 415);
  assert.equal(uploads().length, 0);

  const jwt = await import("jsonwebtoken");
  const forged = jwt.default.sign({ sub: carol.id }, "development-only-change-me");
  const response = await fetch(`${base}/documents`, { headers: { Authorization: `Bearer ${forged}` } });
  assert.equal(response.status, 401);
});
