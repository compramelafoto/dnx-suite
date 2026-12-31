/**
 * Las pantallas del portal a las que se llega por un enlace de correo, y no desde el menú.
 *
 * **Para qué hace falta distinguirlas.** El layout del portal (`app/portal/layout.tsx`) resuelve
 * quién mira —socio o alumno— y, si no es ninguno de los dos, redirige en silencio: al panel si
 * administra alguna institución, al login si no. Para el portal entero eso está bien: alguien que
 * no es socio no tiene nada que hacer en sus cuotas ni en su carnet.
 *
 * Para estas dos pantallas, no. Son las dos direcciones que viajan por correo, y quien las abre
 * tiene en la mano un enlace que le mandaron: el coordinador que administra la institución pero no
 * tiene ficha de socio, la persona cuya ficha está de baja, alguien a quien se lo reenviaron. A
 * esa persona hay que decirle qué pasó —lo hace `components/coberturas/sin-acceso-al-enlace.tsx`
 * con el motivo que calcula `lib/coverages/acceso-por-enlace.ts`— y para eso la pantalla tiene que
 * poder dibujarse. Un redirect sin explicación es el defecto original visto desde el otro lado.
 *
 * **Por qué por la dirección y no por otra cosa.** Un layout de esta versión de Next no recibe la
 * ruta: se la pasa `proxy.ts` en una cabecera de la petición (ver `PORTAL_PATHNAME_HEADER`). Para
 * que la decisión se pueda leer y probar sin levantar el servidor, la comparación vive acá, pura.
 *
 * La cabecera la escribe `proxy.ts` en cada petición, así que **no es un dato del navegador**: un
 * `x-fotoffice-pathname` que alguien mande a mano se sobreescribe antes de llegar. Y aunque no se
 * sobreescribiera, lo único que se consigue es que el layout dibuje el marco mínimo en vez del
 * completo: la autorización no pasa por acá — la hace cada pantalla, contra la base.
 */

/** La cabecera con la que `proxy.ts` le pasa la ruta pedida a los Server Components. */
export const PORTAL_PATHNAME_HEADER = "x-fotoffice-pathname";

/**
 * Las dos rutas del módulo de coberturas que se mandan por correo.
 *
 * Escritas con el id adentro a propósito: `/portal/coberturas` (la lista, a la que se llega por el
 * menú) **no** entra, y ahí el redirect de siempre sigue siendo lo correcto.
 */
const RUTAS_POR_ENLACE: readonly RegExp[] = [
  /** La invitación a una asignación. Va primero: es más específica que la de abajo. */
  /^\/portal\/coberturas\/asignacion\/[^/]+\/?$/,
  /** La convocatoria publicada. */
  /^\/portal\/coberturas\/[^/]+\/?$/,
];

/**
 * Si esta dirección es una de las que llegan por correo.
 *
 * Sin dirección devuelve `false`: ante la duda, el comportamiento de siempre.
 */
export function esPantallaDeEnlaceDeCorreo(pathname: string | null | undefined): boolean {
  const ruta = pathname?.trim();
  if (!ruta) return false;
  // Una dirección con `?` o `#` llega sin ellos desde `proxy.ts`, pero recortarlos acá hace que la
  // función se pueda llamar con una dirección entera sin sorpresas.
  const limpia = ruta.split(/[?#]/)[0] ?? "";
  return RUTAS_POR_ENLACE.some((r) => r.test(limpia));
}
