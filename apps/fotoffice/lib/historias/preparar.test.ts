import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Orquestador de la preparación diaria con una base en memoria: prisma, R2, sharp (medirFoto),
 * el dibujo y la lectura de fechas van simulados; las reglas (plan, elegir fotos, plantillas,
 * etiquetas, atrasadas, dedicatorias) son las de verdad.
 */
const H = vi.hoisted(() => {
  const db = {
    ajustes: [] as any[],
    galerias: [] as any[],
    fotos: [] as any[],
    historias: [] as any[],
    solicitudes: [] as any[],
    proveedores: [] as any[],
  };
  let n = 0;
  const id = (p: string) => `${p}${++n}`;

  const cumple = (fila: any, where: any = {}): boolean =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      if (k === "OR") return v.some((w: any) => cumple(fila, w));
      const x = fila[k];
      if (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v)) {
        if ("in" in v) return v.in.includes(x);
        if ("lte" in v) return x != null && x <= v.lte;
        if ("lt" in v) return x != null && x < v.lt;
        if ("not" in v) return x !== v.not;
      }
      return x === v;
    });
  const buscar = (filas: any[], args: any = {}) => {
    let r = filas.filter((f) => cumple(f, args.where));
    if (args.orderBy?.scheduleAt === "asc") r = [...r].sort((a, b) => a.scheduleAt - b.scheduleAt);
    if (args.orderBy?.scheduleAt === "desc") r = [...r].sort((a, b) => b.scheduleAt - a.scheduleAt);
    return args.take !== undefined ? r.slice(0, args.take) : r;
  };

  const ajustes = {
    publicar: false,
    porDiaPorCuenta: 5,
    porEvento: 3,
    horarios: ["10:00", "12:00", "14:00", "17:00", "19:00", "21:00"],
    cuentaEstudioId: "acc-e" as string | null,
    cuentaFotografiaId: "acc-f" as string | null,
  };

  const prisma = {
    fotofficeHistoriasAjustes: { findMany: async () => db.ajustes },
    fotofficeGaleria: {
      findMany: async (args: any) => {
        const w = { ...args.where };
        delete w.kind;
        delete w.status;
        delete w.archivedAt;
        return buscar(db.galerias, { where: w }).map((g) => ({
          ...g,
          kind: "ENTREGA",
          status: "PUBLICADA",
          archivedAt: null,
          proyecto: { eventDate: g.eventDate ?? null },
          _count: { fotos: db.fotos.filter((f) => f.galeriaId === g.id).length },
        }));
      },
      update: vi.fn(async ({ where, data }: any) => Object.assign(db.galerias.find((g) => g.id === where.id), data)),
    },
    fotofficeGaleriaFoto: {
      findMany: async (args: any) => buscar(db.fotos, { where: { galeriaId: args.where.galeriaId } }),
    },
    fotofficeHistoria: {
      findMany: async (args: any) => {
        const r = buscar(db.historias, args);
        return r;
      },
      findFirst: async (args: any) => buscar(db.historias, args)[0] ?? null,
      findUnique: async ({ where }: any) => {
        const h = db.historias.find((x) => x.id === where.id);
        if (!h) return null;
        const g = db.galerias.find((x) => x.id === h.galeriaId);
        return { ...h, galeria: { ...g, proveedores: db.proveedores.filter((p) => p.galeriaId === g.id) } };
      },
      createMany: vi.fn(async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const d of data) {
          const dup = db.historias.some((h) => h.galeriaId === d.galeriaId && h.motivo === d.motivo && h.ordinal === d.ordinal);
          if (dup) {
            if (!skipDuplicates) throw Object.assign(new Error("único"), { code: "P2002" });
            continue;
          }
          db.historias.push({ id: id("h"), estado: "PREPARANDO", fotoIds: [], archivoKey: null, plantillaId: null, publishRequestId: null, error: null, ...d });
          count++;
        }
        return { count };
      }),
      update: vi.fn(async ({ where, data }: any) => Object.assign(db.historias.find((h) => h.id === where.id), data)),
      updateMany: async ({ where, data }: any) => {
        const r = buscar(db.historias, { where });
        r.forEach((h) => Object.assign(h, data));
        return { count: r.length };
      },
    },
    dnxSocialPublishRequest: {
      upsert: vi.fn(async ({ where, create }: any) => {
        const ya = db.solicitudes.find((s) => s.idempotencyKey === where.idempotencyKey);
        if (ya) return ya;
        const s = { id: id("r"), ...create };
        db.solicitudes.push(s);
        return s;
      }),
      findUnique: async ({ where }: any) =>
        db.solicitudes.find((s) => (where.id ? s.id === where.id : s.idempotencyKey === where.idempotencyKey)) ?? null,
      update: async ({ where, data }: any) => Object.assign(db.solicitudes.find((s) => s.id === where.id), data),
      updateMany: async ({ where, data }: any) => {
        const r = buscar(db.solicitudes, { where });
        r.forEach((s) => Object.assign(s, data));
        return { count: r.length };
      },
    },
    $transaction: async (ops: any): Promise<any> => (typeof ops === "function" ? ops(prisma) : Promise.all(ops)),
  };

  return {
    db,
    ajustes,
    prisma,
    send: vi.fn(async (_cmd: any): Promise<any> => ({})),
    medirFoto: vi.fn(async (_b: Buffer): Promise<any> => ({})),
    dibujar: vi.fn(async (_i: any) => Buffer.from("jpeg")),
    guardar: vi.fn(async () => {}),
    verificar: vi.fn(async (_w: string) => {}),
    leerFechas: vi.fn(async (_id: string) => "OK"),
    syncProv: vi.fn(async (_id: string) => ({ agregados: 0 })),
    syncNyf: vi.fn(async (_id: string) => ({ nombre: false, fecha: false })),
    syncProt: vi.fn(async (_id: string) => ({ agregados: 0 })),
    fechaDeToma: vi.fn(() => null as string | null),
    elegirSpy: vi.fn((..._a: any[]) => {}),
    plantillaSpy: vi.fn((_i: any) => {}),
    /** Detector de caras simulado; null = Rekognition sin configurar. */
    detector: null as null | ((b: Buffer) => Promise<any[]>),
  };
});

