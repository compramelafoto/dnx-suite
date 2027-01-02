"use client";

import { useState, useRef, useEffect } from "react";
import Button from "@/components/ui/Button";
import QRCode from "qrcode";
import HiddenAlbumAvisame from "./HiddenAlbumAvisame";
import { achicarSelfie } from "@/lib/photo/achicar-selfie";
import { MAX_PERSONAS_POR_FOTO } from "@/lib/photo/subir-foto-en-vez-de-selfie";
import {
  BIOMETRIC_CONSENT_FIELD,
  BIOMETRIC_CONSENT_REQUIRED_MESSAGE,
  BIOMETRIC_CONSENT_VERSION,
} from "@/lib/legal/biometric-consent-check";
import {
  buildQrUrl,
  generateQrSessionId,
  HIDDEN_ALBUM_QR_PARAM,
  HIDDEN_ALBUM_QR_POLL_MS,
  HIDDEN_ALBUM_QR_SESSION_TTL_MS,
  normalizeQrSessionId,
} from "@/lib/hidden-album-qr-session";

/** Casilla de consentimiento biométrico (obligatoria antes de la cámara/subida). */
function BiometricConsentCheckbox({
  checked,
  onChange,
  disabled,
  variasPersonas = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  /** La foto puede mostrar a varias personas: quien la sube responde por el permiso de todas. */
  variasPersonas?: boolean;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-sm text-slate-700 cursor-pointer">
      <input
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid="biometric-consent-checkbox"
      />
      <span>
        {variasPersonas
          ? "Si en la foto hay otras personas, tengo su permiso o soy responsable de los menores. Acepto que se use sólo para buscar en este álbum las fotos de quienes aparecen, según el"
          : "Acepto que mi selfie se use sólo para buscar mis fotos en este álbum, según el"}{" "}
        <a href="/consentimiento-biometrico" target="_blank" rel="noopener noreferrer" className="underline font-medium">
          Consentimiento biométrico
        </a>{" "}
        y la{" "}
        <a href="/privacidad/escuelas" target="_blank" rel="noopener noreferrer" className="underline font-medium">
          Política de privacidad escolar
        </a>
        .
      </span>
    </label>
  );
}

/** Celular: avisa que la computadora del QR también va a mostrar las fotos. */
function AvisoComputadora() {
  return (
    <p className="text-sm text-slate-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
      💻 Tus fotos ya se están abriendo en la computadora donde escaneaste el código. Podés seguir allá o verlas
      acá en el celular.
    </p>
  );
}

function isMobileDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || navigator.vendor || "";
  return /android|iphone|ipod|ipad|webos|blackberry|iemobile|opera mini|mobile/i.test(ua.toLowerCase());
}

