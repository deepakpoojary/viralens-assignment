"use client";

import { FormEvent, useState } from "react";
import { ApiError, apiRequest } from "../lib/api";
import { Brand } from "./Brand";

type Props = { onAuthenticated: (token: string, email: string) => void };

const inputClass =
  "h-12 rounded-[9px] border border-line bg-white px-3.5 outline-none focus:border-[#86a4f6] focus:ring-3 focus:ring-brand-soft";

export function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const data = await apiRequest<{ token: string; user: { email: string } }>(`/auth/${mode}`, "", {
        method: "POST",
        json: { email, password }
      });
      onAuthenticated(data.token, data.user.email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not authenticate.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen bg-paper md:grid-cols-2">
      <section className="flex items-center justify-center bg-white p-12">
        <div className="w-full max-w-[390px]">
          <Brand />
          <h1 className="mt-14 mb-2 text-[34px] font-bold tracking-tight">
            {mode === "login" ? "Welcome back" : "Create your account"}
          </h1>
          <p className="mb-7 text-muted">
            {mode === "login" ? "Sign in to chat with your documents." : "Start a private workspace for your documents."}
          </p>
          {error && <div role="alert" className="mb-3 rounded-lg bg-[#fff1f0] px-3 py-2.5 text-[13px] text-[#b42318]">{error}</div>}
          <form onSubmit={submit}>
            <label className="mb-3.5 grid gap-2">
              <span className="text-[13px] font-bold">Email</span>
              <input className={inputClass} type="email" autoComplete="email" value={email}
                onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" required />
            </label>
            <label className="mb-3.5 grid gap-2">
              <span className="text-[13px] font-bold">Password</span>
              <input className={inputClass} type="password" minLength={8}
                autoComplete={mode === "login" ? "current-password" : "new-password"} value={password}
                onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required />
            </label>
            <button disabled={submitting}
              className="h-12 w-full rounded-[9px] bg-brand font-bold text-white shadow-[0_7px_18px_rgba(47,100,234,.18)] disabled:cursor-wait disabled:opacity-55">
              {submitting ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
          <div className="mt-4.5 text-center text-sm text-muted">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button type="button" className="font-bold text-brand"
              onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </div>
        </div>
      </section>

      <section aria-hidden="true"
        className="relative hidden place-items-center overflow-hidden bg-[radial-gradient(circle_at_50%_35%,#dce8ff_0,#edf3ff_38%,#f7f9fd_72%)] md:grid">
        <div className="relative h-[400px] w-[330px]">
          <FakeDoc className="top-[70px] left-5 -rotate-8" lines={["w-3/4 bg-[#b9caf8]", "", "", "w-[58%]", "", ""]} />
          <FakeDoc className="top-[30px] right-0 rotate-7" lines={["", "w-[58%]", "", "w-3/4 bg-[#b9caf8]", ""]} />
          <div className="absolute right-4 bottom-[30px] z-10 w-[210px] rounded-[16px_16px_4px_16px] bg-brand px-[18px] py-4 text-[13px] leading-normal text-white shadow-[0_18px_40px_rgba(47,100,234,.25)]">
            The renewal clause requires 90 days notice before termination. [1]
          </div>
        </div>
      </section>
    </main>
  );
}

function FakeDoc({ className, lines }: { className: string; lines: string[] }) {
  return (
    <div className={`absolute h-[280px] w-[220px] rounded-xl border border-[#dde4ef] bg-white p-7 shadow-[0_24px_60px_rgba(49,76,125,.12)] ${className}`}>
      {lines.map((line, index) => (
        <div key={index} className={`mb-[13px] h-[7px] rounded-[5px] bg-[#e8edf5] ${line}`} />
      ))}
    </div>
  );
}