vi.mock("@repo/db", () => ({ prisma: H.prisma }));
vi.mock("@/lib/ficha/adjuntos-r2", () => ({ clienteR2Privado: () => ({ send: H.send }), bucketR2Privado: () => "privado" }));
vi.mock("@/lib/fotolibro/modo/exif", () => ({ BYTES_EXIF: 131072, fechaDeToma: H.fechaDeToma }));
vi.mock("./ajustes", () => ({ leerAjustes: async () => H.ajustes }));
vi.mock("./cuentas", () => ({ verificarCuentasDnx: H.verificar }));
vi.mock("./fechas-servidor", () => ({ leerFechasDeGaleria: H.leerFechas }));
vi.mock("./medir-foto", async (orig) => ({ ...(await orig<object>()), medirFoto: H.medirFoto }));
vi.mock("./render", () => ({ dibujarCollage: H.dibujar }));
vi.mock("./caras", () => ({ detectorDeCaras: () => H.detector }));
vi.mock("./almacen-historias", () => ({
  claveHistoria: (w: string, h: string) => `historias/${w}/${h}.jpg`,
  guardarHistoria: H.guardar,
}));
vi.mock("./proveedores-servidor", () => ({
  sincronizarProveedoresDeGaleria: H.syncProv,
  sincronizarProtagonistasDeGaleria: H.syncProt,
  sincronizarNacimientoDeGaleria: async () => ({ agregados: 0 }),
  sincronizarNombreYFechaDeGaleria: H.syncNyf,
}));
vi.mock("./publicar", () => ({ APLICACION: "FOTOFFICE_HISTORIAS" }));
vi.mock("./elegir-fotos", async (orig) => {
  const real = await orig<typeof import("./elegir-fotos")>();
  return { elegirFotos: (...a: Parameters<typeof real.elegirFotos>) => (H.elegirSpy(...a), real.elegirFotos(...a)) };
});
vi.mock("./collages/plantillas", async (orig) => {
  const real = await orig<typeof import("./collages/plantillas")>();
  return { ...real, elegirPlantilla: (i: Parameters<typeof real.elegirPlantilla>[0]) => (H.plantillaSpy(i), real.elegirPlantilla(i)) };
});

const { prepararHistorias, prepararUna, MUESTRA_FOTOS } = await import("./preparar");
const { instanteART } = await import("./plan");

const AHORA = new Date("2026-12-10T10:30:00Z"); // jueves 10/12, 07:30 ART

