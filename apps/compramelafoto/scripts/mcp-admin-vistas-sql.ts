/**
 * Imprime el SQL de las vistas de la consulta libre del conector de admin. No se conecta a nada.
 *
 *   ../../packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.json scripts/mcp-admin-vistas-sql.ts > vistas.sql
 *
 * Se aplica a mano, sólo en producción de ComprameLaFoto y con el dueño de las tablas: las vistas
 * leen con los permisos de quien las crea. Se puede repetir.
 *
 * ANTES hay que crear el rol, una sola vez y por SQL (los que crea la consola de Neon heredan
 * permisos amplios). Reemplazar <CLAVE> y <BASE>:
 *
 *   CREATE ROLE clf_consulta_ro LOGIN PASSWORD '<CLAVE>'
 *     NOINHERIT NOCREATEDB NOCREATEROLE CONNECTION LIMIT 5;
 *   ALTER ROLE clf_consulta_ro SET default_transaction_read_only = on;
 *   ALTER ROLE clf_consulta_ro SET statement_timeout = '10s';
 *
 * Postgres deja que cualquier rol cree tablas temporales, por el permiso de PUBLIC. Quitarlo afecta
 * a todos los roles de la base salvo el dueño: revisar antes si otro lo necesita y dárselo aparte.
 *
 *   REVOKE TEMPORARY ON DATABASE <BASE> FROM PUBLIC;
 *   -- Sólo si la base viene de una versión anterior a la 15 y PUBLIC todavía lo tiene:
 *   REVOKE CREATE ON SCHEMA public FROM PUBLIC;
 *
 * DESPUÉS, comprobar todo con `scripts/mcp-admin-probar-rol.ts`.
 *
 * Si una migración borra o cambia de tipo una columna que usa una vista, Postgres la frena: hay que
 * borrar las vistas, migrar y volver a aplicar este SQL.
 */
import { generarSqlVistas } from "../lib/mcp-admin/vistas";

console.log(generarSqlVistas());
