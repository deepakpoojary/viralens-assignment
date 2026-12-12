"use client";

import { useCallback, useEffect, useState } from "react";
import { AuthScreen } from "../components/AuthScreen";
import { Brand } from "../components/Brand";
import { ChatView } from "../components/ChatView";
import { DocumentsView } from "../components/DocumentsView";
import { ApiError, apiRequest, type DocumentRow } from "../lib/api";

const TOKEN_KEY = "viralens_token";
const EMAIL_KEY = "viralens_email";

type CallOptions = { method?: string; json?: unknown; body?: BodyInit };

export default function Home() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [tab, setTab] = useState<"chat" | "documents">("chat");
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  useEffect(() => {
    setToken(localStorage.getItem(TOKEN_KEY) || "");
    setEmail(localStorage.getItem(EMAIL_KEY) || "");
    setReady(true);
  }, []);

  const signOut = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EMAIL_KEY);
    // Clear everything held in memory so the next person on this browser never sees it.
    setToken("");
    setEmail("");
    setDocuments([]);
    setTab("chat");
  }, []);

  const call = useCallback(async <T,>(path: string, options: CallOptions = {}): Promise<T> => {
    try {
      return await apiRequest<T>(path, token, options);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) signOut();
      throw err;
    }
  }, [token, signOut]);

  const refreshDocuments = useCallback(async () => {
    setDocumentsLoading(true);
    try {
      setDocuments((await call<{ documents: DocumentRow[] }>("/documents")).documents);
    } catch {
      // A failed refresh keeps the last known list; auth failures already signed the user out.
    } finally {
      setDocumentsLoading(false);
    }
  }, [call]);

  useEffect(() => {
    if (token) refreshDocuments();
  }, [token, refreshDocuments]);

  const onDocumentsChanged = useCallback(async () => {
    await refreshDocuments();
    setHistoryKey((key) => key + 1); // deletes remove chat turns, and replaced versions mark citations
  }, [refreshDocuments]);

  if (!ready) return null;

  if (!token) {
    return (
      <AuthScreen onAuthenticated={(newToken, newEmail) => {
        localStorage.setItem(TOKEN_KEY, newToken);
        localStorage.setItem(EMAIL_KEY, newEmail);
        setEmail(newEmail);
        setToken(newToken);
      }} />
    );
  }

  return (
    <main className="grid min-h-screen grid-cols-[72px_1fr] bg-white md:grid-cols-[238px_1fr]">
      <aside className="flex flex-col border-r border-line px-2.5 py-4 md:px-4 md:py-[22px]">
        <div className="flex justify-center px-0 pt-0.5 pb-6 md:justify-start md:px-2"><Brand compact /></div>
        <NavButton active={tab === "chat"} icon="◎" label="Chat" onClick={() => setTab("chat")} />
        <NavButton active={tab === "documents"} icon="▤" label="Documents" onClick={() => setTab("documents")} />
        <div className="flex-1" />
        <div className="flex items-center gap-2.5 border-t border-line px-2 pt-4">
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-[#dce6ff] font-extrabold text-brand">
            {email ? email[0].toUpperCase() : "U"}
          </div>
          <div className="min-w-0 flex-1 truncate text-[13px] max-md:hidden">{email || "Your workspace"}</div>
          <button className="p-1 text-[#9098a3] hover:text-ink" title="Sign out" aria-label="Sign out" onClick={signOut}>↪</button>
        </div>
      </aside>

      <section className="h-screen min-w-0 overflow-hidden">
        {/* Both views stay mounted so an in-flight question or upload survives switching tabs. */}
        <div className={tab === "chat" ? "h-full" : "hidden"}>
          <ChatView key={token} call={call} hasDocuments={documents.length > 0} historyKey={historyKey} />
        </div>
        <div className={tab === "documents" ? "h-full" : "hidden"}>
          <DocumentsView key={token} call={call} documents={documents} loading={documentsLoading} onChanged={onDocumentsChanged} />
        </div>
      </section>
    </main>
  );
}

function NavButton({ active, icon, label, onClick }: { active: boolean; icon: string; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={active ? "page" : undefined}
      className={`flex h-[42px] items-center justify-center gap-2.5 rounded-lg px-0 text-left font-semibold md:justify-start md:px-3 ${active ? "bg-brand-soft text-brand" : "text-[#596574] hover:bg-paper"}`}>
      <b aria-hidden="true">{icon}</b>
      <span className="max-md:hidden">{label}</span>
    </button>
  );
}
