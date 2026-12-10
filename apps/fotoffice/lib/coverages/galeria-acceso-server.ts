import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { sitioDelWorkspace } from "@/lib/presupuestos/sitio";
import { resolverClaveDeEnlace } from "./galeria-enlace";
import type { CtxDeAcceso, RepoDeAcceso } from "./galeria-acceso";
import type { AccesoParaPanel } from "./galeria-panel-vista";

/**
 * Prisma para el acceso de la organización a su galería. Toda la lógica vive en
 * `galeria-acceso.ts`; acá sólo están las consultas, igual que en
 * `acceso-por-enlace-server.ts`.
 *
 * **Los dos filtros van en el mismo `where`.** La institución no se chequea después de traer la
 * fila: va en la consulta. Un acceso de otra institución no vuelve «sin permiso», directamente no
 * aparece.
 *
 * **`buscarPorHash` resuelve la institución desde el slug de la dirección**, no desde la sesión
 * —en la ruta pública no hay sesión—, y busca el hash DENTRO de esa institución. Por eso un token
 * de Foto Positiva no abre nada en la dirección de otra institución.
 */
export const repoDeAcceso: RepoDeAcceso = {
  leerEntrega: async ({ deliverableId, workspaceId }) =>
    prisma.coverageDeliverable.findFirst({
      where: { id: deliverableId, coverage: { workspaceId } },
      select: { status: true },
    }),

  crearAcceso: async (fila) => {
    await prisma.coverageGalleryAccess.create({
      data: {
        id: fila.id,
        workspaceId: fila.workspaceId,
        deliverableId: fila.deliverableId,
        name: fila.name,
        email: fila.email,
        phone: fila.phone,
        tokenHash: fila.tokenHash,
        tokenIssuedAt: fila.tokenIssuedAt,
      },
      select: { id: true },
    });
  },

  leerAcceso: async ({ accessId, workspaceId }) =>
    prisma.coverageGalleryAccess.findFirst({
      where: { id: accessId, workspaceId },
      select: {
        id: true,
        deliverableId: true,
        workspaceId: true,
        name: true,
        email: true,
        phone: true,
        tokenHash: true,
        tokenIssuedAt: true,
        revokedAt: true,
      },
    }),

  reemitir: async ({ accessId, workspaceId, tokenHash, emitidoEn }) => {
    const { count } = await prisma.coverageGalleryAccess.updateMany({
      where: { id: accessId, workspaceId },
      data: { tokenHash, tokenIssuedAt: emitidoEn, revokedAt: null },
    });
    return count;
  },

  anular: async ({ accessId, workspaceId, ahora }) => {
    // `revokedAt: null` en el `where`: anular dos veces no mueve la fecha original.
    const { count } = await prisma.coverageGalleryAccess.updateMany({
      where: { id: accessId, workspaceId, revokedAt: null },
      data: { revokedAt: ahora },
    });
    return count;
  },

  buscarPorHash: async ({ tokenHash, workspaceSlug }) => {
    // aislamiento: ésta es la que AVERIGUA de qué institución estamos hablando, a partir del slug
    // de la dirección. No puede filtrar por workspace porque es la que lo resuelve. Todo lo que
    // se consulta después lleva el `workspaceId` que devolvió, empezando por la línea de abajo.
    const branding = await prisma.fotofficeWorkspaceBranding.findUnique({
      where: { publicSlug: workspaceSlug },
      select: { workspaceId: true },
    });
    // Una institución que no existe se corta acá: no se busca el hash en ninguna otra.
    if (!branding) return null;

    return prisma.coverageGalleryAccess.findFirst({
      where: { tokenHash, workspaceId: branding.workspaceId },
      select: { id: true, deliverableId: true, workspaceId: true, revokedAt: true },
    });
  },

  marcarVisto: async ({ accessId, workspaceId, ahora }) => {
    // La primera visita se guarda una sola vez; la última, siempre. Las dos llevan el
    // `workspaceId` que resolvió `buscarPorHash`, aunque el id ya sea único: el filtro va en la
    // consulta y no en la confianza de que el id vino del lugar correcto.
    await prisma.coverageGalleryAccess.updateMany({
      where: { id: accessId, workspaceId, firstSeenAt: null },
      data: { firstSeenAt: ahora },
    });
    await prisma.coverageGalleryAccess.updateMany({
      where: { id: accessId, workspaceId },
      data: { lastSeenAt: ahora },
    });
  },

  datosDeEnlace: async ({ workspaceId }) => {
    const sitio = await sitioDelWorkspace(workspaceId);
    return { slug: sitio?.slug ?? null, customDomain: sitio?.customDomain ?? null };
  },

  cerrarEntrega: async ({ deliverableId, workspaceId }) => {
    // `status: { not: "CERRADO" }` en el `where`: reenviar el enlace no mueve `updatedAt` ni deja
    // un cambio en el historial que nadie hizo.
    const { count } = await prisma.coverageDeliverable.updateMany({
      where: { id: deliverableId, status: { not: "CERRADO" }, coverage: { workspaceId } },
      data: { status: "CERRADO" },
    });
    return count;
  },
};

