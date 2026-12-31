import { EnlaceCliente } from "@/components/entidades/enlace-cliente";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { AbrirRondaNueva } from "@/components/galerias/abrir-ronda-nueva";
import { ConfiguracionGaleria } from "@/components/galerias/configuracion-galeria";
import { PestanaClientes } from "@/components/galerias/pestana-clientes";
import { PestanaDiseno } from "@/components/galerias/pestana-diseno";
import { ResumenAlbum } from "@/components/galerias/resumen-album";
import { PestanaDescargas } from "@/components/galerias/pestana-descargas";
import { PestanaFotos } from "@/components/galerias/pestana-fotos";
import { PestanaVenta } from "@/components/galerias/pestana-venta";
import { PestanaVideos } from "@/components/galerias/pestana-videos";
import { puedeEnContexto } from "@/lib/access/policy";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { fechaHoraBA } from "@/lib/ficha/formato";
import { puedeGestionarGalerias } from "@/lib/galerias/acceso";
import { urlDeLecturaFoto, urlDeLecturaMusica } from "@/lib/galerias/almacen";
import { listarClientesDeGaleria } from "@/lib/galerias/clientes";
import { listarDescargasDeGaleria } from "@/lib/galerias/descargas";
import { ETIQUETA_ESTADO_GALERIA, ETIQUETA_MODO_DESCARGA, ETIQUETA_MODO_SELECCION, ETIQUETA_TIPO_GALERIA } from "@/lib/galerias/constantes";
import { claseDeEstadoGaleria } from "@/lib/galerias/estado-vista";
import { listarFotos } from "@/lib/galerias/fotos";
import { cargarFichaGaleria, vistasPorIds } from "@/lib/galerias/galerias";
import { resumenDeAlbum } from "@/lib/galerias/revision-album";
import { cargarHistorial } from "@/lib/galerias/historial";
import { requireGalerias } from "@/lib/galerias/requerir";
import { listarRondas } from "@/lib/galerias/rondas";
import { listarSecciones } from "@/lib/galerias/secciones";
import { listarVideosYoutube } from "@/lib/galerias/videos-youtube";
import { cargarVentaGaleria, puedeVerVentasGalerias, vendidoPorGaleria } from "@/lib/galerias/venta";
import { formatearCentavos } from "@/lib/galerias/precios";
import { PROJECTS_MODULE_KEY } from "@/lib/proyectos/acceso";

