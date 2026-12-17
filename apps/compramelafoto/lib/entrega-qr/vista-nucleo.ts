/**
 * QR único de entrega: arma la «vista» (lo que recibe cada actor al escanear) sin Prisma ni
 * `server-only`, con las dependencias inyectadas para poder probarla. `vista.ts` la conecta con la
 * base, la sesión y las cookies reales.
 */
import {
  accionesPermitidas,
  actorDelQr,
  efectoDeAbrir,
  nombreAbreviado,
  veDisenos,
  veFotos,
  type Accion,
  type Actor,
  type Paso,
  type DatosParaActor,
  type TipoDePedido,
} from "./reglas";
import { idDelPedido } from "./servicio-nucleo";
import type { PedidoDelSobre, ResultadoDelCodigo } from "./resolver";

export type SesionDelQr = {
  id: number;
  role: string;
  email: string | null;
  emailVerifiedAt: Date | null;
  labId?: number | null;
};

export type DescargasDelCliente = { url: string } | { vencidas: true };

/** Lo que recibe el navegador. Nunca lleva correo, teléfono ni total. */
export type VistaDelSobre = {
  actor: Actor;
  acciones: Accion[];
  codigo: string;
  textoDelEstado: string;
  /** Paso unificado del pedido (el que ya ve el estado: no es dato sensible). */
  paso: Paso;
  fotografo: string;
  /** Alumno (escolar) o cliente (común), abreviado si el que escanea no tiene sesión. */
  nombre: string;
  /** null para el que escanea sin sesión (o sin derecho): sólo ve el estado. */
  detalle: null | {
    tipo: TipoDePedido;
    alumno: string | null;
    cliente: string;
    curso: string | null;
    escuela: string | null;
    album: string | null;
    pedido: number | null;
    contenido: string;
    fotos: Array<{ photoId: number; tipos: string[] }>;
    disenos: number[];
    dondeRetirar: PedidoDelSobre["dondeRetirar"];
    /** Pedido común que retira el cliente en el laboratorio (ya pagado: el lab no cobra). */
    retiraCliente: boolean;
    /** «En poder de la escuela»: nombre abreviado de quien lo recibió y cuándo (ISO). */
    enEscuela: { nombre: string; at: string } | null;
    /** Sólo para el cliente con digitales: enlace al centro de descargas, o «vencidas». */
    descargas: DescargasDelCliente | null;
  };
};

export type DepsDeVista = {
  resolver(codigo: string): Promise<ResultadoDelCodigo>;
  sesion(): Promise<SesionDelQr | null>;
  /** schoolIds donde el usuario es organizador ACTIVE de esa escuela. */
  escuelasOrganizadas(userId: number, schoolId: number): Promise<number[]>;
  /** Cookie `lab_lote_<batchId>` del pedido, ya leída y comparada con el lote. */
  cookieDelLoteValida(p: PedidoDelSobre): boolean;
  registrarEnEscuela(p: PedidoDelSobre, userId: number, mover: boolean): Promise<{ registrado: boolean }>;
  enEscuelaDe(tipo: TipoDePedido, id: number): Promise<{ nombre: string; at: Date } | null>;
  descargasDe(o: { orderId: number; albumId: number }): Promise<DescargasDelCliente>;
  /** Celular del equipo de la cookie `equipo_cel`: vigente (sin baja ni vencido) o null. */
  equipoDeLaCookie(): Promise<{ id: number; fotografoId: number; nombre: string } | null>;
};

export type ContextoDelSobre = {
  p: PedidoDelSobre;
  actor: Actor;
  sesion: SesionDelQr | null;
  /** Sólo cuando `actor === "EQUIPO"`: el celular que escaneó. */
  dispositivo: { id: number; nombre: string } | null;
};

/** Resuelve el código y decide quién es el que escanea. No toca nada. */
export async function contextoDelSobreCon(
  deps: DepsDeVista,
  codigo: string,
): Promise<ContextoDelSobre | "INVALIDO" | "SIN_SECRETO"> {
  const r = await deps.resolver(codigo);
  if (!r) return "INVALIDO";
  if ("sinSecreto" in r) return "SIN_SECRETO";
  const sesion = await deps.sesion();
  const emailVerificado = sesion?.emailVerifiedAt != null;
  const escuelasDeLaSesion =
    sesion && r.schoolId != null ? await deps.escuelasOrganizadas(sesion.id, r.schoolId) : [];
  const equipo = await deps.equipoDeLaCookie();
  const datos: DatosParaActor = {
    sesion: sesion
      ? { id: sesion.id, role: sesion.role, email: sesion.email, emailVerificado, labId: sesion.labId ?? null }
      : null,
    duenoId: r.duenoId,
    comprador: r.comprador,
    schoolId: r.schoolId,
    escuelasDeLaSesion,
    lab: { labId: r.interno.labId, cookieValida: deps.cookieDelLoteValida(r) },
    equipo: equipo ? { fotografoId: equipo.fotografoId } : null,
  };
  const actor = actorDelQr(datos);
  // El celular sólo cuenta si fue lo que decidió el actor (no el de otro fotógrafo).
  const dispositivo = actor === "EQUIPO" && equipo ? { id: equipo.id, nombre: equipo.nombre } : null;
  return { p: r, actor, sesion, dispositivo };
}

