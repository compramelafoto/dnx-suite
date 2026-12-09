import { describe, expect, it } from "vitest";
import {
  filasAniversarios,
  HORARIOS_FIJOS,
  leerAjustesDelFormulario,
  leerFechaFestejo,
  leerProtagonistas,
  leerProveedores,
  origenDeFecha,
  preguntaPublicarYa,
  proximoCumple,
  proximoFestejo,
} from "./panel";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("origenDeFecha", () => {
  it("sin fecha de festejo: null", () => {
    expect(origenDeFecha({ fechaFestejo: null, fechasLeidasEn: null })).toBeNull();
    expect(origenDeFecha({ fechaFestejo: null, fechasLeidasEn: new Date() })).toBeNull();
  });
  it("con fecha y leída de las fotos: FOTOS", () => {
    expect(origenDeFecha({ fechaFestejo: d("2024-03-08"), fechasLeidasEn: new Date() })).toBe("FOTOS");
  });
  it("con fecha y sin lectura: MANUAL (la misma regla que fechas-servidor)", () => {
    expect(origenDeFecha({ fechaFestejo: d("2024-03-08"), fechasLeidasEn: null })).toBe("MANUAL");
  });
});

describe("proximoFestejo", () => {
  it("este año si todavía no pasó", () => {
    expect(proximoFestejo("2022-12-20", "2026-12-08")).toEqual({ fecha: "2026-12-20", anios: 4 });
  });
  it("hoy mismo cuenta como el próximo", () => {
    expect(proximoFestejo("2022-12-08", "2026-12-08")).toEqual({ fecha: "2026-12-08", anios: 4 });
  });
  it("el año que viene si ya pasó", () => {
    expect(proximoFestejo("2022-03-08", "2026-12-08")).toEqual({ fecha: "2027-03-08", anios: 5 });
  });
  it("una fiesta de este año que todavía no llegó: el primero es el año siguiente", () => {
    expect(proximoFestejo("2026-12-20", "2026-12-08")).toEqual({ fecha: "2027-12-20", anios: 1 });
  });
  it("29 de febrero en un año no bisiesto: el 28", () => {
    expect(proximoFestejo("2024-02-29", "2026-01-10")).toEqual({ fecha: "2026-02-28", anios: 2 });
    expect(proximoFestejo("2024-02-29", "2027-12-01")).toEqual({ fecha: "2028-02-29", anios: 4 });
  });
});

describe("filasAniversarios", () => {
  const base = {
    historiasActivas: true,
    fechasRevisar: false,
    fechasLeidasEn: new Date("2026-01-01T00:00:00Z"),
    protagonistas: [] as string[],
  };

  it("arma cada fila, calcula edad/años y ordena por la próxima fecha; las sin fecha al final", () => {
    const filas = filasAniversarios(
      [
        { ...base, id: "a", name: "Boda Sofía y Franco", tipoEvento: "BODA", fechaFestejo: d("2020-05-02"), protagonistas: ["sofi", "fran"] },
        { ...base, id: "b", name: "XV Jazmin", tipoEvento: "XV", fechaFestejo: d("2024-12-21") },
        { ...base, id: "c", name: "XV Mora", tipoEvento: null, fechaFestejo: null, fechasLeidasEn: null },
        { ...base, id: "e", name: "Boda Ana y Luis", tipoEvento: "BODA", fechaFestejo: d("2025-01-03"), fechasRevisar: true },
      ],
      "2026-12-08",
    );
    expect(filas.map((f) => f.galeriaId)).toEqual(["b", "e", "a", "c"]);
    expect(filas[0]).toMatchObject({
      nombre: "XV Jazmin", tipo: "XV", fecha: "2024-12-21", proxima: "2026-12-21", cumple: "Cumple 17", estado: "OK", origen: "FOTOS",
    });
    expect(filas[1]).toMatchObject({ proxima: "2027-01-03", cumple: "2 años de casados", estado: "REVISAR" });
    expect(filas[2]).toMatchObject({ proxima: "2027-05-02", cumple: "7 años de casados", protagonistas: ["sofi", "fran"] });
    expect(filas[3]).toMatchObject({ fecha: null, proxima: null, cumple: null, estado: "SIN_FECHA", origen: null });
  });

  it("deja afuera lo que no es fiesta (sesiones, previas, otros tipos)", () => {
    const filas = filasAniversarios(
      [
        { ...base, id: "a", name: "Sesión XV Jazmin", tipoEvento: "XV", fechaFestejo: d("2024-12-21") },
        { ...base, id: "b", name: "Cumple 40 Juan", tipoEvento: "CUMPLE", fechaFestejo: null },
        { ...base, id: "c", name: "Pre boda Ana y Luis", tipoEvento: "BODA", fechaFestejo: null },
      ],
      "2026-12-08",
    );
    expect(filas).toEqual([]);
  });

  it("primer aniversario en singular; una XV que ya pasó los 18 no tiene más saludos", () => {
    const [boda, xv] = filasAniversarios(
      [
        { ...base, id: "a", name: "Boda Ana y Luis", tipoEvento: "BODA", fechaFestejo: d("2026-01-03") },
        { ...base, id: "b", name: "XV Lola", tipoEvento: "XV", fechaFestejo: d("2018-06-01") },
      ],
      "2026-12-08",
    );
    expect(boda!.cumple).toBe("1 año de casados");
    expect(xv).toMatchObject({ cumple: "Ya cumplió 18: no se saluda más", proxima: null });
  });
});

