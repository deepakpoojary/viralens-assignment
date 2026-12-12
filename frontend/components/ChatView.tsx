"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, citationLabel, type Citation, type Message } from "../lib/api";

type Call = <T>(path: string, options?: { method?: string; json?: unknown }) => Promise<T>;
type Props = { call: Call; hasDocuments: boolean; historyKey: number };

export function ChatView({ call, hasDocuments, historyKey }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    call<{ messages: Message[] }>("/chat/history")
      .then((data) => {
        if (cancelled) return;
        setMessages(data.messages);
        setActiveIndex(lastAssistantIndex(data.messages));
        setLoadError("");
      })
      .catch((err) => !cancelled && setLoadError(err instanceof ApiError ? err.message : "Could not load chat history."));
    return () => { cancelled = true; };
  }, [call, historyKey]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages.length, asking]);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!text || asking) return;
    setQuestion("");
    setAsking(true);
    setMessages((current) => [...current, { role: "user", content: text }]);
    try {
      const data = await call<{ answer: string; citations: Citation[] }>("/chat", { method: "POST", json: { question: text } });
      setMessages((current) => {
        const next = [...current, { role: "assistant" as const, content: data.answer, citations: data.citations }];
        setActiveIndex(next.length - 1);
        return next;
      });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "The request failed.";
      setMessages((current) => [...current, { role: "assistant", content: message, failed: true }]);
    } finally {
      setAsking(false);
    }
  }

  function showSource(messageIndex: number, sourceNumber: number) {
    setActiveIndex(messageIndex);
    setHighlighted(sourceNumber);
    requestAnimationFrame(() => document.getElementById(`source-${sourceNumber}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  const activeCitations = activeIndex !== null ? messages[activeIndex]?.citations ?? [] : [];

  return (
    <div className="grid h-full lg:grid-cols-[minmax(0,1fr)_310px]">
      <div className="grid min-w-0 grid-rows-[68px_1fr_auto] overflow-hidden">
        <header className="flex items-center border-b border-line px-7">
          <h2 className="text-base font-bold">Document chat</h2>
        </header>

        <div className="overflow-y-auto px-7 py-7 xl:px-[12%]">
          {loadError && <p role="alert" className="mb-4 rounded-lg bg-[#fff1f0] px-3 py-2.5 text-[13px] text-[#b42318]">{loadError}</p>}
          {!messages.length ? (
            <div className="grid h-full place-items-center text-center text-muted">
              <div>
                <h1 className="mb-2 text-[27px] font-bold text-ink">What would you like to know?</h1>
                <p>{hasDocuments ? "Ask about your uploaded documents. Every answer cites its source." : "Upload a PDF, then start asking questions."}</p>
              </div>
            </div>
          ) : (
            messages.map((message, index) => (
              <div key={message.id ?? index} className={`mb-6 flex ${message.role === "user" ? "justify-end" : ""}`}>
                <div className={bubbleClass(message, index === activeIndex)}>
                  <p className="whitespace-pre-wrap">{message.content}</p>
                  {!!message.citations?.length && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {message.citations.map((citation) => (
                        <button key={citation.number} type="button" onClick={() => showSource(index, citation.number)}
                          title={citation.stale ? "This source was replaced by a newer version" : "Show source"}
                          className={`rounded-full border bg-white px-2 py-1 text-[11px] hover:border-brand hover:text-brand ${citation.stale ? "border-dashed border-[#d6b56b] text-[#8a6d1d]" : "border-[#dbe3f2] text-[#5a6680]"}`}>
                          [{citation.number}] {citationLabel(citation)}{citation.stale ? " · replaced" : ""}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          {asking && (
            <div className="mb-6 flex">
              <div className="rounded-[4px_14px_14px_14px] bg-[#f5f7fa] px-4 py-3.5 text-sm text-muted">Searching your documents…</div>
            </div>
          )}
          <div ref={bottom} />
        </div>

        <form className="border-t border-line px-7 py-4 xl:px-[12%]" onSubmit={ask}>
          <div className="flex h-[70px] items-center rounded-xl border border-line py-2 pr-2 pl-4 shadow-[0_5px_20px_rgba(31,45,61,.05)] focus-within:border-[#86a4f6]">
            <input value={question} maxLength={2000} onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask a question about your documents…" aria-label="Question"
              className="h-full min-w-0 flex-1 outline-none" />
            <button disabled={asking || !question.trim()} aria-label="Send"
              className="size-[42px] rounded-[9px] bg-brand text-lg text-white disabled:opacity-50">↑</button>
          </div>
          <p className="mt-2 text-[11px] text-muted">Answers come only from your active documents. If they don&apos;t contain the answer, ViraLens says so.</p>
        </form>
      </div>

      <aside className="hidden overflow-y-auto border-l border-line bg-[#fbfcfd] px-[18px] py-5 lg:block">
        <h3 className="mb-3.5 text-sm font-bold">Sources</h3>
        {activeCitations.length ? activeCitations.map((citation) => (
          <article id={`source-${citation.number}`} key={citation.number}
            className={`mb-2.5 rounded-[9px] border bg-white p-3 transition-colors ${highlighted === citation.number ? "border-brand ring-3 ring-brand-soft" : "border-line"}`}>
            <div className="mb-1.5 text-[10px] font-extrabold tracking-wide text-brand uppercase">
              Source [{citation.number}] · v{citation.version ?? 1} · Page {citation.page}{citation.stale ? " · replaced" : ""}
            </div>
            <strong className="mb-1.5 block text-xs break-words">{citation.originalName}</strong>
            <p className="text-xs leading-normal whitespace-pre-wrap text-muted">{citation.excerpt}</p>
          </article>
        )) : (
          <p className="text-xs text-[#9098a3]">Sources for the selected answer appear here.</p>
        )}
      </aside>
    </div>
  );
}

function lastAssistantIndex(messages: Message[]) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant") return i;
  return null;
}

function bubbleClass(message: Message, active: boolean) {
  const base = "max-w-[720px] text-sm leading-relaxed";
  if (message.role === "user") return `${base} rounded-[14px_4px_14px_14px] bg-brand-soft px-3.5 py-2.5 text-[#26364d]`;
  if (message.failed) return `${base} rounded-[4px_14px_14px_14px] bg-[#fff1f0] px-4 py-3.5 text-[#b42318]`;
  return `${base} rounded-[4px_14px_14px_14px] bg-[#f5f7fa] px-4 py-3.5 ${active ? "ring-1 ring-[#dbe3f2]" : ""}`;
}
