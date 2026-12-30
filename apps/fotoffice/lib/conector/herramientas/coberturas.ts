import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { puedeVerAgenda } from "@/lib/agenda/acceso";
import { appUrl } from "@/lib/app-url";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import { lugaresLibres } from "@/lib/coverages/cupos";
import { planInvitacionDirecta } from "@/lib/coverages/equipo";
import { horaArgentina } from "@/lib/coverages/format";
import { invitarDirecto } from "@/lib/coverages/invitacion-directa";
import { listActiveCollaborators, loadCoverage } from "@/lib/coverages/repository";
import { ASSIGNMENT_LIVE_STATUSES, assignmentStatusLabel, COVERAGE_LIVE_STATUSES, COVERAGE_STATUSES, coverageStatusLabel } from "@/lib/coverages/states";
import { diaYMinuto, fechaLegible, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { COVERAGES_COORDINATE_ACTION } from "@/lib/permissions/actions";
import { hasModuleAction } from "@/lib/permissions/module-access";
import { puedeGestionarProyectos, puedeVerProyectos } from "@/lib/proyectos/acceso";
import { agregarParticipante, listarParticipantes, listarRoles } from "@/lib/proyectos/participantes";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, ok, type CtxConector, type Registrar } from "./comun";
import { CONFIRMAR, contiene, diaExiste, diaGuardado, elegir, enDosPasos, FECHA, id, LE_LLEGA_AL_CLIENTE, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";
import { buscarTrabajo } from "./trabajos";

/**
 * Quién cubre qué. Hay dos caminos y cada uno pide su propio módulo:
 *
 * - Un EVENTO del estudio (un trabajo del grupo Eventos): lo cubren personas del equipo, cargadas
 *   como participantes del trabajo. Se asignan directo y FOTOFFICE no les avisa.
 * - Una COBERTURA de una institución (módulo Coberturas): la cubren socios colaboradores, a los que
 *   se invita por correo y tienen que contestar. Coordinar pide además `coverages.coordinate`.
 */

const COBERTURA = { cobertura: id("La cobertura que da buscar_coberturas; de un evento también sirve el número del trabajo") };
const NO_ESTA = "No encontré ese evento ni esa cobertura.";
const MAX_FILAS = 500;
const nombreDe = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`.trim();
const vivo = (s: string) => (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(s);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00Z`);
/** Las coberturas guardan la hora de reloj argentina como si fuera UTC. */
const diaDeCobertura = (d: Date) => d.toISOString().slice(0, 10);

/** Los eventos del estudio entre dos días (los dos incluidos), sin suspendidos, para revisar ni cancelados. */
async function eventosEntre(workspaceId: string, desde: string, hasta: string | null) {
  const filas = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, circuit: { grupo: "EVENTOS" }, suspendedAt: null, revisarDesde: null, eventDate: { gte: diaUtc(desde), ...(hasta ? { lte: diaUtc(hasta) } : {}) } },
    select: { id: true, number: true, name: true, eventDate: true, client: { select: { firstName: true, lastName: true, businessName: true } } },
    orderBy: { eventDate: "asc" },
    take: MAX_FILAS,
  });
  if (filas.length === 0) return [];
  const ids = filas.map((p) => p.id);
  const [cancelados, participantes] = await Promise.all([
    prisma.fotofficeJourney.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids }, outcome: "CANCELADO" }, select: { subjectId: true } }),
    prisma.fotofficeProyectoParticipante.findMany({ where: { workspaceId, proyectoId: { in: ids }, userId: { not: null } }, select: { proyectoId: true, userId: true, roleId: true } }),
  ]);
  const roles = new Map((await prisma.fotofficeProyectoRol.findMany({ where: { workspaceId, id: { in: participantes.flatMap((x) => x.roleId ?? []) } }, select: { id: true, name: true } })).map((r) => [r.id, r.name]));
  const fuera = new Set(cancelados.map((j) => j.subjectId));
  return filas.filter((p) => !fuera.has(p.id)).map((p) => ({ ...p, van: participantes.filter((x) => x.proyectoId === p.id).map((x) => ({ userId: x.userId as number, rol: x.roleId ? (roles.get(x.roleId) ?? null) : null })) }));
}

