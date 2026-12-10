import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * El desplegable de «Quién gestiona el evento» arranca en quien lo gestiona hoy.
 *
 * Arrancaba siempre en «Sin nadie asignado», aunque dos renglones más arriba la misma
 * pantalla dijera el nombre de la persona asignada. Eso no era sólo confuso: quien entraba a la
 * ficha por otra cosa y apretaba «Guardar quién gestiona el evento» sin tocar el desplegable **borraba la
 * asignación**, y la organización se quedaba sin saber con quién hablar. Un clic de más, sin
 * ningún aviso, deshaciendo algo que nadie quiso deshacer.
 *
 * No hay forma de que otro test lo note: el formulario sigue guardando bien lo que se elige, y
 * la acción del servidor acepta el vacío porque dejar una cobertura sin coordinador es una
 * operación legítima. El defecto vive en el valor con el que el desplegable se dibuja, así que
 * se verifica sobre el código, igual que hace `aislamiento.test.ts` con el `workspaceId`.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const fuente = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

const PANEL = "app/(shell)/coberturas/c/[coverageId]/coordinador-panel.tsx";
const FICHA = "app/(shell)/coberturas/c/[coverageId]/page.tsx";

describe("el desplegable de quién coordina", () => {
  it("no arranca en blanco", () => {
    const src = fuente(PANEL);
    expect(src).not.toContain('defaultValue=""');
    expect(src).toContain("defaultValue={seleccionado}");
  });

  it("sólo arranca en alguien que esté entre los candidatos", () => {
    const src = fuente(PANEL);
    // Si quien coordina perdió el permiso, su id ya no figura como opción: dejarlo como valor
    // inicial haría que el navegador cayera en la primera opción de la lista sin avisar.
    expect(src).toContain("candidatos.some((c) => c.userId === coordinadorActualId)");
  });

  it("se vuelve a dibujar cuando cambia quién coordina", () => {
    const src = fuente(PANEL);
    // `defaultValue` sólo manda la primera vez que el elemento se monta. Sin `key`, al guardar,
    // React conserva el desplegable anterior y sigue mostrando el valor viejo.
    expect(src).toContain("key={seleccionado}");
  });

  it("la ficha le pasa el id de quien coordina", () => {
    const src = fuente(FICHA);
    expect(src).toContain(
      "coordinadorActualId={coordinadorPersona ? cobertura.coordinatorUserId : null}",
    );
  });
});
