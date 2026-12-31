import { describe, expect, it } from "vitest";
import {
  HORAS_PARA_LIBERAR,
  VENTANA_HORAS,
  alMarcarDisponible,
  alDerivar,
  alDevolver,
  alLiberarPorTiempo,
  alResponderVendedora,
  alSoltar,
  alTomarDisponible,
  esDisponible,
  alEco,
  alEntrante,
  alExcluirDelBot,
  alResolver,
  alResponderDesdePanel,
  alTomar,
  atiendeElBot,
  puedeResponderLibre,
  type EstadoChat,
} from "./reglas";

const AHORA = new Date("2026-10-09T15:00:00.000Z");
const h = (n: number) => new Date(AHORA.getTime() + n * 3600_000);
const chat = (p: Partial<EstadoChat> = {}): EstadoChat => ({
  estado: "BOT", asignadoUserId: null, botPausadoHasta: null, ultimoEntranteEn: null, ...p,
});

describe("atiendeElBot", () => {
  it("BOT: sí", () => expect(atiendeElBot(chat(), AHORA)).toBe(true));
  it("número excluido del bot: nunca, aunque esté en BOT o con la pausa vencida", () => {
    expect(atiendeElBot(chat({ botExcluido: true }), AHORA)).toBe(false);
    expect(atiendeElBot(chat({ estado: "HUMANO", botPausadoHasta: h(-1), botExcluido: true }), AHORA)).toBe(false);
  });
  it("RESUELTO: no", () => expect(atiendeElBot(chat({ estado: "RESUELTO" }), AHORA)).toBe(false));
  it("HUMANO sin asignar y pausa vigente: no", () => {
    expect(atiendeElBot(chat({ estado: "HUMANO", botPausadoHasta: h(1) }), AHORA)).toBe(false);
  });
  it("HUMANO sin asignar y pausa vencida: sí", () => {
    expect(atiendeElBot(chat({ estado: "HUMANO", botPausadoHasta: h(-1) }), AHORA)).toBe(true);
  });
  it("HUMANO sin asignar y sin pausa registrada: no atiende el bot (a falla, calla)", () => {
    expect(atiendeElBot(chat({ estado: "HUMANO" }), AHORA)).toBe(false);
  });
  it("HUMANO asignado nunca vuelve solo, aunque la pausa haya vencido", () => {
    expect(atiendeElBot(chat({ estado: "HUMANO", asignadoUserId: 7, botPausadoHasta: h(-100) }), AHORA)).toBe(false);
  });
  it("pausa que vence justo ahora: ya vencida", () => {
    expect(atiendeElBot(chat({ estado: "HUMANO", botPausadoHasta: AHORA }), AHORA)).toBe(true);
  });
});

describe("puedeResponderLibre (ventana de 24 h)", () => {
  it("sin entrante: no", () => expect(puedeResponderLibre(chat(), AHORA)).toBe(false));
  it("hace 23 h 59 min: sí", () => {
    expect(puedeResponderLibre(chat({ ultimoEntranteEn: new Date(AHORA.getTime() - (24 * 60 - 1) * 60_000) }), AHORA)).toBe(true);
  });
  it("hace exactamente 24 h: no", () => {
    expect(puedeResponderLibre(chat({ ultimoEntranteEn: h(-VENTANA_HORAS) }), AHORA)).toBe(false);
  });
  it("hace 25 h: no", () => expect(puedeResponderLibre(chat({ ultimoEntranteEn: h(-25) }), AHORA)).toBe(false));
});

