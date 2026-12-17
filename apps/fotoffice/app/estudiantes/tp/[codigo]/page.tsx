import type { Metadata } from "next";
import Link from "next/link";
import { getAuthUser } from "@/lib/auth";
import { decodificarParametro } from "@/lib/registro-docente/cuentas";
import { formatearNota } from "@/lib/registro-docente/notas";
import { puedeEditarEntrega } from "@/lib/registro-docente/tp";
import { verTp, type VistaTp } from "@/lib/registro-docente/tp-estudiante";
import { entrarAction } from "./actions";
import { limpiarCodigoTp } from "./codigo";
import { SubirFotos } from "./subir-fotos";

export const dynamic = "force-dynamic";
/** Las acciones de la página (entregar) corrigen con `after()`, que puede tardar hasta 5 minutos. */
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "Trabajo práctico",
  robots: { index: false, follow: false },
};

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function Marco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--fo-bg)] text-[var(--fo-text)]">
      <main className="mx-auto max-w-lg space-y-4 px-4 py-8">
        <h1 className="text-xl font-semibold tracking-tight">{titulo}</h1>
        {children}
      </main>
    </div>
  );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <Marco titulo={titulo}>
      <section className="fo-card space-y-4">
        <p className="text-sm">{texto}</p>
        <Link href="/portal/mis-cursos" className="fo-btn fo-btn-secondary w-full py-3 text-base">
          Ir a mis cursos
        </Link>
      </section>
    </Marco>
  );
}

type Ok = Extract<VistaTp, { estado: "OK" }>;

/** Qué le pasa a su entrega, en una frase. */
function estadoDeLaEntrega(entrega: Ok["entrega"]): { texto: string; clase: string } {
  if (!entrega || (entrega.estado === "BORRADOR" && !entrega.entregadaAt)) {
    return { texto: "Todavía no entregaste", clase: "text-[var(--fo-muted)]" };
  }
  if (entrega.estado === "APROBADA") return { texto: "Corregido", clase: "text-[var(--fo-success)]" };
  if (entrega.estado === "BORRADOR") {
    return entrega.reentregaHabilitada
      ? { texto: "Tu docente te pidió que lo vuelvas a entregar", clase: "text-[var(--fo-warning)]" }
      : { texto: "Cambiaste las fotos: falta tocar «Entregar» de nuevo", clase: "text-[var(--fo-warning)]" };
  }
  const cuando = entrega.entregadaAt ? `Entregado el ${fechaHora(entrega.entregadaAt)}` : "Entregado";
  return { texto: entrega.tarde ? `${cuando} — tarde` : cuando, clase: entrega.tarde ? "text-[var(--fo-warning)]" : "text-[var(--fo-success)]" };
}

/**
 * Pantalla del TP para el estudiante (menor de edad, casi siempre desde el celular): ve la
 * consigna, saca o elige fotos de lo que escribió a mano, las ordena y entrega. Cuando la docente
 * aprueba la corrección, ve la nota y la devolución. La cuenta sale de la sesión y el servidor
 * (`verTp`) decide qué puede ver: nada de compañeros, notas privadas ni respuestas esperadas.
 */
