import Link from "next/link";
import { GrillaDeGaleria } from "@/components/coberturas/galeria/grilla";
import { listarAccesosDeEntrega } from "@/lib/coverages/galeria-acceso-server";
import { rutasDeDescarga } from "@/lib/coverages/galeria-descarga";
import { listGalleryDeliverables } from "@/lib/coverages/repository";
import {
  claveDeAlbum,
  etiquetaDeEstadoDeEntrega,
  vistaDeGaleria,
} from "@/lib/coverages/galeria-vista";
import { vistaDelPanel } from "@/lib/coverages/galeria-panel-vista";
import type { EstadoEntrega, PublicoDeGaleria } from "@/lib/coverages/galeria-permisos";
import { tamanoDeDescarga } from "@/lib/coverages/galeria-tamano";
import { AccesosDeOng } from "./galeria-accesos";
import { SelectorDeTamano } from "./galeria-tamano-selector";

/**
 * Las galerías de una cobertura, dentro de su ficha.
 *
 * **Las 44 entregas de galería que ya existen no se veían en ninguna pantalla.** Estaban
 * guardadas desde la migración de Alboom, con su enlace, y nadie las leía: esta es la primera
 * pantalla que las muestra. Las que todavía no están emparejadas con su álbum de SmugMug
 * aparecen con su enlace tal cual, y lo dicen.
 *
 * Componente de servidor: pide el álbum acá, con el caché corto de `lib/smugmug/album.ts`, y al
 * navegador le baja sólo lo que se dibuja. Las miniaturas, en cambio, las pide el navegador
 * directo al CDN de SmugMug (ver `grilla.tsx`).
 *
 * `publico` lo decide la pantalla, no este componente: en la ficha es `GESTOR` para quien tiene
 * `coverages.coordinate` y `VOLUNTARIO` para quien sólo mira. Los permisos finos los resuelve
 * `permisosDeGaleria` adentro de `vistaDeGaleria`, así que acá no hay ninguna regla escondida.
 */
