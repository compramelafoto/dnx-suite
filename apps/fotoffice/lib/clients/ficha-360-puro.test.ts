import { describe, expect, it } from "vitest";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import { avanceDeRecorrido } from "@/lib/proyectos/grupos-puro";
import {
  esperaDe,
  cuandoDeTrabajo,
  fechasProximas,
  frasesFalta,
  ordenarTrabajos,
  resumenDeInvitado,
  semaforoDe,
  textoTestimonio,
  type DatosAhora,
  type GaleriaInvitado,
  type TrabajoAhora,
} from "./ficha-360-puro";

const hoy = "2026-12-03";

function trabajo(p: Partial<TrabajoAhora>): TrabajoAhora {
  return {
    proyectoId: "p1",
    nombre: "XV Sofía",
    grupo: "EVENTOS",
    fase: "EDICION",
    faseTitulo: "Backup y edición",
    etapaNombre: "Editar",
    paso: 3,
    pasos: 6,
    entrega: null,
    evento: null,
    etapaVence: null,
    espera: null,
    semaforo: "VERDE",
    diasAtraso: 0,
    ...p,
  };
}

function invitado(p: Partial<GaleriaInvitado>): GaleriaInvitado {
  return { nombre: "Sofía", esTitular: true, primeraVisita: null, ultimaVisita: null, elegidas: 0, total: 80, min: null, max: null, entregada: false, cerrada: false, ...p };
}

function datos(p: Partial<DatosAhora>): DatosAhora {
  return { trabajos: [], suspendidos: 0, paraRevisar: 0, deuda: null, ultimoPago: null, galerias: [], proyectosConGaleria: [], cuestionariosPendientes: [], ...p };
}

describe("esperaDe", () => {
  it("Mostrador listo o con retiro en el local espera que lo retiren", () => {
    expect(esperaDe("MOSTRADOR", "LISTO", false)).toBe("RETIRAR");
    expect(esperaDe("MOSTRADOR", "EN_PROCESO", true)).toBe("RETIRAR");
  });
  it("una etapa que se retira en el local espera al cliente en cualquier grupo", () => {
    expect(esperaDe("EVENTOS", "PRODUCCION", true)).toBe("RETIRAR");
  });
  it("Eventos y Diseño en entrega esperan que lo entreguemos", () => {
    expect(esperaDe("EVENTOS", "ENTREGA", false)).toBe("ENTREGAR");
    expect(esperaDe("DISENO", "ENTREGADO", false)).toBe("ENTREGAR");
  });
  it("en el medio del trabajo no espera nada", () => {
    expect(esperaDe("EVENTOS", "EDICION", false)).toBeNull();
  });
});

describe("semaforoDe", () => {
  const base = { espera: null, etapaVence: null, fase: "EDICION", grupo: "EVENTOS" as const };
  it("rojo con la entrega vencida, con los días de atraso", () => {
    expect(semaforoDe({ ...base, entrega: "2026-11-28" }, hoy)).toEqual({ semaforo: "ROJO", diasAtraso: 5 });
  });
  it("rojo por la etapa vencida, contando desde la fecha más vieja", () => {
    expect(semaforoDe({ ...base, entrega: "2026-12-01", etapaVence: "2026-11-23" }, hoy)).toEqual({ semaforo: "ROJO", diasAtraso: 10 });
  });
  it("amarillo si vence en dos días, verde si falta más, blanco sin fechas", () => {
    expect(semaforoDe({ ...base, entrega: "2026-12-05" }, hoy).semaforo).toBe("AMARILLO");
    expect(semaforoDe({ ...base, entrega: "2026-12-20" }, hoy).semaforo).toBe("VERDE");
    expect(semaforoDe({ ...base, entrega: null }, hoy).semaforo).toBe("BLANCO");
  });
  it("lo que espera al cliente va en blanco aunque esté vencido", () => {
    expect(semaforoDe({ ...base, espera: "RETIRAR", entrega: "2026-11-01" }, hoy)).toEqual({ semaforo: "BLANCO", diasAtraso: 0 });
  });
});

describe("ordenarTrabajos", () => {
  it("rojos primero aunque su entrega sea posterior", () => {
    const verde = trabajo({ proyectoId: "v", semaforo: "VERDE", entrega: "2026-12-10" });
    const rojo = trabajo({ proyectoId: "r", semaforo: "ROJO", entrega: "2026-12-20" });
    const blanco = trabajo({ proyectoId: "b", semaforo: "BLANCO" });
    expect(ordenarTrabajos([blanco, verde, rojo]).map((t) => t.proyectoId)).toEqual(["r", "v", "b"]);
  });
  it("sin trabajos devuelve vacío", () => expect(ordenarTrabajos([])).toEqual([]));
});

