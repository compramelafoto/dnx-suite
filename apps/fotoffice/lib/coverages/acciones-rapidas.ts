/**
 * Las acciones rápidas de una fila de la bandeja. Módulo PURO.
 *
 * La bandeja de una institución con historia es larga —Foto Positiva tiene 593 pedidos— y hasta
 * ahora para ver las fotos de un evento de 2019 había que entrar al pedido, de ahí a la
 * cobertura, y bajar hasta el panel de galería: tres clics y dos pantallas para mirar algo que
 * ya está entregado y cerrado. Estos cuatro íconos son los atajos a lo que se busca de verdad:
 * las fotos, el teléfono del día del evento, cómo llegar, y la cobertura.
 *
 * **Una acción que no tiene a dónde ir no se dibuja.** Es la misma regla que ya sigue la ficha
 * con los campos que la organización no completó, y acá importa más: con cuatro íconos fijos por
 * renglón, una bandeja de 593 pedidos muestra más de dos mil botones y la mayoría no lleva a
 * ninguna parte. Un botón que no hace nada enseña a no mirar los botones.
 *
 * **El orden es fijo.** Si dependiera de qué datos tiene cada pedido, el ícono de galería caería
 * en la primera posición en un renglón y en la tercera en el siguiente, y habría que leer cada
 * fila en vez de recorrer una columna.
 *
 * Es un módulo puro —no sabe de React ni de Prisma— porque la decisión de qué se ofrece y a
 * dónde lleva es justamente lo que conviene poder probar sin montar una pantalla.
 */
import { waIdDe } from "@/lib/bandeja/telefono";
import { enlaceDeMapa } from "@/lib/geocode/lugar";
import { estadoDelEnlaceGuardado } from "./galeria-enlace-guardado";

export type ClaveDeAccion = "galeria" | "llamar" | "whatsapp" | "mapa" | "cobertura";

export type AccionRapida = {
  clave: ClaveDeAccion;
  href: string;
  /** Lo que lee un lector de pantalla y lo que aparece al pasar el mouse. Siempre en español. */
  etiqueta: string;
  /** Se abre en otra pestaña (WhatsApp, el mapa). La navegación interna, no. */
  externo?: boolean;
};

export type EntregaParaAcciones = {
  kind: string;
  /** La clave del álbum de SmugMug. Nula mientras la entrega no esté emparejada. */
  externalAlbumKey: string | null;
  /**
   * El enlace que quedó guardado de cuando la galería vivía afuera (Google Fotos, SmugMug).
   * Obligatorio aposta: si quien consulta la base se olvida de traerlo, el error salta acá y no
   * se convierte en cientos de galerías que dejan de ofrecerse sin que nadie se entere.
   */
  url: string | null;
};

export type CoberturaParaAcciones = {
  id: string;
  deliverables: EntregaParaAcciones[];
};

export type PedidoParaAcciones = {
  /** El teléfono de quien recibe el día del evento. */
  onSitePhone: string | null;
  /** El de quien escribió el pedido. */
  contactPhone: string | null;
  /** El que tiene la organización en el padrón de clientes. */
  clientPhone: string | null;
  latitude: number | null;
  longitude: number | null;
  coverages: CoberturaParaAcciones[];
};

/**
 * El teléfono que conviene ofrecer, de los tres que puede haber.
 *
 * El de quien recibe ese día le gana a los otros dos: es el que se busca apurado en la puerta de
 * un lugar, y es el único que corresponde a esta fecha. El del contacto del pedido es de quien
 * lo gestionó, que puede no estar ese día; el del padrón puede tener dos años.
 *
 * Devuelve el texto tal como lo escribieron —para mostrarlo— y los dígitos para marcarlo. Si no
 * queda ningún dígito (alguien escribió «el de siempre») no hay teléfono: un enlace `tel:` vacío
 * abre el marcador en blanco, que es peor que no ofrecer nada.
 */
function telefonoDelPedido(p: PedidoParaAcciones): { texto: string; marcable: string } | null {
  for (const candidato of [p.onSitePhone, p.contactPhone, p.clientPhone]) {
    const texto = candidato?.trim();
    if (!texto) continue;
    const marcable = texto.replace(/[^+\d]/g, "");
    if (marcable.replace(/\D/g, "")) return { texto, marcable };
  }
  return null;
}

