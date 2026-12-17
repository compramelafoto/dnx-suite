import { describe, expect, it } from "vitest";
import {
  armarContenidoVersion,
  claveMaterialBiblioteca,
  claveMaterialPlan,
  esMaterialListo,
  generarTokenEnlace,
  leerTpModelo,
  numerarClases,
  proximaClase,
  validarArchivoMaterial,
  validarUrl,
  type PlanParaPublicar,
} from "./planificacion";

describe("numerarClases", () => {
  it("numera de corrido siguiendo el orden de las unidades y luego el de las clases", () => {
    const unidades = [
      { id: "u2", orden: 2 },
      { id: "u1", orden: 1 },
    ];
    const clases = [
      { id: "c2b", unidadId: "u2", orden: 2 },
      { id: "c1b", unidadId: "u1", orden: 2 },
      { id: "c2a", unidadId: "u2", orden: 1 },
      { id: "c1a", unidadId: "u1", orden: 1 },
    ];
    const r = numerarClases(unidades, clases);
    expect(r.map((c) => [c.id, c.numero])).toEqual([
      ["c1a", 1],
      ["c1b", 2],
      ["c2a", 3],
      ["c2b", 4],
    ]);
  });
});

describe("proximaClase", () => {
  const clases = [
    { id: "c1", numero: 1 },
    { id: "c2", numero: 2 },
    { id: "c3", numero: 3 },
  ];
  it("devuelve la primera clase que no está completa ni salteada", () => {
    expect(proximaClase(clases, [{ planClaseId: "c1", estado: "COMPLETA" }, { planClaseId: "c2", estado: "PARCIAL" }])?.id).toBe("c2");
  });
  it("salta las salteadas", () => {
    expect(proximaClase(clases, [{ planClaseId: "c1", estado: "COMPLETA" }, { planClaseId: "c2", estado: "SALTEADA" }])?.id).toBe("c3");
  });
  it("devuelve null si todas están completas", () => {
    expect(proximaClase(clases, clases.map((c) => ({ planClaseId: c.id, estado: "COMPLETA" as const })))).toBeNull();
  });
  it("ignora los avances sin clase del plan", () => {
    expect(proximaClase(clases, [{ planClaseId: null, estado: "COMPLETA" }])?.id).toBe("c1");
  });
});

describe("validarArchivoMaterial", () => {
  it("acepta un PDF de hasta 20 MB", () => {
    expect(validarArchivoMaterial("application/pdf", 20_971_520)).toBeNull();
    expect(validarArchivoMaterial("application/pdf", 20_971_521)).toEqual(expect.any(String));
  });
  it("limita las imágenes a 8 MB", () => {
    expect(validarArchivoMaterial("image/png", 8_388_608)).toBeNull();
    expect(validarArchivoMaterial("image/png", 8_388_609)).toEqual(expect.any(String));
  });
  it("rechaza otros tipos y tamaños vacíos", () => {
    expect(validarArchivoMaterial("text/plain", 10)).toEqual(expect.any(String));
    expect(validarArchivoMaterial("application/pdf", 0)).toEqual(expect.any(String));
  });
});

describe("claves de materiales", () => {
  it("arma la clave dentro del plan", () => {
    expect(claveMaterialPlan("p1", "m1", "image/jpeg")).toBe("registro-docente/plan/p1/m1.jpg");
  });
  it("arma la clave dentro de la biblioteca", () => {
    expect(claveMaterialBiblioteca("v1", 3, "application/pdf")).toBe("registro-docente/biblioteca/v1/3.pdf");
  });
});

describe("leerTpModelo", () => {
  const tp = (pesos: number[]) => ({ titulo: "TP", consignas: pesos.map((peso, i) => ({ texto: `Consigna ${i + 1}`, peso })) });
  it("acepta pesos enteros que suman 100", () => {
    expect(leerTpModelo(tp([40, 30, 30]))?.consignas).toHaveLength(3);
  });
  it("rechaza pesos que no suman 100", () => {
    expect(leerTpModelo(tp([40, 30]))).toBeNull();
  });
  it("rechaza pesos no enteros", () => {
    expect(leerTpModelo(tp([50.5, 49.5]))).toBeNull();
  });
  it("rechaza 0 u 11 consignas", () => {
    expect(leerTpModelo(tp([]))).toBeNull();
    expect(leerTpModelo(tp([9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 10]))).toBeNull();
  });
  it("rechaza texto vacío y formas inválidas", () => {
    expect(leerTpModelo({ titulo: "TP", consignas: [{ texto: "  ", peso: 100 }] })).toBeNull();
    expect(leerTpModelo(null)).toBeNull();
    expect(leerTpModelo("x")).toBeNull();
  });
  it("acepta 10 consignas", () => {
    expect(leerTpModelo(tp([10, 10, 10, 10, 10, 10, 10, 10, 10, 10]))?.consignas).toHaveLength(10);
  });
});

