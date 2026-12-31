import { MEMBERS_MODULE_KEY } from "@/lib/members/constants";
import { MEMBERSHIP_DUES_MODULE_KEY } from "@/lib/membership/constants";
import { COURSES_SALES_MODULE_KEY } from "@/lib/courses-sales/constants";
import { RAFFLES_MODULE_KEY } from "@/lib/raffles/constants";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import { PORTFOLIO_MODULE_KEY } from "@/lib/portfolio/constants";
import { GOVERNANCE_MODULE_KEY } from "@/lib/governance/constants";
import { SPONSORS_MODULE_KEY } from "@/lib/sponsors/constants";
import { CUANTO_COBRO_SOCIO_MODULE_KEY, RUTA_CUANTO_COBRO_SOCIO } from "@/lib/cuanto-cobro-socio/constants";
import { FOTOLIBROS_SOCIO_MODULE_KEY, RUTA_FOTOLIBROS_SOCIO } from "@/lib/fotolibro/constantes";
import { LIVE_MODULE_KEY, LIVE_PORTAL_PATH } from "@/lib/en-vivo/constantes";

/**
 * El menú del socio, en un solo lugar.
 *
 * El orden y las rutas salen de `docs/fotoffice/ARQUITECTURA-NAVEGACION.md` §5, que es donde se
 * decide qué ve el socio y en qué orden. Este archivo es esa tabla hecha código: si las dos se
 * separan, el documento manda y hay que corregir acá.
 *
 * ── Por qué acá sí decimos "Próximamente" ──
 *
 * El documento tiene dos principios que lo prohíben (P1: un módulo apagado no existe; P2: el
 * menú nunca promete). Se escribieron para el panel administrativo, donde alguien trabaja todos
 * los días: ahí una lista de funciones que no andan es una lista de deudas que se relee cada
 * mañana.
 *
 * El portal es otra cosa. El socio entra cada tanto, y lo que ve tiene que contestarle qué le
 * da la institución a cambio de la cuota. Mostrar lo que viene no es una promesa incómoda: es
 * parte de la respuesta. Queda como excepción de esta superficie, no como cambio de los
 * principios.
 */

export type PortalMenuState =
  /** Tiene pantalla y el módulo está habilitado para esta institución. */
  | "DISPONIBLE"
  /** Está previsto y todavía no se puede usar. Se muestra apagado, con su aviso. */
  | "PROXIMAMENTE";

export type PortalMenuItem = {
  /** Orden del documento. No es el índice del arreglo: deja lugar para insertar en el medio. */
  order: number;
  label: string;
  href: string;
  /** Qué encuentra ahí, en una línea. Es lo que se lee en la portada. */
  description: string;
  icon: PortalIconName;
  /**
   * Módulo que tiene que estar habilitado en la institución. Sin esto, la sección depende solo
   * de que exista la pantalla.
   */
  requiresModule?: string;
  /**
   * Además del módulo, exige que la institución haya encendido las recomendaciones. Son dos
   * interruptores distintos: el módulo de socios puede estar habilitado y la comisión
   * directiva no haber resuelto todavía dar el beneficio.
   */
  requiresRecommendations?: boolean;
  /** Si la pantalla ya existe. Lo que falta construir se muestra como "Próximamente". */
  built: boolean;
  /** Aparece en la barra inferior del teléfono. Como mucho cuatro: es lo que entra sin apretar. */
  primary?: boolean;
};

export type PortalIconName =
  | "home"
  | "card"
  | "wallet"
  | "user"
  | "gift"
  | "calendar"
  | "ticket"
  | "school"
  | "institution"
  | "share"
  | "camera"
  | "tasks"
  | "trophy"
  | "calculator"
  | "book";

/**
 * El mapa del §5 del documento de navegación, con su orden.
 *
 * Las etiquetas y descripciones llevan los marcadores de vocabulario sin resolver
 * (`{persona}`): este catálogo es global y no sabe en qué institución está parado quien mira.
 * `PortalSections`, que sí lo sabe, los resuelve al mostrarlos.
 */
