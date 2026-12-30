import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { puede } from "@/lib/access/policy";
import { crearClienteConNumero } from "@/lib/clients/alta";
import { parseClientForm, type ClientFormValues } from "@/lib/clients/client-form";
import { CLIENTS_MODULE_KEY, DOC_TYPES, IVA_CONDITIONS } from "@/lib/clients/constants";
import { clientDisplayName } from "@/lib/clients/display";
import { guardarCliente } from "@/lib/clients/edicion";
import { buscarContactos, posiblesDuplicadosDe } from "@/lib/consultas/ficha";
import { ETIQUETA_ESTADO_PEDIDO } from "@/lib/pedidos/constantes";
import { listarPedidos } from "@/lib/pedidos/pedidos";
import { ETIQUETA_ESTADO } from "@/lib/presupuestos/constantes";
import { pesos } from "@/lib/presupuestos/editor";
import { listarPresupuestos } from "@/lib/presupuestos/presupuestos";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DA_DE_BAJA, DIRECTO, enDosPasos, id, normal, PASOS, SOLO_LEE } from "./pasos";

/** Clientes. Las mismas validaciones y el mismo historial que la ficha de FOTOFFICE. */

const NO_EXISTE = "No encontré ese cliente.";
const clienteId = id("El cliente_id de buscar_clientes");
const enlace = (c: string) => `${appUrl()}/clientes/${c}`;

const DATOS = {
  empresa: z.boolean().optional().describe("true si es una empresa o institución; entonces va razon_social"),
  nombre: z.string().trim().max(100).optional(),
  apellido: z.string().trim().max(100).optional(),
  razon_social: z.string().trim().max(200).optional(),
  telefono: z.string().trim().max(40).optional(),
  correo: z.string().trim().max(200).optional(),
  documento_tipo: z.enum(DOC_TYPES).optional(),
  documento_numero: z.string().trim().max(30).optional(),
  condicion_iva: z.enum(IVA_CONDITIONS).optional(),
  direccion: z.string().trim().max(200).optional(),
  ciudad: z.string().trim().max(100).optional(),
};
type Datos = { [K in keyof typeof DATOS]?: z.infer<(typeof DATOS)[K]> };
const CAMPOS = {
  nombre: "firstName", apellido: "lastName", razon_social: "businessName", telefono: "phone", correo: "email", documento_tipo: "docType",
  documento_numero: "docNumber", condicion_iva: "ivaCondition", direccion: "address", ciudad: "city",
} as const satisfies Partial<Record<keyof Datos, keyof ClientFormValues>>;
const ETIQUETAS: Record<string, string> = {
  kind: "tipo", firstName: "nombre", lastName: "apellido", businessName: "razón social", phone: "teléfono", email: "correo", docType: "tipo de documento",
  docNumber: "documento", ivaCondition: "condición frente al IVA", address: "dirección", city: "ciudad", status: "estado",
};

/** El formulario de la pantalla, armado con lo que ya había y lo nuevo. */
function formulario(base: Partial<Record<keyof ClientFormValues, string | null>>, d: Datos): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(base)) if (v != null) fd.set(k, v);
  if (d.empresa !== undefined) fd.set("kind", d.empresa ? "EMPRESA" : "PERSONA");
  for (const [k, campo] of Object.entries(CAMPOS)) {
    const v = d[k as keyof typeof CAMPOS];
    if (v !== undefined) fd.set(campo, v);
  }
  return fd;
}

const SELECT = {
  id: true, kind: true, firstName: true, lastName: true, businessName: true, docType: true, docNumber: true, ivaCondition: true,
  email: true, phone: true, address: true, city: true, status: true,
} as const;

