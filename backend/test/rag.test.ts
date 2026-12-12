import assert from "node:assert/strict";
import test from "node:test";
import { ABSTAIN, chunkPages, cosine, extractPages, localEmbedding, termCoverage, verifyCitations, type Source } from "../src/rag";
import { contractPdf } from "./fixtures/pdf";

const source = (number: number): Source => ({
  number, documentId: `doc${number}`, documentTitle: "Contract", originalName: "contract.pdf", version: 2, page: number, text: "..."
});

test("extractPages keeps exact pages and table columns", async () => {
  const pages = await extractPages(contractPdf(90));
  assert.equal(pages.length, 2);
  assert.match(pages[0], /Invoices are payable/);
  assert.ok(pages[1].includes("Clause | Term | Owner"));
  assert.ok(pages[1].includes("Renewal notice period | 90 days | Client"));
});

test("chunkPages never crosses pages and keeps a table caption with its rows", () => {
  const chunks = chunkPages(["Intro sentence one. Intro sentence two.", "Fees\nItem | Price\nSetup | 100 USD"]);
  assert.deepEqual(chunks.map((c) => c.pageNumber), [1, 2]);
  assert.equal(chunks[1].text, "Fees\nItem | Price\nSetup | 100 USD");
});

test("chunkPages repeats the table header in every table chunk", () => {
  const rows = Array.from({ length: 80 }, (_, i) => `Line item ${i} with a longer description | ${i * 10} USD`);
  const chunks = chunkPages([["Item | Amount", ...rows].join("\n")]);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(chunk.text.startsWith("Item | Amount\n"));
  assert.ok(chunks.every((chunk) => chunk.text.length <= 1300));
});

test("chunkPages splits prose on sentence boundaries with overlap", () => {
  const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} explains one obligation of the parties.`);
  const chunks = chunkPages([sentences.join(" ")]);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.match(chunk.text, /\.$/);
  const lastOfFirst = chunks[0].text.split(/(?<=\.) /).at(-1)!;
  assert.ok(chunks[1].text.startsWith(lastOfFirst));
});

test("local embeddings rank matching text above unrelated text", () => {
  const question = localEmbedding("What is the contract renewal notice period?");
  const matching = localEmbedding("The contract renewal notice period is ninety days.");
  const unrelated = localEmbedding("The cafeteria closes at five o'clock.");
  assert.ok(cosine(question, matching) > cosine(question, unrelated));
});

test("cosine refuses to compare vectors from different embedding spaces", () => {
  assert.throws(() => cosine(new Array(256).fill(0), new Array(1536).fill(0)));
});

test("termCoverage measures how much of the question a passage covers", () => {
  assert.equal(termCoverage("What is the renewal notice period?", "Renewal notice period | 90 days"), 1);
  assert.equal(termCoverage("When does the cafeteria close?", "Renewal notice period | 90 days"), 0);
});

test("verifyCitations keeps only cited sources", () => {
  const result = verifyCitations("The notice period is 90 days [2].", [source(1), source(2)]);
  assert.equal(result.answer, "The notice period is 90 days [2].");
  assert.deepEqual(result.used.map((s) => s.number), [2]);
});

test("verifyCitations accepts a citation placed after the full stop", () => {
  assert.equal(verifyCitations("The notice period is 90 days. [1]", [source(1)]).used.length, 1);
});

test("verifyCitations allows an uncited lead-in line before a cited list, but not an uncited list item", () => {
  const sources = [source(1), source(2)];
  const list = "The leave entitlements per year are as follows:\n- Annual leave: 18 days [2].\n- Sick leave: 12 days [2].";
  assert.equal(verifyCitations(list, sources).answer, list);
  assert.equal(verifyCitations(`${list}\n- Parental leave: 90 days.`, sources).answer, ABSTAIN);
});

test("verifyCitations abstains on uncited claims, unknown sources, or model abstention", () => {
  assert.equal(verifyCitations("The notice period is 90 days.", [source(1)]).answer, ABSTAIN);
  assert.equal(verifyCitations("The notice period is 90 days [3].", [source(1)]).answer, ABSTAIN);
  assert.equal(verifyCitations("It is 90 days [1]. It renews every year automatically.", [source(1)]).answer, ABSTAIN);
  assert.equal(verifyCitations(ABSTAIN, [source(1)]).used.length, 0);
  assert.equal(verifyCitations(null, [source(1)]).answer, ABSTAIN);
});
