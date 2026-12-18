import { BookOpen, ExternalLink } from "lucide-react";
import { claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import type { verVersion } from "@/lib/registro-docente/biblioteca-servidor";
import { NOMBRE_TIPO_DOCUMENTO, type TipoDocumento } from "@/lib/registro-docente/banco";
import { tituloConTipo } from "@/lib/registro-docente/documento-maqueta";
import {
  NOMBRE_NIVEL,
  validarUrl,
  type MaterialPublicado,
  type NivelEducativo,
  type TpModelo,
} from "@/lib/registro-docente/planificacion";

type Version = NonNullable<Awaited<ReturnType<typeof verVersion>>>;

/** Material tal como se muestra: sin claves de almacenamiento ni datos de quién lo confirmó. */
type MaterialVista =
  | { tipo: "ARCHIVO"; titulo: string; nombreArchivo: string; n: number }
  | { tipo: "ENLACE"; titulo: string; url: string | null }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };

export type VersionVista = {
  titulo: string;
  detalle: string;
  autorNombre: string;
  numero: number;
  publicada: string;
  copias: number;
  descripcion: string | null;
  unidades: {
    titulo: string;
    descripcion: string | null;
    materiales: MaterialVista[];
    cantidadConsignas: number;
    /** «Tipo: título» de cada documento de la unidad. */
    documentos: string[];
    clases: { numero: number; titulo: string; temas: string; tarea: string | null; tpModelo: TpModelo | null; materiales: MaterialVista[] }[];
  }[];
  /** Documentos de toda la planificación. */
  documentosGenerales: string[];
};

function nombreDocumento(d: { tipo: string; titulo: string }): string {
  // Un tipo conocido usa `tituloConTipo` (no repite el tipo si el título ya lo trae); uno
  // desconocido, de una versión vieja, se muestra tal cual.
  if (Object.hasOwn(NOMBRE_TIPO_DOCUMENTO, d.tipo)) return tituloConTipo(d.tipo as TipoDocumento, d.titulo);
  return `${d.tipo}: ${d.titulo}`;
}

export function fechaCorta(d: Date): string {
  return d.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "long", year: "numeric" });
}

export function detalleDe(v: { materia: string; anio: string; nivel: string }): string {
  return [v.materia, v.anio, NOMBRE_NIVEL[v.nivel as NivelEducativo] ?? v.nivel].filter(Boolean).join(" · ");
}

/**
 * Arma lo que se muestra de una versión. Deja afuera a propósito `clave`, `confirmadoPorUserId` y
 * `confirmadoAt` de cada archivo: los archivos se abren por su número de aparición (`n`), que la
 * ruta de «Ver» vuelve a buscar en la versión antes de firmar el enlace (`archivosDeContenido`:
 * por unidad, primero el material de la unidad y después el de sus clases).
 *
 * Las consignas y los documentos se resumen (cantidad y títulos); las versiones viejas no los traen.
 */
export function aVista(v: Version): VersionVista {
  let n = 0;
  let numero = 0;
  const material = (m: MaterialPublicado): MaterialVista => {
    if (m.tipo === "ARCHIVO") return { tipo: "ARCHIVO", titulo: m.titulo, nombreArchivo: m.nombreArchivo, n: ++n };
    if (m.tipo === "ENLACE") return { tipo: "ENLACE", titulo: m.titulo, url: validarUrl(m.url) ? m.url : null };
    return { tipo: "REFERENCIA", titulo: m.titulo, referencia: m.referencia };
  };
  return {
    titulo: v.titulo,
    detalle: detalleDe(v),
    autorNombre: v.autorNombre,
    numero: v.numero,
    publicada: fechaCorta(v.publicadaAt),
    copias: v.copias,
    descripcion: v.descripcion,
    unidades: v.contenido.unidades.map((u) => ({
      titulo: u.titulo,
      descripcion: u.descripcion,
      // Antes que las clases: así sus archivos llevan los primeros números de la unidad.
      materiales: (u.materiales ?? []).map(material),
      cantidadConsignas: (u.consignas ?? []).length,
      documentos: (u.documentos ?? []).map(nombreDocumento),
      clases: u.clases.map((c) => ({
        numero: ++numero,
        titulo: c.titulo,
        temas: c.temas,
        tarea: c.tarea,
        tpModelo: c.tpModelo,
        materiales: c.materiales.map(material),
      })),
    })),
    documentosGenerales: (v.contenido.documentosGenerales ?? []).map(nombreDocumento),
  };
}

