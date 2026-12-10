import assert from "node:assert/strict";
import test from "node:test";
import { chunkText, cosine, localEmbedding } from "../src/rag";

test("chunkText creates bounded overlapping chunks", () => {
  const text = `${"A document section. ".repeat(250)}A final table row.`;
  const chunks = chunkText(text, 12);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.text.length > 0));
  assert.ok(chunks.every((chunk) => chunk.pageNumber >= 1 && chunk.pageNumber <= 12));
});

test("local embeddings rank matching text above unrelated text", () => {
  const question = localEmbedding("What is the contract renewal notice period?");
  const matching = localEmbedding("The contract renewal notice period is ninety days.");
  const unrelated = localEmbedding("The cafeteria closes at five o'clock.");
  assert.ok(cosine(question, matching) > cosine(question, unrelated));
});
