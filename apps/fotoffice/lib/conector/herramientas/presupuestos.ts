import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { opcionesDeConsulta } from "@/lib/consultas/ficha";
import { fechaLegible } from "@/lib/equipo/fechas";
import { puedeGestionarPresupuestos, puedeVerPresupuestos, veCostos } from "@/lib/presupuestos/acceso";
import { alternativaElegidaId, alternativasGuardadas, definicionDe, itemsDeAlternativa } from "@/lib/presupuestos/alternativas";
import { condicionesDeCobro } from "@/lib/presupuestos/cobro";
import { ESTADOS_PRESUPUESTO, ETIQUETA_ESTADO, type Descuento, type ItemPresupuesto } from "@/lib/presupuestos/constantes";
import { ajustadosIniciales, firmaDelBorrador, itemDesdeProducto, itemLibre, itemsParaGuardar, nuevaClave, pesos } from "@/lib/presupuestos/editor";
import { catalogoParaEditor } from "@/lib/presupuestos/editor-datos";
import { enviarPresupuesto, opcionesDeEnvio } from "@/lib/presupuestos/envio";
import { crearPresupuesto, guardarBorrador, leerPresupuesto, listarPresupuestos, rechazarPresupuesto, type DetallePresupuesto } from "@/lib/presupuestos/presupuestos";
import { extrasDelWorkspace } from "@/lib/presupuestos/perfil-cobro";
import { crearNuevaVersion } from "@/lib/presupuestos/versiones";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, contiene, DA_DE_BAJA, DIRECTO, elegir, enDosPasos, id, LE_LLEGA_AL_CLIENTE, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Presupuestos. Lo que se arma es siempre un borrador: al cliente le llega sólo con enviar_presupuesto. */

const NO_EXISTE = "No encontré ese presupuesto.";
const presupuestoId = id("El presupuesto_id de buscar_presupuestos");
const enlace = (p: string) => `${appUrl()}/presupuestos/${p}`;

const ITEM = z.object({
  producto_id: id("El producto_id de buscar_productos: toma su nombre y su precio").optional(),
  nombre: z.string().trim().min(1).max(200).optional().describe("Obligatorio si no hay producto_id"),
  descripcion: z.string().trim().max(2000).optional(),
  cantidad: z.number().positive().max(100000).default(1),
  precio: z.number().min(0).max(999_999_999).optional().describe("Precio unitario en pesos; con producto_id, sólo si es distinto al de la lista"),
  opcional: z.boolean().optional().describe("Se muestra aparte y no suma al total"),
  opcion: z.string().trim().max(100).optional().describe("Si el presupuesto tiene opciones (Básico, Premium…), a cuál pertenece"),
});
type Item = z.infer<typeof ITEM>;
/** Uno nuevo no tiene opciones todavía. */
const ITEM_NUEVO = ITEM.omit({ opcion: true });

const TEXTOS = {
  condiciones: z.string().trim().max(4000).optional(),
  forma_de_pago: z.string().trim().max(4000).optional(),
  descuento: z.object({ tipo: z.enum(["PORCENTAJE", "MONTO"]), valor: z.number().min(0) }).nullable().optional().describe("Descuento sobre el total; null lo quita"),
};

