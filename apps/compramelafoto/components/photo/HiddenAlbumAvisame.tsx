"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";

/**
 * Cuando la selfie no encuentra fotos (todavía no se subieron, o se están procesando), en vez
 * de dejar al cliente con las manos vacías le pedimos cómo avisarle. Se usa la misma selfie que
 * acaba de sacarse: el sistema la compara con cada foto nueva y le manda un correo cuando aparece.
 */
export default function HiddenAlbumAvisame({
  albumId,
  selfie,
  procesando,
  variasPersonas = false,
  accentColor,
  onVerAlbum,
  borrarSelfie,
}: {
  albumId: number;
  selfie: File;
  /** true = hay fotos que se están analizando ahora mismo. */
  procesando: boolean;
  /** La foto puede mostrar a varias personas: el aviso sigue sólo a la que se ve más grande. */
  variasPersonas?: boolean;
  accentColor: string;
  /** Si la verificación dio permiso (aunque sin coincidencias), puede entrar igual al álbum. */
  onVerAlbum?: () => void;
  /** Si el álbum guardó la selfie de la verificación, botón para borrarla ya. */
  borrarSelfie?: { onBorrar: () => void; borrando: boolean; mensaje: string | null };
}) {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [terminos, setTerminos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!terminos) {
      setError("Aceptá los términos para que te podamos avisar.");
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const partes = nombre.trim().split(/\s+/);
      const fd = new FormData();
      fd.append("name", partes[0] || "");
      fd.append("lastName", partes.slice(1).join(" "));
      fd.append("email", email.trim());
      fd.append("whatsapp", whatsapp.trim());
      fd.append("selfie", selfie);
      fd.append("termsAccepted", "true");
      // Ya aceptó el consentimiento biométrico para la verificación; esta selfie es la misma.
      fd.append("biometricConsent", "true");
      const res = await fetch(`/api/a/${albumId}/register-interest`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "No pudimos guardar tus datos. Probá de nuevo.");
      setListo(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 py-8">
      <div className="w-full min-w-0 max-w-xl border-2 border-slate-200 bg-white rounded-2xl p-6 shadow-sm space-y-4">
        {listo ? (
          <div className="text-center space-y-3">
            <div className="text-4xl">📬</div>
            <h2 className="text-lg font-semibold text-slate-800">¡Listo! Te vamos a avisar</h2>
            <p className="text-sm text-slate-600">
              Cuando suban tus fotos te llega un correo a <strong>{email.trim()}</strong> con el enlace para verlas. No hace falta que
              vuelvas a sacarte la selfie.
            </p>
          </div>
        ) : (
          <>
            <div className="text-center space-y-2">
              <div className="text-4xl">{procesando ? "⏳" : "📸"}</div>
              <h2 className="text-lg font-semibold text-slate-800">
                {procesando ? "Tus fotos se están preparando" : "Todavía no encontramos tus fotos"}
              </h2>
              <p className="text-sm text-slate-600">
                {procesando
                  ? "Estamos procesando las fotos de hoy. Dejanos tus datos y te avisamos apenas estén."
                  : "Puede que el fotógrafo todavía no las haya subido. Dejanos tus datos y te avisamos por correo cuando aparezcan."}
              </p>
              {variasPersonas ? (
                <p className="text-xs text-slate-500">
                  Si en la foto hay varias personas, el aviso busca sólo a la que se ve más grande.
                </p>
              ) : null}
            </div>
            <form onSubmit={enviar} className="space-y-3">
              <input
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-3 text-base"
                placeholder="Nombre y apellido"
                autoComplete="name"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
              />
              <input
                required
                type="email"
                inputMode="email"
                className="w-full rounded-xl border border-slate-300 px-3 py-3 text-base"
                placeholder="Correo electrónico"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                required
                type="tel"
                inputMode="tel"
                className="w-full rounded-xl border border-slate-300 px-3 py-3 text-base"
                placeholder="WhatsApp"
                autoComplete="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
              />
              <label className="flex items-start gap-3 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={terminos} onChange={(e) => setTerminos(e.target.checked)} />
                <span>
                  Acepto los{" "}
                  <a href="/terminos" target="_blank" rel="noopener noreferrer" className="underline font-medium">
                    Términos y Condiciones
                  </a>{" "}
                  y que guarden mi selfie hasta 90 días para avisarme cuando aparezcan mis fotos.
                </span>
              </label>
              {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 text-center">{error}</p>}
              <Button
                type="submit"
                variant="primary"
                className="w-full py-3"
                disabled={enviando}
                style={accentColor ? { backgroundColor: accentColor } : undefined}
              >
                {enviando ? "Guardando..." : "Avisame cuando estén"}
              </Button>
            </form>
          </>
        )}
        {borrarSelfie && (
          <div className="text-center text-xs text-slate-500">
            {borrarSelfie.mensaje ? (
              borrarSelfie.mensaje
            ) : (
              <button type="button" className="underline" onClick={borrarSelfie.onBorrar} disabled={borrarSelfie.borrando}>
                {borrarSelfie.borrando ? "Borrando..." : "Borrar la selfie de la verificación"}
              </button>
            )}
          </div>
        )}
        {onVerAlbum && (
          <Button type="button" variant="secondary" className="w-full" onClick={onVerAlbum}>
            Ver el álbum igual
          </Button>
        )}
      </div>
    </div>
  );
}
