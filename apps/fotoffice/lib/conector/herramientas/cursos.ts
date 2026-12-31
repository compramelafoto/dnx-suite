import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { puedeVerAgenda } from "@/lib/agenda/acceso";
import { appUrl } from "@/lib/app-url";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { desdePendientesVigentes, ESTADO_DE_PAGO, HORAS_PENDIENTE_VIGENTE } from "@/lib/course-marketplace/cobros";
import { COURSES_SALES_MODULE_KEY } from "@/lib/courses-sales/constants";
import { decimalArsToMinor, formatMinorArs } from "@/lib/membership/money";
import { esGrabado, etiquetaDeModalidad } from "@/lib/presential-courses/delivery-mode";
import { conLugares, cursosDelWorkspace } from "@/lib/presential-courses/listado";
import { ETIQUETA_MODALIDAD } from "@/lib/turnos/constantes";
import { horariosPublicos } from "@/lib/turnos/horarios";
import { leerAjustesTurnos, negocioPorSlug, tiposPublicados } from "@/lib/turnos/publico";
import { ajeno, AVISO_AJENO, error, fechaYHora, ok, type CtxConector, type Registrar } from "./comun";
import { contiene, diaExiste, elegir, FECHA, id, limite, saltear, SOLO_LEE, tramo } from "./pasos";

/** Cursos con sus inscriptos, y los turnos libres. Sólo lee: nada del aula (enlace, código, indicaciones), DNI ni datos del pago. */

const ESTADO_CURSO = { DRAFT: "Borrador", PUBLISHED: "Publicado", UPCOMING: "Próximamente", HIDDEN: "Oculto" } as const;
const ESTADO_PEDIDO = { borrador: "DRAFT", publicado: "PUBLISHED", proximamente: "UPCOMING", oculto: "HIDDEN" } as const;
const ESTADO_EDICION: Record<string, string> = { FULL: "completa", CANCELLED: "cancelada" };
const FORMA: Record<string, string> = { MEMBER_BENEFIT: "beneficio de socio", INVITATION: "invitación" };
const pesos = (d: { toString(): string }) => formatMinorArs(decimalArsToMinor(d));

