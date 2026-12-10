# ViraLens

A private, account-based chat application for PDFs. Users sign up, upload documents, ask plain-language questions, and receive grounded answers with page citations.

## Run locally

Requirements: Node.js 20+.

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`. The Express API runs on `http://localhost:4000`.

For a stronger answer engine, set `OPENAI_API_KEY` in `.env`. The app otherwise uses local hashed-token embeddings and extracts the most relevant passage without sending document data to a third party.

## How it works

- Accounts use bcrypt password hashes and signed JWT sessions.
- PDFs are limited to 25 MB and stored under `data/uploads`.
- PDF text is extracted, split into overlapping chunks, and embedded.
- With an OpenAI key, embeddings and grounded chat use OpenAI; without a key, retrieval and answers run entirely locally.
- Retrieval is filtered by both user ID and active document status.
- Every answer includes document name, page number, and excerpt citations.
- Uploading a PDF with the same title supersedes and physically removes the previous file and chunks.
- Deleting a document removes its database rows and PDF file.
- SQLite-compatible data is stored at `data/viralens.db`.

## Product decisions

- **PDF-only in v1:** It is the clearest high-risk format in the brief and keeps validation predictable.
- **Smallest useful retrieval stack:** Chunked text, hybrid embeddings, and page-level citations shipped faster and are easier to inspect than a platform-specific vector service.
- **Two answer modes:** OpenAI improves answer quality when configured; a local extractive fallback means the product remains usable with no external AI key.
- **Isolation as a data invariant:** Every chunk lookup and document action is scoped to the authenticated user.
- **Replacement by title:** Re-uploading a file with the same name advances its version and removes superseded content from retrieval and disk.

## Deliberately left out

- OCR for scanned PDFs
- DOCX, images, email, and cloud-drive ingestion
- Shared workspaces and document sharing
- Conversation folders and streaming responses
- Background ingestion jobs and distributed queues
- Encryption-at-rest key management beyond standard local deployment controls

## Biggest risks

- PDF text extraction may fail for scanned or image-heavy documents.
- Tables can lose structure because text extraction is row- and layout-sensitive.
- Estimated page numbers may be approximate in PDFs with unusual layout or sparse text.
- Local extractive answers cannot perform synthesis as reliably as an LLM.
- A local SQLite/file deployment does not scale across multiple machines or guarantee recovery.
- JWT and local data require production secrets, HTTPS, backups, and access controls before public deployment.

## AI setup

The repository includes [CLAUDE.md](CLAUDE.md) describing the implementation constraints and verification rules used for AI-assisted development.
