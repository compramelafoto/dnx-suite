import { describe, expect, it } from "vitest";
import { leTocaResumen, textoResumen } from "./resumen";

const ENLACE = "https://fotoffice.test/mi-dia";
const cami = { trabaja: true, inicioMin: 14 * 60, finMin: 19 * 60 };

describe("leTocaResumen", () => {
  it("Cami (14 a 19): a las 13:45 todavía no", () => {
    expect(leTocaResumen(cami, 13 * 60 + 45, false)).toBe(false);
  });

  it("Cami a las 14:00: sí", () => {
    expect(leTocaResumen(cami, 14 * 60, false)).toBe(true);
  });

  it("Cami a las 14:15 si ya se le mandó: no", () => {
    expect(leTocaResumen(cami, 14 * 60 + 15, true)).toBe(false);
  });

  it("después de su horario ya no", () => {
    expect(leTocaResumen(cami, 19 * 60, false)).toBe(false);
  });

  it("sábado libre de Sabi: no", () => {
    expect(leTocaResumen({ trabaja: false, inicioMin: null, finMin: null }, 10 * 60, false)).toBe(false);
  });
});

describe("textoResumen", () => {
  it("con cosas para aprobar, tareas y atrasadas", () => {
    expect(textoResumen({ nombre: "Sabi", aprobar: 3, tareas: 6, atrasadas: 2, enlace: ENLACE })).toBe(
      `Buen día Sabi: hoy tenés 3 para aprobar y 6 tareas, 2 atrasadas.\n${ENLACE}`,
    );
  });

  it("sin nada para aprobar", () => {
    expect(textoResumen({ nombre: "Cami", aprobar: 0, tareas: 6, atrasadas: 2, enlace: ENLACE })).toBe(
      `Buen día Cami: hoy tenés 6 tareas, 2 atrasadas.\n${ENLACE}`,
    );
  });

  it("sin atrasadas, en singular", () => {
    expect(textoResumen({ nombre: "Eve", aprobar: 0, tareas: 1, atrasadas: 0, enlace: ENLACE })).toBe(`Buen día Eve: hoy tenés 1 tarea.\n${ENLACE}`);
  });

  it("con todo en 0 no hay mensaje", () => {
    expect(textoResumen({ nombre: "Eve", aprobar: 0, tareas: 0, atrasadas: 0, enlace: ENLACE })).toBeNull();
  });

  it("una sola atrasada va en singular", () => {
    expect(textoResumen({ nombre: "Eve", aprobar: 0, tareas: 2, atrasadas: 1, enlace: ENLACE })).toBe(`Buen día Eve: hoy tenés 2 tareas, 1 atrasada.\n${ENLACE}`);
  });

  it("escapa el nombre y el enlace como HTML", () => {
    expect(textoResumen({ nombre: "<b>Ana</b> & Co", aprobar: 0, tareas: 1, atrasadas: 0, enlace: "https://x.test/?a=1&b=2" })).toBe(
      "Buen día &lt;b&gt;Ana&lt;/b&gt; &amp; Co: hoy tenés 1 tarea.\nhttps://x.test/?a=1&amp;b=2",
    );
  });
});
