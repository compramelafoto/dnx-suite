import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(__dirname, "..", "..", "..", "..");
const sql = readFileSync(join(RAIZ, "packages/db/prisma/migrations/20261201120000_fotoffice_galeria_presentacion/migration.sql"), "utf8");
const schema = readFileSync(join(RAIZ, "packages/db/prisma/schema.prisma"), "utf8");

function modelo(nombre: string): string {
  const m = schema.match(new RegExp(`\\nmodel ${nombre} \\{[\\s\\S]*?\\n\\}`));
  if (!m) throw new Error(`No está el modelo ${nombre}`);
  return m[0];
}

describe("migración de la presentación de la galería", () => {
  it("sólo tiene SQL y comentarios", () => {
    const sueltas = sql.split("\n").filter((l) => /^(warn|info|error)\b|pris\.ly|^For more information/i.test(l.trim()));
    expect(sueltas).toEqual([]);
    const raras = sql.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("--") && !/^[A-Z"(),;\s]|^[A-Za-z]/.test(l));
    expect(raras).toEqual([]);
  });

  it("crea sólo la tabla de secciones y toca sólo tablas FotofficeGaleria*", () => {
    expect([...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((m) => m[1])).toEqual(["FotofficeGaleriaSeccion"]);
    const tocadas = new Set([...sql.matchAll(/(?:ALTER TABLE|CREATE TABLE|ON) "([^"]+)"/g)].map((m) => m[1]));
    for (const t of tocadas) {
      if (t === "Workspace") continue;
      expect(t, t).toMatch(/^FotofficeGaleria/);
    }
    expect(sql).not.toMatch(/DELETE FROM|UPDATE "|INSERT INTO|DROP TABLE|DROP COLUMN/);
  });

  it("suma las columnas nuevas de la galería, la foto y los ajustes", () => {
    for (const c of [
      `"coverStyle" TEXT NOT NULL DEFAULT 'TAPA'`, `"gridStyle" TEXT NOT NULL DEFAULT 'JUSTIFICADA'`,
      `"coverFocusX" DOUBLE PRECISION`, `"coverFocusY" DOUBLE PRECISION`, `"coverUploadKey" TEXT`, `"musicKey" TEXT`,
      `ALTER TABLE "FotofficeGaleriaFoto" ADD COLUMN "seccionId" TEXT;`,
      `"defaultCoverStyle" TEXT NOT NULL DEFAULT 'TAPA'`, `"defaultGridStyle" TEXT NOT NULL DEFAULT 'JUSTIFICADA'`,
    ]) expect(sql, c).toContain(c);
  });

  it("restricciones de estilo y de punto focal", () => {
    for (const c of [
      `ADD CONSTRAINT "FotofficeGaleria_coverStyle" CHECK ("coverStyle" IN ('TAPA', 'PARTIDA', 'MARCO', 'NOCHE'))`,
      `ADD CONSTRAINT "FotofficeGaleria_gridStyle" CHECK ("gridStyle" IN ('CUADRADA', 'JUSTIFICADA', 'RELATO'))`,
      `ADD CONSTRAINT "FotofficeGaleria_coverFocus" CHECK (("coverFocusX" IS NULL AND "coverFocusY" IS NULL) OR ("coverFocusX" >= 0 AND "coverFocusX" <= 1 AND "coverFocusY" >= 0 AND "coverFocusY" <= 1))`,
      `ADD CONSTRAINT "FotofficeGaleriaAjustes_defaultCoverStyle" CHECK ("defaultCoverStyle" IN ('TAPA', 'PARTIDA', 'MARCO', 'NOCHE'))`,
      `ADD CONSTRAINT "FotofficeGaleriaAjustes_defaultGridStyle" CHECK ("defaultGridStyle" IN ('CUADRADA', 'JUSTIFICADA', 'RELATO'))`,
    ]) expect(sql, c).toContain(c);
  });

  it("FotofficeGaleriaSeccion: CHECK de nombre y texto, índice y claves en cascada", () => {
    expect(sql).toContain(`CHECK (char_length(btrim("name")) >= 1 AND char_length("name") <= 60)`);
    expect(sql).toContain(`CHECK ("text" IS NULL OR char_length("text") <= 400)`);
    expect(sql).toContain(`CREATE INDEX "FotofficeGaleriaSeccion_galeriaId_order_idx" ON "FotofficeGaleriaSeccion"("galeriaId", "order")`);
    expect(sql).toMatch(/"FotofficeGaleriaSeccion_workspaceId_fkey" FOREIGN KEY \("workspaceId"\) REFERENCES "Workspace"\("id"\) ON DELETE CASCADE/);
    expect(sql).toMatch(/"FotofficeGaleriaSeccion_galeriaId_fkey" FOREIGN KEY \("galeriaId"\) REFERENCES "FotofficeGaleria"\("id"\) ON DELETE CASCADE/);
  });

  it("al borrar una sección, sus fotos quedan sin sección (SET NULL)", () => {
    expect(sql).toMatch(/"FotofficeGaleriaFoto_seccionId_fkey" FOREIGN KEY \("seccionId"\) REFERENCES "FotofficeGaleriaSeccion"\("id"\) ON DELETE SET NULL/);
  });

  it("el schema tiene los campos y las relaciones", () => {
    const g = modelo("FotofficeGaleria");
    expect(g).toMatch(/coverStyle\s+String\s+@default\("TAPA"\)/);
    expect(g).toMatch(/gridStyle\s+String\s+@default\("JUSTIFICADA"\)/);
    expect(g).toMatch(/coverFocusX\s+Float\?/);
    expect(g).toMatch(/coverFocusY\s+Float\?/);
    expect(g).toMatch(/coverUploadKey\s+String\?/);
    expect(g).toMatch(/musicKey\s+String\?/);
    expect(g).toMatch(/secciones\s+FotofficeGaleriaSeccion\[\]/);
    const f = modelo("FotofficeGaleriaFoto");
    expect(f).toMatch(/seccionId\s+String\?/);
    expect(f).toMatch(/seccion\s+FotofficeGaleriaSeccion\?\s+@relation\(fields: \[seccionId\], references: \[id\], onDelete: SetNull\)/);
    const a = modelo("FotofficeGaleriaAjustes");
    expect(a).toMatch(/defaultCoverStyle\s+String\s+@default\("TAPA"\)/);
    expect(a).toMatch(/defaultGridStyle\s+String\s+@default\("JUSTIFICADA"\)/);
    const s = modelo("FotofficeGaleriaSeccion");
    expect(s).toMatch(/id\s+String\s+@id @default\(cuid\(\)\)/);
    expect(s).toMatch(/text\s+String\?/);
    expect(s).toMatch(/order\s+Int\s+@default\(0\)/);
    expect(s).toMatch(/fotos\s+FotofficeGaleriaFoto\[\]/);
    expect(s).toMatch(/onDelete: Cascade/);
    expect(s).toMatch(/@@index\(\[galeriaId, order\]\)/);
    expect(modelo("Workspace")).toMatch(/fotofficeGaleriaSecciones\s+FotofficeGaleriaSeccion\[\]/);
  });
});
