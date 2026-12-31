/**
 * Cuándo se crea y cuándo se borra el álbum de SmugMug de una cobertura. Módulo PURO: decide, no
 * hace. Quien hace es `album-del-evento-server.ts`.
 *
 * **Uno por evento, no uno por voluntario.** El álbum nace cuando el primer voluntario acepta, y
 * el segundo que acepta no crea nada: por eso la decisión mira si la entrega de galería ya tiene
 * su álbum, y no cuántos aceptaron.
 *
 * **El borrado tiene tres condiciones y acá viven dos.** La tercera —que SmugMug confirme que el
 * álbum está vacío— no se puede responder mirando nuestra base, porque alguien puede haber subido
 * desde SmugMug: la resuelve `borrarAlbumVacio` en el momento de borrar. Borrar en SmugMug no
 * tiene vuelta atrás, así que si falla cualquiera de las tres, no se toca nada y le llega un aviso
 * al gestor.
 */

export type MotivoParaNoCrear =
  /** Todavía no aceptó nadie. */
  | "SIN_ACEPTADAS"
  /** La entrega ya tiene su álbum: el segundo que acepta no crea otro. */
  | "YA_TIENE"
  /** La institución no conectó SmugMug (o falta la clave de la aplicación). */
  | "SIN_CUENTA";

export type DecisionDeCrear =
  /** `entregaId` nulo = la cobertura todavía no tiene entrega de galería y hay que crearla. */
  | { crear: true; entregaId: string | null }
  | { crear: false; motivo: MotivoParaNoCrear };

export function decidirCrearAlbum(estado: {
  /** Si hay al menos una asignación aceptada o confirmada. */
  hayAceptadas: boolean;
  hayCuentaConectada: boolean;
  /** La carpeta elegida para la ONG, o `null` si todavía no tiene: entonces se crea. */
  carpetaDeLaOng: string | null;
  entregaDeGaleria: { id: string; externalAlbumKey: string | null } | null;
}): DecisionDeCrear {
  if (!estado.hayCuentaConectada) return { crear: false, motivo: "SIN_CUENTA" };
  if (!estado.hayAceptadas) return { crear: false, motivo: "SIN_ACEPTADAS" };
  if (estado.entregaDeGaleria?.externalAlbumKey) return { crear: false, motivo: "YA_TIENE" };
  return { crear: true, entregaId: estado.entregaDeGaleria?.id ?? null };
}

export type MotivoParaNoBorrar =
  /** No hay álbum: no hay nada que borrar. */
  | "SIN_ALBUM"
  /** Todavía queda gente asignada. */
  | "QUEDA_EQUIPO"
  /** Ya se subieron fotos desde FotOffice. */
  | "TIENE_FOTOS";

export type DecisionDeBorrar =
  | { borrar: true; albumKey: string }
  | { borrar: false; motivo: MotivoParaNoBorrar };

export function decidirBorrarAlbum(estado: {
  albumKey: string | null;
  coberturaCancelada: boolean;
  /** Asignaciones que siguen en pie: propuestas, invitadas, aceptadas o confirmadas. */
  asignacionesVivas: number;
  /** Filas en la cola de subidas de esta entrega. En la etapa 2 siempre es 0. */
  fotosSubidasDesdeFotoffice: number;
}): DecisionDeBorrar {
  const albumKey = estado.albumKey?.trim();
  if (!albumKey) return { borrar: false, motivo: "SIN_ALBUM" };
  // Primero el equipo: una cobertura cancelada con gente todavía asignada no se toca.
  if (estado.asignacionesVivas > 0) return { borrar: false, motivo: "QUEDA_EQUIPO" };
  if (estado.fotosSubidasDesdeFotoffice > 0) return { borrar: false, motivo: "TIENE_FOTOS" };
  return { borrar: true, albumKey };
}

/**
 * El aviso para el gestor cuando el álbum tenía fotos y por eso quedó.
 *
 * Lleva la dirección del álbum para que el gestor pueda mirarlo antes de decidir: el borrado a
 * mano desde el panel pide confirmación escrita, pero nadie debería confirmar a ciegas.
 */
export function avisoDeAlbumQueQuedo(datos: {
  evento: string;
  cantidadDeFotos: number;
  webUri: string | null;
}): string {
  const fotos = datos.cantidadDeFotos === 1 ? "1 foto " : `${datos.cantidadDeFotos} fotos `;
  const final = datos.webUri ? ` Se puede mirar acá: ${datos.webUri}` : "";
  return (
    `El álbum de «${datos.evento}» no se borró porque tiene ${fotos}adentro. ` +
    `La cobertura ya no tiene equipo asignado, así que si las fotos no sirven hay que borrarlo a mano.${final}`
  );
}

/**
 * Dónde poner la carpeta de una ONG nueva: la carpeta madre que ya comparten las demás.
 *
 * En Foto Positiva las ONG cuelgan todas de la misma carpeta, pero el nombre de esa carpeta es
 * decisión de la institución y no nuestro: por eso no se inventa ninguna («ONGs», «Coberturas»),
 * se mira dónde pusieron las que ya eligieron y se sigue esa costumbre. Si todavía no eligió
 * ninguna, la carpeta nueva va a la raíz de la cuenta, que es donde la va a ver enseguida quien
 * entre a SmugMug a acomodarla.
 *
 * Ante un empate gana la primera en orden alfabético, no la primera que llegó: así dos ONG nuevas
 * creadas el mismo día terminan en la misma carpeta, sin depender del orden en que las lea la base.
 */
export function carpetaMadreDeLasOngs(rutas: (string | null)[]): string | null {
  const cuenta = new Map<string, number>();

  for (const ruta of rutas) {
    const limpia = (ruta ?? "").replace(/^\/+|\/+$/g, "").trim();
    if (!limpia) continue;
    const tramos = limpia.split("/").filter((t) => t.trim() !== "");
    // Una carpeta colgada de la raíz no aporta madre: su madre ES la raíz.
    if (tramos.length < 2) continue;
    const madre = `/${tramos.slice(0, -1).join("/")}`;
    cuenta.set(madre, (cuenta.get(madre) ?? 0) + 1);
  }

  if (cuenta.size === 0) return null;

  return [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

/**
 * Cómo se llama la carpeta de una ONG en SmugMug.
 *
 * La razón social va primero —al revés que en el saludo de los correos— porque la carpeta la
 * mira quien coordina, en una cuenta con decenas de organizaciones: ahí sirve «Banco de
 * Alimentos» y no el nombre de quien mandó el pedido. Cuando no hay ninguno de los dos, mejor
 * una carpeta que se llama «Organización» que una sin nombre, que SmugMug rechazaría.
 */
export function nombreDeLaCarpetaDeLaOng(cliente: {
  firstName: string | null;
  lastName: string | null;
  businessName: string | null;
}): string {
  const empresa = cliente.businessName?.trim();
  if (empresa) return empresa;
  const persona = [cliente.firstName, cliente.lastName]
    .map((x) => x?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
  return persona || "Organización";
}
