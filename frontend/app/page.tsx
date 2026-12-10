"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type Citation = {
  number: number; documentTitle: string; originalName: string; page: number; excerpt: string;
};
type Message = { id?: string; role: "user" | "assistant"; content: string; citations?: Citation[] };
type DocumentRow = { id: string; title: string; original_name: string; size_bytes: number; version: number; created_at: string };

export default function Home() {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"chat" | "documents">("chat");
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [lastCitations, setLastCitations] = useState<Citation[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setToken(localStorage.getItem("viralens_token") || "");
  }, []);

  useEffect(() => {
    if (!token) return;
    refreshDocuments();
    refreshHistory();
  }, [token]);

  async function api(path: string, options: RequestInit = {}) {
    const response = await fetch(`/api${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    });
    if (response.status === 401) {
      localStorage.removeItem("viralens_token");
      setToken("");
    }
    return response;
  }

  async function refreshDocuments() {
    const response = await api("/documents");
    if (response.ok) setDocuments((await response.json()).documents);
  }

  async function refreshHistory() {
    const response = await api("/chat/history");
    if (response.ok) {
      const rows = (await response.json()).messages as Message[];
      setMessages(rows);
      const assistant = [...rows].reverse().find((row) => row.role === "assistant");
      setLastCitations(assistant?.citations || []);
    }
  }

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setAuthError("");
    const response = await fetch(`/api/auth/${authMode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: authPassword })
    });
    const data = await response.json();
    if (!response.ok) setAuthError(data.error || "Could not authenticate.");
    else {
      localStorage.setItem("viralens_token", data.token);
      setToken(data.token);
    }
    setLoading(false);
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!text || asking) return;
    setQuestion("");
    setAsking(true);
    setMessages((current) => [...current, { role: "user", content: text }]);
    const response = await api("/chat", { method: "POST", body: JSON.stringify({ question: text }) });
    const data = await response.json();
    if (response.ok) {
      setMessages((current) => [...current, { role: "assistant", content: data.answer, citations: data.citations }]);
      setLastCitations(data.citations || []);
    } else {
      setMessages((current) => [...current, { role: "assistant", content: data.error || "The request failed." }]);
    }
    setAsking(false);
  }

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return;
    setLoading(true);
    for (const file of Array.from(files)) {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/documents/upload", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form
      });
      if (!response.ok) {
        const data = await response.json();
        setAuthError(data.error || "Upload failed.");
      }
    }
    await refreshDocuments();
    setLoading(false);
  }

  async function deleteDocument(id: string) {
    await api(`/documents/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    await refreshDocuments();
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          <div className="auth-card">
            <div className="brand"><div className="brand-mark">V</div><span>ViraLens</span></div>
            <h1>{authMode === "login" ? "Welcome back" : "Create your account"}</h1>
            <p>{authMode === "login" ? "Sign in to chat with your documents." : "Start a private workspace for your documents."}</p>
            {authError && <div className="error">{authError}</div>}
            <form onSubmit={handleAuth}>
              <div className="field"><label>Email</label><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" required /></div>
              <div className="field"><label>Password</label><input type="password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="At least 8 characters" required /></div>
              <button className="primary" disabled={loading}>{loading ? "Please wait..." : authMode === "login" ? "Sign in" : "Create account"}</button>
            </form>
            <div className="auth-switch">
              {authMode === "login" ? "New here?" : "Already have an account?"}{" "}
              <button onClick={() => { setAuthMode(authMode === "login" ? "signup" : "login"); setAuthError(""); }}>
                {authMode === "login" ? "Create account" : "Sign in"}
              </button>
            </div>
          </div>
        </section>
        <section className="auth-art" aria-hidden="true">
          <div className="doc-stack">
            <div className="doc one"><div className="doc-line blue" /><div className="doc-line" /><div className="doc-line" /><div className="doc-line short" /><div className="doc-line" /><div className="doc-line" /></div>
            <div className="doc two"><div className="doc-line" /><div className="doc-line short" /><div className="doc-line" /><div className="doc-line blue" /><div className="doc-line" /></div>
            <div className="chat-bubble">The renewal clause requires 90 days notice before termination.</div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">V</div><span>ViraLens</span></div>
        <button className={`nav-button ${tab === "chat" ? "active" : ""}`} onClick={() => setTab("chat")}><b>◎</b><span>Chat</span></button>
        <button className={`nav-button ${tab === "documents" ? "active" : ""}`} onClick={() => setTab("documents")}><b>▤</b><span>Documents</span></button>
        <div className="sidebar-spacer" />
        <div className="user-row">
          <div className="avatar">{email ? email[0].toUpperCase() : "U"}</div>
          <div className="user-email">{email || "Your workspace"}</div>
          <button className="logout" title="Sign out" onClick={() => { localStorage.removeItem("viralens_token"); setToken(""); }}>↪</button>
        </div>
      </aside>

      <section className="main">
        {tab === "chat" ? (
          <div className="chat-layout">
            <div className="chat-main">
              <header className="topbar"><h2>Document chat</h2></header>
              <div className="conversation">
                {!messages.length ? (
                  <div className="empty-chat"><div><h1>What would you like to know?</h1><p>{documents.length ? "Ask about your uploaded documents." : "Upload a PDF, then start asking questions."}</p></div></div>
                ) : messages.map((message, index) => (
                  <div className={`message ${message.role}`} key={message.id || index}>
                    <div className="message-content">
                      {message.content}
                      {!!message.citations?.length && (
                        <div className="citations">{message.citations.map((citation) => <span className="citation-chip" key={citation.number}>[{citation.number}] {citation.originalName}, p. {citation.page}</span>)}</div>
                      )}
                    </div>
                  </div>
                ))}
                {asking && <div className="message assistant"><div className="message-content">Searching documents…</div></div>}
              </div>
              <form className="composer" onSubmit={ask}>
                <div className="composer-box"><input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a question about your documents…" /><button className="send-button" disabled={asking || !question.trim()} aria-label="Send">↑</button></div>
              </form>
            </div>
            <aside className="sources"><h3>Sources</h3>{lastCitations.length ? lastCitations.map((citation) => (
              <article className="source-card" key={citation.number}><div className="source-meta">Source [{citation.number}] · Page {citation.page}</div><strong>{citation.originalName}</strong><p>{citation.excerpt}</p></article>
            )) : <p style={{ color: "#9098a3", fontSize: 12 }}>Sources for your answer will appear here.</p>}</aside>
          </div>
        ) : (
          <div className="documents-page">
            <div className="page-head"><h1>Documents</h1><button className="upload-button" onClick={() => fileInput.current?.click()}>+ Upload PDF</button></div>
            <input ref={fileInput} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(event) => uploadFiles(event.target.files)} />
            <div className={`drop-zone ${dragging ? "dragging" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); uploadFiles(event.dataTransfer.files); }}>
              <div><div className="pdf-icon" style={{ margin: "0 auto 12px" }}>PDF</div><strong>Drop PDF files here</strong><p style={{ color: "#687380", fontSize: 13 }}>or click Upload PDF</p></div>
            </div>
            {authError && <div className="error">{authError}</div>}
            <div className="doc-grid">{documents.map((document) => (
              <article className="doc-card" key={document.id}>
                <div className="pdf-icon">PDF</div>
                <h3 title={document.original_name}>{document.original_name}</h3>
                <p>{(document.size_bytes / 1024 / 1024).toFixed(2)} MB · Version {document.version}</p>
                <div className="doc-actions"><button className="delete-button" onClick={() => deleteDocument(document.id)}>Delete permanently</button></div>
              </article>
            ))}</div>
          </div>
        )}
      </section>
    </main>
  );
}
