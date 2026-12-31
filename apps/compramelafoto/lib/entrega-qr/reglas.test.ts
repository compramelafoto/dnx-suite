import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  accionesPermitidas,
  actorDelQr,
  efectoDeAbrir,
  nombreAbreviado,
  nombreDeRespaldoDelAlumno,
  puedeVerDiseno,
  veDisenos,
  veFotos,
  type Actor,
  type DatosParaActor,
  type Reglas,
} from "./reglas";

function datos(parcial: Partial<DatosParaActor> = {}): DatosParaActor {
  return {
    sesion: null,
    duenoId: 10,
    comprador: { userId: 20, email: "juan@x.com" },
    schoolId: null,
    escuelasDeLaSesion: [],
    lab: { labId: null, cookieValida: false },
    equipo: null,
    ...parcial,
  };
}
function sesion(id: number, extra: Partial<NonNullable<DatosParaActor["sesion"]>> = {}) {
  return { id, role: "CUSTOMER", email: null, emailVerificado: false, labId: null, ...extra };
}

describe("actorDelQr", () => {
  it("ADMIN y SUPER_ADMIN ganan a todos", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(10, { role: "ADMIN" }) })), "ADMIN");
    assert.equal(actorDelQr(datos({ sesion: sesion(99, { role: "SUPER_ADMIN" }) })), "ADMIN");
  });
  it("el dueño gana al cliente aunque sea el mismo correo", () => {
    const d = datos({
      sesion: sesion(10, { email: "juan@x.com", emailVerificado: true }),
      comprador: { userId: 20, email: "juan@x.com" },
    });
    assert.equal(actorDelQr(d), "FOTOGRAFO");
  });
  it("laboratorio por cuenta, por cookie sin sesión", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(5, { labId: 7 }), lab: { labId: 7, cookieValida: false } })), "LAB");
    assert.equal(actorDelQr(datos({ sesion: sesion(5, { labId: 8 }), lab: { labId: 7, cookieValida: false } })), "ANONIMO");
    assert.equal(actorDelQr(datos({ sesion: sesion(5), lab: { labId: null, cookieValida: false } })), "ANONIMO");
    assert.equal(actorDelQr(datos({ sesion: null, lab: { labId: 7, cookieValida: true } })), "LAB");
  });
  it("organizador de la escuela del álbum es ESCUELA; de otra escuela, anónimo", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(5), schoolId: 3, escuelasDeLaSesion: [1, 3] })), "ESCUELA");
    assert.equal(actorDelQr(datos({ sesion: sesion(5), schoolId: 3, escuelasDeLaSesion: [4] })), "ANONIMO");
    assert.equal(actorDelQr(datos({ sesion: sesion(5), schoolId: null, escuelasDeLaSesion: [3] })), "ANONIMO");
  });
  it("cliente por id de usuario", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(20) })), "CLIENTE");
  });
  it("cliente por correo verificado, sin distinguir mayúsculas ni espacios", () => {
    const d = datos({ sesion: sesion(5, { email: " Juan@X.com ", emailVerificado: true }) });
    assert.equal(actorDelQr(d), "CLIENTE");
  });
  it("mismo correo sin verificar es anónimo", () => {
    const d = datos({ sesion: sesion(5, { email: "juan@x.com", emailVerificado: false }) });
    assert.equal(actorDelQr(d), "ANONIMO");
  });
  it("sin sesión es anónimo", () => {
    assert.equal(actorDelQr(datos()), "ANONIMO");
  });
});

const ESTADOS = ["CREATED", "IN_PRODUCTION", "READY", "READY_TO_PICKUP", "SHIPPED", "DELIVERED", "CANCELED", "RETIRED"] as const;
const ACTORES: Actor[] = ["ADMIN", "FOTOGRAFO", "LAB", "ESCUELA", "CLIENTE", "ANONIMO"];
const TERMINADOS = new Set(["DELIVERED", "CANCELED", "RETIRED"]);

function comun(statusComun: string, retiraCliente: boolean): Reglas {
  return { tipo: "COMUN", paso: "PREPARACION", pasoEscolar: null, retiraCliente, statusComun };
}
function escolar(pasoEscolar: string, tipo: Reglas["tipo"] = "ESCOLAR_TIENDA"): Reglas {
  return { tipo, paso: "PREPARACION", pasoEscolar, retiraCliente: false, statusComun: null };
}

function esperadoComun(actor: Actor, retiraCliente: boolean, status: string): string[] {
  if (TERMINADOS.has(status)) return [];
  if (actor === "FOTOGRAFO" || actor === "ADMIN") {
    if (status !== "READY_TO_PICKUP") return ["LISTO", "ENTREGADO"];
    return ["ENTREGADO"];
  }
  if (actor === "LAB") return retiraCliente ? ["ENTREGADO"] : [];
  if (actor === "CLIENTE") return status === "READY_TO_PICKUP" ? ["RECIBIDO"] : [];
  return [];
}

