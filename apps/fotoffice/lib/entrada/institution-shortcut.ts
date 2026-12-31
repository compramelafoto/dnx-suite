/**
 * El atajo `fotoffice.com/sfpr` y los nombres que ninguna institución puede usar.
 *
 * La dirección pública canónica sigue siendo `/w/<slug>`: ahí viven el formulario de
 * asociarse, los cursos y las reservas, y los enlaces ya repartidos apuntan ahí. El atajo
 * solo la deja escribir sin el `/w/`, que es como se dice por teléfono y como entra en una
 * tarjeta.
 *
 * El costo de esa comodidad es que el primer nivel de la URL pasa a estar compartido entre
 * las pantallas de FotoOffice y los nombres de las instituciones. Una institución llamada
 * `login` volvería el inicio de sesión inalcanzable para todos. De ahí la lista de abajo, y
 * de ahí que no se la mantenga a mano: `institution-shortcut.test.ts` la contrasta contra las
 * carpetas reales de `app/` y falla si alguien agrega una pantalla sin reservar su nombre.
 */

/**
 * Nombres tomados. Salen de dos lugares distintos y por eso conviene leerlos juntos:
 *
 * - Las rutas que existen hoy. El test las verifica una por una.
 * - Nombres que todavía no son rutas pero que se van a querer, o que confunden si los toma
 *   una institución: `admin`, `api`, `app`, `ayuda`, `soporte`, `www`. Reservarlos ahora sale
 *   gratis; recuperarlos después de que una institución los use, no.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  // Rutas reales de la aplicación.
  // Los datos que Claude lee para conectarse (app/.well-known).
  ".well-known",
  "actions",
  "admin",
  "agenda",
  // El formulario de alta de un cliente nuevo, con enlace privado (app/alta/[token]).
  "alta",
  "api",
  "aula",
  "bandeja",
  "bienvenida",
  "c",
  "caja",
  // Capacitaciones del equipo (lib/capacitaciones).
  "capacitaciones",
  // Nombre viejo de Consultas: `next.config.ts` lo redirige a `/consultas` (lib/entrada/redirecciones.ts).
  "captacion",
  "cliente",
  "clientes",
  "coberturas",
  "comunicacion",
  // La pantalla para conectar Claude (app/conectar/claude).
  "conectar",
  "consultas",
  "contratos",
  // El control remoto en el celular de la pantalla del sorteo (app/control-remoto/[id]).
  "control-remoto",
  "correo",
  // El cuestionario que el estudio le manda a su cliente, con enlace privado (app/cuestionario/[token]).
  "cuestionario",
  "courses",
  "cursos",
  "dashboard",
  "digitalizacion",
  "elegir-perfil",
  "equipo",
  // Invitación del estudiante del registro docente (app/estudiantes/invitacion/[token]).
  "estudiantes",
  "evaluaciones",
  // Registro docente (lib/registro-docente).
  "registro-docente",
  // Facturación electrónica con ARCA (lib/invoicing).
  "facturacion",
  // La ruta interna del formulario de consulta para insertar en otra web (lib/service-leads/insertar.ts).
  "formulario-insertado",
  // Fotolibros y Foto carnet, módulos propios desde el plan Base (lib/fotolibro, lib/foto-carnet).
  "foto-carnet",
  // El fotolibro que el estudio comparte con su cliente para aprobarlo (app/fotolibro/[token]).
  "fotolibro",
  "fotolibros",
  // La ruta interna de la galería del cliente, sin el marco del sitio (lib/galerias/ruta-interna.ts).
  "galeria-cliente",
  "galerias",
  "gobierno",
  "imprimir",
  "informes",
  // `/insertar` es la dirección del formulario insertable en el dominio propio de una institución.
  "insertar",
  "instructivos",
  "invitacion",
  "login",
  "members",
  // La cuenta corriente de cada persona del equipo (lib/cuentas).
  "mi-cuenta",
  // «Mi día»: la pantalla de trabajo diario de cada persona del equipo (app/(shell)/mi-dia).
  "mi-dia",
  "onboarding",
  "pedidos",
  // Polaroid: el diseñador de polaroids (lib/polaroid).
  "polaroid",
  "eventos",
  // La galería de la organización que pidió una cobertura, con enlace con clave
  // (app/entrega/[workspaceSlug]/[token]).
  "entrega",
  // Transmisión en vivo (lib/en-vivo).
  "en-vivo",
  "portal",
  // El probador de cuadros dentro del panel (components/probador).
  "probador",
  // La recuperación de tarjetas dentro del panel (lib/recuperacion).
  "recuperacion",
  "portfolios",
  "presupuestos",
  "privacidad",
  "proyectos",
  "recuperar",
  "reservas",
  "sc",
  // La página pública de un sorteo en vivo, la que abre el QR (app/sorteo/[code]).
  "sorteo",
  "sorteos",
  "sponsor",
  "sponsors",
  "soy-socio",
  "terminos",
  // Los cursos en video, públicos (app/tutoriales).
  "tutoriales",
  "ventas",
  "w",
  "website",
  "workspace",

  // Reservados por las dudas, antes de que los tome alguien.
  "app",
  "ayuda",
  "blog",
  "contacto",
  "cuenta",
  "docs",
  "fotoffice",
  "help",
  "legal",
  "precios",
  "public",
  "root",
  "settings",
  "signin",
  "signup",
  "soporte",
  "static",
  "status",
  "support",
  "www",
]);

/** Normaliza como corresponde comparar algo que viene de la URL: sin espacios y en minúsculas. */
function normalizar(slug: string): string {
  return slug.trim().toLowerCase();
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(normalizar(slug));
}