export function registrarCursos(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;

  if (puede(persona.acceso, "ver", COURSES_SALES_MODULE_KEY)) {
    tool("buscar_cursos", {
      title: "Buscar cursos",
      description: "Los cursos del estudio: estado, modalidad, precio, inscripciones aprobadas y, en los que tienen fecha, cada edición con los lugares que le quedan.",
      inputSchema: {
        texto: z.string().trim().min(1).max(120).optional().describe("Título o docente"),
        estado: z.enum(["borrador", "publicado", "proximamente", "oculto"]).optional(),
        limite,
        saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ texto, estado, limite: cuantos, saltear: salto }) => {
      const todos = await cursosDelWorkspace(workspaceId);
      const extra = new Map(
        (await prisma.course.findMany({ where: { workspaceId, id: { in: todos.map((c) => c.id) } }, select: { id: true, instructorName: true, priceArs: true, releaseAt: true } })).map((c) => [c.id, c]),
      );
      const hallados = todos.filter((c) => (!estado || c.status === ESTADO_PEDIDO[estado]) && (!texto || contiene(`${c.title} ${extra.get(c.id)?.instructorName ?? ""}`, texto)));
      if (hallados.length === 0) return ok("No hay cursos así.");
      const pagina = hallados.slice(salto, salto + cuantos);
      const ediciones = await conLugares(await prisma.courseInstance.findMany({
        where: { courseId: { in: pagina.filter((c) => !esGrabado(c.deliveryMode)).map((c) => c.id) } },
        orderBy: { startDateTime: "asc" },
        select: { id: true, courseId: true, title: true, startDateTime: true, locationName: true, priceArs: true, capacity: true, status: true },
      }));
      return ok([
        AVISO_AJENO, "", `${hallados.length} ${hallados.length === 1 ? "curso" : "cursos"}${tramo(hallados.length, cuantos, salto)}.`,
        ...pagina.flatMap((c) => {
          const x = extra.get(c.id);
          return [
            [
              `- ${ajeno(c.title)}`, ESTADO_CURSO[c.status], etiquetaDeModalidad(c.deliveryMode), x?.instructorName && `docente ${ajeno(x.instructorName)}`, esGrabado(c.deliveryMode) && x?.priceArs && pesos(x.priceArs),
              c.status === "UPCOMING" && x?.releaseAt && `se estrena el ${fechaYHora(x.releaseAt)}`, `${c.approvedEnrollments} ${c.approvedEnrollments === 1 ? "inscripción aprobada" : "inscripciones aprobadas"}`, `curso_id ${c.id}`,
            ].filter(Boolean).join(" · "),
            ...ediciones.filter((e) => e.courseId === c.id).map((e) => [
              `  - ${e.title ? ajeno(e.title) : "Edición"}`, fechaYHora(e.startDateTime), ajeno(e.locationName), pesos(e.priceArs), ESTADO_EDICION[e.status],
              e.status !== "CANCELLED" && `${e.availableSpots} ${e.availableSpots === 1 ? "lugar libre" : "lugares libres"} de ${e.capacity}`, e.startDateTime < ctx.ahora() && "ya empezó", `edicion_id ${e.id}`,
            ].filter(Boolean).join(" · ")),
          ];
        }),
        "", `Se manejan desde ${appUrl()}/dashboard/courses`,
      ].join("\n"));
    });

    tool("inscriptos_del_curso", {
      title: "Inscriptos de un curso",
      description: "Las inscripciones de un curso que vendió este estudio, por estado del pago. Quien administra ve además la lista con el nombre de cada persona (y el correo y el WhatsApp si ve Clientes).",
      inputSchema: {
        curso_id: id("El curso_id de buscar_cursos"),
        edicion_id: id("El edicion_id de buscar_cursos, para ver una sola edición").optional(),
        limite,
        saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ curso_id, edicion_id, limite: cuantos, saltear: salto }) => {
      const curso = await prisma.course.findFirst({ where: { id: curso_id, workspaceId }, select: { id: true, title: true } });
      if (!curso) return error("No encontré ese curso.");
      const ediciones = await prisma.courseInstance.findMany({ where: { courseId: curso.id }, select: { id: true, title: true, startDateTime: true } });
      if (edicion_id && !ediciones.some((e) => e.id === edicion_id)) return error("No encontré esa edición en el curso.");
      const base = { courseId: curso.id, ...(edicion_id ? { courseInstanceId: edicion_id } : {}) };
      // Un pago abandonado queda «pendiente» para siempre: sólo cuentan los recientes, como en Cobros de cursos.
      const where = { ...base, workspaceId, OR: [{ paymentStatus: "APPROVED" as const }, { paymentStatus: "PENDING" as const, createdAt: { gte: desdePendientesVigentes(ctx.ahora()) } }] };
      const [aprobadas, total, deOtros] = await Promise.all([
        prisma.courseEnrollment.count({ where: { ...base, workspaceId, paymentStatus: "APPROVED" } }),
        prisma.courseEnrollment.count({ where }),
        prisma.courseEnrollment.count({ where: { ...base, workspaceId: { not: workspaceId }, paymentStatus: "APPROVED" } }),
      ]);
      const cabeza = [
        AVISO_AJENO, "", `${ajeno(curso.title)}: ${aprobadas} ${aprobadas === 1 ? "aprobada" : "aprobadas"} y ${total - aprobadas} con el pago pendiente de las últimas ${HORAS_PENDIENTE_VIGENTE} horas.`,
        ...(deOtros > 0 ? [`Además, ${deOtros} ${deOtros === 1 ? "aprobada que vendió" : "aprobadas que vendieron"} otros estudios: ocupan lugar, pero sus datos son de quien las vendió.`] : []),
      ];
      // Los nombres de los alumnos sólo se muestran en pantallas de dueño o administrador (Cursos compartidos).
      if (!puede(persona.role, "configurar")) return ok([...cabeza, "", "La lista con los nombres la ve quien administra el estudio."].join("\n"));
      if (total === 0) return ok(cabeza.join("\n"));
      const veContacto = puede(persona.acceso, "ver", CLIENTS_MODULE_KEY);
      const filas = await prisma.courseEnrollment.findMany({
        where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: cuantos, skip: salto,
        select: { id: true, name: true, email: true, whatsapp: true, courseInstanceId: true, paymentStatus: true, paymentMethod: true, createdAt: true },
      });
      const edicion = new Map(ediciones.map((e) => [e.id, e]));
      return ok([
        ...cabeza, "", `Inscriptos: ${total}${tramo(total, cuantos, salto)}.`,
        ...filas.map((f) => {
          const e = f.courseInstanceId ? edicion.get(f.courseInstanceId) : undefined;
          return [
            `- ${ajeno(f.name)}`, FORMA[f.paymentMethod] ?? ESTADO_DE_PAGO[f.paymentStatus] ?? f.paymentStatus, e && `${e.title ? `${ajeno(e.title)}, ` : ""}${fechaYHora(e.startDateTime)}`,
            `se anotó el ${fechaYHora(f.createdAt)}`, veContacto && ajeno(f.email), veContacto && ajeno(f.whatsapp),
          ].filter(Boolean).join(" · ");
        }),
      ].join("\n"));
    });
  }

  if (puedeVerAgenda(persona)) {
    tool("turnos_libres", {
      title: "Turnos libres",
      description: "Los horarios libres de un tipo de turno, los mismos que ofrece la página pública de turnos (descuenta la Agenda y el Google Calendar conectado). No reserva nada.",
      inputSchema: {
        tipo: z.string().trim().min(1).max(120).optional().describe("Nombre del tipo de turno; sin esto, si hay varios, los lista"),
        desde: FECHA.optional().describe("Primer día, AAAA-MM-DD"),
        hasta: FECHA.optional().describe("Último día, AAAA-MM-DD"),
        dias: z.number().int().min(1).max(31).default(7).describe("Cuántos días con lugar mostrar"),
      },
      annotations: SOLO_LEE,
    }, async ({ tipo, desde, hasta, dias }) => {
      if ((desde && !diaExiste(desde)) || (hasta && !diaExiste(hasta))) return error("Esa fecha no existe.");
      if (desde && hasta && desde > hasta) return error("La fecha «desde» es posterior a «hasta».");
      const sitio = await prisma.fotofficeWorkspaceBranding.findFirst({ where: { workspaceId }, select: { publicSlug: true } });
      const negocio = sitio?.publicSlug ? await negocioPorSlug(sitio.publicSlug) : null;
      const tipos = negocio ? (await tiposPublicados(workspaceId)).map((t) => ({ ...t, nombre: t.name })) : [];
      if (!negocio || tipos.length === 0) return ok("El estudio no tiene turnos publicados. Se configuran en Configuración → Agenda.");
      let t = tipos[0];
      if (tipo) {
        const e = elegir(tipos, tipo, "el tipo de turno");
        if (!e.ok) return error(e.error);
        t = e.valor;
      } else if (tipos.length > 1) {
        return ok(["Hay varios tipos de turno. Volvé a pedirlo con «tipo»:", ...tipos.map((x) => `- ${ajeno(x.name)} · ${x.durationMinutes} minutos · ${ETIQUETA_MODALIDAD[x.modality]}`)].join("\n"));
      }
      const ajustes = await leerAjustesTurnos(workspaceId);
      const h = await horariosPublicos(negocio, t, ajustes, ctx.ahora());
      if (!h.ok) return error("No puedo decir qué hay libre: Google Calendar está conectado y no responde. Probá en un rato o revisá la conexión en Configuración.");
      const libres = h.dias.filter((d) => (!desde || d.ymd >= desde) && (!hasta || d.ymd <= hasta));
      const reglas = `Se ofrecen turnos hasta ${ajustes.maxAdvanceDays} días para adelante${ajustes.minAdvanceHours > 0 ? ` y con ${ajustes.minAdvanceHours} horas de anticipación` : ""}.`;
      const titulo = `${ajeno(t.name)} · ${t.durationMinutes} minutos · ${ETIQUETA_MODALIDAD[t.modality]}`;
      if (libres.length === 0) return ok(`${titulo}: no hay lugar en esas fechas. ${reglas}`);
      return ok([
        titulo, ...libres.slice(0, dias).map((d) => `- ${d.etiqueta} (${d.ymd}): ${d.horarios.map((x) => x.hora).join(", ")}`),
        ...(libres.length > dias ? [`Hay ${libres.length - dias} días más con lugar: pedilos con «desde» o más «dias».`] : []), "", `${reglas} Los horarios son de Argentina.`,
      ].join("\n"));
    });
  }
}
