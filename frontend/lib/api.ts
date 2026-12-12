export type Citation = {
  number: number;
  documentId: string;
  documentTitle: string;
  originalName: string;
  version: number;
  page: number;
  excerpt: string;
  stale?: boolean;
};

export type Message = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  failed?: boolean;
};

export type DocumentRow = {
  id: string;
  title: string;
  original_name: string;
  size_bytes: number;
  version: number;
  created_at: string;
};

export type UploadResult = {
  document: { id: string; title: string; version: number; chunk_count: number; replaced: boolean };
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type RequestOptions = { method?: string; body?: BodyInit; json?: unknown };

/** Calls the API through the Next.js rewrite. Always resolves to parsed JSON or throws an ApiError with a readable message. */
export async function apiRequest<T>(path: string, token: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body = options.body;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method: options.method ?? "GET", headers, body });
  } catch {
    throw new ApiError("Can't reach the server. Check that the API is running.", 0);
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(data.error || `Request failed (${response.status}).`, response.status);
  return data as T;
}

export function citationLabel(citation: Citation) {
  return `${citation.originalName} v${citation.version ?? 1}, p. ${citation.page}`;
}
