"use client";

import { useState } from "react";
import type { PlazoParaMostrar } from "@/lib/photo/plazo-de-fotos-servidor";

const fecha = (iso: string) =>
  // El último momento en que se ve: si vence a las 00:00 del 10, se muestra el 9.
  new Date(Date.parse(iso) - 1).toLocaleDateString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
  });

function textoRecargo(recargo: PlazoParaMostrar["recargo"], extensiones: number, una: boolean): string {
  if (recargo.kind === "FIXED_PER_30_DAYS") {
    return `$ ${(recargo.priceArs * extensiones).toLocaleString("es-AR")} a tu compra`;
  }
  return `${extensiones > 1 && !una ? "hasta " : ""}un ${recargo.percent * extensiones} % a ${una ? "esa foto" : "esas fotos"}`;
}

/** Cartel del plazo por foto: cuándo vencen, y cómo recuperar por 30 días las que ya vencieron. */
export default function PlazoDeFotosAviso({
  albumId,
  plazo,
}: {
  albumId: number;
  plazo: PlazoParaMostrar;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function extender() {
    setEnviando(true);
    setError(null);
    try {
      const res = await fetch(`/api/a/${albumId}/extender-fotos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extensiones: plazo.extensionesParaVerTodas }),
      });
      if (!res.ok) throw new Error();
      window.location.reload();
    } catch {
      setError("No pudimos extender el plazo. Probá de nuevo.");
      setEnviando(false);
    }
  }

  const { ocultas, proximoVencimiento, vencenEseDia, conRecargo } = plazo;
  if (!ocultas && !proximoVencimiento && !conRecargo) return null;
  const una = ocultas === 1;

  return (
    <div className="mb-6 flex w-full flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 sm:px-6" role="status">
      {proximoVencimiento ? (
        <p className="m-0 text-base leading-relaxed text-amber-900">
          ⏱ <strong>
            {vencenEseDia === 1 ? "Una de tus fotos está" : `${vencenEseDia} de tus fotos están`} disponible
            {vencenEseDia === 1 ? "" : "s"} hasta el {fecha(proximoVencimiento)}.
          </strong>{" "}
          Cada foto se puede ver y comprar durante {plazo.dias} días desde que se sube.
        </p>
      ) : null}
      {conRecargo > 0 ? (
        <p className="m-0 text-base leading-relaxed text-amber-900">
          Estás viendo {conRecargo === 1 ? "una foto" : `${conRecargo} fotos`} con el plazo extendido. Al comprar
          {conRecargo === 1 ? "la" : "las"} se suma un recargo, que vas a ver antes de pagar.
        </p>
      ) : null}
      {ocultas > 0 ? (
        <>
          <p className="m-0 text-base leading-relaxed text-amber-900">
            <strong>
              {una ? "Hay una foto tuya que ya cumplió" : `Hay ${ocultas} fotos tuyas que ya cumplieron`} el plazo de{" "}
              {plazo.dias} días.
            </strong>{" "}
            Podés extenderlo por 30 días más: si {una ? "la" : "las"} comprás, se suma{" "}
            {textoRecargo(plazo.recargo, plazo.extensionesParaVerTodas, una)}. Extender no te cobra nada ahora.
          </p>
          {/* Color fijo y oscuro: el del álbum puede ser claro y las letras no se leen. */}
          <button
            type="button"
            onClick={extender}
            disabled={enviando}
            className="min-h-12 w-full rounded-full px-6 py-3 text-base font-semibold disabled:opacity-60 sm:w-auto sm:self-start"
            style={{ backgroundColor: "#78350f", color: "#ffffff" }}
          >
            {enviando ? "Extendiendo…" : una ? "Extender 30 días y ver mi foto" : "Extender 30 días y ver mis fotos"}
          </button>
          {error ? <p className="m-0 text-sm text-red-700">{error}</p> : null}
        </>
      ) : null}
    </div>
  );
}
