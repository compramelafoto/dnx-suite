import { describe, expect, it } from "vitest";
import { historialParaElBot, mensajeAnteriorALaPausa, type MensajeChat } from "./historial";

const cli = (texto: string | null, tipo = "TEXTO"): MensajeChat => ({ direccion: "ENTRANTE", autor: "CLIENTE", tipo, texto });
const bot = (texto: string): MensajeChat => ({ direccion: "SALIENTE", autor: "BOT", tipo: "TEXTO", texto });
const sis = (texto: string): MensajeChat => ({ direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto });

describe("historialParaElBot", () => {
  it("el bloque final del cliente es el texto del turno; lo anterior, el historial", () => {
    const r = historialParaElBot([cli("hola"), bot("¡Hola! ¿En qué te ayudo?"), cli("quiero digitalizar VHS"), cli("son 3")]);
    expect(r).toEqual({
      history: [
        { role: "user", content: "hola" },
        { role: "assistant", content: "¡Hola! ¿En qué te ayudo?" },
      ],
      userText: "quiero digitalizar VHS\nson 3",
      fotos: new Map(),
      fotosBajando: 0,
    });
  });

  it("omite los mensajes del sistema y une los del mismo rol", () => {
    const r = historialParaElBot([cli("hola"), sis("Tomó el chat Camila"), { direccion: "SALIENTE", autor: "USUARIO", tipo: "TEXTO", texto: "Hola, soy Camila" }, bot("Te ayudo"), cli("gracias")]);
    expect(r?.history).toEqual([
      { role: "user", content: "hola" },
      { role: "assistant", content: "Hola, soy Camila\nTe ayudo" },
    ]);
    expect(r?.userText).toBe("gracias");
  });

  it("la propuesta del grupo de un punto entra como algo a responder; los demás avisos del sistema, no", () => {
    const r = historialParaElBot([cli("¿puedo ir el jueves a las 17?"), bot("Te lo confirmamos en un rato."), sis("Tomó el chat Camila"), sis("[el punto propone: el viernes a las 18]")]);
    expect(r?.history).toEqual([
      { role: "user", content: "¿puedo ir el jueves a las 17?" },
      { role: "assistant", content: "Te lo confirmamos en un rato." },
    ]);
    expect(r?.userText).toBe("[el punto propone: el viernes a las 18]");
    // Si el cliente escribió algo sin respuesta, la propuesta se suma a lo que hay que contestar.
    expect(historialParaElBot([cli("hola"), bot("¡Hola!"), cli("¿y?"), sis("[el punto propone: viernes 18]")])?.userText).toBe("¿y?\n[el punto propone: viernes 18]");
  });

  it("si lo último no es del cliente, no hay nada que responder", () => {
    expect(historialParaElBot([cli("hola"), bot("¡Hola!")])).toBeNull();
    expect(historialParaElBot([])).toBeNull();
  });

  it("describe lo que no es texto", () => {
    const r = historialParaElBot([cli(null, "IMAGEN"), cli("esta foto en 15x21", "IMAGEN"), cli(null, "AUDIO")]);
    expect(r?.userText).toBe("[el cliente mandó una foto]\n[el cliente mandó una foto] esta foto en 15x21\n[el cliente mandó un audio]");
  });

  it("un audio ya pasado a texto va con lo que dijo; si no se pudo, pide que lo escriba", () => {
    const audio = (transcripcion: string) => ({ direccion: "ENTRANTE", autor: "CLIENTE", tipo: "AUDIO", texto: null, media: { id: "1", descarga: "LISTO", transcripcion } });
    expect(historialParaElBot([audio("¿por qué no me aparecen las impresas?")])?.userText).toBe("[audio] ¿por qué no me aparecen las impresas?");
    expect(historialParaElBot([audio("")])?.userText).toBe("[el cliente mandó un audio que no se pudo escuchar: pedile que lo escriba]");
  });

  it("una foto bajada dice su resolución y hasta qué medida alcanza", () => {
    const foto = { direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "1", descarga: "LISTO", ancho: 1600, alto: 1200 } };
    expect(historialParaElBot([foto])?.userText).toBe(
      "[el cliente mandó una foto de 1600×1200 px; alcanza para imprimir hasta: 10x15, 13x18, 15x20, 15x21]",
    );
    const chica = { ...foto, media: { id: "1", descarga: "LISTO", ancho: 300, alto: 200 } };
    expect(historialParaElBot([chica])?.userText).toBe("[el cliente mandó una foto de 300×200 px; no alcanza para imprimir]");
  });

  it("una foto mandada como documento también dice su resolución", () => {
    const doc = { direccion: "ENTRANTE", autor: "CLIENTE", tipo: "DOCUMENTO", texto: null, media: { id: "1", mimeType: "image/jpeg", descarga: "LISTO", ancho: 4000, alto: 3000 } };
    expect(historialParaElBot([doc])?.userText).toMatch(/^\[el cliente mandó la foto original \(como documento\) de 4000×3000 px; alcanza para imprimir hasta: .*30x45\]$/);
  });

  it("un sticker es una reacción: no se numera como foto ni se espera a que se baje", () => {
    const foto = { id: "f1", direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "1", mimeType: "image/jpeg", descarga: "LISTO", ancho: 1600, alto: 1200 } };
    const marcado = { id: "s1", direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "2", mimeType: "image/webp", sticker: true, descarga: "LISTO", ancho: 512, alto: 512 } };
    const viejo = { id: "s2", direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "3", mimeType: "image/webp" } };
    const r = historialParaElBot([foto, marcado, viejo]);
    expect(r?.userText).toBe(
      "[foto 1] [el cliente mandó una foto de 1600×1200 px; alcanza para imprimir hasta: 10x15, 13x18, 15x20, 15x21]\n" +
        "[el cliente mandó un sticker: es una reacción, como un emoji, no una foto]\n" +
        "[el cliente mandó un sticker: es una reacción, como un emoji, no una foto]",
    );
    expect([...r!.fotos.keys()]).toEqual([1]);
    expect(r?.fotosBajando).toBe(0);
  });

  it("si no se pudo bajar o es muy grande, lo dice", () => {
    const fallo = { direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "1", descarga: "FALLO" } };
    expect(historialParaElBot([fallo])?.userText).toBe("[el cliente mandó una foto pero no se pudo bajar: pedile que la reenvíe]");
    const grande = { ...fallo, tipo: "VIDEO", media: { id: "1", descarga: "GRANDE" } };
    expect(historialParaElBot([grande])?.userText).toBe("[el cliente mandó un archivo de más de 100 MB que no se pudo guardar]");
  });

  it("numera las fotos del cliente y devuelve qué mensaje es cada una", () => {
    const foto = (id: string) => ({ id, direccion: "ENTRANTE", autor: "CLIENTE", tipo: "IMAGEN", texto: null, media: { id: "x", descarga: "LISTO", ancho: 4000, alto: 3000 } });
    const r = historialParaElBot([foto("m1"), { direccion: "SALIENTE", autor: "BOT", tipo: "TEXTO", texto: "¡Gracias!" }, foto("m2"), cli("las dos en 13x18")]);
    expect(r?.history[0].content).toMatch(/^\[foto 1\] /);
    expect(r?.userText).toMatch(/^\[foto 2\] /);
    expect([...r!.fotos.entries()].map(([n, f]) => [n, f.id])).toEqual([[1, "m1"], [2, "m2"]]);
  });

  it("olvida lo anterior a 'resuelto' y lo anterior a 24 h sin mensajes (charla nueva)", () => {
    const en = (iso: string, m: MensajeChat): MensajeChat => ({ ...m, createdAt: new Date(iso) });
    const sistema = (texto: string): MensajeChat => ({ direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto });
    const resuelto = historialParaElBot([
      en("2026-10-27T10:00:00Z", cli("no tengo apuro")),
      en("2026-10-27T10:01:00Z", bot("dale")),
      en("2026-10-27T10:02:00Z", sistema("DNX Owner marcó el chat como resuelto")),
      en("2026-10-27T10:05:00Z", cli("quiero copias")),
    ]);
    expect(resuelto?.history).toEqual([]);
    expect(resuelto?.userText).toBe("quiero copias");
    const pausa = historialParaElBot([
      en("2026-10-26T10:00:00Z", cli("no tengo apuro")),
      en("2026-10-26T10:01:00Z", bot("dale")),
      en("2026-10-28T10:00:00Z", cli("hola, quiero copias")),
    ]);
    expect(pausa?.history).toEqual([]);
    expect(pausa?.userText).toBe("hola, quiero copias");
  });

  it("el historial empieza con el cliente y respeta el máximo", () => {
    const r = historialParaElBot([bot("Hola"), cli("a"), bot("b"), cli("c"), bot("d"), cli("e")], 3);
    expect(r?.history[0].role).toBe("user");
    expect(r?.history).toEqual([
      { role: "user", content: "c" },
      { role: "assistant", content: "d" },
    ]);
    expect(r?.userText).toBe("e");
  });
});

