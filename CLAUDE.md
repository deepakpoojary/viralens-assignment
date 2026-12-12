# Project development rules

- Keep the Express API and Next.js frontend in TypeScript; style the frontend with Tailwind.
- Never log, return, or commit secrets. The API must refuse to start with a missing or placeholder `JWT_SECRET`.
- Scope every document, chunk, and message query by `user_id`, including updates and deletes.
- Deleting or superseding a document must physically remove its file, its `documents` row, its chunks, and (on delete) chat turns that quote it. No soft deletes, no `status='superseded'` leftovers.
- Do destructive version swaps inside one write transaction, after all parsing and embedding has succeeded; delete files only after commit.
- Answers must be grounded in retrieved chunks and cite document name, version, page, and excerpt. Below the relevance gate, or when the model's citations fail verification, return the fixed abstention message.
- Never compare embeddings from different models; store `embedding_model` with every chunk.
- Keep the OpenAI integration optional; local retrieval must remain functional.
- For one-file fixes, use the smallest relevant test or build command; run `npm test` before committing.
- Do not add ready-made chat-with-documents products or templates.

## One place the AI was wrong

**What the AI wrote.** GitHub Copilot generated the re-upload ("new version") path in `uploadDocument`. It:

1. marked the old version `status='superseded'` instead of deleting it, so the old title, filename and file path stayed in the database for good, with no UI to remove them;
2. deleted the old chunks and the old PDF *before* parsing and embedding the new one, so a failure part-way through (for example an embedding API error) left the user with neither version, plus an "active" row pointing at a deleted file;
3. used no transaction or constraint, so two concurrent uploads of the same file could both become active version N+1.

An earlier version of this file even said the superseded data was "physically and logically removed". That was the AI's description of what it intended, not what the code did.

**How it was caught.** During an audit, a read-only query against the local `data/viralens.db` after re-uploading a few PDFs returned four `status='superseded'` rows still holding titles and file paths, which contradicted both the requirement and this file. Reading the handler then showed the destroy-before-index ordering. The new end-to-end test (`backend/test/api.test.ts`) now checks that after a re-upload exactly one row, one file and only the new chunks remain. The same test caught a second gap: deleting a document left chat answers that quoted its earlier versions.

**How it was fixed.** `uploadDocument` now embeds everything first. One write transaction then deletes every prior version's row and chunks and inserts the new ones, and the old files are deleted only after commit. A unique index on `(user_id, lower(title))` blocks duplicate versions, and `initDb` purges superseded rows left in existing databases. Delete also removes chat turns citing any version of the document.
