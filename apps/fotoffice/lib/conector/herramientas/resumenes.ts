import "server-only";
import { prisma } from "@repo/db";
import { puede } from "@/lib/access/policy";
import { puedeVerAgenda } from "@/lib/agenda/acceso";
import { inicioDelDia } from "@/lib/agenda/fechas";
import { appUrl } from "@/lib/app-url";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { puedeVerContratos } from "@/lib/contratos/acceso";
import { esEstadoContrato, ETIQUETA_ESTADO_CONTRATO } from "@/lib/contratos/constantes";
import { diaYMinuto, fechaLegible, horaLegible, sumarDias } from "@/lib/equipo/fechas";
import { puedeVerGalerias } from "@/lib/galerias/acceso";
import { leerCobrosPendientes } from "@/lib/informes/cronograma-datos";
import { puedeVerPedidos } from "@/lib/pedidos/acceso";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { leerPedido } from "@/lib/pedidos/pedidos";
import { fechaDeBase, fechaParaBase, pesosDeBase } from "@/lib/pedidos/plan";
import { pesos } from "@/lib/presupuestos/editor";
import { puedeVerProyectos } from "@/lib/proyectos/acceso";
import { listarParticipantes } from "@/lib/proyectos/participantes";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { WEBSITE_MODULE_KEY } from "@/lib/website/constants";
import { ajeno, AVISO_AJENO, error, ok, type CtxConector, type Registrar } from "./comun";
import { diaExiste, FECHA, id, SOLO_LEE } from "./pasos";
import { trabajosAbiertos } from "./vendido";

/** Lo que junta varios módulos: preparar un día, qué falta para cerrar un trabajo y cómo viene la semana. Sólo lectura. */

const MAX_EVENTOS = 25;
/** Los pedidos de mostrador guardan el día de entrega en `eventDate`, con esta etiqueta: no son eventos. */
const ENTREGA = "Entrega";
const CONTACTO = { firstName: true, lastName: true, businessName: true, phone: true } as const;

