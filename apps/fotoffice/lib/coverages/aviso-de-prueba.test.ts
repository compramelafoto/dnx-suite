import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COVERAGE_EMAIL_KEYS } from "../communications/constants";

/**
 * «Mandármela a mí primero» no puede dejar a nadie sin el aviso de verdad.
 *
 * El reenvío del aviso saltea a quien ya tiene un envío exitoso registrado, y lo busca en
 * `SentEmailLog` por la clave `CALL_PUBLISHED`. Si la prueba se anotara con esa misma clave,
 * quien la pidiera quedaría marcado como ya avisado: el correo real no le llegaría nunca, y
 * nadie se enteraría — en pantalla el reenvío diría «a todos les llegó», que es exactamente lo
 * que uno leería antes de cerrar la pestaña tranquilo.
 *
 * Es un fallo silencioso, de los que no rompen ninguna pantalla, así que se verifica sobre el
 * código, igual que `aislamiento.test.ts` con el `workspaceId`: dos claves distintas, la prueba
 * usa la suya, y la búsqueda de ya-avisados sigue preguntando por la del aviso real.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const fuente = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

const ACCIONES = "app/(shell)/coberturas/c/[coverageId]/actions.ts";
const PANEL = "app/(shell)/coberturas/c/[coverageId]/convocatoria-panel.tsx";

describe("el correo de prueba de una convocatoria", () => {
  it("tiene una clave de registro distinta de la del aviso real", () => {
    expect(COVERAGE_EMAIL_KEYS.CALL_PUBLISHED_PRUEBA).not.toBe(
      COVERAGE_EMAIL_KEYS.CALL_PUBLISHED,
    );
  });

  it("la acción manda la prueba con la clave de la prueba", () => {
    const src = fuente(ACCIONES);
    expect(src).toContain("templateKey: COVERAGE_EMAIL_KEYS.CALL_PUBLISHED_PRUEBA");
  });

  it("la búsqueda de ya-avisados sigue preguntando por la clave del aviso real", () => {
    const src = fuente(ACCIONES);
    // `direccionesConEnvioExitoso` es la que decide a quién saltear en el reenvío. Si alguna vez
    // se la llama con la clave de la prueba, un correo de prueba empieza a contar como aviso.
    const llamada = src.slice(src.indexOf("direccionesConEnvioExitoso({"));
    const cierre = llamada.indexOf("})");
    expect(llamada.slice(0, cierre)).toContain("COVERAGE_EMAIL_KEYS.CALL_PUBLISHED");
    expect(llamada.slice(0, cierre)).not.toContain("CALL_PUBLISHED_PRUEBA");
  });

  it("la prueba le escribe a una sola dirección, la de la sesión", () => {
    const src = fuente(ACCIONES);
    // Un campo para escribir otra dirección convertiría el botón en una forma de mandarle el
    // aviso a cualquiera salteando el padrón: el destino sale de la sesión, nunca del formulario.
    expect(src).toContain("const destino = user.email?.trim();");
    expect(src).not.toContain('formData.get("destino")');
  });

  it("el botón está tanto en el borrador como en la convocatoria ya publicada", () => {
    const src = fuente(PANEL);
    // En el borrador es donde más sirve —verlo antes de que salga— y publicada es la única forma
    // de volver a verlo, porque el reenvío no le escribe dos veces a quien ya lo recibió.
    expect(src).toContain("<PruebaDelAviso callId={call.id} enBorrador />");
    expect(src).toContain("<PruebaDelAviso callId={call.id} />");
  });
});
