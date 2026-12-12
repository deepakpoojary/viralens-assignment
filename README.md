# ViraLens

Private, account-based chat for your PDFs. Upload documents, ask questions in plain language, and get answers that cite the exact document, version, page and passage, or an explicit "I don't have enough information" when your documents don't support an answer.

## Demo video

[![ViraLens demo video](https://img.youtube.com/vi/bzOyyXKh3Ws/hqdefault.jpg)](https://youtu.be/bzOyyXKh3Ws)

▶ **[Watch the demo on YouTube](https://youtu.be/bzOyyXKh3Ws)**: a short demo, then the one decision I'd defend hardest.

## Run it

Requirements: Node.js 20.19+ (or 22.12+).

```bash
npm install
npm run dev
```

Open http://localhost:3000. The API runs on http://127.0.0.1:4000 and the web app reaches it through a Next.js rewrite.

On first run, `npm run dev` creates `.env` from `.env.example` with a randomly generated `JWT_SECRET`. The API refuses to start with a missing, short or placeholder secret.

Optional: set `OPENAI_API_KEY` or `GEMINI_API_KEY` in `.env` for hosted embeddings and written, cited answers (Gemini is called through its OpenAI-compatible endpoint). After switching provider, re-upload documents: embeddings from different models are never compared. Without a key, everything runs locally and no document data leaves the machine.

```bash
npm test     # unit tests + end-to-end API test on a temporary database
npm run build
```

## How it works

| Step | What happens |
|---|---|
| **Upload** | PDF only, 25 MB max. The file must start with `%PDF-`. It is stored under `data/uploads` with a random name and is never served back over HTTP. |
| **Extraction** | Each page is rendered separately, so every chunk carries its exact page number. Text runs are regrouped into rows by position. A wide horizontal gap becomes a ` \| ` cell separator, so table rows stay intact (e.g. `Renewal notice period \| 90 days \| Client`). |
| **Chunking** | Chunks never cross a page. Table blocks are split between rows, and every piece repeats the header row and the caption above the table. Prose is split on sentence boundaries (~1,200 chars) with one sentence of overlap. |
| **Embedding** | `text-embedding-3-small` with an OpenAI key, otherwise a local 256-dim hashed bag-of-words. Each chunk records which model embedded it, and retrieval only compares chunks embedded by the current model. If OpenAI fails during upload, the upload fails instead of silently mixing embedding types. |
| **Retrieval** | Only the signed-in user's `active` chunks, filtered in SQL by `user_id` on both `chunks` and `documents`. Top 6 above a relevance gate: cosine ≥ `RAG_MIN_SCORE` with OpenAI, or ≥ `RAG_MIN_COVERAGE` of the question's content words in local mode. |
| **Answering** | Nothing above the gate → fixed abstention. With OpenAI: temperature 0, sources passed as delimited `<source>` blocks, and the model must cite `[n]` on every sentence. The server then checks the answer: an uncited sentence, an unknown `[n]`, or no citation at all turns the whole answer into the abstention. Only sources the answer actually cites are returned. In local mode the answer is the best passage, quoted verbatim and labelled as such. |
| **Citations** | Document name, version, page and excerpt. Clicking a citation highlights its source card. Older answers whose source has since been replaced are marked "replaced". |
| **New version** | Uploading a file with the same name (case-insensitive) as an existing document creates version N+1. The new file is fully parsed and embedded first. Then one database transaction deletes the old version's row and chunks and inserts the new ones, and the old file is deleted after commit. If anything fails, the old version is untouched. A unique index makes two active versions impossible. |
| **Delete** | One transaction removes the document row, its chunks, and every chat turn (question and answer) that quoted any version of it. Then the file is deleted. Nothing is soft-deleted. |
| **Auth** | bcrypt (cost 12) password hashes and 7-day HS256 JWTs. Login and signup are rate-limited per IP. |

Code map: `backend/src/rag.ts` (extraction, chunking, embeddings, answer verification), `backend/src/controllers/` (HTTP handlers), `backend/src/db.ts` (schema and migrations), `frontend/components/` (UI).

## Decisions and trade-offs

- **Hard delete everywhere, including chat history.** "Gone" has to include data derived from a document. An answer that quotes a deleted contract is still that contract's content. The cost is that deleting a document also removes those chat turns.
- **Abstain rather than guess.** The relevance gate and the per-sentence citation check deliberately trade recall for precision: some answerable questions will get "I don't have enough information". The gate values (`0.3` cosine, `0.5` term coverage) are reasonable defaults, not tuned on a labelled evaluation set. They are environment variables so they can be calibrated.
- **Versions are matched by filename.** It's simple and predictable, but `Report (1).pdf` will not replace `Report.pdf`, and two unrelated files with the same name will replace each other. The UI says this at the upload point.
- **SQLite (libSQL) + brute-force similarity.** Each question loads the user's chunk vectors and scores them in process. It's fine for hundreds of documents per user, easy to inspect, and has no extra infrastructure. libSQL's native vector index is the next step if needed.
- **Indexing is synchronous.** The upload request returns when indexing is done. That's simpler and gives honest status, but very large PDFs keep the request open, especially with OpenAI embeddings.
- **Local mode quotes instead of writing an answer.** Without an LLM the app can't safely compose an answer, so it shows the best-matching passage and says so.
- **Session token in `localStorage`.** It's simple and there's no CSRF exposure, but any XSS could read it. React escaping and no rendered HTML reduce that risk. httpOnly cookies are the production choice.

## Deliberately left out

- OCR for scanned PDFs, plus DOCX, images, email and cloud-drive ingestion (scope: PDFs with a text layer)
- Shared workspaces or document sharing (conflicts with the privacy requirement for v1)
- Background ingestion queue, streaming answers, conversation folders
- Explicit "upload new version of *this* document" action (filename matching covers the common case)
- Encryption at rest, backups, multi-instance deployment

## Biggest product risks

1. **Complex tables.** Row reconstruction handles normal grid tables. Merged cells, multi-line cells, rotated pages and tables split across pages can still lose structure, and answers from those tables may be incomplete.
2. **Relevance-gate calibration.** If the thresholds are too strict, users see too many abstentions; too loose, and weakly related passages reach the model (the citation check is then the remaining safeguard). They should be tuned on real documents and questions.
3. **Scanned PDFs** have no text layer and are rejected with "No readable text".
4. **Filename-based versioning** can replace the wrong document when unrelated files share a name.
5. **Operational:** a single-node SQLite file and local disk storage, with no backups. The dependency tree has a build-time `postcss` advisory inside Next.js; the suggested `--force` fix would change the Next major version.

## AI-assisted development

[CLAUDE.md](CLAUDE.md) holds the rules the AI tools worked under, and a documented case where AI-written code was wrong and how it was caught.
