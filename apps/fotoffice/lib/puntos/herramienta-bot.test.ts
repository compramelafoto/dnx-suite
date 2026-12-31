import { describe, expect, it } from "vitest";
import type { DatosCoordinacion } from "./coordinacion";
import { coordinarVisitaPunto, elegirPunto, inicioEnBuenosAires, lineaDelPunto, type DepsHerramientaPunto } from "./herramienta-bot";
import type { PuntoRecepcion } from "./puntos";

const LAVALLE: PuntoRecepcion = {
  id: "p1", workspaceId: "w1", nombre: "Lavalle 525", direccion: "Lavalle 525", localidad: "Rosario",
  horaDesde: 8, horaHasta: 19, dias: [1, 2, 3, 4, 5, 6], medios: ["VHS", "DVD", "CD"],
  responsableUserId: 1123, circuitId: "f1", telegramChatId: "-100", telegramChatNombre: "Lavalle", activo: true,
};

const ENTRADA = { punto: "Lavalle 525", tipo: "entrega" as const, fecha: "2026-12-10", hora: "17:00", nombre: "María Gómez", detalle: "3 VHS y 1 DVD" };

function deps(parciales: Partial<DepsHerramientaPunto> = {}): DepsHerramientaPunto & { pedidas: DatosCoordinacion[] } {
  const pedidas: DatosCoordinacion[] = [];
  return {
    pedidas,
    puntos: async () => [LAVALLE],
    pedidoDelPunto: async () => "ped1",
    coordinar: async (d) => {
      pedidas.push(d);
      return { ok: true };
    },
    ...parciales,
  };
}

describe("inicioEnBuenosAires", () => {
  it("lee la fecha y la hora en Buenos Aires (UTC−3)", () => {
    expect(inicioEnBuenosAires("2026-12-10", "17:00")?.toISOString()).toBe("2026-12-10T20:00:00.000Z");
    expect(inicioEnBuenosAires("2026-12-10", "8:30")?.toISOString()).toBe("2026-12-10T11:30:00.000Z");
  });

  it("una fecha o una hora que no existen dan null", () => {
    expect(inicioEnBuenosAires("2026-02-30", "17:00")).toBeNull();
    expect(inicioEnBuenosAires("2026-12-10", "25:00")).toBeNull();
    expect(inicioEnBuenosAires("10/12/2026", "17:00")).toBeNull();
  });
});

describe("elegirPunto", () => {
  it("encuentra el punto por nombre sin importar mayúsculas, tildes ni lo que sobra", () => {
    for (const n of ["Lavalle 525", "lavalle", "LAVALLE 525, Rosario", "  lávalle 525 "]) {
      const r = elegirPunto([LAVALLE], n);
      expect(r.ok && r.punto.id).toBe("p1");
    }
  });

  it("un nombre que no existe le dice al bot cuáles hay", () => {
    const r = elegirPunto([LAVALLE], "Córdoba 1200");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.mensaje).toContain("«Lavalle 525»");
  });

  it("sin puntos activos, el material va al estudio", () => {
    const r = elegirPunto([], "Lavalle 525");
    expect(!r.ok && r.mensaje).toContain("al estudio");
  });
});

describe("lineaDelPunto", () => {
  it("dirección, medios, cita previa y horario", () => {
    expect(lineaDelPunto(LAVALLE)).toBe(
      "Punto «Lavalle 525»: Lavalle 525, Rosario. Recibe VHS, DVD y CD, con cita previa, de lunes a sábado, de 8 a 19 h. Se retira ahí.",
    );
  });
});

describe("coordinarVisitaPunto", () => {
  it("OK: pide al grupo con el pedido y la hora de Buenos Aires; el bot no confirma", async () => {
    const d = deps();
    const r = await coordinarVisitaPunto(ENTRADA, d);
    expect(r).toBe("Decile que se lo confirmamos en un rato. No le confirmes vos el horario.");
    expect(d.pedidas).toEqual([
      { puntoId: "p1", tipo: "ENTREGA", inicio: new Date("2026-12-10T20:00:00.000Z"), nombreCliente: "María Gómez", detalle: "3 VHS y 1 DVD", pedidoId: "ped1" },
    ]);
  });

  it("fuera de horario (domingo) ofrece el turno sugerido y dice el horario del punto (RF 1)", async () => {
    const d = deps({ coordinar: async () => ({ ok: false, motivo: "FUERA_DE_HORARIO", sugerido: new Date("2026-12-14T11:00:00.000Z") }) });
    const r = await coordinarVisitaPunto({ ...ENTRADA, fecha: "2026-12-13" }, d);
    expect(r).toBe("Ese horario no se atiende. Ofrecele el lunes 14/12 a las 8 h (el punto atiende de lunes a sábado, de 8 a 19 h).");
  });

  it("entrega o envío por Uber sin pedido con ese punto: primero el pedido", async () => {
    for (const tipo of ["entrega", "envio_uber"] as const) {
      const d = deps({ pedidoDelPunto: async () => null });
      expect(await coordinarVisitaPunto({ ...ENTRADA, tipo }, d)).toBe("Primero armá el pedido con armar_pedido y el punto.");
      expect(d.pedidas).toEqual([]);
    }
  });

  it("retiro: el pedido es opcional", async () => {
    const d = deps({ pedidoDelPunto: async () => null });
    await coordinarVisitaPunto({ ...ENTRADA, tipo: "retiro" }, d);
    expect(d.pedidas[0]).toMatchObject({ tipo: "RETIRO", pedidoId: null });
    const e = deps();
    await coordinarVisitaPunto({ ...ENTRADA, tipo: "envio_uber" }, e);
    expect(e.pedidas[0]).toMatchObject({ tipo: "ENVIO_UBER", pedidoId: "ped1" });
  });

  it("sin grupo o con un error: pasar a una persona", async () => {
    for (const motivo of ["SIN_GRUPO", "ERROR"] as const) {
      const r = await coordinarVisitaPunto(ENTRADA, deps({ coordinar: async () => ({ ok: false, motivo }) }));
      expect(r).toContain('pasar_a_persona con el motivo "coordinar visita a Lavalle 525');
    }
    const r = await coordinarVisitaPunto(ENTRADA, deps({ pedidoDelPunto: async () => { throw new Error("db"); } }));
    expect(r).toContain("pasar_a_persona");
  });

  it("punto desconocido o fecha inválida no piden nada", async () => {
    const d = deps();
    expect(await coordinarVisitaPunto({ ...ENTRADA, punto: "Córdoba 1200" }, d)).toContain("«Lavalle 525»");
    expect(await coordinarVisitaPunto({ ...ENTRADA, fecha: "2026-02-30" }, d)).toContain("aaaa-mm-dd");
    expect(d.pedidas).toEqual([]);
  });
});
