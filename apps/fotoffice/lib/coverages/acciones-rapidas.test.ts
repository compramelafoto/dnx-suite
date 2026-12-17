import { describe, expect, it } from "vitest";
import { accionesRapidas, type PedidoParaAcciones } from "./acciones-rapidas";

/** Un pedido sin nada: ninguna acción tiene a dónde ir. */
const VACIO: PedidoParaAcciones = {
  onSitePhone: null,
  contactPhone: null,
  clientPhone: null,
  latitude: null,
  longitude: null,
  coverages: [],
};

const claves = (p: PedidoParaAcciones) => accionesRapidas(p).map((a) => a.clave);

describe("accionesRapidas", () => {
  it("no ofrece nada cuando el pedido no tiene teléfono, ni punto, ni cobertura", () => {
    expect(accionesRapidas(VACIO)).toEqual([]);
  });

  describe("la galería", () => {
    it("aparece cuando la entrega ya tiene su álbum, y lleva a la galería de esa cobertura", () => {
      const acciones = accionesRapidas({
        ...VACIO,
        coverages: [
          { id: "cob1", deliverables: [{ kind: "GALERIA", externalAlbumKey: "AbCdEf", url: null }] },
        ],
      });
      const galeria = acciones.find((a) => a.clave === "galeria");
      expect(galeria?.href).toBe("/coberturas/c/cob1#galeria");
    });

    it("aparece sin álbum emparejado si quedó guardado un enlace que abre", () => {
      // Son 307 de las 476 galerías de Foto Positiva: nunca se emparejaron con SmugMug, pero su
      // enlace de Google Fotos abre perfecto. Esconderlas por no estar emparejadas dejaba fuera
      // a la mayoría de las galerías que la institución tiene.
      const acciones = accionesRapidas({
        ...VACIO,
        coverages: [
          {
            id: "cob1",
            deliverables: [
              {
                kind: "GALERIA",
                externalAlbumKey: null,
                url: "https://photos.app.goo.gl/MVLmeLtJGaQWXwqA2",
              },
            ],
          },
        ],
      });
      const galeria = acciones.find((a) => a.clave === "galeria");
      expect(galeria?.href).toBe("https://photos.app.goo.gl/MVLmeLtJGaQWXwqA2");
      // Es otro sitio: se abre en otra pestaña y la etiqueta lo dice, para que nadie crea que
      // se quedó adentro de FOTOFFICE.
      expect(galeria?.externo).toBe(true);
      expect(galeria?.etiqueta).toBe("Ver la galería guardada");
    });

    it("NO aparece cuando el enlace guardado apunta a la cuenta de SmugMug dada de baja", () => {
      // 30 entregas apuntan a `andrespreumayr.smugmug.com`, que ya no existe. Ofrecerlas lleva a
      // la pantalla de error de otro sitio: el viaje en falso que hay que evitar.
      expect(
        claves({
          ...VACIO,
          coverages: [
            {
              id: "cob1",
              deliverables: [
                {
                  kind: "GALERIA",
                  externalAlbumKey: null,
                  url: "https://andrespreumayr.smugmug.com/FotoPositiva-entregas/BAR-jul15/",
                },
              ],
            },
          ],
        }),
      ).not.toContain("galeria");
    });

    it("NO aparece cuando no hay álbum ni enlace", () => {
      expect(
        claves({
          ...VACIO,
          coverages: [{ id: "cob1", deliverables: [{ kind: "GALERIA", externalAlbumKey: null, url: null }] }],
        }),
      ).not.toContain("galeria");
    });

    it("la galería emparejada le gana al enlace guardado, aunque venga después", () => {
      // La emparejada se ve adentro de FOTOFFICE, sin mandar a nadie a otro sitio ni pedirle
      // una cuenta: si hay una, es la que conviene ofrecer.
      const acciones = accionesRapidas({
        ...VACIO,
        coverages: [
          {
            id: "manana",
            deliverables: [
              { kind: "GALERIA", externalAlbumKey: null, url: "https://photos.app.goo.gl/abc" },
            ],
          },
          { id: "tarde", deliverables: [{ kind: "GALERIA", externalAlbumKey: "AbCdEf", url: null }] },
        ],
      });
      expect(acciones.find((a) => a.clave === "galeria")?.href).toBe(
        "/coberturas/c/tarde#galeria",
      );
    });

    it("NO aparece cuando la entrega emparejada no es una galería", () => {
      expect(
        claves({
          ...VACIO,
          coverages: [{ id: "cob1", deliverables: [{ kind: "VIDEO", externalAlbumKey: "AbCdEf", url: null }] }],
        }),
      ).not.toContain("galeria");
    });

    it("elige la primera cobertura que tenga galería, no la primera cobertura", () => {
      // Una jornada de dos turnos son dos coberturas del mismo pedido, y puede que sólo la
      // segunda haya entregado.
      const acciones = accionesRapidas({
        ...VACIO,
        coverages: [
          { id: "manana", deliverables: [] },
          { id: "tarde", deliverables: [{ kind: "GALERIA", externalAlbumKey: "AbCdEf", url: null }] },
        ],
      });
      expect(acciones.find((a) => a.clave === "galeria")?.href).toBe(
        "/coberturas/c/tarde#galeria",
      );
    });
  });

  describe("el teléfono", () => {
    it("usa el de quien recibe ese día antes que ningún otro", () => {
      const acciones = accionesRapidas({
        ...VACIO,
        onSitePhone: "341 555-0001",
        contactPhone: "341 555-0002",
        clientPhone: "341 555-0003",
      });
      expect(acciones.find((a) => a.clave === "llamar")?.href).toBe("tel:3415550001");
    });

    it("cae al del contacto del pedido, y después al del padrón", () => {
      expect(
        accionesRapidas({ ...VACIO, contactPhone: "341 555-0002", clientPhone: "341 555-0003" })
          .find((a) => a.clave === "llamar")?.href,
      ).toBe("tel:3415550002");
      expect(
        accionesRapidas({ ...VACIO, clientPhone: "341 555-0003" })
          .find((a) => a.clave === "llamar")?.href,
      ).toBe("tel:3415550003");
    });

    it("no ofrece llamar cuando lo que hay escrito no tiene ningún número", () => {
      // Pasa: alguien escribe «el de siempre» en la celda del teléfono.
      expect(claves({ ...VACIO, onSitePhone: "el de siempre" })).not.toContain("llamar");
    });

    it("ofrece WhatsApp sólo cuando el número sirve para WhatsApp", () => {
      expect(claves({ ...VACIO, onSitePhone: "341 555-0001" })).toContain("whatsapp");
      // Un fijo de cuatro dígitos no es un móvil: `waIdDe` no lo arma.
      expect(claves({ ...VACIO, onSitePhone: "4567" })).not.toContain("whatsapp");
    });

    it("el WhatsApp se abre en otra pestaña y el teléfono no", () => {
      const acciones = accionesRapidas({ ...VACIO, onSitePhone: "341 555-0001" });
      expect(acciones.find((a) => a.clave === "whatsapp")?.externo).toBe(true);
      expect(acciones.find((a) => a.clave === "llamar")?.externo).toBeFalsy();
    });
  });

  describe("el mapa", () => {
    it("aparece sólo con el punto confirmado, no con la dirección escrita", () => {
      expect(claves({ ...VACIO, latitude: -32.95, longitude: -60.64 })).toContain("mapa");
      expect(claves({ ...VACIO, latitude: -32.95, longitude: null })).not.toContain("mapa");
      expect(claves({ ...VACIO, latitude: null, longitude: -60.64 })).not.toContain("mapa");
    });

    it("acepta el cero, que es una coordenada como cualquier otra", () => {
      // `if (!latitude)` descartaría el ecuador y el meridiano de Greenwich. Acá no hay eventos,
      // pero una comparación que miente en un caso miente.
      expect(claves({ ...VACIO, latitude: 0, longitude: 0 })).toContain("mapa");
    });
  });

  describe("ir a la cobertura", () => {
    it("aparece con la primera cobertura del pedido", () => {
      const acciones = accionesRapidas({
        ...VACIO,
        coverages: [{ id: "cob1", deliverables: [] }, { id: "cob2", deliverables: [] }],
      });
      expect(acciones.find((a) => a.clave === "cobertura")?.href).toBe("/coberturas/c/cob1");
    });

    it("no aparece si el pedido todavía no generó ninguna", () => {
      expect(claves(VACIO)).not.toContain("cobertura");
    });
  });

  it("mantiene siempre el mismo orden, para que el ícono no se mueva de fila en fila", () => {
    // Si el orden dependiera de qué datos tiene cada pedido, el mismo ícono caería en una
    // posición distinta en cada renglón y habría que leerlos uno por uno.
    expect(
      claves({
        onSitePhone: "341 555-0001",
        contactPhone: null,
        clientPhone: null,
        latitude: -32.95,
        longitude: -60.64,
        coverages: [{ id: "cob1", deliverables: [{ kind: "GALERIA", externalAlbumKey: "Ab", url: null }] }],
      }),
    ).toEqual(["galeria", "llamar", "whatsapp", "mapa", "cobertura"]);
  });

  it("cada acción trae su etiqueta en español, que es lo que lee un lector de pantalla", () => {
    const acciones = accionesRapidas({
      onSitePhone: "341 555-0001",
      contactPhone: null,
      clientPhone: null,
      latitude: -32.95,
      longitude: -60.64,
      coverages: [{ id: "cob1", deliverables: [{ kind: "GALERIA", externalAlbumKey: "Ab", url: null }] }],
    });
    for (const a of acciones) {
      expect(a.etiqueta.trim()).not.toBe("");
    }
    expect(acciones.find((a) => a.clave === "llamar")?.etiqueta).toContain("341 555-0001");
  });
});
