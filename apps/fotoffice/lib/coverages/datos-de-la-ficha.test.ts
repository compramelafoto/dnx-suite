import { describe, expect, it } from "vitest";
import {
  SIN_RESPUESTA,
  datosVisibles,
  enlacesVisibles,
  hayRespuesta,
  textoDeLaRespuesta,
} from "./datos-de-la-ficha";

describe("qué dato de la solicitud se muestra en la ficha", () => {
  it("un texto escrito se muestra tal cual", () => {
    expect(textoDeLaRespuesta("Jornada de vacunación en el barrio")).toBe(
      "Jornada de vacunación en el barrio",
    );
  });

  it("un texto en blanco no es una respuesta", () => {
    // Un campo que la organización abrió y dejó vacío no tiene por qué ocupar un renglón.
    expect(textoDeLaRespuesta("")).toBeNull();
    expect(textoDeLaRespuesta("   \n  ")).toBeNull();
  });

  it("un campo que no se preguntó no es una respuesta", () => {
    expect(textoDeLaRespuesta(null)).toBeNull();
    expect(textoDeLaRespuesta(undefined)).toBeNull();
  });

  it("recorta los espacios de alrededor", () => {
    expect(textoDeLaRespuesta("  Plaza San Martín  ")).toBe("Plaza San Martín");
  });

  it("un número se muestra, y el cero también", () => {
    // «0 fotógrafos» es una respuesta; «no contestaron cuántos» es otra cosa, y no se puede
    // escribir con un número. Si el cero se tomara por vacío, la ficha mentiría.
    expect(textoDeLaRespuesta(120)).toBe("120");
    expect(textoDeLaRespuesta(0)).toBe("0");
  });

  it("una fecha se muestra como se escriben las fechas acá", () => {
    expect(textoDeLaRespuesta(new Date("2026-03-15T12:00:00.000Z"))).toBe("15.03.2026");
  });

  it("el día que eligió la organización no se corre para atrás", () => {
    // «Para cuándo las necesitan» se elige en un selector sin hora, y eso se guarda como la
    // medianoche UTC del día elegido. Leído en hora argentina caería a las 21 del día anterior:
    // la ficha diría el 19 donde la ONG pidió el 20. Es la falla contra la que advierte
    // `format.ts`: una fecha mal leída manda a un fotógrafo el día equivocado.
    expect(textoDeLaRespuesta(new Date("2026-04-20T00:00:00.000Z"))).toBe("20.04.2026");
    expect(textoDeLaRespuesta(new Date("2026-01-01T00:00:00.000Z"))).toBe("01.01.2026");
  });

  it("una fecha inválida no se muestra", () => {
    // Formatearla diría "Invalid Date" en la ficha, que es peor que no decir nada.
    expect(textoDeLaRespuesta(new Date("no es una fecha"))).toBeNull();
  });

  it("`hayRespuesta` contesta lo mismo que el texto", () => {
    expect(hayRespuesta("algo")).toBe(true);
    expect(hayRespuesta(0)).toBe(true);
    expect(hayRespuesta("  ")).toBe(false);
    expect(hayRespuesta(null)).toBe(false);
  });
});

describe("la ficha se arma con lo que hay", () => {
  it("deja afuera los datos sin respuesta y conserva el orden", () => {
    const visibles = datosVisibles([
      { label: "Descripción", valor: "Entrega de mochilas" },
      { label: "Qué esperan", valor: null },
      { label: "Cuánta gente esperan", valor: 80 },
      { label: "Para cuándo las necesitan", valor: "   " },
    ]);
    expect(visibles.map((d) => d.label)).toEqual(["Descripción", "Cuánta gente esperan"]);
    expect(visibles.map((d) => d.valor)).toEqual(["Entrega de mochilas", "80"]);
  });

  it("una ficha de una institución que apagó todo no dibuja ningún hueco", () => {
    expect(
      datosVisibles([
        { label: "CUIT", valor: null },
        { label: "Sitio o redes", valor: null },
        { label: "Quién va a estar ese día", valor: "" },
      ]),
    ).toEqual([]);
  });

  it("un dato de ancho completo lo dice, y el resto no", () => {
    const visibles = datosVisibles([
      { label: "Teléfono", valor: "341 555 0000" },
      { label: "Comentarios", valor: "Necesitamos fotos adelantadas", ancho: true },
    ]);
    expect(visibles.map((d) => d.ancho)).toEqual([false, true]);
  });

  it("las preguntas de elección se muestran con guión aunque no haya respuesta", () => {
    // La excepción, y el motivo: en una solicitud anterior a la pregunta, el guión dice «no se
    // preguntó». Si el renglón desapareciera, esa ficha se leería igual que la de una
    // organización que autorizó todo, y alguien publicaría fotos que nadie autorizó.
    const visibles = datosVisibles([
      { label: "Nos autorizan a difundir", valor: null, aunqueNoHayaRespuesta: true },
      { label: "Otra cobertura", valor: null, aunqueNoHayaRespuesta: true },
    ]);
    expect(visibles.map((d) => d.valor)).toEqual([SIN_RESPUESTA, SIN_RESPUESTA]);
  });

  it("una elección contestada se muestra con su respuesta, no con el guión", () => {
    const visibles = datosVisibles([
      { label: "Lugar", valor: "Al aire libre", aunqueNoHayaRespuesta: true },
    ]);
    expect(visibles).toEqual([{ label: "Lugar", valor: "Al aire libre", ancho: false }]);
  });
});

describe("los enlaces que la ficha vuelve apretables", () => {
  it("una lista vacía o ausente no deja nada que dibujar", () => {
    expect(enlacesVisibles([])).toEqual([]);
    expect(enlacesVisibles(null)).toEqual([]);
    expect(enlacesVisibles(undefined)).toEqual([]);
  });

  it("recorta los espacios y conserva el orden", () => {
    expect(enlacesVisibles(["  https://ong.org.ar  ", "https://instagram.com/ong"])).toEqual([
      "https://ong.org.ar",
      "https://instagram.com/ong",
    ]);
  });

  it("sólo abre lo que apunta a la web", () => {
    // Los escribe gente de afuera. `parseCoverageRequest` ya los filtra al guardar; esto cubre
    // las filas que hayan entrado por otro camino.
    expect(
      enlacesVisibles([
        "javascript:alert(1)",
        "https://ok.org",
        "data:text/html,<script>",
        "ftp://archivos.org",
        "",
      ]),
    ).toEqual(["https://ok.org"]);
  });

  it("http y mayúsculas también entran", () => {
    expect(enlacesVisibles(["http://ong.org", "HTTPS://ONG.ORG"])).toEqual([
      "http://ong.org",
      "HTTPS://ONG.ORG",
    ]);
  });
});
