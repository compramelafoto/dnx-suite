import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

/** Las herramientas contra los servicios de verdad y la base en memoria: sólo se simula lo que sale a la calle. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const MODULOS = vi.hoisted(() => ["whatsapp-inbox", "clients", "service-leads", "agenda", "quotes", "sales", "orders", "projects", "reports", "cash", "contracts", "gallery", "website"]);
const H = vi.hoisted(() => ({ notificar: vi.fn(), enviar: vi.fn(), opciones: vi.fn(), google: vi.fn(), cobros: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => unknown) => f() }));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/access/acceso", () => ({ resolverAcceso: vi.fn() }));
vi.mock("@/lib/modules/gating", () => ({ isModuleEnabledForWorkspace: async () => true, getEnabledModuleKeysForWorkspace: async () => new Set(MODULOS) }));
// La base en memoria no filtra por filas relacionadas.
vi.mock("@/lib/informes/cronograma-datos", async (o) => ({ ...(await o<object>()), leerCobrosPendientes: H.cobros }));
vi.mock("@/lib/informes/ajustes", async (o) => ({ ...(await o<object>()), leerAjustesInformes: async () => ({ minBalanceCentavos: null, monotributoCategory: null, monotributoCapCentavos: null }) }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => true, hasModuleAction: async () => true }));
vi.mock("@/lib/service-leads/numero", () => ({ numerarConsultaNueva: async () => ({ display: "2026-0001" }), tituloDeConsulta: (n: string) => n }));
vi.mock("@/lib/circuitos/eventos", () => ({ notificarEvento: H.notificar }));
vi.mock("@/lib/plantillas/automaticos", () => ({ responderConsultaNueva: async () => "ENVIADO" }));
vi.mock("@/lib/consultas/aviso", () => ({ avisarConsultaNueva: async () => ({}) }));
vi.mock("@/lib/presupuestos/envio", () => ({ enviarPresupuesto: H.enviar, opcionesDeEnvio: H.opciones }));
vi.mock("@/lib/agenda/google/hook", () => ({ alCambiarCita: H.google }));
vi.mock("@/lib/vigia/telegram", () => ({ mandarTarjetaPropia: vi.fn() }));

const { crearServidor } = await import("../server");
const { SLUG_DNX } = await import("@/lib/consultas/constantes");
const { asegurarCatalogosDelWorkspace } = await import("@/lib/consultas/semillas");

const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof crearServidor>[0]["persona"];
const persona = (p: Partial<Persona> = {}): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels: Object.fromEntries(MODULOS.map((m) => [m, "MANAGE"])) } as Persona["acceso"], cuentasPropias: [4, 2], vigia: true, catalogo: true, informes: true, ...p };
};
const SABI = persona({ userId: 995, userLabel: "Sabi", role: "STAFF", cuentasPropias: [995], vigia: false });

/** Lo que la base en memoria no completa sola: la fecha de cambio y las listas relacionadas. */
const completar = () => {
  for (const t of ["client", "product"] as const) for (const f of B.datos[t]) f.updatedAt ??= AHORA;
  for (const c of B.datos.fotofficeCita) c.participantes ??= [];
};
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const server = crearServidor({ persona: quien, tokenId: "t", ahora: () => AHORA });
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  completar();
  return { texto: r.content.map((c) => c.text).join("\n"), mal: r.isError === true };
}
/** Usa la herramienta y exige que haya salido bien. */
async function bien(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  return r.texto;
}
const codigoDe = (t: string) => /codigo: "([^"]+)"/.exec(t)![1];
/** Los dos pasos: resumen y «sí». */
async function confirmado(nombre: string, args: Record<string, unknown>, quien = persona()) {
  const resumen = await bien(nombre, args, quien);
  const si = { ...args, confirmar: true, codigo: codigoDe(resumen) };
  return { resumen, si, final: await usar(nombre, si, quien) };
}
const idDe = (campo: string, t: string) => new RegExp(`${campo} (\\S+)`).exec(t)![1];
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);

