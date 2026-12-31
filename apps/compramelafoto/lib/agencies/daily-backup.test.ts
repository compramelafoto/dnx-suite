import { describe, expect, it } from "vitest";
import { fotosDeLaParteDelBackup, nombreDelZipDelBackup, ordenarFotosDelBackup, parseArgentinaDay, resumirBackup, type FotoSubida } from "./daily-backup";

const names: Record<number, string> = { 943: "Diego", 10: "Ana Pérez", 11: "Beto (dado de baja)" };
const nameOf = (id: number) => names[id] ?? `Fotógrafo #${id}`;

const fotos: FotoSubida[] = [
  { id: 5, albumId: 1806, authorUserId: 11, originalFilename: "DSC_1.jpg" },
  { id: 1, albumId: 1806, authorUserId: 10, originalFilename: "IMG_1.JPG" },
  { id: 3, albumId: 1806, authorUserId: 10, originalFilename: null },
  { id: 4, albumId: 1806, authorUserId: 943, originalFilename: "a.jpg" },
  { id: 9, albumId: 2000, authorUserId: 10, originalFilename: "x.jpg" },
];

describe("parseArgentinaDay", () => {
  it("usa el día de hoy en Argentina", () => {
    const r = parseArgentinaDay(null, new Date("2026-12-06T02:30:00Z"));
    expect(r.dia).toBe("2026-12-05");
    expect(r.from.toISOString()).toBe("2026-12-05T03:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-06T03:00:00.000Z");
  });
  it("ignora un día mal escrito", () => {
    expect(parseArgentinaDay("ayer", new Date("2026-12-05T15:00:00Z")).dia).toBe("2026-12-05");
  });
});

describe("resumen y partes", () => {
  it("cuenta por álbum y por fotógrafo y saca los álbumes sin fotos", () => {
    const r = resumirBackup(fotos, [{ albumId: 1806, title: "Playa" }, { albumId: 2000, title: "Otra" }, { albumId: 3000, title: "Vacío" }], nameOf);
    expect(r.map((a) => a.albumId)).toEqual([1806, 2000]);
    expect(r[0].totalFotos).toBe(4);
    expect(r[0].porFotografo[0]).toEqual({ userId: 10, name: "Ana Pérez", fotos: 2 });
  });

  it("arma una carpeta por fotógrafo con numeración propia que sigue entre partes", () => {
    const delAlbum = ordenarFotosDelBackup(fotos.filter((f) => f.albumId === 1806), nameOf);
    expect(delAlbum.map((f) => f.id)).toEqual([1, 3, 5, 4]); // Ana, Beto, Diego
    const parte1 = fotosDeLaParteDelBackup(delAlbum, 1, nameOf, 2);
    const parte2 = fotosDeLaParteDelBackup(delAlbum, 2, nameOf, 2);
    expect(parte1.map((f) => f.nombre)).toEqual(["Ana-Perez/0001-IMG_1.JPG", "Ana-Perez/0002-foto-3.jpg"]);
    expect(parte2.map((f) => f.nombre)).toEqual(["Beto/0001-DSC_1.jpg", "Diego/0001-a.jpg"]);
  });

  it("nombra el ZIP con el álbum y el día", () => {
    expect(nombreDelZipDelBackup("Playa Mar del Plata", "2026-12-05", 1, 1)).toBe("Playa-Mar-del-Plata-2026-12-05");
    expect(nombreDelZipDelBackup("Playa", "2026-12-05", 2, 3)).toBe("Playa-2026-12-05-parte-2-de-3");
  });
});
