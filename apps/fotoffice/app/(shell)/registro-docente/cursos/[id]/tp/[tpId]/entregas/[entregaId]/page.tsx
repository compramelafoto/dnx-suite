import Link from "next/link";
import { notFound } from "next/navigation";
import { ImageOff, RefreshCw, RotateCcw, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso, reglasDeEstudiante } from "@/lib/registro-docente/servidor";
import { entregaParaCorregir } from "@/lib/registro-docente/tp-servidor";
import { Avisos } from "../../../../../../_componentes/avisos";
import { AYUDA_CAMPO } from "../../../../../../_componentes/campos";
import { ajustesIaDeTp } from "@/lib/registro-docente/tp-ia-vista";
import {
  AVISO_TOPE,
  ordenesConFallaComun,
  preparandoPropuesta,
  propuestaUsable,
  textoCosto,
  topeDetuvoLaCorreccion,
} from "@/lib/registro-docente/tp-ia-pantalla";
import { cancelarReentregaAction, habilitarReentregaAction, volverACorregirAction } from "../../../actions";
import { Correccion, RefrescarCada10s } from "./correccion";
import { FichaFotoDocente } from "./ficha-foto-docente";

export const dynamic = "force-dynamic";
/** «Volver a corregir» corre la corrección después de responder (`after`): necesita el tope entero. */
export const maxDuration = 300;

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function CorregirEntregaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; tpId: string; entregaId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id, tpId, entregaId } = await params;
  const { error, ok } = await searchParams;
  const datos = await entregaParaCorregir(workspace.id, entregaId).catch(() => null);
  if (!datos || datos.tp.id !== tpId || datos.tp.cursoId !== id) notFound();
  const { tp, consignas, entrega, estudiante, fotos, correccion, siguienteId, ia, fallaComun } = datos;

  // El redondeo hace falta para mostrar la nota sugerida en vivo igual que la calcula el servidor.
  const curso = await obtenerCurso(workspace.id, id);
  const est = curso?.estudiantes.find((e) => e.id === estudiante.id);
  if (!curso || !est) notFound();
  const reglas = reglasDeEstudiante(curso, est);

  const ruta = `/registro-docente/cursos/${id}/tp/${tp.id}`;
  const esFoto = tp.tipo === "FOTOGRAFIA";
  const enviada = entrega.estado !== "BORRADOR";

  // Corrección automática. Una propuesta de una entrega anterior no se muestra como actual (R2).
  const propuesta = propuestaUsable(ia);
  // Sólo «preparando» si alguien la va a correr: si no, la pantalla se quedaría esperando para siempre.
  const preparando = preparandoPropuesta(ia, entrega.estado, ia?.tpConIa ?? false);
  const detenida = topeDetuvoLaCorreccion(ia, entrega.estado, ia?.tpConIa ?? false);
  const vieja = ia?.estado === "PROPUESTA" && !ia.vigente;
  const ordenDe = new Map(consignas.map((c) => [c.id, c.orden]));
  const fallas = ordenesConFallaComun(fallaComun, consignas);
  // Sin fila todavía (p. ej. el TP prendió la corrección automática después de la entrega), se
  // ofrece igual si el TP la tiene prendida: «Volver a corregir» crea la fila.
  const tpConIa =
    ia !== null ||
    (puedeEditar && entrega.estado === "ENTREGADA" && Boolean((await ajustesIaDeTp(workspace.id, tp.id))?.corregirConIa));
  const puedeVolverACorregir = puedeEditar && entrega.estado === "ENTREGADA" && tpConIa && !preparando;

  return (
    <div className="space-y-6">
      <Link href={ruta} className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← {tp.titulo}
      </Link>
      <PageHeader
        title={estudiante.nombre}
        description={`${tp.titulo}${entrega.entregadaAt ? ` · entregó el ${fecha(entrega.entregadaAt)}` : ""}${entrega.tarde ? " · tarde" : ""}`}
      />
      <Avisos error={error} ok={ok} />

      {preparando ? (
        <>
          <RefrescarCada10s />
          <p className={AVISO}>Estamos preparando la propuesta, tarda un par de minutos. La página se actualiza sola; mientras tanto podés corregir a mano.</p>
        </>
      ) : null}
      {detenida ? <p className={AVISO}>{AVISO_TOPE}</p> : null}
      {ia?.estado === "ERROR" ? (
        <Avisos error={ia.error ?? "La corrección automática no pudo terminar. Podés volver a intentarlo o corregir a mano."} />
      ) : null}
      {vieja ? <p className={AVISO}>El estudiante cambió la entrega después de esta propuesta: no la usamos. Podés volver a corregir o corregir a mano.</p> : null}
      {fallas.map((n) => (
        <p key={n} className={AVISO}>
          Casi todos tuvieron mal la consigna {n}: revisá si la pregunta está bien escrita.
        </p>
      ))}
      {propuesta?.alertas.length ? (
        <div className={`${AVISO} space-y-1`}>
          <p className="font-semibold">Para revisar antes de aprobar:</p>
          <ul className="list-disc pl-5">
            {propuesta.alertas.map((a, i) => {
              const n = a.consignaId ? ordenDe.get(a.consignaId) : undefined;
              return (
                <li key={i}>
                  {n ? `Consigna ${n} · ` : ""}
                  {esFoto
                    ? a.tipo === "LECTURA"
                      ? "Cuesta ver la foto"
                      : "Para revisar"
                    : a.tipo === "LECTURA"
                      ? "Cuesta leer la letra"
                      : "Puede que no se haya entendido bien la respuesta"}
                  : {a.texto}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {!enviada ? (
        <p className={AVISO}>
          {correccion?.aprobadaAt
            ? "Le habilitaste la reentrega: la está rehaciendo. Cuando la envíe, la corregís de nuevo acá. En la planilla sigue la nota anterior."
            : "Todavía no la envió."}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Fotos: las direcciones firmadas duran 15 minutos; si se vencen, alcanza con recargar. */}
        <section className="space-y-4">
          {fotos.length ? (
            fotos.map((f) => {
              const enlace = (
                <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="block" title="Abrir la foto en otra pestaña">
                  {/* eslint-disable-next-line @next/next/no-img-element -- dirección firmada del almacén privado */}
                  <img src={f.url} alt={`Foto ${f.orden} de la entrega de ${estudiante.nombre}`} className="w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]" />
                  <span className={AYUDA_CAMPO}>Foto {f.orden} · tocá para verla en grande</span>
                </a>
              );
              // En fotografía, cada foto va con su ficha: los datos de toma y el epígrafe.
              return esFoto ? (
                <div key={f.id} className="space-y-2">
                  {enlace}
                  <FichaFotoDocente foto={f} />
                </div>
              ) : (
                enlace
              );
            })
          ) : (
            <Vacio icono={ImageOff} titulo="La entrega no tiene fotos." texto="Cuando el estudiante suba sus fotos, las vas a ver acá." />
          )}
        </section>

        <section className="space-y-4">
          <Correccion
            cursoId={id}
            tpId={tp.id}
            entregaId={entrega.id}
            tipo={tp.tipo}
            version={entrega.version}
            siguienteId={siguienteId}
            estado={entrega.estado}
            puedeEditar={puedeEditar && enviada}
            consignas={consignas}
            correccion={correccion}
            ia={ia}
            reglas={{ notaMinima: reglas.notaMinima, notaMaxima: reglas.notaMaxima, decimales: reglas.decimales, redondeo: reglas.redondeo }}
          />
          {puedeVolverACorregir ? (
            <Tarjeta>
              <form action={volverACorregirAction} className="space-y-2">
                <input type="hidden" name="cursoId" value={id} />
                <input type="hidden" name="tpId" value={tp.id} />
                <input type="hidden" name="entregaId" value={entrega.id} />
                <p className={AYUDA_CAMPO}>Pedí una propuesta (nueva) de la corrección automática. Lo que ya guardaste no se borra.</p>
                <Boton type="submit" variante="secundario" icono={RefreshCw}>
                  Volver a corregir
                </Boton>
              </form>
            </Tarjeta>
          ) : null}
          {puedeEditar && entrega.estado === "APROBADA" ? (
            <Tarjeta>
              <form action={habilitarReentregaAction} className="space-y-2">
                <input type="hidden" name="cursoId" value={id} />
                <input type="hidden" name="tpId" value={tp.id} />
                <input type="hidden" name="entregaId" value={entrega.id} />
                <p className={AYUDA_CAMPO}>Si tiene que rehacer el trabajo, habilitale una nueva entrega. La nota de la planilla queda hasta que vuelvas a aprobar.</p>
                <Boton type="submit" variante="secundario" icono={RotateCcw}>
                  Habilitar reentrega
                </Boton>
              </form>
            </Tarjeta>
          ) : null}
          {puedeEditar && entrega.estado === "BORRADOR" && entrega.reentregaHabilitada && correccion?.aprobadaAt ? (
            <Tarjeta>
              <form action={cancelarReentregaAction} className="space-y-2">
                <input type="hidden" name="cursoId" value={id} />
                <input type="hidden" name="tpId" value={tp.id} />
                <input type="hidden" name="entregaId" value={entrega.id} />
                <p className={AYUDA_CAMPO}>Si ya no hace falta que la rehaga, cancelá la reentrega: vuelve a quedar aprobada con la misma nota.</p>
                <Boton type="submit" variante="secundario" icono={Undo2}>
                  Cancelar reentrega
                </Boton>
              </form>
            </Tarjeta>
          ) : null}
        </section>
      </div>
      {ia?.costoUsd ? <p className="text-xs text-[var(--doc-texto-2)]">Costo estimado de la corrección automática de esta entrega: {textoCosto(ia.costoUsd)}.</p> : null}
    </div>
  );
}