/**
 * Si un nombre candidato se puede asignar a una institución nueva.
 *
 * Un reservado cuenta como TOMADO, igual que uno que ya usa otra institución. Así el bucle que
 * asigna slugs no necesita saber nada del atajo: sigue probando hasta encontrar uno libre, y
 * "Portal" termina siendo `portal-a3f2` en vez de tapar la pantalla `/portal`.
 */
export function isSlugTaken(input: { slug: string; existsInDb: boolean }): boolean {
  return input.existsInDb || isReservedSlug(input.slug);
}

/**
 * A dónde mandar `fotoffice.com/<algo>`, o `null` si no es un atajo.
 *
 * Lo resuelve el middleware, antes de que Next elija una ruta. Se probó primero como una
 * página `app/[workspaceSlug]/page.tsx` y se descartó: un segmento dinámico en la raíz vuelve
 * "página interna" a cualquier dirección de un nivel, y la regla
 * `@next/next/no-html-link-for-pages` empezó a marcar cuatro `<a href>` de pantallas ajenas.
 * Acomodar eso obligaba a editar código que anda —el botón "Limpiar" de caja usa recarga
 * completa a propósito— y un atajo no vale ese precio.
 *
 * Redirige en vez de mostrar el contenido acá mismo: así hay una sola dirección real por
 * institución. Dos URLs con lo mismo confunden a los buscadores y hacen que la gente comparta
 * la mitad de las veces una y la mitad la otra.
 *
 * No consulta la base: si esa institución no existe, `/w/<slug>` responde 404 por su cuenta.
 * Hacer una consulta por cada dirección desconocida solo para adelantar ese 404 sería pagar
 * una ida a la base en el middleware —que corre en TODAS las peticiones— a cambio de nada.
 */
export function institutionShortcutRedirect(pathname: string): string | null {
  // Un solo nivel, el alfabeto de los slugs, sin punto (eso sería un archivo). La barra final
  // se tolera porque la gente la escribe; todo lo demás se descarta en vez de sanearse.
  const match = /^\/([a-z0-9][a-z0-9-]*)\/?$/.exec(pathname);
  const slug = match?.[1];
  if (!slug) return null;
  if (isReservedSlug(slug)) return null;
  return `/w/${slug}`;
}
