/**
 * «Imprimir y entregar»: una sola lista con los pedidos de eventos (la API de «Impresiones») y los de
 * colegios (la de «Pedidos escolares»). Sin Prisma ni `server-only`: corre en el navegador y se prueba
 * con node:test. Los pasos salen de las mismas funciones que usan las dos pantallas actuales.
 */
import {
  faseDelLote, pasoDeLaEntrada, textoDeCopiasDelPanel, textoDeLaFase,
  type AlbumDelPedido, type DatosDelPanel, type EntradaDelPanel, type LoteDelPanel, type PedidoDelPanel,
} from "@/lib/print-batches/panel";
import type { EstadoLote } from "@/lib/print-batches/reglas";
import { pasoDeEscolar } from "@/lib/entrega-qr/pasos";
import { textoCurso, type UbicacionEnEmbudo } from "@/lib/schools/embudo-pedidos-escolares";

export type PasoUnico = "PARA_IMPRIMIR" | "EN_LABORATORIO" | "LISTOS" | "ENTREGADOS";
/** Lo que pasa antes de poder imprimir (sólo en colegios). */
export type Previo = "POR_ELEGIR" | "PARA_REVISAR" | "ESPERANDO_CAMBIOS";
export type Lugar = { clave: string; nombre: string; tipo: "COLEGIO" | "EVENTO" };
export type LoteDeLaFila = { clave: string; nombre: string; laboratorio: string | null; fase: string; armadoSinMandar: boolean };

export type FilaUnica = {
  clave: string;
  origen: "COMUN" | "ESCOLAR";
  /** El `Order.id` que se imprime. En colegios es el pedido del canje; null si todavía no hay. */
  pedidoId: number | null;
  nombre: string;
  lugar: Lugar;
  album: { id: number | null; titulo: string };
  curso: string | null;
  detalle: string;
  /** null mientras está en un paso previo. */
  paso: PasoUnico | null;
  previo: Previo | null;
  /** Al cliente ya se le avisó que puede retirar (sólo tiene sentido en «Listos»). */
  avisado: boolean;
  lote: LoteDeLaFila | null;
  /** Por qué no se puede imprimir. */
  motivo: string | null;
  /** Pedido de la tienda sin nada que el sistema pueda mandar: se imprime aparte. */
  aparte: boolean;
  esPrueba: boolean;
  /** Desde cuándo está para imprimir (texto ISO); null si no se sabe, y entonces nunca se oculta por viejo. */
  desde: string | null;
  buscable: string[];
};

type Avance = { printBatchName: string | null; sentToPrintAt: string | null; printedAt: string | null; deliveredAt: string | null };

/** Lo que se lee de `GET /api/fotografo/school-orders`. */
export type PedidoEscolar = {
  kind: "TIENDA_ESCOLAR" | "PACK_EXTERNO" | "COMPRA_APARTE";
  id: number;
  redemptionOrderId?: number | null;
  buyerEmail: string;
  buyerName: string | null;
  buyerPhone: string | null;
  studentFirstName: string | null;
  studentLastName: string | null;
  createdAt: string;
  /** Cuándo se eligieron las fotos (el pedido del canje); sólo con `?completo=1`. */
  canjeadoAt?: string | null;
  isDemo?: boolean;
  /** Preventa de prueba de la tienda escolar. */
  isTest?: boolean;
  paso: UbicacionEnEmbudo;
  disenos: Array<Avance & { id: number; approvedAt?: string | null }>;
  copias?: Avance | null;
  album: { id: number; title: string; school: { id: number; name: string } | null } | null;
  schoolCourse: { name: string; division: string | null } | null;
};

/** Lo que se lee de `GET /api/fotografo/escolar/lotes`. */
export type LoteEscolar = {
  nombre: string;
  envio: { laboratorio: string | null; estado: EstadoLote; labAbrioAt: string | null; labDescargoAt: string | null } | null;
};

const PREVIOS: Partial<Record<UbicacionEnEmbudo, Previo>> = {
  POR_CANJEAR: "POR_ELEGIR",
  REVISAR_DISENO: "PARA_REVISAR",
  CAMBIOS_PEDIDOS: "ESPERANDO_CAMBIOS",
};
const LOTE_VIEJO = "Mandado antes, por fuera del sistema";