/** Con qué está ocupada cada persona ese día, por cuenta y por ficha de socio. */
async function ocupadosEl(ctx: CtxConector, dia: string, salvo?: string) {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const veAgenda = puedeVerAgenda(persona);
  const veEventos = puedeVerProyectos(persona);
  const veCoberturas = puede(persona.acceso, "ver", COVERAGES_MODULE_KEY);
  const [eventos, citas, asignaciones] = await Promise.all([
    eventosEntre(workspaceId, dia, dia),
    prisma.fotofficeCita.findMany({
      where: { workspaceId, status: { not: "ANULADA" }, startAt: { lt: medianocheArgentina(sumarDias(dia, 1)) }, endAt: { gt: medianocheArgentina(dia) } },
      select: { id: true, title: true, startAt: true, allDay: true, ownerUserId: true, proyectoId: true },
    }),
    prisma.coverageAssignment.findMany({
      where: { status: { in: [...ASSIGNMENT_LIVE_STATUSES] }, coverage: { workspaceId, status: { in: [...COVERAGE_LIVE_STATUSES] }, startsAt: { lt: diaUtc(sumarDias(dia, 1)) }, endsAt: { gt: diaUtc(dia) } } },
      select: { memberId: true, coverageId: true, coverage: { select: { title: true } } },
    }),
  ]);
  const [invitados, socios] = await Promise.all([
    citas.length ? prisma.fotofficeCitaParticipante.findMany({ where: { citaId: { in: citas.map((c) => c.id) }, userId: { not: null } }, select: { citaId: true, userId: true } }) : [],
    prisma.member.findMany({ where: { workspaceId, userId: { not: null } }, select: { id: true, userId: true } }),
  ]);
  const cuentaDe = new Map(socios.map((s) => [s.id, s.userId as number]));
  const porCuenta = new Map<number, Set<string>>();
  const porSocio = new Map<string, Set<string>>();
  const anotar = <K>(m: Map<K, Set<string>>, k: K, que: string) => m.set(k, (m.get(k) ?? new Set()).add(que));
  // Se cuenta igual aunque no pueda ver el detalle: lo que no se dice es con qué.
  for (const e of eventos) if (e.id !== salvo) for (const u of e.van) anotar(porCuenta, u.userId, veEventos ? `evento ${ajeno(e.name)}` : "un evento");
  for (const c of citas) {
    if (salvo && c.proyectoId === salvo) continue;
    const que = veAgenda ? `${ajeno(c.title)}${c.allDay ? "" : ` (${fechaYHora(c.startAt)})`}` : "algo agendado";
    for (const u of [c.ownerUserId, ...invitados.filter((i) => i.citaId === c.id).map((i) => i.userId)]) if (u !== null) anotar(porCuenta, u, que);
  }
  for (const a of asignaciones) {
    if (a.coverageId === salvo) continue;
    const que = veCoberturas ? `cobertura ${ajeno(a.coverage.title)}` : "una cobertura";
    anotar(porSocio, a.memberId, que);
    const cuenta = cuentaDe.get(a.memberId);
    if (cuenta !== undefined) anotar(porCuenta, cuenta, que);
  }
  return {
    cuenta: (userId: number) => [...(porCuenta.get(userId) ?? [])],
    socio: (memberId: string) => [...new Set([...(porSocio.get(memberId) ?? []), ...(porCuenta.get(cuentaDe.get(memberId) ?? -1) ?? [])])],
  };
}

