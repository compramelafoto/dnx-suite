/**
 * Dar, reenviar, regenerar y anular el acceso de una organización a la galería de su evento.
 *
 * **Sin usuario ni contraseña.** La organización recibe un enlace con clave y entra. Pedirle una
 * cuenta a alguien que va a mirar sus fotos una vez, o dos, es ponerle una puerta con llave a una
 * vereda: la mitad no entra y la otra mitad escribe pidiendo que le reseteen la contraseña.
 *
 * **Lo que decide esta pieza y lo que no.** Acá se decide si se puede dar el acceso, si el token
 * que llegó abre algo, y qué se le dice al gestor cuando no. **No** decide si la organización
 * puede ver las fotos hoy: eso lo mira `vistaDeGaleria` con el estado de la entrega, cada vez que
 * la pantalla se dibuja. Por eso una entrega que vuelve a revisión cierra la puerta sin que nadie
 * tenga que anular nada, y la vuelve a abrir al aprobarse.
 *
 * **Todas las respuestas de «no se puede abrir» son la misma.** Token con mala forma, token
 * inexistente, acceso anulado, institución equivocada: `NO_EXISTE`. Si distinguiéramos, cualquiera
 * podría averiguar a fuerza de probar qué enlaces existieron alguna vez y de qué institución son.
 *
 * **Sin clave de enlaces no se da acceso ni se abre ninguno.** Un enlace que no se puede volver a
 * derivar no se puede verificar: valdría cualquier cosa.
 *
 * Módulo con dependencias inyectadas: Prisma entra por `ctx.repo` (lo arma
 * `galeria-acceso-server.ts`), así que el aislamiento por institución y el secreto del token se
 * prueban sin base (ver `galeria-acceso.test.ts`).
 */
import { buildWhatsappUrl } from "@/lib/contact/whatsapp";
import { correoDeGaleria, nombreDeClienteDeGaleria, telefonoDeGaleria } from "@/lib/galerias/compartir";
import { textoWhatsappDeEntrega } from "./galeria-panel-vista";
import { ESTADOS_APROBADOS, type EstadoEntrega } from "./galeria-permisos";
import { hashDeToken, tokenConForma, tokenDeAccesoAGaleria, urlDeEntrega } from "./galeria-enlace";

export type FilaDeAcceso = {
  id: string;
  deliverableId: string;
  workspaceId: string;
  name: string;
  email: string | null;
  phone: string | null;
  tokenHash: string;
  tokenIssuedAt: Date;
  revokedAt: Date | null;
};

export type RepoDeAcceso = {
  /** La entrega SI es de esa institución. Null si no existe o es de otra. */
  leerEntrega: (input: {
    deliverableId: string;
    workspaceId: string;
  }) => Promise<{ status: string } | null>;
  crearAcceso: (fila: Omit<FilaDeAcceso, "revokedAt">) => Promise<void>;
  leerAcceso: (input: {
    accessId: string;
    workspaceId: string;
  }) => Promise<FilaDeAcceso | null>;
  /** Cambia el token. Devuelve cuántas filas cambió. */
  reemitir: (input: {
    accessId: string;
    workspaceId: string;
    tokenHash: string;
    emitidoEn: Date;
  }) => Promise<number>;
  anular: (input: {
    accessId: string;
    workspaceId: string;
    ahora: Date;
  }) => Promise<number>;
  /** Busca por hash DENTRO de la institución del slug: los dos filtros en la misma consulta. */
  buscarPorHash: (input: {
    tokenHash: string;
    workspaceSlug: string;
  }) => Promise<{
    id: string;
    deliverableId: string;
    workspaceId: string;
    revokedAt: Date | null;
  } | null>;
  marcarVisto: (input: {
    accessId: string;
    workspaceId: string;
    ahora: Date;
  }) => Promise<void>;
  /** Con qué se arma la dirección: el slug de la institución y su dominio propio si tiene. */
  datosDeEnlace: (input: {
    workspaceId: string;
  }) => Promise<{ slug: string | null; customDomain: string | null }>;
  /** Pasa la entrega a CERRADO. Si ya estaba cerrada, devuelve 0 y no escribe. */
  cerrarEntrega: (input: {
    deliverableId: string;
    workspaceId: string;
  }) => Promise<number>;
};

export type CtxDeAcceso = {
  workspaceId: string;
  /** La clave para firmar los enlaces. Null cuando no hay ninguna configurada. */
  clave: string | null;
  repo: RepoDeAcceso;
  ahora?: () => Date;
  nuevoId?: () => string;
  appOrigin?: string;
};

export type ResultadoConEnlace = { ok: true; url: string } | { ok: false; error: string };
export type ResultadoDeAlta = { ok: true; accessId: string } | { ok: false; error: string };
export type ResultadoSimple = { ok: true } | { ok: false; error: string };