export function registrarResumenes(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const ve = {
    agenda: puedeVerAgenda(persona), pedidos: puedeVerPedidos(persona), proyectos: puedeVerProyectos(persona), contratos: puedeVerContratos(persona),
    galerias: puedeVerGalerias(persona), clientes: puede(persona.acceso, "ver", CLIENTS_MODULE_KEY), consultas: puede(persona.acceso, "ver", SERVICE_LEADS_MODULE_KEY),
    sitio: puede(persona.acceso, "ver", WEBSITE_MODULE_KEY),
  };
  /** Lo que esta persona no puede ver se dice: si no, un resumen sin saldo parecería un trabajo pago. */
  const sinVer = (que: Partial<Record<keyof typeof ve, string>>) => {
    const faltan = Object.entries(que).filter(([k]) => !ve[k as keyof typeof ve]).map(([, v]) => v);
    return faltan.length > 0 ? [`Tu cuenta no ve: ${faltan.join(", ")}. Eso no está revisado acá.`] : [];
  };
  const leerProyectos = (where: { pedidoId?: string; id?: string }) =>
    prisma.fotofficeProyecto.findMany({ where: { workspaceId, ...where }, select: { id: true, number: true, name: true, clientId: true, pedidoId: true, suspendedAt: true }, orderBy: { createdAt: "asc" }, take: 50 });
  /** Los trabajos dados de baja: no se preparan ni se cierran. */
  const cancelados = async (ids: string[]) =>
    new Set(ids.length === 0 ? [] : (await prisma.fotofficeJourney.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids }, outcome: "CANCELADO" }, select: { subjectId: true } })).map((j) => j.subjectId));
  type Proyecto = Awaited<ReturnType<typeof leerProyectos>>[number];

  /** Todo lo de una venta: qué incluye, quiénes van y qué falta. */
  async function situacion(u: { pedidoId: string | null; proyectos: Proyecto[]; clientId: string }, equipo: { id: number; nombre: string }[]) {
    const falta: string[] = [];
    const datos: string[] = [];
    const ids = u.proyectos.map((p) => p.id);
    const [pedido, contratos, recorridos, tareas, participantes, galerias, lista] = await Promise.all([
      ve.pedidos && u.pedidoId ? leerPedido(persona, u.pedidoId, { ahora: ctx.ahora }) : null,
      ve.contratos && u.pedidoId ? prisma.fotofficeContrato.findMany({ where: { workspaceId, pedidoId: u.pedidoId, status: { not: "ANULADO" } }, select: { number: true, status: true } }) : null,
      ve.proyectos && ids.length > 0 ? prisma.fotofficeJourney.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids } }, select: { subjectId: true, stageId: true } }) : [],
      ve.proyectos && ids.length > 0 ? prisma.fotofficeTask.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids }, doneAt: null, noAplicaAt: null }, select: { title: true, dueAt: true, assigneeUserId: true }, orderBy: { dueAt: "asc" }, take: 40 }) : [],
      ve.proyectos ? Promise.all(ids.map((p) => listarParticipantes(persona, p))) : [],
      ve.galerias && ids.length > 0 ? prisma.fotofficeGaleria.findMany({ where: { workspaceId, proyectoId: { in: ids }, status: { not: "ARCHIVADA" } }, select: { id: true, name: true, status: true, kind: true } }) : [],
      ve.pedidos && u.pedidoId ? prisma.fotofficePedidoTarea.findMany({ where: { workspaceId, pedidoId: u.pedidoId, doneAt: null }, select: { title: true }, orderBy: { position: "asc" } }) : [],
    ]);
    if (pedido) {
      datos.push(`Pedido ${pedido.numero}: ${pedido.items.map((i) => `${i.cantidad} × ${ajeno(i.nombre)}`).join(", ")}`);
      if (pedido.plan.aCobrar > 0) falta.push(`cobrar ${pesos(pedido.plan.aCobrar)}${pedido.plan.vencido > 0 ? ` (vencido ${pesos(pedido.plan.vencido)})` : ""}`);
    }
    if (contratos) {
      if (contratos.length === 0) falta.push("no tiene contrato hecho en FOTOFFICE");
      for (const c of contratos) if (c.status !== "FIRMADO") falta.push(`contrato ${c.number} sin firmar (${esEstadoContrato(c.status) ? ETIQUETA_ESTADO_CONTRATO[c.status].toLowerCase() : c.status})`);
    }
    // Quiénes participan, una vez cada uno.
    const filas = participantes.flat();
    const contactos = filas.some((p) => p.clientId) ? await prisma.client.findMany({ where: { workspaceId, id: { in: filas.flatMap((p) => p.clientId ?? []) } }, select: { id: true, ...CONTACTO } }) : [];
    const nombres = new Set(filas.map((p) => {
      const nombre = p.userId !== null ? (equipo.find((e) => e.id === p.userId)?.nombre ?? `Usuario ${p.userId}`) : nombreDeContacto(contactos.find((c) => c.id === p.clientId));
      return `${ajeno(nombre)}${p.roleName ? ` (${p.roleName})` : ""}`;
    }));
    if (nombres.size > 0) datos.push(`Equipo y participantes: ${[...nombres].join(", ")}`);

    const etapas = recorridos.some((r) => r.stageId) ? await prisma.fotofficeStage.findMany({ where: { id: { in: recorridos.flatMap((r) => r.stageId ?? []) } }, select: { id: true, name: true } }) : [];
    for (const p of ve.proyectos ? u.proyectos : []) {
      const r = recorridos.find((x) => x.subjectId === p.id);
      if (r?.stageId) falta.push(`terminar el trabajo ${p.number} ${ajeno(p.name)}${p.suspendedAt ? " (SUSPENDIDO)" : ""}: está en «${etapas.find((e) => e.id === r.stageId)?.name ?? "una etapa archivada"}»`);
    }
    for (const t of tareas) falta.push(`tarea: ${ajeno(t.title)}${t.dueAt ? `, para el ${fechaLegible(diaYMinuto(t.dueAt).fecha)}` : ""}${t.assigneeUserId ? `, a cargo de ${equipo.find((e) => e.id === t.assigneeUserId)?.nombre ?? "alguien que ya no está"}` : ""}`);
    if (tareas.length === 40) falta.push("y puede haber más tareas");
    for (const t of lista) falta.push(`de la lista del pedido: ${ajeno(t.title)}`);
    const eligiendo = galerias.length > 0 ? await prisma.fotofficeGaleriaCliente.findMany({ where: { workspaceId, galeriaId: { in: galerias.map((g) => g.id) }, revokedAt: null, status: { not: "FINALIZADO" } }, select: { galeriaId: true, name: true, status: true } }) : [];
    for (const g of galerias) {
      if (g.status === "BORRADOR") falta.push(`publicar la galería ${ajeno(g.name)}`);
      else if (g.kind !== "ENTREGA") for (const c of eligiendo.filter((x) => x.galeriaId === g.id)) falta.push(c.status === "EN_REVISION" ? `revisar lo que eligió ${ajeno(c.name)} en ${ajeno(g.name)}` : `que ${ajeno(c.name)} termine de elegir en ${ajeno(g.name)}`);
    }
    return { datos, falta };
  }

  const donde = (pedidoId: string | null, proyectos: Proyecto[]) => (ve.proyectos && proyectos[0] ? `${appUrl()}/proyectos/${proyectos[0].id}` : ve.pedidos && pedidoId ? `${appUrl()}/pedidos/${pedidoId}` : null);

  if (ve.agenda || ve.pedidos || ve.proyectos) {
    tool("preparar_dia", {
      title: "Preparar un día",
      description: "Todo lo necesario para trabajar un día: cada evento con horario, lugar, cliente, equipo, qué contrató y qué falta (saldo, contrato, tareas), más las otras citas. Usala para «preparame el sábado».",
      inputSchema: { fecha: FECHA },
      annotations: SOLO_LEE,
    }, async ({ fecha }) => {
      if (!diaExiste(fecha)) return error("Esa fecha no existe.");
      const [equipo, citas, pedidos, directos] = await Promise.all([
        responsablesDe(workspaceId),
        ve.agenda ? prisma.fotofficeCita.findMany({
          where: { workspaceId, status: { not: "ANULADA" }, startAt: { lt: inicioDelDia(sumarDias(fecha, 1)) }, endAt: { gt: inicioDelDia(fecha) } },
          select: { title: true, startAt: true, endAt: true, allDay: true, location: true, notes: true, status: true, ownerUserId: true, clientId: true, proyectoId: true, pedidoId: true }, orderBy: { startAt: "asc" }, take: 100,
        }) : [],
        ve.pedidos ? prisma.fotofficePedido.findMany({ where: { workspaceId, eventDate: fechaParaBase(fecha), status: { not: "CANCELADO" } }, select: { id: true, clientId: true, eventLabel: true }, take: 200 }) : [],
        ve.proyectos ? prisma.fotofficeProyecto.findMany({ where: { workspaceId, eventDate: fechaParaBase(fecha), revisarDesde: null }, select: { id: true, number: true, name: true, clientId: true, pedidoId: true, suspendedAt: true }, take: 100 }) : [],
      ]);
      // De qué pedido es cada trabajo y cada cita: los cancelados no van, las entregas van aparte y la fecha se compara con la agenda.
      const idsDePedido = [...new Set([...pedidos.map((p) => p.id), ...directos.flatMap((p) => p.pedidoId ?? []), ...citas.flatMap((c) => c.pedidoId ?? [])])];
      const delPedido = new Map((await prisma.fotofficePedido.findMany({ where: { workspaceId, id: { in: idsDePedido } }, select: { id: true, number: true, status: true, eventLabel: true, eventDate: true } })).map((p) => [p.id, p]));
      const esEntrega = (pedidoId: string | null) => pedidoId !== null && delPedido.get(pedidoId)?.eventLabel === ENTREGA;
      const bajas = await cancelados(directos.map((p) => p.id));
      const entregas = pedidos.filter((p) => esEntrega(p.id));
      // Un evento es un pedido con sus trabajos, o un trabajo suelto.
      const eventos = new Map<string, { pedidoId: string | null; clientId: string; titulo: string; proyectos: Proyecto[] }>();
      for (const p of pedidos) if (!esEntrega(p.id)) eventos.set(p.id, { pedidoId: p.id, clientId: p.clientId, titulo: p.eventLabel ?? "Evento", proyectos: [] });
      for (const p of directos) {
        if (bajas.has(p.id) || esEntrega(p.pedidoId) || (p.pedidoId && delPedido.get(p.pedidoId)?.status === "CANCELADO")) continue;
        const clave = p.pedidoId ?? p.id;
        const e = eventos.get(clave) ?? { pedidoId: p.pedidoId, clientId: p.clientId, titulo: p.name, proyectos: [] };
        e.proyectos.push(p);
        eventos.set(clave, e);
      }
      const deEvento = (e: { pedidoId: string | null; proyectos: Proyecto[] }) => citas.filter((c) => (e.pedidoId !== null && c.pedidoId === e.pedidoId) || e.proyectos.some((p) => p.id === c.proyectoId));
      const usadas = new Set([...eventos.values()].flatMap(deEvento));
      const sueltas = citas.filter((c) => !usadas.has(c));
      if (eventos.size === 0 && sueltas.length === 0 && entregas.length === 0) return ok([`No hay eventos ni citas cargadas para el ${fechaLegible(fecha)}.`, ...sinVer({ agenda: "la agenda", pedidos: "los pedidos", proyectos: "los trabajos" })].join(" "));
      const lista = [...eventos.values()].slice(0, MAX_EVENTOS);
      const contactos = await prisma.client.findMany({ where: { workspaceId, id: { in: [...lista.map((e) => e.clientId), ...sueltas.flatMap((c) => c.clientId ?? []), ...entregas.map((p) => p.clientId)] } }, select: { id: true, ...CONTACTO } });
      const contacto = (clientId: string | null) => {
        const c = contactos.find((x) => x.id === clientId);
        return c ? `${ajeno(nombreDeContacto(c))}${ve.clientes && c.phone ? ` · tel. ${ajeno(c.phone)}` : ""}` : null;
      };
      const cita = (c: (typeof citas)[number]) => {
        const [a, b] = [diaYMinuto(c.startAt), diaYMinuto(c.endAt)];
        const hora = c.allDay ? "todo el día" : `${a.fecha === fecha ? horaLegible(a.minuto) : `desde el ${fechaLegible(a.fecha)}`} a ${b.fecha === fecha ? horaLegible(b.minuto) : `${horaLegible(b.minuto)} del ${fechaLegible(b.fecha)}`}`;
        return [`${hora} · ${ajeno(c.title)}`, c.location ? ajeno(c.location) : "SIN LUGAR CARGADO", c.ownerUserId && equipo.find((e) => e.id === c.ownerUserId)?.nombre, c.status === "CONFIRMADA" ? "confirmada" : null, c.notes && `notas: ${ajeno(c.notes)}`].filter(Boolean).join(" · ");
      };
      /** Los eventos sin nada en la agenda ese día: quizás la cita quedó cargada en otra fecha. */
      const sinCita = ve.agenda ? lista.filter((e) => deEvento(e).length === 0) : [];
      const enOtroDia = sinCita.length > 0 ? await prisma.fotofficeCita.findMany({
        where: { workspaceId, status: { not: "ANULADA" }, OR: [{ pedidoId: { in: sinCita.flatMap((e) => e.pedidoId ?? []) } }, { proyectoId: { in: sinCita.flatMap((e) => e.proyectos.map((p) => p.id)) } }] },
        select: { title: true, startAt: true, pedidoId: true, proyectoId: true }, orderBy: { startAt: "asc" }, take: 100,
      }) : [];
      const sinHorario = (e: (typeof lista)[number]) => {
        const otras = enOtroDia.filter((c) => (e.pedidoId !== null && c.pedidoId === e.pedidoId) || e.proyectos.some((p) => p.id === c.proyectoId));
        return ["   OJO: ese día no tiene horario ni lugar en la agenda.", ...otras.map((c) => `   En la agenda figura el ${fechaLegible(diaYMinuto(c.startAt).fecha)}: ${ajeno(c.title)}. Confirmá cuál es la fecha.`)];
      };
      /** Una cita de un pedido cuyo evento es otro día puede ser una reunión previa, o una fecha mal cargada. */
      const otraFecha = (c: (typeof citas)[number]) => {
        const p = ve.pedidos && c.pedidoId ? delPedido.get(c.pedidoId) : undefined;
        return p?.eventDate && p.eventLabel !== ENTREGA && fechaDeBase(p.eventDate) !== fecha ? ` · OJO: el evento del pedido ${p.number} es el ${fechaLegible(fechaDeBase(p.eventDate))}` : "";
      };
      const bloques = await Promise.all(lista.map(async (e, i) => {
        const s = await situacion(e, equipo);
        const suyas = deEvento(e);
        const enlace = donde(e.pedidoId, e.proyectos);
        return [
          "", `${i + 1}. ${ajeno(e.titulo)}${contacto(e.clientId) ? ` · ${contacto(e.clientId)}` : ""}`,
          ...(suyas.length > 0 ? suyas.map((c) => `   ${cita(c)}`) : ve.agenda ? sinHorario(e) : []),
          ...s.datos.map((d) => `   ${d}`),
          ...(s.falta.length > 0 ? ["   Falta:", ...s.falta.map((f) => `   - ${f}`)] : ["   No encontré nada pendiente."]),
          ...(enlace ? [`   ${enlace}`] : []),
        ];
      }));
      return ok([
        AVISO_AJENO, "", `${fechaLegible(fecha)}: ${eventos.size} eventos${eventos.size > lista.length ? ` (muestro ${lista.length})` : ""}${entregas.length > 0 ? `, ${entregas.length} pedidos para entregar` : ""} y ${sueltas.length} citas más.`, ...bloques.flat(),
        ...(sueltas.length > 0 ? ["", "Otras citas:", ...sueltas.map((c) => `- ${cita(c)}${contacto(c.clientId) ? ` · ${contacto(c.clientId)}` : ""}${otraFecha(c)}`)] : []),
        ...(entregas.length > 0 ? ["", "Pedidos para entregar ese día:", ...entregas.map((p) => `- pedido ${delPedido.get(p.id)?.number} · ${contacto(p.clientId) ?? "Sin nombre"}`)] : []),
        ...sinVer({ agenda: "la agenda", pedidos: "los pedidos y saldos", proyectos: "los trabajos y el equipo", contratos: "los contratos", galerias: "las galerías" }),
      ].join("\n"));
    });
  }

  if (ve.pedidos || ve.proyectos) {
    tool("que_falta_para_cerrar", {
      title: "Qué falta para cerrar un trabajo",
      description: "Revisa una venta de punta a punta y dice qué queda pendiente: cobrar, firmar, tareas, etapas, galerías y pedir la reseña. No cierra nada.",
      inputSchema: { pedido_id: id("El pedido_id, o el número del pedido").optional(), proyecto_id: id("El id o el número del trabajo, si no hay pedido").optional() },
      annotations: SOLO_LEE,
    }, async ({ pedido_id, proyecto_id }) => {
      if (!pedido_id === !proyecto_id) return error("Decime el pedido o el trabajo (uno de los dos).");
      let pedidoId: string | null = null;
      let clientId: string | null = null;
      let proyectos: Proyecto[] = [];
      if (proyecto_id) {
        if (!ve.proyectos) return error("Tu cuenta no puede ver los trabajos.");
        const p = (await prisma.fotofficeProyecto.findFirst({ where: { workspaceId, id: proyecto_id }, select: { id: true, clientId: true, pedidoId: true } })) ?? (await prisma.fotofficeProyecto.findFirst({ where: { workspaceId, number: proyecto_id }, select: { id: true, clientId: true, pedidoId: true } }));
        if (!p) return error("No encontré ese trabajo.");
        const suPedido = p.pedidoId ? await prisma.fotofficePedido.findFirst({ where: { workspaceId, id: p.pedidoId }, select: { status: true } }) : null;
        if (suPedido?.status === "CANCELADO" || (await cancelados([p.id])).has(p.id)) return ok("Ese trabajo está cancelado: no hay nada para cerrar.");
        [pedidoId, clientId] = [p.pedidoId, p.clientId];
        proyectos = await leerProyectos(p.pedidoId ? { pedidoId: p.pedidoId } : { id: p.id });
      } else {
        if (!ve.pedidos) return error("Tu cuenta no puede ver los pedidos.");
        const p = (await prisma.fotofficePedido.findFirst({ where: { workspaceId, id: pedido_id }, select: { id: true, clientId: true, status: true } })) ?? (await prisma.fotofficePedido.findFirst({ where: { workspaceId, number: pedido_id }, select: { id: true, clientId: true, status: true } }));
        if (!p) return error("No encontré ese pedido.");
        if (p.status === "CANCELADO") return ok("Ese pedido está cancelado: no hay nada para cerrar.");
        [pedidoId, clientId] = [p.id, p.clientId];
        proyectos = await leerProyectos({ pedidoId: p.id });
      }
      const bajas = await cancelados(proyectos.map((p) => p.id));
      proyectos = proyectos.filter((p) => !bajas.has(p.id));
      const [c, s, resena] = await Promise.all([
        prisma.client.findFirst({ where: { workspaceId, id: clientId }, select: CONTACTO }),
        responsablesDe(workspaceId).then((equipo) => situacion({ pedidoId, proyectos, clientId: clientId! }, equipo)),
        ve.sitio ? Promise.all([prisma.fotofficeTestimonio.count({ where: { workspaceId, clientId } }), prisma.fotofficeTestimonioInvitacion.count({ where: { workspaceId, clientId } })]) : null,
      ]);
      const falta = [...s.falta, ...(resena && resena[0] === 0 ? [resena[1] > 0 ? "la reseña: ya se la pediste y todavía no contestó" : "pedirle la reseña"] : [])];
      const enlace = donde(pedidoId, proyectos);
      return ok([
        AVISO_AJENO, "", `Venta de ${ajeno(nombreDeContacto(c ?? undefined))}`, ...s.datos,
        ...(falta.length > 0 ? ["", "Falta:", ...falta.map((f) => `- ${f}`)] : ["", "No encontré nada pendiente."]),
        ...sinVer({ pedidos: "los pedidos y saldos", contratos: "los contratos", proyectos: "los trabajos", galerias: "las galerías", sitio: "las reseñas" }), ...(enlace ? ["", enlace] : []),
      ].join("\n"));
    });

    tool("resumen_de_la_semana", {
      title: "Resumen de la semana",
      description: "Cómo vienen los últimos 7 días y los próximos 7: qué se vendió, cuánto entró, consultas nuevas, cuotas vencidas, trabajos atrasados y eventos que vienen. Para saber a quién escribirle, usá además personas_para_contactar.",
      inputSchema: {},
      annotations: SOLO_LEE,
    }, async () => {
      const ahora = ctx.ahora();
      const hoy = diaYMinuto(ahora).fecha;
      const desde = inicioDelDia(sumarDias(hoy, -6));
      const [vendidos, cobros, vencidas, abiertos, consultas, conPedido, sueltos] = await Promise.all([
        ve.pedidos ? prisma.fotofficePedido.findMany({ where: { workspaceId, createdAt: { gte: desde, lte: ahora }, status: { not: "CANCELADO" } }, select: { totalArs: true } }) : null,
        ve.pedidos ? prisma.fotofficeCobro.findMany({ where: { workspaceId, paidAt: { gte: desde, lte: ahora }, voidedAt: null }, select: { amountArs: true } }) : null,
        ve.pedidos ? leerCobrosPendientes(workspaceId, hoy, sumarDias(hoy, -1)) : null,
        ve.proyectos ? trabajosAbiertos(ctx, hoy) : null,
        ve.consultas ? prisma.serviceSalesLead.count({ where: { workspaceId, createdAt: { gte: desde, lte: ahora } } }) : null,
        ve.pedidos ? prisma.fotofficePedido.findMany({ where: { workspaceId, status: { not: "CANCELADO" }, OR: [{ eventLabel: null }, { eventLabel: { not: ENTREGA } }], eventDate: { gte: fechaParaBase(hoy), lte: fechaParaBase(sumarDias(hoy, 7)) } }, select: { number: true, eventDate: true, eventLabel: true, client: { select: CONTACTO } }, orderBy: { eventDate: "asc" }, take: 200 }) : null,
        ve.proyectos ? prisma.fotofficeProyecto.findMany({ where: { workspaceId, pedidoId: null, revisarDesde: null, eventDate: { gte: fechaParaBase(hoy), lte: fechaParaBase(sumarDias(hoy, 7)) } }, select: { id: true, number: true, name: true, eventDate: true }, orderBy: { eventDate: "asc" }, take: 200 }) : null,
      ]);
      const bajas = await cancelados(sueltos?.map((p) => p.id) ?? []);
      const vienen = !conPedido && !sueltos ? null : [
        ...(conPedido ?? []).map((p) => ({ dia: fechaDeBase(p.eventDate!), que: `${ajeno(p.eventLabel ?? nombreDeContacto(p.client))} · ${ajeno(nombreDeContacto(p.client))} · pedido ${p.number}` })),
        ...(sueltos ?? []).filter((p) => !bajas.has(p.id)).map((p) => ({ dia: fechaDeBase(p.eventDate!), que: `${ajeno(p.name)} · trabajo ${p.number}, sin pedido` })),
      ].sort((a, b) => a.dia.localeCompare(b.dia));
      // Las de hace mucho suelen venir de otro sistema: se cuentan aparte para que no tapen lo de ahora.
      const corte = sumarDias(hoy, -90);
      const recientes = vencidas?.cobros.filter((c) => c.fecha >= corte) ?? [];
      const suma = (l: number[]) => pesos(l.reduce((a, n) => a + n, 0));
      const atrasados = abiertos?.trabajos.filter((t) => t.vence !== null && t.vence < hoy).sort((a, b) => a.vence!.localeCompare(b.vence!));
      return ok([
        AVISO_AJENO, "", `Del ${fechaLegible(sumarDias(hoy, -6))} al ${fechaLegible(hoy)}:`,
        ...(consultas !== null ? [`- Consultas nuevas: ${consultas}`] : []),
        ...(vendidos ? [`- Vendido: ${suma(vendidos.map((p) => pesosDeBase(p.totalArs)))} en ${vendidos.length} pedidos`] : []),
        ...(cobros ? [`- Cobrado de pedidos: ${suma(cobros.map((c) => pesosDeBase(c.amountArs)))} en ${cobros.length} pagos`] : []),
        ...(vencidas ? ["", `Cuotas vencidas: ${vencidas.cobros.length}, por ${suma(vencidas.cobros.map((c) => c.importe))}${vencidas.demasiados ? " (hay más)" : ""}. De los últimos 90 días: ${recientes.length}, por ${suma(recientes.map((c) => c.importe))}. El detalle está en saldos_y_cuotas.`] : []),
        ...(atrasados ? ["", `Trabajos atrasados: ${atrasados.length}${atrasados.length > 10 ? ", los 10 más viejos" : ""}`, ...atrasados.slice(0, 10).map((t) => `- ${t.numero} · ${ajeno(t.nombre)} · venció el ${fechaLegible(t.vence!)}`)] : []),
        ...(vienen ? ["", vienen.length > 0 ? "Eventos de los próximos 7 días:" : "No hay eventos cargados para los próximos 7 días.", ...vienen.slice(0, 40).map((e) => `- ${fechaLegible(e.dia)} · ${e.que}`), ...(vienen.length > 40 ? [`y ${vienen.length - 40} más.`] : [])] : []),
        ...sinVer({ pedidos: "los pedidos y cobros", proyectos: "los trabajos", consultas: "las consultas" }),
      ].join("\n"));
    });
  }
}