export const dynamic = "force-dynamic";

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
function paginaPedida(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

const PESTANAS = [
  { clave: "fotos", etiqueta: "Fotos" },
  // Portada, grilla, foto de portada, secciones y música. El álbum no la tiene.
  { clave: "diseno", etiqueta: "Diseño" },
  // Enlaces de YouTube que el cliente ve en la sección «Videos». El álbum no la tiene.
  { clave: "videos", etiqueta: "Videos" },
  { clave: "clientes", etiqueta: "Clientes" },
  // La entrega no tiene venta: el cliente recibe todo lo que se sube.
  { clave: "venta", etiqueta: "Venta" },
  // Sólo en las entregas: «Preparar descarga» (ZIP en partes de hasta 1 GB).
  { clave: "descargas", etiqueta: "Descargas" },
  { clave: "configuracion", etiqueta: "Configuración" },
  { clave: "historial", etiqueta: "Historial" },
] as const;
type Pestana = (typeof PESTANAS)[number]["clave"];

/**
 * Ficha de una galería, con pestañas por la dirección (`?tab=`): Fotos, Diseño, Videos, Clientes, Venta, Configuración e Historial.
 * Primero la guarda (módulo encendido y "Ver"), después la lectura acotada al workspace de la sesión: una
 * galería de otro workspace o inexistente cae en `notFound()`. Sólo se lee lo de la pestaña abierta (las
 * URLs firmadas de las miniaturas, por ejemplo, sólo se arman en "Fotos"). Con "Gestionar" se sube, ordena,
 * publica y comparte; el servidor lo vuelve a decidir en cada acción.
 */
export default async function FichaGaleriaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx } = await requireGalerias("ver");
  const { id } = await params;
  if (!ID_VALIDO.test(id)) notFound();
  const ficha = await cargarFichaGaleria(ctx, id);
  if (!ficha) notFound();

  const esEntrega = ficha.tipo === "ENTREGA";
  const esAlbum = ficha.tipo === "ALBUM";
  // La entrega y el álbum no tienen venta; la descarga completa es sólo de la entrega.
  const pestanas = PESTANAS.filter(
    (p) => !((esEntrega || esAlbum) && p.clave === "venta") && !(!esEntrega && p.clave === "descargas") && !(esAlbum && (p.clave === "diseno" || p.clave === "videos")),
  ).map((p) =>
    esAlbum && p.clave === "fotos" ? { ...p, etiqueta: "Láminas" } : p,
  );
  const pedida = (await searchParams).tab;
  const pestana: Pestana = pestanas.find((p) => p.clave === (Array.isArray(pedida) ? pedida[0] : pedida))?.clave ?? "fotos";
  const gestiona = puedeGestionarGalerias(ctx);
  const veProyecto = puedeEnContexto(ctx, "ver", PROJECTS_MODULE_KEY);
  const veContactos = puedeEnContexto(ctx, "ver", CLIENTS_MODULE_KEY);

  // Los clientes se leen siempre: el encabezado cuenta cuántos esperan revisión.
  const clientes = await listarClientesDeGaleria(ctx, id);
  const enRevision = clientes.filter((c) => c.estado === "EN_REVISION" && !c.anulado).length;

  const venta = pestana === "venta" ? await cargarVentaGaleria(ctx, id) : null;
  // Lo vendido sólo se lee si quien mira puede ver el dinero.
  const vendido = puedeVerVentasGalerias(ctx) ? ((await vendidoPorGaleria(ctx, [id])).get(id) ?? 0) : null;
  const descargas = pestana === "descargas" ? await listarDescargasDeGaleria(ctx, id) : [];
  // Álbum: se mira una ronda a la vez (por omisión, la abierta); las cerradas son de sólo lectura. Sólo se leen en «Láminas».
  const rondas = esAlbum && pestana === "fotos" ? await listarRondas(ctx, id) : [];
  const rondaPedida = Number((await searchParams).ronda);
  const rondaMirada = esAlbum ? (rondas.find((r) => r.numero === rondaPedida) ?? rondas.find((r) => r.estado === "ABIERTA") ?? rondas[rondas.length - 1] ?? null) : null;
  const fotos = pestana === "fotos" ? await listarFotos(ctx, id, rondaMirada ? { rondaId: rondaMirada.id } : {}) : [];
  // Las secciones (sólo con Gestionar) sirven en «Fotos» para repartir las fotos y en «Diseño» para editarlas.
  const secciones = !esAlbum && (pestana === "fotos" || pestana === "diseno") ? await listarSecciones(ctx, id) : [];
  async function datosDeDiseno() {
    const listas = (await listarFotos(ctx, id, { estado: "LISTA" })).filter((f) => f.mediaType !== "VIDEO").map((f) => ({ id: f.id, thumbUrl: f.thumbUrl }));
    const portadaFotoId = ficha!.coverFotoId && listas.some((f) => f.id === ficha!.coverFotoId) ? ficha!.coverFotoId : null;
    // La misma portada que ve el cliente: la subida aparte, la foto elegida o la primera foto (en su vista grande).
    const fotoDePortada = portadaFotoId ?? listas[0]?.id ?? null;
    const [portadaUrl, musicaUrl] = await Promise.all([
      ficha!.coverUploadKey
        ? urlDeLecturaFoto(ficha!.coverUploadKey).catch(() => null)
        : fotoDePortada
          ? vistasPorIds(ctx, id, [fotoDePortada]).then((v) => v[fotoDePortada] ?? listas.find((f) => f.id === fotoDePortada)?.thumbUrl ?? null)
          : null,
      ficha!.musicKey ? urlDeLecturaMusica(ficha!.musicKey).catch(() => null) : null,
    ]);
    return { fotos: listas, portadaFotoId, portadaUrl, musicaUrl };
  }
  const diseno = pestana === "diseno" ? await datosDeDiseno() : null;
  const videosYoutube = pestana === "videos" ? await listarVideosYoutube(ctx, id) : [];
  const resumenAlbum = esAlbum && pestana === "clientes" ? await resumenDeAlbum(ctx, id) : [];
  const pagina = pestana === "historial" ? paginaPedida((await searchParams).pagina) : 1;
  const historial = pestana === "historial" ? await cargarHistorial(ctx, id, pagina) : { items: [], pagina: 1, hayMas: false };
  const sugerido =
    veContactos && !clientes.some((c) => c.clientId === ficha.contacto.id)
      ? { id: ficha.contacto.id, nombre: ficha.contacto.nombre, email: ficha.contacto.email, telefono: ficha.contacto.telefono }
      : null;

  return (
    <div className="space-y-6">
      <PageHeader entidad="galeria"
        title={ficha.nombre}
        description={
          <>
            {esEntrega ? "Galería de entrega" : esAlbum ? "Prueba de álbum" : "Galería"} N° {ficha.numero} ·{" "}
            <EnlaceCliente clientId={veContactos ? ficha.contacto.id : null}>{ficha.contacto.nombre}</EnlaceCliente>
            {vendido !== null && vendido > 0 ? ` · Vendido ${formatearCentavos(vendido)}` : null}
          </>
        }
        actions={
          <Link href="/galerias" className="fo-btn fo-btn-secondary text-sm">
            Volver a Galerías
          </Link>
        }
      />

      {enRevision > 0 ? (
        <div role="status" className="rounded-lg border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          {esAlbum
            ? enRevision === 1 ? "1 cliente decidió sobre la ronda y está esperando tu revisión." : `${enRevision} clientes decidieron sobre la ronda y están esperando tu revisión.`
            : enRevision === 1 ? "1 cliente envió su selección y está esperando tu revisión." : `${enRevision} clientes enviaron su selección y están esperando tu revisión.`}{" "}
          <Link href="?tab=clientes" className="font-medium underline">
            Ver clientes
          </Link>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.5fr)]">
        <div className="min-w-0 space-y-4 self-start">
          <section aria-labelledby="datos-galeria-titulo" className="fo-card space-y-3 p-4">
            <h2 id="datos-galeria-titulo" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
              Datos
            </h2>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Estado</dt>
                <dd>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${claseDeEstadoGaleria(ficha.estado)}`}>{ETIQUETA_ESTADO_GALERIA[ficha.estado]}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Proyecto</dt>
                <dd>
                  {veProyecto ? (
                    <Link href={`/proyectos/${encodeURIComponent(ficha.proyecto.id)}`} className="text-[var(--fo-text)] hover:underline">
                      N° {ficha.proyecto.numero} · {ficha.proyecto.nombre}
                    </Link>
                  ) : (
                    `N° ${ficha.proyecto.numero} · ${ficha.proyecto.nombre}`
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Contacto del proyecto</dt>
                <dd>
                  {veContactos ? (
                    <Link href={`/clientes/${encodeURIComponent(ficha.contacto.id)}`} className="text-[var(--fo-text)] hover:underline">
                      {ficha.contacto.nombre}
                    </Link>
                  ) : (
                    ficha.contacto.nombre
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Tipo</dt>
                <dd>{ETIQUETA_TIPO_GALERIA[ficha.tipo]}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">{esEntrega ? "Archivos" : esAlbum ? "Láminas de la ronda abierta" : "Fotos"}</dt>
                <dd>
                  {ficha.fotos.listas.toLocaleString("es-AR")} {esEntrega ? (ficha.fotos.listas === 1 ? "listo" : "listos") : ficha.fotos.listas === 1 ? "lista" : "listas"}
                  {esEntrega && ficha.fotos.videos > 0 ? ` (${ficha.fotos.videos} ${ficha.fotos.videos === 1 ? "video" : "videos"})` : ""}
                  {ficha.fotos.pendientes > 0 ? ` · ${ficha.fotos.pendientes} pendientes` : ""}
                  {ficha.fotos.conError > 0 ? ` · ${ficha.fotos.conError} con error` : ""}
                </dd>
              </div>
              {esAlbum ? (
                <>
                  <div>
                    <dt className="text-xs text-[var(--fo-muted)]">Ronda abierta</dt>
                    <dd>
                      {ficha.ronda ? `Ronda ${ficha.ronda.numero}${ficha.ronda.total > 1 ? ` (de ${ficha.ronda.total})` : ""}` : "Ninguna"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--fo-muted)]">Descarga</dt>
                    <dd>{ETIQUETA_MODO_DESCARGA[ficha.downloadMode]}</dd>
                  </div>
                </>
              ) : esEntrega ? (
                <div>
                  <dt className="text-xs text-[var(--fo-muted)]">Descarga</dt>
                  <dd>Original de cada archivo</dd>
                </div>
              ) : (
                <>
                  <div>
                    <dt className="text-xs text-[var(--fo-muted)]">Selección</dt>
                    <dd>
                      {ETIQUETA_MODO_SELECCION[ficha.selectionMode]}
                      {ficha.selectionMode === "CANTIDAD"
                        ? ` (${[ficha.minSelect !== null ? `mín. ${ficha.minSelect}` : null, ficha.maxSelect !== null ? `máx. ${ficha.maxSelect}` : null].filter(Boolean).join(" · ")})`
                        : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--fo-muted)]">Comentarios</dt>
                    <dd>{ficha.allowComments ? "Sí" : "No"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--fo-muted)]">Descarga</dt>
                    <dd>{ETIQUETA_MODO_DESCARGA[ficha.downloadMode]}</dd>
                  </div>
                </>
              )}
              {vendido !== null && !esEntrega && !esAlbum ? (
                <div>
                  <dt className="text-xs text-[var(--fo-muted)]">Vendido</dt>
                  <dd className="tabular-nums">{vendido > 0 ? formatearCentavos(vendido) : "Todavía nada"}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Creada</dt>
                <dd>{fechaHoraBA(ficha.createdAt)}</dd>
              </div>
              {ficha.publishedAt ? (
                <div>
                  <dt className="text-xs text-[var(--fo-muted)]">Publicada</dt>
                  <dd>{fechaHoraBA(ficha.publishedAt)}</dd>
                </div>
              ) : null}
            </dl>
          </section>
        </div>

        <div className="min-w-0 space-y-4">
          <nav aria-label="Secciones de la galería" className="flex flex-wrap gap-1 border-b border-[var(--fo-border)]">
            {pestanas.map((p) => {
              const activa = p.clave === pestana;
              return (
                <Link
                  key={p.clave}
                  href={`/galerias/${encodeURIComponent(ficha.id)}?tab=${p.clave}`}
                  aria-current={activa ? "page" : undefined}
                  className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium ${
                    activa ? "border-[var(--fo-accent,#1d4ed8)] text-[var(--fo-text)]" : "border-transparent text-[var(--fo-muted)] hover:text-[var(--fo-text)]"
                  }`}
                >
                  {p.etiqueta}
                  {p.clave === "clientes" && clientes.length > 0 ? ` (${clientes.length})` : ""}
                </Link>
              );
            })}
          </nav>

          {pestana === "fotos" && esAlbum && rondaMirada ? (
            <section aria-labelledby="rondas-titulo" className="fo-card space-y-3 p-4">
              <h2 id="rondas-titulo" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
                Rondas
              </h2>
              <ul className="flex flex-wrap gap-2" aria-label="Rondas del álbum">
                {rondas.map((r) => {
                  const activa = r.id === rondaMirada.id;
                  return (
                    <li key={r.id}>
                      <Link
                        href={`/galerias/${encodeURIComponent(ficha.id)}?tab=fotos&ronda=${r.numero}`}
                        aria-current={activa ? "true" : undefined}
                        className={`block rounded-lg border px-3 py-1.5 text-sm ${activa ? "border-[var(--fo-accent,#1d4ed8)] font-medium text-[var(--fo-text)]" : "border-[var(--fo-border)] text-[var(--fo-muted)] hover:text-[var(--fo-text)]"}`}
                      >
                        Ronda {r.numero}
                        <span className="ml-1 text-xs">{r.estado === "ABIERTA" ? "· abierta" : "· cerrada"}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-[var(--fo-muted)]">
                Ronda {rondaMirada.numero} · creada el {fechaHoraBA(rondaMirada.creadaEn)}
                {rondaMirada.cerradaEn ? ` · cerrada el ${fechaHoraBA(rondaMirada.cerradaEn)}` : ""} · {rondaMirada.laminas.toLocaleString("es-AR")} {rondaMirada.laminas === 1 ? "lámina" : "láminas"}
                {rondaMirada.aprobados > 0 ? ` · ${rondaMirada.aprobados} ${rondaMirada.aprobados === 1 ? "aprobó" : "aprobaron"}` : ""}
                {rondaMirada.conCambios > 0 ? ` · ${rondaMirada.conCambios} pidió cambios` : ""}
              </p>
              {rondaMirada.nota ? (
                <p className="whitespace-pre-line rounded-lg bg-[var(--fo-surface-muted)] px-3 py-2 text-sm">
                  <span className="block text-xs text-[var(--fo-muted)]">Nota del estudio para esta ronda</span>
                  {rondaMirada.nota}
                </p>
              ) : null}
              {rondaMirada.estado === "CERRADA" ? <p className="text-sm text-[var(--fo-muted)]">Esta ronda está cerrada: se puede mirar, pero no se cambia.</p> : null}
              {gestiona && ficha.estado !== "ARCHIVADA" && rondaMirada.estado === "ABIERTA" ? (
                <AbrirRondaNueva key={rondaMirada.id} galeriaId={ficha.id} numeroActual={rondaMirada.numero} laminasActuales={rondaMirada.laminas} />
              ) : null}
            </section>
          ) : null}

          {pestana === "fotos" ? (
            <PestanaFotos
              key={`${ficha.id}:${rondaMirada?.id ?? ""}`}
              galeriaId={ficha.id}
              fotosIniciales={fotos}
              orderMode={ficha.orderMode}
              coverFotoId={ficha.coverFotoId}
              archivada={ficha.estado === "ARCHIVADA"}
              puedeGestionar={gestiona}
              esEntrega={esEntrega}
              esAlbum={esAlbum}
              soloLectura={esAlbum && rondaMirada?.estado === "CERRADA"}
              secciones={secciones}
            />
          ) : null}

          {pestana === "diseno" && diseno ? (
            <PestanaDiseno
              key={ficha.id}
              galeriaId={ficha.id}
              titulo={ficha.nombre}
              inicial={{
                coverStyle: ficha.coverStyle,
                gridStyle: ficha.gridStyle,
                foco: ficha.coverFocusX !== null && ficha.coverFocusY !== null ? { x: ficha.coverFocusX, y: ficha.coverFocusY } : null,
                portadaUrl: diseno.portadaUrl,
                portadaSubida: !!ficha.coverUploadKey,
                portadaFotoId: diseno.portadaFotoId,
                // El MP3 se guarda con un nombre interno: no se conserva el del archivo original.
                musicaNombre: ficha.musicKey ? "Música cargada (MP3)" : null,
                musicaUrl: diseno.musicaUrl,
              }}
              fotos={diseno.fotos}
              secciones={secciones}
              puedeGestionar={gestiona}
            />
          ) : null}

          {pestana === "videos" ? <PestanaVideos key={ficha.id} galeriaId={ficha.id} videosIniciales={videosYoutube} puedeGestionar={gestiona} /> : null}

          {pestana === "clientes" && esAlbum ? <ResumenAlbum galeriaId={ficha.id} rondas={resumenAlbum} /> : null}

          {pestana === "clientes" ? (
            <PestanaClientes
              galeriaId={ficha.id}
              estadoGaleria={ficha.estado}
              clientes={clientes.map((c) => ({
                id: c.id,
                clientId: c.clientId,
                nombre: c.nombre,
                email: c.email,
                telefono: c.telefono,
                estado: c.estado,
                anulado: c.anulado,
                elegidas: c.elegidas,
                ultimaVez: c.ultimaVez?.toISOString() ?? null,
                enviadoEn: c.enviadoEn?.toISOString() ?? null,
                finalizadoEn: c.finalizadoEn?.toISOString() ?? null,
              }))}
              sugerido={sugerido}
              puedeGestionar={gestiona}
              puedeBuscarContactos={veContactos}
              esEntrega={esEntrega || esAlbum}
              esAlbum={esAlbum}
            />
          ) : null}

          {pestana === "descargas" ? <PestanaDescargas galeriaId={ficha.id} descargas={descargas} puedeGestionar={gestiona} archivosListos={ficha.fotos.listas} /> : null}

          {pestana === "venta" && venta ? (
            <PestanaVenta
              key={`${ficha.id}:${JSON.stringify(venta.formulario)}`}
              galeriaId={ficha.id}
              inicial={venta.formulario}
              rubros={venta.rubros}
              rubroPorOmision={venta.rubroPorOmision}
              puedeGestionar={gestiona}
            />
          ) : null}

          {pestana === "configuracion" ? (
            <ConfiguracionGaleria
              key={`${ficha.id}:${ficha.estado}`}
              galeriaId={ficha.id}
              estado={ficha.estado}
              fotosListas={ficha.fotos.listas}
              puedeGestionar={gestiona}
              esEntrega={esEntrega}
              esAlbum={esAlbum}
              inicial={{
                nombre: ficha.nombre,
                mensaje: ficha.mensaje ?? "",
                selectionMode: ficha.selectionMode,
                minSelect: ficha.minSelect,
                maxSelect: ficha.maxSelect,
                allowComments: ficha.allowComments,
                downloadMode: ficha.downloadMode,
                printAnyPhoto: ficha.printAnyPhoto,
              }}
            />
          ) : null}

          {pestana === "historial" ? (
            <section aria-labelledby="historial-galeria-titulo" className="fo-card space-y-3 p-4">
              <h2 id="historial-galeria-titulo" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
                Historial
              </h2>
              {historial.items.length === 0 ? (
                <p className="text-sm text-[var(--fo-muted)]">Todavía no pasó nada con esta galería.</p>
              ) : (
                <ul className="space-y-4 text-sm">
                  {historial.items.map((e) => (
                    <li key={e.id} className="space-y-0.5">
                      <p className="text-xs text-[var(--fo-muted)]">
                        <time dateTime={e.fecha}>{fechaHoraBA(e.fecha)}</time>
                        {e.actor ? ` · ${e.actor}` : ""}
                      </p>
                      <p className="text-[var(--fo-text)]">
                        {e.etiqueta}
                        {e.cliente ? ` — ${e.cliente}` : ""}
                        {e.detalle ? <span className="text-[var(--fo-muted)]"> ({e.detalle})</span> : null}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {historial.pagina > 1 || historial.hayMas ? (
                <nav aria-label="Páginas del historial" className="flex items-center justify-between gap-2 border-t border-[var(--fo-border)] pt-3 text-sm">
                  {historial.pagina > 1 ? (
                    <Link href={`/galerias/${encodeURIComponent(ficha.id)}?tab=historial&pagina=${historial.pagina - 1}`} className="fo-btn fo-btn-secondary text-sm">
                      Más nuevos
                    </Link>
                  ) : (
                    <span />
                  )}
                  <span className="text-xs text-[var(--fo-muted)]">Página {historial.pagina}</span>
                  {historial.hayMas ? (
                    <Link href={`/galerias/${encodeURIComponent(ficha.id)}?tab=historial&pagina=${historial.pagina + 1}`} className="fo-btn fo-btn-secondary text-sm">
                      Más antiguos
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