export default function HiddenAlbumVerificationGate({
  albumId,
  albumTitle,
  tertiaryColor,
  afterVerifyHref,
  invitarPorPromociones = false,
  permitirSubirFoto = false,
}: {
  albumId: number;
  albumTitle: string;
  tertiaryColor?: string | null;
  /** A dónde ir al verificar. Sin esto recarga la página (lo de siempre). */
  afterVerifyHref?: string;
  /** Álbum con descuentos por cantidad: el título invita a ver las promociones, sin mostrar precios. */
  invitarPorPromociones?: boolean;
  /** Ofrecer «Subir una foto guardada» además de la cámara, y buscar a varias personas con una foto. */
  permitirSubirFoto?: boolean;
}) {
  const titulo = invitarPorPromociones ? "Encontrá tus fotos y accedé a las promociones" : "Galería con fotos ocultas";
  const irALasFotos = () => {
    if (afterVerifyHref) window.location.assign(afterVerifyHref);
    else window.location.reload();
  };
  const accentColor = tertiaryColor || "#c27b3d";
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  /** Si el álbum guarda la selfie, la respuesta trae un enlace para borrarla ya. */
  const [verifiedWithStoredSelfie, setVerifiedWithStoredSelfie] = useState<{
    deletionUrl: string;
    expiresAt: string | null;
  } | null>(null);
  const [deletingSelfie, setDeletingSelfie] = useState(false);
  const [deletionMessage, setDeletionMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fotoGuardadaRef = useRef<HTMLInputElement>(null);
  /** La selfie no encontró fotos: ofrecemos avisarle por correo cuando aparezcan. */
  const [avisame, setAvisame] = useState<{ procesando: boolean; puedeVerAlbum: boolean } | null>(null);
  /** Enlace del correo «encontramos tus fotos» (?fotos=1&t=…): abre el álbum sin otra selfie. */
  const [abriendoDesdeCorreo, setAbriendoDesdeCorreo] = useState(false);
  /** Celular: código del QR que mostró la computadora (si llegó escaneándolo). */
  const [qrDeLaComputadora, setQrDeLaComputadora] = useState<string | null>(null);
  /** Celular: el reconocimiento salió bien y la computadora también se va a abrir. */
  const [computadoraAvisada, setComputadoraAvisada] = useState(false);
  /** Computadora: código que va dentro del QR. Cambia al pedir uno nuevo. */
  const [qrSessionId, setQrSessionId] = useState<string | null>(null);
  const [qrVencido, setQrVencido] = useState(false);

  // Celular: tomamos el código del QR y lo sacamos de la dirección, para que no viaje si
  // la persona copia o comparte el enlace.
  useEffect(() => {
    const url = new URL(window.location.href);
    const codigo = normalizeQrSessionId(url.searchParams.get(HIDDEN_ALBUM_QR_PARAM));
    if (!url.searchParams.has(HIDDEN_ALBUM_QR_PARAM)) return;
    if (codigo) setQrDeLaComputadora(codigo);
    url.searchParams.delete(HIDDEN_ALBUM_QR_PARAM);
    try {
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {}
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("t");
    if (sp.get("fotos") !== "1" || !t) return;
    // Una sola vez por enlace y pestaña: si el navegador no guarda la cookie, no recargar en bucle.
    const marca = `hidden-email-grant:${albumId}:${t.slice(-16)}`;
    try {
      if (sessionStorage.getItem(marca)) return;
      sessionStorage.setItem(marca, "1");
    } catch {}
    let cancelado = false;
    setAbriendoDesdeCorreo(true);
    fetch(`/api/albums/${albumId}/hidden/email-grant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ t }),
      credentials: "include",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelado) return;
        if (res.ok) {
          window.location.reload();
          return;
        }
        setError(data?.error || "El enlace venció. Sacate una selfie para ver tus fotos.");
        setAbriendoDesdeCorreo(false);
      })
      .catch(() => {
        if (!cancelado) setAbriendoDesdeCorreo(false);
      });
    return () => {
      cancelado = true;
    };
  }, [albumId]);

  useEffect(() => {
    setIsMobile(isMobileDevice());
  }, []);

  // Computadora: un código al azar por QR.
  useEffect(() => {
    if (isMobile) return;
    setQrSessionId(generateQrSessionId());
  }, [isMobile]);

  useEffect(() => {
    if (isMobile || !qrSessionId) return;
    setQrDataUrl(null);
    QRCode.toDataURL(buildQrUrl(window.location.href, qrSessionId), { width: 240, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [isMobile, qrSessionId]);

  // Computadora: preguntamos si el celular ya hizo el reconocimiento con este código.
  // Cuando lo hizo, recibimos el mismo permiso y abrimos las fotos acá también.
  useEffect(() => {
    if (isMobile || !qrSessionId) return;
    setQrVencido(false);
    let cancelado = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const vence = Date.now() + HIDDEN_ALBUM_QR_SESSION_TTL_MS;

    const preguntar = async () => {
      if (cancelado) return;
      if (Date.now() > vence) {
        setQrVencido(true);
        return;
      }
      try {
        const res = await fetch(`/api/albums/${albumId}/hidden/qr-claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ qrSessionId }),
          credentials: "include",
        });
        const data = await res.json().catch(() => ({}));
        if (cancelado) return;
        if (res.ok && data?.ready) {
          if (afterVerifyHref) window.location.assign(afterVerifyHref);
          else window.location.reload();
          return;
        }
      } catch {}
      if (!cancelado) timer = setTimeout(preguntar, HIDDEN_ALBUM_QR_POLL_MS);
    };
    timer = setTimeout(preguntar, HIDDEN_ALBUM_QR_POLL_MS);
    return () => {
      cancelado = true;
      if (timer) clearTimeout(timer);
    };
  }, [isMobile, qrSessionId, albumId, afterVerifyHref]);

  useEffect(() => {
    if (!selfieFile) {
      if (selfiePreview) URL.revokeObjectURL(selfiePreview);
      setSelfiePreview(null);
      return;
    }
    const url = URL.createObjectURL(selfieFile);
    setSelfiePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selfieFile]);

  async function handleSelfieSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!consentAccepted) {
      setError(BIOMETRIC_CONSENT_REQUIRED_MESSAGE);
      return;
    }
    if (!selfieFile) {
      setError("Subí una selfie para continuar");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append(BIOMETRIC_CONSENT_FIELD, BIOMETRIC_CONSENT_VERSION);
      formData.append("selfie", selfieFile);
      if (qrDeLaComputadora) formData.append("qrSessionId", qrDeLaComputadora);
      const res = await fetch(`/api/albums/${albumId}/hidden/selfie`, {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.code === "ANALYSIS_PENDING") {
          setAvisame({ procesando: true, puedeVerAlbum: false });
          return;
        }
        throw new Error(data?.error || "Error al verificar. Intentá de nuevo.");
      }
      const sinCoincidencias = data?.matchedCount === 0;
      if (typeof data?.selfieDeletionUrl === "string" && data.selfieDeletionUrl) {
        // La selfie quedó guardada: antes de mostrar las fotos ofrecemos borrarla ya.
        setVerifiedWithStoredSelfie({
          deletionUrl: data.selfieDeletionUrl,
          expiresAt: typeof data?.selfieExpiresAt === "string" ? data.selfieExpiresAt : null,
        });
      }
      if (sinCoincidencias) {
        setAvisame({ procesando: false, puedeVerAlbum: true });
        return;
      }
      if (qrDeLaComputadora) setComputadoraAvisada(true);
      if (typeof data?.selfieDeletionUrl === "string" && data.selfieDeletionUrl) return;
      if (qrDeLaComputadora) return;
      irALasFotos();
    } catch (err: any) {
      setError(err?.message || "Error. Intentá de nuevo.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteSelfie() {
    if (!verifiedWithStoredSelfie) return;
    setDeletingSelfie(true);
    setDeletionMessage(null);
    try {
      const url = new URL(verifiedWithStoredSelfie.deletionUrl, window.location.origin);
      const token = url.searchParams.get("token") || "";
      const res = await fetch(url.pathname, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      setDeletionMessage(res.ok ? data?.message || "Listo: borramos tu selfie." : data?.error || "No pudimos borrar tu selfie.");
    } catch {
      setDeletionMessage("No pudimos borrar tu selfie. Probá de nuevo.");
    } finally {
      setDeletingSelfie(false);
    }
  }

  if (abriendoDesdeCorreo) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8 text-slate-600">
        Abriendo tus fotos...
      </div>
    );
  }

  if (avisame && selfieFile) {
    return (
      <HiddenAlbumAvisame
        albumId={albumId}
        selfie={selfieFile}
        procesando={avisame.procesando}
        variasPersonas={permitirSubirFoto}
        accentColor={accentColor}
        onVerAlbum={avisame.puedeVerAlbum ? irALasFotos : undefined}
        borrarSelfie={
          verifiedWithStoredSelfie
            ? { onBorrar: handleDeleteSelfie, borrando: deletingSelfie, mensaje: deletionMessage }
            : undefined
        }
      />
    );
  }

  if (verifiedWithStoredSelfie) {
    const expiresLabel = verifiedWithStoredSelfie.expiresAt
      ? new Intl.DateTimeFormat("es-AR", {
          timeZone: "America/Argentina/Buenos_Aires",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(new Date(verifiedWithStoredSelfie.expiresAt))
      : null;
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8">
        <div className="w-full min-w-0 max-w-xl border-2 border-slate-200 bg-white rounded-2xl p-6 shadow-sm text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-800">¡Listo! Ya podés ver tus fotos</h2>
          {computadoraAvisada ? <AvisoComputadora /> : null}
          <p className="text-sm text-slate-600">
            Este álbum guarda la selfie por un tiempo limitado
            {expiresLabel ? <> (se borra sola el <strong>{expiresLabel}</strong>)</> : null}. Si preferís, podés borrarla
            ahora.
          </p>
          {deletionMessage ? (
            <p className="text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2">{deletionMessage}</p>
          ) : (
            <Button type="button" variant="secondary" className="w-full" onClick={handleDeleteSelfie} disabled={deletingSelfie}>
              {deletingSelfie ? "Borrando..." : "Borrar mi selfie ahora"}
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            className="w-full"
            onClick={irALasFotos}
            style={accentColor ? { backgroundColor: accentColor } : undefined}
          >
            Ver mis fotos
          </Button>
        </div>
      </div>
    );
  }

  if (computadoraAvisada) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8">
        <div className="w-full min-w-0 max-w-xl border-2 border-slate-200 bg-white rounded-2xl p-6 shadow-sm text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-800">¡Listo! Te encontramos</h2>
          <AvisoComputadora />
          <Button
            type="button"
            variant="primary"
            className="w-full"
            onClick={irALasFotos}
            style={accentColor ? { backgroundColor: accentColor } : undefined}
          >
            Ver mis fotos en el celular
          </Button>
        </div>
      </div>
    );
  }

  // Móvil: mensaje + un solo botón de reconocimiento facial
  if (isMobile) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8">
        <div className="w-full min-w-0 max-w-4xl border-2 border-slate-200 bg-white rounded-2xl p-6 shadow-sm">
          <div className="flex justify-center mb-4">
            <div
              className="w-16 h-16 rounded-full flex items-center justify-center"
              style={{ backgroundColor: `${accentColor}18` }}
            >
              <span className="text-3xl">🔒</span>
            </div>
          </div>
          <h2 className="text-lg font-semibold text-slate-800 text-center mb-3">
            {titulo}
          </h2>
          <div className="text-sm text-slate-600 text-center space-y-2 mb-6 px-1">
            <p>
              En esta galería <strong>nadie puede ver todas las fotos</strong>. Solo vos vas a ver <strong>tus propias fotos</strong> después de verificar tu identidad.
            </p>
            <p>
              El reconocimiento facial compara tu selfie con las fotos del evento y te muestra solo las que coinciden con tu rostro.
            </p>
            {permitirSubirFoto ? (
              <p>
                <strong>¿Son varios?</strong> Sáquense la selfie juntos, hasta {MAX_PERSONAS_POR_FOTO} personas: vas a ver
                las fotos donde aparezca cualquiera, solos o juntos.
              </p>
            ) : null}
          </div>

          {qrDeLaComputadora ? (
            <p className="text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2 text-center mb-4">
              💻 Llegaste escaneando el código de una computadora: cuando te reconozcamos, tus fotos se van a abrir
              también en esa pantalla.
            </p>
          ) : null}

          <form onSubmit={handleSelfieSubmit} className="space-y-4">
            <BiometricConsentCheckbox
              checked={consentAccepted}
              onChange={(v) => {
                setConsentAccepted(v);
                if (v) setError(null);
              }}
              disabled={submitting}
              variasPersonas={permitirSubirFoto}
            />
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              capture="user"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && f.type.startsWith("image/")) setSelfieFile(f);
              }}
            />
            {permitirSubirFoto ? (
              <input
                ref={fotoGuardadaRef}
                type="file"
                accept="image/*"
                className="hidden"
                data-testid="foto-guardada-input"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  // Vaciar el campo permite volver a elegir la misma foto después de quitarla.
                  e.target.value = "";
                  if (!f || !f.type.startsWith("image/")) return;
                  setError(null);
                  setSelfieFile(await achicarSelfie(f));
                }}
              />
            ) : null}
            {selfiePreview ? (
              <div className="space-y-3">
                <div className="relative rounded-xl overflow-hidden bg-slate-200 aspect-square max-h-44">
                  <img
                    src={selfiePreview}
                    alt="Tu selfie"
                    className={`w-full h-full ${permitirSubirFoto ? "object-contain" : "object-cover"}`}
                  />
                  <button
                    type="button"
                    onClick={() => setSelfieFile(null)}
                    className="absolute top-2 right-2 bg-red-500 text-white rounded-full w-8 h-8 flex items-center justify-center text-sm"
                  >
                    ×
                  </button>
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={submitting || !consentAccepted}
                  style={accentColor ? { backgroundColor: accentColor } : undefined}
                >
                  {submitting ? "Verificando..." : "Ver mis fotos"}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="primary"
                className="w-full py-4 text-base font-semibold"
                disabled={!consentAccepted}
                onClick={() => {
                  if (!consentAccepted) {
                    setError(BIOMETRIC_CONSENT_REQUIRED_MESSAGE);
                    return;
                  }
                  inputRef.current?.click();
                }}
                style={accentColor ? { backgroundColor: accentColor } : undefined}
              >
                Reconocimiento facial para ver mis fotos
              </Button>
            )}
            {permitirSubirFoto && !selfiePreview ? (
              <div className="space-y-2 text-center">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full py-4 text-base font-semibold"
                  disabled={!consentAccepted}
                  onClick={() => fotoGuardadaRef.current?.click()}
                >
                  Subir una foto guardada
                </Button>
                <p className="text-xs text-slate-500">
                  Pueden verse hasta {MAX_PERSONAS_POR_FOTO} personas, de frente. Usá una foto tuya o de tu familia.
                </p>
              </div>
            ) : null}

            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 text-center">{error}</p>
            )}
          </form>
        </div>
      </div>
    );
  }

  // Desktop: mismo mensaje + QR como única opción (un solo “botón” conceptual)
  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8">
      <div className="w-full min-w-0 max-w-4xl border-2 border-slate-200 bg-white rounded-2xl p-6 shadow-sm text-center">
        <div className="flex justify-center mb-4">
          <div
            className="w-16 h-16 rounded-full flex items-center justify-center"
            style={{ backgroundColor: `${accentColor}18` }}
          >
            <span className="text-3xl">🔒</span>
          </div>
        </div>
        <h2 className="text-lg font-semibold text-slate-800 mb-3">
          {titulo}
        </h2>
        <div className="text-sm text-slate-600 text-center space-y-2 mb-6 px-1">
          <p>
            En esta galería <strong>nadie puede ver todas las fotos</strong>. Solo vos vas a ver <strong>tus propias fotos</strong> después de verificar tu identidad con reconocimiento facial.
          </p>
          <p>
            En la computadora no podés sacarte la selfie. <strong>Escaneá el código con tu celular</strong>, hacé el
            reconocimiento facial ahí y <strong>tus fotos se van a abrir solas en esta pantalla</strong> (y también en
            el celular).
          </p>
        </div>

        {qrVencido ? (
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-slate-600">El código venció. Generá uno nuevo para escanearlo.</p>
            <Button
              type="button"
              variant="primary"
              onClick={() => setQrSessionId(generateQrSessionId())}
              style={accentColor ? { backgroundColor: accentColor } : undefined}
            >
              Generar un código nuevo
            </Button>
          </div>
        ) : qrDataUrl ? (
          <div className="flex flex-col items-center gap-3">
            <img
              src={qrDataUrl}
              alt="QR para abrir en celular"
              className="w-56 h-56 rounded-xl border-2 border-slate-200 shadow-md"
            />
            <p className="text-xs text-slate-500">
              Escaneá con la cámara del celular → se abre la galería → aceptá el consentimiento y tocá «Reconocimiento facial para ver mis fotos»
            </p>
            <p className="text-xs font-medium text-slate-600 flex items-center gap-2" aria-live="polite">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Esperando el reconocimiento desde el celular…
            </p>
            <p className="text-xs text-slate-500 max-w-md">
              En el celular te vamos a pedir que aceptes que tu selfie se use sólo para buscar tus fotos en este álbum,
              según el{" "}
              <a href="/consentimiento-biometrico" target="_blank" rel="noopener noreferrer" className="underline">
                Consentimiento biométrico
              </a>{" "}
              y la{" "}
              <a href="/privacidad/escuelas" target="_blank" rel="noopener noreferrer" className="underline">
                Política de privacidad escolar
              </a>
              .
            </p>
          </div>
        ) : (
          <div className="w-56 h-56 mx-auto bg-slate-200 rounded-xl animate-pulse" />
        )}
      </div>
    </div>
  );
}
