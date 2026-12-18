const DIAS_DE_VIGENCIA = 30;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * Fechas que se graban en el álbum cuando recibe su primera foto.
 *
 * El vencimiento se fija junto con `firstPhotoDate` y no "si `expiresAt` está vacío":
 * la columna tiene `@default(now())`, así que nunca viene vacía y quedaba igual a la
 * fecha de creación del álbum. Los 30 días coinciden con lo que muestra el panel del
 * fotógrafo (primera foto + 30 días).
 */
export function firstPhotoDates(
  album: { firstPhotoDate: Date | null },
  ahora: Date = new Date()
): { firstPhotoDate?: Date; expiresAt?: Date } {
  if (album.firstPhotoDate) return {};
  return {
    firstPhotoDate: ahora,
    expiresAt: new Date(ahora.getTime() + DIAS_DE_VIGENCIA * MS_POR_DIA),
  };
}
