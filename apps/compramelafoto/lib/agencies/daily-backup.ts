/**
 * Backup del día de una agencia: los originales que subió el equipo en un día (hora de Argentina),
 * por álbum, en partes de `FOTOS_POR_PARTE` y con una carpeta por fotógrafo dentro del ZIP.
 * Reglas puras, sin base ni R2.
 */

import { armarPartes, FOTOS_POR_PARTE, idsDeLaParte, nombreDeFotoEnZip, type ParteDeOriginales } from "../albums/originales/originales";
import { safeFilename } from "../safe-filename";

export type FotoSubida = { id: number; albumId: number; authorUserId: number; originalFilename: string | null };

export type AlbumDelBackup = {
  albumId: number;
  title: string;
  totalFotos: number;
  porFotografo: Array<{ userId: number; name: string; fotos: number }>;
  partes: ParteDeOriginales[];
};

/** Un día en hora de Argentina (UTC-3, sin horario de verano). Sin día válido usa hoy. */
export function parseArgentinaDay(dia: string | null, now = new Date()): { dia: string; from: Date; to: Date } {
  const hoy = new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const d = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) && !Number.isNaN(Date.parse(`${dia}T00:00:00Z`)) ? dia : hoy;
  const from = new Date(`${d}T03:00:00.000Z`);
  return { dia: d, from, to: new Date(from.getTime() + 86_400_000) };
}

/** Orden del backup dentro de un álbum: por fotógrafo (alfabético) y, dentro de cada uno, por orden de subida. */
export function ordenarFotosDelBackup(fotos: FotoSubida[], nameOf: (userId: number) => string): FotoSubida[] {
  return [...fotos].sort((a, b) => nameOf(a.authorUserId).localeCompare(nameOf(b.authorUserId), "es") || a.authorUserId - b.authorUserId || a.id - b.id);
}

export function resumirBackup(
  fotos: FotoSubida[],
  albums: Array<{ albumId: number; title: string }>,
  nameOf: (userId: number) => string,
  porParte = FOTOS_POR_PARTE
): AlbumDelBackup[] {
  return albums
    .map((album) => {
      const delAlbum = fotos.filter((f) => f.albumId === album.albumId);
      const cuenta = new Map<number, number>();
      for (const f of delAlbum) cuenta.set(f.authorUserId, (cuenta.get(f.authorUserId) ?? 0) + 1);
      return {
        albumId: album.albumId,
        title: album.title,
        totalFotos: delAlbum.length,
        porFotografo: [...cuenta.entries()]
          .map(([userId, n]) => ({ userId, name: nameOf(userId), fotos: n }))
          .sort((a, b) => b.fotos - a.fotos || a.name.localeCompare(b.name, "es")),
        partes: armarPartes(delAlbum.length, porParte),
      };
    })
    .filter((a) => a.totalFotos > 0);
}

/**
 * Fotos de la parte N con su nombre dentro del ZIP: `Fotografo/0001-IMG_1234.jpg`.
 * La numeración es por fotógrafo y sigue entre partes, así al juntar las carpetas no se pisan.
 */
export function fotosDeLaParteDelBackup(
  fotosOrdenadas: FotoSubida[],
  parte: number,
  nameOf: (userId: number) => string,
  porParte = FOTOS_POR_PARTE
): Array<{ id: number; nombre: string }> {
  const posicion = new Map<number, number>();
  const contador = new Map<number, number>();
  for (const f of fotosOrdenadas) {
    const n = (contador.get(f.authorUserId) ?? 0) + 1;
    contador.set(f.authorUserId, n);
    posicion.set(f.id, n);
  }
  return idsDeLaParte(fotosOrdenadas, parte, porParte).map((f) => ({
    id: f.id,
    nombre: `${carpeta(nameOf(f.authorUserId))}/${nombreDeFotoEnZip(posicion.get(f.id)!, { id: f.id, originalFilename: f.originalFilename })}`,
  }));
}

function carpeta(nombre: string): string {
  return safeFilename(nombre.replace(/\s*\(dado de baja\)$/, ""), "fotografo").replace(/\s+/g, "-");
}

export function nombreDelZipDelBackup(titulo: string, dia: string, parte: number, totalPartes: number): string {
  const base = `${safeFilename(titulo || "album", "album").replace(/\s+/g, "-")}-${dia}`;
  return totalPartes > 1 ? `${base}-parte-${parte}-de-${totalPartes}` : base;
}