export const PORTAL_MENU: PortalMenuItem[] = [
  {
    order: 10,
    label: "Inicio",
    href: "/portal",
    description: "Tu número, tu categoría y cómo viene tu cuenta.",
    icon: "home",
    built: true,
    primary: true,
  },
  {
    order: 20,
    label: "Mi carnet",
    href: "/portal/carnet",
    description: "Tu credencial con el código que verifica que sos {persona}.",
    icon: "card",
    built: true,
    primary: true,
  },
  {
    order: 30,
    label: "Mis cuotas",
    href: "/portal/cuotas",
    description: "Qué debés, qué pagaste y cómo pagar.",
    icon: "wallet",
    requiresModule: MEMBERSHIP_DUES_MODULE_KEY,
    built: true,
    primary: true,
  },
  {
    order: 40,
    label: "Mi perfil",
    href: "/portal/perfil",
    description: "Tus datos, tus fotos y a qué te dedicás.",
    icon: "user",
    built: true,
    primary: true,
  },
  {
    order: 45,
    label: "Mi portfolio",
    href: "/portal/portfolio",
    description: "Tus fotos, publicadas en el sitio de la institución.",
    icon: "camera",
    requiresModule: PORTFOLIO_MODULE_KEY,
    built: true,
  },
  {
    order: 47,
    label: "¿Cuánto Cobro?",
    href: RUTA_CUANTO_COBRO_SOCIO,
    description: "Calculá el valor de tu hora y cuánto cobrar un trabajo sin regalarlo.",
    icon: "calculator",
    requiresModule: CUANTO_COBRO_SOCIO_MODULE_KEY,
    built: true,
  },
  {
    order: 48,
    label: "Mis fotolibros",
    href: RUTA_FOTOLIBROS_SOCIO,
    description: "Diseñá tus fotolibros con la medida real del pliego, listos para el laboratorio.",
    icon: "book",
    requiresModule: FOTOLIBROS_SOCIO_MODULE_KEY,
    built: true,
  },
  {
    order: 50,
    label: "Beneficios",
    href: "/portal/beneficios",
    description: "Descuentos y convenios con comercios y escuelas.",
    icon: "gift",
    requiresModule: SPONSORS_MODULE_KEY,
    built: true,
  },
  {
    order: 60,
    label: "Reservas",
    href: "/portal/reservas",
    description: "Reservar el salón, el estudio o el coworking.",
    icon: "calendar",
    requiresModule: "bookings",
    built: true,
  },
  {
    order: 65,
    label: "Coberturas",
    href: "/portal/coberturas",
    description: "Las convocatorias abiertas y a qué te anotaste como voluntario.",
    icon: "camera",
    requiresModule: COVERAGES_MODULE_KEY,
    built: true,
  },
  {
    order: 70,
    label: "Sorteos",
    href: "/portal/sorteos",
    description: "El sorteo del mes y los resultados de los anteriores.",
    icon: "ticket",
    requiresModule: RAFFLES_MODULE_KEY,
    built: true,
  },
  {
    order: 80,
    label: "Cursos",
    href: "/portal/cursos",
    description: "Tus cursos y los que te tocan gratis por ser {persona}.",
    icon: "school",
    requiresModule: COURSES_SALES_MODULE_KEY,
    built: true,
  },
  {
    order: 82,
    label: "En vivo",
    href: LIVE_PORTAL_PATH,
    description: "La clase que se está transmitiendo ahora y las grabaciones para mirar cuando quieras.",
    icon: "school",
    requiresModule: LIVE_MODULE_KEY,
    built: true,
  },
  {
    order: 85,
    label: "Concursos",
    href: "/portal/concursos",
    description: "Concursos de FotoRank y maratones de Clickatón abiertos para participar.",
    icon: "trophy",
    built: true,
  },
  {
    order: 90,
    label: "Mis proyectos",
    href: "/portal/proyectos",
    description: "Proponé un proyecto a la comisión, mirá en qué quedó y seguí los proyectos de la institución.",
    icon: "institution",
    requiresModule: GOVERNANCE_MODULE_KEY,
    built: true,
  },
  {
    order: 95,
    label: "Mis tareas",
    href: "/portal/tareas",
    description: "Lo que te encargaron en un proyecto: para cuándo es, contar cómo va y darlo por hecho.",
    icon: "tasks",
    requiresModule: GOVERNANCE_MODULE_KEY,
    built: true,
  },
  {
    order: 100,
    label: "Mis recomendados",
    href: "/portal/recomendados",
    description: "A quién recomendaste y qué cuota te bonificaron.",
    icon: "share",
    requiresModule: MEMBERS_MODULE_KEY,
    requiresRecommendations: true,
    built: true,
  },
];

