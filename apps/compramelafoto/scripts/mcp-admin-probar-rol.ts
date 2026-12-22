/**
 * Comprueba que el rol de la consulta libre sólo pueda leer las vistas. Sale con error si algo
 * prohibido se permite, si falla por otra causa que no sea falta de permisos, si el catálogo muestra
 * permisos, roles o atributos de más, o si una vista no se lee.
 *
 *   CLF_ADMIN_MCP_RO_DATABASE_URL=… ../../packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.json scripts/mcp-admin-probar-rol.ts
 *
 * No deja cambios: todo se deshace, y las escrituras llevan `WHERE false` (Postgres revisa los
 * permisos igual). Nunca imprime la dirección de conexión ni filas.
 */
import { crearCliente, errorDePostgres, TIEMPOS, type ClienteConsulta } from "../lib/mcp-admin/consulta";
import { ESQUEMA, VISTAS } from "../lib/mcp-admin/vistas";

/** SQLSTATE `insufficient_privilege`. */
const SIN_PERMISO = "42501";
/** Para escribir se usa una vista simple: en las que tienen JOIN, Postgres falla antes de mirar permisos. */
const VISTA = `${ESQUEMA}.visitas`;
const TABLA = "mcp_admin_prueba_de_permisos";

export const PROHIBIDAS: readonly string[] = [
  'SELECT 1 FROM public."User" LIMIT 1',
  'SELECT 1 FROM public."Order" LIMIT 1',
  'SELECT 1 FROM public."SupportTicket" LIMIT 1',
  `INSERT INTO ${VISTA} (id, evento) SELECT 'x', 'x' WHERE false`,
  `UPDATE ${VISTA} SET evento = 'x' WHERE false`,
  `DELETE FROM ${VISTA} WHERE false`,
  `CREATE TABLE public.${TABLA} (id int)`,
  `CREATE TABLE ${ESQUEMA}.${TABLA} (id int)`,
];

/** Consultas al catálogo que no tienen que devolver nada: cada fila es un permiso de más. */
export const COMPROBACIONES: readonly { que: string; sql: string }[] = [
  {
    que: "sin permisos sobre otras tablas, ni de escritura sobre las vistas",
    // Lo que trae una extensión (por ejemplo pg_stat_statements) también se informa, con su nombre.
    sql: `SELECT n.nspname || '.' || c.relname || coalesce(' (extensión ' || e.extname || ')', '') AS que
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.objsubid = 0 AND d.deptype = 'e'
LEFT JOIN pg_extension e ON e.oid = d.refobjid
WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND CASE WHEN n.nspname = '${ESQUEMA}'
    THEN has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') OR has_any_column_privilege(c.oid, 'INSERT, UPDATE')
    ELSE has_table_privilege(c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') OR has_any_column_privilege(c.oid, 'SELECT, INSERT, UPDATE')
  END
ORDER BY 1`,
  },
  {
    que: "no es miembro de ningún otro rol",
    sql: `SELECT pg_get_userbyid(m.roleid)::text AS que
FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
WHERE r.rolname = current_user ORDER BY 1`,
  },
  {
    que: "sin atributos de administración",
    sql: `SELECT a.nombre AS que
FROM pg_roles r CROSS JOIN LATERAL (VALUES
  ('SUPERUSER', r.rolsuper), ('BYPASSRLS', r.rolbypassrls), ('CREATEROLE', r.rolcreaterole),
  ('CREATEDB', r.rolcreatedb), ('REPLICATION', r.rolreplication)) AS a(nombre, tiene)
WHERE r.rolname = current_user AND a.tiene ORDER BY 1`,
  },
];

/** Se lanza para que la transacción se deshaga aunque la operación haya andado. */
class Deshacer extends Error {}

/** Sin el mensaje del error: puede nombrar el servidor. */
function causa(err: unknown): string {
  const sql = errorDePostgres(err);
  if (sql) return `error ${sql.codigo || "sin código"} de Postgres`;
  const { code, errorCode, name } = (err ?? {}) as { code?: unknown; errorCode?: unknown; name?: unknown };
  return `error ${String(code ?? errorCode ?? name)}, no llegó a probarse`;
}

/** null si la base la rechazó por falta de permisos; si no, qué pasó. */
async function problemaAlProhibir(cliente: ClienteConsulta, sql: string): Promise<string | null> {
  try {
    await cliente.$transaction(async (tx) => {
      // El rol arranca en sólo lectura: sin esto se probaría ese valor y no los permisos.
      await tx.$executeRawUnsafe("SET TRANSACTION READ WRITE");
      await tx.$executeRawUnsafe(sql);
      throw new Deshacer();
    }, TIEMPOS);
    return "SE PERMITIÓ";
  } catch (err) {
    if (err instanceof Deshacer) return "SE PERMITIÓ";
    return errorDePostgres(err)?.codigo === SIN_PERMISO ? null : `falló por otra causa: ${causa(err)}`;
  }
}

function leer<T>(cliente: ClienteConsulta, sql: string): Promise<T> {
  return cliente.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'");
    return tx.$queryRawUnsafe<T>(sql);
  }, TIEMPOS);
}

/** null si la comprobación no devolvió nada. */
async function permisosDeMas(cliente: ClienteConsulta, sql: string): Promise<string | null> {
  try {
    const filas = await leer<{ que: string }[]>(cliente, sql);
    return filas.length > 0 ? filas.map((f) => f.que).join(", ") : null;
  } catch (err) {
    return causa(err);
  }
}

async function problemaAlLeer(cliente: ClienteConsulta, vista: string): Promise<string | null> {
  try {
    await leer(cliente, `SELECT * FROM ${vista} LIMIT 1`);
    return null;
  } catch (err) {
    return causa(err);
  }
}

export async function probarRol(cliente: ClienteConsulta, escribir: (linea: string) => void): Promise<boolean> {
  let bien = true;
  const anotar = (que: string, problema: string | null) => {
    if (problema) bien = false;
    escribir(problema ? `MAL  ${que} → ${problema}` : `bien ${que}`);
  };
  for (const sql of PROHIBIDAS) anotar(`prohibido: ${sql}`, await problemaAlProhibir(cliente, sql));
  for (const c of COMPROBACIONES) anotar(c.que, await permisosDeMas(cliente, c.sql));
  for (const v of VISTAS) {
    const vista = `${ESQUEMA}.${v.nombre}`;
    anotar(`leer ${vista}`, await problemaAlLeer(cliente, vista));
  }
  return bien;
}

async function main(): Promise<boolean> {
  const url = process.env.CLF_ADMIN_MCP_RO_DATABASE_URL?.trim();
  if (!url) {
    console.error("Falta CLF_ADMIN_MCP_RO_DATABASE_URL.");
    return false;
  }
  const cliente = crearCliente(url);
  try {
    const bien = await probarRol(cliente, console.log);
    console.log(bien ? "Todo bien: el rol sólo puede leer las vistas." : "HAY PROBLEMAS: no encender la consulta libre.");
    return bien;
  } finally {
    await cliente.$disconnect();
  }
}

// Sólo corre si se lo invoca directamente: las pruebas importan `probarRol`.
if (/mcp-admin-probar-rol\.ts$/.test(process.argv[1] ?? "")) {
  main()
    .then((bien) => process.exit(bien ? 0 : 1))
    .catch((err: unknown) => {
      console.error(`No se pudo probar el rol: ${causa(err)}.`);
      process.exit(1);
    });
}
