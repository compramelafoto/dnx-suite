import "server-only";
import { after } from "next/server";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { puedeGestionarAgenda, puedeVerAgenda } from "@/lib/agenda/acceso";
import { anularCita, crearCita, editarCita, type DatosCita } from "@/lib/agenda/citas";
import { inicioDelDia, todoElDia } from "@/lib/agenda/fechas";
import { alCambiarCita } from "@/lib/agenda/google/hook";
import { cargarVistaAgenda, leerDetalleDeCita } from "@/lib/agenda/vista";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { diaYMinuto, fechaLegible, horaLegible, sumarDias } from "@/lib/equipo/fechas";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DA_DE_BAJA, diaExiste, DIRECTO, elegir, enDosPasos, FECHA, HORA, id, instante, normal, PASOS, SOLO_LEE } from "./pasos";

/** Agenda: lo que viene (citas, entregas, tareas, cuotas, consultas, cumpleaños y reservas) y las citas. */

const NO_EXISTE = "No encontré esa cita.";
const citaId = id("El cita_id de proximos_eventos");
const MAX_DIAS = 62;
const MAX_FILAS = 120;
const MINUTO = 60_000;
const CAPAS = { CITAS: "cita", ENTREGAS: "entrega", TAREAS: "tarea", CUOTAS: "cuota", CONSULTAS: "consulta", CUMPLEANOS: "cumpleaños", RESERVAS: "reserva" } as const;

const cuando = (inicio: Date, fin: Date, todoDia: boolean) => {
  const a = diaYMinuto(inicio);
  if (todoDia) return `${fechaLegible(a.fecha)}, todo el día`;
  const b = diaYMinuto(fin);
  return `${fechaYHora(inicio)}${fin.getTime() > inicio.getTime() ? ` a ${b.fecha === a.fecha ? horaLegible(b.minuto) : fechaYHora(fin)}` : ""}`;
};

