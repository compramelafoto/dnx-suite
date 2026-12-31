import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOOKS_LIKE_SCHOOL_ALBUM_IDS } from "@/lib/album-cleanup/purge-rules";
import { ESQUEMA, generarSqlVistas, ROL, VISTAS } from "./vistas";

const COLUMNAS = VISTAS.flatMap((v) => v.columnas.map((c) => ({ ...c, vista: v.nombre, desde: v.desde })));
const columna = (vista: string, nombre: string) => {
  const c = COLUMNAS.find((x) => x.vista === vista && x.nombre === nombre);
  assert.ok(c, `falta ${vista}.${nombre}`);
  return c;
};

const ESQUEMA_PRISMA = readFileSync(
  fileURLToPath(new URL("../../../../packages/db/prisma/schema.prisma", import.meta.url)),
  "utf8",
);

/** Campo → tipo de un modelo de Prisma. */
function campos(modelo: string): Map<string, string> {
  const cuerpo = new RegExp(`^model ${modelo} \\{\\n([\\s\\S]*?)^\\}`, "m").exec(ESQUEMA_PRISMA)?.[1];
  assert.ok(cuerpo, `no existe el modelo ${modelo}`);
  assert.doesNotMatch(cuerpo, /@map|@@map|@@schema/, `${modelo} cambia nombres: revisar las vistas a mano`);
  return new Map([...cuerpo.matchAll(/^ {2}(\w+)\s+(\w+)/gm)].map((m) => [m[1], m[2]]));
}

const modelosDe = (desde: string) => [...desde.matchAll(/public\."(\w+)"/g)].map((m) => m[1]);

