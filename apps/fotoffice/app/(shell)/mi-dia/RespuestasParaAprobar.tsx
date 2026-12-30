"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { RespuestaVista } from "@/lib/vigia/mi-dia";
import { resolverRespuesta } from "./acciones-respuestas";

type Aviso = { ok: boolean; texto: string };

/** Las respuestas que el vigía (o Claude) preparó para clientes que esperan. Nada sale sin «Enviar». */
export function RespuestasParaAprobar({ respuestas }: { respuestas: RespuestaVista[] }) {
  // Queda acá porque la tarjeta desaparece al resolverse.
  const [aviso, setAviso] = useState<Aviso | null>(null);
  if (respuestas.length === 0 && !aviso) return null;
  return (
    <section aria-labelledby="mi-dia-respuestas" className="overflow-hidden rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
      <h2 id="mi-dia-respuestas" className="px-4 py-3 text-base font-semibold text-[var(--fo-text)]">
        Clientes que esperan tu respuesta{respuestas.length > 0 ? ` · ${respuestas.length}` : ""}
      </h2>
      {aviso ? (
        <p role={aviso.ok ? "status" : "alert"} className={`px-4 pb-3 text-sm ${aviso.ok ? "text-[var(--fo-text)]" : "text-[var(--fo-danger)]"}`}>
          {aviso.texto}
        </p>
      ) : null}
      <ul>
        {respuestas.map((r) => (
          <Respuesta key={r.id} item={r} onAviso={setAviso} />
        ))}
      </ul>
    </section>
  );
}

function Respuesta({ item, onAviso }: { item: RespuestaVista; onAviso: (a: Aviso | null) => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  // Con un dato por completar se abre directamente para corregir.
  const [corrigiendo, setCorrigiendo] = useState(item.faltanDatos);
  const [texto, setTexto] = useState(item.texto);

  function resolver(accion: "ENVIAR" | "CORREGIR" | "RECHAZAR") {
    onAviso(null);
    iniciar(async () => {
      try {
        const r = await resolverRespuesta({ id: item.id, accion, ...(accion === "CORREGIR" ? { texto } : {}) });
        onAviso({ ok: r.ok, texto: `${item.cliente}: ${r.texto}` });
      } catch {
        onAviso({ ok: false, texto: "No pudimos confirmar si se hizo. Revisá el chat antes de probar de nuevo." });
      }
      router.refresh();
    });
  }

  return (
    <li className="space-y-2 border-t border-[var(--fo-border)] px-4 py-3 text-sm">
      <p className="font-medium text-[var(--fo-text)]">
        <Link href={item.enlace} className="hover:underline">
          {item.cliente}
        </Link>
      </p>
      {item.resumen ? <p className="text-[var(--fo-muted)]">{item.resumen}</p> : null}
      {corrigiendo ? (
        <textarea
          className="w-full rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]"
          rows={5}
          maxLength={4096}
          value={texto}
          disabled={pendiente}
          aria-label={`Respuesta para ${item.cliente}`}
          onChange={(e) => setTexto(e.target.value)}
        />
      ) : (
        <p className="whitespace-pre-wrap break-words rounded-[var(--fo-radius-sm)] bg-[var(--fo-bg)] p-3 text-[var(--fo-text)]">{item.texto}</p>
      )}
      <p className="text-xs text-[var(--fo-muted)]">
        {item.faltanDatos ? "Completá lo que está entre corchetes. " : ""}Se puede enviar hasta {item.vence}.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente || (corrigiendo && !texto.trim())} onClick={() => resolver(corrigiendo ? "CORREGIR" : "ENVIAR")}>
          {pendiente ? "Un momento…" : corrigiendo ? "Enviar corregida" : "Enviar"}
        </button>
        {item.faltanDatos ? null : (
          <button
            type="button"
            className="fo-btn fo-btn-secondary text-sm"
            disabled={pendiente}
            aria-expanded={corrigiendo}
            onClick={() => {
              setTexto(item.texto);
              setCorrigiendo((v) => !v);
            }}
          >
            {corrigiendo ? "Dejar como estaba" : "Corregir"}
          </button>
        )}
        <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} onClick={() => resolver("RECHAZAR")}>
          No hace falta
        </button>
      </div>
    </li>
  );
}