export function registrarCoberturas(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const veEventos = puedeVerProyectos(persona);
  const veCoberturas = puede(persona.acceso, "ver", COVERAGES_MODULE_KEY);
  if (!veEventos && !veCoberturas) return;
  /** Armar el equipo de una cobertura, y ver a los colaboradores, es de quien coordina. */
  const coordina = async () => puede(persona.acceso, "operar", COVERAGES_MODULE_KEY) && (await hasModuleAction(persona.userId, workspaceId, COVERAGES_MODULE_KEY, COVERAGES_COORDINATE_ACTION));

  tool("buscar_coberturas", {
    title: "Buscar coberturas",
    description: "Los eventos para cubrir desde hoy, o entre dos fechas: los del estudio, con quién del equipo va, y las coberturas de la institución, con los puestos que faltan. Usala para «qué eventos hay» y «cuáles no tienen fotógrafo».",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional().describe("Evento, cliente, institución o ciudad"),
      desde: FECHA.optional().describe("Por defecto, hoy"),
      hasta: FECHA.optional(),
      estado: z.enum(COVERAGE_STATUSES).optional().describe("Sólo coberturas de la institución en ese estado (los eventos del estudio no lo tienen)"),
      sin_cubrir: z.boolean().optional().describe("Sólo los eventos sin fotógrafo y las coberturas a las que les faltan puestos"),
      limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, desde, hasta, estado, sin_cubrir, limite: cuantos, saltear: salto }) => {
    const inicio = desde ?? diaYMinuto(ctx.ahora()).fecha;
    if (!diaExiste(inicio) || (hasta && !diaExiste(hasta))) return error("Esa fecha no existe.");
    if (hasta && hasta < inicio) return error("«hasta» es anterior a «desde».");
    const [eventos, coberturas, equipo] = await Promise.all([
      veEventos && !estado ? eventosEntre(workspaceId, inicio, hasta ?? null) : [],
      veCoberturas ? prisma.coverage.findMany({
        where: { workspaceId, status: estado ?? { not: "CANCELADA" }, startsAt: { gte: diaUtc(inicio), ...(hasta ? { lt: diaUtc(sumarDias(hasta, 1)) } : {}) } },
        select: {
          id: true, title: true, startsAt: true, city: true, status: true,
          request: { select: { client: { select: { firstName: true, lastName: true, businessName: true } } } },
          roles: { select: { name: true, vacancies: true, assignments: { select: { status: true } } } },
        },
        orderBy: { startsAt: "asc" },
        take: MAX_FILAS,
      }) : [],
      veEventos ? responsablesDe(workspaceId) : [],
    ]);
    const nombre = new Map(equipo.map((m) => [m.id, m.nombre]));
    const filas = [
      ...eventos.map((e) => {
        const cliente = nombreDeContacto(e.client);
        const van = e.van.map((u) => `${ajeno(nombre.get(u.userId) ?? "alguien que ya no está en el equipo")}${u.rol ? ` (${ajeno(u.rol)})` : ""}`);
        // Quien figura sin rol puede ser el fotógrafo: sólo se marca cuando todos tienen otro.
        const sinFotografo = e.van.every((u) => u.rol !== null && !contiene(u.rol, "fotograf"));
        const dia = diaGuardado(e.eventDate) as string;
        return {
          orden: dia, falta: sinFotografo, buscable: `${e.name} ${cliente} ${e.number}`,
          linea: [`- ${fechaLegible(dia)} · evento del estudio · ${ajeno(e.name)} · ${ajeno(cliente)}`, `trabajo ${e.number}`, van.length ? `va ${van.join(", ")}${sinFotografo ? " · SIN FOTÓGRAFO" : ""}` : "SIN NADIE ASIGNADO", `cobertura ${e.id}`].join(" · "),
        };
      }),
      ...coberturas.map((c) => {
        const faltan = c.roles.map((r) => ({ nombre: r.name, libres: lugaresLibres({ vacancies: r.vacancies, asignadasVivas: r.assignments.filter((a) => vivo(a.status)).length, asignadasAceptadas: 0 }) })).filter((r) => r.libres > 0);
        const quien = nombreDeContacto(c.request.client);
        const viva = (COVERAGE_LIVE_STATUSES as readonly string[]).includes(c.status);
        const dia = diaDeCobertura(c.startsAt);
        return {
          orden: `${dia} ${horaArgentina(c.startsAt)}`, falta: viva && (faltan.length > 0 || c.roles.length === 0), buscable: `${c.title} ${quien} ${c.city ?? ""}`,
          linea: [`- ${fechaLegible(dia)} ${horaArgentina(c.startsAt)} · cobertura de la institución · ${ajeno(c.title)} · ${ajeno(quien)}`, c.city && ajeno(c.city), coverageStatusLabel(c.status),
            !viva ? null : c.roles.length === 0 ? "SIN PUESTOS CARGADOS" : faltan.length ? `FALTAN: ${faltan.map((r) => `${r.libres} ${ajeno(r.nombre)}`).join(", ")}` : "puestos completos", `cobertura ${c.id}`].filter(Boolean).join(" · "),
        };
      }),
    ].filter((f) => (!texto || contiene(f.buscable, texto)) && (!sin_cubrir || f.falta)).sort((a, b) => a.orden.localeCompare(b.orden));
    const corte = eventos.length >= MAX_FILAS || coberturas.length >= MAX_FILAS ? ["Son muchísimos y no entraron todos: acotá las fechas."] : [];
    if (filas.length === 0) return ok(["No encontré eventos ni coberturas así.", ...corte].join(" "));
    return ok([AVISO_AJENO, "", `${filas.length} para cubrir${tramo(filas.length, cuantos, salto)}:`, ...corte, ...filas.slice(salto, salto + cuantos).map((f) => f.linea)].join("\n"));
  });

  tool("ver_cobertura", {
    title: "Ver una cobertura",
    description: "Un evento o una cobertura en detalle: horarios, lugar, quiénes van y qué puestos faltan cubrir.",
    inputSchema: COBERTURA,
    annotations: SOLO_LEE,
  }, async ({ cobertura }) => {
    const c = veCoberturas ? await loadCoverage({ workspaceId, coverageId: cobertura }) : null;
    if (c) {
      const telefono = c.request.onSitePhone ?? c.request.contactPhone;
      const mismoDia = diaDeCobertura(c.startsAt) === diaDeCobertura(c.endsAt);
      return ok([
        AVISO_AJENO, "", `Cobertura de la institución · ${ajeno(c.title)} · ${coverageStatusLabel(c.status)}`,
        `Pide: ${ajeno(nombreDeContacto(c.request.client))}${telefono ? ` · teléfono ${ajeno(telefono)}` : ""}`,
        `Cuándo: ${fechaLegible(diaDeCobertura(c.startsAt))} de ${horaArgentina(c.startsAt)} a ${mismoDia ? "" : `${fechaLegible(diaDeCobertura(c.endsAt))} `}${horaArgentina(c.endsAt)}`,
        `Dónde: ${[c.addressLine, c.city].filter((x): x is string => Boolean(x)).map(ajeno).join(", ") || "sin cargar"}`,
        ...(c.instructions ? [`Indicaciones: ${ajeno(c.instructions)}`] : []),
        "", c.roles.length ? "Puestos:" : "Sin puestos cargados.",
        ...c.roles.map((r) => {
          const vivas = r.assignments.filter((a) => vivo(a.status));
          const libres = lugaresLibres({ vacancies: r.vacancies, asignadasVivas: vivas.length, asignadasAceptadas: 0 });
          const horario = r.startsAt ? ` (${horaArgentina(r.startsAt)}${r.endsAt ? ` a ${horaArgentina(r.endsAt)}` : ""})` : "";
          return `- ${ajeno(r.name)}${horario}: ${vivas.map((a) => `${ajeno(nombreDe(a.member))} (${assignmentStatusLabel(a.status).toLowerCase()})`).join(", ") || "nadie"} · ${libres > 0 ? `falta ${libres}` : "completo"}`;
        }),
        "", `${appUrl()}/coberturas/c/${c.id}`,
      ].join("\n"));
    }

    const p = veEventos ? await buscarTrabajo(workspaceId, cobertura) : null;
    if (!p) return error(NO_ESTA);
    const [participantes, equipo, citas] = await Promise.all([
      listarParticipantes(persona, p.id),
      responsablesDe(workspaceId),
      puedeVerAgenda(persona)
        ? prisma.fotofficeCita.findMany({ where: { workspaceId, proyectoId: p.id, status: { not: "ANULADA" } }, select: { title: true, startAt: true, endAt: true, allDay: true, location: true }, orderBy: { startAt: "asc" }, take: 20 })
        : [],
    ]);
    const nombre = new Map(equipo.map((m) => [m.id, m.nombre]));
    const van = participantes.filter((x) => x.userId !== null);
    const dia = diaGuardado(p.eventDate);
    return ok([
      AVISO_AJENO, "", `Evento del estudio · ${p.number} · ${ajeno(p.name)}`, `Fecha del evento: ${dia ? fechaLegible(dia) : "sin cargar"}`,
      ...(citas.length ? ["En la agenda:", ...citas.map((c) => `- ${ajeno(c.title)} · ${c.allDay ? fechaLegible(diaYMinuto(c.startAt).fecha) : `${fechaYHora(c.startAt)} a ${fechaYHora(c.endAt)}`}${c.location ? ` · ${ajeno(c.location)}` : ""}`)] : ["Sin horario ni lugar a la vista en la agenda."]),
      "", van.length ? "Va del equipo:" : "Nadie del equipo asignado todavía.",
      ...van.map((x) => `- ${ajeno(nombre.get(x.userId as number) ?? "alguien que ya no está en el equipo")}${x.roleName ? ` · ${ajeno(x.roleName)}` : ""}${x.note ? ` · ${ajeno(x.note)}` : ""}`),
      "", `${appUrl()}/proyectos/${p.id}`,
    ].join("\n"));
  });

  tool("quien_esta_libre", {
    title: "Quién está libre",
    description: "Quiénes no tienen ese día ningún evento, cita ni cobertura, y con qué están ocupados los demás. Usala antes de asignar. Mira lo cargado en FOTOFFICE: no sabe de compromisos que nadie cargó.",
    inputSchema: { fecha: FECHA },
    annotations: SOLO_LEE,
  }, async ({ fecha }) => {
    if (!diaExiste(fecha)) return error("Esa fecha no existe.");
    const [ocupados, equipo, socios] = await Promise.all([
      ocupadosEl(ctx, fecha),
      veEventos ? responsablesDe(workspaceId) : null,
      veCoberturas && (await coordina()) ? listActiveCollaborators({ workspaceId }) : null,
    ]);
    const grupo = (titulo: string, gente: { nombre: string; con: string[] }[]) => {
      const libres = gente.filter((g) => g.con.length === 0);
      const resto = gente.filter((g) => g.con.length > 0);
      return ["", titulo, gente.length === 0 ? "Nadie cargado." : `Libres: ${libres.map((g) => ajeno(g.nombre)).join(", ") || "nadie"}`, ...(resto.length ? ["Ocupados:", ...resto.map((g) => `- ${ajeno(g.nombre)}: ${g.con.join("; ")}`)] : [])];
    };
    return ok([
      AVISO_AJENO, "", `El ${fechaLegible(fecha)}:`,
      ...(equipo ? grupo("Equipo del estudio", equipo.map((m) => ({ nombre: m.nombre, con: ocupados.cuenta(m.id) }))) : []),
      ...(socios?.length || (socios && !equipo) ? grupo("Colaboradores de la institución", socios.map((s) => ({ nombre: nombreDe(s), con: ocupados.socio(s.id) }))) : []),
      ...(veCoberturas && !socios ? ["", "A los colaboradores de la institución los ve quien coordina las coberturas: tu cuenta no tiene ese permiso."] : []),
    ].join("\n"));
  });

  if (!puedeGestionarProyectos(persona) && !puede(persona.acceso, "operar", COVERAGES_MODULE_KEY)) return;

  tool("asignar_cobertura", {
    title: "Asignar una cobertura",
    description:
      "Pone a una persona a cubrir. En un evento del estudio, la suma del equipo con su rol (no le llega ningún aviso: hay que contarle). En una cobertura de la institución, invita a un colaborador por correo, que tiene que contestar. Mirá antes quien_esta_libre." + PASOS,
    inputSchema: {
      ...COBERTURA,
      persona: z.string().trim().min(1).max(120).describe("El nombre, como sale en quien_esta_libre"),
      puesto: z.string().trim().min(1).max(100).optional().describe("El rol, por ejemplo Fotógrafo. En una cobertura con un solo puesto libre no hace falta"),
      nota: z.string().trim().min(1).max(500).optional().describe("Nota interna"),
      ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ cobertura, persona: quien, puesto, nota, confirmar, codigo }) => {
    const c = veCoberturas ? await loadCoverage({ workspaceId, coverageId: cobertura }) : null;
    if (c) {
      if (!(await coordina())) return error("Tu cuenta no tiene permiso para armar el equipo de una cobertura: lo hace quien coordina.");
      const roles = c.roles.map((r) => ({ id: r.id, nombre: r.name, vacancies: r.vacancies, vivas: r.assignments.filter((a) => vivo(a.status)).length }));
      const conLugar = roles.filter((r) => r.vacancies > r.vivas);
      if (!puesto && conLugar.length !== 1 && roles.length !== 1) return error(roles.length === 0 ? "Esa cobertura todavía no tiene puestos cargados." : `Decime para qué puesto. Opciones: ${(conLugar.length ? conLugar : roles).map((r) => ajeno(r.nombre)).join(", ")}.`);
      const rol = puesto ? elegir(roles, puesto, "el puesto") : { ok: true as const, valor: conLugar[0] ?? roles[0] };
      if (!rol.ok) return error(ajeno(rol.error));
      const socio = elegir((await listActiveCollaborators({ workspaceId })).map((m) => ({ id: m.id, nombre: `${nombreDe(m)} (socio ${m.memberNumber})` })), quien, "el colaborador");
      if (!socio.ok) return error(ajeno(socio.error));
      const r = rol.valor;
      const s = socio.valor;
      const plan = planInvitacionDirecta({
        coverageStatus: c.status, tienePerfilActivo: true,
        yaEstaAsignado: c.roles.some((x) => x.assignments.some((a) => a.memberId === s.id && vivo(a.status))),
        rol: { vacancies: r.vacancies, asignadasVivas: r.vivas, asignadasAceptadas: 0 },
      });
      if (!plan.ok) return error(plan.error);
      const dia = diaDeCobertura(c.startsAt);
      const [ficha, ocupados] = await Promise.all([prisma.member.findFirst({ where: { id: s.id, workspaceId }, select: { email: true } }), ocupadosEl(ctx, dia, c.id)]);
      const email = ficha?.email ?? null;
      const con = ocupados.socio(s.id);
      return enDosPasos(ctx, "asignar_cobertura", { confirmar, codigo }, {
        datos: { cobertura: c.id, rol: r.id, socio: s.id, nota: nota ?? null },
        antes: { estado: c.status, titulo: c.title, desde: c.startsAt, ciudad: c.city, rol: r, email, con },
        resumen: [
          `Invitar a ${ajeno(s.nombre)} a cubrir ${ajeno(c.title)} como ${ajeno(r.nombre)}, el ${fechaLegible(dia)} a las ${horaArgentina(c.startsAt)}${c.city ? ` en ${ajeno(c.city)}` : ""}.`,
          email ? `Le llega un correo a ${ajeno(email)} con la invitación, y queda pendiente hasta que conteste.` : "Esa persona no tiene correo cargado: la invitación queda hecha, pero hay que avisarle por otro lado.",
          ...(con.length ? [`OJO: ese día ya tiene ${con.join("; ")}.`] : []),
          ...(nota ? [`Nota interna: ${nota}`] : []),
        ].join("\n"),
        hacer: async () => {
          const h = await invitarDirecto({ workspaceId, userId: persona.userId, actorLabel: persona.userLabel }, { roleId: r.id, memberId: s.id, criteria: nota ?? null });
          return h.ok ? hecho(`Listo: la invitación a ${ajeno(s.nombre)} para cubrir ${ajeno(c.title)} quedó hecha. ${h.warn ?? "Le salió el correo; ahora esperamos su respuesta."}`, `Invitó a ${s.nombre} a la cobertura «${c.title}»`) : error(h.error);
        },
      });
    }

    const p = veEventos ? await buscarTrabajo(workspaceId, cobertura) : null;
    if (!p) return error(NO_ESTA);
    if (!puedeGestionarProyectos(persona)) return error("Tu cuenta no tiene permiso para cambiar quién va a un evento.");
    const [equipo, roles, actuales] = await Promise.all([responsablesDe(workspaceId), listarRoles(persona), listarParticipantes(persona, p.id)]);
    const m = elegir(equipo, quien, "la persona del equipo");
    if (!m.ok) return error(ajeno(m.error));
    const opciones = roles.map((r) => ({ id: r.id, nombre: r.name }));
    // Sin rol, las tareas de «Mi día» que van al fotógrafo del evento no lo encontrarían.
    if (!puesto && opciones.length > 0) return error(`Decime con qué rol va. Opciones: ${opciones.map((r) => r.nombre).join(", ")}.`);
    const rol = puesto ? elegir(opciones, puesto, "el rol") : null;
    if (rol && !rol.ok) return error(rol.error);
    const roleId = rol?.valor.id ?? null;
    if (actuales.some((x) => x.userId === m.valor.id && x.roleId === roleId)) return error(`${ajeno(m.valor.nombre)} ya está en ese evento con ese rol.`);
    const dia = diaGuardado(p.eventDate);
    const con = dia ? (await ocupadosEl(ctx, dia, p.id)).cuenta(m.valor.id) : [];
    const como = rol ? ` como ${ajeno(rol.valor.nombre)}` : "";
    return enDosPasos(ctx, "asignar_cobertura", { confirmar, codigo }, {
      datos: { trabajo: p.id, usuario: m.valor.id, rol: roleId, nota: nota ?? null },
      antes: { dia, con, actuales: actuales.map((x) => x.id) },
      resumen: [
        `Sumar a ${ajeno(m.valor.nombre)}${como} al evento ${ajeno(p.name)} (${p.number})${dia ? `, el ${fechaLegible(dia)}` : ", que no tiene fecha cargada"}.`,
        ...(con.length ? [`OJO: ese día ya tiene ${con.join("; ")}.`] : []),
        ...(nota ? [`Nota interna: ${nota}`] : []),
        "No le llega ningún aviso: hay que contarle.",
      ].join("\n"),
      hacer: async () => {
        const h = await agregarParticipante(persona, p.id, { userId: m.valor.id, roleId, note: nota ?? null });
        return h.ok ? hecho(`Listo: ${ajeno(m.valor.nombre)} quedó en el evento ${ajeno(p.name)}${como}. FOTOFFICE no le avisa: contale vos.`, `Sumó a ${m.valor.nombre} al evento ${p.number}`) : error(h.error);
      },
    });
  });
}
