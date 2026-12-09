import { describe, expect, it } from "vitest";
import {
  fechaEnTexto,
  fechaFiestaDesdeRespuestas,
  nombreHistoriaDesdeRespuestas,
  HORAS_ATRASO_MAX,
  aspectoDe,
  clasificarAtrasadas,
  dedicatoriasAProgramar,
  etiquetasParaHistoria,
  festejosDe,
  galeriasParaLeerFechas,
  muestraDeFotos,
  nombreParaDedicatoria,
  nombreParaPieza,
  handleDeCampo,
  normalizarHandle,
  protagonistasACompletar,
  nacimientoDesdeRespuestas,
  protagonistasDesdeRespuestas,
  reprogramarAtrasadas,
  semillaDe,
  tituloParaDedicatoria,
} from "./preparacion";
import { AJUSTES_POR_DEFECTO, instanteART } from "./plan";

const resp = (preguntaId: string, valor: string) => ({ preguntaId, etiqueta: preguntaId, seccion: "s", valor });

describe("muestraDeFotos", () => {
  const xs = Array.from({ length: 300 }, (_, i) => i);
  it("devuelve n distintas, en orden y repartidas", () => {
    const m = muestraDeFotos(xs, 30, 7);
    expect(m).toHaveLength(30);
    expect(new Set(m).size).toBe(30);
    expect([...m].sort((a, b) => a - b)).toEqual(m);
    expect(m[0]!).toBeLessThan(10);
    expect(m[29]!).toBeGreaterThan(289);
  });
  it("es determinista y cambia con la semilla", () => {
    expect(muestraDeFotos(xs, 30, 3)).toEqual(muestraDeFotos(xs, 30, 3));
    expect(muestraDeFotos(xs, 30, 1)).not.toEqual(muestraDeFotos(xs, 30, 2));
  });
  it("con menos fotos que n devuelve todas", () => {
    expect(muestraDeFotos([1, 2, 3], 30, 9)).toEqual([1, 2, 3]);
    expect(muestraDeFotos(xs, 0, 1)).toEqual([]);
  });
});

describe("etiquetas", () => {
  it("normalizarHandle saca @, espacios y mayúsculas; rechaza lo que no es cuenta", () => {
    expect(normalizarHandle(" @Jazmin.P ")).toBe("jazmin.p");
    expect(normalizarHandle("Salón Los Pinos")).toBeNull();
    expect(normalizarHandle("")).toBeNull();
    expect(normalizarHandle("a".repeat(31))).toBeNull();
  });

  it("la otra cuenta DNX primero, después protagonistas y proveedores, sin repetidos ni la propia", () => {
    const t = etiquetasParaHistoria(
      "ESTUDIO",
      ["@Jazmin.P", "jazmin.p", "dnxestudio"],
      [{ instagram: "salonx" }, { instagram: "@JAZMIN.P" }, { instagram: null }, { instagram: "dnxfotografia" }],
    );
    expect(t).toEqual(["dnxfotografia", "jazmin.p", "salonx"]);
  });

  it("dedicatoria en FOTOGRAFIA: @dnxestudio + protagonistas", () => {
    expect(etiquetasParaHistoria("FOTOGRAFIA", ["sofi", "fran"], [])).toEqual(["dnxestudio", "sofi", "fran"]);
  });

  it("máximo 20", () => {
    const muchos = Array.from({ length: 30 }, (_, i) => ({ instagram: `prov${i}` }));
    const t = etiquetasParaHistoria("ESTUDIO", ["a", "b"], muchos);
    expect(t).toHaveLength(20);
    expect(t.slice(0, 3)).toEqual(["dnxfotografia", "a", "b"]);
  });
});

