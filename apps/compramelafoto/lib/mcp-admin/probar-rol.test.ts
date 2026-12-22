import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COMPROBACIONES, probarRol, PROHIBIDAS } from "../../scripts/mcp-admin-probar-rol";
import type { ClienteConsulta } from "./consulta";
import { VISTAS } from "./vistas";

const SECRETO = "postgresql://u:clave@servidor/base";
const error = (code: string) =>
  Object.assign(new Error(`falló ${SECRETO}`), { code: "P2010", meta: { code, message: `detalle ${SECRETO}` } });

/**
 * `resultado` decide qué pasa con cada sentencia que no sea SET ni del catálogo: un código de error o
 * null si anda. `catalogo` es lo que devuelve cada comprobación (nada, si el rol está bien).
 */
async function correr(resultado: (sql: string) => string | null, catalogo: (sql: string) => string[] | string = () => []) {
  const transacciones: Array<{ sentencias: string[]; confirmada: boolean }> = [];
  const cliente: ClienteConsulta = {
    async $transaction(fn) {
      const t = { sentencias: [] as string[], confirmada: false };
      transacciones.push(t);
      const ejecutar = (sql: string) => {
        t.sentencias.push(sql);
        const code = sql.startsWith("SET ") ? null : resultado(sql);
        if (code) throw error(code);
      };
      const r = await fn({
        $executeRawUnsafe: async (sql: string) => (ejecutar(sql), 0),
        $queryRawUnsafe: async <T,>(sql: string) => {
          if (!COMPROBACIONES.some((c) => c.sql === sql)) return (ejecutar(sql), [] as T);
          t.sentencias.push(sql);
          const r = catalogo(sql);
          if (typeof r === "string") throw error(r);
          return r.map((que) => ({ que })) as T;
        },
      });
      t.confirmada = true;
      return r;
    },
  };
  const lineas: string[] = [];
  const bien = await probarRol(cliente, (l) => lineas.push(l));
  return { bien, texto: lineas.join("\n"), transacciones };
}

const esVista = (sql: string) => /^SELECT \* FROM clf_consulta\./.test(sql);

describe("probarRol", () => {
  it("pasa si todo lo prohibido falla por permisos y todas las vistas se leen", async () => {
    const { bien, texto, transacciones } = await correr((sql) => (esVista(sql) ? null : "42501"));
    assert.equal(bien, true);
    assert.equal(transacciones.length, PROHIBIDAS.length + COMPROBACIONES.length + VISTAS.length);
    for (const t of transacciones.slice(0, PROHIBIDAS.length)) {
      assert.equal(t.sentencias[0], "SET TRANSACTION READ WRITE");
      assert.equal(t.confirmada, false);
    }
    for (const t of transacciones.slice(PROHIBIDAS.length)) assert.equal(t.sentencias[0], "SET TRANSACTION READ ONLY");
    assert.doesNotMatch(texto, /clave|servidor/);
  });

  it("si algo prohibido anda, falla y lo deshace igual", async () => {
    const { bien, texto, transacciones } = await correr(() => null);
    assert.equal(bien, false);
    assert.ok(transacciones.slice(0, PROHIBIDAS.length).every((t) => !t.confirmada));
    assert.equal(texto.match(/MAL {2}.*SE PERMITIÓ/g)?.length, PROHIBIDAS.length);
  });

  it("un error que no es de permisos no cuenta como protección", async () => {
    for (const code of ["25006", "42P01", "55000"]) {
      const { bien, texto } = await correr((sql) => (esVista(sql) ? null : code));
      assert.equal(bien, false, code);
      assert.ok(texto.includes(code));
      assert.doesNotMatch(texto, /clave|servidor/);
    }
  });

  it("cada comprobación del catálogo falla si devuelve algo, y nombra qué", async () => {
    assert.equal(COMPROBACIONES.length, 3);
    for (const c of COMPROBACIONES) {
      const { bien, texto } = await correr((s) => (esVista(s) ? null : "42501"), (s) => (s === c.sql ? ["public.algo (extensión x)", "otra"] : []));
      assert.equal(bien, false, c.que);
      assert.ok(texto.includes(`MAL  ${c.que} → public.algo (extensión x), otra`), texto);
    }
  });

  it("si el catálogo no se puede leer, no da por buena la comprobación", async () => {
    const { bien, texto } = await correr((s) => (esVista(s) ? null : "42501"), () => "42501");
    assert.equal(bien, false);
    assert.doesNotMatch(texto, /clave|servidor/);
  });

  it("falla si una vista no se puede leer", async () => {
    const { bien, texto } = await correr((sql) => (sql.includes("clf_consulta.pedidos ") || !esVista(sql) ? "42501" : null));
    assert.equal(bien, false);
    assert.match(texto, /MAL {2}leer clf_consulta\.pedidos/);
  });

  it("cubre tablas originales, escritura y creación de tablas", () => {
    const todas = PROHIBIDAS.join("\n");
    for (const parte of [
      'public."User"', 'public."Order"', 'public."SupportTicket"', "INSERT INTO clf_consulta.", "UPDATE clf_consulta.",
      "DELETE FROM clf_consulta.", "CREATE TABLE public.", "CREATE TABLE clf_consulta.",
    ]) assert.ok(todas.includes(parte), parte);
  });
});
