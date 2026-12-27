import { describe, expect, it } from "vitest";
import { avisoQueToca, cierreDeVentana, enHorarioDeAvisos, esperaDesde, esTextoDePase, type ChatVigia } from "./reglas";

/** Hora argentina (UTC−3) del 28 o 29 de diciembre de 2026. */
const ar = (hora: string, dia = 28) => new Date(`2026-12-${dia}T${hora}:00.000-03:00`);
const AHORA = ar("15:00");
const min = (n: number) => new Date(AHORA.getTime() - n * 60_000);
const chat = (p: Partial<ChatVigia> = {}): ChatVigia => ({
  id: "c1", estado: "HUMANO", asignadoUserId: 995, botPausadoHasta: null, botExcluido: false, marca: null, motivoPase: null,
  ultimoEntranteEn: min(10), ultimoMensajeEn: min(10), paseEn: null, ultimaPersonaEn: null, ...p,
});

describe("esperaDesde", () => {
  it("lo último es del cliente en un chat de una persona: desde ese mensaje", () => {
    expect(esperaDesde(chat(), AHORA)).toEqual(min(10));
  });
  it("sin asignar y con la pausa del bot vencida también espera", () => {
    expect(esperaDesde(chat({ asignadoUserId: null, botPausadoHasta: min(5) }), AHORA)).toEqual(min(10));
  });
  it("atendido por el bot: cuenta recién a los 60 minutos", () => {
    expect(esperaDesde(chat({ estado: "BOT", asignadoUserId: null, ultimoEntranteEn: min(59), ultimoMensajeEn: min(59) }), AHORA)).toBeNull();
    expect(esperaDesde(chat({ estado: "BOT", asignadoUserId: null, ultimoEntranteEn: min(60), ultimoMensajeEn: min(60) }), AHORA)).toEqual(min(60));
  });
  it("el bot lo pasó a una persona y nadie le escribió, aunque lo último sea del bot", () => {
    expect(esperaDesde(chat({ ultimoEntranteEn: min(92), ultimoMensajeEn: min(91), paseEn: min(90) }), AHORA)).toEqual(min(90));
    expect(esperaDesde(chat({ ultimoEntranteEn: min(92), ultimoMensajeEn: min(91), paseEn: min(90), ultimaPersonaEn: min(200) }), AHORA)).toEqual(min(90));
  });
  it("si alguien del equipo escribió después del pase, ya no espera", () => {
    expect(esperaDesde(chat({ ultimoEntranteEn: min(92), ultimoMensajeEn: min(30), paseEn: min(90), ultimaPersonaEn: min(30) }), AHORA)).toBeNull();
  });
  it("con pase sin responder y un mensaje nuevo del cliente, corre desde el mensaje nuevo", () => {
    expect(esperaDesde(chat({ ultimoEntranteEn: min(20), ultimoMensajeEn: min(20), paseEn: min(90) }), AHORA)).toEqual(min(20));
  });
  it("consulta de evento marcada que el bot sigue atendiendo: desde que la marcó", () => {
    const evento = chat({ estado: "BOT", asignadoUserId: null, motivoPase: "EVENTO", ultimoEntranteEn: min(92), ultimoMensajeEn: min(91), paseEn: min(90) });
    expect(esperaDesde(evento, AHORA)).toEqual(min(90));
  });
  it("devuelto al bot: el pase viejo no cuenta", () => {
    expect(esperaDesde(chat({ estado: "BOT", asignadoUserId: null, ultimoEntranteEn: min(92), ultimoMensajeEn: min(91), paseEn: min(90) }), AHORA)).toBeNull();
  });
  it("no mira resueltos, los de CompraMeLaFoto, los números excluidos ni a quien nunca escribió", () => {
    expect(esperaDesde(chat({ estado: "RESUELTO" }), AHORA)).toBeNull();
    expect(esperaDesde(chat({ marca: "CLF" }), AHORA)).toBeNull();
    expect(esperaDesde(chat({ botExcluido: true }), AHORA)).toBeNull();
    expect(esperaDesde(chat({ ultimoEntranteEn: null }), AHORA)).toBeNull();
  });
});

describe("avisoQueToca", () => {
  const toca = (desde: Date, cierre: Date | null, ahora = AHORA) => avisoQueToca({ desde, cierre, ahora });
  it("a los 60 minutos, no antes", () => {
    expect(toca(min(59), ar("14:00", 29))).toBeNull();
    expect(toca(min(60), ar("14:00", 29))).toBe("ESPERA");
  });
  it("a 3 horas del cierre toca el último aviso", () => {
    expect(toca(min(1200), ar("18:01"))).toBe("ESPERA");
    expect(toca(min(1200), ar("18:00"))).toBe("CIERRE");
  });
  it("lo que cierra de noche se avisa a las 21; a las 23 ya no se molesta", () => {
    expect(toca(ar("06:00"), ar("06:00", 29), ar("20:59"))).toBe("ESPERA");
    expect(toca(ar("06:00"), ar("06:00", 29), ar("21:00"))).toBe("CIERRE");
    expect(toca(ar("06:00"), ar("06:00", 29), ar("23:00"))).toBeNull();
  });
  it("un pase recién hecho no avisa enseguida, salvo que quede menos de una hora", () => {
    expect(toca(min(10), ar("17:00"))).toBeNull();
    expect(toca(min(10), ar("16:00"))).toBe("CIERRE");
  });
  it("con la ventana cerrada, vencida a cualquier hora", () => {
    expect(toca(min(3000), min(1))).toBe("VENCIDA");
    expect(toca(ar("06:00"), ar("22:30"), ar("23:00"))).toBe("VENCIDA");
  });
});

describe("horario, cierre y pase", () => {
  it("de 8 a 22, hora argentina", () => {
    expect(["07:59", "08:00", "21:59", "22:00"].map((h) => enHorarioDeAvisos(ar(h)))).toEqual([false, true, true, false]);
  });
  it("la ventana cierra a las 24 horas del último mensaje del cliente", () => {
    expect(cierreDeVentana(ar("11:20"))).toEqual(ar("11:20", 29));
    expect(cierreDeVentana(null)).toBeNull();
  });
  it("reconoce los mensajes con los que el bot deja el chat a una persona", () => {
    expect(esTextoDePase("El bot pasó el chat a una persona (Sabi): consulta")).toBe(true);
    expect(esTextoDePase("El bot marcó la consulta como disponible para el equipo: XV")).toBe(true);
    expect(esTextoDePase("Pendiente para el equipo: precio")).toBe(true);
    expect(esTextoDePase("Sabi tomó el chat")).toBe(false);
    expect(esTextoDePase(null)).toBe(false);
  });
});