const textos = (...v: Array<string | number | null | undefined>): string[] =>
  v.filter((x) => x != null && x !== "").map(String);

function lugarDelEscolar(album: PedidoEscolar["album"]): Lugar {
  const nombre = album?.school?.name?.trim() || album?.title || "Sin colegio";
  // Escuela con id 0: la escribió la importación, no está vinculada. Se agrupa por álbum.
  if (album?.school?.id) return { clave: `escuela-${album.school.id}`, nombre, tipo: "COLEGIO" };
  return { clave: album ? `album-${album.id}` : "sin-colegio", nombre, tipo: "COLEGIO" };
}

/** El lote de un pedido escolar: primero el de lo que todavía se está imprimiendo. */
function loteDelEscolar(o: PedidoEscolar, lotes: ReadonlyMap<string, LoteEscolar>): LoteDeLaFila | null {
  const conLote = [...o.disenos, ...(o.copias ? [o.copias] : [])].filter((a) => a.printBatchName);
  const nombre = (conLote.find((a) => !a.printedAt) ?? conLote[0])?.printBatchName;
  if (!nombre) return null;
  const envio = lotes.get(nombre)?.envio ?? null;
  return {
    clave: `escolar-${nombre}`, nombre, laboratorio: envio?.laboratorio ?? null,
    fase: envio ? textoDeLaFase(faseDelLote({ ...envio, porFuera: false })) : LOTE_VIEJO,
    armadoSinMandar: false,
  };
}

function detalleDelEscolar(o: PedidoEscolar): string {
  if (o.kind === "COMPRA_APARTE") return "Copias compradas aparte";
  if (o.disenos.length) return o.disenos.length === 1 ? "Librito" : `${o.disenos.length} libritos`;
  return o.copias ? "Copias" : "";
}

function filaEscolar(o: PedidoEscolar, lotes: ReadonlyMap<string, LoteEscolar>): FilaUnica | null {
  if (o.paso === "PAGO_PENDIENTE" || o.paso === "CANCELADO") return null;
  const previo = PREVIOS[o.paso] ?? null;
  const unificado = pasoDeEscolar(o.paso);
  const paso: PasoUnico | null = previo
    ? null
    : unificado === "EN_LABORATORIO" ? "EN_LABORATORIO"
    : unificado === "PARA_ENTREGAR" ? "LISTOS"
    : unificado === "ENTREGADO" ? "ENTREGADOS"
    : "PARA_IMPRIMIR";
  const nombre = [o.studentFirstName, o.studentLastName].filter(Boolean).join(" ").trim() || o.buyerName || o.buyerEmail || "Sin nombre";
  const lugar = lugarDelEscolar(o.album);
  const curso = textoCurso(o.schoolCourse);
  const loteDeAlgunaPieza = loteDelEscolar(o, lotes);
  // Con piezas ya mandadas y otras sin mandar, el pedido espera afuera del lote: adentro no se vería.
  const lote = paso === "PARA_IMPRIMIR" ? null : loteDeAlgunaPieza;
  const yaFue = paso === "PARA_IMPRIMIR" && loteDeAlgunaPieza ? `una parte ya fue en ${loteDeAlgunaPieza.nombre}` : null;
  const aprobados = o.disenos.map((d) => d.approvedAt).filter((d): d is string => Boolean(d)).sort();
  return {
    clave: `${o.kind}-${o.id}`, origen: "ESCOLAR", pedidoId: o.redemptionOrderId ?? null, nombre, lugar,
    album: { id: o.album?.id ?? null, titulo: o.album?.title ?? "" },
    curso, detalle: textos(detalleDelEscolar(o), yaFue).join(" · "), paso, previo,
    avisado: o.paso === "LISTO_PARA_RETIRAR", lote, motivo: null,
    aparte: o.kind === "TIENDA_ESCOLAR" && paso === "PARA_IMPRIMIR" && o.disenos.length === 0 && !o.copias,
    esPrueba: Boolean(o.isDemo || o.isTest),
    // Nunca la fecha del pack: una preventa puede pagarse meses antes de elegir.
    desde: aprobados.at(-1) ?? o.canjeadoAt ?? null,
    buscable: textos(nombre, o.buyerName, o.buyerEmail, o.buyerPhone, o.id, o.redemptionOrderId, lugar.nombre, o.album?.title, curso, loteDeAlgunaPieza?.nombre, loteDeAlgunaPieza?.laboratorio),
  };
}