beforeEach(async () => {
  B.vaciar();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const f of Object.values(H)) f.mockReset();
  H.notificar.mockImplementation(async (ws: unknown, s: { id: string }) => {
    if (!B.datos.fotofficeJourney.some((j) => j.subjectId === s.id)) B.agregar("fotofficeJourney", { workspaceId: ws, subjectType: "CAPTACION", subjectId: s.id, kind: "VENTA", circuitId: "cir", stageId: "s1", outcome: null, closedAt: null });
    return { movido: true };
  });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: "w1", publicSlug: SLUG_DNX });
  await asegurarCatalogosDelWorkspace("w1");
  B.agregar("fotofficeCircuit", { id: "cir", workspaceId: "w1", name: "Ventas", kind: "VENTA", isDefault: true });
  B.agregar("fotofficeStage", { id: "s1", workspaceId: "w1", circuitId: "cir", name: "Nueva", order: 1, isActive: true });
  B.agregar("fotofficeLossReason", { id: "mot", workspaceId: "w1", name: "Precio", order: 1, isActive: true });
  for (const [id, name, role] of [[4, "Daniel", "WORKSPACE_OWNER"], [2, "Daniel Dos", "WORKSPACE_ADMIN"], [995, "Sabi", "STAFF"]] as const) {
    B.agregar("user", { id, name, email: `${id}@x.com`, isBlocked: false });
    B.agregar("workspaceMembership", { workspaceId: "w1", userId: id, role, user: { id, name, email: `${id}@x.com` } });
  }
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: "w1", encendido: false, respaldoUserId: 2 });
  B.agregar("client", { id: "cli", clientNumber: 1, workspaceId: "w1", kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null, email: "laura@x.com", phone: "3415550000", docType: "DNI", docNumber: null, ivaCondition: "CONSUMIDOR_FINAL", address: null, city: null, status: "ACTIVO" });
  B.agregar("client", { id: "ajeno", clientNumber: 1, workspaceId: "w2", kind: "PERSONA", firstName: "Laura", lastName: "Ajena", businessName: null, email: null, phone: null, docType: "DNI", docNumber: null, ivaCondition: "CONSUMIDOR_FINAL", address: null, city: null, status: "ACTIVO" });
});

describe("tareas", () => {
  const REC = { texto: "Llamar a Mariana", fecha: "2026-12-30" };
  const tareas = () => B.datos.fotofficeTask;
  it("se crea en el momento, a las 9, para la cuenta de «Mi día», y repetirlo no la duplica", async () => {
    expect(await bien("crear_recordatorio", REC)).toContain("Listo");
    expect(tareas()).toMatchObject([{ title: "Llamar a Mariana", assigneeUserId: 2, dueAt: new Date("2026-12-30T12:00:00.000Z"), origenKey: expect.stringMatching(/^recordatorio:/) }]);
    expect(await bien("crear_recordatorio", REC)).toContain("ya estaba");
    expect(tareas()).toHaveLength(1);
    expect(registro()).toEqual(["crear_recordatorio"]);
    for (const fecha of ["2027-02-30", "2026-12-27"]) expect((await usar("crear_recordatorio", { ...REC, fecha })).mal).toBe(true);
  });
  it("quien administra se la deja a otra persona; el equipo sólo maneja las suyas", async () => {
    const id = idDe("tarea_id", await bien("crear_recordatorio", { ...REC, para: "sabi" }));
    expect(tareas()[0]).toMatchObject({ assigneeUserId: 995 });
    const mia = idDe("tarea_id", await bien("crear_recordatorio", REC));
    expect(await bien("que_hay_que_hacer", {}, SABI)).toContain("Llamar a Mariana");
    expect((await usar("que_hay_que_hacer", { persona: "Daniel" }, SABI)).mal).toBe(true);
    expect((await usar("crear_recordatorio", { ...REC, para: "Daniel Dos" }, SABI)).mal).toBe(true);
    expect((await usar("cambiar_tarea", { tarea_id: mia, hora: "10:00" }, SABI)).mal).toBe(true);
    expect((await usar("completar_tarea", { tarea_id: mia }, SABI)).mal).toBe(true);
    await bien("completar_tarea", { tarea_id: id }, SABI);
    expect(tareas().find((t) => t.id === id)!.doneAt).toEqual(AHORA);
    expect(await bien("que_hay_que_hacer", {}, SABI)).toContain("nada pendiente");
  });
  it("se cambia el día sin perder la hora, y otra igual después de hecha se vuelve a crear", async () => {
    const id = idDe("tarea_id", await bien("crear_recordatorio", { ...REC, hora: "15:30" }));
    await bien("cambiar_tarea", { tarea_id: id, fecha: "2027-01-02" });
    expect(tareas()[0].dueAt).toEqual(new Date("2027-01-02T18:30:00.000Z"));
    await bien("completar_tarea", { tarea_id: id });
    await bien("completar_tarea", { tarea_id: id, como: "pendiente" });
    expect(tareas()[0].doneAt).toBeNull();
  });
});