describe("VISTAS", () => {
  it("están todas las vistas del diseño, sin repetir", () => {
    assert.deepEqual(VISTAS.map((v) => v.nombre).sort(), [
      "albumes", "analisis_fotos", "casos_soporte", "cola_correos", "comisiones_organizador", "correos",
      "extensiones", "fotos_por_dia", "packs", "pedido_items", "pedidos", "pedidos_impresion", "preventas",
      "uso_bot", "usuarios", "videos", "visitas",
    ]);
  });

  it("ninguna columna expone datos personales ni usa «*»", () => {
    const prohibido =
      /\*|mail|phone|buyer|customer|student|selfie|password|token|cuit|cbu|payout|address|birth|subject|description|notes|metadata/i;
    const excepciones = ['"emailVerifiedAt" IS NOT NULL', '"inputTokens"', '"outputTokens"'];
    for (const c of COLUMNAS) {
      if (excepciones.includes(c.expr)) continue;
      assert.doesNotMatch(c.expr, prohibido, `${c.vista}.${c.nombre}`);
    }
  });

  it("los nombres son simples, no se repiten y todos tienen descripción", () => {
    for (const v of VISTAS) {
      assert.match(v.nombre, /^[a-z_]+$/);
      assert.ok(v.descripcion);
      assert.equal(new Set(v.columnas.map((c) => c.nombre)).size, v.columnas.length, v.nombre);
      for (const c of v.columnas) {
        assert.match(c.nombre, /^[a-z_]+$/);
        assert.ok(c.descripcion, `${v.nombre}.${c.nombre}`);
      }
    }
  });

  it("todas las columnas de origen existen en schema.prisma", () => {
    for (const v of VISTAS) {
      const modelos = modelosDe(v.desde);
      assert.ok(modelos.length > 0, v.nombre);
      const existentes = new Set(modelos.flatMap((m) => [...campos(m).keys()]));
      const usadas = [v.desde.replace(/public\."\w+"/g, ""), ...v.columnas.map((c) => c.expr)].join(" ");
      for (const [, campo] of usadas.matchAll(/"(\w+)"/g)) assert.ok(existentes.has(campo), `${v.nombre}: "${campo}"`);
    }
  });

  it("toda fecha con hora sale en hora argentina y termina en _ar", () => {
    for (const c of COLUMNAS) {
      const tipos = modelosDe(c.desde).map(campos);
      const usaFecha = [...c.expr.matchAll(/"(\w+)"/g)].some(([, f]) => tipos.some((t) => t.get(f) === "DateTime"));
      if (!usaFecha || c.expr.endsWith("IS NOT NULL")) {
        assert.doesNotMatch(c.nombre, /_ar$/, `${c.vista}.${c.nombre}`);
        continue;
      }
      assert.match(c.nombre, /_ar$/, `${c.vista}.${c.nombre}`);
      assert.ok(c.expr.includes(`AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires'`), c.expr);
    }
  });

  it("_pesos sólo lleva montos en pesos: vacío en otra moneda", () => {
    const enPesos = COLUMNAS.filter((c) => c.nombre.endsWith("_pesos"));
    assert.equal(enPesos.length, 11);
    for (const c of enPesos) assert.match(c.expr, /^CASE WHEN (\w\.)?"currency" = 'ARS' THEN .* END$/, `${c.vista}.${c.nombre}`);
    for (const c of COLUMNAS) {
      if (/Cents"|"(amount|total|price|platformCommission)"/.test(c.expr) && c.vista !== "videos") {
        assert.match(c.nombre, /_pesos$/, `${c.vista}.${c.nombre}`);
      }
    }
  });

  it("el precio de un video está en centavos de verdad y el nombre lo dice", () => {
    assert.equal(columna("videos", "precio_centavos").expr, '"priceCents"');
  });

  it("el total de una preventa se guarda en centavos de verdad: sale dividido por 100", () => {
    const { expr } = columna("preventas", "total_pesos");
    assert.equal(expr, `CASE WHEN a."currency" = 'ARS' THEN p."totalCents" / 100 END`);
    assert.match(VISTAS.find((v) => v.nombre === "preventas")?.descripcion ?? "", /es la misma venta que su pedido: no sumar las dos/);
    // Es la única: el resto de los montos ya está en pesos.
    assert.deepEqual(COLUMNAS.filter((c) => /\/ 100/.test(c.expr)).map((c) => `${c.vista}.${c.nombre}`), ["preventas.total_pesos"]);
    for (const c of COLUMNAS) assert.doesNotMatch(c.descripcion, /única excepción/);
  });

  it("un pedido de preventa lleva su número de preventa; las demás referencias no salen", () => {
    assert.equal(
      columna("pedidos", "preventa_id").expr,
      `CASE WHEN "origin" = 'PREVENTA_PACK' AND "preCompraPaymentRef" ~ '^[0-9]{1,9}$' THEN "preCompraPaymentRef"::int END`,
    );
  });

  it("las copias de un pedido de álbum se reconocen por la misma etiqueta que en ventas_del_dia", () => {
    assert.equal(
      columna("pedidos_impresion", "es_copia_de_pedido").expr,
      `EXISTS (SELECT 1 FROM unnest("tags") AS t WHERE starts_with(t, 'ALBUM_ORDER:'))`,
    );
    assert.match(VISTAS.find((v) => v.nombre === "pedidos_impresion")?.descripcion ?? "", /NOT es_copia_de_pedido/);
  });

  it("es_escolar usa las mismas condiciones y la misma lista que la limpieza", () => {
    const { expr } = columna("albumes", "es_escolar");
    for (const parte of [`"schoolId" IS NOT NULL`, `"mode" = 'SCHOOL'`, `"type" = 'SCHOOL'`, `"id" IN (${LOOKS_LIKE_SCHOOL_ALBUM_IDS.join(", ")})`]) {
      assert.ok(expr.includes(parte), parte);
    }
    // Sin tipo, la comparación da NULL y no «no».
    assert.match(expr, /^coalesce\(.*, false\)$/);
  });

  it("fotos_por_dia no cuenta las quitadas, igual que ver_album", () => {
    const v = VISTAS.find((x) => x.nombre === "fotos_por_dia");
    assert.match(v?.desde ?? "", /WHERE NOT "isRemoved" GROUP BY/);
    assert.match(v?.descripcion ?? "", /sin contar las quitadas/);
  });

  it("el nombre y el estudio sólo salen para fotógrafos y laboratorios, sin correos ni teléfonos", () => {
    for (const nombre of ["nombre", "estudio"]) {
      const { expr } = columna("usuarios", nombre);
      assert.match(expr, /^CASE WHEN "role" IN \('PHOTOGRAPHER', 'LAB', 'LAB_PHOTOGRAPHER'\) AND /);
      assert.match(expr, /NOT LIKE '%@%'/);
      assert.match(expr, /'\[\^0-9\]', '', 'g'\)\) < 6/);
      assert.doesNotMatch(expr, /ELSE/);
    }
  });
});