describe("protagonistas", () => {
  it("handleDeCampo acepta la cuenta suelta, con @ o como dirección", () => {
    expect(handleDeCampo("sofi.gomez")).toBe("sofi.gomez");
    expect(handleDeCampo("Sofi.Gomez ")).toBe("sofi.gomez");
    expect(handleDeCampo("@Jazmin_P")).toBe("jazmin_p");
    expect(handleDeCampo("https://www.instagram.com/Sofi_G?igsh=abc")).toBe("sofi_g");
    expect(handleDeCampo("instagram.com/sofi_g/")).toBe("sofi_g");
  });

  it("handleDeCampo rechaza lo que no es una cuenta", () => {
    expect(handleDeCampo("https://www.instagram.com/p/C9xYz/")).toBeNull();
    expect(handleDeCampo("instagram.com/reel/abc")).toBeNull();
    expect(handleDeCampo("instagram.com/stories/sofi/123")).toBeNull();
    expect(handleDeCampo("no tiene")).toBeNull();
    expect(handleDeCampo("-")).toBeNull();
    expect(handleDeCampo("")).toBeNull();
    expect(handleDeCampo("   ")).toBeNull();
    expect(handleDeCampo(null)).toBeNull();
  });

  it("salen de instagram, novia_instagram y novio_instagram (no de los proveedores)", () => {
    expect(
      protagonistasDesdeRespuestas([
        resp("instagram", "jazmin.p"),
        resp("novia_instagram", "https://instagram.com/Sofi_G?igsh=abc"),
        resp("novio_instagram", "franco perez"),
        resp("prov_dj", "@eldj"),
      ]),
    ).toEqual(["jazmin.p", "sofi_g"]);
  });

  it("la fecha de nacimiento sale de la pregunta fecha_nacimiento (sólo si es una fecha)", () => {
    expect(nacimientoDesdeRespuestas([resp("fecha_nacimiento", "2010-03-13")])).toBe("2010-03-13");
    expect(nacimientoDesdeRespuestas([resp("fecha_nacimiento", "13/3/2010")])).toBeNull();
    expect(nacimientoDesdeRespuestas([resp("fecha_fiesta", "2025-03-14")])).toBeNull();
  });

  it("sólo se completan si la galería no tiene ninguno", () => {
    expect(protagonistasACompletar([], ["Sofi", "@fran", "sofi"])).toEqual(["sofi", "fran"]);
    expect(protagonistasACompletar(["mama"], ["sofi"])).toBeNull();
    expect(protagonistasACompletar([], [])).toBeNull();
  });
});

describe("nombreParaDedicatoria", () => {
  it("sin nombre a mano: los nombres de pila de la galería", () => {
    expect(nombreParaDedicatoria(null, "XV Kalber", "XV")).toBe("Kalber");
    expect(nombreParaDedicatoria("  ", "Boda de Sofía y Franco", "BODA")).toBe("Sofía y Franco");
  });
  it("con nombre a mano: los nombres de pila salen de ese nombre", () => {
    expect(nombreParaDedicatoria("XV Mora", "XV Kalber", "XV")).toBe("Mora");
    expect(nombreParaDedicatoria("Boda de Ana y Luis", "Casamiento Pérez", "BODA")).toBe("Ana y Luis");
  });
  it("si no se reconocen nombres de pila, se quita la palabra del tipo y queda el resto", () => {
    expect(nombreParaDedicatoria("XV mora", "XV Kalber", "XV")).toBe("mora");
    expect(nombreParaDedicatoria("Boda de los Gómez", "Boda", "BODA")).toBe("los Gómez");
    expect(nombreParaDedicatoria("Cumple de mi abu", "x", "CUMPLE")).toBe("mi abu");
  });
});

describe("nombreParaPieza", () => {
  it("manda nombreHistoria si está", () => {
    expect(nombreParaPieza("  Mi nombre  ", "XV Jazmin", "XV")).toBe("Mi nombre");
  });
  it("si no, el nombre del evento", () => {
    expect(nombreParaPieza(null, "XV Jazmin", "XV")).toBe("XV Jazmin");
    expect(nombreParaPieza("   ", "Sofía y Franco", "BODA")).toBe("Boda de Sofía y Franco");
  });
  it("sin nombre confiable: null (la pieza sale sin texto, nunca una frase)", () => {
    expect(nombreParaPieza(null, "Casamiento Pérez", "BODA")).toBeNull();
  });
});