describe("no aplica", () => {
  it("se puede deshacer", async () => {
    const id = idDe("tarea_id", await bien("crear_recordatorio", { texto: "Llamar a Mariana", fecha: "2026-12-30" }));
    await bien("completar_tarea", { tarea_id: id, como: "no_aplica" });
    expect(await bien("completar_tarea", { tarea_id: id, como: "pendiente" })).toContain("de nuevo pendiente");
    expect(B.datos.fotofficeTask[0]).toMatchObject({ noAplicaAt: null, doneAt: null });
  });
});

describe("clientes", () => {
  it("crear avisa si ya existe, editar toca sólo lo pedido y la baja pide el sí", async () => {
    expect((await usar("crear_cliente", { nombre: "laura", apellido: "perez" })).texto).toContain("ya hay");
    const nuevo = idDe("cliente_id", await bien("crear_cliente", { nombre: "Mora", apellido: "Díaz", telefono: "3416660000" }));
    await bien("editar_cliente", { cliente_id: nuevo, ciudad: "Funes" });
    const c = () => B.datos.client.find((x) => x.id === nuevo)!;
    expect(c()).toMatchObject({ workspaceId: "w1", firstName: "Mora", lastName: "Díaz", phone: "3416660000", city: "Funes" });
    const { si, final } = await confirmado("dar_de_baja_cliente", { cliente_id: nuevo });
    expect(final.mal).toBe(false);
    expect(c().status).toBe("INACTIVO");
    // Reactivado, el «sí» viejo ya no sirve.
    await bien("editar_cliente", { cliente_id: nuevo, reactivar: true });
    c().updatedAt = new Date("2030-01-01T00:00:00Z");
    expect((await usar("dar_de_baja_cliente", si)).mal).toBe(true);
    expect(c().status).toBe("ACTIVO");
  });
  it("los de otro estudio no existen", async () => {
    expect(await bien("buscar_clientes", { texto: "laura" })).not.toContain("Ajena");
    for (const t of ["ver_cliente", "editar_cliente", "dar_de_baja_cliente"]) expect((await usar(t, { cliente_id: "ajeno", ciudad: "X" })).mal).toBe(true);
    expect(B.datos.client.find((c) => c.id === "ajeno")).toMatchObject({ city: null, status: "ACTIVO" });
  });
});