function galeria(id: string, extra: Record<string, unknown> = {}) {
  const g = {
    id,
    workspaceId: "w1",
    name: "XV Jazmin",
    historiasActivas: true,
    status: "PUBLICADA",
    archivedAt: null,
    publishedAt: new Date("2026-12-01T00:00:00Z"),
    eventDate: new Date("2026-11-20T00:00:00Z"),
    tipoEvento: "XV",
    nombreHistoria: null,
    protagonistas: ["@Jazmin.P"],
    fechasLeidasEn: new Date("2026-12-02T00:00:00Z"),
    fechaFestejo: null,
    fechaEvento: null,
    fechasRevisar: false,
    ...extra,
  };
  H.db.galerias.push(g);
  // 60 fotos: verticales las pares, horizontales las impares.
  for (let i = 0; i < 60; i++) {
    H.db.fotos.push({ id: `${id}-f${i}`, galeriaId: id, viewKey: `vista/${id}/${i}`, originalKey: `orig/${id}/${i}`, order: i });
  }
  return g;
}

function medidaDe(clave: string) {
  const i = Number(clave.split("/").pop());
  // Hashes bien distintos entre fotos (ninguna casi duplicada).
  let hash = 0n;
  for (let b = 0; b < 64; b++) if (((i * 2654435761) >>> (b % 32)) & 1 ? b % 3 !== 0 : b % 5 === 0) hash |= 1n << BigInt(b);
  return { brillo: 120, nitidez: 100 + i, hash: hash ^ (BigInt(i) << 40n), ancho: i % 2 ? 3000 : 2000, alto: i % 2 ? 2000 : 3000 };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(H.db, { ajustes: [{ workspaceId: "w1" }], galerias: [], fotos: [], historias: [], solicitudes: [], proveedores: [] });
  Object.assign(H.ajustes, { cuentaEstudioId: "acc-e", cuentaFotografiaId: "acc-f", porDiaPorCuenta: 5 });
  H.verificar.mockReset().mockResolvedValue(undefined);
  H.syncProv.mockReset().mockResolvedValue({ agregados: 0 });
  H.dibujar.mockReset().mockResolvedValue(Buffer.from("jpeg"));
  H.send.mockImplementation(async (cmd: any) => ({ Body: { transformToByteArray: async () => new TextEncoder().encode(cmd.input.Key) } }));
  H.medirFoto.mockImplementation(async (b: Buffer) => medidaDe(b.toString()));
  H.fechaDeToma.mockReturnValue(null);
  H.detector = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("prepararHistorias", () => {
  it("sin espacios con ajustes no hace nada", async () => {
    H.db.ajustes = [];
    expect(await prepararHistorias(AHORA)).toEqual({ planificadas: 0, dibujadas: 0, errores: 0 });
    expect(H.verificar).not.toHaveBeenCalled();
  });

  it("planifica la semana, dibuja las de las próximas 48 h y deja programadas con su solicitud", async () => {
    galeria("g1");
    galeria("g2", { name: "Boda de Sofía y Franco", tipoEvento: "BODA" });
    H.db.proveedores.push({ galeriaId: "g1", instagram: "salonx" });

    const r = await prepararHistorias(AHORA);

    expect(H.verificar).toHaveBeenCalledWith("w1");
    expect(r.planificadas).toBe(6);
    expect(r.errores).toBe(0);
    const limite = AHORA.getTime() + 48 * 3600_000;
    const cerca = H.db.historias.filter((h) => h.scheduleAt.getTime() <= limite);
    expect(r.dibujadas).toBe(cerca.length);
    for (const h of cerca) expect(h.estado).toBe("PROGRAMADA");
    for (const h of H.db.historias.filter((h) => h.scheduleAt.getTime() > limite)) expect(h.estado).toBe("PREPARANDO");
    // proveedores y protagonistas sólo de las galerías con historias nuevas
    expect(H.syncProv.mock.calls.map((c) => c[0]).sort()).toEqual(["g1", "g2"]);
    expect(H.syncProt).toHaveBeenCalledTimes(2);

    const h = cerca.find((x) => x.galeriaId === "g1")!;
    const s = H.db.solicitudes.find((x) => x.id === h.publishRequestId)!;
    expect(s).toMatchObject({
      application: "FOTOFFICE_HISTORIAS",
      entityType: "FOTOFFICE_HISTORIA",
      entityId: h.id,
      idempotencyKey: `fotoffice:historia:${h.id}`,
      status: "SCHEDULED",
      approvalRequired: false,
      caption: "",
      platform: "INSTAGRAM",
      socialAccountId: h.cuenta === "ESTUDIO" ? "acc-e" : "acc-f",
      scheduleAt: h.scheduleAt,
      assets: [{ assetId: `${h.id}-0`, kind: "IMAGE", publicUrl: "", mimeType: "image/jpeg", sortOrder: 0 }],
    });
    const otra = h.cuenta === "ESTUDIO" ? "dnxfotografia" : "dnxestudio";
    expect(s.metadata).toEqual({ format: "STORY", userTags: [otra, "jazmin.p", "salonx"], plantillaId: h.plantillaId });
    expect(h.archivoKey).toBe(`historias/w1/${h.id}.jpg`);
    expect(h.fotoIds.length).toBeGreaterThan(0);
  });

  it("correrlo dos veces el mismo día no duplica nada", async () => {
    galeria("g1");
    await prepararHistorias(AHORA);
    const historias = H.db.historias.length;
    const solicitudes = H.db.solicitudes.length;
    const r = await prepararHistorias(new Date(AHORA.getTime() + 3600_000));
    expect(r.planificadas).toBe(0);
    expect(r.dibujadas).toBe(0);
    expect(H.db.historias).toHaveLength(historias);
    expect(H.db.solicitudes).toHaveLength(solicitudes);
    // Dos corridas a la vez: el único (galería+motivo+ordinal) frena el duplicado sin romper.
    for (const c of H.prisma.fotofficeHistoria.createMany.mock.calls) expect(c[0].skipDuplicates).toBe(true);
  });

  it("completa el tipo de evento vacío adivinándolo por el nombre", async () => {
    galeria("g1", { tipoEvento: null, name: "Boda de Ana y Luis" });
    await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(H.prisma.fotofficeGaleria.update).toHaveBeenCalledWith({ where: { id: "g1" }, data: { tipoEvento: "BODA" } });
  });

  it("lee la fecha real de hasta 15 fiestas por corrida", async () => {
    for (let i = 0; i < 18; i++) galeria(`f${String(i).padStart(2, "0")}`, { fechasLeidasEn: null });
    galeria("apagada", { fechasLeidasEn: null, historiasActivas: false, eventDate: new Date("2026-12-01T00:00:00Z") });
    await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(H.leerFechas).toHaveBeenCalledTimes(15);
    expect(H.leerFechas).not.toHaveBeenCalledWith("apagada");
  });

  it("a una fiesta sin fecha le busca primero la del cuestionario; si la encuentra, no lee las fotos", async () => {
    galeria("conForm", { fechasLeidasEn: null });
    galeria("sinForm", { fechasLeidasEn: null });
    galeria("conFecha", { fechaFestejo: new Date("2025-12-12T00:00:00Z") });
    H.syncNyf.mockImplementation(async (id: string) => {
      if (id !== "conForm") return { nombre: false, fecha: false };
      H.db.galerias.find((g: any) => g.id === id).fechaFestejo = new Date("2025-10-12T00:00:00Z");
      return { nombre: true, fecha: true };
    });
    await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(H.syncNyf).toHaveBeenCalledWith("conForm");
    expect(H.syncNyf).toHaveBeenCalledWith("sinForm");
    // «conFecha» no pasa por la búsqueda de fechas (sí después, si le arman historias).
    expect(H.syncNyf.mock.calls.findIndex((c) => c[0] === "conFecha")).not.toBe(0);
    expect(H.leerFechas).toHaveBeenCalledWith("sinForm");
    expect(H.leerFechas).not.toHaveBeenCalledWith("conForm");
  });

  it("crea las dedicatorias de la semana en @dnxfotografia a las 00:00 ART, etiquetando @dnxestudio y protagonistas", async () => {
    galeria("g1", { fechaFestejo: new Date("2025-12-12T00:00:00Z"), fechaEvento: new Date("2025-12-11T00:00:00Z"), eventDate: new Date("2025-12-11T00:00:00Z"), publishedAt: new Date("2025-12-20T00:00:00Z") });
    H.db.proveedores.push({ galeriaId: "g1", instagram: "salonx" });
    H.db.historias.push(
      ...[1, 2, 3].map((o) => ({ id: `viejo${o}`, workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: o, cuenta: o % 2 ? "ESTUDIO" : "FOTOGRAFIA", scheduleAt: new Date(`2025-12-2${o}T13:00:00Z`), estado: "PUBLICADA", fotoIds: [], plantillaId: null })),
    );

    await prepararHistorias(AHORA);

    const d = H.db.historias.find((h) => h.motivo === "CUMPLE")!;
    expect(d).toMatchObject({ galeriaId: "g1", ordinal: 2026, cuenta: "FOTOGRAFIA", estado: "PROGRAMADA" });
    expect(d.scheduleAt).toEqual(instanteART("2026-12-12", "00:00"));
    const s = H.db.solicitudes.find((x) => x.id === d.publishRequestId)!;
    expect(s.metadata.userTags).toEqual(["dnxestudio", "jazmin.p"]);
    expect(H.dibujar).toHaveBeenCalledWith(expect.objectContaining({ titulo: "Feliz cumple", nombre: "Jazmin", cuenta: "FOTOGRAFIA" }));
  });

  it("la dedicatoria usa el nombre cargado a mano en la galería («XV Mora» → «Mora»)", async () => {
    galeria("g1", { name: "XV Kalber", nombreHistoria: "XV Mora", fechaFestejo: new Date("2025-12-12T00:00:00Z"), fechaEvento: new Date("2025-12-11T00:00:00Z"), eventDate: new Date("2025-12-11T00:00:00Z"), publishedAt: new Date("2025-12-20T00:00:00Z") });
    H.db.historias.push(
      ...[1, 2, 3].map((o) => ({ id: `viejo${o}`, workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: o, cuenta: "ESTUDIO", scheduleAt: new Date(`2025-12-2${o}T13:00:00Z`), estado: "PUBLICADA", fotoIds: [], plantillaId: null })),
    );
    await prepararHistorias(AHORA);
    expect(H.dibujar).toHaveBeenCalledWith(expect.objectContaining({ titulo: "Feliz cumple", nombre: "Mora" }));
  });

  it("las atrasadas más de 12 h se reprograman (historia y solicitud) y las dedicatorias vencidas se sacan", async () => {
    galeria("g1");
    H.db.solicitudes.push({ id: "r1", idempotencyKey: "k1", status: "SCHEDULED" }, { id: "r2", idempotencyKey: "k2", status: "SCHEDULED" });
    H.db.historias.push(
      { id: "vieja", workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: new Date(AHORA.getTime() - 20 * 3600_000), estado: "PROGRAMADA", publishRequestId: "r1", fotoIds: [], plantillaId: "x" },
      { id: "cumple", workspaceId: "w1", galeriaId: "g1", motivo: "CUMPLE", ordinal: 2026, cuenta: "FOTOGRAFIA", scheduleAt: new Date(AHORA.getTime() - 30 * 3600_000), estado: "PROGRAMADA", publishRequestId: "r2", fotoIds: [], plantillaId: "y" },
    );

    await prepararHistorias(AHORA, { limiteDibujos: 0 });

    const vieja = H.db.historias.find((h) => h.id === "vieja")!;
    expect(vieja.estado).toBe("PROGRAMADA");
    expect(vieja.scheduleAt).toEqual(instanteART("2026-12-10", "10:00"));
    expect(H.db.solicitudes.find((s) => s.id === "r1")!.scheduleAt).toEqual(vieja.scheduleAt);
    expect(H.db.historias.find((h) => h.id === "cumple")!.estado).toBe("SACADA");
    expect(H.db.solicitudes.find((s) => s.id === "r2")!.status).toBe("CANCELLED");
    // el ordinal 2 de g1 va ≥ 2 días después del 1 reprogramado
    const dos = H.db.historias.find((h) => h.galeriaId === "g1" && h.ordinal === 2)!;
    expect(dos.scheduleAt.getTime()).toBeGreaterThanOrEqual(instanteART("2026-12-12", "10:00").getTime());
  });

  it("una atrasada cuya solicitud ya no existe se reprograma igual y no traba el espacio", async () => {
    galeria("g1");
    H.db.historias.push({ id: "vieja", workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: new Date(AHORA.getTime() - 20 * 3600_000), estado: "PROGRAMADA", publishRequestId: "no-existe", fotoIds: [], plantillaId: "x" });
    const r = await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(r.errores).toBe(0);
    expect(H.db.historias.find((h) => h.id === "vieja")!.scheduleAt).toEqual(instanteART("2026-12-10", "10:00"));
    expect(r.planificadas).toBe(2); // siguió con el plan
  });

  it("un error en una atrasada cuenta como error y no frena a las demás ni al plan", async () => {
    galeria("g1");
    galeria("g2");
    const tarde = (id: string, galeriaId: string) => ({ id, workspaceId: "w1", galeriaId, motivo: "EVENTO", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: new Date(AHORA.getTime() - 20 * 3600_000), estado: "PROGRAMADA", publishRequestId: null, fotoIds: [], plantillaId: "x" });
    H.db.historias.push(tarde("mala", "g1"), tarde("buena", "g2"));
    const original = H.prisma.fotofficeHistoria.updateMany;
    H.prisma.fotofficeHistoria.updateMany = async (args: any) => {
      if (args.where.id === "mala") throw new Error("base caída");
      return original(args);
    };
    try {
      const r = await prepararHistorias(AHORA, { limiteDibujos: 0 });
      expect(r.errores).toBe(1);
      expect(H.db.historias.find((h) => h.id === "buena")!.scheduleAt.getTime()).toBeGreaterThan(AHORA.getTime());
      expect(r.planificadas).toBeGreaterThan(0);
    } finally {
      H.prisma.fotofficeHistoria.updateMany = original;
    }
  });

  it("una dedicatoria vencida cuya solicitud está publicándose no se saca", async () => {
    galeria("g1");
    H.db.solicitudes.push({ id: "r2", idempotencyKey: "k2", status: "PUBLISHING" });
    H.db.historias.push({ id: "cumple", workspaceId: "w1", galeriaId: "g1", motivo: "CUMPLE", ordinal: 2026, cuenta: "FOTOGRAFIA", scheduleAt: new Date(AHORA.getTime() - 30 * 3600_000), estado: "PROGRAMADA", publishRequestId: "r2", fotoIds: [], plantillaId: "y" });
    await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(H.db.historias.find((h) => h.id === "cumple")!.estado).toBe("PROGRAMADA");
    expect(H.db.solicitudes.find((s) => s.id === "r2")!.status).toBe("PUBLISHING");
  });

  it("las dedicatorias de la semana ocupan cupo al reprogramar atrasadas", async () => {
    const ahora = new Date("2026-12-11T00:30:00Z"); // 10/12 21:30 ART: hoy ya no hay horarios
    H.ajustes.porDiaPorCuenta = 1;
    galeria("g1");
    galeria("g2", { fechaFestejo: new Date("2025-12-11T00:00:00Z"), fechaEvento: new Date("2025-12-10T00:00:00Z"), eventDate: new Date("2025-12-10T00:00:00Z") });
    H.db.historias.push({ id: "vieja", workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: 1, cuenta: "FOTOGRAFIA", scheduleAt: new Date(ahora.getTime() - 20 * 3600_000), estado: "PROGRAMADA", publishRequestId: null, fotoIds: [], plantillaId: "x" });
    await prepararHistorias(ahora, { limiteDibujos: 0 });
    expect(H.db.historias.some((h) => h.motivo === "CUMPLE" && h.scheduleAt.getTime() === instanteART("2026-12-11", "00:00").getTime())).toBe(true);
    // El 11/12 @dnxfotografia ya tiene la dedicatoria (cupo 1): la atrasada va al 12/12.
    expect(H.db.historias.find((h) => h.id === "vieja")!.scheduleAt).toEqual(instanteART("2026-12-12", "10:00"));
  });

  it("si falla la verificación de cuentas o el cuestionario, cuenta como error y sigue", async () => {
    galeria("g1");
    H.verificar.mockRejectedValueOnce(new Error("meta caída"));
    H.syncProv.mockRejectedValueOnce(new Error("base caída"));
    const r = await prepararHistorias(AHORA, { limiteDibujos: 0 });
    expect(r.errores).toBe(2);
    expect(r.planificadas).toBe(3);
  });

  it("un error en una historia queda anotado y no frena a las demás", async () => {
    galeria("g1");
    galeria("g2");
    H.dibujar.mockRejectedValueOnce(new Error("se rompió el dibujo"));
    const r = await prepararHistorias(AHORA);
    expect(r.errores).toBe(1);
    expect(r.dibujadas).toBeGreaterThan(0);
    expect(H.db.historias.filter((h) => h.error === "se rompió el dibujo")).toHaveLength(1);
  });

  it("respeta limiteDibujos", async () => {
    galeria("g1");
    galeria("g2");
    const r = await prepararHistorias(AHORA, { limiteDibujos: 1 });
    expect(r.dibujadas).toBe(1);
    expect(H.dibujar).toHaveBeenCalledTimes(1);
  });
});

describe("prepararUna", () => {
  function historia(extra: Record<string, unknown> = {}) {
    const h = { id: "h1", workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: 2, cuenta: "FOTOGRAFIA", scheduleAt: instanteART("2026-12-11", "12:00"), estado: "PREPARANDO", fotoIds: [], archivoKey: null, plantillaId: null, publishRequestId: null, error: null, ...extra };
    H.db.historias.push(h);
    return h;
  }

  it("el texto es nombreHistoria si está; si no, el nombre del evento; sin nombre, vacío", async () => {
    galeria("g1", { nombreHistoria: "Jazmín 15" });
    historia();
    await prepararUna("h1");
    expect(H.dibujar.mock.calls[0]![0]).toMatchObject({ nombre: "Jazmín 15", cuenta: "FOTOGRAFIA" });

    H.db.historias = [];
    H.db.galerias[0].nombreHistoria = null;
    historia();
    await prepararUna("h1");
    expect(H.dibujar.mock.calls[1]![0].nombre).toBe("XV Jazmin");

    H.db.historias = [];
    Object.assign(H.db.galerias[0], { name: "Casamiento Pérez", tipoEvento: "BODA" });
    historia();
    await prepararUna("h1");
    expect(H.dibujar.mock.calls[2]![0].nombre).toBeNull();
  });

  it("las fotos ya usadas en la galería entran como candidatas marcadas como usadas y no se repiten", async () => {
    galeria("g1");
    H.db.historias.push({ id: "h0", workspaceId: "w1", galeriaId: "g1", motivo: "EVENTO", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-09", "10:00"), estado: "PUBLICADA", fotoIds: ["g1-f7", "g1-f33"], plantillaId: "p" });
    historia();
    await prepararUna("h1");
    const [cands, usadas, cantidad] = H.elegirSpy.mock.calls[0]!;
    expect(cantidad).toBe(4);
    expect([...usadas].sort()).toEqual(["g1-f33", "g1-f7"]);
    expect(cands.map((c: any) => c.id)).toEqual(expect.arrayContaining(["g1-f7", "g1-f33"]));
    expect(cands.length).toBeLessThanOrEqual(MUESTRA_FOTOS + 2);
    const h = H.db.historias.find((x) => x.id === "h1")!;
    expect(h.fotoIds).not.toContain("g1-f7");
    expect(h.fotoIds).not.toContain("g1-f33");
  });

  it("sesión: lee la hora de cámara de unos pocos originales (128 KB) y pasa nocturna a la plantilla", async () => {
    galeria("g1", { name: "Sesión Guillermina", tipoEvento: "SESION" });
    historia();
    H.fechaDeToma.mockReturnValue("2026:10:12 21:33:05");
    await prepararUna("h1");
    const rangos = H.send.mock.calls.map((c) => c[0].input).filter((i) => i.Range);
    expect(rangos.length).toBeGreaterThan(0);
    expect(rangos.length).toBeLessThanOrEqual(6);
    expect(rangos.every((i) => i.Range === "bytes=0-131071" && i.Key.startsWith("orig/"))).toBe(true);
    expect(H.plantillaSpy.mock.calls[0]![0]).toMatchObject({ tipo: "SESION", nocturna: true });
  });

  it("XV no lee originales y la plantilla recibe nocturna false", async () => {
    galeria("g1");
    historia();
    await prepararUna("h1");
    expect(H.send.mock.calls.some((c) => c[0].input.Range)).toBe(false);
    expect(H.plantillaSpy.mock.calls[0]![0]).toMatchObject({ tipo: "XV", nocturna: false });
  });

  it("sobria con caras detectadas: va a pantalla llena y pasa el recorte de cada foto", async () => {
    galeria("g1", { name: "Boda de Ana y Luis", tipoEvento: "BODA" });
    historia();
    H.detector = vi.fn(async () => [{ left: 0.45, top: 0.25, width: 0.08, height: 0.1 }]);
    await prepararUna("h1");
    const llamada = H.dibujar.mock.calls[0]![0];
    expect(llamada.plantilla.id).toMatch(/^lleno-/);
    expect(llamada.recortes).toHaveLength(llamada.plantilla.fotos);
    expect(llamada.fotos).toHaveLength(llamada.plantilla.fotos);
    const h = H.db.historias.find((x) => x.id === "h1")!;
    expect(h.plantillaId).toBe(llamada.plantilla.id);
    expect(new Set(h.fotoIds).size).toBe(llamada.plantilla.fotos);
  });

  it("sin caras en las fotos, sin detector o si el detector falla: fotos enteras, sin recortes", async () => {
    galeria("g1", { name: "Boda de Ana y Luis", tipoEvento: "BODA" });
    for (const detector of [null, vi.fn(async () => []), vi.fn(async () => { throw new Error("sin cupo"); })]) {
      H.db.historias = [];
      H.dibujar.mockClear();
      H.detector = detector;
      historia();
      await prepararUna("h1");
      const llamada = H.dibujar.mock.calls[0]![0];
      expect(llamada.plantilla.id).not.toMatch(/^lleno-/);
      expect(llamada.recortes).toBeUndefined();
    }
  });

  it("no repite las dos últimas plantillas de la cuenta", async () => {
    galeria("g1");
    H.db.historias.push(
      { id: "a", workspaceId: "w1", galeriaId: "otra", motivo: "EVENTO", ordinal: 1, cuenta: "FOTOGRAFIA", scheduleAt: instanteART("2026-12-10", "10:00"), estado: "PROGRAMADA", fotoIds: [], plantillaId: "P-A" },
      { id: "b", workspaceId: "w1", galeriaId: "otra", motivo: "EVENTO", ordinal: 2, cuenta: "FOTOGRAFIA", scheduleAt: instanteART("2026-12-09", "10:00"), estado: "PUBLICADA", fotoIds: [], plantillaId: "P-B" },
      { id: "c", workspaceId: "w1", galeriaId: "otra", motivo: "EVENTO", ordinal: 3, cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-10", "12:00"), estado: "PROGRAMADA", fotoIds: [], plantillaId: "P-C" },
    );
    historia();
    await prepararUna("h1");
    expect(H.plantillaSpy.mock.calls[0]![0].ultimasDeLaCuenta).toEqual(["P-A", "P-B"]);
  });

  it("sin la cuenta conectada: queda dibujada y PREPARANDO; al conectarla se programa sin volver a dibujar", async () => {
    galeria("g1");
    historia();
    H.ajustes.cuentaFotografiaId = null;
    await expect(prepararUna("h1")).rejects.toThrow("@dnxfotografia");
    const h = H.db.historias[0];
    expect(h.estado).toBe("PREPARANDO");
    expect(h.archivoKey).toBe("historias/w1/h1.jpg");

    H.ajustes.cuentaFotografiaId = "acc-f";
    await prepararUna("h1");
    expect(H.dibujar).toHaveBeenCalledTimes(1);
    expect(h.estado).toBe("PROGRAMADA");
  });

  it("si la solicitud ya existe (otra corrida a la vez) la reusa", async () => {
    galeria("g1");
    historia();
    H.prisma.dnxSocialPublishRequest.upsert.mockRejectedValueOnce(Object.assign(new Error("único"), { code: "P2002" }));
    H.db.solicitudes.push({ id: "ya", idempotencyKey: "fotoffice:historia:h1" });
    await prepararUna("h1");
    expect(H.db.historias[0]).toMatchObject({ estado: "PROGRAMADA", publishRequestId: "ya" });
  });

  it("si la sacan mientras se dibuja, no deja una solicitud huérfana", async () => {
    galeria("g1");
    historia();
    H.dibujar.mockImplementationOnce(async () => {
      H.db.historias[0].estado = "SACADA";
      return Buffer.from("jpeg");
    });
    await prepararUna("h1");
    expect(H.db.solicitudes).toHaveLength(0);
    expect(H.db.historias[0].estado).toBe("SACADA");
  });

  it("una historia que no está PREPARANDO no se toca", async () => {
    galeria("g1");
    historia({ estado: "SACADA" });
    await prepararUna("h1");
    expect(H.dibujar).not.toHaveBeenCalled();
    expect(H.db.solicitudes).toHaveLength(0);
  });

  for (const [nombre, extra] of [
    ["historias apagadas", { historiasActivas: false }],
    ["archivada", { archivedAt: new Date("2026-12-01T00:00:00Z") }],
    ["despublicada", { status: "BORRADOR" }],
  ] as const) {
    it(`galería ${nombre}: no dibuja, la historia queda SACADA y su solicitud CANCELLED`, async () => {
      galeria("g1", extra);
      H.db.solicitudes.push({ id: "r1", idempotencyKey: "k1", status: "SCHEDULED" });
      historia({ publishRequestId: "r1" });
      expect(await prepararUna("h1")).toBe("SALTEADA");
      expect(H.dibujar).not.toHaveBeenCalled();
      expect(H.db.historias[0].estado).toBe("SACADA");
      expect(H.db.solicitudes[0].status).toBe("CANCELLED");
    });
  }
});
