import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const { crearPedidoDeCatalogoDesdeWhatsapp } = await import("./whatsapp-servidor");
const { claveDelAlta } = await import("./whatsapp");

const CHAT = { id: "chat1", waId: "5493413748324", clientId: null, nombre: "Daniel" };
const CTX = { workspaceId: "w1", userId: 4, userLabel: "Bot de WhatsApp", role: "WORKSPACE_OWNER" };
const CATALOGO = [
  { id: "vhs", name: "Digitalización de VHS", priceMinor: 1_200_000, variants: [] },
  { id: "p64", name: "Pendrive 64 GB", priceMinor: 2_600_000, variants: [] },
];

function deps(extra: Record<string, unknown> = {}) {
  const crear = vi.fn(async (_ctx: unknown, _datos: Record<string, unknown>) => ({ ok: true as const, pedidoId: "ped1", numero: "2026-0042" }));
  const cancelar = vi.fn(async () => undefined);
  const cliente = vi.fn(async () => "cli1");
  const avisar = vi.fn(async () => undefined);
  const recorridos = vi.fn(async (_w: string, _p: string) => [] as string[]);
  const avisarEquipo = vi.fn(async (_a: { workspaceId: string; journeyId: string; antes: number | null; actorUserId: number | null }) => undefined);
  const avisarGrupo = vi.fn(async (_w: string, _p: string, _t: string) => undefined);
  const punto = vi.fn(async (_w: string, id: string) => (id === "p-lavalle" ? { id, circuitId: "c-lavalle" } : null));
  return {
    crear, cancelar, cliente, avisar, recorridos, avisarEquipo, avisarGrupo, punto,
    d: {
      moduloEncendido: async () => true,
      productos: async () => CATALOGO,
      ctxDelDuenio: async () => CTX,
      cliente,
      pendientesDelChat: async () => [] as { id: string; altaKey: string | null }[],
      cancelar,
      crear,
      enlace: async () => "https://fotoffice.com/p/tok",
      avisar,
      recorridosConResponsable: recorridos, avisarEquipo, avisarGrupo, punto,
      ahora: () => new Date("2026-10-28T20:00:00Z"),
      ...extra,
    },
  };
}

