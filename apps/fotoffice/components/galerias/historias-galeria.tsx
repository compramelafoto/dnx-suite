"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { guardarHistoriasGaleria, guardarProveedores, releerCuestionario } from "@/app/(shell)/comunicacion/historias/actions";
import { ETIQUETA_RUBRO, ETIQUETA_TIPO_EVENTO, MAX_NOMBRE_HISTORIA, MAX_PROVEEDORES, TIPOS_EVENTO } from "@/lib/historias/panel";
import type { CajaGaleria } from "@/lib/historias/panel-servidor";
import { RUBROS } from "@/lib/historias/proveedores";

const ERROR_CONEXION = "No pudimos conectar con el servidor. Probá de nuevo.";
const BOTON =
  "inline-flex items-center justify-center gap-1 border border-black bg-white px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-black transition-colors hover:bg-black hover:text-white disabled:cursor-not-allowed disabled:opacity-40";

type Respuesta = { ok: true; mensaje?: string } | { ok: false; error: string };
type Aviso = { ok: boolean; texto: string } | null;

const fechaDia = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

function MostrarAviso({ aviso }: { aviso: Aviso }) {
  if (!aviso) return null;
  return (
    <p role="status" className={`text-sm ${aviso.ok ? "text-green-700" : "text-red-700"}`}>
      {aviso.ok ? "✓ " : ""}
      {aviso.texto}
    </p>
  );
}

function useAccion() {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<Aviso>(null);
  function correr(fn: () => Promise<Respuesta>) {
    setAviso(null);
    iniciar(async () => {
      const r = await fn().catch((): Respuesta => ({ ok: false, error: ERROR_CONEXION }));
      setAviso(r.ok ? { ok: true, texto: r.mensaje ?? "Guardado." } : { ok: false, texto: r.error });
      if (r.ok) router.refresh();
    });
  }
  return { pendiente, aviso, correr };
}

type FilaProveedor = { rubro: string; nombre: string; instagram: string; origen: string };

/**
 * Caja «Historias» en Configuración de una galería de entrega (sólo en los espacios que usan las
 * historias de eventos): si la galería entra, tipo de evento, nombre en la pieza, protagonistas,
 * fecha del festejo (para los saludos) y los proveedores que se etiquetan.
 */