describe("frasesFalta", () => {
  it("primero lo del cliente, como mucho 4 y el resto en «más»", () => {
    const d = datos({
      deuda: { aCobrar: 40000, vencido: 15000 },
      galerias: [
        {
          id: "g1",
          proyectoId: "p1",
          nombre: "XV Sofía",
          proyectoNombre: "XV Sofía",
          publicada: true,
          ajena: null,
          invitados: [invitado({}), invitado({ nombre: "Laura", esTitular: false }), invitado({ nombre: "Ana", esTitular: false })],
        },
      ],
      trabajos: [trabajo({ semaforo: "ROJO", diasAtraso: 3 })],
    });
    const r = frasesFalta(d, pesosPedido, hoy);
    expect(r.frases).toHaveLength(4);
    expect(r.frases.every((f) => f.quien === "cliente")).toBe(true);
    expect(r.frases[0]!.texto).toBe("elegir fotos de XV Sofía");
    expect(r.frases[1]!.texto).toBe("Laura tiene que elegir fotos de XV Sofía");
    expect(r.mas).toBe(1);
    expect(r.frases.map((f) => f.texto)).toContain(`pagar ${pesosPedido(15000)} vencido`);
  });
  it("sin permiso para ver la deuda no hay frase de pago", () => {
    const r = frasesFalta(datos({ deuda: null }), pesosPedido, hoy);
    expect(r.frases.some((f) => f.texto.startsWith("pagar"))).toBe(false);
  });
  it("lo nuestro: publicar, entregar y lo atrasado", () => {
    const r = frasesFalta(
      datos({
        trabajos: [
          trabajo({ proyectoId: "a", nombre: "Boda Ana", fase: "ELECCION", faseTitulo: "Galería y elección" }),
          trabajo({ proyectoId: "b", nombre: "Logo", grupo: "DISENO", fase: "ENTREGADO", espera: "ENTREGAR" }),
          trabajo({ proyectoId: "c", nombre: "XV Mica", semaforo: "ROJO", faseTitulo: "Backup y edición" }),
          trabajo({ proyectoId: "d", nombre: "Copias", grupo: "MOSTRADOR", fase: "LISTO", espera: "RETIRAR" }),
        ],
        cuestionariosPendientes: ["XV"],
      }),
      pesosPedido,
      hoy,
    );
    expect(r.frases).toEqual([
      { texto: "retirar Copias", quien: "cliente" },
      { texto: "responder el cuestionario XV", quien: "cliente" },
      { texto: "publicar la galería de Boda Ana", quien: "nosotros" },
      { texto: "entregar Logo", quien: "nosotros" },
    ]);
    expect(r.mas).toBe(1);
  });
  it("antes del evento no se pide publicar la galería", () => {
    const r = frasesFalta(datos({ trabajos: [trabajo({ nombre: "Fotolibro XV", fase: "ELECCION", evento: "2027-01-09" })] }), pesosPedido, hoy);
    expect(r.frases).toEqual([]);
  });
  it("«publicar la galería» se cruza por proyecto y no depende de ver las galerías", () => {
    const eleccion = trabajo({ proyectoId: "a", nombre: "Boda Ana", fase: "ELECCION" });
    expect(frasesFalta(datos({ trabajos: [eleccion], galerias: [], proyectosConGaleria: ["a"] }), pesosPedido, hoy).frases).toEqual([]);
    expect(frasesFalta(datos({ trabajos: [eleccion], proyectosConGaleria: null }), pesosPedido, hoy).frases).toEqual([]);
    const otro = trabajo({ proyectoId: "b", nombre: "Boda Ana", fase: "ELECCION" });
    expect(frasesFalta(datos({ trabajos: [otro], proyectosConGaleria: ["a"] }), pesosPedido, hoy).frases).toEqual([{ texto: "publicar la galería de Boda Ana", quien: "nosotros" }]);
  });
  it("cliente sin nada: sin frases", () => expect(frasesFalta(datos({}), pesosPedido, hoy)).toEqual({ frases: [], mas: 0 }));
});