describe("notas internas", () => {
  it("el bot nunca ve una NOTA, ni la toma como corte de «resuelto»", () => {
    const nota = (texto: string): MensajeChat => ({ direccion: "NOTA", autor: "USUARIO", tipo: "TEXTO", texto });
    const r = historialParaElBot([cli("hola"), nota("ojo: es cliente viejo, marcado como resuelto"), bot("¡Hola!"), cli("precio?")]);
    expect(r?.history).toEqual([
      { role: "user", content: "hola" },
      { role: "assistant", content: "¡Hola!" },
    ]);
    expect(JSON.stringify(r)).not.toContain("cliente viejo");
  });
});

describe("mensajeAnteriorALaPausa", () => {
  const en = (iso: string, m: MensajeChat): MensajeChat => ({ ...m, createdAt: new Date(iso) });
  const equipo = (texto: string): MensajeChat => ({ direccion: "SALIENTE", autor: "USUARIO", tipo: "TEXTO", texto });
  const sistema = (texto: string): MensajeChat => ({ direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto });

  it("trae la propuesta que le mandamos si contesta días después, y sólo eso", () => {
    const m = [
      en("2026-11-20T10:00:00Z", cli("info de XV")),
      en("2026-11-20T10:01:00Z", bot("¿Para qué fecha?")),
      en("2026-12-26T13:00:00Z", equipo("Nueva propuesta")),
      en("2026-12-26T13:01:00Z", sistema("Devolvió el chat al bot")),
      en("2026-12-28T10:00:00Z", cli("me interesa")),
    ];
    expect(historialParaElBot(m)?.history).toEqual([]);
    expect(mensajeAnteriorALaPausa(m)).toBe("Nueva propuesta");
  });

  it("también la trae si contesta a los minutos, y la sigue recordando en los turnos siguientes", () => {
    const m = [
      en("2026-12-07T21:28:00Z", cli("En cuanto pueda lo miro bien")),
      en("2026-12-07T21:28:16Z", bot("Tomate tu tiempo")),
      en("2026-12-26T13:56:37Z", equipo("Nueva propuesta. ¿Te gustaría que te cuente más?")),
      en("2026-12-26T13:56:49Z", sistema("Ana se lo derivó al bot")),
      en("2026-12-26T13:58:27Z", cli("Hola, dale!")),
    ];
    expect(historialParaElBot(m)?.history).toEqual([]);
    expect(mensajeAnteriorALaPausa(m)).toBe("Nueva propuesta. ¿Te gustaría que te cuente más?");
    const sigue = [...m, en("2026-12-26T13:58:40Z", bot("¡Genial!")), en("2026-12-26T13:59:00Z", cli("¿y el QR?"))];
    expect(mensajeAnteriorALaPausa(sigue)).toBe("Nueva propuesta. ¿Te gustaría que te cuente más?");
  });

  it("si nosotros abrimos la charla, también", () => {
    expect(mensajeAnteriorALaPausa([en("2026-12-26T13:00:00Z", equipo("Nueva propuesta")), en("2026-12-26T14:00:00Z", cli("hola"))])).toBe("Nueva propuesta");
  });

  it("no toma un pedazo de una charla larga leída por la mitad", () => {
    const larga = Array.from({ length: 60 }, (_, i) => en(new Date(Date.UTC(2026, 11, 26, 10, i)).toISOString(), i % 2 ? cli(`c${i}`) : bot(`b${i}`)));
    expect(mensajeAnteriorALaPausa(larga)).toBeNull();
  });

  it("no trae nada si se resolvió, si lo último era del cliente o si pasó más de un mes", () => {
    const propuesta = en("2026-12-26T13:00:00Z", equipo("Nueva propuesta"));
    expect(mensajeAnteriorALaPausa([propuesta, en("2026-12-26T15:00:00Z", sistema("Ana marcó el chat como resuelto")), en("2026-12-28T10:00:00Z", cli("hola"))])).toBeNull();
    expect(mensajeAnteriorALaPausa([propuesta, en("2026-12-26T14:00:00Z", cli("gracias")), en("2026-12-28T10:00:00Z", cli("hola"))])).toBeNull();
    expect(mensajeAnteriorALaPausa([propuesta, en("2027-02-10T10:00:00Z", cli("hola"))])).toBeNull();
  });
});
