import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { appUrl } from "@/lib/app-url";
import { COMMUNICATIONS_MODULE_KEY } from "@/lib/communications/constants";
import { loadAudience } from "@/lib/mailing/campaigns";
import { MESSAGE_STATUS_LABEL } from "@/lib/mailing/constants";
import { MESSAGE_LIMITS, parseMessageForm, toArgentinaInputValue } from "@/lib/mailing/message-form";
import { sendMessageTrial } from "@/lib/mailing/message-trial";
import {
  approveMessage, backToDraft, countMessageAudience, createDraft, getMessage, linkedPostWarningFor, listMessages, MESSAGE_TOPIC, metricsByCampaign, precondiciones, saveDraft, submitMessage,
} from "@/lib/mailing/messages";
import { getMailingSettings } from "@/lib/mailing/settings";
import { percent } from "@/lib/mailing/webhook-events";
import { ESPECIALIDADES } from "@/lib/membership/specialties";
import { ajeno, error, fechaYHora, hecho, limpio, ok, type CtxConector, type Registrar, type Salida } from "./comun";
import { CAMBIA, CONFIRMAR, contiene, DIRECTO, elegir, enDosPasos, FECHA, HORA, id, instante, LE_LLEGA_AL_CLIENTE, limite, normal, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/**
 * Campañas de correo a los socios (Comunicación → Campañas). El circuito es el de la pantalla: borrador →
 * (aprobación de otra persona) → programada → enviada. Las casillas de los socios no salen nunca por acá.
 */

const NO_EXISTE = "No encontré esa campaña.";
const ESTADOS = ["DRAFT", "PENDING_APPROVAL", "SCHEDULED", "SENT"] as const;
const ACCIONES = ["probar", "enviar", "aprobar", "volver_a_borrador"] as const;
/** Las que mira `listMessages`. */
const TOPE_LECTURA = 100;
const LARGO_EN_RESUMEN = 6000;
const OTRA_PERSONA = "La tiene que aprobar otra persona, no quien la escribió.";

type Campana = NonNullable<Awaited<ReturnType<typeof getMessage>>>;

const cuantas = (n: number, una: string, varias = `${una}s`) => `${n} ${n === 1 ? una : varias}`;
const enlace = (c: string) => `${appUrl()}/comunicacion/campanas/${c}`;
const especialidades = ESPECIALIDADES.map((e) => ({ id: e.id as string, nombre: e.label as string }));

export function registrarCampanas(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  // Como en la pantalla: hasta para verlas hace falta gestionar Comunicación.
  if (!puede(persona.acceso, "operar", COMMUNICATIONS_MODULE_KEY)) return;

  const leerCategorias = async () =>
    (await prisma.memberCategory.findMany({ where: { workspaceId }, orderBy: [{ order: "asc" }], select: { id: true, name: true } })).map((c) => ({ id: c.id, nombre: c.name }));

  /** El envío que ya se creó para esta campaña, si alguna vez empezó a salir. */
  const envioDe = (campanaId: string) =>
    prisma.fotofficeEmailCampaign.findFirst({
      where: { workspaceId, messageId: campanaId }, select: { id: true, status: true, recipientsTotal: true, sentCount: true, failedCount: true },
    });
  const YA_EMPEZO = "El envío de esta campaña ya empezó y puede haberles llegado a algunos socios: no se puede cambiar ni volver a mandar. Miralo en la pantalla.";

  async function filtros(m: { categoryIds: string[]; specialties: string[] }): Promise<string> {
    const categorias = m.categoryIds.length > 0 ? await leerCategorias() : [];
    const cat = m.categoryIds.map((c) => limpio(categorias.find((x) => x.id === c)?.nombre ?? "una categoría que ya no existe"));
    const esp = m.specialties.map((e) => especialidades.find((x) => x.id === e)?.nombre ?? e);
    return [cat.length > 0 ? `categoría ${cat.join(" o ")}` : null, esp.length > 0 ? `especialidad ${esp.join(" o ")}` : null].filter(Boolean).join(", y ") || "todos los socios activos con correo";
  }
  const alcance = (n: number, bajas: number) =>
    `${cuantas(n, "socio")}${bajas > 0 ? ` (${cuantas(bajas, "no la recibe porque se dio de baja", "no la reciben porque se dieron de baja")} de estos correos)` : ""}`;

  /** Lo que lee el socio: asunto, texto, imagen y botón. */
  function contenido(m: Campana): string[] {
    const recortado = m.body.length > LARGO_EN_RESUMEN;
    return [
      `Asunto: ${m.subject.trim() ? ajeno(m.subject) : "(falta)"}`,
      `Texto${recortado ? ` (recortado: muestro ${LARGO_EN_RESUMEN} de ${m.body.length} letras; leelo entero en ${enlace(m.id)})` : " completo"}:`,
      ...m.body.slice(0, LARGO_EN_RESUMEN).split("\n").filter((l) => l.trim()).map(ajeno),
      ...(/\{\w+\}/.test(m.subject + m.body) ? ["({nombre} se cambia por el nombre de cada socio y {institucion} por el de la institución.)"] : []),
      ...(m.imageUrl ? [`Imagen: ${ajeno(m.imageUrl)}`] : []),
      ...(m.ctaLabel && m.ctaUrl ? [`Botón: ${ajeno(m.ctaLabel)} → ${ajeno(m.ctaUrl)}`] : []),
      "Al pie van la firma y el enlace para dejar de recibir estos correos.",
    ];
  }

  tool("buscar_campanas", {
    title: "Buscar campañas de correo",
    description:
      "Las campañas de correo a los socios: en qué estado está cada una, a cuántos les llegó y qué resultado tuvo. Con campana_id muestra una entera, con su texto y a cuántos les llegaría.",
    inputSchema: {
      campana_id: id("El campana_id, para ver una sola entera").optional(), texto: z.string().trim().min(2).max(100).optional().describe("Palabras del nombre o del asunto"),
      estado: z.enum(ESTADOS).optional().describe("DRAFT: borrador; PENDING_APPROVAL: esperando aprobación; SCHEDULED: programada; SENT: enviada"), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ campana_id, texto, estado, limite: cuantos, saltear: desde }) => {
    let filas: Campana[];
    let corte: string[] = [];
    if (campana_id) {
      const una = await getMessage(workspaceId, campana_id);
      if (!una) return error(NO_EXISTE);
      filas = [una];
    } else {
      const todas = await listMessages(workspaceId);
      if (todas.length >= TOPE_LECTURA) corte = [`Miré sólo las ${TOPE_LECTURA} campañas más nuevas: puede haber más viejas.`];
      filas = todas.filter((m) => (!estado || m.status === estado) && (!texto || contiene(`${m.name} ${m.subject}`, texto)));
      if (filas.length === 0) return ok(["No encontré campañas así.", ...corte].join(" "));
    }
    const pagina = campana_id ? filas : filas.slice(desde, desde + cuantos);
    const ids = pagina.flatMap((m) => (m.campaignId ? [m.campaignId] : []));
    const [envios, metricas] = await Promise.all([
      prisma.fotofficeEmailCampaign.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, status: true, recipientsTotal: true, sentCount: true, failedCount: true, optedOutCount: true } }),
      metricsByCampaign(ids),
    ]);
    const renglon = (m: Campana): string => {
      const e = envios.find((x) => x.id === m.campaignId);
      const r = e && metricas.get(e.id);
      return [
        `- ${ajeno(m.name)}${m.subject.trim() ? ` · asunto ${ajeno(m.subject)}` : ""}`, MESSAGE_STATUS_LABEL[m.status] ?? m.status,
        m.status === "SENT" && m.sentAt ? fechaYHora(m.sentAt) : m.scheduledAt ? `fecha elegida: ${fechaYHora(m.scheduledAt)}` : null,
        e ? `salió a ${e.sentCount} de ${cuantas(e.recipientsTotal, "socio")}` : null, e?.status === "SENDING" ? "todavía está saliendo" : null,
        e && e.failedCount > 0 ? cuantas(e.failedCount, "falló", "fallaron") : null,
        ...(e && r && e.sentCount > 0
          ? [cuantas(r.delivered, "entregado"), `${percent(r.opened, e.sentCount)} la abrió`, `${percent(r.clicked, e.sentCount)} hizo clic`, cuantas(r.bounced, "rebote")]
          : []),
        `campana_id ${m.id}`,
      ].filter(Boolean).join(" · ");
    };
    if (campana_id) {
      const m = filas[0]!;
      const a = m.status === "SENT" ? null : await countMessageAudience(workspaceId, m);
      return ok([
        renglon(m), `Dirigida a: ${await filtros(m)}`, ...(a ? [`Hoy le llegaría a ${alcance(a.recipients, a.optedOut)}.`] : []), ...contenido(m), "", `En FOTOFFICE: ${enlace(m.id)}`,
      ].join("\n"));
    }
    return ok([`${cuantas(filas.length, "campaña")}${tramo(filas.length, cuantos, desde)}:`, ...corte, ...pagina.map(renglon)].join("\n"));
  });

  tool("preparar_campana", {
    title: "Preparar una campaña de correo",
    description:
      "Crea un borrador de campaña de correo a los socios o, con campana_id, cambia sólo lo que le pases. No le llega a nadie: dice a cuántos les llegaría. Para mandarla está enviar_campana." + DIRECTO,
    inputSchema: {
      campana_id: id("La campaña a cambiar; sin esto se crea una nueva").optional(),
      nombre: z.string().trim().min(1).max(MESSAGE_LIMITS.name).optional().describe("Para reconocerla adentro; el socio no lo ve. Hace falta para crearla"),
      asunto: z.string().trim().max(MESSAGE_LIMITS.subject).optional(),
      texto: z.string().trim().max(MESSAGE_LIMITS.body).optional().describe("Párrafos separados por un renglón en blanco. {nombre} e {institucion} se completan solos. Sin firma: va sola"),
      imagen: z.string().trim().max(2000).nullable().optional().describe("Dirección https de una imagen; null la quita"),
      boton: z.object({ texto: z.string().trim().min(1).max(MESSAGE_LIMITS.ctaLabel), enlace: z.string().trim().min(1).max(2000) }).nullable().optional().describe("null lo quita"),
      categorias: z.array(z.string().trim().min(1).max(100)).max(50).optional().describe("Sólo a los socios de estas categorías, por nombre; [] es a todas"),
      especialidades: z.array(z.string().trim().min(1).max(100)).max(50).optional().describe("Sólo a los socios con estas especialidades; [] es a todas"),
      programar: z.object({ fecha: FECHA, hora: HORA }).nullable().optional().describe("Cuándo sale, en hora argentina, una vez enviada; null es en el momento de enviarla"),
      crear_otra: z.boolean().optional().describe("true si ya hay un borrador con ese nombre y la persona quiere otro igual"),
    },
    annotations: CAMBIA,
  }, async (a) => {
    let actual: Campana | null = null;
    if (a.campana_id) {
      actual = await getMessage(workspaceId, a.campana_id);
      if (!actual) return error(NO_EXISTE);
      if (actual.status === "SENT") return error("Esa campaña ya se envió: no se puede cambiar.");
      if (actual.status !== "DRAFT") return error(`Está ${(MESSAGE_STATUS_LABEL[actual.status] ?? actual.status).toLowerCase()}: sólo se cambia un borrador. Primero volvela a borrador con enviar_campana.`);
      if (await envioDe(actual.id)) return error(YA_EMPEZO);
    } else {
      if (!a.nombre) return error("Para crear una campaña hace falta un nombre.");
      const igual = (await listMessages(workspaceId)).find((m) => m.status === "DRAFT" && normal(m.name) === normal(a.nombre!));
      if (igual && a.crear_otra !== true) return error(`No creé nada: ya hay un borrador con ese nombre (campana_id ${igual.id}). Cambiá ése o, si la persona quiere otro, usá crear_otra: true.`);
    }

    // El formulario descarta callado lo que no conoce, y sin filtros la campaña va a todos: acá se rechaza.
    const categorias = await leerCategorias();
    const idsDe = (lista: { id: string; nombre: string }[], nombres: string[], que: string) => {
      const r: string[] = [];
      for (const n of nombres) {
        const e = elegir(lista, n, que);
        if (!e.ok) return e;
        r.push(e.valor.id);
      }
      return { ok: true as const, ids: r };
    };
    const cat = a.categorias ? idsDe(categorias, a.categorias, "la categoría") : { ok: true as const, ids: actual?.categoryIds ?? [] };
    if (!cat.ok) return error(cat.error);
    const esp = a.especialidades ? idsDe(especialidades, a.especialidades, "la especialidad") : { ok: true as const, ids: actual?.specialties ?? [] };
    if (!esp.ok) return error(esp.error);
    if (cat.ids.some((c) => !categorias.some((x) => x.id === c))) {
      return error("No cambié nada: esta campaña iba a una categoría que ya no existe. Decime en `categorias` a cuáles va ([] es a todas).");
    }
    if (esp.ids.some((e) => !especialidades.some((x) => x.id === e))) {
      return error("No cambié nada: esta campaña iba a una especialidad que ya no existe. Decime en `especialidades` a cuáles va ([] es a todas).");
    }
    if (a.programar) {
      const cuando = instante(a.programar.fecha, a.programar.hora);
      if (!cuando) return error("Ese día no existe.");
      if (cuando <= ctx.ahora()) return error("Esa fecha y hora ya pasó.");
    }

    const form = new FormData();
    const campos: Record<string, string> = {
      name: a.nombre ?? actual?.name ?? "", subject: a.asunto ?? actual?.subject ?? "", body: a.texto ?? actual?.body ?? "",
      imageUrl: (a.imagen === undefined ? actual?.imageUrl : a.imagen) ?? "",
      ctaLabel: (a.boton === undefined ? actual?.ctaLabel : a.boton?.texto) ?? "", ctaUrl: (a.boton === undefined ? actual?.ctaUrl : a.boton?.enlace) ?? "",
      scheduledAt: a.programar === undefined ? toArgentinaInputValue(actual?.scheduledAt ?? null) : a.programar ? `${a.programar.fecha}T${a.programar.hora}` : "",
    };
    for (const [k, v] of Object.entries(campos)) form.set(k, v);
    for (const c of cat.ids) form.append("categoryIds", c);
    for (const e of esp.ids) form.append("specialties", e);
    const r = parseMessageForm(form, new Set(categorias.map((c) => c.id)));
    if (!r.ok) return error(r.error);

    const campanaId = actual?.id ?? (await createDraft(workspaceId, persona.userId));
    if (!(await saveDraft(workspaceId, campanaId, r.fields))) return error("No se guardó: alguien la cambió recién. Fijate cómo está con buscar_campanas.");
    const m = await getMessage(workspaceId, campanaId);
    if (!m) return error("No se guardó: la campaña ya no existe.");
    const [n, aviso] = await Promise.all([countMessageAudience(workspaceId, m), linkedPostWarningFor(workspaceId, m, ctx.ahora())]);
    return hecho([
      `Listo: ${actual ? "guardé los cambios del" : "creé el"} borrador. Todavía no le llegó a nadie.`,
      `Nombre: ${ajeno(m.name)} · campana_id ${m.id}`, `Dirigida a: ${await filtros(m)}`,
      n.recipients > 0 ? `Le llegaría a ${alcance(n.recipients, n.optedOut)}.` : `OJO: hoy no le llegaría a nadie: ${alcance(0, n.optedOut)}.`,
      m.scheduledAt ? `Fecha elegida: ${fechaYHora(m.scheduledAt)}. Todavía no está programada: falta enviarla.` : "Sin fecha: sale en el momento en que se envíe.",
      ...contenido(m), ...(aviso ? [`OJO: ${aviso}`] : []), "", `Para seguir: mandate la prueba con enviar_campana (accion probar) o miralo en ${enlace(m.id)}`,
    ].join("\n"), `${actual ? "Cambió" : "Creó"} el borrador de campaña ${limpio(m.name)}`);
  });

  tool("enviar_campana", {
    title: "Enviar una campaña de correo",
    description:
      "Correo masivo real a los socios. accion: probar (se la manda sólo a la persona, en el momento), enviar (sale, queda programada o pide aprobación, según cómo esté), aprobar (la que escribió otra persona) o volver_a_borrador (frena una programada o en aprobación). Probar va directo; las demás:" + PASOS,
    inputSchema: {
      campana_id: id("El campana_id de buscar_campanas"), accion: z.enum(ACCIONES),
      prueba_revisada: z.boolean().optional().describe("Para enviar: true sólo si la persona dijo que recibió la prueba y la revisó"), ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ campana_id, accion, prueba_revisada, ...paso }) => {
    const m = await getMessage(workspaceId, campana_id);
    if (!m) return error(NO_EXISTE);
    const ahora = ctx.ahora();
    const nombre = limpio(m.name);

    if (accion === "probar") {
      const r = await sendMessageTrial(workspaceId, m, persona.userId);
      if (!r.ok) return error(`La prueba NO salió: ${r.error}`);
      return hecho(
        [`Listo: te mandamos la prueba a ${limpio(r.to)}, y a nadie más. Fijate que se vea bien antes de enviarla.`, ...(r.aviso ? [`OJO: ${r.aviso}`] : [])].join("\n"),
        `Se mandó la prueba de la campaña ${nombre}`,
      );
    }

    if (accion === "volver_a_borrador") {
      if (m.status === "SENT") return error("Esa campaña ya salió: no se puede frenar.");
      if (m.status === "DRAFT") return ok("Esa campaña ya es un borrador.");
      return enDosPasos(ctx, "enviar_campana", paso, {
        datos: { campana_id: m.id, accion },
        antes: { estado: m.status, fecha: m.scheduledAt, cambio: m.updatedAt },
        resumen: [
          `La campaña ${ajeno(m.name)} vuelve a borrador.`,
          m.status === "SCHEDULED" && m.scheduledAt ? `Estaba programada para el ${fechaYHora(m.scheduledAt)}: ya no sale sola.` : "Estaba esperando aprobación: el pedido se cae y hay que volver a enviarla.",
        ].join("\n"),
        hacer: async () =>
          (await backToDraft(workspaceId, m.id))
            ? hecho("Listo: volvió a borrador y no sale hasta que se envíe de nuevo.", `Volvió a borrador la campaña ${nombre}`)
            : error("No se pudo: puede que ya se haya enviado. Fijate con buscar_campanas."),
      });
    }

    const aprobar = accion === "aprobar";
    if (aprobar) {
      if (m.status !== "PENDING_APPROVAL") return error("Esa campaña no está esperando aprobación.");
      // La pantalla compara la cuenta. Acá, además, no vale aprobarse con otra cuenta de la misma persona.
      if (m.createdByUserId !== null && (m.createdByUserId === persona.userId || persona.cuentasPropias.includes(m.createdByUserId))) return error(OTRA_PERSONA);
    } else {
      if (m.status === "SENT") return error("Esa campaña ya se envió: no se manda dos veces.");
      if (m.status === "SCHEDULED") return error("Esa campaña ya está programada.");
      if (m.status !== "DRAFT") return error("Esa campaña está esperando que la apruebe otra persona (accion aprobar).");
    }
    if (await envioDe(m.id)) return error(YA_EMPEZO);
    const problema = await precondiciones(workspaceId, m);
    if (problema) return error(problema);
    if (!aprobar && m.scheduledAt && m.scheduledAt <= ahora) return error("La fecha programada ya pasó. Cambiala o quitala con preparar_campana.");
    if (!aprobar && prueba_revisada !== true) {
      return error("Antes de enviarla hay que revisar la prueba: mandásela a la persona con accion probar y, cuando diga que la recibió y está bien, usá prueba_revisada: true.");
    }

    const [ajustes, audiencia] = await Promise.all([
      getMailingSettings(workspaceId), loadAudience(workspaceId, MESSAGE_TOPIC, { categoryIds: m.categoryIds, specialties: m.specialties }),
    ]);
    const total = audiencia.recipients.length;
    if (total === 0) return error("Ningún socio cumple esos filtros (o todos se dieron de baja): no hay a quién mandarla.");

    const pideAprobacion = !aprobar && ajustes.requireApproval;
    const futura = m.scheduledAt && m.scheduledAt > ahora ? m.scheduledAt : null;
    const saleYa = !pideAprobacion && !futura;
    const aviso = await linkedPostWarningFor(workspaceId, { ctaUrl: m.ctaUrl, scheduledAt: futura }, ahora);
    if (saleYa && aviso) return error(aviso);

    const que = pideAprobacion
      ? `Queda ESPERANDO APROBACIÓN: la tiene que aprobar otra persona que gestione Comunicación. Hasta entonces no le llega a nadie. Cuando la aprueben, ${futura ? `sale el ${fechaYHora(futura)}` : "sale en ese momento"}, a ${alcance(total, audiencia.optedOut)}.`
      : futura
        ? `Queda PROGRAMADA: sale sola el ${fechaYHora(futura)} (con unos minutos de margen), a ${alcance(total, audiencia.optedOut)}. Los destinatarios se vuelven a calcular en ese momento.`
        : `Sale AHORA, un correo a cada uno de ${alcance(total, audiencia.optedOut)}. No se puede deshacer.`;
    return enDosPasos(ctx, "enviar_campana", paso, {
      datos: { campana_id: m.id, accion },
      antes: {
        estado: m.status, cambio: m.updatedAt, autor: m.createdByUserId, nombre: m.name, asunto: m.subject, texto: m.body, imagen: m.imageUrl, boton: [m.ctaLabel, m.ctaUrl],
        categorias: m.categoryIds, especialidades: m.specialties, fecha: m.scheduledAt, saleYa, aprobacion: ajustes.requireApproval, bajas: audiencia.optedOut, aviso,
        // Quiénes son, no sólo cuántos.
        audiencia: createHash("sha256").update(audiencia.recipients.map((r) => r.email).sort().join("\n")).digest("hex"),
      },
      resumen: [
        `${aprobar ? "APROBAR" : "ENVIAR"} la campaña ${ajeno(m.name)}`, que,
        ...(aprobar && m.scheduledAt && !futura ? [`OJO: la fecha elegida (${fechaYHora(m.scheduledAt)}) ya pasó, por eso sale apenas la apruebes.`] : []),
        `Dirigida a: ${await filtros(m)}`, ...(aviso ? [`OJO: ${aviso}`] : []), ...contenido(m),
      ].join("\n"),
      hacer: async () => {
        const r = aprobar ? await approveMessage(workspaceId, m.id, persona.userId, ahora) : await submitMessage(workspaceId, m.id, ahora);
        return resultado(m.id, nombre, aprobar, r);
      },
    });
  });

  /** Lo que pasó de verdad, leído de la base: un «Listo» sólo si no falló ninguno. */
  async function resultado(campanaId: string, nombre: string, aprobo: boolean, r: Awaited<ReturnType<typeof submitMessage>>): Promise<Salida & { registro?: string }> {
    const [e, m] = await Promise.all([envioDe(campanaId), getMessage(workspaceId, campanaId)]);
    const quien = `${aprobo ? "Aprobó" : "Envió"} la campaña ${nombre}`;
    if (!r.ok) return e ? error(`${r.error} OJO: ${YA_EMPEZO}`) : error(`No salió: ${r.error}`);
    if (!e) {
      return m?.status === "PENDING_APPROVAL"
        ? hecho("Listo: quedó esperando aprobación. La tiene que aprobar otra persona que gestione Comunicación; hasta entonces no sale.", `Pidió aprobación para la campaña ${nombre}`)
        : hecho("Listo: quedó programada. Sale sola a la hora elegida, con unos minutos de margen.", `${aprobo ? "Aprobó" : "Programó"} la campaña ${nombre}`);
    }
    const cuenta = `${e.sentCount} de ${cuantas(e.recipientsTotal, "socio")}`;
    const fallas = e.failedCount > 0 ? ` ${cuantas(e.failedCount, "correo falló", "correos fallaron")}.` : "";
    if (e.status === "SENDING") {
      return hecho(`En camino: por ahora salió a ${cuenta}.${fallas} El resto se sigue solo en los próximos minutos: no la mandes de nuevo. Fijate después con buscar_campanas.`, `${quien} (${cuenta} al momento)`);
    }
    if (e.failedCount > 0) {
      return { ...error(`Salió a ${cuenta}.${fallas} No se reintentan solos ni se puede volver a mandar: miralo en ${enlace(campanaId)}`), registro: `${quien}: salió a ${cuenta}` };
    }
    return hecho(`Listo: salió a ${cuenta}.`, `${quien} a ${cuantas(e.sentCount, "socio")}`);
  }
}
