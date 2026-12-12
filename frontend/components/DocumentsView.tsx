"use client";

import { useRef, useState } from "react";
import { ApiError, type DocumentRow, type UploadResult } from "../lib/api";

type Call = <T>(path: string, options?: { method?: string; body?: BodyInit }) => Promise<T>;
type Props = { call: Call; documents: DocumentRow[]; loading: boolean; onChanged: () => Promise<void> };
type UploadStatus = { key: string; name: string; state: "indexing" | "done" | "error"; detail: string };

export function DocumentsView({ call, documents, loading, onChanged }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadStatus[]>([]);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const busy = uploads.some((upload) => upload.state === "indexing");

  function updateUpload(key: string, patch: Partial<UploadStatus>) {
    setUploads((current) => current.map((upload) => (upload.key === key ? { ...upload, ...patch } : upload)));
  }

  async function uploadFiles(files: FileList | null) {
    if (!files?.length || busy) return;
    setError("");
    const queued = Array.from(files).map((file, index) => ({ file, key: `${Date.now()}-${index}` }));
    setUploads(queued.map(({ file, key }) => ({ key, name: file.name, state: "indexing", detail: "Waiting…" })));
    for (const { file, key } of queued) {
      if (file.size > 25 * 1024 * 1024) {
        updateUpload(key, { state: "error", detail: "Larger than 25 MB." });
        continue;
      }
      updateUpload(key, { detail: "Reading and indexing…" });
      try {
        const form = new FormData();
        form.append("file", file);
        const { document } = await call<UploadResult>("/documents/upload", { method: "POST", body: form });
        updateUpload(key, {
          state: "done",
          detail: document.replaced
            ? `Now version ${document.version}. The previous version was deleted.`
            : `Indexed ${document.chunk_count} passages.`
        });
      } catch (err) {
        updateUpload(key, { state: "error", detail: err instanceof ApiError ? err.message : "Upload failed." });
      }
    }
    if (fileInput.current) fileInput.current.value = "";
    await onChanged();
  }

  async function deleteDocument(id: string) {
    setDeletingId(id);
    setError("");
    try {
      await call(`/documents/${id}`, { method: "DELETE" });
      setConfirmingId(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the document.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="h-screen overflow-y-auto px-8 py-7">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Documents</h1>
        <button onClick={() => fileInput.current?.click()} disabled={busy}
          className="h-[42px] rounded-lg bg-brand px-4 font-bold text-white disabled:opacity-50">
          + Upload PDF
        </button>
      </div>
      <input ref={fileInput} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(event) => uploadFiles(event.target.files)} />

      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); uploadFiles(event.dataTransfer.files); }}
        className={`mb-4 grid h-[210px] place-items-center rounded-xl border border-dashed text-center ${dragging ? "border-brand bg-brand-soft" : "border-[#bcc7d8] bg-[#fafcff]"}`}>
        <div>
          <PdfIcon className="mx-auto mb-3" />
          <strong>Drop PDF files here</strong>
          <p className="text-[13px] text-muted">Uploading a file with the same name replaces the previous version.</p>
        </div>
      </div>

      {!!uploads.length && (
        <ul className="mb-4 space-y-1.5" aria-live="polite">
          {uploads.map((upload) => (
            <li key={upload.key} className={`rounded-lg px-3 py-2 text-[13px] ${statusClass[upload.state]}`}>
              <strong>{upload.name}</strong> — {upload.detail}
            </li>
          ))}
        </ul>
      )}
      {error && <div role="alert" className="mb-4 rounded-lg bg-[#fff1f0] px-3 py-2.5 text-[13px] text-[#b42318]">{error}</div>}

      {loading && !documents.length ? (
        <p className="text-sm text-muted">Loading documents…</p>
      ) : !documents.length ? (
        <p className="text-sm text-muted">No documents yet.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3.5">
          {documents.map((document) => (
            <article key={document.id} className="flex min-h-[150px] flex-col rounded-[11px] border border-line p-4">
              <PdfIcon />
              <h3 className="mt-3.5 mb-1 truncate text-sm font-bold" title={document.original_name}>{document.original_name}</h3>
              <p className="text-xs text-muted">{(document.size_bytes / 1024 / 1024).toFixed(2)} MB · Version {document.version}</p>
              <div className="mt-auto flex items-center justify-end gap-3 pt-3.5 text-xs">
                {confirmingId === document.id ? (
                  <>
                    <span className="mr-auto text-muted">Removes the file, its index and chats quoting it.</span>
                    <button className="text-muted" onClick={() => setConfirmingId(null)} disabled={deletingId === document.id}>Cancel</button>
                    <button className="font-bold text-[#b42318] disabled:opacity-50" disabled={deletingId === document.id}
                      onClick={() => deleteDocument(document.id)}>
                      {deletingId === document.id ? "Deleting…" : "Delete"}
                    </button>
                  </>
                ) : (
                  <button className="text-[#b42318]" onClick={() => setConfirmingId(document.id)}>Delete permanently</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

const statusClass: Record<UploadStatus["state"], string> = {
  indexing: "bg-brand-soft text-[#26364d]",
  done: "bg-[#ecfdf3] text-[#067647]",
  error: "bg-[#fff1f0] text-[#b42318]"
};

function PdfIcon({ className = "" }: { className?: string }) {
  return (
    <div className={`grid size-[38px] place-items-center rounded-lg bg-[#fff0ef] text-[11px] font-black text-[#d94a40] ${className}`}>PDF</div>
  );
}