describe("textos escritos por fotógrafos", () => {
  it("título, código y nombre de pack salen sin correos ni teléfonos", () => {
    for (const [vista, nombre] of [["albumes", "titulo"], ["albumes", "codigo"], ["packs", "nombre"]]) {
      assert.match(columna(vista, nombre).expr, /\[correo\].*\[número\]/, `${vista}.${nombre}`);
    }
  });

  it("se tapa desde 8 cifras, como en las herramientas, pero no las fechas", () => {
    for (const [vista, nombre] of [["albumes", "titulo"], ["albumes", "codigo"], ["packs", "nombre"]]) {
      const { expr } = columna(vista, nombre);
      assert.match(expr, /\{7,\}', '\[número\]'/, `${vista}.${nombre}`);
      // Los separadores de las fechas se cambian antes de tapar y se devuelven al final.
      assert.match(expr, /^translate\(/, `${vista}.${nombre}`);
    }
  });

  it("en el código se tapa sólo lo que va antes de las 8 letras y cifras finales, y la descripción avisa", () => {
    const { expr, descripcion } = columna("albumes", "codigo");
    const [antes, sufijo] = expr.split(" || ");
    // Con alguna letra: 8 cifras solas pueden ser un teléfono.
    assert.ok(antes.includes(`regexp_replace("publicSlug", '-(?=[0-9]{0,7}[a-f])[0-9a-f]{8}$', '')`), antes);
    assert.equal(sufijo, `coalesce(substring("publicSlug" from '-(?=[0-9]{0,7}[a-f])[0-9a-f]{8}$'), '')`);
    assert.match(descripcion, /tapad.*usá el id/);
  });

  it("las vistas de ventas sin es_prueba lo avisan", () => {
    for (const nombre of ["pedido_items", "pedidos_impresion", "comisiones_organizador"]) {
      assert.match(VISTAS.find((v) => v.nombre === nombre)?.descripcion ?? "", /es_prueba/, nombre);
    }
  });
});

describe("uso_bot", () => {
  const vista = VISTAS.find((v) => v.nombre === "uso_bot");

  it("deja afuera las filas por IP, que repiten los mensajes del invitado", () => {
    assert.ok(vista?.desde.endsWith(`WHERE "actorKey" NOT LIKE 'ip:%'`));
  });

  it("la clave sólo sale convertida en un tipo", () => {
    const conClave = vista?.columnas.filter((c) => c.expr.includes("actorKey")) ?? [];
    assert.deepEqual(conClave.map((c) => c.nombre), ["tipo"]);
    assert.match(conClave[0].expr, /^CASE( WHEN "actorKey" (LIKE|=) '[a-z:]+%?' THEN '[a-z]+')+ ELSE 'otro' END$/);
    for (const clave of ["'u:%'", "'g:%'", "'soporte:diagnostico'"]) assert.ok(conClave[0].expr.includes(clave), clave);
  });
});

describe("generarSqlVistas", () => {
  const sql = generarSqlVistas();

  it("es una sola transacción que crea el esquema y rehace cada vista", () => {
    assert.ok(sql.startsWith("BEGIN;"));
    assert.ok(sql.trimEnd().endsWith("COMMIT;"));
    assert.ok(sql.includes(`CREATE SCHEMA IF NOT EXISTS ${ESQUEMA};`));
    for (const v of VISTAS) {
      const borrar = sql.indexOf(`DROP VIEW IF EXISTS ${ESQUEMA}.${v.nombre};`);
      const crear = sql.indexOf(`CREATE VIEW ${ESQUEMA}.${v.nombre} `);
      assert.ok(borrar > 0 && crear > borrar, v.nombre);
    }
  });

  it("termina dando permiso sólo sobre el esquema de consulta", () => {
    const permisos = sql.slice(sql.lastIndexOf("CREATE VIEW"));
    assert.ok(permisos.includes(`GRANT USAGE ON SCHEMA ${ESQUEMA} TO ${ROL};`));
    for (const v of VISTAS) assert.ok(permisos.includes(`GRANT SELECT ON ${ESQUEMA}.${v.nombre} TO ${ROL};`), v.nombre);
    const otorgados = sql.match(/GRANT[^;]*;/g) ?? [];
    assert.equal(otorgados.length, VISTAS.length + 1);
    assert.doesNotMatch(sql, /ON SCHEMA public/i);
    assert.doesNotMatch(sql, /PASSWORD|CREATE ROLE/i);
  });

  it("la vista que esconde filas, y sólo ésa, lleva security_barrier", () => {
    for (const v of VISTAS) {
      const conBarrera = sql.includes(`CREATE VIEW ${ESQUEMA}.${v.nombre} WITH (security_barrier) AS`);
      assert.equal(conBarrera, /\bWHERE\b/.test(v.desde), v.nombre);
    }
  });

  it("saca los permisos viejos antes de dar los nuevos", () => {
    const sacar = sql.indexOf(`REVOKE ALL ON ALL TABLES IN SCHEMA ${ESQUEMA} FROM ${ROL};`);
    assert.ok(sacar > 0 && sacar < sql.indexOf("GRANT SELECT"));
  });
});
