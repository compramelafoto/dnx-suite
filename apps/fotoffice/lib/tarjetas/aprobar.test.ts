import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ enviar: vi.fn(), dibujar: vi.fn(), guardados: [] as string[], borrados: [] as string[], leidos: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/proyectos/proveedor", () => ({ enviarAlProveedor: H.enviar }));
vi.mock("./hoja", () => ({ dibujarHoja: H.dibujar }));
vi.mock("@/lib/galerias/almacen", () => ({ leerObjeto: async (k: string) => { H.leidos.push(k); return Buffer.from(k); } }));
vi.mock("@/lib/carpetas/almacen", () => ({
  guardarArchivoGenerado: async (k: string) => void H.guardados.push(k),
  borrarArchivoGuardado: async (k: string) => void H.borrados.push(k),
}));
vi.mock("@/lib/mi-dia/acceso", () => ({ esDuenoOAdministrador: (r: string | null) => r === "WORKSPACE_OWNER" || r === "WORKSPACE_ADMIN" }));
vi.mock("@/lib/proyectos/acceso", async (o) => ({ ...(await o<object>()), puedeGestionarProyectos: (c: { role: string | null }) => c.role !== "NADIE" }));

const { aprobar, enviar, guardar, MENSAJES, rearmar, vistaPreviaDeHoja, TAREA_DISENAR } = await import("./aprobar");
const { armarTrabajo } = await import("./armar");
const { tildarTarea } = await import("../circuitos/tareas");

const WS = "ws-1";
const [SABI, CAMI, EVE] = [995, 997, 1123];
const ctx = (userId = CAMI, role = "STAFF") => ({ workspaceId: WS, userId, userLabel: "x", role }) as never;
const armado = () => B.datos.fotofficeTarjetasArmado[0]!;
const proyecto = () => B.datos.fotofficeProyecto.find((p) => p.id === "prT")!;
const archivos = () => B.datos.fotofficeArchivoTrabajo;
const tareas = () => B.datos.fotofficeTask.filter((t) => String(t.origenKey).startsWith("tarjetas:"));

beforeEach(async () => {
  B.vaciar();
  H.guardados.length = H.borrados.length = H.leidos.length = 0;
  H.dibujar.mockReset().mockResolvedValue(Buffer.from("jpg"));
  H.enviar.mockReset().mockImplementation(async () => {
    proyecto().proveedorEnviadoAt = new Date();
    return { ok: true, porCorreo: true, aviso: "Pedido enviado por correo a Fotolag." };
  });
  B.agregar("fotofficeTarjetasAjustes", { workspaceId: WS, encendido: true, circuitId: "cT", aprobadores: [SABI, CAMI], proveedorId: "lab" });
  B.agregar("fotofficeProveedor", { id: "lab", workspaceId: WS, name: "Fotolag" });
  B.agregar("fotofficeCircuit", { id: "cT", workspaceId: WS, name: "Tarjetas", kind: "TRABAJO" });
  B.agregar("fotofficeProyecto", { id: "prT", workspaceId: WS, number: "3", name: "Tarjetas", clientId: "cl1", circuitId: "cT", pedidoId: "p1", proveedorMensaje: "Retira Cami", entregaPrometida: new Date("2027-02-20T12:00:00Z") });
  B.agregar("fotofficeGaleria", { id: "g", workspaceId: WS, proyectoId: "prT", number: "1", name: "Sesión de Uma XV", status: "PUBLICADA" });
  B.agregar("fotofficeGaleriaCliente", { id: "gc", workspaceId: WS, galeriaId: "g", name: "I", tokenHash: "h", status: "EN_REVISION", submittedAt: new Date() });
  for (let i = 0; i < 14; i++) {
    B.agregar("fotofficeGaleriaFoto", { id: `f${i}`, workspaceId: WS, galeriaId: "g", fileName: `${i}`, originalKey: `orig${i}`, viewKey: `vista${i}`, status: "LISTA", mediaType: "FOTO", width: 3, height: 2, order: i });
    if (i < 13) B.agregar("fotofficeGaleriaSeleccion", { id: `s${i}`, workspaceId: WS, galeriaClienteId: "gc", fotoId: `f${i}` });
  }
  B.agregar("fotofficeTask", { id: "dis", workspaceId: WS, subjectType: "PROYECTO", subjectId: "prT", title: TAREA_DISENAR });
  expect((await armarTrabajo(WS, "prT", new Date())).ok).toBe(true);
});
const ok = () => aprobar(ctx(), "prT", { version: armado().version, nombreConfirmado: true });

