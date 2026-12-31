import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(__dirname, "..", "..", "..", "..", "..");
const RUTA_SQL = "packages/db/prisma/migrations/20270404090000_fotoffice_bandeja_ventas_eventos/migration.sql";
const leerSql = () => readFileSync(join(RAIZ, RUTA_SQL), "utf8");
const schema = readFileSync(join(RAIZ, "packages/db/prisma/schema.prisma"), "utf8");

function modelo(nombre: string): string {
  const m = schema.match(new RegExp(`\\nmodel ${nombre} \\{[\\s\\S]*?\\n\\}`));
  if (!m) throw new Error(`No está el modelo ${nombre}`);
  return m[0];
}

describe("migración de las ventas de eventos en la Bandeja", () => {
  it("agrega las columnas de ventas de eventos con IF NOT EXISTS", () => {
    const sql = leerSql();
    for (const col of ["motivoPase", "tomadoEn", "liberarSiSinRespuestaEn"]) {
      expect(sql).toContain(`ALTER TABLE "FotofficeWaChat" ADD COLUMN IF NOT EXISTS "${col}"`);
    }
    for (const t of ["FotofficeWaChat", "FotofficePresupuesto", "FotofficePedido"]) {
      expect(sql).toContain(`ALTER TABLE "${t}" ADD COLUMN IF NOT EXISTS "vendedorUserId" INTEGER`);
    }
    expect(sql).toContain(`"consultasEventos" TEXT NOT NULL DEFAULT 'RESPONSABLE'`);
    expect(sql).toContain(`"comisionVentaEventoPct" INTEGER NOT NULL DEFAULT 10`);
    expect(sql).not.toContain(`REFERENCES "User"`);
    expect(sql).not.toMatch(/DROP |DELETE FROM|UPDATE "/);
  });

  it("índices y restricciones que se pueden volver a correr", () => {
    const sql = leerSql();
    expect(sql).toContain(`ON "FotofficeWaChat"("workspaceId", "motivoPase", "asignadoUserId")`);
    expect(sql).toContain(`ON "FotofficeWaChat"("liberarSiSinRespuestaEn")`);
    expect(sql).toContain(`ON "FotofficePedido"("workspaceId", "vendedorUserId")`);
    expect(sql).not.toMatch(/CREATE INDEX (?!IF NOT EXISTS)/);
    expect(sql).toContain(`CHECK ("consultasEventos" IN ('RESPONSABLE', 'DISPONIBLES'))`);
    expect(sql).toContain(`CHECK ("comisionVentaEventoPct" BETWEEN 0 AND 50)`);
    expect(sql.match(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint/g)).toHaveLength(2);
  });

  it("el esquema coincide", () => {
    const chat = modelo("FotofficeWaChat");
    expect(chat).toMatch(/motivoPase\s+String\?/);
    expect(chat).toMatch(/tomadoEn\s+DateTime\?/);
    expect(chat).toMatch(/liberarSiSinRespuestaEn\s+DateTime\?/);
    expect(chat).toMatch(/vendedorUserId\s+Int\?/);
    expect(chat).toContain("@@index([workspaceId, motivoPase, asignadoUserId])");
    expect(chat).toContain("@@index([liberarSiSinRespuestaEn])");
    expect(modelo("FotofficePresupuesto")).toMatch(/vendedorUserId\s+Int\?/);
    expect(modelo("FotofficePedido")).toMatch(/vendedorUserId\s+Int\?/);
    expect(modelo("FotofficePedido")).toContain("@@index([workspaceId, vendedorUserId])");
    const ajustes = modelo("FotofficeConsultaAjustes");
    expect(ajustes).toMatch(/consultasEventos\s+String\s+@default\("RESPONSABLE"\)/);
    expect(ajustes).toMatch(/comisionVentaEventoPct\s+Int\s+@default\(10\)/);
  });
});
