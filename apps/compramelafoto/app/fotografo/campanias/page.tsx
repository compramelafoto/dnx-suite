"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { DsField } from "@/components/ui/DsField";
import { formatCredits } from "@/lib/credits/labels";

const API = "/api/fotografo/campanias";
const AR_TZ = "America/Argentina/Buenos_Aires";

type Overview = {
  currency: string;
  consents: number;
  recipients: number;
  cappedOut: number;
  pricePerRecipientMinor: number;
  totalMinor: number;
  availableMinor: number;
  canAfford: boolean;
  nextAllowedAt: string | null;
  blockedReason: string | null;
  unreadReplies?: number;
  history: Array<{
    id: string;
    subject: string;
    status: string;
    recipientsCount: number;
    chargedMinor: number;
    currency: string;
    queuedAt: string | null;
  }>;
};

const ESTADO: Record<string, string> = { SENDING: "Enviándose", SENT: "Enviada", DRAFT: "Borrador", CANCELLED: "Cancelada" };
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: AR_TZ });

export default function CampaniasPage() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [buttonLabel, setButtonLabel] = useState("");
  const [buttonUrl, setButtonUrl] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  async function load() {
    const res = await fetch(API, { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok) {
      setUnavailable(true);
      return;
    }
    setOv((await res.json()) as Overview);
  }

  useEffect(() => {
    load();
  }, []);

  async function probar() {
    setBusy(true);
    setErrors([]);
    setDone(null);
    try {
      const res = await fetch(`${API}/prueba`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body, buttonLabel, buttonUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors(Array.isArray(data?.errors) ? data.errors : ["No pudimos mandar la prueba."]);
        return;
      }
      setDone(`Te mandamos una prueba a ${data.to}. Revisala antes de enviar (no se descontaron créditos).`);
    } finally {
      setBusy(false);
    }
  }

  async function enviar() {
    setBusy(true);
    setErrors([]);
    setDone(null);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body, buttonLabel, buttonUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors(Array.isArray(data?.errors) ? data.errors : ["No pudimos mandar la campaña."]);
        return;
      }
      setDone(`Listo: tu campaña sale a ${data.recipients} ${data.recipients === 1 ? "cliente" : "clientes"} en los próximos minutos.`);
      setSubject("");
      setBody("");
      setButtonLabel("");
      setButtonUrl("");
      setConfirm(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) {
    return (
      <div className="container-custom py-8">
        <Card className="mx-auto max-w-3xl">
          <h1 className="text-xl font-medium text-[#1a1a1a]">Campañas de correo</h1>
          <p className="mt-2 text-sm text-[#6b7280]">Esta función todavía no está disponible para tu cuenta.</p>
        </Card>
      </div>
    );
  }
  if (!ov) return <div className="container-custom py-8 text-sm text-[#6b7280]">Cargando…</div>;

  const money = (n: number) => formatCredits(n, ov.currency);
  const ready = subject.trim().length >= 5 && body.trim().length >= 20 && confirm && ov.canAfford && !ov.nextAllowedAt && !ov.blockedReason;

  return (
    <div className="container-custom py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#1a1a1a]">Campañas de correo</h1>
          <p className="text-sm text-[#6b7280]">
            Escribiles a tus clientes que aceptaron recibir tus novedades: álbumes nuevos, preventas, promociones
            y tus servicios.{" "}
            <a className="underline" href="/fotografo/campanias/respuestas">
              Ver respuestas{ov.unreadReplies ? ` (${ov.unreadReplies} sin leer)` : ""}
            </a>
          </p>
        </div>

        <Card className="space-y-2">
          <p className="text-[#1a1a1a]">
            <strong>{ov.consents}</strong> {ov.consents === 1 ? "cliente aceptó" : "clientes aceptaron"} recibir tus novedades.
            {ov.cappedOut > 0 ? ` ${ov.cappedOut} ya recibieron 2 campañas tuyas este mes y esta vez quedan afuera.` : ""}
          </p>
          <p className="text-sm text-[#1a1a1a]">
            Esta campaña llega a <strong>{ov.recipients}</strong> {ov.recipients === 1 ? "cliente" : "clientes"} y cuesta{" "}
            <strong>{money(ov.totalMinor)}</strong> en créditos ({money(ov.pricePerRecipientMinor)} por cliente).
            Tenés {money(ov.availableMinor)} disponibles.
          </p>
          {!ov.canAfford && ov.recipients > 0 ? (
            <p className="text-sm text-red-700">
              No te alcanzan los créditos.{" "}
              <a className="underline" href="/fotografo/configuracion?tab=saldo">
                Cargar créditos
              </a>
            </p>
          ) : null}
          {ov.blockedReason ? <p className="text-sm text-red-700">{ov.blockedReason}</p> : null}
          {ov.nextAllowedAt ? (
            <p className="text-sm text-amber-800">Podés mandar una campaña por semana. La próxima, desde el {fecha(ov.nextAllowedAt)}.</p>
          ) : null}
          {ov.consents === 0 ? (
            <p className="text-sm text-[#6b7280]">
              Cuando tus clientes compren, van a ver una casilla para aceptar tus novedades. Acá vas a ver cuántos aceptaron.
            </p>
          ) : null}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-lg font-medium text-[#1a1a1a]">Nueva campaña</h2>
          <DsField label="Asunto" htmlFor="camp-asunto">
            <Input id="camp-asunto" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </DsField>
          <DsField label="Mensaje" htmlFor="camp-mensaje">
            <Textarea id="camp-mensaje" rows={8} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
          </DsField>
          <div className="grid gap-4 sm:grid-cols-2">
            <DsField label="Texto del botón (opcional)" htmlFor="camp-boton">
              <Input id="camp-boton" maxLength={40} value={buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} />
            </DsField>
            <DsField label="Enlace del botón (https://…)" htmlFor="camp-enlace">
              <Input id="camp-enlace" value={buttonUrl} onChange={(e) => setButtonUrl(e.target.value)} />
            </DsField>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-[#6b7280]">
            <li>No uses fotos ni datos de menores en promociones. Escribile a la familia (por ejemplo, “¿organizan los 15?”).</li>
            <li>Evitá palabras de spam, mayúsculas y muchos signos de exclamación: el sistema las frena.</li>
            <li>Cada correo lleva tu nombre y un enlace para darse de baja.</li>
          </ul>
          <label className="flex items-start gap-2 text-sm text-[#1a1a1a]">
            <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            <span>Confirmo que se descuentan {money(ov.totalMinor)} de mis créditos al enviar.</span>
          </label>
          {errors.length ? (
            <ul className="space-y-1 text-sm text-red-700">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
          {done ? <p className="text-sm text-emerald-800">{done}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={probar} disabled={busy || subject.trim().length < 5 || body.trim().length < 20}>
              Enviarme una prueba
            </Button>
            <Button variant="primary" onClick={enviar} disabled={busy || !ready}>
              {busy ? "Enviando…" : "Enviar campaña"}
            </Button>
          </div>
        </Card>

        {ov.history.length ? (
          <Card className="space-y-2">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Campañas anteriores</h2>
            <ul className="divide-y divide-[#e5e7eb] text-sm">
              {ov.history.map((h) => (
                <li key={h.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between">
                  <span className="text-[#1a1a1a]">{h.subject}</span>
                  <span className="text-[#6b7280]">
                    {ESTADO[h.status] ?? h.status} · {h.recipientsCount} {h.recipientsCount === 1 ? "cliente" : "clientes"} · {formatCredits(h.chargedMinor, h.currency)}
                    {h.queuedAt ? ` · ${fecha(h.queuedAt)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