describe("atrasadas", () => {
  const ahora = new Date("2026-12-10T10:30:00Z"); // 07:30 ART
  const h = (id: string, motivo: string, estado: string, horasAtras: number) => ({
    id,
    motivo,
    estado,
    scheduleAt: new Date(ahora.getTime() - horasAtras * 3600_000),
  });

  it("más de 12 h vencidas: las del evento se reprograman, las dedicatorias se sacan", () => {
    const r = clasificarAtrasadas(
      [
        h("a", "EVENTO", "PROGRAMADA", 13),
        h("b", "EVENTO", "PREPARANDO", 30),
        h("c", "EVENTO", "PROGRAMADA", HORAS_ATRASO_MAX - 1),
        h("d", "CUMPLE", "PROGRAMADA", 20),
        h("e", "EVENTO", "PUBLICADA", 40),
        h("f", "EVENTO", "SACADA", 40),
      ],
      ahora,
    );
    expect(r.reprogramar).toEqual(["a", "b"]);
    expect(r.cancelar).toEqual(["d"]);
  });

  it("reprogramar: próximo lugar libre de su cuenta, a 2 días o más de las otras historias de su galería", () => {
    const hoy = "2026-12-10";
    const ocupadas = [
      { cuenta: "ESTUDIO" as const, galeriaId: "x", scheduleAt: instanteART(hoy, "10:00") },
      { cuenta: "ESTUDIO" as const, galeriaId: "g1", scheduleAt: instanteART(hoy, "14:00") },
    ];
    const r = reprogramarAtrasadas({
      ahora,
      ajustes: AJUSTES_POR_DEFECTO,
      atrasadas: [
        { id: "a", galeriaId: "g1", cuenta: "ESTUDIO" },
        { id: "b", galeriaId: "g2", cuenta: "ESTUDIO" },
        { id: "c", galeriaId: "g2", cuenta: "FOTOGRAFIA" },
      ],
      ocupadas,
    });
    // g1 ya tiene una hoy: recién pasado mañana.
    expect(r.find((x) => x.id === "a")!.scheduleAt.toISOString()).toBe(instanteART("2026-12-12", "10:00").toISOString());
    // b: hoy 10:00 está ocupado → 12:00.
    expect(r.find((x) => x.id === "b")!.scheduleAt.toISOString()).toBe(instanteART(hoy, "12:00").toISOString());
    // c (misma galería que b, recién reprogramada): 2 días después de b.
    expect(r.find((x) => x.id === "c")!.scheduleAt.toISOString()).toBe(instanteART("2026-12-12", "10:00").toISOString());
  });

  it("dos atrasadas de la misma galería quedan a 2 días o más", () => {
    const r = reprogramarAtrasadas({
      ahora,
      ajustes: AJUSTES_POR_DEFECTO,
      atrasadas: [
        { id: "a", galeriaId: "g", cuenta: "ESTUDIO" },
        { id: "b", galeriaId: "g", cuenta: "FOTOGRAFIA" },
      ],
      ocupadas: [],
    });
    const [a, b] = r.map((x) => x.scheduleAt.getTime());
    expect(Math.abs(b! - a!)).toBeGreaterThanOrEqual(2 * 86_400_000 - 12 * 3600_000);
    expect(r[1]!.scheduleAt.toISOString()).toBe(instanteART("2026-12-12", "10:00").toISOString());
  });

  it("una atrasada (ordinal 1) queda a 2 días o más de la que sigue en pie (ordinal 3)", () => {
    const r = reprogramarAtrasadas({
      ahora,
      ajustes: AJUSTES_POR_DEFECTO,
      atrasadas: [{ id: "uno", galeriaId: "g", cuenta: "ESTUDIO" }],
      ocupadas: [{ cuenta: "ESTUDIO", galeriaId: "g", scheduleAt: instanteART("2026-12-11", "10:00"), motivo: "EVENTO" }],
    });
    expect(r[0]!.scheduleAt.toISOString()).toBe(instanteART("2026-12-13", "10:00").toISOString());
  });

  it("las dedicatorias ocupan lugar y cupo pero no cuentan para la separación", () => {
    const r = reprogramarAtrasadas({
      ahora,
      ajustes: { ...AJUSTES_POR_DEFECTO, porDiaPorCuenta: 1 },
      atrasadas: [{ id: "a", galeriaId: "g", cuenta: "FOTOGRAFIA" }],
      ocupadas: [{ cuenta: "FOTOGRAFIA", galeriaId: "g", scheduleAt: instanteART("2026-12-10", "00:00"), motivo: "CUMPLE" }],
    });
    // hoy ya tiene la dedicatoria (cupo 1) → mañana; la dedicatoria de la misma galería no exige 2 días.
    expect(r[0]!.scheduleAt.toISOString()).toBe(instanteART("2026-12-11", "10:00").toISOString());
  });

  it("reprogramar respeta porDiaPorCuenta", () => {
    const hoy = "2026-12-10";
    const r = reprogramarAtrasadas({
      ahora,
      ajustes: { ...AJUSTES_POR_DEFECTO, porDiaPorCuenta: 1 },
      atrasadas: [{ id: "a", galeriaId: "g1", cuenta: "ESTUDIO" }],
      ocupadas: [{ cuenta: "ESTUDIO", galeriaId: "x", scheduleAt: instanteART(hoy, "21:00") }],
    });
    expect(r[0]!.scheduleAt.toISOString()).toBe(instanteART("2026-12-11", "10:00").toISOString());
  });
});

