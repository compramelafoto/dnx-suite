import "server-only";
import { after } from "next/server";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { alCambiarProyecto } from "@/lib/agenda/google/empuje";
import { appUrl } from "@/lib/app-url";
import { moverConAvisos } from "@/lib/circuitos/mover-con-avisos";
import { cerrar, planDeMovimiento } from "@/lib/circuitos/recorridos";
import { diasEntre, diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { importeSinCentavos } from "@/lib/pedidos/candado-saldo-puro";
import { puedeGestionarProyectos, puedeVerProyectos } from "@/lib/proyectos/acceso";
import { avisarListoParaRetirar, destinoDelAvisoListo } from "@/lib/proyectos/aviso-listo-servidor";
import { faseDeEtapaEn } from "@/lib/proyectos/en-curso-puro";
import { cargarFichaProyecto } from "@/lib/proyectos/ficha";
import { agregarNota } from "@/lib/proyectos/notas";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DIRECTO, elegir, enDosPasos, id, LE_LLEGA_AL_CLIENTE, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";
import { trabajosAbiertos } from "./vendido";

/** Los trabajos ya vendidos, uno por uno: cómo vienen, moverlos de etapa, anotar y avisar que están listos. */

const TRABAJO = { trabajo: id("El id del trabajo (el final del enlace de trabajos_pendientes) o su número") };
const CON_ARCHIVOS = "El aviso lleva también el enlace para ver y descargar los archivos de la carpeta del trabajo.";
const NO_ESTA = "No encontré ese trabajo.";
const GRUPO_LEGIBLE = { evento: "Eventos", diseño: "Diseño", mostrador: "Mostrador" } as Record<string, string>;

/** Un trabajo del estudio por su id o su número. */
export async function buscarTrabajo(workspaceId: string, ref: string) {
  const select = { id: true, number: true, name: true, eventDate: true, circuitId: true } as const;
  return (await prisma.fotofficeProyecto.findFirst({ where: { workspaceId, id: ref }, select })) ?? prisma.fotofficeProyecto.findFirst({ where: { workspaceId, number: ref }, select });
}

const recorridoAbiertoDe = (workspaceId: string, proyectoId: string) =>
  prisma.fotofficeJourney.findFirst({ where: { workspaceId, subjectType: "PROYECTO", subjectId: proyectoId, closedAt: null }, select: { id: true, stageId: true, circuitId: true } });

const etapasActivas = (workspaceId: string, circuitId: string) =>
  prisma.fotofficeStage.findMany({
    where: { circuitId, circuit: { workspaceId }, archivedAt: null },
    select: { id: true, name: true, color: true, order: true, retiraEnLocal: true },
    orderBy: { order: "asc" },
  });

export function registrarTrabajos(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puedeVerProyectos(persona)) return;

  tool("ver_trabajo", {
    title: "Ver un trabajo",
    description: "Cómo viene un trabajo ya vendido: en qué etapa está y cuáles siguen, tareas pendientes, fechas, quiénes participan y las últimas notas. Usala antes de moverlo.",
    inputSchema: TRABAJO,
    annotations: SOLO_LEE,
  }, async ({ trabajo }) => {
    const p = await buscarTrabajo(workspaceId, trabajo);
    const f = p && (await cargarFichaProyecto(persona, p.id, ctx.ahora()));
    if (!f) return error(NO_ESTA);
    const r = f.recorrido;
    const activas = (r?.recorrido.etapas ?? []).filter((e) => !e.archivada);
    const siguientes = r?.recorrido.abierto ? activas.slice(activas.findIndex((e) => e.id === r.recorrido.etapaActualId) + 1) : [];
    const pendientes = (r?.tareas ?? []).filter((t) => !t.hecha);
    const nombre = new Map(f.miembros.map((m) => [m.id, m.nombre]));
    const dia = (iso: string) => fechaLegible(diaYMinuto(new Date(iso)).fecha);
    const cierre = r?.recorrido.closedAt ? ` el ${dia(r.recorrido.closedAt)}` : "";
    return ok([
      AVISO_AJENO, "",
      [`${f.numero} · ${ajeno(f.nombre)} · ${ajeno(f.contacto.nombre)}`, f.producto && ajeno(f.producto), f.pedido && `pedido ${f.pedido.numero}`].filter(Boolean).join(" · "),
      ...(f.suspension ? [`SUSPENDIDO${f.suspension.motivo ? `: ${ajeno(f.suspension.motivo)}` : ""}`] : []),
      ...(f.paraRevisar ? ["Está en «Para revisar»: todavía no aparece en los tableros."] : []),
      r?.recorrido.abierto
        ? `Etapa: ${f.etapaActual ?? "sin etapa"} (desde el ${dia(r.recorrido.enteredStageAt)}${r.recorrido.stageDueAt ? `, vence el ${dia(r.recorrido.stageDueAt)}${r.recorrido.vencida ? ", VENCIDA" : ""}` : ""})`
        : r ? `${r.recorrido.outcome === "CANCELADO" ? "Cancelado" : "Terminado"}${cierre}.` : "Sin recorrido.",
      ...(r?.recorrido.abierto ? [`Etapas que siguen: ${siguientes.map((e) => e.nombre).join(" → ") || "ninguna, es la última"}`] : []),
      [f.eventDate && `evento ${fechaLegible(f.eventDate)}`, f.finalDueDate && `entrega ${fechaLegible(f.finalDueDate)}`, f.atraso > 0 && `${f.atraso} días de atraso`].filter(Boolean).join(" · ") || "Sin fecha de evento ni de entrega.",
      `Responsable: ${f.responsable?.nombre ?? "nadie"}${f.delegado ? ` · delegado: ${f.delegado.nombre}` : ""}`,
      ...(f.descripcion ? [`Descripción: ${ajeno(f.descripcion)}`] : []),
      "", pendientes.length ? "Tareas pendientes:" : "Sin tareas pendientes.",
      ...pendientes.map((t) => [`- ${ajeno(t.titulo)}`, t.obligatoria && "obligatoria", t.vence && `vence ${dia(t.vence)}${t.vencida ? " VENCIDA" : ""}`, t.responsableId !== null && (nombre.get(t.responsableId) ?? "otra persona"), `tarea_id ${t.id}`].filter(Boolean).join(" · ")),
      "", f.participantes.length ? "Participan:" : "Sin participantes cargados.",
      ...f.participantes.map((x) => `- ${ajeno(x.nombre)}${x.rol ? ` · ${x.rol}` : ""}${x.tipo === "CONTACTO" ? " · contacto" : ""}`),
      ...(f.notas.length ? ["", "Últimas notas:", ...f.notas.slice(0, 10).map((n) => `- ${fechaYHora(new Date(n.fecha))}${n.autor ? ` · ${ajeno(n.autor)}` : ""}: ${ajeno(n.texto)}`)] : []),
      "", `${appUrl()}/proyectos/${f.id}`,
    ].join("\n"));
  });

  tool("trabajos_trabados", {
    title: "Trabajos trabados",
    description: "Los trabajos en curso que llevan más de tantos días en la misma etapa, separados en Eventos, Diseño y Mostrador. Para saber qué está frenado.",
    inputSchema: { dias: z.number().int().min(1).max(365).default(7).describe("Más de cuántos días sin moverse"), grupo: z.enum(["evento", "diseño", "mostrador"]).optional(), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ dias, grupo, limite: cuantos, saltear: desde }) => {
    const hoy = diaYMinuto(ctx.ahora()).fecha;
    const { trabajos, abiertos } = await trabajosAbiertos(ctx, hoy);
    const entradas = await prisma.fotofficeJourney.findMany({
      where: { workspaceId, subjectType: "PROYECTO", closedAt: null, subjectId: { in: trabajos.map((t) => t.id) } },
      select: { subjectId: true, enteredStageAt: true },
    });
    const entro = new Map(entradas.map((e) => [e.subjectId, diaYMinuto(e.enteredStageAt).fecha]));
    const filas = trabajos
      .filter((t) => entro.has(t.id) && (!grupo || t.tipo === grupo))
      .map((t) => ({ ...t, quieto: diasEntre(entro.get(t.id)!, hoy) }))
      .filter((t) => t.quieto > dias)
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || b.quieto - a.quieto);
    const corte = abiertos > 600 ? [`Hay ${abiertos} trabajos abiertos y puede faltar alguno: mirá los tableros en FOTOFFICE.`] : [];
    if (filas.length === 0) return ok([`No hay trabajos con más de ${dias} días en la misma etapa.`, ...corte].join(" "));
    const porTipo = new Map<string, number>();
    for (const t of filas) porTipo.set(t.tipo, (porTipo.get(t.tipo) ?? 0) + 1);
    const lineas: string[] = [];
    let ultimo = "";
    for (const t of filas.slice(desde, desde + cuantos)) {
      if (t.tipo !== ultimo) lineas.push("", `${GRUPO_LEGIBLE[t.tipo] ?? t.tipo} (${porTipo.get(t.tipo)}):`);
      ultimo = t.tipo;
      lineas.push([`- ${t.numero} · ${ajeno(t.nombre)} · ${ajeno(t.cliente)}`, `en «${t.etapa ?? "sin etapa"}» hace ${t.quieto} días`, t.evento && `evento ${fechaLegible(t.evento)}`, t.quien && `a cargo de ${ajeno(t.quien)}`, `trabajo ${t.id}`].filter(Boolean).join(" · "));
    }
    return ok([AVISO_AJENO, "", `${filas.length === 1 ? "1 trabajo" : `${filas.length} trabajos`} con más de ${dias} días en la misma etapa${tramo(filas.length, cuantos, desde)}.`, ...corte, ...lineas].join("\n"));
  });

  if (!puedeGestionarProyectos(persona)) return;

  tool("anotar_en_trabajo", {
    title: "Anotar en un trabajo",
    description: "Agrega una nota interna a la ficha de un trabajo. La ve el equipo, nunca el cliente." + DIRECTO,
    inputSchema: { ...TRABAJO, nota: z.string().trim().min(1).max(5000) },
    annotations: CAMBIA,
  }, async ({ trabajo, nota }) => {
    const p = await buscarTrabajo(workspaceId, trabajo);
    if (!p) return error(NO_ESTA);
    const r = await agregarNota(persona, p.id, nota);
    return r.ok ? hecho(`Listo: la nota quedó en el trabajo ${p.number}.`, `Nota en el trabajo ${p.number}`) : error(r.error);
  });

  tool("mover_trabajo", {
    title: "Mover un trabajo de etapa",
    description:
      "Pasa un trabajo a otra etapa de su recorrido, o lo termina, con las mismas reglas que el tablero (no se entrega si debe). Si no le avisa a nadie ni entrega nada, se hace en el momento: usala sólo cuando la persona lo pidió en esta conversación. Si le llega un aviso al cliente o a alguien del equipo, si entrega o termina el trabajo, o si saltea tareas obligatorias, pide confirmación." + PASOS,
    inputSchema: {
      ...TRABAJO,
      etapa: z.string().trim().min(1).max(100).optional().describe("El nombre de la etapa de destino"),
      terminar: z.boolean().optional().describe("true para darlo por terminado y sacarlo del tablero, en vez de una etapa"),
      nota: z.string().trim().min(1).max(2000).optional().describe("Nota interna que queda en el historial"),
      ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ trabajo, etapa, terminar, nota, confirmar, codigo }) => {
    if ((etapa !== undefined) === (terminar === true)) return error("Decime a qué etapa lo paso, o terminar: true. Una de las dos.");
    const p = await buscarTrabajo(workspaceId, trabajo);
    if (!p) return error(NO_ESTA);
    const j = await recorridoAbiertoDe(workspaceId, p.id);
    if (!j) return error("Ese trabajo ya está terminado o cancelado. Si fue un error, se reabre desde el tablero en FOTOFFICE.");
    let destino: { id: string; nombre: string } | null = null;
    if (etapa !== undefined) {
      const e = elegir((await etapasActivas(workspaceId, j.circuitId)).map((x) => ({ id: x.id, nombre: x.name })), etapa, "la etapa");
      if (!e.ok) return error(e.error);
      destino = e.valor;
    }
    const v = await planDeMovimiento(persona, j.id, destino?.id ?? null);
    if (!v.ok) return error(v.error);
    const { plan } = v;
    const faltan = plan.pendientes.length > 0;
    if (faltan && !puede(persona.role, "configurar")) return error(`Faltan tareas obligatorias: ${plan.pendientes.map(ajeno).join(", ")}. Hay que hacerlas antes, o que lo pase alguien que administra.`);

    const { antes, despues } = plan.responsable;
    // El motor no manda «Te toca» si quien lo recibe es quien lo movió.
    const pasaA = despues !== null && despues !== antes ? await prisma.user.findUnique({ where: { id: despues }, select: { name: true, email: true } }) : null;
    const leToca = pasaA && despues !== persona.userId ? pasaA : null;
    const cliente = plan.avisaAlCliente ? await destinoDelAvisoListo(workspaceId, p.id) : null;
    const entrega = destino === null || faseDeEtapaEn(await etapasActivas(workspaceId, j.circuitId), destino.id) === "ENTREGADO";
    const aDonde = destino ? `a «${destino.nombre}»` : "a terminado";
    const detalle = `Trabajo ${p.number}: de «${plan.actual.nombre}» ${aDonde}`;

    const hacer = async () => {
      if (destino === null) {
        const r = await cerrar(persona, j.id, "TERMINADO", undefined, nota, { esperado: plan.esperado, forzar: faltan });
        if (!r.ok) return error(r.error);
        // Como en el tablero: un trabajo terminado sale de Google Calendar.
        after(() => alCambiarProyecto(workspaceId, p.id));
        return hecho(`Listo: el trabajo ${p.number} quedó terminado.`, detalle);
      }
      const r = await moverConAvisos({ ctx: persona, sujeto: { tipo: "PROYECTO", id: p.id } }, j.id, destino.id, { nota, forzar: faltan, esperado: plan.esperado, esperarAviso: true });
      if (!r.ok) return error(r.error);
      const aviso = !r.aviso ? null : r.aviso.ok ? r.aviso.resumen : `El trabajo se movió, pero el aviso al cliente no salió: ${r.aviso.error}`;
      return hecho([`Listo: el trabajo ${p.number} pasó ${aDonde}.`, aviso].filter(Boolean).join(" "), detalle);
    };

    if (!cliente && !leToca && !entrega && !faltan) return hacer();
    const canales = cliente ? [cliente.email && `por correo a ${ajeno(cliente.email)}`, cliente.whatsapp && `por WhatsApp al ${cliente.whatsapp}`].filter(Boolean) : [];
    return enDosPasos(ctx, "mover_trabajo", { confirmar, codigo }, {
      datos: { p: p.id, destino: destino?.id ?? null, nota: nota ?? null },
      antes: { plan, cliente, correo: leToca?.email ?? null },
      resumen: [
        `Trabajo ${p.number} · ${ajeno(p.name)}: pasa de «${plan.actual.nombre}» ${aDonde}.`,
        ...(cliente ? [canales.length > 0
          ? `AL CLIENTE LE LLEGA el aviso de que ya puede retirar ${canales.join(" y ")}${cliente.saldoMinor > 0 ? `, con el saldo que debe (${importeSinCentavos(cliente.saldoMinor)}) y cómo pagarlo` : ""}.`
          : "El cliente no tiene correo ni WhatsApp para avisarle: hay que avisarle a mano."] : []),
        ...(cliente?.conArchivos && canales.length > 0 ? [CON_ARCHIVOS] : []),
        ...(cliente?.whatsapp ? ["Si hace más de 24 horas que no escribe, el WhatsApp sale con una plantilla de Meta, que se cobra."] : []),
        ...(pasaA ? [`Queda a cargo de ${ajeno(pasaA.name || pasaA.email)}${leToca ? `, y le llega un correo a ${ajeno(leToca.email)}` : ""}.`] : []),
        ...(entrega ? [destino === null ? "Sale de los tableros como trabajo terminado." : "Queda como entregado."] : []),
        ...(faltan ? [`OJO: faltan tareas obligatorias y se saltean: ${plan.pendientes.map(ajeno).join(", ")}.`] : []),
        ...(nota ? [`Nota: ${nota}`] : []),
      ].join("\n"),
      hacer,
    });
  });

  tool("avisar_listo", {
    title: "Avisar que está listo",
    description: "Le manda al cliente el correo de que su trabajo está listo para retirar, con la dirección, el horario y el saldo si debe. Para volver a avisar: al pasarlo a «Listo para retirar» el aviso ya sale solo." + PASOS,
    inputSchema: { ...TRABAJO, ...CONFIRMAR },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ trabajo, confirmar, codigo }) => {
    const p = await buscarTrabajo(workspaceId, trabajo);
    if (!p) return error(NO_ESTA);
    const j = await recorridoAbiertoDe(workspaceId, p.id);
    if (!j?.stageId) return error("Ese trabajo ya no está en curso.");
    const etapas = await etapasActivas(workspaceId, j.circuitId);
    const actual = etapas.find((e) => e.id === j.stageId);
    // Lo mismo que el tablero muestra como «Listo para retirar»: por la fase, o porque se retira en el local.
    if (!actual || (faseDeEtapaEn(etapas, actual.id) !== "LISTO" && !actual.retiraEnLocal))
      return error(`El trabajo ${p.number} está en «${actual?.name ?? "una etapa archivada"}», no listo para retirar. Primero pasalo con mover_trabajo.`);
    const [destino, previos] = await Promise.all([
      destinoDelAvisoListo(workspaceId, p.id),
      prisma.fotofficeProyectoNota.findMany({ where: { workspaceId, proyectoId: p.id, body: { startsWith: "Aviso de «Listo para retirar»" } }, select: { id: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
    ]);
    if (!destino.email) return error("El cliente no tiene correo cargado: avisale por otro lado, o cargáselo primero.");
    return enDosPasos(ctx, "avisar_listo", { confirmar, codigo }, {
      datos: { p: p.id },
      antes: { etapa: actual.id, email: destino.email, saldo: destino.saldoMinor, conArchivos: destino.conArchivos, avisos: previos.length },
      resumen: [
        `Trabajo ${p.number} · ${ajeno(p.name)}, en «${actual.name}».`,
        `Le llega un correo a ${ajeno(destino.email)} con que ya puede retirarlo${destino.saldoMinor > 0 ? `, que debe ${importeSinCentavos(destino.saldoMinor)} y cómo pagarlo` : ""}.`,
        ...(destino.conArchivos ? [CON_ARCHIVOS] : []),
        ...(previos.length > 0 ? [`Ya se le avisó ${previos.length === 1 ? "una vez" : `${previos.length} veces`}; la última, el ${fechaYHora(previos[0].createdAt)}.`] : []),
      ].join("\n"),
      hacer: async () => {
        const r = await avisarListoParaRetirar(workspaceId, p.id, persona.userId, { soloCorreo: true });
        return r.ok ? hecho(r.resumen, `Aviso de listo del trabajo ${p.number}`) : error(r.error);
      },
    });
  });
}
