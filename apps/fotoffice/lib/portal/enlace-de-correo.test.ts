import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { esPantallaDeEnlaceDeCorreo, PORTAL_PATHNAME_HEADER } from "./enlace-de-correo";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("las pantallas del portal que llegan por correo", () => {
  it("la convocatoria publicada y la invitación", () => {
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/ckl123abc")).toBe(true);
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/asignacion/ckl123abc")).toBe(true);
  });

  it("con la barra final, y con lo que venga después del `?`", () => {
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/ckl123abc/")).toBe(true);
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/ckl123abc?utm_source=mail")).toBe(true);
  });

  /**
   * La lista NO entra, y es importante que no entre.
   *
   * A `/portal/coberturas` se llega por el menú del portal, o sea estando adentro: ahí el
   * redirect de siempre es lo correcto, porque quien no es socio no tiene por qué ver el listado
   * de ninguna institución.
   */
  it("la lista de coberturas no, ni el resto del portal", () => {
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/portal")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/portal/cuotas")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/portal/carnet")).toBe(false);
  });

  it("ni nada de afuera del portal que se le parezca", () => {
    expect(esPantallaDeEnlaceDeCorreo("/coberturas/c/ckl123abc")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/otra/portal/coberturas/ckl123abc")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("/portal/coberturas/ckl123/editar")).toBe(false);
  });

  it("sin dirección: el comportamiento de siempre", () => {
    expect(esPantallaDeEnlaceDeCorreo(null)).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo(undefined)).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("")).toBe(false);
    expect(esPantallaDeEnlaceDeCorreo("   ")).toBe(false);
  });

  it("la cabecera se llama igual en los dos lados", () => {
    // `proxy.ts` la escribe y `app/portal/layout.tsx` la lee: si el nombre se escribiera a mano
    // en cada lado, un cambio en uno dejaría al otro leyendo `null` para siempre y el defecto
    // volvería sin que nada se ponga rojo.
    expect(PORTAL_PATHNAME_HEADER).toBe("x-fotoffice-pathname");
  });
});

/**
 * Que la cabecera siga llegando.
 *
 * El camino completo —`proxy.ts` la escribe, el layout la lee— no se puede probar sin levantar el
 * servidor: estos tests corren en Node, no en el runtime de Next. Lo que sí se puede verificar, y
 * es donde está el riesgo real, es que las dos puntas sigan enchufadas y que `proxy.ts` use la
 * forma correcta: `NextResponse.next({ request: { headers } })` agrega la cabecera a la petición
 * que sigue hacia adentro; `NextResponse.next({ headers })` se la manda al navegador y el layout
 * no la ve nunca. Son dos líneas casi iguales con resultados opuestos.
 */
describe("la cabecera con la ruta llega del proxy al layout", () => {
  const proxy = readFileSync(join(RAIZ, "proxy.ts"), "utf8");
  const layout = readFileSync(join(RAIZ, "app", "portal", "layout.tsx"), "utf8");

  it("el proxy la escribe en la petición, no en la respuesta", () => {
    expect(proxy).toContain("PORTAL_PATHNAME_HEADER");
    expect(proxy).toMatch(/NextResponse\.next\(\{\s*request:\s*\{\s*headers\s*\}\s*\}\)/);
  });

  it("el layout la lee y decide con la función de este archivo", () => {
    expect(layout).toContain("PORTAL_PATHNAME_HEADER");
    expect(layout).toContain("esPantallaDeEnlaceDeCorreo");
  });
});