describe("accionesPermitidas: pedido común, todas las combinaciones", () => {
  for (const actor of ACTORES) {
    for (const retiraCliente of [false, true]) {
      for (const status of ESTADOS) {
        it(`${actor} · ${retiraCliente ? "retira el cliente" : "retira el fotógrafo"} · ${status}`, () => {
          assert.deepEqual(accionesPermitidas(actor, comun(status, retiraCliente)), esperadoComun(actor, retiraCliente, status));
        });
      }
    }
  }
  it("estado desconocido: el fotógrafo sólo entrega, el cliente nada", () => {
    assert.deepEqual(accionesPermitidas("FOTOGRAFO", comun("RARO", false)), ["ENTREGADO"]);
    assert.deepEqual(accionesPermitidas("CLIENTE", comun("RARO", false)), []);
  });
});

describe("accionesPermitidas: pedido escolar", () => {
  it("fotógrafo y admin", () => {
    for (const a of ["FOTOGRAFO", "ADMIN"] as const) {
      assert.deepEqual(accionesPermitidas(a, escolar("PARA_IMPRIMIR")), ["LISTO"]);
      assert.deepEqual(accionesPermitidas(a, escolar("EN_IMPRENTA")), ["LISTO", "ENTREGADO"]);
      assert.deepEqual(accionesPermitidas(a, escolar("PARA_ENTREGAR")), ["ENTREGADO"]);
      assert.deepEqual(accionesPermitidas(a, escolar("REVISAR_DISENO")), []);
      assert.deepEqual(accionesPermitidas(a, escolar("ENTREGADO")), []);
    }
  });
  it("laboratorio sólo marca listo", () => {
    assert.deepEqual(accionesPermitidas("LAB", escolar("PARA_IMPRIMIR")), ["LISTO"]);
    assert.deepEqual(accionesPermitidas("LAB", escolar("EN_IMPRENTA")), ["LISTO"]);
    assert.deepEqual(accionesPermitidas("LAB", escolar("PARA_ENTREGAR")), []);
  });
  it("escuela entrega sólo en PARA_ENTREGAR", () => {
    assert.deepEqual(accionesPermitidas("ESCUELA", escolar("PARA_ENTREGAR")), ["ENTREGADO"]);
    assert.deepEqual(accionesPermitidas("ESCUELA", escolar("EN_IMPRENTA")), []);
  });
  it("cliente recibe sólo en PARA_ENTREGAR", () => {
    assert.deepEqual(accionesPermitidas("CLIENTE", escolar("PARA_ENTREGAR", "ESCOLAR_CANJE")), ["RECIBIDO"]);
    assert.deepEqual(accionesPermitidas("CLIENTE", escolar("PARA_IMPRIMIR")), []);
  });
  it("anónimo nunca puede nada", () => {
    for (const p of ["REVISAR_DISENO", "PARA_IMPRIMIR", "EN_IMPRENTA", "PARA_ENTREGAR", "ENTREGADO"]) {
      assert.deepEqual(accionesPermitidas("ANONIMO", escolar(p)), []);
    }
  });
});

describe("veFotos / veDisenos", () => {
  it("fotos: todos menos el anónimo", () => {
    for (const a of ACTORES) assert.equal(veFotos(a), a !== "ANONIMO");
  });
  it("diseños: sólo admin y fotógrafo", () => {
    for (const a of ACTORES) assert.equal(veDisenos(a), a === "ADMIN" || a === "FOTOGRAFO");
  });
});

describe("efectoDeAbrir", () => {
  const nada = { registrarEnEscuela: false, moverAParaEntregar: false };
  it("escuela registra, y mueve sólo desde PARA_IMPRIMIR o EN_IMPRENTA", () => {
    assert.deepEqual(efectoDeAbrir("ESCUELA", escolar("REVISAR_DISENO")), { registrarEnEscuela: true, moverAParaEntregar: false });
    assert.deepEqual(efectoDeAbrir("ESCUELA", escolar("PARA_IMPRIMIR")), { registrarEnEscuela: true, moverAParaEntregar: true });
    assert.deepEqual(efectoDeAbrir("ESCUELA", escolar("EN_IMPRENTA")), { registrarEnEscuela: true, moverAParaEntregar: true });
    assert.deepEqual(efectoDeAbrir("ESCUELA", escolar("PARA_ENTREGAR")), { registrarEnEscuela: true, moverAParaEntregar: false });
  });
  it("no registra si ya está entregado o cancelado", () => {
    assert.deepEqual(efectoDeAbrir("ESCUELA", { ...escolar("ENTREGADO"), paso: "ENTREGADO" }), nada);
    assert.deepEqual(efectoDeAbrir("ESCUELA", { ...escolar("EN_IMPRENTA"), paso: "CANCELADO" }), nada);
    assert.deepEqual(efectoDeAbrir("ESCUELA", { ...escolar("EN_IMPRENTA"), paso: "ENTREGADO" }), nada);
    assert.deepEqual(efectoDeAbrir("ESCUELA", { ...escolar("PARA_ENTREGAR"), paso: "ENTREGADO" }), { registrarEnEscuela: false, moverAParaEntregar: false });
  });
  it("otros actores y pedidos comunes no tienen efecto", () => {
    assert.deepEqual(efectoDeAbrir("FOTOGRAFO", escolar("EN_IMPRENTA")), nada);
    assert.deepEqual(efectoDeAbrir("CLIENTE", escolar("EN_IMPRENTA")), nada);
    assert.deepEqual(efectoDeAbrir("ESCUELA", comun("CREATED", false)), nada);
  });
});