describe("leerProtagonistas", () => {
  it("separa por comas, espacios o renglones; saca @, pasa a minúsculas y no repite", () => {
    expect(leerProtagonistas("@Sofi.Gomez, fran\n@sofi.gomez  lu_p")).toEqual({ ok: true, valor: ["sofi.gomez", "fran", "lu_p"] });
  });
  it("vacío: lista vacía", () => {
    expect(leerProtagonistas("  ")).toEqual({ ok: true, valor: [] });
  });
  it("acepta enlaces de instagram.com igual que el cuestionario (handleDeCampo)", () => {
    expect(leerProtagonistas("https://www.instagram.com/Sofi.Gomez/?hl=es, instagram.com/fran")).toEqual({ ok: true, valor: ["sofi.gomez", "fran"] });
  });
  it("un enlace que no es de una cuenta (publicación, reel): error", () => {
    expect(leerProtagonistas("https://instagram.com/p/abc123").ok).toBe(false);
  });
  it("una cuenta imposible: error que la nombra", () => {
    const r = leerProtagonistas("sofi, juan!perez");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("juan!perez");
  });
  it("más de 10: error", () => {
    expect(leerProtagonistas(Array.from({ length: 11 }, (_, i) => `c${i}`).join(" ")).ok).toBe(false);
  });
});

describe("leerFechaFestejo", () => {
  it("vacía: null", () => {
    expect(leerFechaFestejo("")).toEqual({ ok: true, valor: null });
  });
  it("una fecha válida", () => {
    expect(leerFechaFestejo("2024-03-08")).toEqual({ ok: true, valor: "2024-03-08" });
  });
  it("una fecha imposible o fuera de rango: error", () => {
    expect(leerFechaFestejo("2024-02-30").ok).toBe(false);
    expect(leerFechaFestejo("08/03/2024").ok).toBe(false);
    expect(leerFechaFestejo("1960-01-01").ok).toBe(false);
  });
});

describe("leerProveedores", () => {
  it("normaliza la cuenta, recorta el nombre y descarta renglones vacíos", () => {
    expect(
      leerProveedores([
        { rubro: "salon", nombre: "  Salón Los Álamos ", instagram: "@LosAlamos" },
        { rubro: "dj", nombre: "", instagram: "" },
        { rubro: "dj", nombre: "DJ Tito", instagram: "" },
      ]),
    ).toEqual({
      ok: true,
      valor: [
        { rubro: "salon", nombre: "Salón Los Álamos", instagram: "losalamos" },
        { rubro: "dj", nombre: "DJ Tito", instagram: null },
      ],
    });
  });
  it("la cuenta del proveedor también acepta el enlace o la palabra sola", () => {
    expect(
      leerProveedores([
        { rubro: "dj", nombre: "DJ Tito", instagram: "https://instagram.com/DJTito" },
        { rubro: "salon", nombre: "", instagram: "losalamos" },
      ]),
    ).toEqual({
      ok: true,
      valor: [
        { rubro: "dj", nombre: "DJ Tito", instagram: "djtito" },
        { rubro: "salon", nombre: null, instagram: "losalamos" },
      ],
    });
  });
  it("un rubro fuera de la lista (de un cuestionario propio) se acepta y se guarda tal cual", () => {
    expect(leerProveedores([{ rubro: "fotocabina", nombre: "Cabina X", instagram: "" }])).toEqual({
      ok: true,
      valor: [{ rubro: "fotocabina", nombre: "Cabina X", instagram: null }],
    });
  });
  it("rubro vacío o que no es texto, o cuenta imposible: error", () => {
    expect(leerProveedores([{ rubro: "", nombre: "x", instagram: "" }]).ok).toBe(false);
    expect(leerProveedores([{ rubro: 3, nombre: "x", instagram: "" }]).ok).toBe(false);
    expect(leerProveedores([{ rubro: "x".repeat(101), nombre: "x", instagram: "" }]).ok).toBe(false);
    expect(leerProveedores([{ rubro: "dj", nombre: "x", instagram: "no vale" }]).ok).toBe(false);
  });
  it("algo que no es una lista: error", () => {
    expect(leerProveedores("x" as unknown).ok).toBe(false);
  });
});

