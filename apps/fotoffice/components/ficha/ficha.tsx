import "server-only";
import type { ReactNode } from "react";
import { puede, puedeEnContexto } from "@/lib/access/policy";
import { contextoDeFicha, contextoDeLecturaDeNotas, type PersonaPedida } from "@/lib/ficha/acceso";
import { listarAdjuntos } from "@/lib/ficha/adjuntos";
import { adjuntosR2Configurado } from "@/lib/ficha/adjuntos-r2";
import { asegurarCategorias, listarCategorias } from "@/lib/ficha/categorias";
import { etiquetasDePersona } from "@/lib/ficha/etiquetas";
import { armarLinea, serializarPagina } from "@/lib/ficha/linea-de-tiempo";
import { MAX_NOTAS_FIJADAS, listarNotas, puedeModificarNota } from "@/lib/ficha/notas";
import { proveedoresParaWorkspace } from "@/lib/ficha/proveedores";
import { relacionesDePersona } from "@/lib/ficha/relaciones";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { Adjuntos } from "./adjuntos";
import { CajaDeNota } from "./caja-de-nota";
import { EncabezadoFicha, type EncabezadoFichaProps } from "./encabezado-ficha";
import { Etiquetas } from "./etiquetas";
import { LineaDeTiempo } from "./linea-de-tiempo";
import { PersonasRelacionadas } from "./personas-relacionadas";
import type { AdjuntoVista, NotaVista } from "./tipos";

export type EncabezadoDeFicha = Omit<EncabezadoFichaProps, "etiquetas">;

/**
 * La ficha estándar de una persona (cliente o socio). Componente de servidor: la página ya
 * pasó el guarda de su módulo; acá se vuelve a resolver el contexto (sesión, workspace,
 * módulo, `operar`, persona del workspace) ANTES de leer notas, etiquetas, adjuntos o historia.
 *
 * Diseño: una sola columna, limpia. Arriba el nombre con su lápiz y los botones de ícono de
 * contacto; debajo los cuadros del resumen y la historia con sus accesos directos (Notas abre la
 * caja para escribir; Archivos, los adjuntos).
 *
 * - `encabezado`: nombre, tipo, contacto y botones del módulo (las etiquetas las pone la ficha).
 * - `datos` y `lateral`: todo lo que se edita de la persona (datos, contacto, más datos, socio…).
 *   Viven en la ventana del lápiz, junto con las personas relacionadas.
 */
