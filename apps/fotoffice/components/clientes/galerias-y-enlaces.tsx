import Link from "next/link";
import { Desplegable } from "@/components/ficha/desplegable";
import { resumenDeInvitado, type GaleriaResumen } from "@/lib/clients/ficha-360-puro";
import type { EnlaceTrabajo } from "@/lib/clients/ficha-360";
import { CopiarEnlace } from "./copiar-enlace";

/**
 * «Galerías y enlaces» de la ficha del cliente: si entró, cuántas eligió y si la mandó; y los enlaces
 * que ya existen, con «Copiar». Plegado, con el resumen de la primera galería en el título.
 */
export function GaleriasYEnlaces({ galerias, enlaces, puedeCopiar }: { galerias: GaleriaResumen[]; enlaces: EnlaceTrabajo[]; puedeCopiar: boolean }) {
  if (galerias.length === 0 && enlaces.length === 0) return null;
  const primera = galerias[0];
  const detalle = primera?.invitados[0] ? `${primera.nombre}: ${resumenDeInvitado(primera.invitados[0])}` : `${enlaces.length} ${enlaces.length === 1 ? "enlace" : "enlaces"}`;

  return (
    <Desplegable titulo={`Galerías y enlaces (${galerias.length})`} detalle={<span className="hidden sm:inline">{detalle}</span>}>
      {galerias.length > 0 ? (
        <ul className="space-y-3">
          {galerias.map((g) => (
            <li key={`${g.id}-${g.ajena ?? ""}`} className="space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Link href={`/galerias/${encodeURIComponent(g.id)}`} className="font-medium text-[var(--fo-text)] hover:underline">
                  {g.nombre}
                </Link>
                <span className="text-xs text-[var(--fo-muted)]">{g.publicada ? "Publicada" : "Borrador"}</span>
                {g.ajena ? <span className="text-xs text-[var(--fo-muted)]">· Invitado en la galería de {g.ajena}</span> : null}
              </p>
              {g.invitados.length > 0 ? (
                <ul className="space-y-0.5 pl-3 text-[var(--fo-text-secondary)]">
                  {g.invitados.map((i, n) => (
                    <li key={n}>
                      {i.nombre}
                      {i.esTitular ? null : <span className="text-[var(--fo-muted)]"> (invitado)</span>}: {resumenDeInvitado(i)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pl-3 text-[var(--fo-muted)]">Todavía no tiene invitados.</p>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {enlaces.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">Enlaces</h3>
          <ul className="space-y-1.5">
            {enlaces.map((e) => (
              <li key={`${e.tipo}-${e.galeriaClienteId ?? e.proyectoId}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-[var(--fo-text)]">{e.etiqueta}</span>
                {puedeCopiar ? (
                  e.tipo === "GALERIA" && e.galeriaClienteId ? (
                    <CopiarEnlace tipo="GALERIA" galeriaClienteId={e.galeriaClienteId} />
                  ) : (
                    <CopiarEnlace tipo="CARPETA" proyectoId={e.proyectoId} />
                  )
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Desplegable>
  );
}