describe("fechas y dedicatorias", () => {
  const g = (extra: Record<string, unknown>) => ({
    id: "g",
    name: "XV Jazmin",
    tipo: "XV" as const,
    historiasActivas: true,
    fechasLeidasEn: null as Date | null,
    fechaFestejo: null as Date | null,
    fechaEvento: null as Date | null,
    fechasRevisar: false,
    eventDate: null as Date | null,
    ...extra,
  });

  it("galeriasParaLeerFechas: sólo fiestas sin leer ni cargadas a mano, las más nuevas primero, hasta el tope", () => {
    const ids = galeriasParaLeerFechas(
      [
        g({ id: "vieja", eventDate: new Date("2020-01-01") }),
        g({ id: "nueva", eventDate: new Date("2026-11-01") }),
        g({ id: "leida", fechasLeidasEn: new Date() }),
        g({ id: "amano", fechaFestejo: new Date("2025-03-09") }),
        g({ id: "sesion", name: "Sesión XV Jazmin" }),
        g({ id: "cumple", name: "Cumple Juan", tipo: "CUMPLE" }),
        g({ id: "sinfecha" }),
      ],
      2,
    );
    expect(ids).toEqual(["nueva", "vieja"]);
  });

  it("festejosDe arma GaleriaFestejo de las fiestas con fecha", () => {
    const f = festejosDe([
      g({ id: "a", fechaFestejo: new Date("2025-03-09T00:00:00Z"), fechaEvento: new Date("2025-03-08T00:00:00Z") }),
      g({ id: "b" }),
      g({ id: "c", name: "Sofía y Franco", tipo: "BODA", fechaFestejo: new Date("2023-05-20T00:00:00Z") }),
      g({ id: "d", name: "Previa XV Ana", fechaFestejo: new Date("2025-03-09T00:00:00Z") }),
    ]);
    expect(f).toEqual([
      { id: "a", tipo: "XV", fechaEvento: "2025-03-08", fechaFestejo: "2025-03-09", nombres: "Jazmin", revisar: false, historiasActivas: true, fechaNacimiento: null },
      { id: "c", tipo: "BODA", fechaEvento: "2023-05-20", fechaFestejo: "2023-05-20", nombres: "Sofía y Franco", revisar: false, historiasActivas: true, fechaNacimiento: null },
    ]);
  });

  it("festejosDe pasa la fecha de nacimiento de la quinceañera", () => {
    const [f] = festejosDe([
      g({ id: "a", fechaFestejo: new Date("2025-03-09T00:00:00Z"), fechaNacimiento: new Date("2010-03-20T00:00:00Z") }),
    ]);
    expect(f?.fechaNacimiento).toBe("2010-03-20");
  });

  it("dedicatoriasAProgramar: próximos 7 días a las 00:00 ART, nunca en el pasado", () => {
    const ahora = new Date("2026-03-09T10:30:00Z"); // 09/03 07:30 ART: el 00:00 de hoy ya pasó
    const festejos = [
      { id: "hoy", tipo: "XV" as const, fechaEvento: "2025-03-08", fechaFestejo: "2025-03-09", nombres: "Jaz", revisar: false, historiasActivas: true },
      { id: "pronto", tipo: "BODA" as const, fechaEvento: "2023-03-12", fechaFestejo: "2023-03-12", nombres: null, revisar: false, historiasActivas: true },
      { id: "lejos", tipo: "BODA" as const, fechaEvento: "2023-03-30", fechaFestejo: "2023-03-30", nombres: null, revisar: false, historiasActivas: true },
    ];
    expect(dedicatoriasAProgramar(festejos, ahora)).toEqual([
      { galeriaId: "pronto", motivo: "ANIVERSARIO", ordinal: 2026, scheduleAt: instanteART("2026-03-12", "00:00") },
    ]);
  });

  it("tituloParaDedicatoria cuenta los años desde el festejo", () => {
    expect(tituloParaDedicatoria("CUMPLE", 2026, new Date("2025-03-09T00:00:00Z"))).toBe("Feliz cumple");
    expect(tituloParaDedicatoria("CUMPLE", 2028, new Date("2025-03-09T00:00:00Z"))).toBe("Felices 18 años");
    expect(tituloParaDedicatoria("ANIVERSARIO", 2026, new Date("2023-05-20T00:00:00Z"))).toBe("Feliz aniversario");
  });

  it("tituloParaDedicatoria usa la edad real si hay fecha de nacimiento válida", () => {
    const fiesta = new Date("2025-03-08T00:00:00Z");
    expect(tituloParaDedicatoria("CUMPLE", 2025, fiesta, new Date("2010-03-20T00:00:00Z"))).toBe("Feliz cumple");
    expect(tituloParaDedicatoria("CUMPLE", 2028, fiesta, new Date("2010-03-20T00:00:00Z"))).toBe("Felices 18 años");
    expect(tituloParaDedicatoria("CUMPLE", 2026, fiesta, new Date("2025-03-20T00:00:00Z"))).toBe("Feliz cumple");
  });
});