describe("alEntrante", () => {
  it("siempre registra la hora del entrante", () => {
    expect(alEntrante(chat(), AHORA).parche.ultimoEntranteEn).toEqual(AHORA);
  });
  it("en BOT no cambia el estado ni genera mensaje de sistema", () => {
    const r = alEntrante(chat(), AHORA);
    expect(r.parche.estado).toBeUndefined();
    expect(r.sistema).toBeUndefined();
  });
  it("RESUELTO sin asignado se reabre en BOT", () => {
    const r = alEntrante(chat({ estado: "RESUELTO" }), AHORA);
    expect(r.parche.estado).toBe("BOT");
    expect(r.sistema?.texto).toBe("Se reabrió con un mensaje nuevo");
  });
  it("RESUELTO con asignado se reabre en HUMANO y conserva al responsable", () => {
    const r = alEntrante(chat({ estado: "RESUELTO", asignadoUserId: 3 }), AHORA);
    expect(r.parche.estado).toBe("HUMANO");
    expect(r.parche.asignadoUserId).toBeUndefined();
    expect(r.sistema?.texto).toBe("Se reabrió con un mensaje nuevo");
  });
  it("HUMANO tomado sigue igual", () => {
    const r = alEntrante(chat({ estado: "HUMANO", asignadoUserId: 3 }), AHORA);
    expect(r.parche.estado).toBeUndefined();
    expect(r.sistema).toBeUndefined();
  });
});

