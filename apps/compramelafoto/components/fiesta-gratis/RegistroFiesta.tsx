"use client";

import { useEffect, useRef, useState } from "react";

const LADO_MAXIMO = 1400;

/** Achica la selfie en el celular: sube rápido con la señal del salón y no pasa el tope de tamaño. */
async function achicarSelfie(file: File): Promise<File> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.88));
    return blob ? new File([blob], "selfie.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

const campo =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-base text-stone-900 focus:border-stone-900 focus:outline-none";

export default function RegistroFiesta({
  albumId,
  titulo,
  portadaUrl,
  fotografo,
}: {
  albumId: number;
  titulo: string;
  portadaUrl: string | null;
  fotografo: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [vista, setVista] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [instagram, setInstagram] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    if (!selfie) return setVista(null);
    const url = URL.createObjectURL(selfie);
    setVista(url);
    return () => URL.revokeObjectURL(url);
  }, [selfie]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!selfie) return setError("Falta tu selfie: es la que usamos para encontrar tus fotos.");
    if (!acepta) return setError("Marcá la casilla para que podamos buscar tus fotos.");
    setError(null);
    setEnviando(true);
    try {
      const partes = nombre.trim().split(/\s+/);
      const fd = new FormData();
      fd.append("name", partes[0] ?? "");
      fd.append("lastName", partes.slice(1).join(" "));
      fd.append("email", email.trim());
      fd.append("instagram", instagram.trim());
      fd.append("selfie", await achicarSelfie(selfie));
      fd.append("termsAccepted", "true");
      fd.append("biometricConsent", "true");
      const res = await fetch(`/api/a/${albumId}/register-interest`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "No pudimos guardar tus datos. Probá de nuevo.");
      setListo(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar tus datos. Probá de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  function otraPersona() {
    setSelfie(null);
    setNombre("");
    setEmail("");
    setInstagram("");
    setAcepta(false);
    setListo(false);
  }

  return (
    <main className="min-h-screen bg-stone-950 pb-48">
      <div className="mx-auto w-full max-w-lg">
        <header className="relative">
          {portadaUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={portadaUrl} alt="" className="block h-64 w-full object-cover sm:h-80" />
          ) : (
            <div className="h-28" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-stone-950 via-stone-950/20 to-transparent" />
          <h1 className="absolute inset-x-0 bottom-3 m-0 px-6 text-center text-4xl font-bold text-white">{titulo}</h1>
        </header>

        <div className="mx-4 mt-3 rounded-2xl bg-white p-6">
          {listo ? (
            <div className="space-y-4 text-center" role="status">
              <h2 className="m-0 text-2xl font-bold text-stone-900">¡Listo, ya estás en la lista!</h2>
              <p className="m-0 text-base text-stone-700">
                Cuando las fotos estén subidas te mandamos un correo a <strong className="break-all">{email.trim()}</strong> con
                las tuyas, para que las descargues gratis.
              </p>
              <p className="m-0 text-sm text-stone-600">Si no lo ves, fijate en la carpeta de correo no deseado.</p>
              <button type="button" onClick={otraPersona} className="text-base font-semibold text-stone-900 underline">
                Registrar a otra persona
              </button>
            </div>
          ) : (
            <form onSubmit={enviar} className="space-y-4">
              <div className="space-y-1 text-center">
                <h2 className="m-0 text-2xl font-bold text-stone-900">Llevate gratis tus fotos</h2>
                <p className="m-0 text-base text-stone-700">Sacate una selfie y te mandamos por correo las fotos donde aparecés.</p>
              </div>

              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                capture="user"
                className="hidden"
                aria-label="Tu selfie"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setSelfie(f);
                    setError(null);
                  }
                  e.target.value = "";
                }}
              />
              {vista ? (
                <div className="flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={vista} alt="Tu selfie" className="h-28 w-28 rounded-full object-cover" />
                  <button type="button" onClick={() => inputRef.current?.click()} className="text-base font-semibold text-stone-900 underline">
                    Sacar otra
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="w-full rounded-xl border-2 border-dashed border-stone-400 px-4 py-6 text-lg font-semibold text-stone-900"
                >
                  Sacarme la selfie
                </button>
              )}
              <p className="m-0 text-sm text-stone-600">Que se vea bien tu cara, de cerca y sin anteojos de sol.</p>

              <input required className={campo} placeholder="Nombre y apellido" aria-label="Nombre y apellido" autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              <input required type="email" inputMode="email" className={campo} placeholder="Tu correo" aria-label="Tu correo" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <div className="space-y-2">
                <input className={campo} placeholder="Tu Instagram (opcional)" aria-label="Tu Instagram (opcional)" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={instagram} onChange={(e) => setInstagram(e.target.value)} />
                <p className="m-0 text-sm text-stone-600">Si lo dejás, podemos publicar tus fotos de la fiesta en historias y etiquetarte.</p>
              </div>

              <label className="flex items-start gap-3 text-sm text-stone-700">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
                <span>
                  Acepto los{" "}
                  <a href="/terminos" target="_blank" rel="noopener noreferrer" className="font-medium underline">Términos</a> y el{" "}
                  <a href="/consentimiento-biometrico" target="_blank" rel="noopener noreferrer" className="font-medium underline">
                    uso de mi selfie
                  </a>{" "}
                  sólo para encontrar mis fotos de esta fiesta. Se borra a los 90 días. Si soy menor, me autoriza mi mamá, papá o tutor.
                </span>
              </label>

              {error && <p role="alert" className="m-0 rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">{error}</p>}
              <button type="submit" disabled={enviando} className="w-full rounded-xl bg-stone-900 px-4 py-4 text-lg font-bold text-white disabled:opacity-60">
                {enviando ? "Guardando…" : "Quiero mis fotos"}
              </button>
            </form>
          )}
        </div>
        {fotografo && <p className="mt-6 text-center text-sm text-stone-400">Fotos de {fotografo}</p>}
      </div>
    </main>
  );
}