export async function Ficha({
  persona,
  encabezado,
  datos,
  lateral,
  resumen,
  principal,
  edicionAbierta = false,
  detalle,
  accesos,
  seccionar,
}: {
  persona: PersonaPedida;
  encabezado: EncabezadoDeFicha;
  datos?: ReactNode;
  lateral?: ReactNode;
  /** Cuadros de colores debajo del encabezado (consultas, cotizaciones, pedidos, saldos…). */
  resumen?: ReactNode;
  /**
   * Lo más importante de la persona (consultas, cotizaciones, pedidos…), arriba de la historia.
   * Con esto, las notas y el historial pasan debajo, con su título.
   */
  principal?: ReactNode;
  /** La ventana del lápiz se abre sola al entrar (un guardado de datos volvió con error). */
  edicionAbierta?: boolean;
  /** Un elemento (consulta, cotización…) abierto adentro de la ficha, debajo del resumen. */
  detalle?: ReactNode;
  /** Accesos directos propios del módulo en la historia (p. ej. «Información adicional»). */
  accesos?: { clave: string; texto: string; contenido: ReactNode }[];
  /**
   * Una sección por vez: recibe el cuerpo de la ficha (lo principal y las notas e historial) y lo
   * devuelve envuelto, para que los cuadros del resumen lo escondan mientras muestran lo suyo. Con
   * esto, `resumen` y `detalle` los dibuja quien envuelve.
   */
  seccionar?: (cuerpo: ReactNode) => ReactNode;
}) {
  const ctx = await contextoDeFicha(persona);
  // A los componentes de cliente viaja sólo esto: el tipo y el id que ya están en la URL.
  const ref = { tipo: persona.tipo, id: persona.id };
  if (!ctx) {
    // Sin "Gestionar" no hay historia ni acciones. Con "Ver" sí se leen las notas (en main, las
    // Observaciones las veía quien ve la persona), sin poder escribirlas.
    const lectura = await contextoDeLecturaDeNotas(persona);
    const notas = lectura ? await listarNotas(lectura.workspaceId, lectura.persona, { take: 100 }) : [];
    return (
      <div className="space-y-6">
        <EncabezadoFicha
          {...encabezado}
          edicion={datos || lateral ? <ContenidoEdicion>{datos}{lateral}</ContenidoEdicion> : undefined}
          edicionAbierta={edicionAbierta}
        />
        {(() => {
          const cuerpo = (
            <div className="min-w-0 space-y-4">
              {principal}
              {lectura ? (
                <NotasSoloLectura notas={notas} />
              ) : (
                <p className="fo-card p-4 text-sm text-[var(--fo-muted)]">No tenés acceso a la historia de esta ficha.</p>
              )}
            </div>
          );
          return seccionar ? seccionar(cuerpo) : <>{resumen}{detalle}{cuerpo}</>;
        })()}
      </div>
    );
  }

  await asegurarCategorias(ctx.workspaceId, ctx.workspaceSlug);
  const esConfigurador = puede(ctx.role, "configurar");
  const veDinero = puedeEnContexto(ctx, "verDinero");
  // Sólo las fuentes de los módulos encendidos (Caja con `cash`; cuotas y carnets con `members`).
  const proveedores = await proveedoresParaWorkspace(ctx.workspaceId);

  const [categorias, notas, pagina, etiquetas, relaciones, adjuntos, vocabulario] = await Promise.all([
    listarCategorias(ctx.workspaceId),
    // Las fijadas vienen primero; alcanza con unas pocas más que el máximo.
    listarNotas(ctx.workspaceId, ctx.persona, { take: MAX_NOTAS_FIJADAS + 5 }),
    armarLinea({
      proveedores,
      ctx: { workspaceId: ctx.workspaceId, role: ctx.role, acceso: ctx.acceso, modulo: ctx.modulo },
      persona: ctx.persona,
      filtro: null,
      cursor: null,
    }),
    etiquetasDePersona(ctx.workspaceId, ctx.persona),
    relacionesDePersona(ctx.workspaceId, ctx.persona),
    listarAdjuntos(ctx, { conBorrados: esConfigurador }),
    loadPersonVocabulary(ctx.workspaceId),
  ]);

  const fijadas: NotaVista[] = notas
    .filter((n) => n.pinned)
    .map((n) => ({
      id: n.id,
      body: n.body,
      categoryId: n.categoryId,
      categoria: n.category?.name ?? "Observaciones",
      autor: n.authorLabel || null,
      fecha: n.createdAt.toISOString(),
      editada: n.editedAt !== null,
      pinned: true,
      puedeModificar: puedeModificarNota(ctx, n),
    }));

  // Sin la clave del objeto: sólo lo que se muestra.
  const adjuntosVista: AdjuntoVista[] = adjuntos.map((a) => ({
    id: a.id,
    nombre: a.fileName,
    tipo: a.contentType,
    tamano: a.sizeBytes,
    estado: a.status,
    subidoPor: a.uploadedByLabel,
    fecha: a.createdAt.toISOString(),
    restaurableHasta: a.status === "BORRADO" && a.purgeAfter ? a.purgeAfter.toISOString() : null,
  }));

  const cuerpoConHistoria = () => {
    return (
      <div className="min-w-0 space-y-4">
        {principal ? (
          <>
            {principal}
            <h2 className="pt-2 text-lg font-semibold text-[var(--fo-text)]">Notas e historial</h2>
          </>
        ) : null}
        <LineaDeTiempo
          persona={ref}
          inicial={serializarPagina(pagina)}
          fijadas={fijadas}
          categorias={categorias}
          userId={ctx.userId}
          esConfigurador={esConfigurador}
          veDinero={veDinero}
          cajaDeNota={<CajaDeNota persona={ref} categorias={categorias} />}
          accesos={accesos}
          archivos={<Adjuntos persona={ref} adjuntos={adjuntosVista} habilitados={adjuntosR2Configurado()} esConfigurador={esConfigurador} />}
        />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <EncabezadoFicha
        {...encabezado}
        etiquetas={<Etiquetas persona={ref} etiquetas={etiquetas} />}
        edicionAbierta={edicionAbierta}
        edicion={
          <ContenidoEdicion>
            {datos}
            {lateral}
            <PersonasRelacionadas persona={ref} nombre={encabezado.titulo} relaciones={relaciones} palabraSocio={vocabulario.singular} />
          </ContenidoEdicion>
        }
      />
      {seccionar ? seccionar(cuerpoConHistoria()) : (
        <>
          {resumen}
          {detalle}
          {cuerpoConHistoria()}
        </>
      )}
    </div>
  );
}

/** Lo de adentro de la ventana del lápiz: las tarjetas en dos columnas en pantallas anchas. */
function ContenidoEdicion({ children }: { children: ReactNode }) {
  return <div className="columns-1 gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">{children}</div>;
}

const fechaNota = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Las notas de la persona, sólo para leer: sin caja de nota, sin editar, borrar ni fijar. */
function NotasSoloLectura({ notas }: { notas: Awaited<ReturnType<typeof listarNotas>> }) {
  return (
    <section className="fo-card space-y-3 p-4" aria-label="Observaciones">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">Observaciones</h2>
      {notas.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">No hay observaciones.</p>
      ) : (
        <ul className="divide-y divide-[var(--fo-border)]">
          {notas.map((n) => (
            <li key={n.id} className="space-y-1 py-3">
              <p className="text-xs text-[var(--fo-muted)]">
                {n.category?.name ?? "Observaciones"} · {fechaNota.format(n.createdAt)}
                {n.authorLabel ? ` · ${n.authorLabel}` : ""}
                {n.pinned ? " · Fijada" : ""}
              </p>
              <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--fo-text)]">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