describe("aprobar", () => {
  it("cierra la tarea de las dos", async () => {
    expect(await ok()).toEqual({ ok: true });
    expect(armado()).toMatchObject({ estado: "APROBADO", aprobadoPorUserId: CAMI });
    expect(tareas().every((t) => t.doneAt instanceof Date && t.doneByUserId === CAMI)).toBe(true);
    expect(archivos()).toHaveLength(0);
  });
  it("pide nombre, confirmación, la versión que se vio y ser quien aprueba", async () => {
    const v = armado().version as number;
    expect(await aprobar(ctx(), "prT", { version: v, nombreConfirmado: false })).toEqual({ ok: false, error: MENSAJES.confirmar });
    expect(await aprobar(ctx(), "prT", { version: v, nombreConfirmado: "si" })).toEqual({ ok: false, error: MENSAJES.confirmar });
    expect(await aprobar(ctx(), "prT", { version: v - 1, nombreConfirmado: true })).toEqual({ ok: false, error: MENSAJES.cambio });
    expect(await aprobar(ctx(EVE), "prT", { version: v, nombreConfirmado: true })).toEqual({ ok: false, error: MENSAJES.noAprueba });
    expect(await aprobar(ctx(CAMI, "NADIE"), "prT", { version: v, nombreConfirmado: true })).toMatchObject({ ok: false });
    armado().nombre = "  ";
    expect(await aprobar(ctx(), "prT", { version: v, nombreConfirmado: true })).toEqual({ ok: false, error: MENSAJES.nombre });
    armado().nombre = "Uma";
    expect(await aprobar(ctx(4, "WORKSPACE_OWNER"), "prT", { version: v, nombreConfirmado: true })).toEqual({ ok: true });
  });
  it("no aprueba si una de las fotos ya no existe", async () => {
    B.datos.fotofficeGaleriaFoto.splice(0, 1);
    expect(await ok()).toEqual({ ok: false, error: MENSAJES.foto });
  });
  it("su tarea no se tilda a mano", async () => {
    expect(await tildarTarea(ctx(), tareas()[0]!.id as string, true)).toMatchObject({ ok: false });
  });
});

describe("guardar", () => {
  const datos = (c: Record<string, unknown> = {}) => ({ piezas: armado().piezas, nombre: "Peñélope", cantidad: 45, version: armado().version, ...c });
  it("vuelve a pedir la aprobación y reabre las tareas", async () => {
    await ok();
    expect(await guardar(ctx(EVE), "prT", datos())).toEqual({ ok: true });
    expect(armado()).toMatchObject({ estado: "PARA_APROBAR", aprobadoPorUserId: null, aprobadoAt: null, nombre: "Peñélope", cantidad: 45, version: 1 });
    expect(tareas().every((t) => t.doneAt === null)).toBe(true);
  });
  it("rechaza una foto fuera de la selección, una cantidad mala y una versión vieja", async () => {
    const piezas = [...(armado().piezas as object[])];
    piezas[0] = { ...piezas[0], fotoId: "f13" };
    expect(await guardar(ctx(), "prT", datos({ piezas }))).toEqual({ ok: false, error: MENSAJES.foto });
    for (const cantidad of [0, 1.5, 1001, "60"]) expect(await guardar(ctx(), "prT", datos({ cantidad }))).toMatchObject({ ok: false });
    expect(await guardar(ctx(), "prT", datos({ version: 7 }))).toEqual({ ok: false, error: MENSAJES.cambio });
  });
});

describe("rearmar", () => {
  it("vuelve a elegir las fotos y conserva el nombre corregido", async () => {
    await guardar(ctx(), "prT", { piezas: armado().piezas, nombre: "Uma Luz", cantidad: 80, version: 0 });
    B.datos.fotofficeGaleriaSeleccion.splice(0, 2);
    expect(await rearmar(ctx(), "prT")).toEqual({ ok: true });
    expect(armado()).toMatchObject({ nombre: "Uma Luz", cantidad: 80, estado: "PARA_APROBAR" });
    expect((armado().piezas as { fotoId: string }[]).some((p) => p.fotoId === "f0" || p.fotoId === "f1")).toBe(false);
  });
});