export type AccesoResuelto =
  | { tipo: "OK"; accessId: string; deliverableId: string; workspaceId: string }
  | { tipo: "NO_EXISTE" };

const M = {
  sinClave:
    "Esta institución todavía no puede mandar enlaces con clave. Avisale a quien administra FOTOFFICE.",
  noExiste: "Esa entrega no se encontró.",
  noAprobada:
    "Todavía no se puede dar el acceso: la entrega no está aprobada. Aprobala y después mandale el enlace.",
  nombre: "Poné a nombre de quién va el acceso.",
  correo: "Ese correo no parece un correo.",
  telefono: "Ese teléfono no parece un teléfono.",
  accesoNoExiste: "Ese acceso no se encontró.",
  anulado: "Ese acceso está anulado. Generá un enlace nuevo si lo querés volver a habilitar.",
  sinTelefono:
    "Ese acceso no tiene teléfono guardado, así que no se puede mandar por WhatsApp. Copiá el enlace o mandalo por correo.",
  yaAnulado: "Ese acceso ya estaba anulado.",
  sinDireccion:
    "No se pudo armar la dirección del enlace: a esta institución le falta su dirección web.",
  guardar: "No se pudo guardar el acceso. Probá de nuevo.",
};

function no(error: string) {
  return { ok: false as const, error };
}

function uuid(): string {
  // `randomUUID` de node:crypto, pero sin importarlo arriba: este módulo lo usa una sola vez y
  // así sigue siendo cargable desde cualquier lado.
  return globalThis.crypto.randomUUID();
}

/** La dirección del enlace de un acceso, derivada de nuevo. */
async function armarUrl(
  ctx: CtxDeAcceso,
  acceso: { id: string; workspaceId: string },
  emitidoEn: Date,
  clave: string,
): Promise<ResultadoConEnlace> {
  const datos = await ctx.repo.datosDeEnlace({ workspaceId: acceso.workspaceId });
  const url = urlDeEntrega({
    customDomain: datos.customDomain,
    appOrigin: ctx.appOrigin ?? "",
    slug: datos.slug,
    token: tokenDeAccesoAGaleria(acceso.id, emitidoEn, clave),
  });
  return url ? { ok: true, url } : no(M.sinDireccion);
}

export async function darAccesoAOng(
  ctx: CtxDeAcceso,
  input: { deliverableId: string; name: string; email?: string | null; phone?: string | null; clientId?: string | null },
): Promise<ResultadoDeAlta> {
  if (!ctx.clave) return no(M.sinClave);

  const nombre = nombreDeClienteDeGaleria(input.name);
  if (!nombre) return no(M.nombre);
  const email = correoDeGaleria(input.email);
  if (email === undefined) return no(M.correo);
  const phone = telefonoDeGaleria(input.phone);
  if (phone === undefined) return no(M.telefono);

  const entrega = await ctx.repo.leerEntrega({
    deliverableId: input.deliverableId,
    workspaceId: ctx.workspaceId,
  });
  if (!entrega) return no(M.noExiste);
  if (!ESTADOS_APROBADOS.includes(entrega.status as EstadoEntrega)) return no(M.noAprobada);

  const ahora = (ctx.ahora ?? (() => new Date()))();
  const id = (ctx.nuevoId ?? uuid)();
  const tokenHash = hashDeToken(tokenDeAccesoAGaleria(id, ahora, ctx.clave));

  try {
    await ctx.repo.crearAcceso({
      id,
      workspaceId: ctx.workspaceId,
      deliverableId: input.deliverableId,
      name: nombre,
      email: email ?? null,
      phone: phone ?? null,
      tokenHash,
      tokenIssuedAt: ahora,
    });
  } catch (e) {
    console.error("[coberturas] dar acceso a la organización falló", {
      codigo: typeof (e as { code?: unknown } | null)?.code === "string" ? (e as { code: string }).code : null,
    });
    return no(M.guardar);
  }

  return { ok: true, accessId: id };
}

export async function enlaceDeOng(ctx: CtxDeAcceso, accessId: string): Promise<ResultadoConEnlace> {
  if (!ctx.clave) return no(M.sinClave);
  const acceso = await ctx.repo.leerAcceso({ accessId, workspaceId: ctx.workspaceId });
  if (!acceso) return no(M.accesoNoExiste);
  if (acceso.revokedAt) return no(M.anulado);
  return armarUrl(ctx, acceso, acceso.tokenIssuedAt, ctx.clave);
}