describe("crearPedidoDeCatalogoDesdeWhatsapp", () => {
  it("5 VHS con pendrive y seña: pedido con dos cuotas y el enlace para pagar", async () => {
    const { d, crear, cliente, avisar } = deps();
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, {
      lineas: [{ producto: "digitalizacion de vhs", cantidad: 5 }, { producto: "pendrive 64", cantidad: 1 }],
      pago: "SENA", nombre: "Daniel Cuart", email: "Cliente@Mail.com",
    }, d);
    expect(r).toEqual({
      ok: true, numero: "2026-0042",
      lineas: [{ nombre: "Digitalización de VHS", cantidad: 5, precio: 12000 }, { nombre: "Pendrive 64 GB", cantidad: 1, precio: 26000 }],
      total: 86000, aPagarAhora: 43000, saldo: 43000, url: "https://fotoffice.com/p/tok", fotos: 0,
    });
    expect(cliente).toHaveBeenCalledWith("w1", CHAT, "Daniel Cuart", "cliente@mail.com");
    const datos = crear.mock.calls[0][1];
    expect(datos).toMatchObject({
      clientId: "cli1",
      opcion: { tipo: "CUOTAS", cuotas: 2 },
      plan: [{ dueDate: "2026-10-28", amountArs: 43000 }, { dueDate: "2026-11-04", amountArs: 43000 }],
      clave: claveDelAlta("chat1", [{ productId: "vhs", variantId: null, cantidad: 5 }, { productId: "p64", variantId: null, cantidad: 1 }], "SENA"),
    });
    expect((datos.items as unknown[])[0]).toMatchObject({ productId: "vhs", cantidad: 5, precioUnitario: 12000, modoPrecio: "LISTA" });
    expect(avisar).toHaveBeenCalledWith("w1", "ped1");
  });

  it("al contado: una sola cuota por el total", async () => {
    const { d, crear } = deps();
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "Digitalización de VHS", cantidad: 2 }], pago: "TOTAL", nombre: "Ana" }, d);
    expect(r).toMatchObject({ ok: true, total: 24000, aPagarAhora: 24000, saldo: 0 });
    expect(crear.mock.calls[0][1]).toMatchObject({ opcion: { tipo: "CONTADO" }, plan: [{ dueDate: "2026-10-28", amountArs: 24000 }] });
  });

  it("si el cliente cambia el pedido, cancela el anterior sin pagar (no el mismo)", async () => {
    const mismo = claveDelAlta("chat1", [{ productId: "vhs", variantId: null, cantidad: 3 }], "SENA");
    const { d, cancelar } = deps({ pendientesDelChat: async () => [{ id: "viejo", altaKey: "wa-chat1-aaaaaaaaaaaa" }, { id: "igual", altaKey: mismo }] });
    await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "vhs", cantidad: 3 }], pago: "SENA", nombre: "Ana" }, d);
    expect(cancelar).toHaveBeenCalledTimes(1);
    expect(cancelar).toHaveBeenCalledWith(CTX, "viejo");
  });

  it("un producto ambiguo o que no está no crea nada", async () => {
    const { d, crear } = deps({ productos: async () => [...CATALOGO, { id: "p128", name: "Pendrive 128 GB", priceMinor: 4_500_000, variants: [] }] });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "pendrive", cantidad: 1 }], pago: "SENA", nombre: "Ana" }, d);
    expect(r).toEqual({ ok: false, motivo: "PRODUCTO", detalle: '"pendrive" puede ser: Pendrive 64 GB, Pendrive 128 GB.' });
    const r2 = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "dron", cantidad: 1 }], pago: "SENA", nombre: "Ana" }, d);
    expect(r2).toMatchObject({ ok: false, motivo: "PRODUCTO" });
    expect(crear).not.toHaveBeenCalled();
  });

  it("no vende lo que no hay en stock, ni más de lo que queda", async () => {
    const marco = { id: "marco", name: "Portarretratos madera", priceMinor: 900_000, tracksStock: true, stockQty: 2, variants: [] };
    const agotado = { id: "agotado", name: "Portarretratos vidrio", priceMinor: 900_000, tracksStock: true, stockQty: 0, variants: [] };
    const { d, crear } = deps({ productos: async () => [...CATALOGO, marco, agotado] });
    const sinStock = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "portarretratos vidrio", cantidad: 1 }], pago: "SENA", nombre: "Ana" }, d);
    expect(sinStock).toEqual({ ok: false, motivo: "PRODUCTO", detalle: '"Portarretratos vidrio" no tiene stock ahora.' });
    // Dos renglones del mismo producto suman: 1 + 2 = 3 y quedan 2.
    const deMas = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, {
      lineas: [{ producto: "portarretratos madera", cantidad: 1 }, { producto: "portarretratos madera", cantidad: 2 }],
      pago: "SENA", nombre: "Ana",
    }, d);
    expect(deMas).toEqual({ ok: false, motivo: "PRODUCTO", detalle: 'De "Portarretratos madera" quedan 2.' });
    expect(crear).not.toHaveBeenCalled();
    const justo = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "portarretratos madera", cantidad: 2 }], pago: "SENA", nombre: "Ana" }, d);
    expect(justo).toMatchObject({ ok: true });
  });

  it("las fotos del chat van a la carpeta del trabajo de su renglón", async () => {
    const iman = { id: "iman", name: "Fotoimán 10x15", priceMinor: 360_000, variants: [] };
    const media = vi.fn(async () => [
      { id: "m1", tipo: "IMAGEN", media: { id: "w1", descarga: "LISTO", clave: "bandeja/w1/chat1/m1.jpg", mimeType: "image/jpeg", bytes: 1000 } },
      { id: "m2", tipo: "DOCUMENTO", media: { id: "w2", descarga: "LISTO", clave: "bandeja/w1/chat1/m2.jpg", mimeType: "image/jpeg", filename: "boda.jpg", bytes: 2000 } },
    ]);
    const guardarFotos = vi.fn(async () => 2);
    const { d, crear } = deps({ productos: async () => [...CATALOGO, iman], media, guardarFotos });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, {
      lineas: [{ producto: "vhs", cantidad: 1 }, { producto: "fotoiman 10x15", cantidad: 2, fotos: [{ mensajeId: "m1" }, { mensajeId: "m2" }] }],
      pago: "SENA", nombre: "Ana",
    }, d);
    expect(r).toMatchObject({ ok: true, fotos: 2 });
    expect(media).toHaveBeenCalledWith("w1", "chat1", ["m1", "m2"]);
    expect(guardarFotos).toHaveBeenCalledWith("w1", "ped1", [
      { itemIndex: 1, archivos: [
        { clave: "bandeja/w1/chat1/m1.jpg", nombre: "Foto 1.jpg", tipo: "image/jpeg", bytes: 1000 },
        { clave: "bandeja/w1/chat1/m2.jpg", nombre: "Foto 2 - boda.jpg", tipo: "image/jpeg", bytes: 2000 },
      ] },
    ]);
    // Otras fotos = otro pedido: la clave las incluye.
    expect(crear.mock.calls[0][1].clave).not.toBe(claveDelAlta("chat1", [{ productId: "vhs", variantId: null, cantidad: 1 }, { productId: "iman", variantId: null, cantidad: 2 }], "SENA"));
  });

  it("una foto que no se bajó no arma el pedido", async () => {
    const iman = { id: "iman", name: "Fotoimán 10x15", priceMinor: 360_000, variants: [] };
    const { d, crear } = deps({
      productos: async () => [...CATALOGO, iman],
      media: async () => [{ id: "m1", tipo: "IMAGEN", media: { id: "w1", descarga: "FALLO" } }],
    });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "fotoiman", cantidad: 1, fotos: [{ mensajeId: "m1" }] }], pago: "SENA", nombre: "Ana" }, d);
    expect(r).toEqual({ ok: false, motivo: "FOTO_NO_LISTA" });
    expect(crear).not.toHaveBeenCalled();
  });

  it("cada renglón abre su trabajo para retirar y lo que lleva stock queda apartado", async () => {
    const marco = { id: "marco", name: "Portarretratos madera", priceMinor: 900_000, tracksStock: true, stockQty: 5, variants: [] };
    const { d, crear } = deps({ productos: async () => [...CATALOGO, marco] });
    await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "vhs", cantidad: 1 }, { producto: "portarretratos madera", cantidad: 2 }], pago: "SENA", nombre: "Ana" }, d);
    expect(crear.mock.calls[0][1]).toMatchObject({
      paraRetirar: ["wa1", "wa2"],
      apartar: [{ itemId: "wa2", productId: "marco", variantId: null, cantidad: 2 }],
    });
  });

  it("si el pedido ya existía (mismo pedido repetido), no copia las fotos otra vez", async () => {
    const iman = { id: "iman", name: "Fotoimán 10x15", priceMinor: 360_000, variants: [] };
    const guardarFotos = vi.fn(async () => 1);
    const { d } = deps({
      productos: async () => [...CATALOGO, iman],
      media: async () => [{ id: "m1", tipo: "IMAGEN", media: { id: "w1", descarga: "LISTO", clave: "bandeja/w1/chat1/m1.jpg", mimeType: "image/jpeg" } }],
      guardarFotos,
      crear: async () => ({ ok: true as const, pedidoId: "ped1", numero: "2026-0042", repetido: true }),
    });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "fotoiman", cantidad: 1, fotos: [{ mensajeId: "m1" }] }], pago: "SENA", nombre: "Ana" }, d);
    expect(r).toMatchObject({ ok: true });
    expect(guardarFotos).not.toHaveBeenCalled();
  });

  it("un fotolibro se cotiza de nuevo en el servidor, lleva la caja en su renglón y queda atado al trabajo", async () => {
    const libro = { id: "fl", sku: "FOTOLIBRO-RIGIDA", name: "Fotolibro tapa rígida", priceMinor: 0, variants: [] };
    const caja = { id: "cj", sku: "FOTOLIBRO-CAJA", name: "Caja para fotolibro", priceMinor: 0, variants: [] };
    const cotizarFotolibro = vi.fn(async () => ({
      tipo: "PRECIO" as const, proveedorId: "roman", modelo: "Gold", medida: "30x45", hojas: 18, fotos: 180,
      precioMinor: 52_900_000, costoMinor: 17_633_300, caja: { precioMinor: 12_600_000, costoMinor: 4_200_000 }, conCaja: true,
    }));
    const atarFotolibros = vi.fn(async () => []);
    const { d, crear } = deps({ productos: async () => [...CATALOGO, libro, caja], cotizarFotolibro, atarFotolibros });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, {
      lineas: [{ producto: "Fotolibro tapa rígida", cantidad: 1, fotolibro: { modelo: "gold", medida: "45x30", hojas: 18, fotos: 180, caja: true } }],
      pago: "SENA", nombre: "Ana Pérez",
    }, d);
    expect(cotizarFotolibro).toHaveBeenCalledWith("w1", { tapa: "RIGIDA", modelo: "gold", medida: "45x30", hojas: 18, fotos: 180, caja: true });
    expect(r).toMatchObject({
      ok: true, total: 655_000,
      lineas: [{ nombre: "Fotolibro tapa rígida Gold 30x45 · 18 hojas", cantidad: 1, precio: 529_000 }, { nombre: "Caja para fotolibro Gold 30x45", cantidad: 1, precio: 126_000 }],
    });
    expect((crear.mock.calls[0][1].items as { productId: string }[]).map((i) => i.productId)).toEqual(["fl", "cj"]);
    expect(atarFotolibros).toHaveBeenCalledWith("w1", 4, { id: "ped1", numero: "2026-0042" }, "Ana Pérez", [
      { itemIndex: 0, fotolibro: { proveedorId: "roman", modelo: "Gold", medida: "30x45", hojas: 18, fotos: 180, costoMinor: 17_633_300, cajaCostoMinor: 4_200_000, templateId: null } },
    ]);
  });

  it("un fotolibro sin lo elegido en la calculadora no arma el pedido", async () => {
    const libro = { id: "fl", sku: "FOTOLIBRO-RIGIDA", name: "Fotolibro tapa rígida", priceMinor: 0, variants: [] };
    const { d, crear } = deps({ productos: async () => [...CATALOGO, libro] });
    const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "fotolibro tapa rigida", cantidad: 1 }], pago: "SENA", nombre: "Ana" }, d);
    expect(r).toMatchObject({ ok: false, motivo: "FOTOLIBRO" });
    expect(crear).not.toHaveBeenCalled();
  });

  it("sin el módulo de pedidos, no vende", async () => {
    const { d, crear } = deps({ moduloEncendido: async () => false });
    expect(await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: [{ producto: "vhs", cantidad: 1 }], pago: "SENA", nombre: "Ana" }, d)).toEqual({ ok: false, motivo: "MODULO" });
    expect(crear).not.toHaveBeenCalled();
  });

  describe("con punto de recepción", () => {
    const LINEAS = [{ producto: "digitalizacion de vhs", cantidad: 3 }];
    const DATOS = { lineas: LINEAS, pago: "SENA" as const, nombre: "Ana <b>", puntoId: "p-lavalle" };

    it("el alta recibe el punto, avisa al equipo por cada recorrido con responsable y al grupo con los renglones", async () => {
      const { d, crear, recorridos, avisarEquipo, avisarGrupo } = deps();
      recorridos.mockResolvedValue(["j1", "j2"]);
      const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { ...DATOS, lineas: [...LINEAS, { producto: "pendrive 64", cantidad: 1 }] }, d);
      expect(r.ok).toBe(true);
      expect(crear.mock.calls[0][1]).toMatchObject({ puntoRecepcionId: "p-lavalle" });
      expect(recorridos).toHaveBeenCalledWith("w1", "ped1");
      expect(avisarEquipo).toHaveBeenCalledTimes(2);
      expect(avisarEquipo).toHaveBeenCalledWith({ workspaceId: "w1", journeyId: "j1", antes: null, actorUserId: CTX.userId });
      expect(avisarGrupo).toHaveBeenCalledWith("w1", "p-lavalle", "Ana <b>, 3 × Digitalización de VHS, 1 × Pendrive 64 GB");
    });

    it("un punto que no existe o está inactivo no crea nada", async () => {
      const { d, crear, avisarGrupo } = deps();
      const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { ...DATOS, puntoId: "otro" }, d);
      expect(r).toEqual({ ok: false, motivo: "PUNTO", detalle: "Ese punto de recepción no está disponible." });
      expect(crear).not.toHaveBeenCalled();
      expect(avisarGrupo).not.toHaveBeenCalled();
    });

    it("un alta repetida no vuelve a avisar ni al equipo ni al grupo", async () => {
      const { d, recorridos, avisarEquipo, avisarGrupo } = deps({ crear: async () => ({ ok: true as const, pedidoId: "ped1", numero: "2026-0042", repetido: true }) });
      recorridos.mockResolvedValue(["j1"]);
      const r = await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, DATOS, d);
      expect(r.ok).toBe(true);
      expect(avisarEquipo).not.toHaveBeenCalled();
      expect(avisarGrupo).not.toHaveBeenCalled();
    });

    it("si fallan los avisos, el pedido igual sale", async () => {
      const { d, recorridos, avisarGrupo } = deps();
      recorridos.mockRejectedValue(new Error("boom"));
      avisarGrupo.mockRejectedValue(new Error("boom"));
      expect((await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, DATOS, d)).ok).toBe(true);
    });

    it("sin punto no se manda puntoRecepcionId ni aviso al grupo, pero el equipo sí se entera", async () => {
      const { d, crear, recorridos, avisarEquipo, avisarGrupo } = deps();
      recorridos.mockResolvedValue(["j1"]);
      await crearPedidoDeCatalogoDesdeWhatsapp("w1", CHAT, { lineas: LINEAS, pago: "SENA", nombre: "Ana" }, d);
      expect(crear.mock.calls[0][1]).not.toHaveProperty("puntoRecepcionId");
      expect(avisarGrupo).not.toHaveBeenCalled();
      expect(avisarEquipo).toHaveBeenCalledTimes(1);
    });
  });
});