export function registrarPresupuestos(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puedeVerPresupuestos(persona)) return;

  /** Lo que se ve de un presupuesto. Los costos y márgenes no salen nunca. */
  function detalle(p: DetallePresupuesto): string {
    const v = p.borrador ?? p.vigente;
    if (!v) return "Está vacío.";
    const opciones = alternativasGuardadas(v.totals);
    const items = v.items as ItemPresupuesto[];
    return [
      `Presupuesto ${p.numero ?? "sin número"} de ${ajeno(p.contacto)} · ${ETIQUETA_ESTADO[p.estado]}${p.validUntil ? ` · vence el ${fechaLegible(p.validUntil)}` : ""} · presupuesto_id ${p.id}`,
      p.borrador ? (p.vigente ? "Hay un borrador con cambios que el cliente todavía no vio. Es lo que sigue:" : "Es un borrador: el cliente todavía no lo vio.") : "Es lo que se le mandó al cliente.",
      "", `Ítems (${items.length}):`,
      ...items.map((i) => [
        `- ${ajeno(i.nombre)} · ${i.cantidad} × ${pesos(i.precioUnitario)}`, i.descuento ? `descuento ${i.descuento.tipo === "PORCENTAJE" ? `${i.descuento.valor} %` : pesos(i.descuento.valor)}` : null,
        i.opcional ? "opcional" : null, i.alternativaId ? `opción ${limpio(opciones.find((o) => o.id === i.alternativaId)?.nombre ?? "?")}` : null, `clave ${i.id}`,
      ].filter(Boolean).join(" · ")),
      "", ...(opciones.length > 0 ? opciones.map((o) => `Total de la opción ${limpio(o.nombre)}: ${pesos(o.totales.total)}`) : [`Total: ${pesos(v.totals.total)}${v.totals.descuentoGlobal > 0 ? ` (con ${pesos(v.totals.descuentoGlobal)} de descuento)` : ""}`]),
      ...(v.paymentProposal ? [`Forma de pago: ${ajeno(v.paymentProposal)}`] : []), ...(v.terms ? [`Condiciones: ${ajeno(v.terms.slice(0, 1500))}`] : []),
      enlace(p.id),
    ].join("\n");
  }

  tool("buscar_presupuestos", {
    title: "Buscar presupuestos",
    description: "Los presupuestos, primero los más nuevos: por nombre o número, estado, cliente o consulta.",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional(), estado: z.enum(ESTADOS_PRESUPUESTO).optional(),
      cliente_id: id("cliente_id").optional(), consulta_id: id("consulta_id").optional(), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, estado, cliente_id, consulta_id, limite: cuantos, saltear: desde }) => {
    const todas = await listarPresupuestos(persona, { estado, clientId: cliente_id, consultaLeadId: consulta_id }, { ahora: ctx.ahora });
    const filas = texto ? todas.filter((p) => contiene(`${p.contacto} ${p.numero ?? ""}`, texto)) : todas;
    const corte = todas.length >= 500 ? ["Miré los 500 más nuevos: para uno más viejo, buscá primero al cliente."] : [];
    if (filas.length === 0) return ok(["No encontré presupuestos así.", ...corte].join(" "));
    const pagina = filas.slice(desde, desde + cuantos);
    // Con varias opciones, el total guardado es sólo el de la principal: se muestra de cuánto a cuánto va, salvo que ya haya elegido.
    const vigentes = await prisma.fotofficePresupuesto.findMany({ where: { workspaceId, id: { in: pagina.map((p) => p.id) } }, select: { id: true, currentVersionId: true } });
    const versiones = await prisma.fotofficePresupuestoVersion.findMany({ where: { id: { in: vigentes.flatMap((v) => v.currentVersionId ?? []) } }, select: { id: true, presupuestoId: true, totals: true } });
    const importe = (p: (typeof filas)[number]) => {
      const totals = versiones.find((v) => v.presupuestoId === p.id)?.totals;
      const totales = alternativaElegidaId(totals) ? [] : alternativasGuardadas(totals).map((a) => a.totales.total);
      return totales.length > 1 ? `${totales.length} opciones, de ${pesos(Math.min(...totales))} a ${pesos(Math.max(...totales))}` : pesos(p.total);
    };
    return ok([AVISO_AJENO, "", `${filas.length} presupuestos${tramo(filas.length, cuantos, desde)}:`, ...corte, ...pagina.map((p) =>
      `- ${p.numero ?? "sin número"} · ${ajeno(p.contacto)} · ${ETIQUETA_ESTADO[p.estado]} · ${importe(p)}${p.validUntil ? ` · vence ${fechaLegible(p.validUntil)}` : ""}${p.tieneBorrador && p.estado !== "BORRADOR" ? " · con cambios sin mandar" : ""} · presupuesto_id ${p.id}`)].join("\n"));
  });

  tool("ver_presupuesto", {
    title: "Ver un presupuesto",
    description: "Los ítems, precios, total y condiciones de un presupuesto.",
    inputSchema: { presupuesto_id: presupuestoId },
    annotations: SOLO_LEE,
  }, async ({ presupuesto_id }) => {
    const p = await leerPresupuesto(persona, presupuesto_id, { ahora: ctx.ahora });
    return p ? ok(`${AVISO_AJENO}\n\n${detalle(p)}`) : error(NO_EXISTE);
  });

  if (!puedeGestionarPresupuestos(persona)) return;

  /** Los ítems pedidos, con el nombre y el precio del catálogo cuando salen de ahí. */
  async function armarItems(pedidos: Item[], opciones: { id: string; nombre: string }[]): Promise<{ ok: true; items: ItemPresupuesto[] } | { ok: false; error: string }> {
    const catalogo = pedidos.some((i) => i.producto_id) ? new Map((await catalogoParaEditor(workspaceId)).map((p) => [p.id, p])) : new Map();
    const items: ItemPresupuesto[] = [];
    for (const i of pedidos) {
      const producto = i.producto_id ? catalogo.get(i.producto_id) : null;
      if (i.producto_id && !producto) return { ok: false, error: "Uno de los productos no existe o está dado de baja. Buscalo de nuevo con buscar_productos." };
      if (!producto && !i.nombre) return { ok: false, error: "A un ítem le falta el nombre o el producto_id." };
      if (!producto && i.precio === undefined) return { ok: false, error: `Falta el precio de «${limpio(i.nombre!)}». Preguntáselo a la persona.` };
      const opcion = i.opcion ? elegir(opciones, i.opcion, "la opción") : null;
      if (opcion && !opcion.ok) return opcion;
      const base = producto ? itemDesdeProducto(producto, nuevaClave()) : itemLibre(nuevaClave());
      items.push({
        ...base, nombre: i.nombre ?? base.nombre, descripcion: i.descripcion ?? base.descripcion, cantidad: i.cantidad, precioUnitario: i.precio ?? base.precioUnitario,
        opcional: i.opcional ?? false, ...(opcion ? { alternativaId: opcion.valor.id } : {}),
      });
    }
    return { ok: true, items };
  }

  type Cambios = { items: (actuales: ItemPresupuesto[], ajustados: Set<string>, opciones: { id: string; nombre: string }[]) => Promise<{ ok: true; items: ItemPresupuesto[] } | { ok: false; error: string }>; condiciones?: string; forma_de_pago?: string; descuento?: Descuento | null; sinOpciones?: boolean };
  /** Guarda sobre el borrador, con el mismo control que el editor para no pisar lo que cambió otra persona. */
  async function guardar(p: DetallePresupuesto, c: Cambios): Promise<{ ok: true; p: DetallePresupuesto } | { ok: false; error: string }> {
    const b = p.borrador;
    if (!b) return { ok: false, error: "No hay un borrador para cambiar." };
    const actuales = b.items as ItemPresupuesto[];
    const opciones = alternativasGuardadas(b.totals);
    const ajustados = ajustadosIniciales(actuales);
    const r = await c.items(actuales, ajustados, opciones);
    if (!r.ok) return r;
    const g = await guardarBorrador(persona, p.id, {
      items: itemsParaGuardar(r.items, veCostos(persona), ajustados),
      descuento: c.descuento === undefined ? b.totals.descuento : c.descuento, condiciones: c.condiciones ?? b.terms, propuestaPago: c.forma_de_pago ?? b.paymentProposal,
      ...(c.sinOpciones ? { alternativas: [] } : {}),
    }, { ahora: ctx.ahora }, { version: p.updatedAt, firma: firmaDelBorrador(actuales, b.terms, b.paymentProposal, b.totals.descuento, opciones.map(definicionDe)) });
    if (!g.ok) return g;
    const nuevo = await leerPresupuesto(persona, p.id, { ahora: ctx.ahora });
    return nuevo ? { ok: true, p: nuevo } : { ok: false, error: NO_EXISTE };
  }

  tool("crear_presupuesto", {
    title: "Crear un presupuesto",
    description: "Arma un presupuesto en borrador para una consulta, un cliente o alguien nuevo. El cliente no lo ve hasta que se manda. Sin ítems, usa la propuesta modelo de la categoría si el estudio tiene una; con ítems, lleva sólo ésos. No inventes precios: usá buscar_productos o preguntá." + DIRECTO,
    inputSchema: {
      consulta_id: id("El consulta_id, si ya hay una consulta (lo habitual)").optional(),
      cliente_id: id("El cliente_id, si es cliente y no hay consulta").optional(),
      nombre: z.string().trim().min(2).max(120).optional().describe("Si es alguien nuevo"), telefono: z.string().trim().max(40).optional(), correo: z.string().trim().max(200).optional(),
      categoria: z.string().trim().max(100).optional().describe("Obligatoria si no hay consulta_id: 15 años, boda…"),
      items: z.array(ITEM_NUEVO).max(60).optional(), ...TEXTOS,
    },
    annotations: CAMBIA,
  }, async (d) => {
    // Los ítems se revisan antes de crear nada.
    const items = d.items ? await armarItems(d.items, []) : null;
    if (items && !items.ok) return error(items.error);
    let r: Awaited<ReturnType<typeof crearPresupuesto>>;
    if (d.consulta_id) {
      r = await crearPresupuesto(persona, { consultaLeadId: d.consulta_id }, { ahora: ctx.ahora });
    } else {
      if (!d.cliente_id && !d.nombre) return error("Decime para quién es: el consulta_id, el cliente_id o el nombre.");
      const c = elegir((await opcionesDeConsulta(workspaceId)).categorias, d.categoria ?? "", "la categoría");
      if (!d.categoria || !c.ok) return error(c.ok ? "Falta la categoría (15 años, boda…)." : c.error);
      r = await crearPresupuesto(persona, { nuevaConsulta: { contacto: d.cliente_id ? { clientId: d.cliente_id } : { nombre: d.nombre!, email: d.correo ?? null, telefono: d.telefono ?? null }, categoriaId: c.valor.id } }, { ahora: ctx.ahora });
    }
    if (!r.ok) return r.leadId ? { ...hecho(`Se creó la consulta (consulta_id ${r.leadId}) pero no el presupuesto: ${r.error}. Para reintentar, usá ese consulta_id.`, "Consulta creada sin presupuesto"), isError: true } : error(`No lo creé: ${r.error}`);
    let p = await leerPresupuesto(persona, r.presupuestoId, { ahora: ctx.ahora });
    if (!p) return error(NO_EXISTE);
    const registro = `Presupuesto ${p.numero ?? ""} en borrador para ${limpio(p.contacto)}`;
    if (items || d.condiciones !== undefined || d.forma_de_pago !== undefined || d.descuento !== undefined) {
      const g = await guardar(p, { condiciones: d.condiciones, forma_de_pago: d.forma_de_pago, descuento: d.descuento, sinOpciones: items !== null, items: async (actuales) => ({ ok: true, items: items ? items.items : actuales }) });
      if (!g.ok) return { ...hecho(`Creé el borrador ${p.numero ?? ""} pero no pude cargarle los datos: ${g.error}. Seguí con cambiar_presupuesto, sin crear otro. presupuesto_id ${p.id}`, `${registro} (sin los ítems)`), isError: true };
      p = g.p;
    }
    return hecho(`Listo: quedó en borrador, el cliente todavía no lo ve.\n\n${AVISO_AJENO}\n\n${detalle(p)}`, registro);
  });

  tool("cambiar_presupuesto", {
    title: "Cambiar un presupuesto",
    description: "Agrega, quita o cambia ítems, condiciones, forma de pago o descuento. Si ya se había mandado, los cambios quedan en una versión nueva que el cliente no ve hasta que se le manda. Antes mirá las claves de los ítems con ver_presupuesto." + DIRECTO,
    inputSchema: {
      presupuesto_id: presupuestoId,
      agregar: z.array(ITEM).max(60).optional(),
      quitar: z.array(z.string().max(100)).max(60).optional().describe("Las claves de los ítems a sacar"),
      cambiar: z.array(z.object({
        clave: z.string().max(100), nombre: z.string().trim().min(1).max(200).optional(), descripcion: z.string().trim().max(2000).optional(),
        cantidad: z.number().positive().max(100000).optional(), precio: z.number().min(0).max(999_999_999).optional(), opcional: z.boolean().optional(),
      })).max(60).optional(),
      ...TEXTOS,
    },
    annotations: CAMBIA,
  }, async ({ presupuesto_id, agregar = [], quitar = [], cambiar = [], ...textos }) => {
    if (agregar.length + quitar.length + cambiar.length === 0 && Object.values(textos).every((v) => v === undefined)) return error("Decime qué hay que cambiar del presupuesto.");
    let p = await leerPresupuesto(persona, presupuesto_id, { ahora: ctx.ahora });
    if (!p) return error(NO_EXISTE);
    // Se revisa sobre lo que hay antes de abrir una versión nueva: las claves se copian iguales.
    const claves = new Set(((p.borrador ?? p.vigente)?.items ?? []).map((i) => i.id));
    const falta = [...quitar, ...cambiar.map((c) => c.clave)].find((k) => !claves.has(k));
    if (falta) return error(`No hay un ítem con la clave ${limpio(falta)}. Mirá las claves de nuevo con ver_presupuesto.`);
    const nuevos = await armarItems(agregar, alternativasGuardadas((p.borrador ?? p.vigente)?.totals));
    if (!nuevos.ok) return error(nuevos.error);
    const abierta = !p.borrador;
    if (abierta) {
      const v = await crearNuevaVersion(persona, p.id);
      if (!v.ok) return error(`No lo cambié: ${v.error}`);
      p = await leerPresupuesto(persona, p.id, { ahora: ctx.ahora });
      if (!p) return error(NO_EXISTE);
    }
    const g = await guardar(p, {
      ...textos,
      items: async (actuales, ajustados) => ({
        ok: true,
        items: [
          ...actuales.filter((i) => !quitar.includes(i.id)).map((i) => {
            const c = cambiar.find((x) => x.clave === i.id);
            if (!c) return i;
            // Un precio puesto a mano en un ítem calculado deja de seguir al sugerido.
            if (c.precio !== undefined && i.modoPrecio === "CALCULO") ajustados.add(i.id);
            return { ...i, nombre: c.nombre ?? i.nombre, descripcion: c.descripcion ?? i.descripcion, cantidad: c.cantidad ?? i.cantidad, precioUnitario: c.precio ?? i.precioUnitario, opcional: c.opcional ?? i.opcional };
          }),
          ...nuevos.items,
        ],
      }),
    });
    if (!g.ok) return error(`No lo cambié: ${g.error}${abierta ? " Quedó abierta una versión nueva igual a la enviada; el cliente no la ve." : ""}`);
    return hecho(`Listo: lo cambié. El cliente no ve los cambios hasta que se lo mandes.\n\n${AVISO_AJENO}\n\n${detalle(g.p)}`, `Presupuesto ${g.p.numero ?? ""} de ${limpio(g.p.contacto)} cambiado`);
  });

  tool("enviar_presupuesto", {
    title: "Mandar un presupuesto",
    description: "Le manda el presupuesto al cliente por correo o WhatsApp, con una plantilla del estudio. Si hay más de una plantilla y no se eligió, las muestra." + PASOS,
    inputSchema: {
      presupuesto_id: presupuestoId, canal: z.enum(["EMAIL", "WHATSAPP"]), plantilla: z.string().trim().max(200).optional().describe("El nombre de la plantilla"),
      reenviar: z.boolean().optional().describe("true para volver a mandar el que ya se envió"), ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ presupuesto_id, canal, plantilla, reenviar = false, confirmar, codigo }) => {
    const [p, o] = await Promise.all([leerPresupuesto(persona, presupuesto_id, { ahora: ctx.ahora }), opcionesDeEnvio(persona, presupuesto_id, { ahora: ctx.ahora })]);
    if (!p || !o) return error(NO_EXISTE);
    if (o.bloqueo) return error(o.bloqueo);
    if (!o.hayBorrador && !reenviar) return error(o.puedeReenviar ? "Ese presupuesto ya se mandó y no tiene cambios. Si querés volver a mandarlo, pedilo con reenviar: true." : `No se puede mandar: está ${ETIQUETA_ESTADO[p.estado].toLowerCase()}.`);
    if (canal === "EMAIL" ? !o.destino.correo : !o.destino.whatsapp) return error(`El cliente no tiene ${canal === "EMAIL" ? "correo" : "un teléfono para WhatsApp"} cargado.`);
    const lista = o.plantillas.filter((t) => t.canal === canal);
    const t = plantilla ? elegir(lista, plantilla, "la plantilla") : lista.length === 1 ? { ok: true as const, valor: lista[0] } : { ok: false as const, error: `Elegí una plantilla: ${lista.map((x) => x.nombre).join(", ") || "no hay ninguna para ese canal, cargala en FOTOFFICE"}.` };
    if (!t.ok) return error(t.error);
    const v = p.borrador ?? p.vigente;
    // Lo que ve el cliente: cada opción con su total y, si el estudio es responsable inscripto, con IVA.
    const extras = await extrasDelWorkspace(workspaceId);
    const conIva = (n: number) => pesos(condicionesDeCobro(extras, n)?.total ?? n);
    const items = (v?.items ?? []) as ItemPresupuesto[];
    const opciones = alternativasGuardadas(v?.totals);
    const nombres = (l: ItemPresupuesto[]) => l.map((i) => `${ajeno(i.nombre)}${i.opcional ? " (opcional)" : ""}`).join(", ");
    return enDosPasos(ctx, "enviar_presupuesto", { confirmar, codigo }, {
      datos: { presupuesto_id, canal, plantilla: t.valor.id, reenviar }, antes: { estado: p.estado, version: v?.id ?? null, borrador: o.hayBorrador, cambio: p.updatedAt.toISOString(), texto: [t.valor.asunto, t.valor.cuerpo], total: conIva(v?.totals.total ?? 0) },
      resumen: [
        `${o.hayBorrador ? "Mandarle" : "Volver a mandarle"} a ${ajeno(p.contacto)} el presupuesto ${p.numero ?? ""} por ${canal === "EMAIL" ? "correo" : "WhatsApp"}.`,
        ...(opciones.length > 0
          ? opciones.map((o) => `Opción ${limpio(o.nombre)}: ${conIva(o.totales.total)} · ${nombres(itemsDeAlternativa(items, o.id))}`)
          : [`Total: ${conIva(v?.totals.total ?? 0)}`, `Ítems: ${nombres(items)}`]),
        `Plantilla «${t.valor.nombre}» (los datos entre llaves se completan solos):`, ...(t.valor.asunto ? [`Asunto: ${t.valor.asunto}`] : []), t.valor.cuerpo,
      ].join("\n"),
      hacer: async () => {
        const r = await enviarPresupuesto(persona, p.id, { canal, templateId: t.valor.id, reenviar });
        const quien = `Presupuesto ${p.numero ?? ""} a ${limpio(p.contacto)}`;
        if (!r.ok) return r.enviado ? { ...hecho(`El presupuesto quedó publicado pero el mensaje NO salió: ${r.error}${r.enlace ? `\nEnlace para el cliente: ${r.enlace}` : ""}`, `${quien}: publicado, el mensaje no salió`), isError: true } : error(`No lo mandé: ${r.error}`);
        if (r.repetido) return ok("Ya se había mandado recién. No mandé otro.");
        // Sin la conexión del estudio, WhatsApp se abre y lo termina de mandar la persona.
        if (r.whatsappUrl && !r.enviadoPorBot) return hecho(`TODAVÍA NO LE LLEGÓ: abrí este enlace y tocá enviar en WhatsApp.\n${r.whatsappUrl}${r.aviso ? `\n${r.aviso}` : ""}`, `${quien}: listo para mandar por WhatsApp`);
        return hecho(["Listo: se lo mandé.", ...(r.aviso ? [r.aviso] : []), ...(r.enlace ? [`Enlace del cliente: ${r.enlace}`] : [])].join("\n"), `${quien} enviado por ${canal === "EMAIL" ? "correo" : "WhatsApp"}`);
      },
    });
  });

  tool("dar_de_baja_presupuesto", {
    title: "Dar de baja un presupuesto",
    description: "Marca un presupuesto enviado como rechazado, para que no siga contando como pendiente. No se borra ni se le avisa al cliente." + PASOS,
    inputSchema: { presupuesto_id: presupuestoId, ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ presupuesto_id, confirmar, codigo }) => {
    const p = await leerPresupuesto(persona, presupuesto_id, { ahora: ctx.ahora });
    if (!p) return error(NO_EXISTE);
    if (p.estado === "RECHAZADO") return ok("Ese presupuesto ya estaba rechazado. No cambié nada.");
    return enDosPasos(ctx, "dar_de_baja_presupuesto", { confirmar, codigo }, {
      datos: { presupuesto_id }, antes: { estado: p.estado, cambio: p.updatedAt.toISOString() },
      resumen: `Dar de baja el presupuesto ${p.numero ?? ""} de ${ajeno(p.contacto)} (${ETIQUETA_ESTADO[p.estado].toLowerCase()}). Queda como rechazado.`,
      hacer: async () => {
        const r = await rechazarPresupuesto(persona, p.id, { ahora: ctx.ahora });
        return r.ok ? hecho("Listo: quedó como rechazado.", `Presupuesto ${p.numero ?? ""} de ${limpio(p.contacto)} dado de baja`) : error(`No se pudo: ${r.error}`);
      },
    });
  });
}