describe("alEco (respuesta desde el celular)", () => {
  it("pasa a HUMANO con pausa de N horas y no cambia al asignado", () => {
    const r = alEco(chat({ asignadoUserId: 4 }), AHORA, "Hola, ya te contesto", 4);
    expect(r.parche).toEqual({ estado: "HUMANO", botPausadoHasta: h(4) });
    expect("asignadoUserId" in r.parche).toBe(false);
    expect(r.sistema).toBeUndefined();
  });
  it("usa las horas configuradas", () => {
    expect(alEco(chat(), AHORA, "ok", 1).parche.botPausadoHasta).toEqual(h(1));
  });
  it("'#bot' devuelve al bot sin pausa y deja mensaje de sistema", () => {
    const r = alEco(chat({ estado: "HUMANO", botPausadoHasta: h(2) }), AHORA, "#bot", 4);
    expect(r.parche).toEqual({ estado: "BOT", botPausadoHasta: null, asignadoUserId: null, motivoPase: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Devuelto al bot desde el celular");
  });
  it("'#bot' tolera espacios y mayúsculas, y texto después", () => {
    expect(alEco(chat(), AHORA, "  #BOT  ", 4).parche.estado).toBe("BOT");
    expect(alEco(chat(), AHORA, "#bot gracias", 4).parche.estado).toBe("BOT");
  });
  it("'#botella' no es '#bot'", () => {
    expect(alEco(chat(), AHORA, "#botella", 4).parche.estado).toBe("HUMANO");
  });
  it("eco sin texto (foto, audio) también pausa", () => {
    expect(alEco(chat(), AHORA, null, 4).parche.estado).toBe("HUMANO");
  });
  it("eco en un chat RESUELTO lo reabre y deja constancia", () => {
    const r = alEco(chat({ estado: "RESUELTO" }), AHORA, "hola", 4);
    expect(r.parche).toEqual({ estado: "HUMANO", botPausadoHasta: h(4) });
    expect(r.sistema?.texto).toBe("Se reabrió desde el celular");
  });
  it("eco en un chat que no estaba resuelto no deja mensaje de sistema", () => {
    expect(alEco(chat({ estado: "BOT" }), AHORA, "hola", 4).sistema).toBeUndefined();
  });
});

describe("alTomar / alDevolver / alResolver", () => {
  it("tomar: HUMANO, asignado, sin pausa, y deja constancia con el nombre", () => {
    const r = alTomar(chat({ botPausadoHasta: h(2) }), 9, "Camila");
    expect(r.parche).toEqual({ estado: "HUMANO", asignadoUserId: 9, botPausadoHasta: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Camila tomó el chat");
  });
  it("devolver al bot: BOT, sin asignado ni pausa", () => {
    const r = alDevolver(9, "Camila");
    expect(r.parche).toEqual({ estado: "BOT", asignadoUserId: null, botPausadoHasta: null, motivoPase: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Camila devolvió el chat al bot");
  });
  it("resolver: RESUELTO y suelta el chat, para que el próximo mensaje lo atienda el bot", () => {
    const r = alResolver(9, "Sabina");
    expect(r.parche).toEqual({ estado: "RESUELTO", asignadoUserId: null, botPausadoHasta: null, resueltoPorUserId: 9, motivoPase: null, liberarSiSinRespuestaEn: null });
    expect(alEntrante(chat({ ...r.parche }), AHORA).parche.estado).toBe("BOT");
    expect(r.sistema?.texto).toBe("Sabina marcó el chat como resuelto");
  });
});

describe("alResponderDesdePanel", () => {
  it("sin haberlo tomado lo toma automáticamente", () => {
    const r = alResponderDesdePanel(chat(), 9, "Camila");
    expect(r.parche).toEqual({ estado: "HUMANO", asignadoUserId: 9, botPausadoHasta: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Camila tomó el chat");
  });
  it("RESUELTO también se toma", () => {
    expect(alResponderDesdePanel(chat({ estado: "RESUELTO" }), 9, "Camila").parche.estado).toBe("HUMANO");
  });
  it("si ya lo tiene esa persona no cambia nada", () => {
    const r = alResponderDesdePanel(chat({ estado: "HUMANO", asignadoUserId: 9 }), 9, "Camila");
    expect(r.parche).toEqual({});
    expect(r.sistema).toBeUndefined();
  });
  it("si lo tiene otra persona, responder lo toma para quien responde", () => {
    const r = alResponderDesdePanel(chat({ estado: "HUMANO", asignadoUserId: 4 }), 9, "Camila");
    expect(r.parche.asignadoUserId).toBe(9);
    expect(r.sistema?.texto).toBe("Camila tomó el chat");
  });
  it("HUMANO sin asignar (por eco) se toma", () => {
    expect(alResponderDesdePanel(chat({ estado: "HUMANO", botPausadoHasta: h(1) }), 9, "Camila").parche.asignadoUserId).toBe(9);
  });
});

describe("alExcluirDelBot", () => {
  it("excluye o vuelve a incluir sin cambiar quién atiende, y deja la nota", () => {
    const a = alExcluirDelBot(true, "Dani");
    expect(a.parche).toEqual({ botExcluido: true });
    expect(a.sistema?.texto).toBe("Dani marcó que el bot no atienda este número");
    expect(alExcluirDelBot(false, "Dani").parche).toEqual({ botExcluido: false });
  });
});

describe("alDerivar", () => {
  const SABI = { tipo: "persona" as const, userId: 7, nombre: "Camila" };
  it("a una persona: HUMANO, asignado, sin pausa y el SISTEMA con quién y a quién", () => {
    const r = alDerivar(chat({ botPausadoHasta: h(1) }), SABI, "Sabina")!;
    expect(r.parche).toEqual({ estado: "HUMANO", asignadoUserId: 7, botPausadoHasta: null, resueltoPorUserId: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Sabina se lo derivó a Camila");
  });
  it("a quien ya lo tiene: nada", () => {
    expect(alDerivar(chat({ estado: "HUMANO", asignadoUserId: 7 }), SABI, "Sabina")).toBeNull();
  });
  it("desde RESUELTO lo reabre asignado", () => {
    expect(alDerivar(chat({ estado: "RESUELTO", resueltoPorUserId: 3 }), SABI, "Sabina")?.parche.estado).toBe("HUMANO");
  });
  it("al bot: como devolver, con su SISTEMA", () => {
    const r = alDerivar(chat({ estado: "HUMANO", asignadoUserId: 7 }), { tipo: "bot" }, "Sabina")!;
    expect(r.parche).toEqual({ estado: "BOT", asignadoUserId: null, botPausadoHasta: null, resueltoPorUserId: null, motivoPase: null, liberarSiSinRespuestaEn: null });
    expect(r.sistema?.texto).toBe("Sabina se lo derivó al bot");
  });
  it("al bot si ya es del bot: nada; con el número excluido: nada", () => {
    expect(alDerivar(chat(), { tipo: "bot" }, "Sabina")).toBeNull();
    expect(alDerivar(chat({ estado: "HUMANO", asignadoUserId: 7, botExcluido: true }), { tipo: "bot" }, "Sabina")).toBeNull();
  });
});

describe("resueltoPorUserId", () => {
  it("resolver lo guarda; un entrante que reabre lo borra", () => {
    expect(alResolver(9, "Sabina").parche.resueltoPorUserId).toBe(9);
    expect(alEntrante(chat({ estado: "RESUELTO", resueltoPorUserId: 9 }), AHORA).parche.resueltoPorUserId).toBeNull();
  });
});

describe("consultas de eventos disponibles", () => {
  const libre = (p: Partial<EstadoChat> = {}) => chat({ estado: "HUMANO", motivoPase: "EVENTO", ...p });
  const nombreDe = (id: number) => (id === 4 ? "Cami" : `Usuario ${id}`);
  const tomar = (c: EstadoChat, userId = 9) => alTomarDisponible(c, userId, "Sabina", AHORA, nombreDe);

  it("esDisponible: pase por evento y sin asignado, con el bot atendiendo o en HUMANO sin pausa", () => {
    expect(esDisponible(libre())).toBe(true);
    expect(esDisponible(libre({ estado: "BOT" }))).toBe(true);
    expect(esDisponible(libre({ estado: "BOT", asignadoUserId: 4 }))).toBe(false);
    expect(esDisponible(libre({ estado: "RESUELTO" }))).toBe(false);
    expect(esDisponible(libre({ asignadoUserId: 4 }))).toBe(false);
    expect(esDisponible(libre({ motivoPase: null }))).toBe(false);
    expect(esDisponible(libre({ estado: "BOT", motivoPase: null }))).toBe(false);
    expect(esDisponible(chat({ estado: "HUMANO" }))).toBe(false);
  });

  it("el bot la marca disponible: sigue en BOT, sin asignado, el bot la sigue atendiendo y queda la nota", () => {
    const r = alMarcarDisponible(chat(), "XV en marzo, pidió precio", AHORA)!;
    expect(r.parche).toEqual({ estado: "BOT", botPausadoHasta: null, motivoPase: "EVENTO", tomadoEn: null, liberarSiSinRespuestaEn: null });
    expect(r.parche).not.toHaveProperty("asignadoUserId");
    expect(r.sistema?.texto).toBe("El bot marcó la consulta como disponible para el equipo: XV en marzo, pidió precio");
    const despues = chat({ ...r.parche });
    expect(esDisponible(despues)).toBe(true);
    expect(atiendeElBot(despues, AHORA)).toBe(true);
  });

  it("marcarla otra vez no cambia el chat pero deja «Pendiente para el equipo»; nada si ya la tiene alguien o no la atiende el bot", () => {
    expect(alMarcarDisponible(chat({ motivoPase: "EVENTO" }), "pidió otra fecha", AHORA)).toEqual({ parche: {}, sistema: { texto: "Pendiente para el equipo: pidió otra fecha" } });
    expect(alMarcarDisponible(chat({ estado: "HUMANO", asignadoUserId: 4 }), "x", AHORA)).toBeNull();
    expect(alMarcarDisponible(chat({ estado: "HUMANO", botPausadoHasta: h(2) }), "x", AHORA)).toBeNull();
    expect(alMarcarDisponible(chat({ botExcluido: true }), "x", AHORA)).toBeNull();
  });

  it("tomar una libre: queda a su nombre, como vendedora y con 24 h para escribir", () => {
    expect(HORAS_PARA_LIBERAR).toBe(24);
    expect(tomar(libre())).toEqual({
      parche: {
        estado: "HUMANO", asignadoUserId: 9, botPausadoHasta: null, tomadoEn: AHORA,
        vendedorUserId: 9, liberarSiSinRespuestaEn: new Date(AHORA.getTime() + 86_400_000),
      },
      sistema: { texto: "Sabina tomó la consulta" },
    });
  });

  it("si ya la tomó otra persona, error con su nombre", () => {
    expect(tomar(libre({ asignadoUserId: 4 }))).toEqual({ error: "Ya la tomó Cami" });
  });

  it("si ya es de quien la toma, no cambia nada (no estira el plazo)", () => {
    expect(tomar(libre({ asignadoUserId: 9 }))).toEqual({ parche: {} });
  });

  const tomada = () => libre({
    asignadoUserId: 9, vendedorUserId: 9, tomadoEn: h(-25), liberarSiSinRespuestaEn: h(-1), botPausadoHasta: h(2),
  });
  const vuelta = {
    estado: "BOT", asignadoUserId: null, botPausadoHasta: null,
    tomadoEn: null, liberarSiSinRespuestaEn: null, vendedorUserId: null,
  };

  it("tomarla calla al bot", () => {
    const r = tomar(libre({ estado: "BOT" }));
    expect("parche" in r && atiendeElBot({ ...libre({ estado: "BOT" }), ...r.parche }, AHORA)).toBe(false);
  });

  it("soltar la devuelve a disponibles y la vuelve a atender el bot", () => {
    const r = alSoltar(9, "Sabina");
    expect(r.parche).toEqual(vuelta);
    expect(r.sistema?.texto).toBe("Sabina soltó la consulta");
    expect(esDisponible({ ...tomada(), ...r.parche })).toBe(true);
    expect(atiendeElBot({ ...tomada(), ...r.parche }, AHORA)).toBe(true);
  });

  it("liberar por tiempo la devuelve a disponibles", () => {
    const r = alLiberarPorTiempo("Sabina");
    expect(r.parche).toEqual(vuelta);
    expect(r.sistema?.texto).toBe("Volvió a Disponibles: Sabina no le escribió en 24 h");
    expect(esDisponible({ ...tomada(), ...r.parche })).toBe(true);
    expect(atiendeElBot({ ...tomada(), ...r.parche }, AHORA)).toBe(true);
  });

  it("cuando la vendedora contesta se apaga el plazo", () => {
    expect(alResponderVendedora(tomada(), 9)).toEqual({ liberarSiSinRespuestaEn: null });
  });

  it("si contesta otra persona o no hay plazo corriendo, no cambia nada", () => {
    expect(alResponderVendedora(tomada(), 4)).toEqual({});
    expect(alResponderVendedora(libre({ asignadoUserId: 9 }), 9)).toEqual({});
  });

  it("con pausa registrada (por ejemplo, un eco del celular) no está disponible", () => {
    expect(esDisponible(libre({ botPausadoHasta: h(2) }))).toBe(false);
    expect(esDisponible(libre({ botPausadoHasta: h(-2) }))).toBe(false);
    expect(esDisponible(libre({ botPausadoHasta: null }))).toBe(true);
    const eco = alEco(libre(), AHORA, "Hola, te contesto yo", 4);
    expect(esDisponible({ ...libre(), ...eco.parche })).toBe(false);
  });

  const atencion = {
    resolver: () => alResolver(9, "Sabina"),
    "devolver al bot": () => alDevolver(9, "Sabina"),
    "derivar al bot": () => alDerivar(tomada(), { tipo: "bot" }, "Sabina")!,
    "derivar a una persona": () => alDerivar(tomada(), { tipo: "persona", userId: 7, nombre: "Camila" }, "Sabina")!,
    tomar: () => alTomar(tomada(), 7, "Camila"),
  };

  it.each(Object.keys(atencion) as (keyof typeof atencion)[])("%s apaga el plazo y no toca a la vendedora", (accion) => {
    const { parche } = atencion[accion]();
    expect(parche.liberarSiSinRespuestaEn).toBeNull();
    expect(parche).not.toHaveProperty("vendedorUserId");
  });

  it.each(["resolver", "devolver al bot", "derivar al bot"] as const)("%s borra el motivo del pase", (accion) => {
    expect(atencion[accion]().parche.motivoPase).toBeNull();
  });

  it.each(["derivar a una persona", "tomar"] as const)("%s conserva el motivo del pase", (accion) => {
    expect(atencion[accion]().parche).not.toHaveProperty("motivoPase");
  });

  it("derivar al bot o «#bot» desde el celular la sacan de Disponibles aunque ya la atienda el bot", () => {
    const marcada = libre({ estado: "BOT" });
    const r = alDerivar(marcada, { tipo: "bot" }, "Sabina");
    expect(r?.parche.motivoPase).toBeNull();
    expect(esDisponible({ ...marcada, ...r!.parche })).toBe(false);
    const eco = alEco(tomada(), AHORA, "#bot", 4);
    expect(esDisponible({ ...tomada(), ...eco.parche })).toBe(false);
  });
});
