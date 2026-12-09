/**
 * Qué ve el gestor en el panel de accesos de una entrega, y qué se le dice a la organización por
 * WhatsApp. Módulo PURO.
 *
 * **Lo que el gestor ve y el voluntario no.** La lista de accesos lleva nombre, correo, teléfono y
 * cuándo entró la organización: son datos de contacto de un tercero, así que los ve quien
 * coordina y nadie más. Al voluntario la lista le vuelve vacía —no «escondida con CSS»— y tampoco
 * recibe los avisos de configuración: que un álbum esté mal armado en SmugMug no es asunto suyo y
 * no puede arreglarlo.
 *
 * **Cuando no se puede dar acceso, se dice por qué.** Un botón que no está y no explica nada
 * manda a la persona a buscar el motivo en otra pantalla. Pero sólo al gestor: al voluntario no se
 * le explica un permiso que no tiene.
 */
import { permisosDeGaleria, type EstadoEntrega, type PublicoDeGaleria } from "./galeria-permisos";

export type AccesoParaPanel = {
  id: string;
  nombre: string;
  email: string | null;
  phone: string | null;
  anuladoEn: Date | null;
  primeraVez: Date | null;
  ultimaVez: Date | null;
  descargas: number;
};

export type VistaDelPanel = {
  puedeDarAcceso: boolean;
  /** Por qué no, en español, y sólo para quien podría llegar a poder. */
  porQueNo: string | null;
  accesos: AccesoParaPanel[];
  /** Lo que el gestor tiene que saber de la configuración del álbum. Null si no hay nada. */
  aviso: string | null;
};

export function vistaDelPanel(input: {
  estado: EstadoEntrega;
  publico: PublicoDeGaleria;
  accesos: AccesoParaPanel[];
  /** Si la entrega ya tiene su álbum de SmugMug. */
  emparejada?: boolean;
  albumPermiteDescargas?: boolean;
}): VistaDelPanel {
  const permisos = permisosDeGaleria({
    publico: input.publico,
    estado: input.estado,
    albumPermiteDescargas: input.albumPermiteDescargas ?? true,
  });

  // Quien no administra la galería no ve ni la lista ni los motivos.
  if (!permisos.administrar) {
    return { puedeDarAcceso: false, porQueNo: null, accesos: [], aviso: null };
  }

  const avisos: string[] = [];
  if (input.emparejada === false) {
    avisos.push(
      "Esta entrega todavía no está emparejada con su álbum de SmugMug, así que la organización no vería ninguna foto. Empareja el álbum antes de mandarle el enlace.",
    );
  }
  if (input.albumPermiteDescargas === false) {
    avisos.push(
      "El álbum tiene las descargas apagadas en SmugMug, así que el botón «descargar todas» no le va a aparecer a la organización. La foto suelta se baja igual. Si querés ofrecer la descarga completa, hay que encenderla en SmugMug: FOTOFFICE no la cambia por su cuenta.",
    );
  }

  return {
    puedeDarAcceso: permisos.darAccesoAOng,
    porQueNo: permisos.darAccesoAOng
      ? null
      : "Todavía no se puede dar el acceso: la entrega no está aprobada. Aprobala y después mandale el enlace a la organización.",
    accesos: input.accesos,
    aviso: avisos.length > 0 ? avisos.join(" ") : null,
  };
}

/** El texto que el gestor manda por WhatsApp con el enlace. */
export function textoWhatsappDeEntrega(d: {
  nombre: string;
  evento: string;
  institucion: string | null;
  url: string;
}): string {
  const primero = d.nombre.trim().split(/\s+/)[0] ?? "";
  const saludo = primero ? `Hola ${primero}!` : "Hola!";
  const de = d.institucion ? ` de ${d.institucion}` : "";
  return `${saludo} Ya están las fotos de "${d.evento}"${de}. Las podés ver y descargar acá: ${d.url}\nEl enlace es para tu organización: no lo compartas.`;
}
