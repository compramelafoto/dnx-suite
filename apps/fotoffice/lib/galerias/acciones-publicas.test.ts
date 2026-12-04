import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let ip = "1.1.1.1";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": ip }) }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => null }));
vi.mock("@/lib/presupuestos/vistas", () => ({ esDelEquipo: async () => false }));
const despues: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => despues.push(fn) }));
vi.mock("@/lib/presupuestos/sitio", () => ({ workspaceDelSlug: async (s: unknown) => (s === "dnxestudio" ? "ws-1" : null) }));
const P = vi.hoisted(() => ({
  elegirFoto: vi.fn(async () => ({ ok: true, cantidad: 1 })),
  comentarFoto: vi.fn(),
  enviarSeleccion: vi.fn(),
  urlDeDescarga: vi.fn(),
  descargarOriginal: vi.fn(async () => ({ ok: true, url: "https://r2.test/o" })),
  urlsDeVista: vi.fn(),
}));
vi.mock("@/lib/galerias/publico", () => P);
const DL = vi.hoisted(() => ({
  pedirDescargaDeCliente: vi.fn(async () => ({ ok: true, id: "d1", yaEnCurso: false })),
  urlDeParteDeCliente: vi.fn(async () => ({ ok: true, url: "https://r2.test/parte" })),
}));
vi.mock("@/lib/galerias/descargas", () => DL);
const aviso = vi.hoisted(() => vi.fn(async () => ({ cliente: "ENVIADO", estudio: "ENVIADO" })));
vi.mock("@/lib/galerias/avisos", () => ({ avisarSeleccionEnviada: aviso }));
const avance = vi.hoisted(() => vi.fn(async () => ({ movidos: [] })));
vi.mock("@/lib/proyectos/avance-automatico", () => ({ avanzarPorGaleria: avance }));
// Clave de acceso: por omisión la organización no tiene; cada prueba de la clave la enciende.
const CL = vi.hoisted(() => ({ clave: null as string | null, marca: false, recordadas: [] as string[] }));
vi.mock("@/lib/galerias/clave-acceso-servidor", () => ({
  claveDeGalerias: async () => CL.clave,
  pasaLaClave: async () => CL.clave === null || CL.marca,
  recordarClave: async (_ws: string, c: string) => {
    CL.recordadas.push(c);
    CL.marca = true;
  },
}));

const A = await import("../../app/galeria-cliente/[workspaceSlug]/[token]/acciones");
const { resetRateLimit } = await import("@/lib/geocode/rate-limit");
const V = await import("../../app/galeria-cliente/[workspaceSlug]/[token]/visitante");

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimit();
  despues.length = 0;
  ip = "1.1.1.1";
  CL.clave = null;
  CL.marca = false;
  CL.recordadas.length = 0;
});

describe("clave de acceso", () => {
  it("con clave y sin la marca del navegador, ninguna acción toca la base", async () => {
    CL.clave = "123456";
    const r = await A.elegirFotoAction("dnxestudio", "tok", "f1", true);
    expect(r).toMatchObject({ ok: false, codigo: "INVALIDO" });
    expect(P.elegirFoto).not.toHaveBeenCalled();
  });
  it("la clave incorrecta no deja marca; la correcta sí, y después las acciones pasan", async () => {
    CL.clave = "123456";
    expect(await A.entrarConClaveAction("dnxestudio", "000000")).toMatchObject({ ok: false });
    expect(CL.recordadas).toEqual([]);
    expect(await A.entrarConClaveAction("dnxestudio", " 123456 ")).toEqual({ ok: true });
    expect(CL.recordadas).toEqual(["123456"]);
    expect((await A.elegirFotoAction("dnxestudio", "tok", "f1", true)).ok).toBe(true);
  });
  it("frena a 10 intentos de clave por IP", async () => {
    CL.clave = "123456";
    for (let i = 0; i < 10; i++) await A.entrarConClaveAction("dnxestudio", "x" + i);
    expect(await A.entrarConClaveAction("dnxestudio", "123456")).toMatchObject({ ok: false });
    expect(CL.recordadas).toEqual([]);
  });
  it("sin clave en la organización, entrar responde que sí sin dejar marca; slug desconocido no", async () => {
    expect(await A.entrarConClaveAction("dnxestudio", "loquesea")).toEqual({ ok: true });
    expect(CL.recordadas).toEqual([]);
    expect((await A.entrarConClaveAction("otro", "123456")).ok).toBe(false);
  });
});

describe("descarga del original", () => {
  it("pasa el workspace del slug y 400 intentos por IP cada 10 minutos", async () => {
    expect(await A.descargarOriginalAction("dnxestudio", "tok", "f1")).toEqual({ ok: true, url: "https://r2.test/o" });
    expect(P.descargarOriginal).toHaveBeenCalledWith("ws-1", "tok", "f1");
    for (let i = 0; i < 399; i++) await A.descargarOriginalAction("dnxestudio", "tok", "f1");
    expect(await A.descargarOriginalAction("dnxestudio", "tok", "f1")).toMatchObject({ ok: false, codigo: "TOPE" });
    expect(await A.descargarOriginalAction("nadie", "tok", "f1")).toMatchObject({ ok: false });
  });
});

