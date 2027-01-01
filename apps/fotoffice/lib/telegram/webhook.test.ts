import { describe, expect, it } from "vitest";
import { tokenConForma } from "./api";
import { aprobacionDelBoton, codigoDeVinculo, datoDeAprobar, hashDeSecreto, leerUpdate, secretoNuevo, secretoValido } from "./webhook";

describe("secreto del webhook", () => {
  it("acepta sólo el secreto cuyo hash está guardado", () => {
    const s = secretoNuevo();
    expect(s).toMatch(/^[a-f0-9]{64}$/);
    const hash = hashDeSecreto(s);
    expect(secretoValido(s, hash)).toBe(true);
    expect(secretoValido(`${s}x`, hash)).toBe(false);
    expect(secretoValido(secretoNuevo(), hash)).toBe(false);
  });

  it("sin encabezado, sin hash o con basura: no", () => {
    const hash = hashDeSecreto("abc");
    expect(secretoValido(null, hash)).toBe(false);
    expect(secretoValido("", hash)).toBe(false);
    expect(secretoValido("abc", null)).toBe(false);
    expect(secretoValido("abc", "no-es-hex")).toBe(false);
    expect(secretoValido("a".repeat(300), hash)).toBe(false);
  });

  it("los códigos de vínculo no repiten letras confusas", () => {
    for (let i = 0; i < 50; i++) expect(codigoDeVinculo()).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });
});

describe("leerUpdate", () => {
  it("/start con código en un chat privado", () => {
    const u = leerUpdate({ update_id: 1, message: { message_id: 5, chat: { id: 123456, type: "private" }, from: { id: 123456, first_name: "Daniel", last_name: "Cuart" }, text: "/start ABCD234567" } });
    expect(u).toEqual({ tipo: "START", chatId: "123456", chatPrivado: true, codigo: "ABCD234567", nombre: "Daniel Cuart" });
  });

  it("/start con código en un grupo, con el nombre del bot o sin él", () => {
    expect(leerUpdate({ message: { chat: { id: -100, type: "supergroup" }, text: "/start@dnx_bot ABCDEFGHJK" } })).toMatchObject({ tipo: "START", chatPrivado: false, codigo: "ABCDEFGHJK" });
    expect(leerUpdate({ message: { chat: { id: -100, type: "group" }, text: "/start ABCDEFGHJK" } })).toMatchObject({ tipo: "START", chatPrivado: false, codigo: "ABCDEFGHJK" });
  });

  it("/start en un grupo guarda el nombre del grupo, no el de quien tocó el enlace", () => {
    const de = { id: 9, first_name: "Photo" };
    expect(leerUpdate({ message: { chat: { id: -100, type: "supergroup", title: " DNX Lavalle " }, from: de, text: "/start ABCDEFGHJK" } })).toMatchObject({ tipo: "START", nombre: "DNX Lavalle" });
    expect(leerUpdate({ message: { chat: { id: -100, type: "group" }, from: de, text: "/start ABCDEFGHJK" } })).toMatchObject({ nombre: "Photo" });
    expect(leerUpdate({ message: { chat: { id: 9, type: "private", title: "x" }, from: de, text: "/start ABCDEFGHJK" } })).toMatchObject({ nombre: "Photo" });
  });

  it("/start sin código y desde un grupo", () => {
    expect(leerUpdate({ message: { chat: { id: -100, type: "group" }, text: "/start" } })).toMatchObject({ tipo: "START", chatPrivado: false, codigo: null });
  });

  it("otros mensajes se ignoran", () => {
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "hola" } })).toEqual({ tipo: "OTRO" });
    expect(leerUpdate(null)).toEqual({ tipo: "OTRO" });
    expect(leerUpdate({ edited_message: {} })).toEqual({ tipo: "OTRO" });
  });

  it("un texto que responde a un mensaje del bot es una RESPUESTA", () => {
    const u = leerUpdate({
      message: { message_id: 90, chat: { id: 123456, type: "private" }, from: { id: 123456 }, text: "  más corto, nombrá a la SFPR ", reply_to_message: { message_id: 77 } },
    });
    expect(u).toEqual({ tipo: "RESPUESTA", chatId: "123456", chatPrivado: true, deId: "123456", messageId: "90", respondeA: "77", texto: "más corto, nombrá a la SFPR" });
  });

  it("una respuesta vacía, un comando o sin id del mensaje respondido se ignora; el texto largo se corta", () => {
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "  ", reply_to_message: { message_id: 3 } } })).toEqual({ tipo: "OTRO" });
    // Un comando que cita un mensaje es un comando, no una corrección.
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/ayuda", reply_to_message: { message_id: 3 } } })).toMatchObject({ tipo: "COMANDO", comando: "ayuda" });
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "hola", reply_to_message: {} } })).toEqual({ tipo: "OTRO" });
    const largo = leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "a".repeat(5000), reply_to_message: { message_id: 3 } } });
    expect(largo.tipo === "RESPUESTA" && largo.texto.length).toBe(2000);
  });

  it("/falta sobres es un COMANDO con su argumento", () => {
    const u = leerUpdate({ message: { message_id: 12, chat: { id: 900, type: "private" }, from: { id: 900 }, text: "  /falta   sobres  19x24 " } });
    expect(u).toEqual({ tipo: "COMANDO", comando: "falta", argumento: "sobres 19x24", chatId: "900", deId: "900", messageId: "12" });
    expect(leerUpdate({ message: { chat: { id: -100, type: "group" }, text: "/Falta@dnx_agentes_bot sobres" } })).toMatchObject({ tipo: "COMANDO", comando: "falta", argumento: "sobres" });
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/falta" } })).toMatchObject({ tipo: "COMANDO", comando: "falta", argumento: "" });
    const largo = leerUpdate({ message: { chat: { id: 1, type: "private" }, text: `/falta ${"a".repeat(500)}` } });
    expect(largo.tipo === "COMANDO" && largo.argumento.length).toBe(200);
  });

  it("/start sigue siendo START aunque traiga otra cosa; un «/» suelto no es comando", () => {
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/start abc" } })).toMatchObject({ tipo: "START", codigo: "abc" });
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/ hola" } })).toEqual({ tipo: "OTRO" });
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/1234" } })).toEqual({ tipo: "OTRO" });
  });

  it("/start respondiendo a un mensaje sigue siendo START", () => {
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/start ABCD234567", reply_to_message: { message_id: 3 } } })).toMatchObject({ tipo: "START", codigo: "ABCD234567" });
  });

  it("el toque de un botón trae quién, desde qué chat y el dato", () => {
    const u = leerUpdate({
      callback_query: { id: "cb-1", from: { id: 123456 }, message: { message_id: 77, chat: { id: 123456 } }, data: "ap:ckaprobacion0001" },
    });
    expect(u).toEqual({ tipo: "BOTON", callbackId: "cb-1", chatId: "123456", deId: "123456", messageId: "77", data: "ap:ckaprobacion0001" });
  });

  it("un botón trae el nombre de Telegram de quien lo tocó (para «Confirmado por …»)", () => {
    const u = leerUpdate({
      callback_query: { id: "cb-2", from: { id: 777, first_name: "Eve", last_name: "Pérez" }, message: { message_id: 5, chat: { id: -100123 } }, data: "pr:si:ckcoordinacion01" },
    });
    expect(u).toEqual({ tipo: "BOTON", callbackId: "cb-2", chatId: "-100123", deId: "777", messageId: "5", data: "pr:si:ckcoordinacion01", nombre: "Eve Pérez" });
  });

  it("un botón sin id o sin dato se ignora", () => {
    expect(leerUpdate({ callback_query: { from: { id: 1 }, data: "ap:x" } })).toEqual({ tipo: "OTRO" });
    expect(leerUpdate({ callback_query: { id: "a", from: { id: 1 } } })).toEqual({ tipo: "OTRO" });
  });
});