describe("nombreAbreviado", () => {
  it("primer nombre e inicial de la última palabra", () => {
    assert.equal(nombreAbreviado("Juan Pérez"), "Juan P.");
    assert.equal(nombreAbreviado("María José Gómez"), "María G.");
    assert.equal(nombreAbreviado("  Juan   Pérez  "), "Juan P.");
  });
  it("una sola palabra queda igual; vacío da «—»", () => {
    assert.equal(nombreAbreviado("Juan"), "Juan");
    assert.equal(nombreAbreviado(""), "—");
    assert.equal(nombreAbreviado("   "), "—");
  });
  it("nunca devuelve un correo: con «@» da «Cliente»", () => {
    for (const n of ["juan@x.com", "Juan juan.perez@x.com", "maria@gmail.com Gómez", "  a@b  "]) {
      const r = nombreAbreviado(n);
      assert.equal(r.includes("@"), false, n);
      assert.equal(r, "Cliente");
    }
  });
});

describe("nombreDeRespaldoDelAlumno", () => {
  it("deja el nombre y descarta correos, teléfonos y vacíos", () => {
    assert.equal(nombreDeRespaldoDelAlumno("Ana Pérez"), "Ana Pérez");
    assert.equal(nombreDeRespaldoDelAlumno("ana@x.com"), "");
    assert.equal(nombreDeRespaldoDelAlumno("+54 9 341 555 1234"), "");
    assert.equal(nombreDeRespaldoDelAlumno("  "), "");
    assert.equal(nombreDeRespaldoDelAlumno(null), "");
  });
});

describe("actor EQUIPO (celular vinculado del estudio)", () => {
  const comun = (statusComun: string): Reglas => ({
    tipo: "COMUN", paso: "PREPARACION", pasoEscolar: null, retiraCliente: false, statusComun,
  });
  const escolar = (pasoEscolar: string): Reglas => ({
    tipo: "ESCOLAR_TIENDA", paso: "PREPARACION", pasoEscolar, retiraCliente: false, statusComun: null,
  });
  it("celular del dueño sin sesión es EQUIPO", () => {
    assert.equal(actorDelQr(datos({ sesion: null, duenoId: 7, equipo: { fotografoId: 7 } })), "EQUIPO");
  });
  it("celular de otro fotógrafo es anónimo", () => {
    assert.equal(actorDelQr(datos({ sesion: null, duenoId: 7, equipo: { fotografoId: 8 } })), "ANONIMO");
  });
  it("la sesión del dueño gana al celular", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(7), duenoId: 7, equipo: { fotografoId: 7 } })), "FOTOGRAFO");
  });
  it("EQUIPO gana a CLIENTE", () => {
    assert.equal(actorDelQr(datos({ sesion: sesion(20), duenoId: 7, equipo: { fotografoId: 7 } })), "EQUIPO");
  });
  it("acciones EQUIPO en pedido común: sólo LISTO", () => {
    assert.deepEqual(accionesPermitidas("EQUIPO", comun("READY")), ["LISTO"]);
    assert.deepEqual(accionesPermitidas("EQUIPO", comun("READY_TO_PICKUP")), []);
  });
  it("acciones EQUIPO en pedido escolar: sólo LISTO", () => {
    assert.deepEqual(accionesPermitidas("EQUIPO", escolar("PARA_IMPRIMIR")), ["LISTO"]);
    assert.deepEqual(accionesPermitidas("EQUIPO", escolar("PARA_ENTREGAR")), []);
  });
  it("EQUIPO ve diseños y fotos", () => {
    assert.equal(veDisenos("EQUIPO"), true);
    assert.equal(veFotos("EQUIPO"), true);
  });
});

describe("puedeVerDiseno", () => {
  it("ADMIN, FOTOGRAFO y EQUIPO ven un diseño que va en el pedido", () => {
    for (const a of ["ADMIN", "FOTOGRAFO", "EQUIPO"] as Actor[]) assert.equal(puedeVerDiseno(a, [5, 9], 9), true);
  });
  it("un diseño ajeno al pedido no se ve", () => {
    for (const a of ["ADMIN", "FOTOGRAFO", "EQUIPO"] as Actor[]) assert.equal(puedeVerDiseno(a, [5, 9], 6), false);
  });
  it("LAB, ESCUELA, CLIENTE y ANONIMO no ven diseños", () => {
    for (const a of ["LAB", "ESCUELA", "CLIENTE", "ANONIMO"] as Actor[]) assert.equal(puedeVerDiseno(a, [5], 5), false);
  });
});