export type ResolvedPortalItem = PortalMenuItem & { state: PortalMenuState };

/**
 * El menú tal como lo ve esta persona en esta institución.
 *
 * Una sección está disponible cuando **las dos** cosas se cumplen: la pantalla existe y el
 * módulo está habilitado acá. Que exista la pantalla no alcanza — una institución sin Reservas
 * no debería poder entrar a reservar aunque el código esté escrito.
 *
 * Nada se oculta: lo que no está disponible se muestra como "Próximamente". Es la excepción del
 * portal explicada arriba.
 */
export function resolvePortalMenu(
  enabledModuleKeys: ReadonlySet<string>,
  flags: { recommendationsEnabled?: boolean } = {},
): ResolvedPortalItem[] {
  return [...PORTAL_MENU]
    .sort((a, b) => a.order - b.order)
    .map((item) => ({
      ...item,
      state:
        item.built &&
        (!item.requiresModule || enabledModuleKeys.has(item.requiresModule)) &&
        (!item.requiresRecommendations || flags.recommendationsEnabled === true)
          ? "DISPONIBLE"
          : "PROXIMAMENTE",
    }));
}

/** Las que van en la barra inferior del teléfono, ya resueltas. */
export function portalBottomBar(items: ResolvedPortalItem[]): ResolvedPortalItem[] {
  return items.filter((i) => i.primary).slice(0, 4);
}

/**
 * El menú de quien tiene cursos y no es socio: sólo lo suyo y la invitación a asociarse.
 * Ninguna sección de socios aparece, ni siquiera como "Próximamente": no le corresponde.
 */
export function resolveStudentPortalMenu(opciones: { asociarseHref: string | null }): ResolvedPortalItem[] {
  const items: ResolvedPortalItem[] = [
    {
      order: 80,
      label: "Mis cursos",
      href: "/portal/cursos",
      description: "Tus cursos y tu avance.",
      icon: "school",
      built: true,
      primary: true,
      state: "DISPONIBLE",
    },
  ];
  if (opciones.asociarseHref) {
    items.push({
      order: 90,
      label: "Hacete socio",
      href: opciones.asociarseHref,
      description: "Sumate a la institución.",
      icon: "institution",
      built: true,
      primary: true,
      state: "DISPONIBLE",
    });
  }
  return items;
}

/**
 * El menú del estudiante de secundaria vinculado por el registro docente: un solo ítem. Es menor
 * de edad y sólo ve lo suyo; ninguna sección de socios ni de cursos pagos le corresponde.
 */
export function resolveEstudianteDocentePortalMenu(): ResolvedPortalItem[] {
  return [
    {
      order: 10,
      label: "Mis cursos",
      href: "/portal/mis-cursos",
      description: "Tus cursos y los trabajos prácticos de tu docente.",
      icon: "school",
      built: true,
      primary: true,
      state: "DISPONIBLE",
    },
  ];
}
