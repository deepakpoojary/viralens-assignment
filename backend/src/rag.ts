const STOP_WORDS = new Set(["a","an","and","are","as","at","be","but","by","for","from","has","have","in","is","it","of","on","or","that","the","their","this","to","was","were","with","what","when","where","which","who","why","how"]);

export function localEmbedding(text: string): number[] {
  const vector = new Array<number>(256).fill(0);
  const words = text.toLowerCase().match(/[a-z0-9]{2,}/g) || [];
  for (const word of words) {
    if (STOP_WORDS.has(word)) continue;
    let hash = 0;
    for (let i = 0; i < word.length; i++) hash = (hash * 31 + word.charCodeAt(i)) >>> 0;
    const index = hash % vector.length;
    const sign = ((hash >>> 8) & 1) ? 1 : -1;
    vector[index] += sign;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm ? vector.map((value) => value / norm) : vector;
}

export function cosine(a: number[], b: number[]) {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) sum += a[i] * b[i];
  return sum;
}

export function chunkText(text: string, pageCount: number) {
  const normalized = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized) return [] as Array<{ text: string; pageNumber: number }>;
  const chunks: Array<{ text: string; pageNumber: number }> = [];
  const target = 1400;
  const overlap = 180;
  for (let start = 0, index = 0; start < normalized.length; index++) {
    const end = Math.min(normalized.length, start + target);
    let sliceEnd = end;
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf("\n", end);
      if (boundary > start + target * 0.65) sliceEnd = boundary;
    }
    const textPart = normalized.slice(start, sliceEnd).trim();
    if (textPart) {
      const pageNumber = pageCount
        ? Math.max(1, Math.min(pageCount, Math.round((start / normalized.length) * pageCount) + 1))
        : 1;
      chunks.push({ text: textPart, pageNumber });
    }
    if (sliceEnd >= normalized.length) break;
    start = Math.max(sliceEnd - overlap, start + 1);
  }
  return chunks;
}

export async function openAiEmbedding(text: string): Promise<number[] | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: text })
  });
  if (!response.ok) return null;
  const data = await response.json() as { data: Array<{ embedding: number[] }> };
  return data.data?.[0]?.embedding || null;
}

export async function answerWithOpenAi(question: string, context: string): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content: "Answer only from the supplied document context. If the context does not contain the answer, say that clearly. Never invent facts. Be concise and refer to sources as [1], [2], etc."
        },
        { role: "user", content: `Question: ${question}\n\nDocument context:\n${context}` }
      ]
    })
  });
  if (!response.ok) return null;
  const data = await response.json() as { choices: Array<{ message: { content: string } }> };
  return data.choices?.[0]?.message?.content?.trim() || null;
}