export async function GaleriaPanel({
  coverageId,
  workspaceId,
  publico,
  pagina = 1,
}: {
  coverageId: string;
  workspaceId: string;
  publico: PublicoDeGaleria;
  /** Qué página de la grilla mostrar. Viene de `?gp=` en la dirección de la ficha. */
  pagina?: number;
}) {
  const entregas = await listGalleryDeliverables({ workspaceId, coverageId });
  if (entregas.length === 0) return null;

  const vistas = await Promise.all(
    entregas.map(async (entrega) => {
      const deliverable = {
        id: entrega.id,
        status: entrega.status as EstadoEntrega,
        url: entrega.url,
        externalAlbumUri: entrega.externalAlbumUri,
        externalAlbumKey: entrega.externalAlbumKey,
      };
      const vista = await vistaDeGaleria({ deliverable, publico, pagina });

      // Los accesos se leen sólo para quien los administra: al voluntario no se le traen ni a
      // medias los datos de contacto de la organización.
      const accesos = vista.permisos.administrar
        ? await listarAccesosDeEntrega({ workspaceId, deliverableId: entrega.id })
        : [];

      return {
        entrega,
        vista,
        emparejada: claveDeAlbum(deliverable) !== null,
        panel: vistaDelPanel({
          estado: entrega.status as EstadoEntrega,
          publico,
          accesos,
          // Emparejada es «tiene álbum», no «el álbum se pudo leer»: el álbum que falla ya se
          // explica arriba con el motivo exacto, y decir además que falta emparejarlo mentiría.
          emparejada: claveDeAlbum(deliverable) !== null,
          albumPermiteDescargas: vista.permisos.descargarTodo,
        }),
      };
    }),
  );

  return (
    <section className="fo-card space-y-5 p-5">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">
          {vistas.length === 1 ? "La galería" : "Las galerías"}
        </h2>
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
          Las fotos que se le entregan a la organización. Se ven acá adentro: ni los voluntarios
          ni la organización necesitan una cuenta de SmugMug.
        </p>
      </div>

      {vistas.map(({ entrega, vista, panel, emparejada }) => (
        <div key={entrega.id} className="space-y-3 border-t border-[var(--fo-border)] pt-4 first:border-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {vista.titulo ?? "Galería de la cobertura"}
            </h3>
            <span className="text-xs text-[var(--fo-muted)]">
              {etiquetaDeEstadoDeEntrega(entrega.status as EstadoEntrega)}
              {entrega.responsible
                ? ` · ${entrega.responsible.firstName} ${entrega.responsible.lastName}`.trimEnd()
                : ""}
            </span>
          </div>

          {vista.texto ? (
            <p className="text-sm leading-relaxed text-[var(--fo-muted)]">{vista.texto}</p>
          ) : null}

          {vista.tipo === "SOLO_ENLACE" && vista.url ? (
            <a
              href={vista.url}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-sm underline"
            >
              Abrir la galería guardada
            </a>
          ) : null}

          {/* Emparejar es lo que hace que las fotos se vean acá adentro en vez de en otra
              pestaña. Sólo se le ofrece a quien coordina: es una decisión, no una consulta. */}
          {!emparejada && vista.permisos.administrar ? (
            <Link
              href={`/coberturas/c/${encodeURIComponent(coverageId)}/emparejar/${encodeURIComponent(entrega.id)}`}
              className="fo-btn fo-btn-secondary inline-flex text-sm"
            >
              Emparejar con su álbum de SmugMug
            </Link>
          ) : null}

          {vista.permisos.elegirTamano ? (
            <SelectorDeTamano
              deliverableId={entrega.id}
              coverageId={coverageId}
              tamanoActual={tamanoDeDescarga(entrega.downloadSize)}
            />
          ) : null}

          {vista.tipo === "GRILLA" && vista.pagina ? (
            <>
              <GrillaDeGaleria
                fotos={vista.pagina.fotos}
                puedeDescargar={vista.permisos.descargarFoto}
                urlDeDescarga={rutasDeDescarga({
                  deliverableId: entrega.id,
                  fotos: vista.pagina.fotos,
                })}
              />
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--fo-muted)]">
                <span>
                  {vista.pagina.total === 1
                    ? "1 foto"
                    : `${vista.pagina.total.toLocaleString("es-AR")} fotos`}
                  {vista.pagina.total > vista.pagina.porPagina
                    ? ` · página ${vista.pagina.pagina} de ${Math.ceil(vista.pagina.total / vista.pagina.porPagina)}`
                    : ""}
                </span>
                {vista.pagina.pagina > 1 ? (
                  <a href={`?gp=${vista.pagina.pagina - 1}`} className="underline">
                    Anteriores
                  </a>
                ) : null}
                {vista.pagina.pagina * vista.pagina.porPagina < vista.pagina.total ? (
                  <a href={`?gp=${vista.pagina.pagina + 1}`} className="underline">
                    Siguientes
                  </a>
                ) : null}
              </div>
              {vista.urlDescargarTodas ? (
                <div className="space-y-1">
                  <a
                    href={vista.urlDescargarTodas}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-sm underline"
                  >
                    Descargar todas en SmugMug
                  </a>
                  <p className="fo-helper">
                    La descarga completa la prepara SmugMug y la manda por correo: no baja en el
                    momento ni queda registrada acá. La foto suelta sí se baja desde la foto
                    grande, en el tamaño elegido arriba.
                  </p>
                </div>
              ) : null}
            </>
          ) : null}

          {vista.permisos.administrar ? (
            <AccesosDeOng
              deliverableId={entrega.id}
              coverageId={coverageId}
              accesos={panel.accesos}
              puedeDarAcceso={panel.puedeDarAcceso}
              porQueNo={panel.porQueNo}
              aviso={panel.aviso}
            />
          ) : null}
        </div>
      ))}
    </section>
  );
}
