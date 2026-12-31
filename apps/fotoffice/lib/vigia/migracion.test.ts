import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const RUTA = resolve(__dirname, "../../../../packages/db/prisma/migrations/20270411090000_fotoffice_vigia/migration.sql");
const sql = () => readFileSync(RUTA, "utf8").replace(/^--.*$/gm, "");

describe("migración del vigía", () => {
  it("crea las tres tablas sin romper si ya existen", () => {
    for (const t of ["FotofficeVigiaAjustes", "FotofficeVigiaAviso", "FotofficePropuesta"]) {
      expect(sql()).toContain(`CREATE TABLE IF NOT EXISTS "${t}"`);
    }
  });
  it("un aviso de cada tipo por espera", () => {
    expect(sql()).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "\w+" ON "FotofficeVigiaAviso"\("refId", "momento", "tipo"\)/);
  });
  it("sólo agrega: no borra ni cambia tablas que ya existen", () => {
    expect(sql()).not.toMatch(/\bDROP\b|\bDELETE FROM\b|\bUPDATE "|\bTRUNCATE\b/);
    const alteradas = [...sql().matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]);
    for (const t of alteradas) expect(["FotofficeVigiaAjustes", "FotofficeVigiaAviso", "FotofficePropuesta"]).toContain(t);
  });
  it("el vigía nace apagado", () => {
    expect(sql()).toContain(`"encendido" BOOLEAN NOT NULL DEFAULT false`);
  });
});
