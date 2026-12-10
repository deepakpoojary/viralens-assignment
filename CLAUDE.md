# Project development rules

- Keep the Express API and Next.js frontend in TypeScript.
- Never log, return, or commit secrets.
- Scope every document, chunk, and message query by `user_id`.
- Uploaded PDFs must be removed from disk and database when superseded or deleted.
- Answers must be grounded in retrieved chunks and include citations.
- Keep the OpenAI integration optional; local retrieval must remain functional.
- For one-file fixes, use the smallest relevant test or build command.
- Do not add ready-made chat-with-documents products or templates.

## One place the AI was wrong

An initial upload implementation planned to retain superseded PDF files and mark old chunks inactive instead of deleting them. This was caught during the deletion/version review: the requirement for gone data and the newer-version requirement mean superseded files and chunks must be physically and logically removed. The implementation now deletes the old file and chunks before creating the replacement version.