describe("enviar", () => {
  const mandar = () => enviar(ctx(), "prT", { proveedorId: "lab" });
  it("sin aprobar no manda ni guarda nada", async () => {
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.sinAprobar });
    expect([H.enviar.mock.calls.length, archivos().length, H.guardados.length]).toEqual([0, 0, 0]);
  });
  it("dibuja las 5 desde los originales, deja las indicaciones y manda una vez", async () => {
    await ok();
    expect(await mandar()).toMatchObject({ ok: true, aviso: expect.stringContaining("Fotolag") });
    expect(H.leidos).toHaveLength(10);
    expect(H.leidos.every((k) => k.startsWith("orig"))).toBe(true);
    expect(archivos()).toHaveLength(5);
    expect(archivos()[0]).toMatchObject({ estado: "LISTO", nombre: "UMA XV - hoja 1 de 5 - 13x18 - 6 COPIAS.jpg" });
    expect(H.enviar.mock.calls[0]!.slice(1, 3)).toEqual(["prT", "lab"]);
    expect(H.enviar.mock.calls[0]![3]).toMatch(/30 copias 13x18[\s\S]*20\/02\/2027[\s\S]*Retira Cami/);
    expect(proyecto().proveedorMensaje).toBe(H.enviar.mock.calls[0]![3]);
    expect(armado().estado).toBe("ENVIADO");
    expect(B.datos.fotofficeTask.find((t) => t.id === "dis")!.doneAt).toBeInstanceOf(Date);
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.enviadas });
  });
  it("dos a la vez mandan un solo correo", async () => {
    await ok();
    const r = await Promise.all([mandar(), mandar()]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(H.enviar).toHaveBeenCalledTimes(1);
    expect(archivos()).toHaveLength(5);
  });
  it("si el correo no sale, vuelve a APROBADO sin dejar archivos que salgan solos", async () => {
    await ok();
    H.enviar.mockResolvedValueOnce({ ok: false, error: "El correo no salió." });
    expect(await mandar()).toEqual({ ok: false, error: "El correo no salió." });
    expect(armado().estado).toBe("APROBADO");
    expect(archivos()).toHaveLength(0);
    expect(H.borrados).toHaveLength(5);
    expect(proyecto().proveedorMensaje).toBe("Retira Cami");
    expect(await mandar()).toMatchObject({ ok: true });
  });
  it("si no se sabe si el correo salió, conserva las hojas, queda enviado y lo avisa", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await ok();
    for (const falla of ["incierto", "excepcion"]) {
      proyecto().proveedorEnviadoAt = null;
      armado().estado = "APROBADO";
      if (falla === "incierto") H.enviar.mockResolvedValueOnce({ ok: false, error: "x", incierto: true });
      else H.enviar.mockRejectedValueOnce(new Error("base"));
      expect(await mandar()).toEqual({ ok: true, aviso: MENSAJES.incierto });
      expect(archivos()).toHaveLength(5);
      expect(proyecto()).toMatchObject({ proveedorId: "lab", proveedorEnviadoAt: expect.any(Date) });
      expect(armado().estado).toBe("ENVIADO");
    }
    expect(B.datos.fotofficeProyectoNota).toHaveLength(2);
    log.mockRestore();
  });
  it("si falla el dibujo no manda nada", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await ok();
    H.dibujar.mockResolvedValueOnce(Buffer.from("a")).mockRejectedValueOnce(new Error("x"));
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.dibujo });
    expect([H.enviar.mock.calls.length, archivos().length, H.borrados.length, armado().estado]).toEqual([0, 0, 1, "APROBADO"]);
    log.mockRestore();
  });
  it("no manda si la carpeta tiene otros archivos, el trabajo está suspendido o el laboratorio no es del espacio", async () => {
    await ok();
    B.agregar("fotofficeArchivoTrabajo", { id: "otro", workspaceId: WS, proyectoId: "prT", key: "k", nombre: "a.jpg", tipo: "image/jpeg", estado: "LISTO" });
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.otrosArchivos });
    archivos().length = 0;
    expect(await enviar(ctx(), "prT", { proveedorId: "ajeno" })).toMatchObject({ ok: false });
    proyecto().suspendedAt = new Date();
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.suspendido });
    expect(H.enviar).not.toHaveBeenCalled();
  });
  it("un envío cortado se retoma pasados 10 minutos", async () => {
    await ok();
    Object.assign(armado(), { estado: "ENVIANDO", updatedAt: new Date() });
    expect(await mandar()).toEqual({ ok: false, error: MENSAJES.enviando });
    armado().updatedAt = new Date(Date.now() - 11 * 60_000);
    expect(await mandar()).toMatchObject({ ok: true });
  });
});

describe("vistaPreviaDeHoja", () => {
  it("usa las vistas, y nada para otro espacio, una hoja que no existe o una foto que ya no está", async () => {
    expect(await vistaPreviaDeHoja(WS, "prT", 1)).toBeInstanceOf(Buffer);
    expect(H.leidos.every((k) => k.startsWith("vista"))).toBe(true);
    expect(await vistaPreviaDeHoja("otro", "prT", 1)).toBeNull();
    expect(await vistaPreviaDeHoja(WS, "prT", 6)).toBeNull();
    B.datos.fotofficeGaleriaFoto.length = 0;
    expect(await vistaPreviaDeHoja(WS, "prT", 1)).toBeNull();
  });
});