/** El contexto listo para usar desde una acción del gestor. */
export function ctxDeAcceso(workspaceId: string): CtxDeAcceso {
  return {
    workspaceId,
    clave: resolverClaveDeEnlace(),
    repo: repoDeAcceso,
    appOrigin: appUrl(),
  };
}

/** El contexto de la ruta pública: no hay sesión ni institución conocida de antemano. */
export function ctxPublicoDeAcceso() {
  return { clave: resolverClaveDeEnlace(), repo: repoDeAcceso };
}

/**
 * Deja registrada una descarga de foto suelta. Anular el acceso no borra estas filas.
 *
 * El acceso se vuelve a buscar con su institución antes de escribir: así el id que llegó por la
 * dirección no alcanza para ensuciar el registro de otra institución.
 */
export async function registrarDescarga(input: {
  accessId: string;
  workspaceId: string;
  imageKey: string;
  size: "ORIGINAL" | "LIVIANA";
}): Promise<void> {
  const acceso = await prisma.coverageGalleryAccess.findFirst({
    where: { id: input.accessId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!acceso) return;

  // aislamiento: `CoverageGalleryDownload` no tiene columna de institución —cuelga del acceso, que
  // sí la tiene— y la fila del acceso se acaba de leer con su `workspaceId` tres líneas arriba. Es
  // el segundo tipo que esta barrera nombra como legítimo: escribir una fila que ya se leyó bajo
  // el filtro.
  await prisma.coverageGalleryDownload.create({
    data: { accessId: acceso.id, imageKey: input.imageKey, size: input.size },
    select: { id: true },
  });
}

/**
 * La entrega con lo que necesita el visor, filtrada por institución.
 *
 * La usan la ruta pública de la organización y la de descarga: las dos conocen la institución
 * porque la resolvió el token, y se la pasan acá para que el filtro vaya en la consulta.
 */
export async function leerEntregaDeGaleria(input: {
  deliverableId: string;
  workspaceId: string;
}): Promise<
  | {
      id: string;
      status: string;
      url: string | null;
      externalAlbumUri: string | null;
      externalAlbumKey: string | null;
      downloadSize: string;
    }
  | null
> {
  return prisma.coverageDeliverable.findFirst({
    // `kind` también: la pantalla del portal ya filtraba por GALERIA y esta consulta no, así que
    // con el id a mano se podía pedir una foto de una entrega de OTRO tipo de la misma
    // institución. No es una fuga —es su institución— pero la pantalla y la API tienen que decir
    // lo mismo, y esta ruta sirve galerías.
    where: {
      id: input.deliverableId,
      kind: "GALERIA",
      coverage: { workspaceId: input.workspaceId },
    },
    select: {
      id: true,
      status: true,
      url: true,
      externalAlbumUri: true,
      externalAlbumKey: true,
      downloadSize: true,
    },
  });
}

/**
 * Cómo se llama el evento y la institución, para el texto del correo y del WhatsApp.
 *
 * El título sale del pedido si existe —es como lo escribió la organización— y si no, del de la
 * cobertura.
 */
export async function datosDeEventoDeEntrega(input: {
  deliverableId: string;
  workspaceId: string;
}): Promise<{ evento: string; institucion: string | null } | null> {
  const entrega = await prisma.coverageDeliverable.findFirst({
    where: { id: input.deliverableId, coverage: { workspaceId: input.workspaceId } },
    select: {
      coverage: { select: { title: true, request: { select: { eventTitle: true } } } },
    },
  });
  if (!entrega) return null;

  const sitio = await sitioDelWorkspace(input.workspaceId);
  return {
    evento: entrega.coverage.request?.eventTitle?.trim() || entrega.coverage.title,
    institucion: sitio?.nombre ?? null,
  };
}

/** Los accesos de una entrega, para el panel del gestor. */
export async function listarAccesosDeEntrega(input: {
  workspaceId: string;
  deliverableId: string;
}): Promise<AccesoParaPanel[]> {
  const filas = await prisma.coverageGalleryAccess.findMany({
    where: { deliverableId: input.deliverableId, workspaceId: input.workspaceId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      revokedAt: true,
      firstSeenAt: true,
      lastSeenAt: true,
      createdAt: true,
      _count: { select: { descargas: true } },
    },
  });

  return filas.map((f) => ({
    id: f.id,
    nombre: f.name,
    email: f.email,
    phone: f.phone,
    anuladoEn: f.revokedAt,
    primeraVez: f.firstSeenAt,
    ultimaVez: f.lastSeenAt,
    descargas: f._count.descargas,
  }));
}
