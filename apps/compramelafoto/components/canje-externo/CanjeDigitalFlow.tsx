"use client";

/**
 * Canje del regalo "todas tus fotos en digital" (link compartido con `allDigital`).
 *
 * 1. La familia sube una selfie de su hija/o y el sistema busca las fotos donde aparece.
 * 2. Ve todas esas fotos ya marcadas; si alguna no es, la destilda.
 * 3. Confirma sus datos (vienen cargados del formulario del link) y acepta los términos.
 * 4. El pedido sale en $0 y lleva directo a la descarga de las digitales.
 */

import { useRef, useState } from "react";
import CheckoutTermsAcceptance from "@/components/checkout/CheckoutTermsAcceptance";
import { getCheckoutEmailValidationError } from "@/lib/email-validation";
import { albumPhotoFileKey } from "@/lib/album-photo-ref";
import PhotoPickGrid from "./PhotoPickGrid";

type Props = {
  token: string;
  album: { id: number; title: string; slug: string | null; photographerName: string | null };
  studentName: string | null;
  buyer: { name: string; email: string; phone: string };
  photoIds: number[];
};

type Paso = "selfie" | "fotos" | "datos" | "listo";

export default function CanjeDigitalFlow({ token, album, studentName, buyer, photoIds }: Props) {
  const [paso, setPaso] = useState<Paso>("selfie");
  const [encontradas, setEncontradas] = useState<number[]>([]);
  const [elegidas, setElegidas] = useState<number[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [nombre, setNombre] = useState(buyer.name);
  const [email, setEmail] = useState(buyer.email);
  const [telefono, setTelefono] = useState(buyer.phone);
  const [terminos, setTerminos] = useState(false);
  const [errorTerminos, setErrorTerminos] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ pedido: number; downloadUrl: string | null } | null>(null);
  const selfieRef = useRef<HTMLInputElement>(null);
  const idempotencyRef = useRef<string | null>(null);

  const quien = studentName ?? "tu hija o hijo";
  const galeria = album.slug ? `/album/${album.slug}` : null;
  const thumbUrl = (id: number) => `/api/photos/${id}/view?mode=preview&albumId=${album.id}`;
  const disponibles = new Set(photoIds);

  const irA = (p: Paso) => {
    setError(null);
    setPaso(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  async function buscar(file: File) {
    setBuscando(true);
    setAviso(null);
    try {
      try {
        sessionStorage.setItem("faceConsentSession", "1");
      } catch {
        /* sin almacenamiento, la búsqueda sigue */
      }
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/albums/${album.id}/search/face`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "No pudimos buscar con esa foto.");
      const ids: number[] = (Array.isArray(data?.items) ? data.items : [])
        .map((it: { id: unknown }) => Number(it.id))
        .filter((id: number) => disponibles.has(id));
      if (ids.length === 0) {
        setAviso(
          `No encontramos fotos con esa cara. Probá con otra foto de ${quien} de frente y con buena luz.`
        );
        return;
      }
      setEncontradas(ids);
      setElegidas(ids);
      irA("fotos");
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No pudimos buscar con esa foto.");
    } finally {
      setBuscando(false);
      if (selfieRef.current) selfieRef.current.value = "";
    }
  }

  function alternar(id: number) {
    setElegidas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function confirmar() {
    if (enviando) return;
    setError(null);
    if (!nombre.trim()) return setError("Escribí tu nombre.");
    const errEmail = getCheckoutEmailValidationError(email);
    if (errEmail) return setError(errEmail);
    const { isValidPhoneForPurchase } = await import("@/lib/phone-validation");
    if (!telefono.trim() || !isValidPhoneForPurchase(telefono)) {
      return setError("Escribí tu WhatsApp con código de área (por ejemplo 341 555-1234).");
    }
    if (!terminos) {
      setErrorTerminos("Para confirmar necesitás aceptar los términos.");
      return;
    }
    setErrorTerminos(null);
    setEnviando(true);
    if (!idempotencyRef.current) {
      idempotencyRef.current = `canje:${album.id}:${crypto.randomUUID?.() ?? Date.now()}`;
    }
    try {
      const items = elegidas.map((id) => ({
        fileKey: albumPhotoFileKey(id),
        tipo: "digital" as const,
        size: "DIGITAL",
        quantity: 1,
      }));
      const res = await fetch(`/api/a/${album.id}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-idempotency-key": idempotencyRef.current },
        body: JSON.stringify({
          buyerName: nombre.trim(),
          buyerEmail: email.trim(),
          buyerPhone: telefono.trim(),
          items,
          termsAccepted: true,
          canjeToken: token,
          idempotencyKey: idempotencyRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "No pudimos confirmar el pedido.");
      if (data?.paid === true && typeof data?.id === "number") {
        setResultado({ pedido: data.id, downloadUrl: typeof data.downloadUrl === "string" ? data.downloadUrl : null });
        setEnviando(false);
        irA("listo");
        return;
      }
      throw new Error("No pudimos confirmar el regalo. Escribile al fotógrafo.");
    } catch (e) {
      idempotencyRef.current = null;
      setError(e instanceof Error ? e.message : "No pudimos confirmar el pedido.");
      setEnviando(false);
    }
  }

  const tarjeta = "mx-auto max-w-xl rounded-2xl bg-white px-5 py-8 shadow-[0_1px_2px_rgba(60,40,20,0.08)] sm:px-8";
  const campo =
    "min-h-11 w-full rounded-lg border border-[#d8d0c7] px-3 text-base focus:border-[#c27b3d] focus:outline-none";
  const botonPrincipal =
    "min-h-12 w-full rounded-xl bg-[#2f7d5b] px-5 text-base font-semibold text-white disabled:bg-[#c9c3bc]";

  return (
    <main className="px-4 pb-32 pt-8">
      <p className="mx-auto mb-4 max-w-xl text-sm text-[#6b6f76]">
        {album.title}
        {album.photographerName ? ` — ${album.photographerName}` : ""}
      </p>

      {paso === "selfie" ? (
        <section className={tarjeta}>
          <h1 className="m-0 text-2xl font-semibold text-[#1f2328]">Busquemos las fotos de {quien}</h1>
          <p className="m-0 mt-2 text-[#4b4f56]">
            Subí una foto de la cara de {quien} (de frente y con buena luz). Te mostramos todas las fotos
            donde aparece y te las llevás en digital, de regalo.
          </p>
          <input
            ref={selfieRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void buscar(f);
            }}
          />
          <button
            type="button"
            disabled={buscando}
            onClick={() => selfieRef.current?.click()}
            className={`${botonPrincipal} mt-6`}
          >
            {buscando ? "Buscando sus fotos…" : "Subir una foto de su cara"}
          </button>
          <p className="m-0 mt-3 text-xs text-[#6b6f76]">
            La foto sólo se usa para encontrar sus fotos en esta galería.
          </p>
          {aviso ? (
            <p role="status" className="m-0 mt-4 rounded-lg bg-[#fff4e5] px-4 py-3 text-sm text-[#7a4a12]">
              {aviso}
            </p>
          ) : null}
        </section>
      ) : null}

      {paso === "fotos" ? (
        <section className="mx-auto max-w-4xl">
          <div className={tarjeta}>
            <h1 className="m-0 text-2xl font-semibold text-[#1f2328]">
              Encontramos {encontradas.length} {encontradas.length === 1 ? "foto" : "fotos"} de {quien}
            </h1>
            <p className="m-0 mt-2 text-[#4b4f56]">
              Están todas marcadas. Si alguna no es {quien}, tocala para sacarla.
            </p>
            <button
              type="button"
              onClick={() => irA("selfie")}
              className="mt-3 text-sm font-medium text-[#a8652e] underline"
            >
              Buscar con otra foto de su cara
            </button>
          </div>
          <div className="mt-4">
            <PhotoPickGrid
              photoIds={encontradas}
              selected={elegidas}
              onToggle={alternar}
              onZoom={(id) => window.open(thumbUrl(id), "_blank", "noopener")}
              thumbUrl={thumbUrl}
            />
          </div>
        </section>
      ) : null}

      {paso === "datos" ? (
        <section className={tarjeta}>
          <h1 className="m-0 text-2xl font-semibold text-[#1f2328]">Revisá tus datos</h1>
          <p className="m-0 mt-2 text-[#4b4f56]">
            Te mandamos las {elegidas.length} fotos digitales a este email.
          </p>
          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-[#1f2328]">Tu nombre y apellido</span>
              <input className={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-[#1f2328]">Email</span>
              <input
                className={campo}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-[#1f2328]">WhatsApp</span>
              <input
                className={campo}
                type="tel"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                autoComplete="tel"
              />
            </label>
            <CheckoutTermsAcceptance
              checked={terminos}
              onChange={(next) => {
                setTerminos(next);
                if (next) setErrorTerminos(null);
              }}
              disabled={enviando}
              error={errorTerminos}
            />
          </div>
        </section>
      ) : null}

      {paso === "listo" && resultado ? (
        <section className={`${tarjeta} text-center`}>
          <h1 className="m-0 text-2xl font-semibold text-[#1f2328]">¡Listo! Las fotos de {quien} son tuyas</h1>
          <p className="m-0 mt-1 text-sm text-[#6b6f76]">Pedido #{resultado.pedido}</p>
          {resultado.downloadUrl ? (
            <a href={resultado.downloadUrl} className={`${botonPrincipal} mt-7 inline-flex items-center justify-center`}>
              Descargar mis fotos digitales
            </a>
          ) : null}
          <p className="m-0 mt-3 text-sm text-[#4b4f56]">
            Si todavía se están preparando, esa página te avisa y se actualiza sola. También te mandamos el
            link a <strong>{email.trim()}</strong>.
          </p>
          {galeria ? (
            <a href={galeria} className="mt-6 inline-block text-sm font-medium text-[#a8652e] underline">
              Ver la galería completa
            </a>
          ) : null}
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="mx-auto mt-4 max-w-xl rounded-lg bg-[#fdecec] px-4 py-3 text-sm text-[#9b1c1c]">
          {error}
        </p>
      ) : null}

      {paso === "fotos" || paso === "datos" ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e7e1da] bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
            <button
              type="button"
              onClick={() => irA(paso === "fotos" ? "selfie" : "fotos")}
              className="min-h-12 px-2 text-sm font-medium text-[#6b6f76] underline"
            >
              Volver
            </button>
            {paso === "fotos" ? (
              <button
                type="button"
                disabled={elegidas.length === 0}
                onClick={() => irA("datos")}
                className="min-h-12 flex-1 rounded-xl bg-[#2f7d5b] px-5 text-base font-semibold text-white disabled:bg-[#c9c3bc] sm:flex-none"
              >
                {elegidas.length === 0
                  ? "Marcá al menos una foto"
                  : `Recibir ${elegidas.length} ${elegidas.length === 1 ? "foto" : "fotos"}`}
              </button>
            ) : (
              <button
                type="button"
                disabled={enviando}
                onClick={() => void confirmar()}
                className="min-h-12 flex-1 rounded-xl bg-[#2f7d5b] px-5 text-base font-semibold text-white disabled:bg-[#c9c3bc] sm:flex-none"
              >
                {enviando ? "Preparando tus fotos…" : "Confirmar y recibir las fotos"}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}