/** Contenido completo de una versión, sólo para leer. `baseArchivo` + `/n` abre el archivo n. */
export function ContenidoVersion({ version, baseArchivo }: { version: VersionVista; baseArchivo: string }) {
  if (version.unidades.length === 0) {
    return <Vacio icono={BookOpen} titulo="Esta versión no tiene unidades." texto="Quien la publicó todavía no le cargó contenido." />;
  }
  return (
    <div className="space-y-4">
      {version.documentosGenerales.length ? (
        <Tarjeta titulo="Documentos de toda la planificación" punto="celeste" className="text-[13px]">
          <ListaDocumentos titulos={version.documentosGenerales} />
        </Tarjeta>
      ) : null}
      {version.unidades.map((u, i) => (
        <Tarjeta key={i} titulo={u.titulo} punto={i % 2 ? "celeste" : "verde"}>
          {u.descripcion ? <p className="mb-3 whitespace-pre-line text-[13px] text-[var(--doc-texto-2)]">{u.descripcion}</p> : null}
          {u.materiales.length ? (
            <div className="mb-3 text-[13px]">
              <Bloque titulo="Material de la unidad">
                <ListaMateriales materiales={u.materiales} baseArchivo={baseArchivo} />
              </Bloque>
            </div>
          ) : null}
          {u.cantidadConsignas || u.documentos.length ? (
            <div className="mb-3 space-y-2 text-[13px]">
              {u.cantidadConsignas ? (
                <p>
                  <span className="font-medium">Banco de consignas:</span>{" "}
                  {u.cantidadConsignas === 1 ? "1 consigna" : `${u.cantidadConsignas} consignas`}, con sus respuestas esperadas.
                </p>
              ) : null}
              {u.documentos.length ? (
                <Bloque titulo="Documentos">
                  <ListaDocumentos titulos={u.documentos} />
                </Bloque>
              ) : null}
            </div>
          ) : null}
          {u.clases.length === 0 ? <p className="text-[13px] text-[var(--doc-texto-2)]">Sin clases.</p> : null}
          {u.clases.map((c) => (
            <article key={c.numero} className="space-y-3 border-t border-dashed border-[var(--doc-borde)] py-3 text-[13px] first-of-type:border-t-0 first-of-type:pt-0">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold text-[var(--doc-texto)]">
                <Etiqueta tono="verde" className="shrink-0">
                  Clase {c.numero}
                </Etiqueta>
                <span className="min-w-0 break-words">{c.titulo}</span>
              </h3>
              {c.temas.trim() ? (
                <Bloque titulo="Temas">
                  <p className="whitespace-pre-wrap">{c.temas}</p>
                </Bloque>
              ) : null}
              {c.materiales.length ? (
                <Bloque titulo="Material">
                  <ListaMateriales materiales={c.materiales} baseArchivo={baseArchivo} />
                </Bloque>
              ) : null}
              {c.tarea ? (
                <Bloque titulo="Tarea">
                  <p className="whitespace-pre-wrap">{c.tarea}</p>
                </Bloque>
              ) : null}
              {c.tpModelo ? (
                <Bloque titulo={`TP modelo: ${c.tpModelo.titulo}`}>
                  <ol className="list-decimal space-y-1 pl-5">
                    {c.tpModelo.consignas.map((x, j) => (
                      <li key={j}>
                        {x.texto} <span className="text-[var(--doc-texto-2)]">({x.peso} %)</span>
                      </li>
                    ))}
                  </ol>
                </Bloque>
              ) : null}
            </article>
          ))}
        </Tarjeta>
      ))}
    </div>
  );
}

function ListaMateriales({ materiales, baseArchivo }: { materiales: MaterialVista[]; baseArchivo: string }) {
  return (
    <ul className="space-y-2">
      {materiales.map((m, k) => {
        const href = m.tipo === "ARCHIVO" ? `${baseArchivo}/${m.n}` : m.tipo === "ENLACE" ? m.url : null;
        return (
          <li key={k} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="font-medium">{m.titulo}</span>
              {m.tipo === "REFERENCIA" && m.referencia ? <span className="text-[var(--doc-texto-2)]"> · {m.referencia}</span> : null}
              {m.tipo === "ARCHIVO" && m.nombreArchivo ? <span className="text-[var(--doc-texto-2)]"> · {m.nombreArchivo}</span> : null}
            </span>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={claseBoton("secundario")}>
                <ExternalLink aria-hidden className="size-4 shrink-0" />
                Ver
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ListaDocumentos({ titulos }: { titulos: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {titulos.map((t, k) => (
        <li key={k}>{t}</li>
      ))}
    </ul>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-semibold text-[var(--doc-texto-2)]">{titulo}</h4>
      {children}
    </div>
  );
}
