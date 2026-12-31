"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";

const API = "/api/fotografo/campanias/respuestas";
const AR_TZ = "America/Argentina/Buenos_Aires";
const cuando = (iso: string) => new Date(iso).toLocaleString("es-AR", { timeZone: AR_TZ, dateStyle: "short", timeStyle: "short" });

type Thread = {
  sendId: string;
  contact: string;
  contactName: string | null;
  lastText: string;
  lastAt: string;
  unread: number;
  campaignSubject: string;
};
type Message = { id: string; direction: string; fromEmail: string; fromName: string | null; subject: string; text: string; createdAt: string };

function Bandeja() {
  const params = useSearchParams();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [active, setActive] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [open, setOpen] = useState<string | null>(params?.get("hilo") ?? null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadThreads = useCallback(async () => {
    const res = await fetch(API, { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok) {
      setUnavailable(true);
      return;
    }
    const data = (await res.json()) as { active: boolean; threads: Thread[] };
    setActive(data.active);
    setThreads(data.threads);
  }, []);

  const loadThread = useCallback(async (sendId: string) => {
    const res = await fetch(`${API}/${encodeURIComponent(sendId)}`, { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok) {
      setMessages([]);
      return;
    }
    setMessages(((await res.json()) as { messages: Message[] }).messages);
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (open) loadThread(open).then(loadThreads);
  }, [open, loadThread, loadThreads]);

  async function responder() {
    if (!open) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/${encodeURIComponent(open)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: reply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data?.error === "string" ? data.error : "No pudimos mandar la respuesta.");
        return;
      }
      setReply("");
      await loadThread(open);
      await loadThreads();
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) {
    return <p className="text-sm text-[#6b7280]">Esta función todavía no está disponible para tu cuenta.</p>;
  }
  if (!threads) return <p className="text-sm text-[#6b7280]">Cargando…</p>;

  const current = threads.find((t) => t.sendId === open);

  return (
    <div className="space-y-4">
      {!active ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Por ahora las respuestas de tus clientes te llegan directo a tu correo. Pronto vas a poder verlas y contestarlas acá.
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-[280px_1fr]">
        <Card className="space-y-1 p-2">
          {threads.length === 0 ? (
            <p className="p-2 text-sm text-[#6b7280]">Todavía no hay respuestas a tus campañas.</p>
          ) : (
            threads.map((t) => (
              <button
                key={t.sendId}
                type="button"
                onClick={() => setOpen(t.sendId)}
                className={`w-full rounded-lg p-2 text-left text-sm ${open === t.sendId ? "bg-[#f3f4f6]" : "hover:bg-[#f9fafb]"}`}
              >
                <span className={`block truncate ${t.unread ? "font-semibold" : ""}`}>
                  {t.contactName || t.contact}
                  {t.unread ? ` (${t.unread})` : ""}
                </span>
                <span className="block truncate text-xs text-[#6b7280]">{t.lastText}</span>
                <span className="block text-xs text-[#9ca3af]">{cuando(t.lastAt)}</span>
              </button>
            ))
          )}
        </Card>
        <Card className="space-y-4">
          {!current ? (
            <p className="text-sm text-[#6b7280]">Elegí una conversación.</p>
          ) : (
            <>
              <div>
                <p className="font-medium text-[#1a1a1a]">{current.contactName || current.contact}</p>
                <p className="text-xs text-[#6b7280]">
                  {current.contact} · campaña «{current.campaignSubject}»
                </p>
              </div>
              <ul className="space-y-3">
                {messages.map((m) => (
                  <li
                    key={m.id}
                    className={`rounded-lg p-3 text-sm ${m.direction === "OUT" ? "ml-8 bg-[#fdf4ec]" : "mr-8 bg-[#f3f4f6]"}`}
                  >
                    <p className="whitespace-pre-wrap break-words text-[#1a1a1a]">{m.text}</p>
                    <p className="mt-1 text-xs text-[#6b7280]">
                      {m.direction === "OUT" ? "Vos" : m.fromName || m.fromEmail} · {cuando(m.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
              {active ? (
                <div className="space-y-2">
                  <Textarea rows={4} maxLength={5000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Escribí tu respuesta…" />
                  {error ? <p className="text-sm text-red-700">{error}</p> : null}
                  <Button variant="primary" onClick={responder} disabled={busy || reply.trim().length < 2}>
                    {busy ? "Enviando…" : "Responder"}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function RespuestasPage() {
  return (
    <div className="container-custom py-8">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold text-[#1a1a1a]">Respuestas de tus clientes</h1>
          <a href="/fotografo/campanias" className="text-sm underline">
            Volver a campañas
          </a>
        </div>
        <Suspense fallback={<p className="text-sm text-[#6b7280]">Cargando…</p>}>
          <Bandeja />
        </Suspense>
      </div>
    </div>
  );
}
