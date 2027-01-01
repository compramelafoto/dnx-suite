import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@repo/db";
import { z } from "zod";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { diaYMinuto, fechaLegible, horaLegible, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";
import { cargarMiDia } from "@/lib/mi-dia/datos";
import { resolverTarea } from "@/lib/mi-dia/tareas";
import { cuantasParaAprobar, type ItemMiDia } from "@/lib/mi-dia/vista";
import { esTareaDeAprobacion } from "@/lib/tarjetas/reglas";
import { PREFIJO_RECORDATORIO } from "@/lib/vigia/correr";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, limpio, ok, TOPE, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, DIRECTO, elegir, FECHA, HORA, id, instante, normal, SOLO_LEE } from "./pasos";

/** Tareas y recordatorios. Cada persona maneja los suyos; quien administra, también los del equipo. */

const SOLO_ADMIN = "Sólo quien administra el estudio puede ver o cambiar las tareas de otra persona.";
const COMO = { hecha: "hecha", no_aplica: "marcada «No aplica»", pendiente: "de nuevo pendiente" } as const;

export function registrarTareas(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId, userId, cuentasPropias } = ctx.persona;
  const esAdmin = esDuenoOAdministrador(ctx.persona.role);

  /** Las cuentas de la persona nombrada: las propias si no se nombró a nadie o dijo «yo». */
  async function cuentasDe(nombre: string | undefined): Promise<{ ok: true; ids: number[]; nombre: string | null } | { ok: false; error: string }> {
    if (!nombre || normal(nombre) === "yo") return { ok: true, ids: cuentasPropias, nombre: null };
    if (!esAdmin) return { ok: false, error: SOLO_ADMIN };
    const e = elegir(await responsablesDe(workspaceId), nombre, "a la persona");
    return e.ok ? { ok: true, ids: [e.valor.id], nombre: e.valor.nombre } : e;
  }
  /** Con cuál de las cuentas propias se cargan las tareas: la que usa «Mi día», si es de esta persona. */
  async function cuentaParaCargar(ids: number[]): Promise<number> {
    if (ids.length === 1) return ids[0];
    const a = await prisma.fotofficeMiDiaAjustes.findUnique({ where: { workspaceId }, select: { respaldoUserId: true } });
    return a?.respaldoUserId != null && ids.includes(a.respaldoUserId) ? a.respaldoUserId : userId;
  }

  tool("que_hay_que_hacer", {
    title: "Qué hay que hacer",
    description: "Las tareas y recordatorios pendientes hasta dentro de 7 días: atrasadas, de hoy y de la semana, más lo que espera aprobación. Quien administra puede pedir las de otra persona del equipo.",
    inputSchema: { persona: z.string().trim().min(2).max(60).optional().describe("Nombre de alguien del equipo; sin esto, las propias") },
    annotations: SOLO_LEE,
  }, async ({ persona }) => {
    const q = await cuentasDe(persona);
    if (!q.ok) return error(q.error);
    const ahora = ctx.ahora();
    const dias = await Promise.all(q.ids.map((u) => cargarMiDia({ workspaceId, userId: u, esAdmin: false }, ahora)));
    const hoy = diaYMinuto(ahora).fecha;
    let atrasadas: ItemMiDia[], deHoy: ItemMiDia[], semana: ItemMiDia[];
    if (dias[0].encendido) {
      const junta = (k: "atrasadas" | "hoy" | "semana") => dias.flatMap((d) => d.grupos[k]).sort((a, b) => a.vence.localeCompare(b.vence));
      [atrasadas, deHoy, semana] = [junta("atrasadas"), junta("hoy"), junta("semana")];
    } else {
      // Sin «Mi día», igual se muestran las tareas asignadas.
      const filas = await prisma.fotofficeTask.findMany({
        where: { workspaceId, assigneeUserId: { in: q.ids }, doneAt: null, noAplicaAt: null, dueAt: { not: null, lt: medianocheArgentina(sumarDias(hoy, 8)) } },
        orderBy: { dueAt: "asc" }, take: 200, select: { id: true, title: true, dueAt: true, required: true },
      });
      const items = filas.map((f): ItemMiDia => ({ tipo: "TAREA", id: f.id, titulo: f.title, detalle: null, vence: diaYMinuto(f.dueAt!).fecha, enlace: null, obligatoria: f.required, puedeNoAplica: !f.required }));
      [atrasadas, deHoy, semana] = [items.filter((i) => i.vence < hoy), items.filter((i) => i.vence === hoy), items.filter((i) => i.vence > hoy)];
    }
    const aprobar = cuantasParaAprobar(dias.flatMap((d) => d.paraAprobar));
    if (atrasadas.length + deHoy.length + semana.length + aprobar === 0) return ok(`${q.nombre ?? "No tenés"}${q.nombre ? " no tiene" : ""} nada pendiente hasta dentro de 7 días.`);
    const fila = (i: ItemMiDia) => `- ${fechaLegible(i.vence)} · ${ajeno(i.titulo)}${i.detalle ? ` · ${ajeno(i.detalle)}` : ""}${i.obligatoria ? " · obligatoria" : ""}${i.tipo === "TAREA" ? ` · tarea_id ${i.id}` : " · cuota para cobrar"}`;
    const grupo = (titulo: string, l: ItemMiDia[]) => (l.length === 0 ? [] : ["", `${titulo} (${l.length}${l.length > TOPE ? `, muestro ${TOPE}` : ""}):`, ...l.slice(0, TOPE).map(fila)]);
    return ok([
      AVISO_AJENO, "", q.nombre ? `Pendientes de ${q.nombre}:` : "Tus pendientes:",
      ...grupo("Atrasadas", atrasadas), ...grupo("Para hoy", deHoy), ...grupo("Hasta dentro de 7 días", semana),
      ...(aprobar > 0 ? ["", `Además hay ${aprobar} para aprobar en «Mi día».`] : []),
    ].join("\n"));
  });

  tool("crear_recordatorio", {
    title: "Crear una tarea o recordatorio",
    description: "Agenda algo para hacer o alguien para contactar, con día y hora. Aparece en «Mi día». Si no se dijo hora, es a las 9:00. Quien administra puede dejárselo a otra persona del equipo." + DIRECTO,
    inputSchema: {
      texto: z.string().trim().min(3).max(200).describe("Qué hay que hacer, con el nombre de la persona"),
      fecha: FECHA.describe("AAAA-MM-DD, hora argentina"),
      hora: HORA.optional().describe("HH:MM; si no se dijo, no la mandes"),
      para: z.string().trim().min(2).max(60).optional().describe("A quién le toca; sin esto, a quien lo pide"),
    },
    annotations: { ...CAMBIA, idempotentHint: true },
  }, async ({ texto, fecha, hora = "09:00", para }) => {
    const vence = instante(fecha, hora);
    if (!vence) return error("Esa fecha no existe.");
    if (vence.getTime() <= ctx.ahora().getTime()) return error("Esa fecha y hora ya pasaron.");
    const q = await cuentasDe(para);
    if (!q.ok) return error(q.error);
    const quien = await cuentaParaCargar(q.ids);
    const title = limpio(texto);
    const igual = () => prisma.fotofficeTask.findFirst({ where: { workspaceId, subjectType: "RECORDATORIO", assigneeUserId: quien, title, dueAt: vence, doneAt: null, noAplicaAt: null }, select: { id: true } });
    const YA = `Ese recordatorio ya estaba creado para el ${fechaYHora(vence)}. No cargué otro.`;
    if (await igual()) return ok(YA);
    const crear = (clave: string) => prisma.fotofficeTask.create({
      data: { workspaceId, subjectType: "RECORDATORIO", subjectId: workspaceId, title, dueAt: vence, assigneeUserId: quien, required: false, createdByUserId: userId, origenKey: `${PREFIJO_RECORDATORIO}${clave}` },
      select: { id: true },
    });
    let creada: { id: string };
    try {
      // La clave sale de los datos: dos pedidos iguales al mismo tiempo no crean dos.
      creada = await crear(createHash("sha256").update(JSON.stringify([workspaceId, quien, title, vence.getTime()])).digest("hex").slice(0, 32));
    } catch (e) {
      if ((e as { code?: unknown }).code !== "P2002") throw e;
      if (await igual()) return ok(YA);
      // Hubo uno igual que ya se hizo o se cambió de fecha: éste es nuevo.
      creada = await crear(randomUUID().replaceAll("-", ""));
    }
    return hecho(
      `Listo: ${q.nombre ? `le quedó a ${q.nombre}` : "te quedó"} para el ${fechaYHora(vence)}.${ctx.persona.vigia && !q.nombre ? " Te aviso por Telegram a esa hora (los avisos salen de 8 a 22)." : ""} tarea_id ${creada.id}`,
      `Recordatorio «${title}» para el ${fechaYHora(vence)}${q.nombre ? `, a cargo de ${q.nombre}` : ""}`,
    );
  });

  tool("completar_tarea", {
    title: "Completar una tarea",
    description: "Marca una tarea como hecha, como «No aplica» (sólo si no es obligatoria) o la vuelve a dejar pendiente." + DIRECTO,
    inputSchema: { tarea_id: id("El tarea_id de que_hay_que_hacer"), como: z.enum(["hecha", "no_aplica", "pendiente"]).default("hecha") },
    annotations: { ...CAMBIA, idempotentHint: true },
  }, async ({ tarea_id, como }) => {
    const r = await resolverTarea({ workspaceId, userId, esAdmin }, tarea_id, como, ctx.ahora());
    if (!r.ok) return error(r.error);
    return r.cambio ? hecho(`Listo: ${ajeno(r.titulo)} quedó ${COMO[como]}.`, `Tarea «${limpio(r.titulo)}» ${COMO[como]}`) : ok("Ya estaba así. No cambié nada.");
  });

  tool("cambiar_tarea", {
    title: "Cambiar una tarea",
    description: "Cambia el día, la hora, a quién le toca o el texto de una tarea pendiente. El texto se cambia sólo en los recordatorios." + DIRECTO,
    inputSchema: {
      tarea_id: id("El tarea_id de que_hay_que_hacer"),
      fecha: FECHA.optional().describe("El día nuevo, AAAA-MM-DD"),
      hora: HORA.optional().describe("La hora nueva, HH:MM"),
      para: z.string().trim().min(2).max(60).optional().describe("A quién le toca ahora (sólo quien administra)"),
      texto: z.string().trim().min(3).max(200).optional(),
    },
    annotations: CAMBIA,
  }, async ({ tarea_id, fecha, hora, para, texto }) => {
    const t = await prisma.fotofficeTask.findFirst({
      where: { id: tarea_id, workspaceId },
      select: { id: true, title: true, dueAt: true, assigneeUserId: true, doneAt: true, noAplicaAt: true, origenKey: true, subjectType: true },
    });
    if (!t || (!esAdmin && t.assigneeUserId !== userId)) return error("No encontré esa tarea entre las tuyas.");
    if (t.doneAt || t.noAplicaAt) return error("Esa tarea ya está cerrada. Si hace falta, dejala pendiente de nuevo con completar_tarea.");
    if (esTareaDeAprobacion(t.origenKey)) return error("Esa tarea se cierra sola al aprobar las tarjetas en la ficha del trabajo.");
    if (texto && t.subjectType !== "RECORDATORIO") return error("El texto de esa tarea viene del circuito de trabajo: sólo se puede cambiar el día, la hora o a quién le toca.");
    const data: { dueAt?: Date; assigneeUserId?: number; title?: string } = {};
    const cambios: string[] = [];
    if (fecha || hora) {
      const antes = t.dueAt ? diaYMinuto(t.dueAt) : null;
      const dia = fecha ?? antes?.fecha;
      if (!dia) return error("Esa tarea no tiene día: decime también la fecha.");
      const vence = instante(dia, hora ?? (antes ? horaLegible(antes.minuto).padStart(5, "0") : "09:00"));
      if (!vence) return error("Esa fecha no existe.");
      if (vence.getTime() <= ctx.ahora().getTime()) return error("Esa fecha y hora ya pasaron.");
      data.dueAt = vence;
      cambios.push(`para el ${fechaYHora(vence)}`);
    }
    if (para) {
      const q = await cuentasDe(para);
      if (!q.ok) return error(q.error);
      data.assigneeUserId = await cuentaParaCargar(q.ids);
      cambios.push(q.nombre ? `a cargo de ${q.nombre}` : "a tu cargo");
    }
    if (texto) {
      data.title = limpio(texto);
      cambios.push(`con el texto «${data.title}»`);
    }
    if (cambios.length === 0) return error("Decime qué hay que cambiar: el día, la hora, a quién le toca o el texto.");
    const r = await prisma.fotofficeTask.updateMany({ where: { id: t.id, workspaceId, doneAt: null, noAplicaAt: null }, data });
    if (r.count === 0) return error("Alguien cerró esa tarea recién. No cambié nada.");
    return hecho(`Listo: ${ajeno(t.title)} quedó ${cambios.join(", ")}.`, `Tarea «${limpio(t.title)}» ${cambios.join(", ")}`);
  });
}
