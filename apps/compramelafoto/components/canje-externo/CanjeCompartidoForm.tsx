"use client";

import { useState } from "react";

type Props = {
  token: string;
  albumTitle: string;
  photographerName: string | null;
  giftLabel: string;
  /** Lista cerrada de alumnos: la familia elige su nombre en vez de escribirlo. */
  students?: string[] | null;
  /**
   * Nombres de la lista que ya se pidieron. Se marcan, pero se pueden elegir: la misma
   * familia (mismo email o WhatsApp) tiene que poder volver a terminar su canje; si es
   * otra persona, el servidor la frena.
   */
  takenStudents?: string[];
  /** Galería para comprar, para quien no está en la lista. */
  galleryHref?: string | null;
};

/**
 * Formulario del link compartido de regalo: la familia deja sus datos (todos obligatorios)
 * y pasa al canje por pasos de su propio combo. El fotógrafo después revisa los nombres.
 */
export default function CanjeCompartidoForm({
  token,
  albumTitle,
  photographerName,
  giftLabel,
  students,
  takenStudents = [],
  galleryHref,
}: Props) {
  const conLista = Boolean(students && students.length);
  const usados = new Set(takenStudents);
  const [parentName, setParentName] = useState("");
  const [studentName, setStudentName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [albumHref, setAlbumHref] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAlbumHref(null);
    setEnviando(true);
    try {
      const res = await fetch(`/api/canje/compartido/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentName, studentName, email, phone }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: true; href: string }
        | { ok: false; error?: string; albumHref?: string | null }
        | null;
      if (data && data.ok) {
        window.location.assign(data.href);
        return;
      }
      setError((data && !data.ok && data.error) || "No pudimos guardar tus datos. Probá de nuevo.");
      if (data && !data.ok && data.albumHref) setAlbumHref(data.albumHref);
    } catch {
      setError("No hay conexión. Revisá internet y probá de nuevo.");
    }
    setEnviando(false);
  }

  const campo =
    "mt-1 w-full rounded-lg border border-[#d9d2ca] bg-white px-3 py-2.5 text-base text-[#1f2328] outline-none focus:border-[#a8652e]";

  return (
    <section className="mx-auto max-w-lg px-4 py-10">
      <div className="rounded-2xl bg-white px-5 py-8 shadow-[0_1px_2px_rgba(60,40,20,0.08)] sm:px-8">
        <p className="m-0 text-sm text-[#6b6f76]">
          {albumTitle}
          {photographerName ? ` — ${photographerName}` : ""}
        </p>
        <h1 className="m-0 mt-2 text-2xl font-semibold text-[#1f2328]">
          {conLista ? "Las fotos de tu hija o hijo" : `Tenés ${giftLabel}`}
        </h1>
        <p className="m-0 mt-2 text-[#4b4f56]">
          {conLista
            ? "Elegí su nombre de la lista y completá tus datos. Después, con una foto de su cara, buscamos todas las fotos donde aparece y te las mandamos en digital."
            : "Completá tus datos para elegir tus fotos. Después, si querés, podés sumar más fotos pagas."}
        </p>

        <form onSubmit={enviar} className="mt-6 space-y-4">
          {conLista ? (
            <label className="block text-sm font-medium text-[#1f2328]">
              Nombre de tu hija o hijo
              <select
                className={campo}
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                required
              >
                <option value="">Elegí de la lista…</option>
                {(students ?? []).map((n) => (
                  <option key={n} value={n}>
                    {usados.has(n) ? `${n} (ya pedidas)` : n}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block text-sm font-medium text-[#1f2328]">
            Tu nombre y apellido
            <input
              className={campo}
              value={parentName}
              onChange={(e) => setParentName(e.target.value)}
              autoComplete="name"
              required
            />
          </label>
          {conLista ? null : (
            <label className="block text-sm font-medium text-[#1f2328]">
              Nombre y apellido de quien aparece en las fotos
              <input className={campo} value={studentName} onChange={(e) => setStudentName(e.target.value)} required />
            </label>
          )}
          <label className="block text-sm font-medium text-[#1f2328]">
            Email
            <input
              className={campo}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label className="block text-sm font-medium text-[#1f2328]">
            WhatsApp (con código de área)
            <input
              className={campo}
              type="tel"
              inputMode="tel"
              placeholder="341 555 1234"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              required
            />
          </label>

          {error ? (
            <p className="m-0 rounded-lg bg-[#fdf0ec] px-3 py-2 text-sm text-[#9a3b1f]">
              {error}{" "}
              {albumHref ? (
                <a href={albumHref} className="font-medium underline">
                  Ir a la galería
                </a>
              ) : null}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={enviando}
            className="w-full rounded-xl bg-[#2f7d5b] px-4 py-3 text-base font-semibold text-white disabled:opacity-60"
          >
            {enviando ? "Guardando…" : "Continuar"}
          </button>
          <p className="m-0 text-center text-xs text-[#6b6f76]">
            {conLista
              ? "Cada nombre se puede pedir una sola vez. Si ya empezaste y no terminaste, elegí el mismo nombre con el mismo email."
              : "El regalo es uno por familia. El fotógrafo revisa los datos antes de entregar las fotos."}
          </p>
        </form>

        {conLista && galleryHref ? (
          <div className="mt-8 border-t border-[#ece6df] pt-6 text-center">
            <p className="m-0 text-sm text-[#4b4f56]">¿No está el nombre de tu hija o hijo en la lista?</p>
            <a
              href={galleryHref}
              className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl border-2 border-[#a8652e] px-4 text-base font-semibold text-[#a8652e]"
            >
              No la encuentro: quiero comprar sus fotos
            </a>
            <p className="m-0 mt-2 text-xs text-[#6b6f76]">
              Vas a la galería, donde podés buscar sus fotos con una selfie y comprar las que quieras.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