describe("de la consulta al presupuesto", () => {
  const consulta = async () => idDe("consulta_id", await bien("crear_consulta", { nombre: "Mora Díaz", telefono: "3416660000", categoria: "boda", evento_fecha: "2027-05-08" }));
  it("consulta nueva, seguimiento y cierre con motivo", async () => {
    const id = await consulta();
    expect(await bien("buscar_consultas", { texto: "mora" })).toContain("evento 08/05/2027");
    expect((await usar("crear_consulta", { nombre: "Otra", telefono: "1", categoria: "inexistente" })).texto).toContain("Opciones");
    await bien("seguir_consulta", { consulta_id: id, proxima_accion: "2027-01-05", nota: "Pidió precio", responsable: "Sabi" });
    const j = B.datos.fotofficeJourney.find((x) => x.subjectId === id)!;
    expect(j).toMatchObject({ ownerUserId: 995 });
    expect((j.stageDueAt as Date).toISOString()).toContain("2027-01-0");
    expect((await usar("cerrar_consulta", { consulta_id: id, resultado: "perdida" })).texto).toContain("Precio");
    const { final } = await confirmado("cerrar_consulta", { consulta_id: id, resultado: "perdida", motivo: "precio" });
    expect(final.texto).toContain("quedó perdida");
    expect((await usar("seguir_consulta", { consulta_id: id, nota: "tarde" })).mal).toBe(true);
  });
  it("los datos del evento que la categoría no guarda no se pierden", async () => {
    await bien("crear_consulta", { nombre: "Ana Ruiz", telefono: "3417770000", categoria: "boda", evento_fecha: "2027-03-14", lugar: "Los Robles" });
    expect(B.datos.fotofficeConsulta.at(-1)).toMatchObject({ receptionVenue: "Los Robles" });
    const sinFecha = B.datos.fotofficeConsultaCategoria.find((c) => c.group === "TRABAJO_SIN_FECHA")!;
    expect(await bien("crear_consulta", { nombre: "Leo Sosa", telefono: "3418880000", categoria: sinFecha.name as string, lugar: "Funes" })).toContain("Lugar: Funes");
  });
  it("con ítems lleva sólo ésos; sin ítems, la propuesta modelo con sus opciones", async () => {
    const lead = await consulta();
    B.agregar("product", { id: "prod", workspaceId: "w1", name: "Álbum", description: null, priceArs: "1000" });
    const item = (id: string, alternativaId: string) => ({ id, productId: "prod", nombre: "Álbum", descripcion: null, cantidad: 1, precioUnitario: 1000, descuento: null, modoPrecio: "LISTA", calculo: null, seccion: null, opcional: false, alternativaId });
    const alternativas = [{ id: "a", nombre: "Básico", descripcion: null, principal: true, masElegida: true }, { id: "b", nombre: "Premium", descripcion: null, principal: false, masElegida: false }];
    B.agregar("fotofficePropuestaModelo", { workspaceId: "w1", categoryId: B.datos.fotofficeConsulta.at(-1)!.categoryId, items: { items: [item("1", "a"), item("2", "b")], alternativas }, terms: null, autoSendOnWeb: false });
    expect(await bien("crear_presupuesto", { consulta_id: lead })).toContain("Total de la opción Premium");
    const t = await bien("crear_presupuesto", { consulta_id: lead, items: [{ nombre: "Cobertura", precio: 500000 }] });
    expect(t).toMatch(/Total: \$\s?500\.000/);
    expect(t).not.toMatch(/opción|Álbum/);
  });
  it("al mandar uno con opciones, el resumen muestra el total de cada una", async () => {
    const id = idDe("presupuesto_id", await bien("crear_presupuesto", { consulta_id: await consulta(), items: [{ nombre: "Base", precio: 1 }] }));
    const v = B.datos.fotofficePresupuestoVersion[0];
    const opcion = (o: string, nombre: string, total: number) => ({ id: o, nombre, descripcion: null, principal: o === "a", masElegida: o === "a", totales: { subtotal: total, descuentoGlobal: 0, total } });
    v.totals = { ...(v.totals as object), alternativas: [opcion("a", "Básico", 400000), opcion("b", "Premium", 900000)] };
    v.items = [{ ...(v.items as object[])[0], alternativaId: "a" }, { ...(v.items as object[])[0], id: "z", nombre: "Todo", alternativaId: "b" }];
    H.opciones.mockResolvedValue({ plantillas: [{ id: "p1", nombre: "Envío", canal: "EMAIL", asunto: null, cuerpo: "Hola" }], destino: { correo: "m@x.com", whatsapp: null }, enlace: null, hayBorrador: true, puedeReenviar: false, bloqueo: null });
    const t = await bien("enviar_presupuesto", { presupuesto_id: id, canal: "EMAIL" });
    expect(t).toMatch(/Básico: \$\s?400\.000/);
    expect(t).toMatch(/Premium: \$\s?900\.000/);
  });
  it("arma el borrador con sus ítems, lo cambia por clave y nunca muestra costos", async () => {
    const lead = await consulta();
    const t = await bien("crear_presupuesto", { consulta_id: lead, items: [{ nombre: "Cobertura", precio: 500000 }, { nombre: "Álbum", precio: 100000, cantidad: 2 }], forma_de_pago: "50 % de seña" });
    expect(t).toContain("$");
    expect(t).toMatch(/Total: \$\s?700\.000/);
    const id = idDe("presupuesto_id", t);
    const clave = /Álbum.*clave (\S+)/.exec(t)![1];
    const u = await bien("cambiar_presupuesto", { presupuesto_id: id, cambiar: [{ clave, cantidad: 1 }], agregar: [{ nombre: "Video", precio: 50000, opcional: true }], descuento: { tipo: "PORCENTAJE", valor: 10 } });
    expect(u).toMatch(/Total: \$\s?540\.000/);
    expect(u).toContain("50 % de seña");
    expect(u).not.toMatch(/costo|margen/i);
    expect((await usar("cambiar_presupuesto", { presupuesto_id: id, quitar: ["no-existe"] })).mal).toBe(true);
    expect((await usar("crear_presupuesto", { consulta_id: lead, items: [{ nombre: "Sin precio" }] })).texto).toContain("Falta el precio");
    expect(B.datos.fotofficePresupuesto).toHaveLength(1);
    expect(await bien("buscar_presupuestos", { texto: "mora" })).toContain(id);
  });
  it("mandarlo muestra total y texto, y sale una sola vez con el sí", async () => {
    const id = idDe("presupuesto_id", await bien("crear_presupuesto", { consulta_id: await consulta(), items: [{ nombre: "Cobertura", precio: 500000 }] }));
    H.opciones.mockResolvedValue({ plantillas: [{ id: "p1", nombre: "Envío", canal: "EMAIL", asunto: "Tu presupuesto", cuerpo: "Hola {nombre}" }], destino: { correo: "m@x.com", whatsapp: null }, enlace: null, hayBorrador: true, puedeReenviar: false, bloqueo: null });
    H.enviar.mockResolvedValue({ ok: true, repetido: false, versionId: "v", numero: "1", enlace: "https://fo.test/p/1", whatsappUrl: null });
    expect((await usar("enviar_presupuesto", { presupuesto_id: id, canal: "WHATSAPP" })).mal).toBe(true);
    const resumen = await bien("enviar_presupuesto", { presupuesto_id: id, canal: "EMAIL" });
    expect(resumen).toContain("500.000");
    expect(resumen).toContain("Hola {nombre}");
    expect(H.enviar).not.toHaveBeenCalled();
    const codigo = codigoDe(resumen);
    // Si cambió después del resumen, lo aprobado ya no es lo que saldría.
    B.datos.fotofficePresupuesto[0].updatedAt = new Date("2030-01-01T00:00:00Z");
    expect((await usar("enviar_presupuesto", { presupuesto_id: id, canal: "EMAIL", confirmar: true, codigo })).mal).toBe(true);
    const { final } = await confirmado("enviar_presupuesto", { presupuesto_id: id, canal: "EMAIL" });
    expect(final.texto).toContain("se lo mandé");
    expect(H.enviar).toHaveBeenCalledOnce();
  });
});