describe("validarUrl", () => {
  it("sólo acepta http y https", () => {
    expect(validarUrl("https://a.com")).toBe(true);
    expect(validarUrl("http://a.com/x")).toBe(true);
    expect(validarUrl("javascript:alert(1)")).toBe(false);
    expect(validarUrl("ftp://x")).toBe(false);
    expect(validarUrl("no es una url")).toBe(false);
  });
});

describe("armarContenidoVersion", () => {
  const plan: PlanParaPublicar = {
    unidades: [
      { id: "u2", orden: 2, titulo: "Segunda", descripcion: null },
      { id: "u1", orden: 1, titulo: "Primera", descripcion: "Intro" },
    ],
    clases: [
      { id: "c-u2", unidadId: "u2", orden: 1, titulo: "De la segunda", temas: "", tarea: null, paraTraer: null, tpModelo: null, notasPrivadas: null, materiales: [] },
      {
        id: "c-u1",
        unidadId: "u1",
        orden: 1,
        titulo: "De la primera",
        temas: "Luz",
        tarea: "Leer",
        paraTraer: "Cartulina y tijera",
        tpModelo: { titulo: "TP", consignas: [{ texto: "Hacer", peso: 100 }] },
        notasPrivadas: "SECRETO",
        materiales: [
          { id: "m2", orden: 2, tipo: "ARCHIVO", titulo: "Sin confirmar", clave: "registro-docente/plan/p/m2.pdf", nombreArchivo: "guia.pdf", mime: "application/pdf", tamano: 100, url: null, referencia: null },
          { id: "m1", orden: 1, tipo: "ARCHIVO", titulo: "Confirmado", clave: "registro-docente/plan/p/m1.pdf", nombreArchivo: "lectura.pdf", mime: "application/pdf", tamano: 200, url: null, referencia: null },
          { id: "m3", orden: 3, tipo: "ENLACE", titulo: "Video", clave: null, nombreArchivo: null, mime: null, tamano: null, url: "https://a.com", referencia: null },
        ],
      },
    ],
  };
  const at = new Date("2027-03-01T10:00:00.000Z");
  const r = armarContenidoVersion(plan, new Map([["m1", "registro-docente/biblioteca/v/1.pdf"]]), { userId: 7, at });

  it("incluye paraTraer y nunca notasPrivadas", () => {
    expect(r.unidades[0].clases[0].paraTraer).toBe("Cartulina y tijera");
    expect(r.unidades[1].clases[0].paraTraer).toBeNull();
    expect(JSON.stringify(r)).not.toContain("SECRETO");
    expect(JSON.stringify(r)).not.toContain("notasPrivadas");
  });
  it("ordena unidades y clases", () => {
    expect(r.unidades.map((u) => u.titulo)).toEqual(["Primera", "Segunda"]);
    expect(r.unidades[0].clases[0].titulo).toBe("De la primera");
  });
  it("copia el archivo confirmado con la clave destino y quién lo confirmó", () => {
    const m = r.unidades[0].clases[0].materiales;
    expect(m[0]).toEqual({
      tipo: "ARCHIVO",
      titulo: "Confirmado",
      clave: "registro-docente/biblioteca/v/1.pdf",
      nombreArchivo: "lectura.pdf",
      mime: "application/pdf",
      tamano: 200,
      confirmadoPorUserId: 7,
      confirmadoAt: at.toISOString(),
    });
  });
  it("pasa a referencia el archivo no confirmado y conserva los enlaces", () => {
    const m = r.unidades[0].clases[0].materiales;
    expect(m[1]).toEqual({ tipo: "REFERENCIA", titulo: "Sin confirmar", referencia: "guia.pdf" });
    expect(m[2]).toEqual({ tipo: "ENLACE", titulo: "Video", url: "https://a.com" });
  });
  it("nunca incluye las notas privadas", () => {
    expect(JSON.stringify(r)).not.toContain("SECRETO");
  });
});

describe("generarTokenEnlace", () => {
  it("devuelve 24 caracteres seguros para una URL y distintos cada vez", () => {
    const a = generarTokenEnlace();
    expect(a).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(generarTokenEnlace()).not.toBe(a);
  });
});

describe("esMaterialListo", () => {
  it("un ARCHIVO está listo sólo con clave y tamaño confirmado; enlaces y referencias siempre", () => {
    expect(esMaterialListo({ tipo: "ARCHIVO", clave: "registro-docente/plan/p/m.pdf", tamano: null })).toBe(false);
    expect(esMaterialListo({ tipo: "ARCHIVO", clave: null, tamano: 10 })).toBe(false);
    expect(esMaterialListo({ tipo: "ARCHIVO", clave: "registro-docente/plan/p/m.pdf", tamano: 10 })).toBe(true);
    expect(esMaterialListo({ tipo: "ENLACE", clave: null, tamano: null })).toBe(true);
    expect(esMaterialListo({ tipo: "REFERENCIA", clave: null, tamano: null })).toBe(true);
  });
});