describe("acciones públicas: freno y workspace", () => {
  it("un slug desconocido da 'no válido' sin llegar a la lógica", async () => {
    expect(await A.elegirFotoAction("nadie", "t", "f1", true)).toMatchObject({ ok: false, codigo: "INVALIDO" });
    expect(P.elegirFoto).not.toHaveBeenCalled();
  });
  it("pasa el workspace del slug (no uno que mande el navegador) y el token tal cual", async () => {
    await A.elegirFotoAction("dnxestudio", "tok", "f1", true);
    expect(P.elegirFoto).toHaveBeenCalledWith("ws-1", "tok", "f1", true);
  });
  it("enviar: tras 10 intentos desde la misma IP, el freno responde sin tocar la base; otra IP sigue pasando", async () => {
    P.enviarSeleccion.mockResolvedValue({ ok: false, error: "x", codigo: "REGLA" });
    for (let i = 0; i < 10; i++) expect(await A.enviarSeleccionAction("dnxestudio", "t", "")).toMatchObject({ codigo: "REGLA" });
    expect(await A.enviarSeleccionAction("dnxestudio", "t", "")).toMatchObject({ ok: false, codigo: "TOPE" });
    expect(P.enviarSeleccion).toHaveBeenCalledTimes(10);
    ip = "2.2.2.2";
    expect(await A.enviarSeleccionAction("dnxestudio", "t", "")).toMatchObject({ codigo: "REGLA" });
  });
  it("cada acción tiene su propio contador", async () => {
    P.enviarSeleccion.mockResolvedValue({ ok: false, error: "x", codigo: "REGLA" });
    for (let i = 0; i < 11; i++) await A.enviarSeleccionAction("dnxestudio", "t", "");
    await A.elegirFotoAction("dnxestudio", "t", "f1", true);
    expect(P.elegirFoto).toHaveBeenCalledTimes(1);
  });
  it("la página: 60 aperturas por IP cada 10 minutos", async () => {
    for (let i = 0; i < 60; i++) expect((await V.visitanteDelEnlace()).permitido).toBe(true);
    expect((await V.visitanteDelEnlace()).permitido).toBe(false);
    ip = "3.3.3.3";
    expect((await V.visitanteDelEnlace()).permitido).toBe(true);
  });
});

describe("enviar y los correos", () => {
  it("al enviar bien, programa los avisos con after() (y no los espera); al fallar, no manda nada", async () => {
    const hecho = { ok: true, cantidad: 3, enviadaEn: "10 de octubre", aviso: { workspaceId: "ws-1", galeriaId: "g1", galeriaClienteId: "gc1", cantidad: 3 } };
    P.enviarSeleccion.mockResolvedValueOnce(hecho);
    const r = await A.enviarSeleccionAction("dnxestudio", "t", "hola");
    expect(r).toEqual({ ok: true, cantidad: 3, enviadaEn: "10 de octubre" });
    expect(aviso).not.toHaveBeenCalled();
    // Los correos y el avance automático del trabajo (etapa 4 de Proyectos), los dos después de responder.
    expect(despues).toHaveLength(2);
    await despues[0]!();
    expect(aviso).toHaveBeenCalledWith(hecho.aviso);
    await despues[1]!();
    expect(avance).toHaveBeenCalledWith("ws-1", "g1", "SELECCION_ENVIADA", expect.stringMatching(/^gc1:/));

    despues.length = 0;
    P.enviarSeleccion.mockResolvedValueOnce({ ok: false, error: "ya", codigo: "SOLO_LECTURA" });
    expect(await A.enviarSeleccionAction("dnxestudio", "t", "")).toMatchObject({ ok: false });
    expect(despues).toHaveLength(0);
  });
});

describe("descarga completa por correo", () => {
  it("pedirla pasa el workspace del slug y el token, y frena a 10 intentos por IP", async () => {
    expect(await A.pedirDescargaAction("dnxestudio", "tok")).toEqual({ ok: true, yaEnCurso: false });
    expect(DL.pedirDescargaDeCliente).toHaveBeenCalledWith("ws-1", "tok");
    for (let i = 0; i < 9; i++) await A.pedirDescargaAction("dnxestudio", "tok");
    expect(await A.pedirDescargaAction("dnxestudio", "tok")).toMatchObject({ ok: false, codigo: "TOPE" });
    ip = "2.2.2.2";
    expect(await A.pedirDescargaAction("nadie", "tok")).toMatchObject({ ok: false, codigo: "INVALIDO" });
  });
  it("las fallas llegan con su mensaje (y el tope diario como TOPE)", async () => {
    DL.pedirDescargaDeCliente.mockResolvedValueOnce({ ok: false, error: "Ya pediste 3 veces", codigo: "TOPE" } as never);
    expect(await A.pedirDescargaAction("dnxestudio", "tok")).toEqual({ ok: false, error: "Ya pediste 3 veces", codigo: "TOPE" });
    DL.pedirDescargaDeCliente.mockResolvedValueOnce({ ok: false, error: "Sin correo", codigo: "GENERICO" } as never);
    expect(await A.pedirDescargaAction("dnxestudio", "tok")).toEqual({ ok: false, error: "Sin correo", codigo: "REGLA" });
  });
  it("bajar una parte pasa workspace, token, descarga, tipo y número tal cual (la lógica revalida todo)", async () => {
    expect(await A.descargarParteAction("dnxestudio", "tok", "d1", "ZIP", 2)).toEqual({ ok: true, url: "https://r2.test/parte" });
    expect(DL.urlDeParteDeCliente).toHaveBeenCalledWith("ws-1", "tok", "d1", "ZIP", 2);
    expect(await A.descargarParteAction("nadie", "tok", "d1", "ZIP", 2)).toMatchObject({ ok: false, codigo: "INVALIDO" });
    DL.urlDeParteDeCliente.mockResolvedValueOnce({ ok: false, error: "Ya no está" } as never);
    expect(await A.descargarParteAction("dnxestudio", "tok", "d1", "ZIP", 2)).toEqual({ ok: false, error: "Ya no está", codigo: "REGLA" });
  });
});