describe("agenda", () => {
  it("crear, mover sin perder la duración y anular; Google se entera de cada cambio", async () => {
    const id = idDe("cita_id", await bien("crear_cita", { titulo: "Reunión", fecha: "2027-01-05", hora: "10:00", duracion_min: 90, cliente_id: "cli", lugar: "Estudio" }));
    expect(await bien("crear_cita", { titulo: "Reunión", fecha: "2027-01-05", hora: "10:00" })).toContain("ya estaba");
    await bien("cambiar_cita", { cita_id: id, hora: "16:00" });
    const c = () => B.datos.fotofficeCita.find((x) => x.id === id)!;
    expect(c()).toMatchObject({ startAt: new Date("2027-01-05T19:00:00.000Z"), endAt: new Date("2027-01-05T20:30:00.000Z"), location: "Estudio", clientId: "cli" });
    expect(await bien("proximos_eventos", { solo_citas: true })).toContain("Reunión");
    expect((await usar("proximos_eventos", { desde: "2027-01-01", hasta: "2027-12-31" })).mal).toBe(true);
    const { final } = await confirmado("anular_cita", { cita_id: id });
    expect(final.mal).toBe(false);
    expect(c().status).toBe("ANULADA");
    expect(H.google).toHaveBeenCalledTimes(3);
  });
  it("todo el día queda de todo el día al cambiarle la fecha", async () => {
    const id = idDe("cita_id", await bien("crear_cita", { titulo: "Feria", fecha: "2027-01-05" }));
    await bien("cambiar_cita", { cita_id: id, fecha: "2027-01-06" });
    expect(B.datos.fotofficeCita[0]).toMatchObject({ allDay: true, startAt: new Date("2027-01-06T03:00:00.000Z") });
  });
});

describe("productos", () => {
  const producto = () => B.datos.product[0];
  it("crear, cambiar el precio con el antes y el después, y dar de baja", async () => {
    const id = idDe("producto_id", await bien("crear_producto", { nombre: "Cuadro 30x40", tipo: "PRODUCTO", precio: 15000.5, costo: 7000, descripcion: "Con vidrio" }));
    expect((await usar("crear_producto", { nombre: "cuadro 30x40", tipo: "PRODUCTO", precio: 1 })).mal).toBe(true);
    const { resumen, si, final } = await confirmado("cambiar_producto", { producto_id: id, precio: 18000 });
    expect(resumen).toMatch(/precio: de .*15\.000,50 a .*18\.000/);
    expect(final.mal).toBe(false);
    expect(Number(producto().priceArs)).toBe(18000);
    expect(Number(producto().costArs)).toBe(7000);
    expect(producto()).toMatchObject({ name: "Cuadro 30x40", description: "Con vidrio" });
    expect((await usar("cambiar_producto", si)).texto).toContain("Ya estaba así");
    expect((await confirmado("dar_de_baja_producto", { producto_id: id })).final.mal).toBe(false);
    expect(producto().isActive).toBe(false);
  });
});