/** Dónde están las fotos de este pedido: adentro de FOTOFFICE, o en el sitio de siempre. */
type DondeEstaLaGaleria =
  | { donde: "adentro"; coberturaId: string }
  | { donde: "afuera"; url: string };

/**
 * La galería que conviene ofrecer, de todas las que pueda tener el pedido.
 *
 * **La emparejada gana aunque venga después.** Se ve adentro de FOTOFFICE, con las miniaturas en
 * la misma pantalla y sin pedirle una cuenta a nadie; el enlace guardado manda a otro sitio.
 * Cuando no hay ninguna emparejada se ofrece el primer enlace que todavía abra —de los 307 que
 * hay, casi todos son álbumes de Google Fotos que funcionan—, y los que apuntan a la cuenta de
 * SmugMug dada de baja no se ofrecen: ver `galeria-enlace-guardado.ts`.
 */
function galeriaDelPedido(p: PedidoParaAcciones): DondeEstaLaGaleria | null {
  const galerias = p.coverages.flatMap((c) =>
    c.deliverables
      .filter((d) => d.kind === "GALERIA")
      .map((d) => ({ coberturaId: c.id, entrega: d })),
  );

  const emparejada = galerias.find((g) => g.entrega.externalAlbumKey);
  if (emparejada) return { donde: "adentro", coberturaId: emparejada.coberturaId };

  for (const g of galerias) {
    const enlace = estadoDelEnlaceGuardado(g.entrega.url);
    if (enlace.estado === "SIRVE") return { donde: "afuera", url: enlace.url };
  }
  return null;
}

export function accionesRapidas(pedido: PedidoParaAcciones): AccionRapida[] {
  const acciones: AccionRapida[] = [];

  const galeria = galeriaDelPedido(pedido);
  if (galeria) {
    acciones.push(
      galeria.donde === "adentro"
        ? {
            clave: "galeria",
            // Al ancla, no al principio de la pantalla: lleva a las fotos, que es lo que se pidió.
            href: `/coberturas/c/${galeria.coberturaId}#galeria`,
            etiqueta: "Ver la galería",
          }
        : {
            clave: "galeria",
            href: galeria.url,
            // «guardada» avisa que es el álbum de antes, en otro sitio, y no la galería de
            // FOTOFFICE: lo que cambia es si hay que volver con el botón de atrás o cerrar una
            // pestaña.
            etiqueta: "Ver la galería guardada",
            externo: true,
          },
    );
  }

  const telefono = telefonoDelPedido(pedido);
  if (telefono) {
    acciones.push({
      clave: "llamar",
      href: `tel:${telefono.marcable}`,
      // El número entero en la etiqueta: quien no puede llamar desde la computadora igual lo
      // necesita leer, y así lo dice el globo al pasar el mouse sin tener que entrar al pedido.
      etiqueta: `Llamar al ${telefono.texto}`,
    });
    // `waIdDe` entiende los números argentinos escritos a mano y devuelve `null` cuando lo
    // escrito no es un móvil: un fijo no tiene WhatsApp y el botón no se ofrece.
    const wa = waIdDe(telefono.texto);
    if (wa) {
      acciones.push({
        clave: "whatsapp",
        href: `https://wa.me/${wa}`,
        etiqueta: `Enviar WhatsApp al ${telefono.texto}`,
        externo: true,
      });
    }
  }

  // `!= null` y no un `if (lat && lng)`: el cero es una coordenada válida, y una comparación
  // que miente en un caso es una comparación en la que no se puede confiar.
  if (pedido.latitude != null && pedido.longitude != null) {
    acciones.push({
      clave: "mapa",
      href: enlaceDeMapa(pedido.latitude, pedido.longitude),
      etiqueta: "Cómo llegar",
      externo: true,
    });
  }

  const primera = pedido.coverages[0];
  if (primera) {
    acciones.push({
      clave: "cobertura",
      href: `/coberturas/c/${primera.id}`,
      etiqueta: "Ir a la cobertura",
    });
  }

  return acciones;
}