/** Quién queda en el historial: la cuenta; el laboratorio con sólo el enlace y el cliente sin cuenta, nadie. */
export function userIdParaElHistorial(actor: Actor, p: PedidoDelSobre, sesion: SesionDelQr | null): number | null {
  // El celular del equipo no es ninguna cuenta: aunque haya otra sesión abierta, no queda su id.
  if (actor === "EQUIPO") return null;
  if (!sesion) return null;
  if (actor === "LAB") return p.interno.labId != null && sesion.labId === p.interno.labId ? sesion.id : null;
  return sesion.id;
}

/** Arma lo que viaja al navegador según el actor. */
export async function armarVistaCon(deps: DepsDeVista, p: PedidoDelSobre, actor: Actor): Promise<VistaDelSobre> {
  const nombreCompleto = p.alumno?.trim() || p.cliente;
  if (actor === "ANONIMO") {
    return {
      actor,
      acciones: [],
      codigo: p.codigo,
      textoDelEstado: p.textoDelEstado,
      paso: p.reglas.paso,
      fotografo: p.fotografo,
      nombre: nombreAbreviado(nombreCompleto),
      detalle: null,
    };
  }
  const id = idDelPedido(p);
  let registro: { nombre: string; at: Date } | null = null;
  if (p.tipo !== "COMUN" && id != null) {
    try {
      registro = await deps.enEscuelaDe(p.tipo, id);
    } catch (err) {
      // Historial complementario (p. ej. tabla sin migrar): la vista se muestra igual.
      console.warn("[entrega-qr] no se pudo leer el historial de la escuela", err);
    }
  }
  const descargas =
    actor === "CLIENTE" && p.orderConDigitales ? await deps.descargasDe(p.orderConDigitales) : null;
  return {
    actor,
    acciones: accionesPermitidas(actor, p.reglas),
    codigo: p.codigo,
    textoDelEstado: p.textoDelEstado,
    paso: p.reglas.paso,
    fotografo: p.fotografo,
    nombre: nombreCompleto,
    detalle: {
      tipo: p.tipo,
      alumno: p.alumno,
      cliente: p.cliente,
      curso: p.curso,
      escuela: p.escuela,
      album: p.album,
      pedido: p.pedido,
      contenido: p.contenido,
      fotos: veFotos(actor) ? p.fotos : [],
      disenos: veDisenos(actor) ? p.disenos : [],
      dondeRetirar: p.dondeRetirar,
      retiraCliente: p.reglas.retiraCliente,
      enEscuela: registro ? { nombre: nombreAbreviado(registro.nombre), at: registro.at.toISOString() } : null,
      descargas,
    },
  };
}

/** La vista del código. Con `abrir`, un organizador de la escuela con sesión deja registrado «en poder de la escuela». */
export async function vistaDelSobreCon(
  deps: DepsDeVista,
  codigo: string,
  ctx: { abrir: boolean },
): Promise<VistaDelSobre | "INVALIDO" | "SIN_SECRETO"> {
  const c = await contextoDelSobreCon(deps, codigo);
  if (typeof c === "string") return c;
  let { p } = c;
  if (ctx.abrir && c.sesion) {
    const efecto = efectoDeAbrir(c.actor, p.reglas);
    if (efecto.registrarEnEscuela) {
      let registrado = false;
      try {
        ({ registrado } = await deps.registrarEnEscuela(p, c.sesion.id, efecto.moverAParaEntregar));
      } catch (err) {
        console.warn("[entrega-qr] no se pudo registrar «en poder de la escuela»", err);
      }
      if (registrado && efecto.moverAParaEntregar) {
        // Cambió de paso: se vuelve a leer para devolver el estado de ahora.
        const nuevo = await deps.resolver(codigo);
        if (nuevo && !("sinSecreto" in nuevo)) p = nuevo;
      }
    }
  }
  return armarVistaCon(deps, p, c.actor);
}