describe("lo vendido y las estadísticas", () => {
  it("sin datos contestan claro, sin romperse", async () => {
    H.cobros.mockResolvedValue({ cobros: [], demasiados: false });
    for (const t of ["buscar_pedidos", "saldos_y_cuotas", "trabajos_pendientes", "resumen_de_ventas", "embudo_de_consultas", "caja_y_cronograma", "comparar_periodos", "opciones_para_cargar"]) await bien(t);
    expect((await usar("ver_pedido", { pedido_id: "nada" })).mal).toBe(true);
    expect((await usar("resumen_de_ventas", { periodo: "ayer" })).mal).toBe(true);
  });
  it("un pedido con su saldo: en la búsqueda, en su ficha y en las cuotas", async () => {
    const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
    B.agregar("fotofficePedido", { id: "ped", workspaceId: "w1", number: "2026-0100", clientId: "cli", status: "CONFIRMADO", items: [{ id: "i", nombre: "Cobertura", cantidad: 1, precioUnitario: 300000, opcional: false, descuento: null }], totals: { subtotal: 300000, descuentoGlobal: 0, total: 300000 }, totalArs: "300000", eventDate: d("2027-02-10"), eventLabel: "XV de Mora", createdAt: d("2026-12-01"), client: { kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null } });
    B.agregar("fotofficePedidoCuota", { id: "q1", workspaceId: "w1", pedidoId: "ped", position: 1, dueDate: d("2026-12-10"), amountArs: 100000 });
    B.agregar("fotofficePedidoCuota", { id: "q2", workspaceId: "w1", pedidoId: "ped", position: 2, dueDate: d("2027-01-10"), amountArs: 200000 });
    B.agregar("fotofficePedido", { id: "can", workspaceId: "w1", number: "2026-0099", clientId: "cli", status: "CANCELADO", items: [], totals: { total: 800000 }, totalArs: "800000", createdAt: d("2026-12-01") });
    const conCancelado = await bien("buscar_pedidos");
    expect(conCancelado).toMatch(/vendido \$\s?300\.000/);
    expect(conCancelado).toContain("No sumé 1 cancelados");
    expect(conCancelado).not.toMatch(/Cancelado.*pagado/i);
    const t = await bien("buscar_pedidos", { deben: true });
    expect(t).toContain("2026-0100");
    expect(t).toMatch(/VENCIDO \$\s?100\.000/);
    expect(await bien("ver_pedido", { pedido_id: "2026-0100" })).toMatch(/falta cobrar \$\s?300\.000/);
    const cuota = (fecha: string, importe: number) => ({ clave: fecha, pedidoId: "ped", numero: "2026-0100", cliente: "Pérez, Laura", evento: "XV de Mora", cuota: "Cuota", fecha, importe });
    H.cobros.mockResolvedValue({ cobros: [cuota("2027-01-10", 200000), cuota("2026-12-10", 100000)], demasiados: false });
    expect(await bien("saldos_y_cuotas")).toMatch(/Vencidas: 1 por \$\s?100\.000. Por vencer: 1 por \$\s?200\.000/);
    expect(H.cobros).toHaveBeenLastCalledWith("w1", "2026-12-28", "2027-01-27");
    await bien("saldos_y_cuotas", { solo_vencidas: true });
    expect(H.cobros).toHaveBeenLastCalledWith("w1", "2026-12-28", "2026-12-27");
  });
  it("trabajos_pendientes incluye los eventos", async () => {
    B.agregar("fotofficeCircuit", { id: "ev", workspaceId: "w1", name: "Boda", kind: "TRABAJO", grupo: "EVENTOS" });
    B.agregar("fotofficeStage", { id: "ed", workspaceId: "w1", circuitId: "ev", name: "Edición", order: 1, fase: null });
    B.agregar("fotofficeProyecto", { id: "pro", workspaceId: "w1", number: "77", name: "Boda de Ana", clientId: "cli", suspendedAt: null, revisarDesde: null, eventDate: new Date("2026-11-01T00:00:00Z"), entregaPrometida: new Date("2026-12-20T00:00:00Z"), finalDueDate: null, ownerUserId: null });
    B.agregar("fotofficeJourney", { workspaceId: "w1", subjectType: "PROYECTO", subjectId: "pro", circuitId: "ev", stageId: "ed", enteredStageAt: AHORA, stageDueAt: null, closedAt: null });
    const t = await bien("trabajos_pendientes", { atrasados: true });
    expect(t).toContain("Boda de Ana");
    expect(t).toContain("vence 20/12/2026 ATRASADO");
  });
  it("nada de lo que sólo lee deja registro de cambios", () => expect(registro()).toEqual([]));
});

