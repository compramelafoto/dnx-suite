import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { Check, ClipboardPaste, Inbox, QrCode, Save, Send, Users, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Boton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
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
import { AYUDA_CAMPO, CAMPO, CASILLA } from "../../../_componentes/campos";
import { CursoNav } from "../../../_componentes/curso-nav";
import { CodigoQr } from "./codigo-qr";

export const dynamic = "force-dynamic";

const ESTADOS: Record<EstadoCuentaEstudiante, { texto: string; tono: "piedra" | "celeste" | "ambar" | "coral" | "verde" }> = {
  SIN_CORREO: { texto: "Sin correo", tono: "piedra" },
  SIN_INVITAR: { texto: "Sin invitar", tono: "piedra" },
  INVITADO: { texto: "Invitación enviada", tono: "celeste" },
  INVITACION_VENCIDA: { texto: "Venció", tono: "ambar" },
  ENVIO_FALLIDO: { texto: "No se pudo enviar", tono: "coral" },
  VINCULADO: { texto: "Tiene cuenta", tono: "verde" },
};

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";
/** Botón de fila: en el celular sólo el ícono (40 px), el texto queda para el lector de pantalla. */
const TEXTO_DE_FILA = "sr-only sm:not-sr-only";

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
      <Tarjeta titulo="Estudiantes y cuentas">
        <div className="space-y-3 text-[13px] text-[var(--doc-texto)]">
          {estudiantes.length === 0 ? (
            <Vacio icono={Users} titulo="Este curso todavía no tiene estudiantes." texto="Cargá el padrón primero." />
          ) : (
            <form action={guardarCorreosAction} className="space-y-3">
              <input type="hidden" name="cursoId" value={c.id} />
              <input type="hidden" name="volver" value={volver} />
              {/* En el celular se esconden «#» y «Cuenta» (el estado pasa debajo del nombre): sin desplazamiento horizontal. */}
              <div className="overflow-x-auto rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]">
                <table className="w-full">
                  <thead className="bg-[var(--doc-barra)] text-left text-xs text-[var(--doc-texto-2)]">
                    <tr>
                      {puedeEditar ? <th className="w-10 p-2"><span className="sr-only">Elegir</span></th> : null}
                      <th className="hidden p-2 sm:table-cell">#</th>
                      <th className="p-2">Estudiante</th>
                      <th className="p-2">Correo</th>
                      <th className="hidden p-2 sm:table-cell">Cuenta</th>
                      {puedeEditar ? <th className="p-2"><span className="sr-only">Acciones</span></th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {estudiantes.map((e) => (
                      <tr key={e.estudianteId} className="border-t border-[var(--doc-borde)] align-middle">
                        {puedeEditar ? (
                          <td className="p-1 sm:p-2">
                            <label className="flex size-10 items-center justify-center sm:size-auto">
                              <input
                                type="checkbox"
                                name="estudiante"
                                value={e.estudianteId}
                                disabled={e.vinculado || !e.email}
                                aria-label={`Elegir a ${e.apellido} ${e.nombre}`}
                                className={CASILLA}
                              />
                            </label>
                          </td>
                        ) : null}
                        <td className="hidden p-2 text-[var(--doc-texto-2)] sm:table-cell">{e.orden}</td>
                        <td className="break-words p-2">
                          {e.apellido}, {e.nombre}
                          <span className="mt-1 block sm:hidden">
                            <Etiqueta tono={ESTADOS[e.estado].tono}>{ESTADOS[e.estado].texto}</Etiqueta>
                          </span>
                        </td>
                        <td className="p-2">
                          {puedeEditar && !e.vinculado ? (
                            <input
                              type="email"
                              name={`correo:${e.estudianteId}`}
                              defaultValue={e.email ?? ""}
                              maxLength={200}
                              className={`${CAMPO} min-w-0 sm:min-w-56`}
                              aria-label={`Correo de ${e.apellido} ${e.nombre}`}
                            />
                          ) : (
                            <span className="break-all">{e.email ?? "—"}</span>
                          )}
                        </td>
                        <td className="hidden p-2 sm:table-cell">
                          <Etiqueta tono={ESTADOS[e.estado].tono}>{ESTADOS[e.estado].texto}</Etiqueta>
                        </td>
                        {puedeEditar ? (
                          <td className="p-2">
                            {e.estado === "INVITADO" || e.estado === "INVITACION_VENCIDA" || e.estado === "ENVIO_FALLIDO" ? (
                              <div className="flex flex-wrap justify-end gap-1.5 sm:flex-nowrap">
                                <Boton type="submit" form="form-reenviar" name="reenviar" value={e.estudianteId} variante="secundario" icono={Send} title="Reenviar" className="min-w-10 px-2.5 sm:min-w-0 sm:px-3.5">
                                  <span className={TEXTO_DE_FILA}>Reenviar</span>
                                </Boton>
                                {e.estado === "INVITADO" ? (
                                  <Boton type="submit" form="form-anular" name="estudianteId" value={e.estudianteId} variante="secundario" icono={X} title="Anular" className="min-w-10 px-2.5 sm:min-w-0 sm:px-3.5">
                                    <span className={TEXTO_DE_FILA}>Anular</span>
                                  </Boton>
                                ) : null}
                              </div>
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
                  <Boton type="submit" variante="secundario" icono={Save}>
                    Guardar correos
                  </Boton>
                  <Boton type="submit" formAction={invitarAction} formNoValidate variante="primario" icono={Send}>
                    Invitar seleccionados
                  </Boton>
                  <span className={AYUDA_CAMPO}>Hasta {TOPE_TANDA_INVITACIONES} por vez. «Reenviar» manda una invitación nueva y anula la anterior.</span>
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
            <details className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-barra)] px-3 py-2">
              <summary className="flex min-h-10 cursor-pointer items-center gap-2 font-semibold sm:min-h-0">
                <ClipboardPaste aria-hidden className="size-4 shrink-0 text-[var(--doc-texto-2)]" />
                Pegar correos desde una planilla
              </summary>
              <form action={guardarCorreosAction} className="mt-3 space-y-2">
                <input type="hidden" name="cursoId" value={c.id} />
                <input type="hidden" name="volver" value={volver} />
                <p className={AYUDA_CAMPO}>Un estudiante por renglón: «Apellido Nombre», una tabulación y el correo. Los que no se encuentren en el curso se avisan.</p>
                <textarea name="pegado" rows={6} className={`${CAMPO} font-mono`} placeholder={"Gómez Ana Laura\tana@correo.com"} />
                <Boton type="submit" variante="secundario" icono={Check}>
                  Asignar correos
                </Boton>
              </form>
            </details>
          ) : null}
        </div>
      </Tarjeta>

      {/* 2. Código del curso */}
      <Tarjeta titulo="Código del curso" punto="celeste">
        <div className="space-y-3 text-[13px] text-[var(--doc-texto)]">
          <p className={AYUDA_CAMPO}>
            Los estudiantes que lo usan piden unirse al curso. El código solo no da acceso a nada: vos confirmás cada solicitud.
          </p>
          {codigo && qr && urlCodigo ? (
            <CodigoQr codigo={codigo} url={urlCodigo} qr={qr} />
          ) : codigo ? (
            <p className={AVISO}>El código está activo ({codigo}), pero falta configurar la dirección pública de la aplicación para armar el enlace y el QR.</p>
          ) : (
            <p className="text-[var(--doc-texto-2)]">El código está apagado.</p>
          )}
          {puedeEditar ? (
            <form action={codigo ? desactivarCodigoAction : activarCodigoAction}>
              <input type="hidden" name="cursoId" value={c.id} />
              <input type="hidden" name="volver" value={volver} />
              <Boton type="submit" variante={codigo ? "secundario" : "primario"} icono={codigo ? X : QrCode}>
                {codigo ? "Desactivar" : "Activar código"}
              </Boton>
            </form>
          ) : null}
        </div>
      </Tarjeta>

      {/* 3. Solicitudes pendientes */}
      <Tarjeta titulo="Solicitudes pendientes" punto="ambar">
        {solicitudes.length === 0 ? (
          <Vacio icono={Inbox} titulo="No hay solicitudes para resolver." texto="Cuando un estudiante use el código del curso, su pedido aparece acá." />
        ) : (
          <ul className="space-y-3 text-[13px] text-[var(--doc-texto)]">
            {solicitudes.map((s) => {
              const sugerido = preseleccionarEstudiante(s.nombreDeclarado, libres);
              return (
                <li key={s.id} className="rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] p-3">
                  <p className="break-words">
                    <strong>{s.nombreDeclarado}</strong> · {s.email} · {fecha(s.createdAt)}
                  </p>
                  {puedeEditar ? (
                    <form action={confirmarSolicitudAction} className="mt-2 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="cursoId" value={c.id} />
                      <input type="hidden" name="volver" value={volver} />
                      <input type="hidden" name="solicitudId" value={s.id} />
                      <Selector name="estudianteId" required defaultValue={sugerido ?? ""} aria-label={`Estudiante para ${s.nombreDeclarado}`}>
                        <option value="" disabled>
                          Elegí al estudiante…
                        </option>
                        {libres.map((e) => (
                          <option key={e.estudianteId} value={e.estudianteId}>
                            {e.apellido}, {e.nombre}
                          </option>
                        ))}
                      </Selector>
                      <Boton type="submit" variante="primario" icono={Check}>
                        Confirmar
                      </Boton>
                      <Boton type="submit" formAction={rechazarSolicitudAction} formNoValidate variante="secundario" icono={X}>
                        Rechazar
                      </Boton>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
