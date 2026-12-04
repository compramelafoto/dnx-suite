import { describe, expect, it } from "vitest";
import { clasificarDelDia, ordenarMeToca, textoResumenDelDia, textoTrabajoRecibido } from "./avisos-equipo-puro";

/** 04/12/2026 08:00 en Buenos Aires. */
const AHORA = new Date("2026-12-04T11:00:00.000Z");
const finDe = (ymd: string) => new Date(`${ymd}T23:59:59.999-03:00`);

describe("textoTrabajoRecibido", () => {
  it("dice qué trabajo, de quién, en qué etapa, hasta cuándo y quién se lo pasó", () => {
    const t = textoTrabajoRecibido({ proyecto: "XV Sofía · Álbum", numero: "2026-0101", cliente: "Sofía Pérez", etapa: "Edición", vence: finDe("2026-12-10"), quien: "Sabi" });
    expect(t.asunto).toBe("Te toca: XV Sofía · Álbum (Edición)");
    expect(t.lineas).toEqual([
      "Sabi te pasó un trabajo.",
      "Trabajo: XV Sofía · Álbum (N° 2026-0101)",
      "Cliente: Sofía Pérez",
      "Etapa: Edición",
      "Vence: 10/12",
    ]);
  });
  it("sin número, cliente, vencimiento ni persona (lo movió el sistema) no inventa nada", () => {
    const t = textoTrabajoRecibido({ proyecto: "Copias", numero: null, cliente: null, etapa: "Recibido", vence: null, quien: null });
    expect(t.lineas).toEqual(["Te llegó un trabajo.", "Trabajo: Copias", "Etapa: Recibido", "Sin vencimiento"]);
  });
});

describe("clasificarDelDia", () => {
  const t = (id: string, vence: Date | null) => ({ id, titulo: id, etapa: "Edición", vence });
  it("atrasados, hoy y mañana; lo de pasado mañana o sin fecha no entra", () => {
    const r = clasificarDelDia([t("a", finDe("2026-12-01")), t("b", finDe("2026-12-04")), t("c", finDe("2026-12-05")), t("d", finDe("2026-12-06")), t("e", null)], AHORA);
    expect(r.atrasados.map((x) => x.id)).toEqual(["a"]);
    expect(r.hoy.map((x) => x.id)).toEqual(["b"]);
    expect(r.manana.map((x) => x.id)).toEqual(["c"]);
  });
  it("los atrasados van del más viejo al más nuevo", () => {
    const r = clasificarDelDia([t("nuevo", finDe("2026-12-03")), t("viejo", finDe("2026-11-20"))], AHORA);
    expect(r.atrasados.map((x) => x.id)).toEqual(["viejo", "nuevo"]);
  });
});

describe("textoResumenDelDia", () => {
  const item = (titulo: string, vence: string) => ({ id: titulo, titulo, etapa: "Edición", vence: finDe(vence) });
  it("sin nada para hacer no hay correo", () => {
    expect(textoResumenDelDia({ trabajos: { atrasados: [], hoy: [], manana: [] }, tareas: { atrasadas: [], hoy: [] } }, AHORA)).toBeNull();
  });
  it("arma el asunto con lo urgente y una sección por grupo, con los días de atraso", () => {
    const r = textoResumenDelDia(
      {
        trabajos: { atrasados: [item("Boda Ana", "2026-12-01")], hoy: [item("XV Sofía", "2026-12-04")], manana: [] },
        tareas: { atrasadas: [], hoy: [{ id: "t", titulo: "Llamar a Sofía", etapa: null, vence: finDe("2026-12-04") }] },
      },
      AHORA,
    )!;
    expect(r.asunto).toBe("Tu día en FOTOFFICE: 1 atrasado, 2 vencen hoy");
    expect(r.lineas).toEqual([
      "Trabajos atrasados:",
      "• Boda Ana (Edición) · 3 días de atraso",
      "",
      "Vencen hoy:",
      "• XV Sofía (Edición)",
      "",
      "Tareas para hoy:",
      "• Llamar a Sofía",
    ]);
  });
  it("sólo lo de mañana: el asunto lo dice", () => {
    const r = textoResumenDelDia({ trabajos: { atrasados: [], hoy: [], manana: [item("Copias", "2026-12-05")] }, tareas: { atrasadas: [], hoy: [] } }, AHORA)!;
    expect(r.asunto).toBe("Tu día en FOTOFFICE: 1 vence mañana");
    expect(r.lineas).toEqual(["Vencen mañana:", "• Copias (Edición)"]);
  });
});

describe("ordenarMeToca", () => {
  const i = (id: string, vence: Date | null) => ({ id, nombre: id, numero: null, etapa: "Edición", vence });
  it("primero lo atrasado, después por vencimiento; sin fecha al final, con los días que faltan", () => {
    const r = ordenarMeToca([i("sin", null), i("lejos", finDe("2026-12-20")), i("atrasado", finDe("2026-12-02")), i("hoy", finDe("2026-12-04"))], AHORA);
    expect(r.map((x) => [x.id, x.dias])).toEqual([["atrasado", -2], ["hoy", 0], ["lejos", 16], ["sin", null]]);
  });
});
