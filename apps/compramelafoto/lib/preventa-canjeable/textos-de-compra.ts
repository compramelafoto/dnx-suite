/**
 * Textos de la pantalla de compra de packs (`PreventaPage`). Puro, para poder probarlo.
 *
 * La misma pantalla vende en dos momentos:
 * - antes de subir las fotos (preventa): la familia reserva y elige cuando estén listas;
 * - después (packs POST_UPLOAD, como una carpeta que se vende cuando las familias ven las
 *   fotos): las fotos ya están en el álbum, así que hablar de «reservar» o de «la sesión»
 *   confunde.
 */

export type PasoDeCompra = { title: string; text: string };

export type TextosDeCompra = {
  etiqueta: string;
  bajada: string;
  botonComprar: string;
  sinPortada: string;
  pasos: PasoDeCompra[];
  extrasAparte: string;
  cuandoSeElige: string;
  seccionEscolar: string;
  datosEscolares: string;
};

const PASOS_PREVENTA: PasoDeCompra[] = [
  { title: "Comprás el pack ahora", text: "Reservás tu lugar con precio de preventa." },
  { title: "Se hace la sesión", text: "Las fotos se producen como siempre." },
  { title: "Te avisamos", text: "Cuando el álbum esté listo para elegir fotos." },
  { title: "Elegís tus fotos", text: "Marcás las que querés dentro de lo incluido." },
  { title: "Recibís todo", text: "Digitales por email; impresiones según lo acordado." },
];

const PASOS_CON_FOTOS: PasoDeCompra[] = [
  { title: "Comprás el pack", text: "Pagás online, de forma segura." },
  { title: "Te llega el link", text: "Te mandamos por email el acceso a tu pack." },
  { title: "Se eligen las fotos", text: "Las fotos ya están en el álbum: se eligen dentro de lo incluido." },
  { title: "Recibís todo", text: "Digitales por email; impresiones según lo acordado." },
];

export function textosDeCompra(params: { fotosPublicadas: boolean; cantidadDePacks: number }): TextosDeCompra {
  const { fotosPublicadas, cantidadDePacks } = params;
  if (fotosPublicadas) {
    return {
      etiqueta: "Packs",
      bajada:
        cantidadDePacks > 1
          ? `Las fotos ya están en el álbum. Hay ${cantidadDePacks} opciones para elegir.`
          : "Las fotos ya están en el álbum. Comprá tu pack y armamos tu pedido con ellas.",
      botonComprar: "Comprar pack",
      sinPortada: "Pack",
      pasos: PASOS_CON_FOTOS,
      extrasAparte: "Es aparte del precio del pack.",
      cuandoSeElige: "Las fotos ya están en el álbum: después de pagar se eligen las de tu pack.",
      seccionEscolar: "Compra escolar",
      datosEscolares: "Datos del alumno",
    };
  }
  return {
    etiqueta: "Preventa",
    bajada:
      cantidadDePacks > 1
        ? `Hay ${cantidadDePacks} opciones para elegir. Reservá la tuya ahora y elegí tus fotos cuando estén listas.`
        : "Reservá tu pack ahora y elegí tus fotos cuando estén listas.",
    botonComprar: "Comprar preventa",
    sinPortada: "Pack de preventa",
    pasos: PASOS_PREVENTA,
    extrasAparte: "Es aparte del precio de la preventa.",
    cuandoSeElige: "Elegís tus fotos cuando el álbum esté listo.",
    seccionEscolar: "Preventa escolar",
    datosEscolares: "Datos para preventa escolar",
  };
}