describe("resúmenes", () => {
  const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
  beforeEach(() => {
    H.cobros.mockResolvedValue({ cobros: [{ importe: 100000, fecha: "2026-12-10" }, { importe: 5000, fecha: "2019-05-30" }], demasiados: false });
    B.agregar("fotofficePedido", { id: "ped", workspaceId: "w1", number: "2026-0100", clientId: "cli", status: "CONFIRMADO", items: [{ id: "i", nombre: "Cobertura", cantidad: 1, precioUnitario: 300000, opcional: false, descuento: null }], totals: { subtotal: 300000, descuentoGlobal: 0, total: 300000 }, totalArs: "300000", eventDate: d("2027-01-02"), eventLabel: "XV de Mora", createdAt: new Date("2026-12-27T15:00:00Z"), client: { firstName: "Laura", lastName: "Pérez", businessName: null } });
    B.agregar("fotofficePedidoCuota", { id: "q1", workspaceId: "w1", pedidoId: "ped", position: 1, dueDate: d("2026-12-10"), amountArs: 300000 });
    B.agregar("fotofficeCircuit", { id: "ev", workspaceId: "w1", name: "XV", kind: "TRABAJO", grupo: "EVENTOS" });
    B.agregar("fotofficeStage", { id: "ed", workspaceId: "w1", circuitId: "ev", name: "Preparación", order: 1, fase: null });
    B.agregar("fotofficeProyecto", { id: "pro", workspaceId: "w1", number: "77", name: "XV de Mora", clientId: "cli", pedidoId: "ped", suspendedAt: null, revisarDesde: null, eventDate: d("2027-01-02"), entregaPrometida: d("2026-12-20"), finalDueDate: null, ownerUserId: null });
    B.agregar("fotofficeJourney", { workspaceId: "w1", subjectType: "PROYECTO", subjectId: "pro", circuitId: "ev", stageId: "ed", enteredStageAt: AHORA, stageDueAt: null, closedAt: null });
    B.agregar("fotofficeTask", { workspaceId: "w1", subjectType: "PROYECTO", subjectId: "pro", title: "Cargar baterías", doneAt: null, noAplicaAt: null, dueAt: null, assigneeUserId: null });
    B.agregar("fotofficeCita", { workspaceId: "w1", title: "Cobertura XV", status: "AGENDADA", startAt: new Date("2027-01-03T00:00:00Z"), endAt: new Date("2027-01-03T07:00:00Z"), allDay: false, location: "Salón Los Robles", notes: null, ownerUserId: null, clientId: "cli", proyectoId: "pro", pedidoId: null, participantes: [] });
  });
  it("prepara el día: horario argentino, lugar y todo lo que falta, sin repetir el evento", async () => {
    const t = await bien("preparar_dia", { fecha: "2027-01-02" });
    expect(t).toContain("02/01/2027: 1 eventos y 0 citas más");
    expect(t).toMatch(/21:00 a 0?4:00 del 03\/01\/2027/);
    expect(t).toContain("Salón Los Robles");
    expect(t).toMatch(/cobrar \$\s?300\.000 \(vencido/);
    expect(t).toContain("no tiene contrato");
    expect(t).toContain("Cargar baterías");
    expect(await bien("preparar_dia", { fecha: "2027-01-09" })).toContain("No hay eventos ni citas");
    expect((await usar("preparar_dia", { fecha: "2027-02-31" })).mal).toBe(true);
  });
  it("una entrega de mostrador no es un evento, y lo cancelado no aparece", async () => {
    const base = { workspaceId: "w1", clientId: "cli", items: [], totals: { total: 1 }, totalArs: "1", eventDate: d("2027-01-02"), createdAt: new Date("2026-01-01T00:00:00Z"), client: { firstName: "Laura", lastName: "Pérez", businessName: null } };
    B.agregar("fotofficePedido", { ...base, id: "ent", number: "2026-0119", status: "EN_CURSO", eventLabel: "Entrega" });
    B.agregar("fotofficePedido", { ...base, id: "baja", number: "2026-0090", status: "CANCELADO", eventLabel: "Boda" });
    for (const [id, pedidoId, name] of [["p2", "ent", "Ampliación"], ["p3", "baja", "Boda caída"]]) B.agregar("fotofficeProyecto", { id, workspaceId: "w1", number: id, name, clientId: "cli", pedidoId, suspendedAt: null, revisarDesde: null, eventDate: d("2027-01-02") });
    const t = await bien("preparar_dia", { fecha: "2027-01-02" });
    expect(t).toContain("1 eventos, 1 pedidos para entregar y 0 citas más");
    expect(t).toMatch(/Pedidos para entregar ese día:\n- pedido 2026-0119/);
    expect(t).not.toContain("Boda caída");
    expect(await bien("resumen_de_la_semana")).not.toContain("pedido 2026-0119");
  });
  it("un trabajo cancelado, con pedido o suelto, no se prepara ni tiene nada para cerrar", async () => {
    B.agregar("fotofficeProyecto", { id: "sol", workspaceId: "w1", number: "88", name: "Bautismo suelto", clientId: "cli", pedidoId: null, suspendedAt: null, revisarDesde: null, eventDate: d("2027-01-02") });
    B.agregar("fotofficeJourney", { id: "jsol", workspaceId: "w1", subjectType: "PROYECTO", subjectId: "sol", circuitId: "ev", stageId: "ed", enteredStageAt: AHORA, outcome: null });
    expect(await bien("preparar_dia", { fecha: "2027-01-02" })).toContain("Bautismo suelto");
    expect(await bien("resumen_de_la_semana")).toContain("Bautismo suelto");
    Object.assign(B.datos.fotofficeJourney.find((j) => j.id === "jsol")!, { stageId: null, outcome: "CANCELADO" });
    expect(await bien("preparar_dia", { fecha: "2027-01-02" })).not.toContain("Bautismo suelto");
    expect(await bien("resumen_de_la_semana")).not.toContain("Bautismo suelto");
    expect(await bien("que_falta_para_cerrar", { proyecto_id: "88" })).toContain("cancelado");
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect(await bien("que_falta_para_cerrar", { proyecto_id: "77" })).toContain("cancelado");
  });
  it("avisa cuando la cita quedó en otra fecha que el evento, desde los dos días", async () => {
    Object.assign(B.datos.fotofficeCita[0], { startAt: new Date("2026-12-30T03:00:00Z"), endAt: new Date("2026-12-30T11:00:00Z"), pedidoId: "ped" });
    expect(await bien("preparar_dia", { fecha: "2027-01-02" })).toMatch(/no tiene horario ni lugar[^]*En la agenda figura el 30\/12\/2026/);
    expect(await bien("preparar_dia", { fecha: "2026-12-30" })).toContain("OJO: el evento del pedido 2026-0100 es el 02/01/2027");
  });
  it("lo que la persona no puede ver no sale, y se avisa que no se revisó", async () => {
    const sinPedidos = persona({ role: "STAFF", acceso: { role: "STAFF", levels: { agenda: "VIEW", projects: "VIEW" } } as Persona["acceso"] });
    const t = await bien("preparar_dia", { fecha: "2027-01-02" }, sinPedidos);
    expect(t).not.toMatch(/300\.000|tel\./);
    expect(t).toMatch(/no ve: los pedidos y saldos, los contratos/);
    expect((await usar("que_falta_para_cerrar", { pedido_id: "ped" }, sinPedidos)).mal).toBe(true);
  });
  it("qué falta para cerrar, por pedido o por trabajo; lo de otro estudio no existe", async () => {
    B.agregar("fotofficeContrato", { id: "con", workspaceId: "w1", pedidoId: "ped", clientId: "cli", number: "5", status: "ENVIADO" });
    for (const a of [{ pedido_id: "2026-0100" }, { proyecto_id: "77" }]) {
      const t = await bien("que_falta_para_cerrar", a);
      expect(t).toContain("contrato 5 sin firmar (enviado)");
      expect(t).toContain("está en «Preparación»");
      expect(t).toContain("pedirle la reseña");
    }
    expect((await usar("que_falta_para_cerrar", {})).mal).toBe(true);
    B.agregar("fotofficePedido", { id: "ajeno", workspaceId: "w2", number: "9", clientId: "x", status: "CONFIRMADO", items: [], totals: {}, totalArs: "1" });
    expect((await usar("que_falta_para_cerrar", { pedido_id: "ajeno" })).mal).toBe(true);
  });
  it("resumen de la semana", async () => {
    const t = await bien("resumen_de_la_semana");
    expect(t).toMatch(/Vendido: \$\s?300\.000 en 1 pedidos/);
    expect(t).toMatch(/Cuotas vencidas: 2, por \$\s?105\.000\. De los últimos 90 días: 1, por \$\s?100\.000/);
    expect(t).toContain("Trabajos atrasados: 1");
    expect(t).toContain("XV de Mora");
  });
});