function lugarDelComun(album: string, info: AlbumDelPedido | null | undefined, delColegio: ReadonlyMap<number, Lugar>): Lugar {
  if (info?.escuela) return { clave: `escuela-${info.escuela.id}`, nombre: info.escuela.nombre, tipo: "COLEGIO" };
  const conocido = info ? delColegio.get(info.id) : undefined;
  return conocido ?? { clave: info ? `album-${info.id}` : `titulo-${album}`, nombre: album, tipo: "EVENTO" };
}

/** Un pedido que llegó por las dos fuentes. `coincide`: las dos lo tienen en el mismo paso. */
export type Repetido = { pedidoId: number; coincide: boolean };

/** Las dos fuentes en una lista. De los repetidos queda el escolar. */
export function juntarFilas(f: {
  comunes: DatosDelPanel;
  escolares: PedidoEscolar[];
  lotesEscolares: LoteEscolar[];
}): { filas: FilaUnica[]; repetidos: Repetido[] } {
  const lotes = new Map(f.lotesEscolares.map((l) => [l.nombre, l]));
  const filas = f.escolares.map((o) => filaEscolar(o, lotes)).filter((x): x is FilaUnica => x != null);
  const pasosEscolares = new Map<number, Array<PasoUnico | null>>();
  for (const x of filas) if (x.pedidoId != null) pasosEscolares.set(x.pedidoId, [...(pasosEscolares.get(x.pedidoId) ?? []), x.paso]);
  const delColegio = new Map(filas.flatMap((x) => (x.album.id != null ? [[x.album.id, x.lugar] as const] : [])));
  const repetidos = new Map<number, Repetido>();

  const sumar = (p: PedidoDelPanel | EntradaDelPanel, clave: string, propio: Pick<FilaUnica, "paso" | "avisado" | "lote" | "motivo" | "desde">, extra: string[]) => {
    const enColegios = p.albumOrderId != null ? pasosEscolares.get(p.albumOrderId) : undefined;
    if (p.albumOrderId != null && enColegios) {
      const coincide = enColegios.includes(propio.paso) && (repetidos.get(p.albumOrderId)?.coincide ?? true);
      repetidos.set(p.albumOrderId, { pedidoId: p.albumOrderId, coincide });
      return;
    }
    const lugar = lugarDelComun(p.album, p.albumInfo, delColegio);
    filas.push({
      clave, origen: "COMUN", pedidoId: p.albumOrderId, nombre: p.cliente, lugar,
      album: { id: p.albumInfo?.id ?? null, titulo: p.album }, curso: null, detalle: textoDeCopiasDelPanel(p.copias),
      previo: null, aparte: false, esPrueba: false, ...propio,
      buscable: textos(p.cliente, p.albumOrderId, p.album, lugar.nombre, propio.lote?.nombre, propio.lote?.laboratorio, ...extra),
    });
  };

  for (const p of f.comunes.paraImprimir) {
    sumar(p, `comun-${p.albumOrderId}`, { paso: "PARA_IMPRIMIR", avisado: false, lote: null, motivo: p.motivo, desde: p.pagadoAt }, textos(p.email, p.telefono));
  }
  for (const l of f.comunes.lotes) {
    if (l.estado === "ANULADO") continue;
    const lote = loteDelComun(l);
    for (const e of l.entradas) {
      sumar(e, `entrada-${e.id}`, {
        // `null` acá es un pedido ya entregado de un lote que sigue abierto.
        paso: pasoDeLaEntrada(l, e) ?? "ENTREGADOS",
        avisado: e.estadoPedido === "READY_TO_PICKUP" && !l.porFuera,
        lote, motivo: null, desde: l.createdAt,
      }, []);
    }
  }
  return { filas, repetidos: [...repetidos.values()] };
}

function loteDelComun(l: LoteDelPanel): LoteDeLaFila {
  return {
    clave: `comun-${l.id}`, nombre: l.nombre, laboratorio: l.laboratorio,
    fase: textoDeLaFase(faseDelLote(l)), armadoSinMandar: l.estado === "ARMADO",
  };
}