describe("resumenDeInvitado", () => {
  it("sin fotos ni límites no dice «de 0»", () => {
    const t = resumenDeInvitado(invitado({ total: 0, ultimaVisita: "2026-12-02" }));
    expect(t).toContain("eligió 0");
    expect(t).not.toContain("de 0");
  });
  it("entregada termina en «enviada»; sin visitas, «todavía no entró»", () => {
    expect(resumenDeInvitado(invitado({ elegidas: 42, ultimaVisita: "2026-12-02", entregada: true }))).toBe("última visita 02/12 · eligió 42 de 80 · enviada");
    expect(resumenDeInvitado(invitado({}))).toBe("todavía no entró");
  });
});

describe("fechasProximas", () => {
  it("aniversario dentro de 60 días", () => {
    expect(fechasProximas([{ nombre: "boda", fecha: "2025-01-15" }], null, hoy)).toEqual([{ fecha: "2027-01-15", texto: "El 15/01 se cumplen 2 años de «boda»" }]);
  });
  it("lejos no entra; el cumpleaños sí", () => {
    expect(fechasProximas([{ nombre: "boda", fecha: "2025-02-02" }], null, hoy)).toEqual([]);
    expect(fechasProximas([], "1990-12-10", hoy)).toEqual([{ fecha: "2026-12-10", texto: "Cumpleaños el 10/12" }]);
  });
  it("un 29 de febrero cae el 28 en los años comunes", () => {
    expect(fechasProximas([{ nombre: "XV", fecha: "2024-02-29" }], null, "2027-02-01")).toEqual([{ fecha: "2027-02-28", texto: "El 28/02 se cumplen 3 años de «XV»" }]);
  });
  it("el mismo año del evento no es aniversario", () => {
    expect(fechasProximas([{ nombre: "XV", fecha: "2026-12-20" }], null, hoy)).toEqual([]);
  });
});

describe("textoTestimonio", () => {
  it("los tres estados", () => {
    expect(textoTestimonio({ tipo: "DEJO", estrellas: 5 })).toBe("Dejó testimonio ★★★★★");
    expect(textoTestimonio({ tipo: "INVITADO", enviada: "2026-11-20" })).toBe("Invitación enviada el 20/11, sin respuesta");
    expect(textoTestimonio({ tipo: "SIN_PEDIR" })).toBe("Sin pedir");
  });
});

describe("avanceDeRecorrido", () => {
  const etapas = [
    { id: "e1", name: "Tomar fotografías", color: "gris", order: 1, fase: "CAPTURA" },
    { id: "e2", name: "Editar", color: "gris", order: 2, fase: "EDICION" },
  ];
  it("paso, total y fase de la etapa actual", () => {
    expect(avanceDeRecorrido("EVENTOS", etapas, "e2", null, hoy)).toEqual({ paso: 2, pasos: 2, fase: "EDICION", etapa: { id: "e2", nombre: "Editar", retiraEnLocal: false } });
  });
  it("evento futuro en captura va a «Por hacer»", () => {
    expect(avanceDeRecorrido("EVENTOS", etapas, "e1", "2027-02-14", hoy).fase).toBe("POR_HACER");
  });
  it("etapa archivada o desconocida no rompe", () => {
    expect(avanceDeRecorrido("EVENTOS", etapas, "zz", null, hoy)).toEqual({ paso: null, pasos: 2, fase: "POR_HACER", etapa: null });
  });
});

describe("cuandoDeTrabajo", () => {
  const base = { semaforo: "VERDE" as const, diasAtraso: 0, evento: null as string | null, entrega: null as string | null };
  it("atrasado manda sobre todo", () => {
    expect(cuandoDeTrabajo({ ...base, grupo: "EVENTOS", semaforo: "ROJO", diasAtraso: 3, evento: "2026-12-20" }, hoy)).toBe("3 días atrasado");
  });
  it("en Eventos, la fecha futura del evento", () => {
    expect(cuandoDeTrabajo({ ...base, grupo: "EVENTOS", evento: "2026-12-20", entrega: "2027-01-10" }, hoy)).toBe("Evento 20/12");
  });
  it("en Mostrador nunca dice «Evento»: es la entrega", () => {
    expect(cuandoDeTrabajo({ ...base, grupo: "MOSTRADOR", evento: "2026-12-10", entrega: "2026-12-10" }, hoy)).toBe("entrega 10/12");
    expect(cuandoDeTrabajo({ ...base, grupo: "MOSTRADOR", evento: "2026-12-10" }, hoy)).toBe("entrega 10/12");
  });
  it("sin fechas, nada", () => {
    expect(cuandoDeTrabajo({ ...base, grupo: "DISENO" }, hoy)).toBeNull();
  });
});
