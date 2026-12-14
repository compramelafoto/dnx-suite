import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { PageHeader } from "@/components/page-header";
import { appUrl } from "@/lib/app-url";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { TOPE_TANDA_INVITACIONES, type EstadoCuentaEstudiante } from "@/lib/registro-docente/cuentas";
import { preseleccionarEstudiante } from "@/lib/registro-docente/cuentas-pantalla";
import { cuentasDelCurso, solicitudesPendientes } from "@/lib/registro-docente/cuentas-servidor";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import {
  activarCodigoAction,
  confirmarSolicitudAction,
  desactivarCodigoAction,
  guardarCorreosAction,
  invitarAction,
  rechazarSolicitudAction,
  revocarAction,
} from "../../../cuentas-actions";
import { Avisos } from "../../../_componentes/avisos";
import { CursoNav } from "../../../_componentes/curso-nav";
import { CodigoQr } from "./codigo-qr";

export const dynamic = "force-dynamic";

const ESTADOS: Record<EstadoCuentaEstudiante, string> = {
  SIN_CORREO: "Sin correo",
  SIN_INVITAR: "Sin invitar",
  INVITADO: "Invitación enviada",
  INVITACION_VENCIDA: "Venció",
  ENVIO_FALLIDO: "No se pudo enviar",
  VINCULADO: "Tiene cuenta",
};