export function HistoriasGaleria({ caja, puedeGestionar }: { caja: CajaGaleria; puedeGestionar: boolean }) {
  const datos = useAccion();
  const tabla = useAccion();
  const [v, setV] = useState({
    historiasActivas: caja.historiasActivas,
    tipoEvento: caja.tipoEvento,
    nombreHistoria: caja.nombreHistoria,
    protagonistas: caja.protagonistas.map((p) => `@${p}`).join(", "),
    fechaFestejo: caja.fechaFestejo ?? "",
    fechaNacimiento: caja.fechaNacimiento ?? "",
    fechaConfirmada: false,
  });
  const [filas, setFilas] = useState<FilaProveedor[]>(
    caja.proveedores.map((p) => ({ rubro: p.rubro, nombre: p.nombre ?? "", instagram: p.instagram ? `@${p.instagram}` : "", origen: p.origen })),
  );
  const bloqueado = !puedeGestionar || datos.pendiente;
  const bloqueadoTabla = !puedeGestionar || tabla.pendiente;
  const esFiestaElegida = v.tipoEvento === "XV" || v.tipoEvento === "BODA";
  const fechaCambiada = v.fechaFestejo !== (caja.fechaFestejo ?? "");

  return (
    <section aria-labelledby="historias-galeria-titulo" className="space-y-5 border border-black p-5">
      <div className="space-y-1">
        <h2 id="historias-galeria-titulo" className="text-[11px] font-semibold uppercase tracking-[0.2em]">
          Historias de Instagram
        </h2>
        <p className="text-sm text-[var(--fo-muted)]">
          Con más de 50 fotos, esta galería entra sola en las historias de @dnxestudio y @dnxfotografia. La cola se revisa en Comunicación → Historias.
        </p>
        <p className="text-xs text-[var(--fo-muted)]">
          Si cambiás protagonistas o proveedores, las historias ya programadas mantienen las etiquetas anteriores: usá REHACER para actualizarlas.
        </p>
      </div>

      <form
        className="space-y-4"
        aria-label="Datos para las historias"
        onSubmit={(e) => {
          e.preventDefault();
          datos.correr(() => guardarHistoriasGaleria(caja.galeriaId, v));
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.historiasActivas} onChange={(e) => setV({ ...v, historiasActivas: e.target.checked })} disabled={bloqueado} />
          <span className="font-medium">Usar en historias</span>
          <span className="text-xs text-[var(--fo-muted)]">(apagado: no sale ninguna historia ni saludo de esta galería)</span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor="h-tipo">Tipo de evento</label>
            <select id="h-tipo" className="fo-input" value={v.tipoEvento} onChange={(e) => setV({ ...v, tipoEvento: e.target.value })} disabled={bloqueado}>
              {TIPOS_EVENTO.map((t) => (
                <option key={t} value={t}>
                  {ETIQUETA_TIPO_EVENTO[t]}
                </option>
              ))}
            </select>
            {caja.tipoAdivinado ? <p className="text-xs text-[var(--fo-muted)]">Lo adivinamos por el nombre de la galería: corregilo si no es.</p> : null}
          </div>
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor="h-nombre">Nombre en la historia</label>
            <input
              id="h-nombre"
              className="fo-input"
              maxLength={MAX_NOMBRE_HISTORIA}
              value={v.nombreHistoria}
              placeholder={caja.nombreAutomatico ?? "Sin nombre"}
              onChange={(e) => setV({ ...v, nombreHistoria: e.target.value })}
              disabled={bloqueado}
            />
            <p className="text-xs text-[var(--fo-muted)]">
              Vacío = automático: {caja.nombreAutomatico ? <span className="font-medium">«{caja.nombreAutomatico}»</span> : "la historia sale sin nombre"}. Nunca
              pongas apellidos.
            </p>
          </div>
        </div>

        <div className="fo-field-stack">
          <label className="fo-label" htmlFor="h-protagonistas">Protagonistas (cuentas de Instagram)</label>
          <input
            id="h-protagonistas"
            className="fo-input"
            value={v.protagonistas}
            placeholder="@quinceañera o @novia, @novio"
            onChange={(e) => setV({ ...v, protagonistas: e.target.value })}
            disabled={bloqueado}
          />
          <p className="text-xs text-[var(--fo-muted)]">
            Separadas por comas. Se etiquetan en todas las historias de la galería y en los saludos. Si lo dejás vacío, se completa con el cuestionario del cliente.
          </p>
        </div>

        {esFiestaElegida ? (
          <div className="space-y-2 border-t border-black/15 pt-4">
            <div className="fo-field-stack max-w-xs">
              <label className="fo-label" htmlFor="h-fecha">{v.tipoEvento === "XV" ? "Fecha de la fiesta" : "Fecha de la boda"}</label>
              <input id="h-fecha" type="date" className="fo-input" value={v.fechaFestejo} onChange={(e) => setV({ ...v, fechaFestejo: e.target.value })} disabled={bloqueado} />
            </div>
            {v.tipoEvento === "XV" ? (
              <div className="fo-field-stack max-w-xs">
                <label className="fo-label" htmlFor="h-nacimiento">Fecha de nacimiento</label>
                <input
                  id="h-nacimiento"
                  type="date"
                  className="fo-input"
                  value={v.fechaNacimiento}
                  onChange={(e) => setV({ ...v, fechaNacimiento: e.target.value })}
                  disabled={bloqueado}
                />
                <p className="text-xs text-[var(--fo-muted)]">
                  Con la fecha de nacimiento, el saludo sale el día del cumpleaños. Sin ella, sale el día de la fiesta. Se completa sola con el cuestionario.
                </p>
              </div>
            ) : null}
            <p className="text-xs text-[var(--fo-muted)]">
              {fechaCambiada
                ? v.fechaFestejo
                  ? "Al guardar queda como fecha puesta a mano: la lectura de las fotos ya no la cambia."
                  : "Al guardar la fecha se borra y se vuelve a leer de las fotos en la preparación de la mañana."
                : caja.origenFecha === "FOTOS"
                  ? "Salió de la hora de cámara de las fotos."
                  : caja.origenFecha === "MANUAL"
                    ? "Puesta a mano."
                    : "Todavía sin fecha: se lee de las fotos en la preparación de la mañana. También la podés poner a mano."}
              {!fechaCambiada && caja.origenFecha === "FOTOS" && v.tipoEvento === "XV" && caja.pasoMedianoche && caja.fechaEvento
                ? ` La fiesta (${fechaDia(caja.fechaEvento)}) pasó la medianoche: el cumpleaños se cuenta desde el día siguiente.`
                : ""}{" "}
              {v.tipoEvento === "XV" && v.fechaNacimiento
                ? "Cada año, el día del cumpleaños a las 00:00, sale un saludo en @dnxfotografia."
                : "Cada año, ese día a las 00:00, sale un saludo en @dnxfotografia."}
            </p>
            {caja.revisar && !fechaCambiada ? (
              <div className="space-y-2 border border-red-700 p-3 text-sm text-red-800">
                <p>
                  <span className="font-semibold uppercase tracking-[0.15em]">Revisar:</span> las fotos tienen fechas raras (más de 2 días entre sí o de otro año). Mientras
                  no la confirmes o la corrijas, no sale ningún saludo.
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={v.fechaConfirmada} onChange={(e) => setV({ ...v, fechaConfirmada: e.target.checked })} disabled={bloqueado} />
                  La fecha está bien
                </label>
              </div>
            ) : null}
            {!caja.esFiesta && caja.tipoEvento === v.tipoEvento ? (
              <p className="text-xs text-[var(--fo-muted)]">Por el nombre parece una sesión, previa o book: esas no tienen saludo.</p>
            ) : null}
          </div>
        ) : null}

        {puedeGestionar ? (
          <button type="submit" className={BOTON} disabled={bloqueado}>
            Guardar
          </button>
        ) : null}
        <MostrarAviso aviso={datos.aviso} />
      </form>

      <div className="space-y-3 border-t border-black pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em]">Proveedores</h3>
          {puedeGestionar ? (
            <button type="button" className={BOTON} disabled={bloqueadoTabla} onClick={() => tabla.correr(() => releerCuestionario(caja.galeriaId))}>
              Releer del cuestionario
            </button>
          ) : null}
        </div>
        <p className="text-xs text-[var(--fo-muted)]">
          Se etiquetan en las historias del evento (no en los saludos). «Releer del cuestionario» suma lo que contestó el cliente en los rubros que no tenés cargados; lo
          que guardás acá no se pisa.
        </p>
        {filas.length === 0 ? <p className="text-sm text-[var(--fo-muted)]">Sin proveedores cargados.</p> : null}
        {filas.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-black text-left text-[11px] uppercase tracking-[0.15em]">
                  <th className="py-2 pr-2 font-medium">Rubro</th>
                  <th className="py-2 pr-2 font-medium">Nombre</th>
                  <th className="py-2 pr-2 font-medium">@cuenta</th>
                  <th className="py-2 font-medium">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={i} className="border-b border-black/10 align-top">
                    <td className="py-1.5 pr-2">
                      <select
                        aria-label="Rubro"
                        className="fo-input"
                        value={f.rubro}
                        onChange={(e) => setFilas(filas.map((x, j) => (j === i ? { ...x, rubro: e.target.value } : x)))}
                        disabled={bloqueadoTabla}
                      >
                        {/* Un rubro de un cuestionario propio (fuera de la lista) se muestra y se guarda tal cual. */}
                        {RUBROS.includes(f.rubro) ? null : <option value={f.rubro}>{f.rubro}</option>}
                        {RUBROS.map((r) => (
                          <option key={r} value={r}>
                            {ETIQUETA_RUBRO[r] ?? r}
                          </option>
                        ))}
                      </select>
                      {f.origen === "CUESTIONARIO" ? <span className="block text-[10px] uppercase tracking-wider text-[var(--fo-muted)]">del cuestionario</span> : null}
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        aria-label="Nombre"
                        className="fo-input"
                        maxLength={120}
                        value={f.nombre}
                        onChange={(e) => setFilas(filas.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                        disabled={bloqueadoTabla}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        aria-label="Cuenta de Instagram"
                        className="fo-input"
                        placeholder="@cuenta"
                        value={f.instagram}
                        onChange={(e) => setFilas(filas.map((x, j) => (j === i ? { ...x, instagram: e.target.value } : x)))}
                        disabled={bloqueadoTabla}
                      />
                    </td>
                    <td className="py-1.5">
                      {puedeGestionar ? (
                        <button type="button" className={BOTON} disabled={bloqueadoTabla} onClick={() => setFilas(filas.filter((_, j) => j !== i))} aria-label="Quitar proveedor">
                          Quitar
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {puedeGestionar ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BOTON}
              disabled={bloqueadoTabla || filas.length >= MAX_PROVEEDORES}
              onClick={() => setFilas([...filas, { rubro: RUBROS[0]!, nombre: "", instagram: "", origen: "MANUAL" }])}
            >
              Agregar proveedor
            </button>
            <button
              type="button"
              className={BOTON}
              disabled={bloqueadoTabla}
              onClick={() =>
                tabla.correr(() => guardarProveedores(caja.galeriaId, filas.map((f) => ({ rubro: f.rubro, nombre: f.nombre, instagram: f.instagram }))))
              }
            >
              Guardar proveedores
            </button>
          </div>
        ) : null}
        <MostrarAviso aviso={tabla.aviso} />
      </div>
    </section>
  );
}