describe("leerAjustesDelFormulario", () => {
  it("lee números y los horarios tildados (ordenados, sin repetir)", () => {
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "4", porEvento: "3", horarios: ["21:00", "10:00", "12:00", "10:00"] })).toEqual({
      ok: true,
      valor: { porDiaPorCuenta: 4, porEvento: 3, horarios: ["10:00", "12:00", "21:00"] },
    });
  });
  it("sólo los horarios en que corre la publicación: 10, 12, 14, 17, 19 y 21", () => {
    expect(HORARIOS_FIJOS).toEqual(["10:00", "12:00", "14:00", "17:00", "19:00", "21:00"]);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: [...HORARIOS_FIJOS] }).ok).toBe(true);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: ["09:30"] }).ok).toBe(false);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: ["10:00", "11:00"] }).ok).toBe(false);
  });
  it("valores fuera de rango, sin horarios o con otro formato: error", () => {
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "0", porEvento: "3", horarios: ["10:00"] }).ok).toBe(false);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "9", horarios: ["10:00"] }).ok).toBe(false);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: [] }).ok).toBe(false);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: "10:00" }).ok).toBe(false);
    expect(leerAjustesDelFormulario({ porDiaPorCuenta: "5", porEvento: "3", horarios: [10] }).ok).toBe(false);
  });
});

describe("preguntaPublicarYa", () => {
  it("con «Publicar» apagado lo avisa, nombra la cuenta y manda confirmado: true", () => {
    expect(preguntaPublicarYa({ publicar: false, handle: "dnxfotografia", evento: "XV Jazmin" })).toEqual({
      texto: "“Publicar” está apagado. ¿Publicar igual esta historia ahora en @dnxfotografia?",
      confirmado: true,
    });
  });
  it("encendido: pregunta común y sin confirmado", () => {
    const p = preguntaPublicarYa({ publicar: true, handle: "dnxestudio", evento: "XV Jazmin" });
    expect(p.confirmado).toBeUndefined();
    expect(p.texto).toContain("@dnxestudio");
    expect(p.texto).not.toContain("apagado");
  });
});

describe("cumpleaños con fecha de nacimiento", () => {
  it("proximoCumple: el próximo cumpleaños después de la fiesta, con la edad", () => {
    expect(proximoCumple("2010-03-20", "2025-03-08", "2026-12-08")).toEqual({ fecha: "2027-03-20", edad: 17 });
    expect(proximoCumple("2010-03-20", "2025-03-08", "2025-03-09")).toEqual({ fecha: "2025-03-20", edad: 15 });
    expect(proximoCumple("2010-12-20", "2025-12-06", "2026-12-20")).toEqual({ fecha: "2026-12-20", edad: 16 });
  });
  it("filasAniversarios usa el cumpleaños real y lo muestra; uno que no cierra se ignora", () => {
    const base = { historiasActivas: true, fechasRevisar: false, fechasLeidasEn: null, protagonistas: [] as string[] };
    const filas = filasAniversarios(
      [
        { ...base, id: "a", name: "XV Del", tipoEvento: "XV", fechaFestejo: d("2025-03-14"), fechaNacimiento: d("2010-03-13") },
        { ...base, id: "b", name: "XV Martu", tipoEvento: "XV", fechaFestejo: d("2025-09-12"), fechaNacimiento: d("2025-09-05") },
      ],
      "2026-12-08",
    );
    expect(filas.find((f) => f.galeriaId === "a")).toMatchObject({ proxima: "2027-03-13", cumple: "Cumple 17", nacimiento: "2010-03-13" });
    expect(filas.find((f) => f.galeriaId === "b")).toMatchObject({ proxima: "2027-09-12", cumple: "Cumple 17", nacimiento: null });
  });
});