describe("varios", () => {
  it("semillaDe es estable y distinta por id", () => {
    expect(semillaDe("abc")).toBe(semillaDe("abc"));
    expect(semillaDe("abc")).not.toBe(semillaDe("abd"));
    expect(Number.isInteger(semillaDe("x"))).toBe(true);
  });
  it("aspectoDe", () => {
    expect(aspectoDe({ ancho: 2000, alto: 3000 })).toBe("VERTICAL");
    expect(aspectoDe({ ancho: 3000, alto: 2000 })).toBe("HORIZONTAL");
  });
});

describe("nombre y fecha de la fiesta desde el cuestionario", () => {
  const r = (o: Record<string, string>) => Object.entries(o).map(([preguntaId, valor]) => ({ preguntaId, valor, etiqueta: "", seccion: "" }));

  it("XV: el apodo o, si no hay, el primer nombre; nunca el apellido", () => {
    expect(nombreHistoriaDesdeRespuestas(r({ nombre: "Sofía Belén Gómez", apodo: "sofi" }), "XV")).toBe("XV Sofi");
    expect(nombreHistoriaDesdeRespuestas(r({ nombre: "valentina pérez", apodo: "" }), "XV")).toBe("XV Valentina");
    expect(nombreHistoriaDesdeRespuestas(r({}), "XV")).toBeNull();
  });

  it("boda: los dos nombres de pila, o nada si falta uno", () => {
    expect(nombreHistoriaDesdeRespuestas(r({ novia_nombre: "natali ruiz", novio_nombre: "David Gómez" }), "BODA")).toBe("Boda de Natali y David");
    expect(nombreHistoriaDesdeRespuestas(r({ novia_nombre: "Natali" }), "BODA")).toBeNull();
  });

  it("lee la fecha de textos libres y descarta lo que no es una fecha", () => {
    expect(fechaEnTexto("Sábado 12/10/2025, 21 h, Salón Los Pinos")).toBe("2025-10-12");
    expect(fechaEnTexto("12 de octubre de 2025 - 21hs")).toBe("2025-10-12");
    expect(fechaEnTexto("5-9-25 en la quinta")).toBe("2025-09-05");
    expect(fechaEnTexto("2026-03-07")).toBe("2026-03-07");
    expect(fechaEnTexto("31/02/2025")).toBeNull();
    expect(fechaEnTexto("a confirmar")).toBeNull();
  });

  it("fecha de la fiesta: XV de su pregunta; boda de fiesta, ceremonia o civil, en ese orden", () => {
    expect(fechaFiestaDesdeRespuestas(r({ fecha_fiesta: "2026-03-07" }), "XV")).toBe("2026-03-07");
    expect(fechaFiestaDesdeRespuestas(r({ fiesta: "Salón Vía, a confirmar", ceremonia: "14/2/2026 18 h, Iglesia", civil: "10/2/2026" }), "BODA")).toBe("2026-02-14");
    expect(fechaFiestaDesdeRespuestas(r({}), "BODA")).toBeNull();
  });
});