export function registrarClientes(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const actor = { userId: persona.userId, label: persona.userLabel };
  if (!puede(persona.acceso, "ver", CLIENTS_MODULE_KEY)) return;

  tool("buscar_clientes", {
    title: "Buscar clientes",
    description: "Busca por nombre, apellido, razón social, correo o teléfono. Hasta 20 resultados.",
    inputSchema: { texto: z.string().trim().min(2).max(100) },
    annotations: SOLO_LEE,
  }, async ({ texto }) => {
    const filas = await buscarContactos(workspaceId, texto);
    if (filas.length === 0) return ok("No encontré ningún cliente con eso.");
    return ok([AVISO_AJENO, "", `${filas.length}${filas.length === 20 ? " (los primeros; buscá con más datos para achicar)" : ""}:`,
      ...filas.map((c) => `- ${ajeno(c.nombre)}${c.telefono ? ` · ${c.telefono}` : ""}${c.email ? ` · ${ajeno(c.email)}` : ""} · cliente_id ${c.id}`)].join("\n"));
  });

  tool("ver_cliente", {
    title: "Ver un cliente",
    description: "Los datos de un cliente y, según tus permisos, sus presupuestos y pedidos.",
    inputSchema: { cliente_id: clienteId },
    annotations: SOLO_LEE,
  }, async ({ cliente_id }) => {
    const c = await prisma.client.findFirst({ where: { id: cliente_id, workspaceId }, select: { ...SELECT, clientNumber: true } });
    if (!c) return error(NO_EXISTE);
    // Cada lista vuelve vacía si la persona no tiene Ver en ese módulo.
    const [presupuestos, pedidos] = await Promise.all([listarPresupuestos(persona, { clientId: c.id }), listarPedidos(persona, { clientId: c.id })]);
    const dato = (e: string, v: string | null) => (v ? [`${e}: ${ajeno(v)}`] : []);
    return ok([
      AVISO_AJENO, "", `${ajeno(clientDisplayName(c))} · ${c.status === "INACTIVO" ? "dado de baja" : "activo"} · cliente_id ${c.id}`,
      ...dato("Teléfono", c.phone), ...dato("Correo", c.email), ...dato("Dirección", [c.address, c.city].filter(Boolean).join(", ") || null),
      ...dato("Documento", c.docNumber ? `${c.docType} ${c.docNumber}` : null), enlace(c.id),
      ...(presupuestos.length > 0 ? ["", `Presupuestos (${presupuestos.length}${presupuestos.length > 15 ? ", muestro 15; los demás con buscar_presupuestos" : ""}):`, ...presupuestos.slice(0, 15).map((p) => `- ${p.numero ?? "sin número"} · ${ETIQUETA_ESTADO[p.estado]} · ${pesos(p.total)} · presupuesto_id ${p.id}`)] : []),
      ...(pedidos.length > 0 ? ["", `Pedidos (${pedidos.length}${pedidos.length > 15 ? ", muestro 15; los demás con buscar_pedidos" : ""}):`, ...pedidos.slice(0, 15).map((p) => `- ${p.numero} · ${ETIQUETA_ESTADO_PEDIDO[p.estado]} · total ${pesos(p.total)} · falta cobrar ${pesos(p.aCobrar)} · pedido_id ${p.id}`)] : []),
    ].join("\n"));
  });

  if (!puede(persona.acceso, "operar", CLIENTS_MODULE_KEY)) return;

  tool("crear_cliente", {
    title: "Crear un cliente",
    description: "Da de alta un cliente. Alcanza con el nombre. Si ya hay alguien con el mismo nombre, teléfono o correo, no lo crea y lo muestra." + DIRECTO,
    inputSchema: { ...DATOS, crear_igual: z.boolean().optional().describe("true sólo si la persona vio el parecido y dijo que es otro cliente") },
    annotations: CAMBIA,
  }, async ({ crear_igual, ...d }) => {
    const p = parseClientForm(formulario({}, d));
    if (!p.ok) return error(p.error);
    const nombre = clientDisplayName(p.values);
    if (!crear_igual) {
      const v = p.values;
      const igual = (s: string | null) => (s ? { equals: s, mode: "insensitive" as const } : undefined);
      // Basta con que coincida una parte del nombre: así «laura perez» encuentra a «Laura Pérez».
      const partes = [{ firstName: igual(v.firstName) }, { lastName: igual(v.lastName) }, { businessName: igual(v.businessName) }].filter((o) => Object.values(o)[0]);
      const [porDatos, homonimos] = await Promise.all([
        posiblesDuplicadosDe(workspaceId, { id: "", email: v.email, telefono: v.phone }),
        prisma.client.findMany({ where: { workspaceId, OR: partes }, take: 1000, select: { id: true, kind: true, firstName: true, lastName: true, businessName: true } }),
      ]);
      const parecidos = new Map([...porDatos, ...homonimos.map((x) => ({ id: x.id, nombre: clientDisplayName(x) })).filter((x) => normal(x.nombre) === normal(nombre))].map((x) => [x.id, x.nombre]));
      if (parecidos.size > 0) {
        return error([`No lo creé: ya hay ${parecidos.size === 1 ? "un cliente parecido" : "clientes parecidos"}.`, ...[...parecidos].map(([i, n]) => `- ${ajeno(n)} · cliente_id ${i}`), "Si es otra persona, volvé a pedirlo con crear_igual: true."].join("\n"));
      }
    }
    const nuevo = await crearClienteConNumero(workspaceId, p.values, actor);
    return nuevo ? hecho(`Listo: quedó cargado ${ajeno(nombre)}. cliente_id ${nuevo}\n${enlace(nuevo)}`, `Cliente nuevo: ${limpio(nombre)}`) : error("No se pudo asignar un número de cliente. Probá de nuevo.");
  });

  tool("editar_cliente", {
    title: "Editar un cliente",
    description: "Cambia los datos que se indiquen de un cliente; los demás quedan como están. Un texto vacío borra ese dato. Con reactivar vuelve a estar activo uno dado de baja." + DIRECTO,
    inputSchema: { cliente_id: clienteId, ...DATOS, reactivar: z.literal(true).optional() },
    annotations: { ...CAMBIA, idempotentHint: true },
  }, async ({ cliente_id, reactivar, ...d }) => {
    const antes = await prisma.client.findFirst({ where: { id: cliente_id, workspaceId }, select: SELECT });
    if (!antes) return error(NO_EXISTE);
    const p = parseClientForm(formulario({ ...antes, ...(reactivar ? { status: "ACTIVO" } : {}) }, d));
    if (!p.ok) return error(p.error);
    const cambios = Object.fromEntries(Object.entries(p.values).filter(([k, v]) => (antes[k as keyof typeof antes] ?? null) !== (v ?? null))) as Partial<ClientFormValues>;
    const cuales = Object.keys(cambios).map((k) => ETIQUETAS[k] ?? k);
    if (cuales.length === 0) return ok("Ya estaba así. No cambié nada.");
    if (!(await guardarCliente(workspaceId, antes.id, cambios, actor))) return error(NO_EXISTE);
    const nombre = clientDisplayName({ ...antes, ...cambios });
    return hecho(`Listo: cambié ${cuales.join(", ")} de ${ajeno(nombre)}.`, `Cliente ${limpio(nombre)}: cambió ${cuales.join(", ")}`);
  });

  tool("dar_de_baja_cliente", {
    title: "Dar de baja un cliente",
    description: "Pasa un cliente a inactivo. No se borra: su historial queda y se puede reactivar." + PASOS,
    inputSchema: { cliente_id: clienteId, ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ cliente_id, confirmar, codigo }) => {
    const c = await prisma.client.findFirst({ where: { id: cliente_id, workspaceId }, select: { ...SELECT, updatedAt: true } });
    if (!c) return error(NO_EXISTE);
    if (c.status === "INACTIVO") return ok("Ese cliente ya estaba dado de baja. No cambié nada.");
    const nombre = clientDisplayName(c);
    return enDosPasos(ctx, "dar_de_baja_cliente", { confirmar, codigo }, {
      datos: { cliente_id }, antes: { nombre, cambio: c.updatedAt.toISOString() },
      resumen: `Dar de baja a ${ajeno(nombre)}. Queda inactivo, con todo su historial.`,
      hacer: async () => ((await guardarCliente(workspaceId, c.id, { status: "INACTIVO" }, actor)) ? hecho("Listo: quedó dado de baja.", `Cliente ${limpio(nombre)} dado de baja`) : error(NO_EXISTE)),
    });
  });
}