describe("dato de los botones y token", () => {
  it("ida y vuelta del botón Aprobar", () => {
    expect(aprobacionDelBoton(datoDeAprobar("ckaprobacion0001"))).toBe("ckaprobacion0001");
    expect(aprobacionDelBoton("xx:ckaprobacion0001")).toBeNull();
    expect(aprobacionDelBoton("ap:../../etc")).toBeNull();
    expect(datoDeAprobar("c".repeat(25)).length).toBeLessThanOrEqual(64);
  });

  it("forma del token de @BotFather", () => {
    expect(tokenConForma("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw")).toBe(true);
    expect(tokenConForma("123456789AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw")).toBe(false);
    expect(tokenConForma("hola")).toBe(false);
  });
});

describe("leerUpdate para la Bandeja", () => {
  const cita = (m: Record<string, unknown>) => ({ message: { message_id: 9, chat: { id: 1, type: "private" }, from: { id: 1 }, reply_to_message: { message_id: 3 }, ...m } });
  it("acepta hasta 4096 caracteres y textos con «/»; sin la opción sigue como antes", () => {
    const largo = leerUpdate(cita({ text: "a".repeat(5000) }), { bandeja: true });
    expect(largo.tipo === "RESPUESTA" && largo.texto.length).toBe(4096);
    expect(leerUpdate(cita({ text: "/hola" }), { bandeja: true })).toMatchObject({ tipo: "RESPUESTA", texto: "/hola" });
    expect(leerUpdate(cita({ text: "/hola" }))).toMatchObject({ tipo: "COMANDO", comando: "hola" });
  });
  it("un comando sin citar es COMANDO también para la Bandeja (y su webhook lo ignora)", () => {
    expect(leerUpdate({ message: { chat: { id: 1, type: "private" }, text: "/falta sobres" } }, { bandeja: true })).toMatchObject({ tipo: "COMANDO", comando: "falta" });
  });
  it("una foto o un audio citando: RESPUESTA_NO_TEXTO (sólo con la opción)", () => {
    expect(leerUpdate(cita({ photo: [{ file_id: "x" }] }), { bandeja: true })).toEqual({ tipo: "RESPUESTA_NO_TEXTO", chatId: "1", deId: "1", respondeA: "3" });
    expect(leerUpdate(cita({ photo: [{ file_id: "x" }] }))).toEqual({ tipo: "OTRO" });
  });
});