export default async function PaginaTpEstudiante({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const limpio = limpiarCodigoTp(decodificarParametro(codigo));
  if (!limpio) return <Aviso titulo="Enlace no disponible" texto="Este enlace no existe o todavía no está publicado." />;

  const user = await getAuthUser();
  if (!user) {
    return (
      <Marco titulo="Entrá para ver tu trabajo práctico">
        <section className="fo-card space-y-4">
          <p className="text-sm">Para ver la consigna y entregar tus fotos, entrá con tu cuenta.</p>
          <form action={entrarAction} className="flex flex-col gap-2">
            <input type="hidden" name="codigo" value={limpio} />
            <button type="submit" name="via" value="google" className="fo-btn fo-btn-primary w-full py-3 text-base">
              Entrar con Google
            </button>
            <button type="submit" name="via" value="login" className="fo-btn fo-btn-secondary w-full py-3 text-base">
              Entrar con mi correo
            </button>
          </form>
        </section>
      </Marco>
    );
  }

  const vista = await verTp(limpio, user.id);
  if (vista.estado === "NO_EXISTE") {
    return <Aviso titulo="Enlace no disponible" texto="Este enlace no existe o todavía no está publicado." />;
  }
  if (vista.estado === "NO_ES_DE_TU_CURSO") {
    return (
      <Aviso
        titulo="Trabajo de otro curso"
        texto="Este trabajo no es de tu curso. Si creés que es un error, avisale a tu docente."
      />
    );
  }

  const { tp, entrega, correccion } = vista;
  const estado = estadoDeLaEntrega(entrega);
  const editable = entrega
    ? puedeEditarEntrega({ estado: entrega.estado, tpCerrado: tp.cerrado })
    : !tp.cerrado;
  const fotos =
    entrega?.fotos.map((f) => ({
      id: f.id,
      url: f.url,
      epigrafe: f.epigrafe,
      datosToma: f.datosToma,
      datosTomaAlumno: f.datosTomaAlumno,
    })) ?? [];

  return (
    <Marco titulo={tp.titulo}>
      <section className="fo-card space-y-3">
        <p className="text-sm text-[var(--fo-muted)]">
          {tp.curso} · {tp.docente}
        </p>
        <p className="text-sm">
          {tp.entregaHasta ? (
            <>
              Fecha de entrega: <strong>{dia(tp.entregaHasta)}</strong>
            </>
          ) : (
            "Sin fecha de entrega"
          )}
        </p>
        <p className={`text-base font-medium ${estado.clase}`}>{estado.texto}</p>
        {tp.cerrado ? (
          <p className="rounded-lg bg-[var(--fo-warning-soft)] p-3 text-sm">
            La docente cerró este trabajo práctico. Ya no se pueden subir fotos ni entregar.
          </p>
        ) : null}
      </section>

      {correccion ? (
        <section className="fo-card space-y-3">
          <h2 className="text-lg font-semibold">Tu corrección</h2>
          <p className="text-base">
            Nota: <strong className="text-2xl">{correccion.notaFinal !== null ? formatearNota(correccion.notaFinal) : "—"}</strong>
          </p>
          {correccion.devolucion ? <p className="whitespace-pre-wrap text-sm">{correccion.devolucion}</p> : null}
          {correccion.porConsigna.length > 0 ? (
            <ol className="space-y-2">
              {correccion.porConsigna.map((c, i) => (
                <li key={i} className="rounded-lg border border-[var(--fo-border)] p-3 text-sm">
                  <p className="font-medium">
                    {i + 1}. {c.texto}
                  </p>
                  <p>Puntaje: {c.puntaje !== null ? formatearNota(c.puntaje) : "—"}</p>
                  {c.comentario ? <p className="whitespace-pre-wrap text-[var(--fo-muted)]">{c.comentario}</p> : null}
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}

      <section className="fo-card space-y-3">
        <h2 className="text-lg font-semibold">Consigna</h2>
        {tp.consignaGeneral ? <p className="whitespace-pre-wrap text-sm">{tp.consignaGeneral}</p> : null}
        {tp.consignas.length > 0 ? (
          <ol className="space-y-2">
            {tp.consignas.map((c, i) => (
              <li key={i} className="text-sm">
                <span className="font-medium">{i + 1}.</span> <span className="whitespace-pre-wrap">{c.texto}</span>{" "}
                <span className="text-[var(--fo-muted)]">({c.peso} %)</span>
              </li>
            ))}
          </ol>
        ) : null}
      </section>

      <SubirFotos
        codigo={tp.codigo}
        tipo={tp.tipo}
        fotos={fotos}
        editable={editable}
        yaEntregada={entrega?.estado === "ENTREGADA"}
      />

      <Link href="/portal/mis-cursos" className="block text-center text-sm text-[var(--fo-muted)] underline">
        Volver a mis cursos
      </Link>
    </Marco>
  );
}