const fecha = (d: Date) =>
  d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function CuentasCursoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id } = await params;
  const { error, ok } = await searchParams;
  const c = await obtenerCurso(workspace.id, id);
  if (!c) notFound();
  const [estudiantes, solicitudes] = await Promise.all([
    cuentasDelCurso(workspace.id, c.id),
    solicitudesPendientes(workspace.id, c.id),
  ]);
  const libres = estudiantes.filter((e) => !e.vinculado);
  const volver = `/registro-docente/cursos/${c.id}/cuentas`;

  // El código y el QR sólo se arman si el código está encendido y la dirección pública está configurada.
  const codigo = c.codigoAlta && c.codigoAltaActivo ? c.codigoAlta : null;
  const base = appUrl();
  const urlCodigo = codigo && base ? `${base}/estudiantes/unirme/${codigo}` : null;
  const qr = urlCodigo ? await QRCode.toDataURL(urlCodigo, { margin: 1, width: 360 }) : null;

  return (
    <div className="space-y-6">
      <PageHeader title={c.nombre} description="Cuentas de los estudiantes: correos, invitaciones, código del curso y solicitudes." />
      <CursoNav cursoId={c.id} activa="cuentas" periodos={c.reglas.valores.periodos} />
      <Avisos error={error} ok={ok} />

      {/* 1. Estudiantes y cuentas */}
      <section className="fo-card space-y-3 p-5">
        <h2 className="font-semibold">Estudiantes y cuentas</h2>
        {estudiantes.length === 0 ? (
          <p className="fo-helper">Este curso todavía no tiene estudiantes. Cargá el padrón primero.</p>
        ) : (
          <form action={guardarCorreosAction} className="space-y-3">
            <input type="hidden" name="cursoId" value={c.id} />
            <input type="hidden" name="volver" value={volver} />
            <div className="overflow-auto rounded border border-[var(--fo-border)]">
              <table className="w-full text-sm">
                <thead className="bg-[var(--fo-surface-muted)] text-left">
                  <tr>
                    {puedeEditar ? <th className="p-2"><span className="sr-only">Elegir</span></th> : null}
                    <th className="p-2">#</th>
                    <th className="p-2">Estudiante</th>
                    <th className="p-2">Correo</th>
                    <th className="p-2">Cuenta</th>
                    {puedeEditar ? <th className="p-2"><span className="sr-only">Acciones</span></th> : null}
                  </tr>
                </thead>
                <tbody>
                  {estudiantes.map((e) => (
                    <tr key={e.estudianteId} className="border-t border-[var(--fo-border)]">
                      {puedeEditar ? (
                        <td className="p-2">
                          <input
                            type="checkbox"
                            name="estudiante"
                            value={e.estudianteId}
                            disabled={e.vinculado || !e.email}
                            aria-label={`Elegir a ${e.apellido} ${e.nombre}`}
                          />
                        </td>
                      ) : null}
                      <td className="p-2 text-[var(--fo-muted)]">{e.orden}</td>
                      <td className="p-2">{e.apellido}, {e.nombre}</td>
                      <td className="p-2">
                        {puedeEditar && !e.vinculado ? (
                          <input
                            type="email"
                            name={`correo:${e.estudianteId}`}
                            defaultValue={e.email ?? ""}
                            maxLength={200}
                            className="fo-input w-full min-w-56"
                            aria-label={`Correo de ${e.apellido} ${e.nombre}`}
                          />
                        ) : (
                          e.email ?? "—"
                        )}
                      </td>
                      <td className="p-2">{ESTADOS[e.estado]}</td>
                      {puedeEditar ? (
                        <td className="whitespace-nowrap p-2">
                          {e.estado === "INVITADO" || e.estado === "INVITACION_VENCIDA" || e.estado === "ENVIO_FALLIDO" ? (
                            <>
                              <button form="form-reenviar" name="reenviar" value={e.estudianteId} className="fo-btn fo-btn-ghost">
                                Reenviar
                              </button>
                              {e.estado === "INVITADO" ? (
                                <button form="form-anular" name="estudianteId" value={e.estudianteId} className="fo-btn fo-btn-ghost">
                                  Anular
                                </button>
                              ) : null}
                            </>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {puedeEditar ? (
              <div className="flex flex-wrap items-center gap-2">
                <button className="fo-btn fo-btn-secondary">Guardar correos</button>
                <button formAction={invitarAction} formNoValidate className="fo-btn fo-btn-primary">
                  Invitar seleccionados
                </button>
                <span className="fo-helper">Hasta {TOPE_TANDA_INVITACIONES} por vez. «Reenviar» manda una invitación nueva y anula la anterior.</span>
              </div>
            ) : null}
          </form>
        )}

        {puedeEditar ? (
          <>
            {/* Formularios aparte para «Reenviar» y «Anular» (los botones apuntan con `form=`): así Enter en un correo sólo guarda. */}
            <form id="form-reenviar" action={invitarAction} className="hidden">
              <input type="hidden" name="cursoId" value={c.id} />
              <input type="hidden" name="volver" value={volver} />
            </form>
            <form id="form-anular" action={revocarAction} className="hidden">
              <input type="hidden" name="cursoId" value={c.id} />
              <input type="hidden" name="volver" value={volver} />
            </form>
          </>
        ) : null}

        {puedeEditar && estudiantes.length > 0 ? (
          <details className="rounded border border-[var(--fo-border)] p-3">
            <summary className="cursor-pointer text-sm font-medium">Pegar correos desde una planilla</summary>
            <form action={guardarCorreosAction} className="mt-3 space-y-2">
              <input type="hidden" name="cursoId" value={c.id} />
              <input type="hidden" name="volver" value={volver} />
              <p className="fo-helper">Un estudiante por renglón: «Apellido Nombre», una tabulación y el correo. Los que no se encuentren en el curso se avisan.</p>
              <textarea name="pegado" rows={6} className="fo-input w-full font-mono text-sm" placeholder={"Gómez Ana Laura\tana@correo.com"} />
              <button className="fo-btn fo-btn-secondary">Asignar correos</button>
            </form>
          </details>
        ) : null}
      </section>

      {/* 2. Código del curso */}
      <section className="fo-card space-y-3 p-5">
        <h2 className="font-semibold">Código del curso</h2>
        <p className="fo-helper">
          Los estudiantes que lo usan piden unirse al curso. El código solo no da acceso a nada: vos confirmás cada solicitud.
        </p>
        {codigo && qr && urlCodigo ? (
          <CodigoQr codigo={codigo} url={urlCodigo} qr={qr} />
        ) : codigo ? (
          <p className="fo-alert-warning">El código está activo ({codigo}), pero falta configurar la dirección pública de la aplicación para armar el enlace y el QR.</p>
        ) : (
          <p className="text-sm text-[var(--fo-muted)]">El código está apagado.</p>
        )}
        {puedeEditar ? (
          <form action={codigo ? desactivarCodigoAction : activarCodigoAction}>
            <input type="hidden" name="cursoId" value={c.id} />
            <input type="hidden" name="volver" value={volver} />
            <button className={codigo ? "fo-btn fo-btn-secondary" : "fo-btn fo-btn-primary"}>{codigo ? "Desactivar" : "Activar código"}</button>
          </form>
        ) : null}
      </section>

      {/* 3. Solicitudes pendientes */}
      <section className="fo-card space-y-3 p-5">
        <h2 className="font-semibold">Solicitudes pendientes</h2>
        {solicitudes.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">No hay solicitudes para resolver.</p>
        ) : (
          <ul className="space-y-3">
            {solicitudes.map((s) => {
              const sugerido = preseleccionarEstudiante(s.nombreDeclarado, libres);
              return (
                <li key={s.id} className="rounded border border-[var(--fo-border)] p-3">
                  <p className="text-sm">
                    <strong>{s.nombreDeclarado}</strong> · {s.email} · {fecha(s.createdAt)}
                  </p>
                  {puedeEditar ? (
                    <form action={confirmarSolicitudAction} className="mt-2 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="cursoId" value={c.id} />
                      <input type="hidden" name="volver" value={volver} />
                      <input type="hidden" name="solicitudId" value={s.id} />
                      <select name="estudianteId" required defaultValue={sugerido ?? ""} className="fo-input" aria-label={`Estudiante para ${s.nombreDeclarado}`}>
                        <option value="" disabled>
                          Elegí al estudiante…
                        </option>
                        {libres.map((e) => (
                          <option key={e.estudianteId} value={e.estudianteId}>
                            {e.apellido}, {e.nombre}
                          </option>
                        ))}
                      </select>
                      <button className="fo-btn fo-btn-primary">Confirmar</button>
                      <button formAction={rechazarSolicitudAction} formNoValidate className="fo-btn fo-btn-secondary">
                        Rechazar
                      </button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
