import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { puede } from "@/lib/access/policy";
import { finDelDiaElegido } from "@/lib/circuitos/ficha-vista";
import { asignarResponsable, cambiarVencimiento, cerrar } from "@/lib/circuitos/recorridos";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { grupoPide } from "@/lib/consultas/constantes";
import { crearConsultaManual } from "@/lib/consultas/edicion";
import { opcionesDeConsulta, responsablesDeConsultas } from "@/lib/consultas/ficha";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DA_DE_BAJA, diaExiste, DIRECTO, elegir, enDosPasos, FECHA, HORA, id, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Consultas (los interesados que todavía no compraron). */

const NO_EXISTE = "No encontré esa consulta abierta.";
const consultaId = id("El consulta_id de buscar_consultas");
const enlace = (c: string) => `${appUrl()}/consultas/${c}`;
const POR_BUSQUEDA = 300;

export function registrarConsultas(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puede(persona.acceso, "ver", SERVICE_LEADS_MODULE_KEY)) return;

  const abierta = async (leadId: string) => {
    const [lead, j] = await Promise.all([
      prisma.serviceSalesLead.findFirst({ where: { id: leadId, workspaceId }, select: { id: true, name: true } }),
      prisma.fotofficeJourney.findFirst({ where: { workspaceId, subjectType: "CAPTACION", subjectId: leadId, closedAt: null }, select: { id: true, stageId: true, enteredStageAt: true, ownerUserId: true, stageDueAt: true } }),
    ]);
    return lead && j ? { nombre: lead.name, j } : null;
  };

  tool("buscar_consultas", {
    title: "Buscar consultas",
    description: "Las consultas de interesados: por nombre, teléfono o correo, y por estado. «atrasadas» son las abiertas cuya próxima acción ya venció.",
    inputSchema: { texto: z.string().trim().min(2).max(100).optional(), estado: z.enum(["abiertas", "atrasadas", "ganadas", "perdidas", "todas"]).default("abiertas"), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ texto, estado, limite: cuantos, saltear: desde }) => {
    let ids: string[] | null = null;
    let corte: string[] = [];
    if (texto) {
      const digitos = texto.replace(/\D/g, "");
      const leads = await prisma.serviceSalesLead.findMany({
        where: {
          workspaceId,
          OR: [
            { AND: texto.split(/\s+/).slice(0, 4).map((p) => ({ name: { contains: p, mode: "insensitive" as const } })) },
            { email: { contains: texto, mode: "insensitive" as const } },
            ...(digitos.length >= 4 ? [{ phone: { contains: digitos } }] : []),
          ],
        },
        orderBy: { createdAt: "desc" }, take: POR_BUSQUEDA, select: { id: true },
      });
      if (leads.length === 0) return ok("No encontré ninguna consulta con eso.");
      ids = leads.map((l) => l.id);
      if (leads.length >= POR_BUSQUEDA) corte = [`Hay muchísimas con eso y miré las ${POR_BUSQUEDA} más nuevas: buscá con más datos.`];
    }
    const where = {
      workspaceId, subjectType: "CAPTACION", ...(ids ? { subjectId: { in: ids } } : {}),
      ...(estado === "abiertas" ? { closedAt: null } : estado === "atrasadas" ? { closedAt: null, stageDueAt: { lt: ctx.ahora() } } : estado === "todas" ? {} : { outcome: estado === "ganadas" ? "GANADA" : "PERDIDA" }),
    };
    const [total, js, equipo] = await Promise.all([
      prisma.fotofficeJourney.count({ where }),
      prisma.fotofficeJourney.findMany({
        where, orderBy: estado === "atrasadas" ? [{ stageDueAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }], skip: desde, take: cuantos,
        select: { subjectId: true, ownerUserId: true, stageDueAt: true, outcome: true, createdAt: true, stage: { select: { name: true } } },
      }),
      responsablesDe(workspaceId),
    ]);
    if (js.length === 0) return ok("No hay consultas así.");
    const suyos = { in: js.map((j) => j.subjectId) };
    const [leads, consultas, { categorias }] = await Promise.all([
      prisma.serviceSalesLead.findMany({ where: { workspaceId, id: suyos }, select: { id: true, name: true, phone: true, email: true, eventDate: true } }),
      prisma.fotofficeConsulta.findMany({ where: { workspaceId, leadId: suyos }, select: { leadId: true, categoryId: true } }),
      opcionesDeConsulta(workspaceId),
    ]);
    const lead = new Map(leads.map((l) => [l.id, l]));
    const categoria = new Map(consultas.map((c) => [c.leadId, categorias.find((x) => x.id === c.categoryId)?.nombre]));
    return ok([AVISO_AJENO, "", `${total} consultas${tramo(total, cuantos, desde)}:`, ...corte, ...js.flatMap((j) => {
      const l = lead.get(j.subjectId);
      if (!l) return [];
      return [[
        `- ${ajeno(l.name)}`, categoria.get(l.id), j.outcome === "GANADA" ? "ganada" : j.outcome === "PERDIDA" ? "perdida" : j.stage?.name,
        l.eventDate ? `evento ${fechaLegible(l.eventDate.toISOString().slice(0, 10))}` : null,
        !j.outcome && j.stageDueAt ? `próxima acción ${fechaLegible(diaYMinuto(j.stageDueAt).fecha)}` : null,
        `a cargo de ${equipo.find((e) => e.id === j.ownerUserId)?.nombre ?? "nadie"}`, l.phone ? ajeno(l.phone) : l.email ? ajeno(l.email) : "sin datos de contacto",
        `entró ${fechaLegible(diaYMinuto(j.createdAt).fecha)}`, `consulta_id ${l.id}`,
      ].filter(Boolean).join(" · ")];
    })].join("\n"));
  });

  if (!puede(persona.acceso, "operar", SERVICE_LEADS_MODULE_KEY)) return;

  tool("crear_consulta", {
    title: "Crear una consulta",
    description: "Carga un interesado nuevo. Buscá antes con buscar_consultas para no repetirlo. Las categorías y los orígenes salen de opciones_para_cargar." + DIRECTO,
    inputSchema: {
      cliente_id: id("Si ya es cliente, su cliente_id").optional(),
      nombre: z.string().trim().min(2).max(120).optional().describe("Nombre y apellido, si todavía no es cliente"),
      telefono: z.string().trim().max(40).optional(),
      correo: z.string().trim().max(200).optional(),
      categoria: z.string().trim().min(2).max(100).describe("El nombre de la categoría: 15 años, boda…"),
      origen: z.string().trim().max(100).optional().describe("Cómo llegó"),
      evento_fecha: FECHA.optional(), evento_hora: HORA.optional(),
      lugar: z.string().trim().max(200).optional().describe("En una boda, el salón o lugar de la recepción"), ciudad: z.string().trim().max(100).optional(),
      invitados: z.number().int().min(1).max(100000).optional(),
      valor_estimado: z.number().min(0).max(999_999_999).optional().describe("En pesos"),
      responsable: z.string().trim().max(60).optional(),
      nota: z.string().trim().max(1000).optional(),
    },
    annotations: CAMBIA,
  }, async (d) => {
    if (!d.cliente_id && !d.nombre) return error("Falta el nombre, o el cliente_id si ya es cliente.");
    if (d.evento_fecha && !diaExiste(d.evento_fecha)) return error("Esa fecha de evento no existe.");
    const o = await opcionesDeConsulta(workspaceId);
    const categoria = elegir(o.categorias, d.categoria, "la categoría");
    if (!categoria.ok) return error(categoria.error);
    const origen = d.origen ? elegir(o.origenes, d.origen, "el origen") : null;
    if (origen && !origen.ok) return error(origen.error);
    const resp = d.responsable ? elegir(await responsablesDeConsultas(workspaceId), d.responsable, "a la persona") : null;
    if (resp && !resp.ok) return error(resp.error);
    // Cada categoría guarda sólo sus datos: lo que no tiene casillero va a la nota, para no perderlo.
    const { grupo } = categoria.valor;
    const boda = grupo === "BODA";
    const sobran = [
      ...(d.evento_fecha && !grupoPide(grupo, "fechaHora") ? [`Fecha: ${fechaLegible(d.evento_fecha)}${d.evento_hora ? ` ${d.evento_hora}` : ""}`] : []),
      ...(d.lugar && !boda && !grupoPide(grupo, "lugar") ? [`Lugar: ${d.lugar}`] : []),
      ...(d.ciudad && !grupoPide(grupo, "ciudad") ? [`Ciudad: ${d.ciudad}`] : []),
      ...(d.invitados && !grupoPide(grupo, "invitados") ? [`Invitados: ${d.invitados}`] : []),
    ];
    const r = await crearConsultaManual(persona, {
      contacto: d.cliente_id ? { clientId: d.cliente_id } : { nombre: d.nombre!, email: d.correo ?? "", telefono: d.telefono ?? "" },
      categoriaId: categoria.valor.id, origenId: origen?.valor.id ?? null,
      evento: { fecha: d.evento_fecha, hora: d.evento_hora, ...(boda ? { recepcion: d.lugar } : { lugar: d.lugar }), ciudad: d.ciudad, invitados: d.invitados?.toString() },
      ...(d.valor_estimado !== undefined ? { valor: String(d.valor_estimado).replace(".", ",") } : {}),
      ...(resp ? { responsableUserId: resp.valor.id } : {}), nota: [d.nota, ...sobran].filter(Boolean).join("\n") || undefined,
    });
    if (!r.ok) return error(`No la creé: ${r.error}`);
    const lead = await prisma.serviceSalesLead.findFirst({ where: { id: r.leadId, workspaceId }, select: { name: true } });
    const nombre = lead?.name ?? d.nombre ?? "cliente";
    return hecho([
      `Listo: quedó la consulta de ${ajeno(nombre)} (${categoria.valor.nombre}). consulta_id ${r.leadId}`,
      ...(sobran.length > 0 ? [`Esa categoría no tiene casillero para esto, lo dejé en la nota: ${sobran.join(", ")}.`] : []),
      ...(r.avisos.fechaSuperpuesta?.length ? ["Ojo: ya hay otra consulta abierta para ese mismo día."] : []),
      ...(r.avisos.duplicados?.length || r.avisos.posibleDuplicado ? ["Ojo: hay otro contacto con el mismo teléfono o correo."] : []),
      enlace(r.leadId),
    ].join("\n"), `Consulta nueva de ${limpio(nombre)} (${categoria.valor.nombre})`);
  });

  tool("seguir_consulta", {
    title: "Seguir una consulta",
    description: "Anota cómo va una consulta abierta: el día de la próxima acción, una nota y quién la lleva." + DIRECTO,
    inputSchema: {
      consulta_id: consultaId,
      proxima_accion: FECHA.optional().describe("Qué día hay que volver a contactarlo"),
      nota: z.string().trim().min(2).max(1000).optional(),
      responsable: z.string().trim().min(2).max(60).optional(),
    },
    annotations: CAMBIA,
  }, async ({ consulta_id, proxima_accion, nota, responsable }) => {
    if (!proxima_accion && !nota && !responsable) return error("Decime qué anotar: el día de la próxima acción, una nota o quién la lleva.");
    const c = await abierta(consulta_id);
    if (!c) return error(NO_EXISTE);
    const vence = proxima_accion ? finDelDiaElegido(proxima_accion) : null;
    if (proxima_accion && (!vence || !diaExiste(proxima_accion))) return error("Esa fecha no existe.");
    if (vence && vence.getTime() <= ctx.ahora().getTime()) return error("Esa fecha ya pasó.");
    const resp = responsable ? elegir(await responsablesDeConsultas(workspaceId), responsable, "a la persona") : null;
    if (resp && !resp.ok) return error(resp.error);
    const cambios: string[] = [];
    if (vence) {
      const r = await cambiarVencimiento(persona, c.j.id, vence, nota ?? "", { esperado: c.j.enteredStageAt });
      if (!r.ok) return error(`No cambié nada: ${r.error}`);
      cambios.push(`próxima acción el ${fechaLegible(proxima_accion!)}`);
      if (nota) cambios.push("nota anotada");
    }
    if (resp || (nota && !vence)) {
      const r = await asignarResponsable(persona, c.j.id, resp ? resp.valor.id : c.j.ownerUserId, vence ? {} : { nota });
      if (!r.ok) {
        // Lo primero ya quedó: se cuenta lo que se hizo y lo que no.
        return cambios.length > 0 ? hecho(`Quedó a medias: ${cambios.join(", ")}, pero no pude cambiar quién la lleva: ${r.error}`, `Consulta de ${limpio(c.nombre)}: ${cambios.join(", ")}`) : error(`No cambié nada: ${r.error}`);
      }
      if (resp) cambios.push(`a cargo de ${resp.valor.nombre}`);
      if (nota && !vence) cambios.push("nota anotada");
    }
    return hecho(`Listo, consulta de ${ajeno(c.nombre)}: ${cambios.join(", ")}.`, `Consulta de ${limpio(c.nombre)}: ${cambios.join(", ")}`);
  });

  tool("cerrar_consulta", {
    title: "Cerrar una consulta",
    description: "Cierra una consulta como ganada o perdida. Si se perdió hace falta el motivo (salen de opciones_para_cargar)." + PASOS,
    inputSchema: { consulta_id: consultaId, resultado: z.enum(["ganada", "perdida"]), motivo: z.string().trim().max(100).optional(), nota: z.string().trim().max(1000).optional(), ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ consulta_id, resultado, motivo, nota, confirmar, codigo }) => {
    const c = await abierta(consulta_id);
    if (!c) return error(NO_EXISTE);
    let elegido: { id: string; nombre: string } | null = null;
    if (resultado === "perdida") {
      const motivos = (await prisma.fotofficeLossReason.findMany({ where: { workspaceId, isActive: true }, orderBy: { order: "asc" }, select: { id: true, name: true } })).map((m) => ({ id: m.id, nombre: m.name }));
      const e = elegir(motivos, motivo ?? "", "el motivo");
      if (!motivo || !e.ok) return error(`Falta un motivo de los cargados: ${motivos.map((m) => m.nombre).join(", ") || "no hay ninguno, cargalos en FOTOFFICE"}.`);
      elegido = e.valor;
    }
    return enDosPasos(ctx, "cerrar_consulta", { confirmar, codigo }, {
      datos: { consulta_id, resultado, motivo: elegido?.id ?? null, nota: nota ?? null }, antes: { etapa: c.j.stageId, desde: c.j.enteredStageAt.toISOString() },
      resumen: `Cerrar la consulta de ${ajeno(c.nombre)} como ${resultado}${elegido ? ` (${elegido.nombre})` : ""}.${nota ? `\nNota: ${nota}` : ""}`,
      hacer: async () => {
        const r = await cerrar(persona, c.j.id, resultado === "ganada" ? "GANADA" : "PERDIDA", elegido?.id, nota, { esperado: c.j.enteredStageAt });
        return r.ok ? hecho(`Listo: la consulta de ${ajeno(c.nombre)} quedó ${resultado}.`, `Consulta de ${limpio(c.nombre)} cerrada como ${resultado}${elegido ? ` (${elegido.nombre})` : ""}`) : error(`No la cerré: ${r.error}`);
      },
    });
  });
}
