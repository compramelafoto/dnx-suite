import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { puedeGestionarContratos, puedeVerContratos } from "@/lib/contratos/acceso";
import { leerAjustesContratos } from "@/lib/contratos/ajustes";
import { ESTADOS_CONTRATO, ETIQUETA_ESTADO_CONTRATO, esEstadoContrato, MAX_MOTIVO } from "@/lib/contratos/constantes";
import { resolverContratantes } from "@/lib/contratos/contratantes";
import { anular, generarContrato, variablesVaciasDelBorrador } from "@/lib/contratos/contratos";
import { TEXTOS_CONTRATO_INICIALES } from "@/lib/contratos/correos";
import { enviar, enviarCorreoAlFirmante, reenviarEnlace } from "@/lib/contratos/envio";
import { ETIQUETA_ESTADO_FIRMANTE, estadoDeFirmante } from "@/lib/contratos/ficha-etiquetas";
import { huellaTexto } from "@/lib/contratos/huella";
import { listarPlantillas } from "@/lib/contratos/plantillas";
import { VARIABLES_CONTRATO } from "@/lib/contratos/variables";
import { contratantesSinCorreo, revisarTextoFinal } from "@/lib/contratos/versiones";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CORREO_APAGADO, correoAutomatico, verCorreo } from "./correo-automatico";
import { CAMBIA, CONFIRMAR, contiene, DA_DE_BAJA, DIRECTO, elegir, enDosPasos, id, LE_LLEGA_AL_CLIENTE, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Contratos. El enlace para firmar es personal: lo manda FOTOFFICE y no sale nunca por acá. */

const NO_EXISTE = "No encontré ese contrato.";
const contratoId = id("El contrato_id de buscar_contratos, o el número del contrato");
const enlace = (c: string) => `${appUrl()}/contratos/${c}`;
const dia = (d: Date) => fechaLegible(diaYMinuto(d).fecha);
const persona = (nombre: string, correo: string | null) => ajeno(`${nombre} (${correo ?? "sin correo"})`);
/** Quien tiene que firmar todavía no lo hizo. */
const ESPERANDO = ["ENVIADO", "FIRMADO_PARCIAL"];
const TOPE_LECTURA = 500;

const SELECT = {
  id: true, number: true, name: true, status: true, clientId: true, pedidoId: true, currentVersionId: true, sentAt: true, signedAt: true, manualSignedAt: true,
} as const;
const SELECT_FIRMANTE = {
  id: true, versionId: true, orden: true, name: true, email: true, viewedAt: true, verifiedAt: true, signedAt: true, rejectedAt: true, rejectReason: true, tokenExpiresAt: true,
} as const;

const etiqueta = (status: string) => (esEstadoContrato(status) ? ETIQUETA_ESTADO_CONTRATO[status] : status);
/** Los datos que quedaron en blanco, como los nombra la pantalla. */
const faltantes = (claves: string[]) => [...new Set(claves)].map((k) => VARIABLES_CONTRATO.find((v) => v.clave === k)?.etiqueta ?? k).join(", ");

export function registrarContratos(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId } = ctx.persona;
  if (!puedeVerContratos(ctx.persona)) return;

  const firmantesDe = (versiones: string[]) =>
    prisma.fotofficeContratoFirmante.findMany({ where: { workspaceId, versionId: { in: versiones } }, orderBy: [{ orden: "asc" }], select: SELECT_FIRMANTE });

  tool("buscar_contratos", {
    title: "Buscar contratos",
    description: "Los contratos, primero los más nuevos: por cliente, número o pedido, por estado, o sólo los que esperan una firma. Con cada uno, quién firmó y quién no.",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional().describe("Cliente, firmante, número de contrato o de pedido"), cliente_id: id("cliente_id").optional(),
      estado: z.enum(ESTADOS_CONTRATO).optional(), sin_firmar: z.boolean().optional().describe("Sólo los enviados a los que les falta una firma"), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, cliente_id, estado, sin_firmar, limite: cuantos, saltear: desde }) => {
    // Los suyos: donde es el contacto del contrato, el del pedido o el otro contratante.
    const suyos = cliente_id
      ? await Promise.all([
          prisma.fotofficePedido.findMany({ where: { workspaceId, clientId: cliente_id }, select: { id: true } }),
          prisma.fotofficePedidoContratante.findMany({ where: { workspaceId, clientId: cliente_id }, select: { pedidoId: true } }),
        ])
      : null;
    const todos = await prisma.fotofficeContrato.findMany({
      where: {
        workspaceId,
        AND: [
          ...(estado ? [{ status: estado }] : []), ...(sin_firmar ? [{ status: { in: ESPERANDO } }] : []),
          ...(suyos ? [{ OR: [{ clientId: cliente_id }, { pedidoId: { in: [...suyos[0].map((p) => p.id), ...suyos[1].map((p) => p.pedidoId)] } }] }] : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: TOPE_LECTURA, select: SELECT,
    });
    const [clientes, pedidos, firmantes] = await Promise.all([
      prisma.client.findMany({ where: { workspaceId, id: { in: todos.map((c) => c.clientId) } }, select: { id: true, firstName: true, lastName: true, businessName: true } }),
      prisma.fotofficePedido.findMany({ where: { workspaceId, id: { in: todos.map((c) => c.pedidoId) } }, select: { id: true, number: true } }),
      firmantesDe(todos.flatMap((c) => c.currentVersionId ?? [])),
    ]);
    const nombre = new Map(clientes.map((c) => [c.id, nombreDeContacto(c)]));
    const numero = new Map(pedidos.map((p) => [p.id, p.number]));
    const filas = todos
      .map((c) => ({ ...c, cliente: nombre.get(c.clientId) ?? "Sin nombre", pedido: numero.get(c.pedidoId) ?? "", firman: firmantes.filter((f) => f.versionId === c.currentVersionId) }))
      .filter((c) => !texto || contiene([c.number, c.name, c.cliente, c.pedido, ...c.firman.map((f) => f.name)].join(" "), texto));
    const corte = todos.length >= TOPE_LECTURA ? [`Miré los ${TOPE_LECTURA} contratos más nuevos: para uno más viejo, buscá por cliente_id.`] : [];
    if (filas.length === 0) return ok(["No encontré contratos así.", ...corte].join(" "));
    const ahora = ctx.ahora();
    return ok([
      AVISO_AJENO, "", `${filas.length} contratos${tramo(filas.length, cuantos, desde)}:`, ...corte,
      ...filas.slice(desde, desde + cuantos).flatMap((c) => {
        const espera = ESPERANDO.includes(c.status);
        return [
          [
            `- ${c.number} · ${ajeno(c.cliente)} · ${limpio(c.name)} · pedido ${c.pedido} · ${etiqueta(c.status)}`, c.sentAt && `enviado ${dia(c.sentAt)}`,
            c.signedAt && `firmado ${dia(c.signedAt)}${c.manualSignedAt ? " en papel" : ""}`, `contrato_id ${c.id}`, enlace(c.id),
          ].filter(Boolean).join(" · "),
          ...(espera || c.status === "RECHAZADO" ? c.firman : []).map((f) => {
            const falta = espera && !f.signedAt && !f.rejectedAt;
            return [
              `  ${falta ? "Falta que firme" : "Firmante"}: ${persona(f.name, f.email)}`, ETIQUETA_ESTADO_FIRMANTE[estadoDeFirmante(f)], f.rejectReason && `motivo: ${ajeno(f.rejectReason)}`,
              falta && f.tokenExpiresAt <= ahora ? "el enlace VENCIÓ, hay que reenviarlo" : null, falta && `firmante_id ${f.id}`,
            ].filter(Boolean).join(" · ");
          }),
        ];
      }),
    ].join("\n"));
  });

  if (!puedeGestionarContratos(ctx.persona)) return;

  /** Un contrato del estudio, por id o por número, con quienes firman la versión vigente. */
  async function leer(ref: string) {
    const c = await prisma.fotofficeContrato.findFirst({ where: { workspaceId, OR: [{ id: ref }, { number: ref }] }, select: { ...SELECT, bodyText: true } });
    if (!c) return null;
    const [cliente, firman] = await Promise.all([
      prisma.client.findFirst({ where: { workspaceId, id: c.clientId }, select: { firstName: true, lastName: true, businessName: true } }),
      c.currentVersionId ? firmantesDe([c.currentVersionId]) : [],
    ]);
    return { ...c, cliente: nombreDeContacto(cliente), firman };
  }

  tool("crear_contrato", {
    title: "Crear un contrato",
    description: "Arma el contrato de un pedido con una plantilla del estudio. Queda en borrador: no le llega a nadie hasta que se manda con enviar_contrato. Avisa qué datos faltan. Si hay más de una plantilla y no se eligió, las muestra." + DIRECTO,
    inputSchema: {
      pedido_id: id("El pedido_id de buscar_pedidos, o el número del pedido"), plantilla: z.string().trim().min(1).max(120).optional().describe("El nombre de la plantilla"),
      crear_otro: z.boolean().optional().describe("true sólo si la persona quiere otro contrato además del que ya hay"),
    },
    annotations: CAMBIA,
  }, async ({ pedido_id, plantilla, crear_otro }) => {
    const pedido = await prisma.fotofficePedido.findFirst({ where: { workspaceId, OR: [{ id: pedido_id }, { number: pedido_id }] }, select: { id: true, number: true } });
    if (!pedido) return error("No encontré ese pedido.");
    const lista = (await listarPlantillas(ctx.persona)).filter((p) => p.isActive).map((p) => ({ id: p.id, nombre: p.name }));
    if (lista.length === 0) return error("El estudio no tiene plantillas de contrato. Quien administra las carga en Configuración → Contratos.");
    if (!plantilla && lista.length > 1) return error(`Elegí una plantilla: ${lista.map((p) => p.nombre).join(", ")}.`);
    const t = plantilla ? elegir(lista, plantilla, "la plantilla") : { ok: true as const, valor: lista[0] };
    if (!t.ok) return error(t.error);
    const ya = await prisma.fotofficeContrato.findFirst({
      where: { workspaceId, pedidoId: pedido.id, templateId: t.valor.id, status: { notIn: ["ANULADO", "RECHAZADO"] } }, orderBy: [{ createdAt: "desc" }], select: { id: true, number: true, status: true },
    });
    if (ya && !crear_otro) return error(`No creé otro: el pedido ${pedido.number} ya tiene el contrato ${ya.number} con esa plantilla (${etiqueta(ya.status).toLowerCase()}). contrato_id ${ya.id}. Si la persona quiere uno más, pedilo con crear_otro: true.`);
    const firman = await resolverContratantes(workspaceId, pedido.id);
    if (!firman || firman.length === 0) return error(`No lo creé: el pedido ${pedido.number} no tiene contratante. Elegilo en ${appUrl()}/pedidos/${pedido.id}`);
    const r = await generarContrato(ctx.persona, pedido.id, t.valor.id, ctx.ahora());
    if (!r.ok) return error(`No lo creé: ${r.error}`);
    const sinCorreo = contratantesSinCorreo(firman);
    const falta = [
      ...(r.vacias.length > 0 ? [`Quedaron en blanco: ${faltantes(r.vacias)}. Cargá los datos y después tocá «Actualizar datos» en la pantalla del contrato.`] : []),
      ...(sinCorreo.length > 0 ? [`Para mandarlo a firmar falta el correo de: ${sinCorreo.map((c) => ajeno(c.nombre)).join(", ")}.`] : []),
      ...((await leerAjustesContratos(workspaceId)).companyName?.trim() ? [] : ["Para mandarlo a firmar falta el nombre de la empresa, en Configuración → Contratos."]),
    ];
    return hecho([
      `Listo: el contrato ${r.numero} del pedido ${pedido.number} quedó en borrador. Todavía no le llegó a nadie.`, AVISO_AJENO, "",
      `Firman: ${firman.map((c) => persona(c.nombre, c.email)).join(", ")}.`, ...falta, `Conviene leerlo antes de mandarlo: ${enlace(r.id)}`, `contrato_id ${r.id}`,
    ].join("\n"), `Contrato ${r.numero} en borrador para el pedido ${pedido.number}`);
  });

  tool("enviar_contrato", {
    title: "Mandar un contrato a firmar",
    description: "Le manda por correo a cada firmante su enlace para firmar. Si el contrato ya se había mandado, les reenvía el enlace a los que todavía no firmaron: sirve de recordatorio." + PASOS,
    inputSchema: { contrato_id: contratoId, firmante_id: id("El firmante_id de buscar_contratos, para reenviarle a uno solo").optional(), ...CONFIRMAR },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ contrato_id, firmante_id, confirmar, codigo }) => {
    const c = await leer(contrato_id);
    if (!c) return error(NO_EXISTE);
    const nuevo = c.status === "BORRADOR";
    if (c.status === "RECHAZADO") return error(`Lo rechazaron: hay que revisar el texto y volver a mandarlo desde la pantalla. ${enlace(c.id)}`);
    if (!nuevo && !ESPERANDO.includes(c.status)) return error(`No se puede mandar: está ${etiqueta(c.status).toLowerCase()}.`);
    if (nuevo && firmante_id) return error("Todavía no se mandó: la primera vez les llega a todos los que firman. Pedilo sin firmante_id.");
    const correo = await correoAutomatico(workspaceId, "CONTRATO_ENVIO", TEXTOS_CONTRATO_INICIALES.CONTRATO_ENVIO);
    if (!correo) return error(CORREO_APAGADO);
    const titulo = `el contrato ${c.number} de ${ajeno(c.cliente)} (${limpio(c.name)})`;

    /** Manda el correo a cada uno y cuenta a quién le salió y a quién no. */
    const mandar = async (a: { id: string; nombre: string; correo: string }[], fallados: string[] = []) => {
      const salieron: string[] = [];
      for (const f of a) ((await enviarCorreoAlFirmante(workspaceId, f.id, { ahora: ctx.ahora })) ? salieron : fallados).push(persona(f.nombre, f.correo));
      const estado = nuevo ? "El contrato quedó enviado a firmar. " : "";
      if (fallados.length === 0) return hecho(`Listo: le mandé el enlace para firmar a ${salieron.join(", ")}.`, `Contrato ${c.number} ${nuevo ? "enviado a firmar" : "reenviado"} (${salieron.length} correos)`);
      return {
        ...hecho(`${estado}El correo NO salió para ${fallados.join(", ")}.${salieron.length > 0 ? ` Sí salió para ${salieron.join(", ")}.` : ""} Probá de nuevo en un rato con enviar_contrato, con el firmante_id de quien no lo recibió.`, `Contrato ${c.number}: ${fallados.length} correos no salieron`),
        isError: true,
      };
    };

    if (nuevo) {
      const texto = revisarTextoFinal(c.bodyText);
      if (!texto.ok) return error(`No se puede mandar: ${texto.error} ${enlace(c.id)}`);
      const [firman, ajustes, vacias] = await Promise.all([resolverContratantes(workspaceId, c.pedidoId), leerAjustesContratos(workspaceId), variablesVaciasDelBorrador(workspaceId, c.id, ctx.ahora())]);
      if (!firman || firman.length === 0) return error("No se puede mandar: el pedido no tiene contratante.");
      const sinCorreo = contratantesSinCorreo(firman);
      if (sinCorreo.length > 0) return error(`No se puede mandar: falta un correo válido de ${sinCorreo.map((f) => ajeno(f.nombre)).join(", ")}. Cargalo en su ficha.`);
      if (!ajustes.companyName?.trim()) return error("No se puede mandar: falta el nombre de la empresa, en Configuración → Contratos.");
      return enDosPasos(ctx, "enviar_contrato", { confirmar, codigo }, {
        datos: { contrato: c.id }, antes: { estado: c.status, texto: huellaTexto(c.bodyText), firman: firman.map((f) => [f.clientId, f.nombre, f.email]), vacias, correo },
        resumen: [
          `Mandar a firmar ${titulo}. Les llega un correo con su enlace personal a:`, ...firman.map((f) => `- ${persona(f.nombre, f.email)}`),
          ...(vacias.length > 0 ? [`OJO, hay datos sin completar: ${faltantes(vacias)}.`] : []),
          `Desde ahí el texto ya no se edita. Para leerlo antes: ${enlace(c.id)}`, "", ...verCorreo(correo),
        ].join("\n"),
        hacer: async () => {
          // Los datos en blanco ya se mostraron en el resumen, y si cambian el código no sirve.
          const r = await enviar(ctx.persona, c.id, { confirmarVacias: true }, { ahora: ctx.ahora });
          if (!r.ok) return error(`No lo mandé: ${r.error}`);
          return mandar(r.firmantes.map((f) => {
            const x = firman.find((y) => y.orden === f.orden)!;
            return { id: f.id, nombre: x.nombre, correo: x.email! };
          }));
        },
      });
    }

    const faltan = c.firman.filter((f) => !f.signedAt && !f.rejectedAt && (!firmante_id || f.id === firmante_id));
    if (faltan.length === 0) return error(firmante_id ? "Ese firmante no está en el contrato, o ya firmó." : "No queda nadie por firmar.");
    return enDosPasos(ctx, "enviar_contrato", { confirmar, codigo }, {
      datos: { contrato: c.id, firmante_id: firmante_id ?? null },
      antes: { estado: c.status, version: c.currentVersionId, faltan: faltan.map((f) => [f.id, f.name, f.email, f.tokenExpiresAt.toISOString()]), correo },
      resumen: [
        `Reenviar el enlace para firmar ${titulo}${c.sentAt ? `, que se mandó el ${dia(c.sentAt)}` : ""}. Les llega un correo a:`, ...faltan.map((f) => `- ${persona(f.name, f.email)}`),
        "El enlace es nuevo y vale 30 días: el que tenían deja de andar.", "", ...verCorreo(correo),
      ].join("\n"),
      hacer: async () => {
        const listos: { id: string; nombre: string; correo: string }[] = [];
        const fallados: string[] = [];
        let motivo = "";
        for (const f of faltan) {
          const r = await reenviarEnlace(ctx.persona, f.id, { ahora: ctx.ahora, venceAntes: f.tokenExpiresAt });
          if (r.ok) listos.push({ id: f.id, nombre: f.name, correo: f.email });
          else { fallados.push(persona(f.name, f.email)); motivo = r.error; }
        }
        return listos.length === 0 ? error(`No lo reenvié: ${motivo}`) : mandar(listos, fallados);
      },
    });
  });

  tool("anular_contrato", {
    title: "Anular un contrato",
    description: "Anula un contrato que todavía no firmaron todos: los enlaces para firmar dejan de andar. No se borra ni se le avisa a nadie. Uno ya firmado no se puede anular." + PASOS,
    inputSchema: { contrato_id: contratoId, motivo: z.string().trim().min(1).max(MAX_MOTIVO).describe("Por qué se anula; queda en el contrato"), ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ contrato_id, motivo, confirmar, codigo }) => {
    const c = await leer(contrato_id);
    if (!c) return error(NO_EXISTE);
    if (c.status === "ANULADO") return ok("Ese contrato ya estaba anulado. No cambié nada.");
    if (c.status === "FIRMADO") return error("Ese contrato ya está firmado: no se puede anular.");
    const firmaron = c.firman.filter((f) => f.signedAt);
    return enDosPasos(ctx, "anular_contrato", { confirmar, codigo }, {
      datos: { contrato: c.id, motivo }, antes: { estado: c.status, version: c.currentVersionId, firmaron: firmaron.map((f) => f.id) },
      resumen: [
        `Anular el contrato ${c.number} de ${ajeno(c.cliente)} (${etiqueta(c.status).toLowerCase()}). Motivo: ${limpio(motivo)}`,
        ...(ESPERANDO.includes(c.status) ? ["Los enlaces para firmar dejan de andar. FOTOFFICE no le avisa al cliente."] : []),
        ...(firmaron.length > 0 ? [`Ya lo había firmado: ${firmaron.map((f) => ajeno(f.name)).join(", ")}.`] : []), "No se puede deshacer: habría que hacer otro contrato.",
      ].join("\n"),
      hacer: async () => {
        const r = await anular(ctx.persona, c.id, motivo, ctx.ahora());
        return r.ok ? hecho("Listo: quedó anulado.", `Contrato ${c.number} de ${limpio(c.cliente)} anulado: ${limpio(motivo)}`) : error(`No se pudo: ${r.error}`);
      },
    });
  });
}
