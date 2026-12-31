import { AlertCircle, CheckCircle2 } from "lucide-react";

const BASE = "flex items-start gap-2 rounded-[var(--doc-radio-campo)] px-3 py-2 text-[13px] font-medium";

/** Avisos de la pantalla (error y listo) con los tonos del design system docente. */
export function Avisos({ error, ok }: { error?: string; ok?: string }) {
  return (
    <>
      {error ? (
        <p role="alert" className={`${BASE} bg-[var(--doc-peligro-suave)] text-[var(--doc-tp)]`}>
          <AlertCircle aria-hidden className="mt-px size-4 shrink-0" />
          {error}
        </p>
      ) : null}
      {ok ? (
        <p role="status" className={`${BASE} bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]`}>
          <CheckCircle2 aria-hidden className="mt-px size-4 shrink-0" />
          {ok}
        </p>
      ) : null}
    </>
  );
}

export type ConAvisos = { searchParams: Promise<{ error?: string; ok?: string }> };
