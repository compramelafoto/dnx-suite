/**
 * Álbum «fotos gratis para los invitados»: la persona se registra con una selfie y su correo
 * (por ejemplo, con el QR de la fiesta) y recibe sin cargo las fotos donde aparece.
 *
 * Se guarda como una marca más en `AlbumSalesSettings.allowedCapabilities`, sin columna nueva.
 */
export const FOTOS_GRATIS_INVITADOS = "FREE_GUEST_PHOTOS";

export function tieneFotosGratis(settings: { allowedCapabilities?: string[] | null } | null | undefined): boolean {
  return settings?.allowedCapabilities?.includes(FOTOS_GRATIS_INVITADOS) ?? false;
}

/** El panel guarda sólo las capacidades que conoce: la marca se conserva aparte. */
export function conservarFotosGratis(nuevas: string[], previas: string[] | null | undefined): string[] {
  const sinMarca = nuevas.filter((c) => c !== FOTOS_GRATIS_INVITADOS);
  return tieneFotosGratis({ allowedCapabilities: previas }) ? [...sinMarca, FOTOS_GRATIS_INVITADOS] : sinMarca;
}