export function registrarAgenda(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId, userId } = persona;
  if (!puedeVerAgenda(persona)) return;
  /** Como en la pantalla: Google Calendar se entera después de responder. */
  const avisarGoogle = (cita: string) => after(() => alCambiarCita(workspaceId, cita));

  tool("proximos_eventos", {
    title: "Próximos eventos",
    description: `La agenda entre dos días (por omisión, los próximos 14; hasta ${MAX_DIAS}): citas, entregas, tareas, cuotas, consultas, cumpleaños y reservas, según tus permisos.`,
    inputSchema: { desde: FECHA.optional(), hasta: FECHA.optional(), persona: z.string().trim().min(2).max(60).optional().describe("Sólo lo de esa persona, o «yo»"), solo_citas: z.boolean().optional() },
    annotations: SOLO_LEE,
  }, async ({ desde, hasta, persona: de, solo_citas }) => {
    const desdeDia = desde ?? diaYMinuto(ctx.ahora()).fecha;
    if (!diaExiste(desdeDia) || (hasta && !diaExiste(hasta))) return error("Esa fecha no existe.");
    const hastaDia = hasta ?? sumarDias(desdeDia, 14);
    if (hastaDia < desdeDia) return error("La fecha final es anterior a la inicial.");
    if (hastaDia > sumarDias(desdeDia, MAX_DIAS)) return error(`Se pueden ver hasta ${MAX_DIAS} días por vez.`);
    const equipo = await responsablesDe(workspaceId);
    const quien = !de ? null : normal(de) === "yo" ? { ok: true as const, valor: { id: userId } } : elegir(equipo, de, "a la persona");
    if (quien && !quien.ok) return error(quien.error);
    const v = await cargarVistaAgenda(persona, { rango: { vista: "semana", desdeDia, hastaDia, desde: inicioDelDia(desdeDia), hasta: inicioDelDia(sumarDias(hastaDia, 1)) }, ownerUserId: quien?.valor.id ?? null });
    const citas = new Map(v.citas.map((c) => [`cita:${c.id}`, c]));
    const eventos = v.eventos.filter((e) => !solo_citas || e.capa === "CITAS").sort((a, b) => a.inicio.localeCompare(b.inicio));
    if (eventos.length === 0) return ok(`No hay nada en la agenda del ${fechaLegible(desdeDia)} al ${fechaLegible(hastaDia)}.`);
    return ok([
      AVISO_AJENO, "", `Del ${fechaLegible(desdeDia)} al ${fechaLegible(hastaDia)}: ${eventos.length}${eventos.length > MAX_FILAS ? `, muestro ${MAX_FILAS}: pedí menos días para ver el resto` : ""}.`,
      ...(v.truncadas.length > 0 ? [`Hay tanto que no entró todo de: ${v.truncadas.map((c) => CAPAS[c]).join(", ")}.`] : []),
      ...eventos.slice(0, MAX_FILAS).map((e) => {
        const c = citas.get(e.id);
        return [
          `- ${cuando(new Date(e.inicio), new Date(e.fin), e.todoElDia)}`, CAPAS[e.capa], ajeno(e.titulo),
          ...(c ? [c.status === "ANULADA" ? "ANULADA" : c.status === "CONFIRMADA" ? "confirmada" : null, c.clientNombre && ajeno(c.clientNombre), c.location && ajeno(c.location), equipo.find((x) => x.id === c.ownerUserId)?.nombre, `cita_id ${c.id}`] : []),
        ].filter(Boolean).join(" · ");
      }),
    ].join("\n"));
  });

  if (!puedeGestionarAgenda(persona)) return;

  const DATOS = {
    lugar: z.string().trim().max(200).optional(),
    notas: z.string().trim().max(1000).optional(),
    persona: z.string().trim().min(2).max(60).optional().describe("Quién la atiende"),
    tipo: z.string().trim().max(100).optional().describe("Un tipo de cita de opciones_para_cargar"),
    duracion_min: z.number().int().min(5).max(1440).optional().describe("Cuánto dura, en minutos"),
  };
  /** Los datos que se eligen por nombre. */
  async function vinculos(d: { persona?: string; tipo?: string }): Promise<{ ok: true; datos: DatosCita } | { ok: false; error: string }> {
    const datos: DatosCita = {};
    if (d.persona) {
      const e = normal(d.persona) === "yo" ? { ok: true as const, valor: { id: userId } } : elegir(await responsablesDe(workspaceId), d.persona, "a la persona");
      if (!e.ok) return e;
      datos.ownerUserId = e.valor.id;
    }
    if (d.tipo) {
      const tipos = await prisma.fotofficeCitaTipo.findMany({ where: { workspaceId, isActive: true }, select: { id: true, name: true } });
      const e = elegir(tipos.map((t) => ({ id: t.id, nombre: t.name })), d.tipo, "el tipo de cita");
      if (!e.ok) return e;
      datos.typeId = e.valor.id;
    }
    return { ok: true, datos };
  }

  tool("crear_cita", {
    title: "Crear una cita",
    description: "Agenda una cita, sesión o reunión. Sin hora, ocupa todo el día. Si no se dijo cuánto dura, es una hora. Si tiene cliente, FOTOFFICE puede mandarle el recordatorio que el estudio tenga configurado." + DIRECTO,
    inputSchema: {
      titulo: z.string().trim().min(2).max(200), fecha: FECHA, hora: HORA.optional(), ...DATOS,
      cliente_id: id("El cliente_id, si es con un cliente").optional(), consulta_id: id("El consulta_id, si es por una consulta").optional(),
    },
    annotations: CAMBIA,
  }, async (d) => {
    if (!diaExiste(d.fecha)) return error("Esa fecha no existe.");
    if (d.fecha < diaYMinuto(ctx.ahora()).fecha) return error("Esa fecha ya pasó.");
    const v = await vinculos(d);
    if (!v.ok) return error(v.error);
    const inicio = d.hora ? instante(d.fecha, d.hora)! : null;
    const r0 = inicio ? { startAt: inicio, endAt: new Date(inicio.getTime() + (d.duracion_min ?? 60) * MINUTO) } : todoElDia(d.fecha);
    const title = d.titulo.replace(/\s+/g, " ");
    const igual = await prisma.fotofficeCita.findFirst({ where: { workspaceId, title, startAt: r0.startAt, status: { not: "ANULADA" } }, select: { id: true } });
    if (igual) return ok(`Esa cita ya estaba agendada. No cargué otra. cita_id ${igual.id}`);
    const r = await crearCita(persona, {
      title, ...r0, allDay: !inicio, location: d.lugar, notes: d.notas, ownerUserId: userId, clientId: d.cliente_id, consultaLeadId: d.consulta_id, ...v.datos,
    });
    if (!r.ok) return error(`No la agendé: ${r.error}`);
    avisarGoogle(r.id);
    return hecho(`Listo: ${ajeno(title)}, ${cuando(r0.startAt, r0.endAt, !inicio)}. cita_id ${r.id}\n${appUrl()}/agenda?cita=${r.id}`, `Cita «${limpio(title)}», ${cuando(r0.startAt, r0.endAt, !inicio)}`);
  });

  tool("cambiar_cita", {
    title: "Cambiar una cita",
    description: "Cambia el día, la hora, la duración, el lugar u otros datos de una cita; lo que no se indique queda como está." + DIRECTO,
    inputSchema: { cita_id: citaId, titulo: z.string().trim().min(2).max(200).optional(), fecha: FECHA.optional(), hora: HORA.optional(), ...DATOS, estado: z.enum(["AGENDADA", "CONFIRMADA", "REALIZADA"]).optional() },
    annotations: CAMBIA,
  }, async (d) => {
    const c = await leerDetalleDeCita(persona, d.cita_id);
    if (!c) return error(NO_EXISTE);
    if (c.status === "ANULADA") return error("Esa cita está anulada. Creá una nueva.");
    const v = await vinculos(d);
    if (!v.ok) return error(v.error);
    const datos: DatosCita = { ...v.datos };
    if (d.titulo !== undefined) datos.title = d.titulo;
    if (d.lugar !== undefined) datos.location = d.lugar;
    if (d.notas !== undefined) datos.notes = d.notas;
    if (d.estado !== undefined) datos.status = d.estado;
    let [inicio, fin, todoDia] = [new Date(c.startAt), new Date(c.endAt), c.allDay];
    if (d.fecha || d.hora || d.duracion_min) {
      const era = diaYMinuto(inicio);
      const dia = d.fecha ?? era.fecha;
      if (!diaExiste(dia)) return error("Esa fecha no existe.");
      if (todoDia && !d.hora && d.duracion_min) return error("Esa cita es de todo el día: decime también a qué hora empieza.");
      const largo = d.duracion_min ? d.duracion_min * MINUTO : todoDia && d.hora ? 60 * MINUTO : fin.getTime() - inicio.getTime();
      inicio = instante(dia, d.hora ?? horaLegible(era.minuto).padStart(5, "0"))!;
      fin = new Date(inicio.getTime() + largo);
      todoDia = todoDia && !d.hora;
      Object.assign(datos, { startAt: inicio, endAt: fin, allDay: todoDia });
    }
    if (Object.keys(datos).length === 0) return error("Decime qué hay que cambiar de la cita.");
    const r = await editarCita(persona, c.id, datos);
    if (!r.ok) return error(`No la cambié: ${r.error}`);
    avisarGoogle(c.id);
    const titulo = d.titulo ?? c.title;
    return hecho(`Listo: ${ajeno(titulo)} quedó para el ${cuando(inicio, fin, todoDia)}.`, `Cita «${limpio(titulo)}» cambiada: ${cuando(inicio, fin, todoDia)}`);
  });

  tool("anular_cita", {
    title: "Anular una cita",
    description: "Anula una cita. No se borra: queda marcada como anulada. No le avisa al cliente." + PASOS,
    inputSchema: { cita_id: citaId, ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ cita_id, confirmar, codigo }) => {
    const c = await leerDetalleDeCita(persona, cita_id);
    if (!c) return error(NO_EXISTE);
    if (c.status === "ANULADA") return ok("Esa cita ya estaba anulada. No cambié nada.");
    const texto = cuando(new Date(c.startAt), new Date(c.endAt), c.allDay);
    return enDosPasos(ctx, "anular_cita", { confirmar, codigo }, {
      datos: { cita_id }, antes: { estado: c.status, desde: c.startAt, hasta: c.endAt, titulo: c.title },
      resumen: `Anular la cita ${ajeno(c.title)} del ${texto}${c.clientNombre ? ` con ${ajeno(c.clientNombre)}` : ""}.`,
      hacer: async () => {
        const r = await anularCita(persona, c.id);
        if (!r.ok) return error(`No la anulé: ${r.error}`);
        avisarGoogle(c.id);
        return hecho("Listo: quedó anulada.", `Cita «${limpio(c.title)}» del ${texto} anulada`);
      },
    });
  });
}