export async function regenerarEnlaceDeOng(
  ctx: CtxDeAcceso,
  accessId: string,
): Promise<ResultadoConEnlace> {
  if (!ctx.clave) return no(M.sinClave);
  const acceso = await ctx.repo.leerAcceso({ accessId, workspaceId: ctx.workspaceId });
  if (!acceso) return no(M.accesoNoExiste);

  // Si se regenera en el mismo instante en que se emitió, la fecha tiene que avanzar igual: el
  // token sale de la fecha, y una fecha idéntica daría el mismo enlace de siempre.
  const ahora = (ctx.ahora ?? (() => new Date()))();
  const emitidoEn =
    ahora.getTime() <= acceso.tokenIssuedAt.getTime()
      ? new Date(acceso.tokenIssuedAt.getTime() + 1)
      : ahora;

  const filas = await ctx.repo.reemitir({
    accessId,
    workspaceId: ctx.workspaceId,
    tokenHash: hashDeToken(tokenDeAccesoAGaleria(accessId, emitidoEn, ctx.clave)),
    emitidoEn,
  });
  if (filas === 0) return no(M.accesoNoExiste);

  return armarUrl(ctx, acceso, emitidoEn, ctx.clave);
}

/**
 * El enlace de WhatsApp para mandarle el acceso a la organización.
 *
 * No manda nada: devuelve la dirección `wa.me` que el gestor abre. Mandar por WhatsApp es un acto
 * de una persona, con su propio teléfono, y no algo que el sistema haga por su cuenta.
 */
export async function whatsappDeOng(
  ctx: CtxDeAcceso,
  accessId: string,
  datos: { evento: string; institucion: string | null },
): Promise<ResultadoConEnlace> {
  if (!ctx.clave) return no(M.sinClave);
  const acceso = await ctx.repo.leerAcceso({ accessId, workspaceId: ctx.workspaceId });
  if (!acceso) return no(M.accesoNoExiste);
  if (acceso.revokedAt) return no(M.anulado);
  if (!acceso.phone) return no(M.sinTelefono);

  const enlace = await armarUrl(ctx, acceso, acceso.tokenIssuedAt, ctx.clave);
  if (!enlace.ok) return enlace;

  const url = buildWhatsappUrl(
    acceso.phone,
    textoWhatsappDeEntrega({
      nombre: acceso.name,
      evento: datos.evento,
      institucion: datos.institucion,
      url: enlace.url,
    }),
  );
  return url ? { ok: true, url } : no(M.sinTelefono);
}

/**
 * Mandar el enlace **cierra la entrega**: es lo que cierra el circuito de la cobertura.
 *
 * Si ya estaba cerrada no toca nada —ni la fecha de modificación—, así que reenviar el enlace no
 * ensucia el historial ni parece un cambio que nadie hizo.
 */
export async function marcarEnlaceMandado(
  ctx: CtxDeAcceso,
  accessId: string,
): Promise<ResultadoSimple> {
  const acceso = await ctx.repo.leerAcceso({ accessId, workspaceId: ctx.workspaceId });
  if (!acceso) return no(M.accesoNoExiste);

  await ctx.repo.cerrarEntrega({
    deliverableId: acceso.deliverableId,
    workspaceId: ctx.workspaceId,
  });
  return { ok: true };
}

export async function anularAccesoDeOng(
  ctx: CtxDeAcceso,
  accessId: string,
): Promise<ResultadoSimple> {
  const ahora = (ctx.ahora ?? (() => new Date()))();
  const filas = await ctx.repo.anular({ accessId, workspaceId: ctx.workspaceId, ahora });
  if (filas === 0) return no(M.yaAnulado);
  return { ok: true };
}

/**
 * Qué abre el token que llegó por la dirección. Lo usa la ruta pública de la organización.
 *
 * Deja registrada la visita (primera y última), que es lo que el gestor ve en su panel: saber que
 * la organización entró es la mitad de la tranquilidad de haber entregado.
 */
export async function resolverAccesoPorToken(
  ctx: Pick<CtxDeAcceso, "clave" | "repo" | "ahora">,
  workspaceSlug: string,
  token: string,
  opciones: { registrarVisita?: boolean } = {},
): Promise<AccesoResuelto> {
  if (!ctx.clave) return { tipo: "NO_EXISTE" };
  if (!tokenConForma(token)) return { tipo: "NO_EXISTE" };
  if (!workspaceSlug.trim()) return { tipo: "NO_EXISTE" };

  const acceso = await ctx.repo.buscarPorHash({
    tokenHash: hashDeToken(token),
    workspaceSlug: workspaceSlug.trim(),
  });
  if (!acceso || acceso.revokedAt) return { tipo: "NO_EXISTE" };

  // El gestor que abre el enlace para ver cómo quedó no es la organización entrando: si contara,
  // el panel diría «ya la vieron» cuando todavía no la mandó.
  if (opciones.registrarVisita !== false) {
    const ahora = (ctx.ahora ?? (() => new Date()))();
    await ctx.repo.marcarVisto({
      accessId: acceso.id,
      workspaceId: acceso.workspaceId,
      ahora,
    });
  }

  return {
    tipo: "OK",
    accessId: acceso.id,
    deliverableId: acceso.deliverableId,
    workspaceId: acceso.workspaceId,
  };
}
