"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Card from "@/components/ui/Card";
import { DsEmptyState } from "@/components/ui/DsEmptyState";
import { DsDashboardInner, DsPageShell } from "@/components/ui/DsLayout";
import PhotographerDashboardHeader from "@/components/photographer/PhotographerDashboardHeader";
import BarraDePasos from "@/components/fotografo/BarraDePasos";
import FiltroDeCursos from "@/components/fotografo/escolar/FiltroDeCursos";
import QuienEligeEnPedidos from "@/components/fotografo/escolar/QuienEligeEnPedidos";
import { albumParaLaRegla, albumesDeLosPedidos } from "@/lib/schools/albumes-de-pedidos";
import RevisionDeCorrido, {
  type DisenoEnFila,
  type ResumenRevision,
} from "@/components/fotografo/escolar/RevisionDeCorrido";
import { MAX_LIBRITOS_POR_ZIP, MAX_LIBRITOS_POR_ZIP_JPG as MAX_ZIP_JPG } from "@/lib/design-v2/produccion-reglas";
import type { EnvioDelLote } from "@/lib/design-v2/produccion";
import { agruparEnElLaboratorio, faseDelLote, seguimientoDelLote, textoDeLaFase } from "@/lib/print-batches/panel";
import { COLOR_DE_LA_FASE } from "@/components/fotografo/impresiones/TarjetaDeLote";
import DialogoEnviarLoteEscolar, { type DatosDeEnvioEscolar } from "@/components/fotografo/escolar/DialogoEnviarLoteEscolar";
import FichaPedidoEscolarLateral from "@/components/fotografo/escolar/FichaPedidoEscolarLateral";
import DialogoAvisoRetiro, { type PedidoParaAvisar } from "@/components/fotografo/escolar/DialogoAvisoRetiro";
import type { ResultadoDelAvisoParaPantalla } from "@/lib/schools/aviso-de-retiro";
import { ensurePhotographerSession } from "@/lib/photographer-session-client";
import { comoNumeroONulo, comoTexto, useEstadoGuardado, useRefrescoAutomatico } from "@/hooks/usePanelVivo";
import { coincideConLaBusqueda, indiceDeBusqueda, palabrasDe } from "@/lib/busqueda/buscar-en-todo";
import { COLA_ELEGIR_KEY, armarCola } from "@/lib/schools/cola-de-eleccion";
import { comoListaDeCursos, nombrarCursos, ordenarCursos, pasaElFiltroDeCursos } from "@/lib/schools/filtro-de-cursos";
import { MISMA_FOTO_KEY } from "@/lib/schools/misma-foto";
import {
  INFO_FUERA,
  INFO_PASOS,
  PASOS_EMBUDO,
  contarPorPaso,
  disenosParaRevisar,
  pedidosParaMandar,
  esPasoEmbudo,
  packsPendientesPorAlbum,
  separarPorCanjear,
  type ResponsablePorCanjear,
  textoCurso,
  type PasoEmbudo,
  type UbicacionEnEmbudo,
} from "@/lib/schools/embudo-pedidos-escolares";

/**
 * Pedidos escolares como LÍNEA DE PRODUCCIÓN: desde que la familia paga hasta que se le entrega.
 * Arriba, los ocho pasos con su contador (tocarlos filtra); abajo, los pedidos de ese paso con
 * casillas y una acción principal por paso.
 */

type Diseno = {
  id: number;
  status: string;
  reviewNote: string | null;
  emptySlots: number;
  printBatchName?: string | null;
  sentToPrintAt?: string | null;
  printedAt?: string | null;
  deliveredAt?: string | null;
};

type Lote = {
  nombre: string;
  /** Trabajos del lote: libritos más pedidos de sólo copias. */
  cantidad: number;
  libritos: number;
  copias: number;
  enviadoAt: string | null;
  impresos: number;
  entregados: number;
  /** Mandado al laboratorio desde el sistema: a cuál, en qué formato y lo que registró el laboratorio. */
  envio: EnvioDelLote | null;
};

/** Avance de imprenta de un pedido de sólo copias impresas (sin librito). */
type AvanceCopias = {
  printBatchName: string | null;
  sentToPrintAt: string | null;
  printedAt: string | null;
  deliveredAt: string | null;
};

const APROBADO = new Set(["APPROVED_FOR_EXPORT", "EXPORTED"]);

/** Diseños de los pedidos elegidos (o de todo el paso) que cumplen una condición. */
function disenosDe(pedidos: Order[], cumple: (d: Diseno) => boolean): number[] {
  return [...new Set(pedidos.flatMap((o) => o.disenos).filter(cumple).map((d) => d.id))];
}

/** Pedidos de sólo copias (sin librito) que cumplen una condición: devuelve sus pedidos de canje. */
function copiasDe(pedidos: Order[], cumple: (c: AvanceCopias) => boolean): number[] {
  return [
    ...new Set(
      pedidos.flatMap((o) => (o.copias && o.redemptionOrderId && cumple(o.copias) ? [o.redemptionOrderId] : [])),
    ),
  ];
}

/** «2 librititos y 1 pedido de copias». */
function textoTrabajos(libritos: number, copias: number): string {
  const partes = [
    libritos ? `${libritos} ${libritos === 1 ? "librito" : "librititos"}` : "",
    copias ? `${copias} ${copias === 1 ? "pedido de copias" : "pedidos de copias"}` : "",
  ].filter(Boolean);
  return partes.join(" y ") || "0 pedidos";
}

/** Paso anterior de cada paso que admite volver (el resto no tiene vuelta). */
const PASO_ANTERIOR: Partial<Record<PasoEmbudo, PasoEmbudo>> = {
  CAMBIOS_PEDIDOS: "REVISAR_DISENO",
  PARA_IMPRIMIR: "REVISAR_DISENO",
  EN_IMPRENTA: "PARA_IMPRIMIR",
  PARA_ENTREGAR: "EN_IMPRENTA",
  LISTO_PARA_RETIRAR: "PARA_ENTREGAR",
  ENTREGADO: "PARA_ENTREGAR",
};

type Order = {
  /**
   * Pedido de la tienda escolar, pack cobrado por fuera (San Patricio) y sus pruebas DEMO, o copia que
   * la familia compró aparte de su pack (pedido propio con el alumno de su canje).
   */
  kind?: "TIENDA_ESCOLAR" | "PACK_EXTERNO" | "COMPRA_APARTE";
  redemptionOrderId?: number | null;
  id: number;
  buyerEmail: string;
  buyerName: string | null;
  buyerPhone: string | null;
  studentFirstName: string | null;
  studentLastName: string | null;
  status: string;
  totalCents: number;
  createdAt: string;
  isDemo?: boolean;
  paso: UbicacionEnEmbudo;
  /** Sobre ya recibido en la escuela (QR de entrega): texto listo y si hay que revisar el paso. */
  enEscuela?: { texto: string; revisar: boolean } | null;
  disenos: Diseno[];
  /** Sólo en los canjes de copias impresas sin librito: su avance por la imprenta. */
  copias?: AvanceCopias | null;
  album: { id: number; title: string; publicSlug: string; school: { id: number; name: string } | null } | null;
  schoolCourse: { id: number; name: string; division: string | null } | null;
  items?: Array<{ id: number; status: string; designProjectId: number | null; designProjectStatus: string | null }>;
  /** «Por canjear»: quién tiene que elegir las fotos según la preventa del álbum. */
  eligeQuien?: ResponsablePorCanjear | null;
  /** Packs (`Order` PREVENTA_PACK) que se pueden elegir desde acá. */
  packOrderIds?: number[];
  /** «Listo para retirar»: cuándo se mandó el último aviso y cuántos van. */
  avisoRetiro?: { sentAt: string; sendCount: number } | null;
};

type Vista = PasoEmbudo | "FUERA";

/** Pasos que para los packs cobrados por fuera todavía no se registran (tanda 2). */
const PASOS_PROXIMAMENTE: PasoEmbudo[] = [];

/**
 * Los lotes del paso «En el laboratorio», agrupados como en «Impresiones»: esperando que el
 * laboratorio los descargue, descargados, en producción, listos. Los lotes viejos (armados antes de
 * mandarse desde el sistema) van aparte, sin seguimiento.
 */
function gruposDeLotes(lotes: Lote[]): Array<{ titulo: string; lotes: Lote[] }> {
  const conEnvio = lotes.filter((l) => l.envio);
  const grupos = agruparEnElLaboratorio(
    conEnvio.map((l) => ({ ...l.envio!, porFuera: false, lote: l })),
  ).map((g) => ({ titulo: g.titulo, lotes: g.lotes.map((x) => x.lote) }));
  const agrupados = new Set(grupos.flatMap((g) => g.lotes.map((l) => l.nombre)));
  const recibidos = conEnvio.filter((l) => !agrupados.has(l.nombre));
  const viejos = lotes.filter((l) => !l.envio);
  if (recibidos.length) grupos.push({ titulo: "Recibidos, con trabajos sin marcar impresos", lotes: recibidos });
  if (viejos.length) grupos.push({ titulo: "Mandados antes, por fuera del sistema", lotes: viejos });
  return grupos;
}

const clave = (o: Order) => `${o.kind ?? "TIENDA_ESCOLAR"}-${o.id}`;
/** Pedidos del álbum (no de la tienda escolar): su avance vive en el diseño o en su fila de copias. */
const esDelAlbum = (o: Order) => o.kind === "PACK_EXTERNO" || o.kind === "COMPRA_APARTE";
const alumnoDe = (o: Order) =>
  [o.studentFirstName, o.studentLastName].filter(Boolean).join(" ").trim() || o.buyerName || o.buyerEmail || "Sin nombre";
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que necesita el aviso de retiro de cada pedido (para la vista previa del correo). */
const paraAvisar = (o: Order): PedidoParaAvisar => ({
  kind: o.kind ?? "TIENDA_ESCOLAR",
  id: o.id,
  datos: {
    familia: o.buyerName,
    alumno: [o.studentFirstName, o.studentLastName].filter(Boolean).join(" ").trim() || null,
    curso: textoCurso(o.schoolCourse),
    colegio: o.album?.school?.name ?? null,
  },
});

/** «10/12 14:30», en hora argentina. */
const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function mensajeDeError(data: Record<string, unknown>, res: Response, generico: string): string {
  for (const k of ["message", "reason", "error"] as const) {
    const v = data[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return res.ok ? generico : `Error (${res.status})`;
}

export default function FotografoEscuelasPedidosPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  /** Clave del pedido abierto en la ficha lateral («Ver pedido»). */
  const [fichaAbierta, setFichaAbierta] = useState<string | null>(null);
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [photographer, setPhotographer] = useState<any>(null);
  // Los filtros se recuerdan en este navegador: al recargar la página vuelven los últimos.
  const [filterSchool, setFilterSchool, filtrosListos] = useEstadoGuardado<string>("pedidos-escolares:colegio", "", comoTexto);
  /** Cursos elegidos (vacío = todos). */
  const [filterCursos, setFilterCursos] = useEstadoGuardado<string[]>("pedidos-escolares:curso", [], comoListaDeCursos);
  /** Palabra clave: busca en todos los datos del pedido (nombre, correo, teléfono, número, lote…). */
  const [busqueda, setBusqueda] = useEstadoGuardado<string>("pedidos-escolares:busqueda", "", comoTexto);
  /** Álbum del colegio elegido (la regla «¿Quién elige las fotos?» es por álbum). */
  const [filterAlbum, setFilterAlbum] = useEstadoGuardado<number | null>("pedidos-escolares:album", null, comoNumeroONulo);
  const [vista, setVista] = useEstadoGuardado<Vista | null>("pedidos-escolares:paso", null, (v) =>
    typeof v === "string" && (esPasoEmbudo(v) || v === "FUERA") ? (v as Vista) : null,
  );
  /** «Por canjear»: los que esperan a la familia o los que te tocan a vos (null = automático). */
  const [lado, setLado] = useEstadoGuardado<ResponsablePorCanjear | null>("pedidos-escolares:lado", null, (v) =>
    v === "FAMILIA" || v === "FOTOGRAFO" ? v : null,
  );
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [revision, setRevision] = useState<DisenoEnFila[] | null>(null);
  const [accionFila, setAccionFila] = useState<Record<string, boolean>>({});
  /** «Mandar a imprimir» abierto: los trabajos que van en el lote. */
  const [envio, setEnvio] = useState<{ ids: number[]; copias: number[] } | null>(null);
  const [avisoRetiro, setAvisoRetiro] = useState<{ pedidos: PedidoParaAvisar[]; reenvio: boolean } | null>(null);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);

  // El paso puede venir en la dirección (?paso=REVISAR_DISENO), p. ej. desde "Revisiones".
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("paso");
    if (esPasoEmbudo(p) || p === "FUERA") setVista(p);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      const session = await ensurePhotographerSession();
      if (!active) return;
      if (!session) {
        router.push("/fotografo/login");
        return;
      }
      fetch(`/api/fotografo/${session.photographerId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => data && setPhotographer(data))
        .catch(() => {});
      const schoolsRes = await fetch("/api/fotografo/schools", { credentials: "include" });
      if (schoolsRes.ok) {
        const data = await schoolsRes.json();
        setSchools(Array.isArray(data) ? data.map((s: any) => ({ id: s.id, name: s.name })) : []);
      }
      if (active) setLoading(false);
    }
    init();
    return () => {
      active = false;
    };
  }, [router]);

  /** `silencioso`: el refresco automático, sin «Cargando…» y sin vaciar la lista si falla la red. */
  const recargar = useCallback(
    async (silencioso = false) => {
      const params = new URLSearchParams();
      if (filterSchool) params.set("schoolId", filterSchool);
      if (!silencioso) setCargandoLista(true);
      try {
        const res = await fetch(`/api/fotografo/school-orders?${params}`, { credentials: "include", cache: "no-store" });
        if (!res.ok && silencioso) return;
        const data = res.ok ? await res.json() : [];
        setOrders(Array.isArray(data) ? data : []);
      } catch {
        if (!silencioso) setOrders([]);
      } finally {
        if (!silencioso) setCargandoLista(false);
      }
    },
    [filterSchool],
  );

  useEffect(() => {
    // Espera a leer los filtros guardados: si no, pediría primero la lista de otro colegio.
    if (filtrosListos) void recargar();
  }, [recargar, filtrosListos]);

  const albumes = useMemo(() => albumesDeLosPedidos(orders), [orders]);
  const delAlbum = useMemo(
    () => (filterAlbum != null ? orders.filter((o) => o.album?.id === filterAlbum) : orders),
    [orders, filterAlbum],
  );
  const albumDeLaRegla = albumParaLaRegla(Boolean(filterSchool), albumes, filterAlbum);

  const cursos = useMemo(
    () => ordenarCursos(delAlbum.map((o) => textoCurso(o.schoolCourse)).filter((c): c is string => c != null)),
    [delAlbum],
  );

  const delCurso = useMemo(
    () => delAlbum.filter((o) => pasaElFiltroDeCursos(filterCursos, textoCurso(o.schoolCourse))),
    [delAlbum, filterCursos],
  );
  // Índice de búsqueda de cada pedido: se arma una vez por carga, no en cada letra que se escribe.
  const indices = useMemo(
    () => new Map(orders.map((o) => [clave(o), indiceDeBusqueda([o, alumnoDe(o), textoCurso(o.schoolCourse)])])),
    [orders],
  );
  const buscando = palabrasDe(busqueda).length > 0;
  const buscados = useMemo(
    () => (buscando ? delCurso.filter((o) => coincideConLaBusqueda(indices.get(clave(o)) ?? { texto: "", digitos: "" }, busqueda)) : delCurso),
    [delCurso, indices, busqueda, buscando],
  );
  const conteo = useMemo(() => contarPorPaso(buscados.map((o) => o.paso)), [buscados]);
  const fuera = conteo.PAGO_PENDIENTE + conteo.CANCELADO;

  // Sin paso elegido: el primero con trabajo, empezando por revisar diseños.
  const vistaEfectiva: Vista =
    vista ??
    (conteo.REVISAR_DISENO > 0
      ? "REVISAR_DISENO"
      : (PASOS_EMBUDO.find((p) => p !== "ENTREGADO" && conteo[p] > 0) ?? "POR_CANJEAR"));

  const porCanjear = useMemo(() => separarPorCanjear(buscados), [buscados]);
  // Si hay pedidos que te tocan a vos, se abre ahí: es lo que depende de vos.
  const ladoEfectivo: ResponsablePorCanjear = lado ?? (porCanjear.fotografo.length > 0 ? "FOTOGRAFO" : "FAMILIA");

  const filas = useMemo(
    () =>
      vistaEfectiva === "POR_CANJEAR"
        ? ladoEfectivo === "FOTOGRAFO"
          ? porCanjear.fotografo
          : porCanjear.familia
        : buscados.filter((o) =>
            vistaEfectiva === "FUERA" ? o.paso === "PAGO_PENDIENTE" || o.paso === "CANCELADO" : o.paso === vistaEfectiva,
          ),
    [buscados, vistaEfectiva, ladoEfectivo, porCanjear],
  );
  const elegidas = filas.filter((o) => seleccion.has(clave(o)));
  const todasElegidas = filas.length > 0 && elegidas.length === filas.length;

  function elegirLado(l: ResponsablePorCanjear) {
    setLado(l);
    setSeleccion(new Set());
    setMensaje(null);
  }

  function elegirVista(v: Vista) {
    setVista(v);
    setSeleccion(new Set());
    setMensaje(null);
    const url = new URL(window.location.href);
    url.searchParams.set("paso", v);
    window.history.replaceState(null, "", url.toString());
  }

  function alternar(o: Order) {
    setSeleccion((s) => {
      const n = new Set(s);
      if (n.has(clave(o))) n.delete(clave(o));
      else n.add(clave(o));
      return n;
    });
  }

  function alternarTodas() {
    setSeleccion(todasElegidas ? new Set() : new Set(filas.map(clave)));
  }

  // ------------------------------------------------------------------ acciones del paso

  /** Por canjear · te toca elegir: abre el canje de cada pack uno atrás del otro. */
  function elegirDeCorrido() {
    const cola = armarCola((elegidas.length ? elegidas : filas).flatMap((o) => o.packOrderIds ?? []));
    if (cola.length === 0) {
      setMensaje({ tono: "ok", texto: "No hay packs para elegir en esta lista." });
      return;
    }
    try {
      sessionStorage.setItem(COLA_ELEGIR_KEY, JSON.stringify(cola));
    } catch {
      setMensaje({ tono: "error", texto: "Tu navegador no deja guardar la lista. Probá en otra ventana." });
      return;
    }
    router.push("/fotografo/escuelas/elegir");
  }

  /**
   * Por canjear · «Misma foto para todos»: el curso compró sólo la grupal. Se abre el canje del
   * primer pack para elegir la foto, y al confirmar esa misma foto se aplica a los demás.
   */
  async function mismaFotoParaTodos() {
    const base = elegidas.length ? elegidas : filas;
    const packs = armarCola(base.flatMap((o) => o.packOrderIds ?? []));
    if (packs.length === 0) {
      setMensaje({ tono: "ok", texto: "No hay packs para elegir en esta lista." });
      return;
    }
    const cursos = [...new Set(base.map((o) => textoCurso(o.schoolCourse) ?? "Sin curso"))];
    if (
      cursos.length > 1 &&
      !window.confirm(
        `Marcaste pedidos de ${cursos.length} cursos (${cursos.slice(0, 4).join(", ")}${cursos.length > 4 ? "…" : ""}). ` +
          "Se les va a poner a todos la misma foto. ¿Seguro? Si no, dejá un solo curso en el filtro."
      )
    ) {
      return;
    }
    try {
      sessionStorage.setItem(MISMA_FOTO_KEY, JSON.stringify({ packs, cursos }));
    } catch {
      setMensaje({ tono: "error", texto: "Tu navegador no deja guardar la lista. Probá en otra ventana." });
      return;
    }
    setOcupado("misma");
    setMensaje(null);
    try {
      // Se abre el canje del primero que todavía se pueda elegir.
      for (const packOrderId of packs) {
        const r = await fetch("/api/fotografo/escolar/elegir", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packOrderId }),
        });
        const data = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
        if (r.ok && data.url) {
          window.location.assign(`${data.url}&misma=1`);
          return;
        }
        if (r.status !== 409) throw new Error(data.error || "No pudimos abrir el pedido.");
      }
      setMensaje({ tono: "ok", texto: "Todos esos pedidos ya estaban elegidos." });
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No pudimos abrir el pedido." });
    } finally {
      setOcupado(null);
    }
  }

  /** Por canjear · principal: el aviso "ya están las fotos" de cada álbum (el mismo del álbum). */
  async function avisarFamilias() {
    const base = elegidas.length ? elegidas : filas;
    // Sólo los packs de esta lista (los marcados, o los del curso filtrado): las fotos se suben
    // curso por curso y avisarle a todo el álbum hacía entrar a familias cuyas fotos no estaban.
    const porAlbum = packsPendientesPorAlbum(base);
    const albumes = [...porAlbum.keys()];
    const pendientes = [...porAlbum.values()].reduce((s, ids) => s + ids.length, 0);
    if (pendientes === 0) {
      setMensaje({ tono: "ok", texto: "No hay familias pendientes de canjear en esta lista." });
      return;
    }
    setOcupado("avisar");
    setMensaje(null);
    try {
      const estados = await Promise.all(
        albumes.map(async (id) => {
          const r = await fetch(`/api/dashboard/albums/${id}/preventa-aviso`, { cache: "no-store" });
          return r.ok ? ((await r.json()) as { pendientes: number; ultimoAvisoAt: string | null }) : null;
        }),
      );
      const yaAvisadas = estados.some((e) => e?.ultimoAvisoAt);
      const ok = window.confirm(
        `Vamos a mandarle un correo a ${plural(pendientes, "familia", "familias")} de esta lista` +
          (filterCursos.length ? ` (${nombrarCursos(filterCursos)})` : "") +
          " con su link para elegir las fotos del pack. Sólo a las de esta lista que todavía no canjearon." +
          (filterCursos.length
            ? ""
            : " Ojo: no elegiste un curso, así que les llega a todos los cursos de esta lista. Si todavía te faltan cursos por subir, filtrá primero por curso.") +
          (yaAvisadas ? " Si ya les avisaste antes, les va a llegar otro correo." : "") +
          " Las pruebas DEMO y las familias sin email no reciben nada. ¿Seguimos?",
      );
      if (!ok) return;
      let enviados = 0;
      let sinEmail = 0;
      for (const id of albumes) {
        const r = await fetch(`/api/dashboard/albums/${id}/preventa-aviso`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderIds: porAlbum.get(id) ?? [] }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(mensajeDeError(d, r, "No se pudo mandar el aviso."));
        enviados += Number(d.enviados ?? 0);
        sinEmail += Number(d.sinEmail ?? 0);
      }
      setMensaje({
        tono: "ok",
        texto:
          `Listo: ${plural(enviados, "correo", "correos")} en camino.` +
          (sinEmail
            ? ` ${sinEmail} sin email: a esas familias mandales el link por WhatsApp desde el álbum, en «Canjes».`
            : ""),
      });
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo mandar el aviso." });
    } finally {
      setOcupado(null);
    }
  }

  /** Por canjear · secundaria: el link personal de nuevo, a cada familia elegida. */
  async function reenviarLink() {
    const packs = elegidas.filter((o) => o.kind === "PACK_EXTERNO" && !o.isDemo);
    const demos = elegidas.filter((o) => o.isDemo).length;
    if (packs.length === 0) return;
    const ok = window.confirm(
      `Le vamos a reenviar su link para canjear a ${plural(packs.length, "familia", "familias")}. ` +
        "Cada una recibe un link nuevo y el anterior deja de andar." +
        (demos ? ` Las ${demos} DEMO elegidas no reciben nada.` : "") +
        " ¿Seguimos?",
    );
    if (!ok) return;
    setOcupado("reenviar");
    setMensaje(null);
    try {
      const r = await fetch("/api/fotografo/school-orders/reenviar-link", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: packs.map((o) => o.id) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeError(d, r, "No se pudo reenviar."));
      setMensaje({
        tono: "ok",
        texto:
          `Listo: ${plural(Number(d.enviados ?? 0), "link reenviado", "links reenviados")}.` +
          (d.sinEmail ? ` ${d.sinEmail} sin email válido.` : "") +
          (d.salteados ? ` ${d.salteados} no se tocaron (ya canjeados o no son tuyos).` : ""),
      });
      setSeleccion(new Set());
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo reenviar." });
    } finally {
      setOcupado(null);
    }
  }

  /** Revisar diseño · principal: uno atrás del otro, en el orden de la lista. */
  function revisarDeCorrido() {
    const base = elegidas.length ? elegidas : filas;
    const porId = new Map<number, Order>();
    for (const o of base) for (const d of o.disenos) porId.set(d.id, o);
    const ids = disenosParaRevisar(base);
    if (ids.length === 0) return;
    setMensaje(null);
    setRevision(
      ids.map((id) => {
        const o = porId.get(id)!;
        return {
          designId: id,
          alumno: alumnoDe(o),
          curso: textoCurso(o.schoolCourse),
          escuela: o.album?.school?.name ?? null,
          isDemo: o.isDemo === true,
        };
      }),
    );
  }

  function alCerrarRevision(r: ResumenRevision) {
    setRevision(null);
    setSeleccion(new Set());
    if (r.aprobados + r.cambios + r.errores + r.guardando > 0) {
      setMensaje({
        tono: r.errores ? "error" : "ok",
        texto:
          `Aprobaste ${r.aprobados}, pediste cambios en ${r.cambios}.` +
          (r.errores ? ` ${r.errores} no se pudieron guardar.` : "") +
          (r.guardando ? ` ${r.guardando} se terminan de guardar en unos segundos.` : ""),
      });
    }
    void recargar();
    // Las aprobaciones que quedaron en camino cambian de paso un rato después.
    if (r.guardando > 0) setTimeout(() => void recargar(), 20_000);
  }

  /** Revisar diseño · secundaria: aprobar en lote con la misma aprobación de la pantalla del diseño. */
  async function aprobarElegidos() {
    const ids = disenosParaRevisar(elegidas);
    if (ids.length === 0) return;
    const conHuecos = elegidas.flatMap((o) => o.disenos).filter((d) => ids.includes(d.id) && d.emptySlots > 0).length;
    const ok = window.confirm(
      `Vas a aprobar ${plural(ids.length, "diseño", "diseños")} sin mirarlos uno por uno. ` +
        "Pasan a «Para imprimir» y a cada familia le llega un correo avisando que su librito está aprobado (las DEMO no reciben nada)." +
        (conHuecos ? `\n\nOjo: ${plural(conHuecos, "tiene", "tienen")} huecos sin foto y van a salir vacíos.` : "") +
        "\n\n¿Seguimos?",
    );
    if (!ok) return;
    setMensaje(null);
    let bien = 0;
    const fallas: string[] = [];
    for (const [i, id] of ids.entries()) {
      setOcupado(`Aprobando ${i + 1} de ${ids.length}…`);
      try {
        const r = await fetch(`/api/fotografo/disenos/${id}/approve`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo aprobar.");
        bien += 1;
      } catch (e) {
        fallas.push(`#${id}: ${e instanceof Error ? e.message : "error"}`);
      }
    }
    setOcupado(null);
    setSeleccion(new Set());
    setMensaje({
      tono: fallas.length ? "error" : "ok",
      texto:
        `Aprobaste ${plural(bien, "diseño", "diseños")}.` +
        (fallas.length ? ` No se pudieron aprobar ${fallas.length}: ${fallas.slice(0, 3).join(" · ")}` : ""),
    });
    void recargar();
  }

  // ------------------------------------------------------------------ lotes de impresión

  const [lotes, setLotes] = useState<Lote[]>([]);
  /** Lotes marcados en «En el laboratorio» para imprimir sus etiquetas juntas, en un solo PDF. */
  const [lotesParaEtiquetas, setLotesParaEtiquetas] = useState<Set<string>>(new Set());
  const etiquetasDeVariosLotes = (nombres: string[]) => {
    const q = new URLSearchParams();
    for (const n of nombres) q.append("lote", n);
    window.open(`/api/fotografo/escolar/etiquetas?${q.toString()}`, "_blank");
  };
  const cargarLotes = useCallback(async () => {
    const r = await fetch("/api/fotografo/escolar/lotes", { credentials: "include", cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(d.lotes)) setLotes(d.lotes);
  }, []);
  useEffect(() => {
    void cargarLotes();
  }, [cargarLotes]);

  // En vivo: mientras el panel está abierto se actualiza solo (cada 20 s y al volver a la pestaña),
  // así se ven los cambios que hace otra persona o el otro panel. No mientras hacés algo.
  const enAccion = ocupado != null || revision != null || Object.values(accionFila).some(Boolean);
  useRefrescoAutomatico(() => Promise.all([recargar(true), cargarLotes()]), { pausado: !filtrosListos || enAccion });

  const descargar = (ruta: string, filtro: { ids?: number[]; lote?: string; copias?: number[] }, formato?: "jpg") => {
    const q = new URLSearchParams();
    if (filtro.ids?.length) q.set("ids", filtro.ids.join(","));
    if (filtro.copias?.length) q.set("copias", filtro.copias.join(","));
    if (filtro.lote) q.set("lote", filtro.lote);
    if (formato) q.set("formato", formato);
    window.open(`/api/fotografo/escolar/${ruta}?${q.toString()}`, "_blank");
  };

  /** Para imprimir · principal: abre el envío al laboratorio (elige laboratorio y formato). */
  function crearLote() {
    const base = pedidosParaMandar(elegidas, filas);
    const ids = disenosDe(base, (d) => APROBADO.has(d.status) && !d.sentToPrintAt);
    const copias = copiasDe(base, (c) => !c.sentToPrintAt);
    if (ids.length === 0 && copias.length === 0) return;
    setErrorEnvio(null);
    setEnvio({ ids, copias });
  }

  /** Arma el lote nuevo, lo pasa a «En el laboratorio» y se lo manda al laboratorio elegido. */
  async function enviarAlLaboratorio(datos: DatosDeEnvioEscolar) {
    if (!envio) return;
    setOcupado("lote");
    setErrorEnvio(null);
    setMensaje(null);
    try {
      const r = await fetch("/api/fotografo/escolar/lotes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...envio, ...datos }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo mandar el lote al laboratorio.");
      setEnvio(null);
      setMensaje({
        tono: "ok",
        texto: `Listo: ${d.nombre} con ${plural(d.cantidad, "pedido", "pedidos")}, mandado al laboratorio en ${datos.formato}. Lo encontrás en «En el laboratorio».`,
      });
      setSeleccion(new Set());
      await Promise.all([recargar(), cargarLotes()]);
    } catch (e) {
      setErrorEnvio(e instanceof Error ? e.message : "No se pudo mandar el lote al laboratorio.");
    } finally {
      setOcupado(null);
    }
  }

  async function marcar(
    paso: "IMPRESO" | "ENTREGADO" | "VOLVER_A_IMPRIMIR",
    filtro: { ids?: number[]; lote?: string; copias?: number[] },
    texto: string,
  ) {
    if (!window.confirm(texto)) return;
    setOcupado(paso);
    setMensaje(null);
    try {
      const r = await fetch("/api/fotografo/escolar/lotes/marcar", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...filtro, paso }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo actualizar.");
      setMensaje({ tono: "ok", texto: `Actualizados: ${plural(d.actualizados ?? 0, "pedido", "pedidos")}.` });
      setSeleccion(new Set());
      await Promise.all([recargar(), cargarLotes()]);
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo actualizar." });
    } finally {
      setOcupado(null);
    }
  }

  /** Después de mandar el aviso de retiro: cuenta lo que pasó y recarga (los pedidos cambian de paso). */
  async function alAvisarRetiro(r: ResultadoDelAvisoParaPantalla) {
    setAvisoRetiro(null);
    setSeleccion(new Set());
    setMensaje({
      tono: "ok",
      texto:
        `Listo: ${plural(r.enviados, "familia recibe", "familias reciben")} el aviso` +
        (r.sinCorreo ? ` y ${plural(r.sinCorreo, "pedido no tiene", "pedidos no tienen")} correo (avisales por otro medio)` : "") +
        ". Están en «Listo para retirar».",
    });
    await recargar();
  }

  /**
   * «Volver un paso»: lleva los pedidos marcados al paso anterior. Manda todas sus piezas; el
   * servidor mueve sólo las que están en este paso.
   */
  async function volverUnPaso(desde: PasoEmbudo) {
    const anterior = PASO_ANTERIOR[desde];
    if (!anterior || elegidas.length === 0) return;
    const disenos = disenosDe(elegidas, () => true);
    const copias = copiasDe(elegidas, () => true);
    const items = elegidas.flatMap((o) => (o.kind === "PACK_EXTERNO" ? [] : (o.items ?? []).map((i) => i.id)));
    const pedidos = elegidas.map((o) => ({ kind: o.kind ?? "TIENDA_ESCOLAR", id: o.id }));
    const aviso: Partial<Record<PasoEmbudo, string>> = {
      CAMBIOS_PEDIDOS: " Se retira el pedido de cambios: el diseño vuelve a esperar tu revisión. A la familia no le llega ningún aviso.",
      PARA_IMPRIMIR:
        " Se des-aprueba el librito: lo revisás y lo aprobás de nuevo (se rehace el PDF). A la familia no le llega ningún aviso. Los pedidos de sólo copias no tienen paso anterior y quedan donde están.",
      EN_IMPRENTA:
        " Salen del lote y el laboratorio deja de verlos. No le mandamos ningún aviso: si ya los descargó, avisale vos que no los imprima.",
      PARA_ENTREGAR: " Se borra la marca de impreso.",
      LISTO_PARA_RETIRAR: " Se borra el aviso de retiro. El correo que ya les llegó a las familias no se puede borrar.",
      ENTREGADO: " Se borra la marca de entregado.",
    };
    const ok = window.confirm(
      `¿Volver ${plural(elegidas.length, "pedido", "pedidos")} a «${INFO_PASOS[anterior].titulo}»?${aviso[desde] ?? ""}`,
    );
    if (!ok) return;
    setOcupado("volver");
    setMensaje(null);
    try {
      const r = await fetch("/api/fotografo/escolar/volver-paso", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desde, disenos, copias, items, pedidos }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo volver al paso anterior.");
      const n = Number(d.actualizados ?? 0);
      setMensaje(
        n > 0
          ? { tono: "ok", texto: `Listo: volvieron a «${INFO_PASOS[anterior].titulo}».` }
          : { tono: "error", texto: "Ninguno de los marcados se pudo volver desde este paso." },
      );
      setSeleccion(new Set());
      await Promise.all([recargar(), cargarLotes()]);
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo volver al paso anterior." });
    } finally {
      setOcupado(null);
    }
  }

  // ------------------------------------------------------------------ acciones por fila (tienda escolar)

  async function accionDeFila(o: Order, url: string, generico: string) {
    const k = clave(o);
    setAccionFila((s) => ({ ...s, [k]: true }));
    try {
      const res = await fetch(url, { method: "POST", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok !== true) throw new Error(mensajeDeError(data, res, generico));
      await recargar();
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : generico });
    } finally {
      setAccionFila((s) => ({ ...s, [k]: false }));
    }
  }

  const primerItem = (o: Order) => (esDelAlbum(o) ? undefined : o.items?.[0]);

  /** La ficha del pedido, que entra desde la derecha: datos de la familia, las fotos que eligieron, los libritos y su avance. */
  function verPedidoDe(o: Order) {
    return (
      <button
        type="button"
        onClick={() => setFichaAbierta(clave(o))}
        className="text-left text-[#c27b3d] hover:underline text-xs font-medium"
      >
        Ver pedido{o.redemptionOrderId ? ` #${o.redemptionOrderId}` : ""}
      </button>
    );
  }

  function accionesDeFila(o: Order) {
    const ocupada = accionFila[clave(o)] === true;
    const link = "text-left text-[#c27b3d] hover:underline text-xs font-medium disabled:opacity-60 disabled:no-underline";
    const item = primerItem(o);

    switch (o.paso) {
      case "POR_CANJEAR":
        return (
          <span className="text-xs text-gray-500">
            {o.eligeQuien === "FOTOGRAFO"
              ? "Te toca elegir"
              : o.kind === "PACK_EXTERNO"
                ? "Todavía no eligió sus fotos"
                : "La familia todavía no terminó de elegir"}
          </span>
        );
      case "REVISAR_DISENO":
        if (o.disenos.length === 0 && item) {
          return (
            <button
              type="button"
              disabled={ocupada}
              onClick={() =>
                void accionDeFila(o, `/api/fotografo/school-order-items/${item.id}/generate-design`, "No se pudo generar el diseño")
              }
              className={link}
            >
              {ocupada ? "Generando…" : "Generar diseño"}
            </button>
          );
        }
        return (
          <div className="flex flex-col gap-0.5">
            {o.disenos.map((d, i) => (
              <Link key={d.id} href={`/fotografo/disenos/${d.id}`} className={link}>
                {o.disenos.length > 1 ? `Abrir librito ${i + 1}` : "Abrir diseño"}
                {d.status === "PENDING_PHOTOGRAPHER_APPROVAL" && d.emptySlots > 0 ? (
                  <span className="ml-1 font-normal text-red-700">({d.emptySlots} sin foto)</span>
                ) : null}
              </Link>
            ))}
          </div>
        );
      case "CAMBIOS_PEDIDOS":
        return (
          <div className="flex max-w-xs flex-col gap-1">
            {o.disenos
              .filter((d) => d.status === "NEEDS_ADJUSTMENT")
              .map((d) => (
                <div key={d.id}>
                  {d.reviewNote ? <p className="m-0 text-xs text-sky-900">“{d.reviewNote}”</p> : null}
                  <Link href={`/fotografo/disenos/${d.id}`} className={link}>
                    Abrir diseño
                  </Link>
                </div>
              ))}
          </div>
        );
      case "PARA_IMPRIMIR":
        return (
          <div className="flex flex-col gap-0.5">
            {o.disenos.map((d, i) => (
              <span key={d.id} className="flex flex-wrap items-center gap-x-1 text-xs text-gray-500">
                {/* Ya aprobado: se abre para verlo o corregirlo y «Aprobar de nuevo» (rehace el PDF y el JPG).
                    Sin descargas sueltas: a imprimir se manda con «Mandar al laboratorio». */}
                <Link href={`/fotografo/disenos/${d.id}`} className={link}>
                  {o.disenos.length > 1 ? `Abrir diseño ${i + 1}` : "Abrir diseño"}
                </Link>
              </span>
            ))}
            {o.disenos.length === 0 ? (
              <span className="text-xs text-gray-600">
                {o.kind === "COMPRA_APARTE" ? "Copia comprada aparte del pack" : "Copias sueltas, sin librito"}
              </span>
            ) : null}
            {item && item.status === "EXPORTED" ? (
              <button
                type="button"
                disabled={ocupada}
                onClick={() =>
                  void accionDeFila(
                    o,
                    `/api/fotografo/school-order-items/${item.id}/start-physical-fulfillment`,
                    "No se pudo iniciar la impresión",
                  )
                }
                className={link}
              >
                {ocupada ? "Marcando…" : "Marcar en imprenta"}
              </button>
            ) : null}
          </div>
        );
      case "EN_IMPRENTA":
        if (esDelAlbum(o)) {
          return (
            <span className="text-xs text-gray-600">
              {o.disenos.find((d) => d.printBatchName)?.printBatchName ?? o.copias?.printBatchName ?? "En el laboratorio"}
            </span>
          );
        }
        return item ? (
          <button
            type="button"
            disabled={ocupada}
            onClick={() =>
              void accionDeFila(o, `/api/fotografo/school-order-items/${item.id}/mark-at-school`, "No se pudo marcar como en escuela")
            }
            className={link}
          >
            {ocupada ? "Marcando…" : "Marcar en la escuela"}
          </button>
        ) : null;
      case "PARA_ENTREGAR":
      case "LISTO_PARA_RETIRAR":
        if (esDelAlbum(o)) {
          return (
            <span className="text-xs text-gray-600">
              {o.avisoRetiro
                ? `Avisado el ${fechaCorta(o.avisoRetiro.sentAt)}${o.avisoRetiro.sendCount > 1 ? ` (${o.avisoRetiro.sendCount} avisos)` : ""}`
                : `Impreso · ${o.disenos.find((d) => d.printBatchName)?.printBatchName ?? o.copias?.printBatchName ?? ""}`}
            </span>
          );
        }
        return item ? (
          <button
            type="button"
            disabled={ocupada}
            onClick={() =>
              void accionDeFila(o, `/api/fotografo/school-order-items/${item.id}/mark-delivered`, "No se pudo marcar como entregado")
            }
            className={link}
          >
            {ocupada ? "Marcando…" : "Marcar entregado"}
          </button>
        ) : null;
      case "ENTREGADO":
        return (
          <span className="text-xs text-gray-600">
            {o.kind === "PACK_EXTERNO" && o.disenos.length === 0 && !o.copias ? "Sólo digital: ya lo descargó" : "Entregado"}
          </span>
        );
      default:
        return <span className="text-xs text-gray-500">{INFO_FUERA[o.paso]}</span>;
    }
  }

  // ------------------------------------------------------------------ barra de acciones del paso

  /** «Volver a …» para los pedidos marcados, en los pasos que tienen paso anterior. */
  function botonVolver() {
    if (vistaEfectiva === "FUERA") return null;
    const anterior = PASO_ANTERIOR[vistaEfectiva];
    if (!anterior) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-gray-800 ring-1 ring-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!!ocupado || elegidas.length === 0}
          title={elegidas.length === 0 ? "Marcá los pedidos que querés volver" : undefined}
          onClick={() => void volverUnPaso(vistaEfectiva)}
        >
          {ocupado === "volver"
            ? "Volviendo…"
            : `← Volver a «${INFO_PASOS[anterior].titulo}»${elegidas.length ? ` (${elegidas.length})` : ""}`}
        </button>
        {elegidas.length === 0 ? <span className="text-xs text-gray-600">Marcá los pedidos en la lista de abajo para volverlos un paso atrás.</span> : null}
      </div>
    );
  }

  function barraDeAcciones() {
    const btnPrincipal =
      "inline-flex items-center gap-2 rounded-lg bg-[#c27b3d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#a9682f] disabled:cursor-not-allowed disabled:opacity-50";
    const btnSecundario =
      "inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-gray-800 ring-1 ring-gray-200 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50";
    const nota = (t: string) => <p className="m-0 text-xs text-gray-500">{t}</p>;
    const btnFormato =
      "flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-sm font-semibold text-gray-800 ring-1 ring-gray-200 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50";

    /** «Misma foto para todos» (los dos lados de «Por canjear»): una foto grupal para todo el curso. */
    const botonMismaFoto = (n: number) => (
      <button
        type="button"
        className={btnSecundario}
        disabled={!!ocupado || n === 0}
        onClick={() => void mismaFotoParaTodos()}
        title="Para el curso que compró sólo la foto grupal: la elegís una vez y se pone en todos los pedidos marcados."
      >
        {ocupado === "misma" ? "Abriendo…" : `Misma foto para todos${n ? ` (${n})` : ""}`}
      </button>
    );

    switch (vistaEfectiva) {
      case "POR_CANJEAR": {
        const pestanas = (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Quién elige">
            {(
              [
                ["FOTOGRAFO", "Te toca elegir", porCanjear.fotografo.length],
                ["FAMILIA", "Esperando a la familia", porCanjear.familia.length],
              ] as const
            ).map(([l, texto, n]) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={ladoEfectivo === l}
                onClick={() => elegirLado(l)}
                className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 ${
                  ladoEfectivo === l ? "bg-[#c27b3d] text-white ring-[#c27b3d]" : "bg-white text-gray-700 ring-gray-200 hover:bg-gray-50"
                }`}
              >
                {texto} ({n})
              </button>
            ))}
          </div>
        );
        if (ladoEfectivo === "FOTOGRAFO") {
          const paraElegir = armarCola((elegidas.length ? elegidas : filas).flatMap((o) => o.packOrderIds ?? [])).length;
          return (
            <>
              {pestanas}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrincipal} disabled={!!ocupado || paraElegir === 0} onClick={elegirDeCorrido}>
                  Elegir de corrido{paraElegir ? ` (${paraElegir})` : ""}
                </button>
                {botonMismaFoto(paraElegir)}
              </div>
              {nota(
                "Estas familias pagaron y la preventa dice que elegís vos (o se les venció el plazo). Abrí el canje de cada una y elegí sus fotos: el pedido pasa a «Revisar diseño» como siempre. Si el curso compró sólo la foto grupal, marcá sus pedidos y tocá «Misma foto para todos»: la elegís una vez y se pone en todos.",
              )}
            </>
          );
        }
        const albumes = new Set(
          (elegidas.length ? elegidas : filas)
            .filter((o) => o.kind === "PACK_EXTERNO" && !o.isDemo && o.album)
            .map((o) => o.album!.id),
        ).size;
        const reenviables = elegidas.filter((o) => o.kind === "PACK_EXTERNO" && !o.isDemo).length;
        return (
          <>
            {pestanas}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrincipal} disabled={!!ocupado || albumes === 0} onClick={() => void avisarFamilias()}>
                {ocupado === "avisar" ? "Mandando…" : "Avisar a las familias"}
              </button>
              <button type="button" className={btnSecundario} disabled={!!ocupado || reenviables === 0} onClick={() => void reenviarLink()}>
                {ocupado === "reenviar" ? "Reenviando…" : `Reenviar link${reenviables ? ` (${reenviables})` : ""}`}
              </button>
              {botonMismaFoto(armarCola((elegidas.length ? elegidas : filas).flatMap((o) => o.packOrderIds ?? [])).length)}
            </div>
            {nota(
              albumes === 0
                ? "El aviso por correo es para los packs cobrados por fuera; las pruebas DEMO nunca reciben correos."
                : "«Avisar» les manda a las familias que no canjearon su link para elegir fotos. Para reenviarle el link a alguien puntual, marcalo y tocá «Reenviar link».",
            )}
          </>
        );
      }
      case "REVISAR_DISENO": {
        const aRevisar = disenosParaRevisar(elegidas.length ? elegidas : filas).length;
        const aAprobar = disenosParaRevisar(elegidas).length;
        return (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrincipal} disabled={!!ocupado || aRevisar === 0} onClick={revisarDeCorrido}>
                Revisar de corrido{aRevisar ? ` (${aRevisar})` : ""}
              </button>
              <button type="button" className={btnSecundario} disabled={!!ocupado || aAprobar === 0} onClick={() => void aprobarElegidos()}>
                {ocupado?.startsWith("Aprobando") ? ocupado : `Aprobar seleccionados${aAprobar ? ` (${aAprobar})` : ""}`}
              </button>
            </div>
            {nota(
              "«Revisar de corrido» te los muestra uno atrás del otro, grandes: A aprueba, C pide cambios, E abre el editor, ← → para moverte." +
                (elegidas.length ? " Recorre sólo los que marcaste." : ""),
            )}
          </>
        );
      }
      case "CAMBIOS_PEDIDOS":
        return nota("Le pediste algo a cada familia. Cuando te responda, abrí el diseño, corregilo y aprobalo.");
      case "PARA_IMPRIMIR": {
        const base = pedidosParaMandar(elegidas, filas);
        const paraLote = disenosDe(base, (d) => APROBADO.has(d.status) && !d.sentToPrintAt);
        // Pedidos de sólo copias impresas (sin librito): también entran en el lote y en los ZIP.
        const copiasParaLote = copiasDe(base, (c) => !c.sentToPrintAt);
        const trabajos = paraLote.length + copiasParaLote.length;
        return (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrincipal} disabled={!!ocupado || trabajos === 0} onClick={() => crearLote()}>
                {ocupado === "lote" ? "Mandando el lote…" : `Mandar al laboratorio${trabajos ? ` (${trabajos})` : ""}`}
              </button>
            </div>
            {nota(
              (elegidas.length ? "Va sólo lo que marcaste. " : "Sin marcar nada, va todo lo de este paso, menos los pedidos de prueba. ") +
                `Se arma un lote y se le manda al laboratorio desde acá, en JPG o PDF: los archivos finales van en orden de impresión (colegio, curso y alumno) y en la carpeta «Copias sueltas» van las copias que las familias pidieron aparte del librito y las de los pedidos que son sólo copias. Conviene un lote por curso: en JPG entran hasta ${MAX_ZIP_JPG} libritos (un JPG de 300 dpi por cara) y en PDF hasta 60.`,
            )}
          </>
        );
      }
      case "EN_IMPRENTA": {
        const impresos = disenosDe(elegidas, (d) => !!d.sentToPrintAt && !d.printedAt);
        const copiasImpresas = copiasDe(elegidas, (c) => !!c.sentToPrintAt && !c.printedAt);
        const marcadosImpresos = impresos.length + copiasImpresas.length;
        const enCurso = lotes.filter((l) => l.impresos < l.cantidad);
        const marcadosParaEtiquetas = enCurso.filter((l) => lotesParaEtiquetas.has(l.nombre)).map((l) => l.nombre);
        const todosMarcados = enCurso.length > 0 && marcadosParaEtiquetas.length === enCurso.length;
        return (
          <>
            {enCurso.length === 0 ? nota("No hay lotes en el laboratorio.") : null}
            {enCurso.length > 1 ? (
              <div className="space-y-2 rounded-xl border border-[#c27b3d]/40 bg-[#fdf6ef] px-3 py-2.5">
                <p className="m-0 text-sm font-semibold text-gray-900">Imprimir etiquetas de varios lotes juntas</p>
                <p className="m-0 text-xs text-gray-600">
                  1. Marcá la casilla de cada lote (al lado de su nombre) o «Marcar todos». 2. Tocá el botón: sale un solo PDF con
                  las etiquetas de los sobres de todos, lote tras lote, sin hojas a medio usar.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-800">
                    <input
                      type="checkbox"
                      checked={todosMarcados}
                      onChange={(ev) => setLotesParaEtiquetas(ev.target.checked ? new Set(enCurso.map((l) => l.nombre)) : new Set())}
                      className="h-4 w-4 accent-[#c27b3d]"
                    />
                    {marcadosParaEtiquetas.length
                      ? `${marcadosParaEtiquetas.length} de ${enCurso.length} lotes marcados`
                      : `Marcar todos (${enCurso.length})`}
                  </label>
                  <button
                    type="button"
                    className={btnPrincipal}
                    disabled={marcadosParaEtiquetas.length === 0}
                    onClick={() => etiquetasDeVariosLotes(marcadosParaEtiquetas)}
                    title="Las etiquetas de los sobres de todos los lotes marcados, seguidas en un solo PDF (A4, 24 por hoja)"
                  >
                    {marcadosParaEtiquetas.length
                      ? `Etiquetas de ${marcadosParaEtiquetas.length} ${marcadosParaEtiquetas.length === 1 ? "lote" : "lotes"} en un solo PDF`
                      : "Etiquetas en un solo PDF"}
                  </button>
                  {marcadosParaEtiquetas.length ? (
                    <button type="button" className="text-xs text-gray-500 hover:underline" onClick={() => setLotesParaEtiquetas(new Set())}>
                      Desmarcar
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            {gruposDeLotes(enCurso).map((g) => (
              <div key={g.titulo} className="space-y-1.5">
                <p className="m-0 text-xs font-semibold uppercase tracking-wide text-gray-500">{g.titulo}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {g.lotes.map((l) => {
                    const fase = l.envio ? faseDelLote({ ...l.envio, porFuera: false }) : null;
                    const seguimiento = l.envio ? seguimientoDelLote({ ...l.envio, porFuera: false }) : [];
                    return (
                <div key={l.nombre} className="rounded-lg border border-gray-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex min-w-0 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={lotesParaEtiquetas.has(l.nombre)}
                        onChange={(ev) =>
                          setLotesParaEtiquetas((prev) => {
                            const n = new Set(prev);
                            if (ev.target.checked) n.add(l.nombre);
                            else n.delete(l.nombre);
                            return n;
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-[#c27b3d]"
                        aria-label={`Marcar ${l.nombre} para juntar sus etiquetas con las de otros lotes`}
                        title="Marcá varios lotes para imprimir todas sus etiquetas en un solo PDF"
                      />
                      <span className="m-0 text-sm font-semibold text-gray-900">
                        {l.nombre}
                        {l.envio?.laboratorio ? <span className="font-normal text-gray-600"> · {l.envio.laboratorio}</span> : null}
                      </span>
                    </label>
                    {fase ? (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${COLOR_DE_LA_FASE[fase] ?? "bg-gray-100 text-gray-700"}`}>
                        {textoDeLaFase(fase)}
                      </span>
                    ) : null}
                  </div>
                  <p className="m-0 text-xs text-gray-600">
                    {textoTrabajos(l.libritos, l.copias)} · {l.impresos} impresos
                    {l.envio ? ` · en ${l.envio.formato}` : ""}
                  </p>
                  {seguimiento.length ? (
                    <ol aria-label="Seguimiento del lote" className="m-0 mt-1 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[11px] text-gray-600">
                      {seguimiento.map((p) => (
                        <li key={p.texto}>
                          <span className="text-emerald-700">✓</span> {p.texto} <span className="text-gray-400">{p.cuando}</span>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  {l.envio && l.envio.estado === "ENVIADO" && !l.envio.labDescargoAt ? (
                    <p className="m-0 mt-1 text-[11px] text-gray-500">Cuando el laboratorio descargue las fotos lo vas a ver acá.</p>
                  ) : null}
                  {l.envio?.mensaje ? (
                    <p className="m-0 mt-1 text-[11px] text-gray-600">Tu mensaje: “{l.envio.mensaje}”</p>
                  ) : null}
                  <p className="m-0 mt-2 text-xs font-medium text-gray-600">Bajar el lote (el mismo que baja el laboratorio)</p>
                  <div className="mt-1 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      className={btnFormato}
                      onClick={() => descargar("lotes/zip", { lote: l.nombre })}
                      title="Un PDF por trabajo, en orden de impresión"
                    >
                      <span>PDF</span>
                      <span className="text-[11px] font-normal text-gray-500">ZIP, uno por trabajo</span>
                    </button>
                    <button
                      type="button"
                      className={btnFormato}
                      disabled={l.libritos > MAX_ZIP_JPG}
                      title={
                        l.libritos > MAX_ZIP_JPG
                          ? `El ZIP de JPG admite hasta ${MAX_ZIP_JPG}: bajá el de PDF o armá lotes más chicos.`
                          : "Un JPG de 300 dpi por cara, con el alumno y la cara en el nombre"
                      }
                      onClick={() => descargar("lotes/zip", { lote: l.nombre }, "jpg")}
                    >
                      <span>JPG</span>
                      <span className="text-[11px] font-normal text-gray-500">ZIP, uno por cara</span>
                    </button>
                    <button
                      type="button"
                      className={btnFormato}
                      disabled={l.libritos === 0 || l.libritos > 40}
                      title={
                        l.libritos === 0
                          ? "Este lote no tiene libritos: las copias van en el ZIP."
                          : l.libritos > 40
                            ? "El PDF único admite hasta 40: bajá el ZIP."
                            : "Todos los libritos en un solo PDF"
                      }
                      onClick={() => descargar("lotes/pdf", { lote: l.nombre })}
                    >
                      <span>PDF único</span>
                      <span className="text-[11px] font-normal text-gray-500">todo junto</span>
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btnPrincipal}
                      disabled={!!ocupado}
                      onClick={() =>
                        void marcar("IMPRESO", { lote: l.nombre }, `¿Volvió impreso todo el ${l.nombre}? Pasa a «Listos para entregar».`)
                      }
                    >
                      Marcar lote impreso
                    </button>
                    <button
                      type="button"
                      className={btnSecundario}
                      onClick={() => descargar("etiquetas", { lote: l.nombre })}
                      title="Las etiquetas de los sobres de este lote (A4, 24 por hoja). También van dentro del ZIP."
                    >
                      Etiquetas
                    </button>
                  </div>
                </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {marcadosImpresos ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnSecundario}
                  disabled={!!ocupado}
                  onClick={() =>
                    void marcar(
                      "IMPRESO",
                      { ids: impresos, copias: copiasImpresas },
                      `¿Volvieron impresos los ${marcadosImpresos} que marcaste?`,
                    )
                  }
                >
                  Marcar impresos los elegidos ({marcadosImpresos})
                </button>
              </div>
            ) : null}
            {nota(
              "Cuando el laboratorio te los devuelva, marcá el lote impreso: pasa a «Listos para entregar» y el lote queda «Recibido» en el laboratorio. Si alguno salió mal, marcalo y tocá «Volver a «Para imprimir»» para sacarlo del lote y reimprimirlo.",
            )}
          </>
        );
      }
      case "PARA_ENTREGAR":
      case "LISTO_PARA_RETIRAR": {
        const base = elegidas.length ? elegidas : filas;
        const ids = disenosDe(base, (d) => !!d.printedAt && !d.deliveredAt);
        const copias = copiasDe(base, (c) => !!c.printedAt && !c.deliveredAt);
        const trabajos = ids.length + copias.length;
        const listos = vistaEfectiva === "LISTO_PARA_RETIRAR";
        return (
          <>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={listos ? btnSecundario : btnPrincipal}
                disabled={!!ocupado || base.length === 0}
                onClick={() => setAvisoRetiro({ pedidos: base.map(paraAvisar), reenvio: listos })}
              >
                {listos ? "Volver a avisar" : "Avisar a las familias"} ({base.length})
              </button>
              <button
                type="button"
                className={btnSecundario}
                disabled={trabajos === 0}
                onClick={() => descargar("etiquetas", { ids, copias })}
              >
                Imprimir etiquetas{trabajos ? ` (${trabajos})` : ""}
              </button>
              <button
                type="button"
                className={btnSecundario}
                disabled={!!ocupado || trabajos === 0}
                onClick={() =>
                  void marcar(
                    "ENTREGADO",
                    { ids, copias },
                    `¿Marcar entregados ${textoTrabajos(ids.length, copias.length)}${elegidas.length ? "" : " (todos los de este paso)"}?`,
                  )
                }
              >
                Marcar entregados{trabajos ? ` (${trabajos})` : ""}
              </button>
            </div>
            {nota(
              (elegidas.length ? "Va sólo lo que marcaste. " : "Sin marcar nada, va todo lo de este paso. ") +
                (listos
                  ? "Las familias ya recibieron tu aviso de cuándo y dónde retirar. Cuando se los des, marcalos entregados."
                  : "«Avisar a las familias» les manda un correo con tu mensaje (cuándo y dónde se retiran: personalmente, por secretaría…) y los pasa a «Listo para retirar». ") +
                " Las etiquetas salen en hoja A4 (24 por hoja), en el mismo orden que el lote: alumno, curso y colegio. Filtrá por curso para armar los sobres de a un curso.",
            )}
          </>
        );
      }
      case "ENTREGADO":
        return nota("Listo: estos pedidos ya terminaron.");
      default:
        return nota("Pedidos de la tienda escolar con el pago pendiente o cancelados: no entran en la línea.");
    }
  }

  // ------------------------------------------------------------------ pantalla

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50">
        <PhotographerDashboardHeader photographer={photographer} />
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-gray-600">Cargando pedidos...</p>
        </div>
      </div>
    );
  }

  const formatARS = (cents: number) =>
    new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }).format(cents / 100);
  const tituloVista = vistaEfectiva === "FUERA" ? "Fuera de la línea" : INFO_PASOS[vistaEfectiva].titulo;
  return (
    <div className="min-h-screen bg-gray-50">
      <PhotographerDashboardHeader photographer={photographer} />
      <DsPageShell className="py-8">
        <DsDashboardInner className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <h1 className="text-xl md:text-2xl font-bold text-gray-900 mb-2">Pedidos escolares</h1>
              <p className="ds-readable-text ds-readable-text--fluid text-gray-600">
                Cada pedido, desde que la familia paga hasta que lo recibe. Tocá un paso para ver sus pedidos y lo que
                tenés que hacer.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
              {/* Enlace común (no <Link>): la cámara sólo está permitida si la página se carga entera. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/equipo/entregar" className="inline-flex items-center gap-2 rounded-lg bg-[#c27b3d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b06c31]">
                Entregar con QR
              </a>
              <Link href="/fotografo/escuelas" className="text-[#c27b3d] hover:underline text-sm">
                ← Volver a Escolar
              </Link>
              <Link href="/fotografo/impresiones" className="text-[#c27b3d] hover:underline text-sm">
                Impresiones de pedidos comunes →
              </Link>
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-600 mb-1" htmlFor="buscar-pedidos">
              Buscar
            </label>
            <div className="relative">
              <input
                id="buscar-pedidos"
                type="search"
                value={busqueda}
                onChange={(e) => {
                  setBusqueda(e.target.value);
                  setSeleccion(new Set());
                }}
                placeholder="Nombre, correo, teléfono, número de pedido, curso, lote…"
                autoComplete="off"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              />
            </div>
            {buscando ? (
              <p className="mt-1 text-xs text-gray-600">
                {buscados.length === 0
                  ? "Ningún pedido coincide con la búsqueda."
                  : `${buscados.length} ${buscados.length === 1 ? "pedido coincide" : "pedidos coinciden"} con la búsqueda (en todos los pasos).`}{" "}
                <button type="button" className="text-[#c27b3d] hover:underline" onClick={() => setBusqueda("")}>
                  Borrar búsqueda
                </button>
              </p>
            ) : null}
          </div>

          <div className="relative flex flex-wrap gap-4">
            <div>
              <label className="block text-xs text-gray-600 mb-1" htmlFor="filtro-escuela">
                Escuela
              </label>
              <select
                id="filtro-escuela"
                value={filterSchool}
                onChange={(e) => {
                  setFilterSchool(e.target.value);
                  setFilterAlbum(null);
                  setFilterCursos([]);
                  setSeleccion(new Set());
                }}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="">Todas</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            {filterSchool && albumes.length > 1 ? (
              <div>
                <label className="block text-xs text-gray-600 mb-1" htmlFor="filtro-album">
                  Álbum
                </label>
                <select
                  id="filtro-album"
                  value={filterAlbum ?? ""}
                  onChange={(e) => {
                    setFilterAlbum(e.target.value ? Number(e.target.value) : null);
                    setFilterCursos([]);
                    setSeleccion(new Set());
                  }}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">Todos</option>
                  {albumes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <FiltroDeCursos
              cursos={cursos}
              elegidos={filterCursos}
              onCambiar={(elegidos) => {
                setFilterCursos(elegidos);
                setSeleccion(new Set());
              }}
            />
          </div>

          {albumDeLaRegla ? (
            <QuienEligeEnPedidos
              albumId={albumDeLaRegla.id}
              albumTitulo={albumDeLaRegla.title}
              onGuardado={() => {
                setLado(null);
                void recargar();
              }}
            />
          ) : filterSchool && albumes.length > 1 ? (
            <p className="m-0 text-sm text-gray-600">
              Este colegio tiene {albumes.length} álbumes. Elegí uno en «Álbum» para ver o cambiar quién elige las fotos.
            </p>
          ) : null}

          <BarraDePasos
            pasos={PASOS_EMBUDO.map((p) => ({
              clave: p,
              numero: INFO_PASOS[p].numero,
              titulo: INFO_PASOS[p].titulo,
              ayuda: INFO_PASOS[p].ayuda,
              cantidad: conteo[p],
            }))}
            activo={vistaEfectiva === "FUERA" ? null : vistaEfectiva}
            onElegir={elegirVista}
          />
          {fuera > 0 ? (
            <button
              type="button"
              onClick={() => elegirVista("FUERA")}
              className={`-mt-3 text-xs ${vistaEfectiva === "FUERA" ? "font-semibold text-[#c27b3d]" : "text-gray-500 hover:text-[#c27b3d]"}`}
            >
              Fuera de la línea: {conteo.PAGO_PENDIENTE} con pago pendiente · {conteo.CANCELADO} cancelados
            </button>
          ) : null}

          {/* Lo que hay que hacer en este paso */}
          <Card className="space-y-2 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-base font-semibold text-gray-900">
                {vistaEfectiva === "FUERA" ? tituloVista : `${INFO_PASOS[vistaEfectiva].numero}. ${tituloVista}`}
                <span className="ml-2 text-sm font-normal text-gray-500">
                  {vistaEfectiva === "FUERA" ? "" : INFO_PASOS[vistaEfectiva].ayuda}
                </span>
              </h2>
              {elegidas.length > 0 ? (
                <span className="text-sm text-gray-700">{plural(elegidas.length, "marcado", "marcados")}</span>
              ) : null}
            </div>
            {barraDeAcciones()}
            {botonVolver()}
            {mensaje ? (
              <p
                role="status"
                className={`m-0 rounded-lg px-3 py-2 text-sm ${
                  mensaje.tono === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
                }`}
              >
                {mensaje.texto}
              </p>
            ) : null}
          </Card>

          {filas.length === 0 ? (
            <Card className="overflow-hidden p-0">
              <DsEmptyState variant="tight">
                {cargandoLista
                  ? "Cargando pedidos…"
                  : vistaEfectiva !== "FUERA" && PASOS_PROXIMAMENTE.includes(vistaEfectiva)
                    ? "No hay pedidos en este paso. Para los packs cobrados por fuera, la imprenta y la entrega se van a registrar muy pronto."
                    : "No hay pedidos en este paso con estos filtros."}
              </DsEmptyState>
            </Card>
          ) : (
            <div className="ds-table-scroll overflow-x-auto rounded-xl border border-gray-100 bg-white">
              <table className="w-full min-w-[920px] text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="w-10 py-3 px-3">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos"
                        checked={todasElegidas}
                        onChange={alternarTodas}
                        className="h-4 w-4 accent-[#c27b3d]"
                      />
                    </th>
                    <th className="text-left py-3 px-3 font-medium">Alumno</th>
                    <th className="text-left py-3 px-3 font-medium">Curso</th>
                    <th className="text-left py-3 px-3 font-medium">Escuela</th>
                    <th className="text-left py-3 px-3 font-medium">Adulto</th>
                    <th className="text-left py-3 px-3 font-medium">Pagó</th>
                    <th className="text-left py-3 px-3 font-medium">Qué hacer</th>
                    <th className="text-left py-3 px-3 font-medium">Etiquetas</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((o) => (
                    <tr
                      key={clave(o)}
                      className={`border-b border-gray-100 align-top ${seleccion.has(clave(o)) ? "bg-[#c27b3d]/5" : "hover:bg-gray-50"}`}
                    >
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${alumnoDe(o)}`}
                          checked={seleccion.has(clave(o))}
                          onChange={() => alternar(o)}
                          className="h-4 w-4 accent-[#c27b3d]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-medium text-gray-900">{alumnoDe(o)}</span>
                        {o.isDemo ? (
                          <span
                            className="ml-2 inline-flex rounded bg-fuchsia-100 px-1.5 py-0.5 text-[11px] font-bold text-fuchsia-800"
                            title="Tu prueba del canje con «Probar canje»: no se cobra, no entra en tus ventas y nunca manda correos."
                          >
                            DEMO
                          </span>
                        ) : null}
                        <div className="text-xs text-gray-500">
                          {o.kind === "PACK_EXTERNO"
                            ? "Pack cobrado por fuera"
                            : o.kind === "COMPRA_APARTE"
                              ? "Copia comprada aparte"
                              : "Tienda escolar"}
                        </div>
                        {o.enEscuela ? (
                          <div className="mt-1 text-xs font-medium text-emerald-800">
                            {o.enEscuela.texto}
                            {o.enEscuela.revisar ? (
                              <span
                                className="ml-1.5 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800"
                                title="El sobre ya está en la escuela pero el pedido figura en un paso anterior: revisalo."
                              >
                                revisar
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">{textoCurso(o.schoolCourse) ?? "—"}</td>
                      <td className="py-3 px-3">
                        <div>{o.album?.school?.name ?? "—"}</div>
                        {o.album ? (
                          <Link href={`/dashboard/albums/${o.album.id}`} className="text-xs text-[#c27b3d] hover:underline">
                            {o.album.title}
                          </Link>
                        ) : null}
                      </td>
                      <td className="py-3 px-3">
                        <div>{o.buyerName ?? "—"}</div>
                        <div className="text-xs text-gray-500 break-all">{o.buyerEmail}</div>
                        {o.buyerPhone ? <div className="text-xs text-gray-500">{o.buyerPhone}</div> : null}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div>
                          {new Date(o.createdAt).toLocaleDateString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            timeZone: "America/Argentina/Buenos_Aires",
                          })}
                        </div>
                        <div className="text-xs text-gray-500">{o.isDemo ? "Prueba" : formatARS(o.totalCents)}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-0.5">
                          {accionesDeFila(o)}
                          {verPedidoDe(o)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {esDelAlbum(o) ? (
                          <span className="text-gray-400 text-xs">—</span>
                        ) : (
                          <a
                            href={`/api/fotografo/escuelas/pedidos/${o.id}/labels`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#c27b3d] hover:underline text-xs"
                          >
                            Imprimir etiquetas
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DsDashboardInner>
      </DsPageShell>

      {revision ? <RevisionDeCorrido disenos={revision} onClose={alCerrarRevision} /> : null}
      {avisoRetiro ? (
        <DialogoAvisoRetiro
          pedidos={avisoRetiro.pedidos}
          reenvio={avisoRetiro.reenvio}
          fotografo={typeof photographer?.name === "string" ? photographer.name : null}
          onCancelar={() => setAvisoRetiro(null)}
          onListo={(r) => void alAvisarRetiro(r)}
        />
      ) : null}
      {envio ? (
        <DialogoEnviarLoteEscolar
          trabajos={textoTrabajos(envio.ids.length, envio.copias.length)}
          libritos={envio.ids.length}
          topeJpg={MAX_ZIP_JPG}
          topePdf={MAX_LIBRITOS_POR_ZIP}
          enviando={ocupado === "lote"}
          error={errorEnvio}
          onCancelar={() => setEnvio(null)}
          onEnviar={(datos) => void enviarAlLaboratorio(datos)}
        />
      ) : null}

      <FichaPedidoEscolarLateral
        pedido={(fichaAbierta ? orders.find((o) => clave(o) === fichaAbierta) : null) ?? null}
        onCerrar={() => setFichaAbierta(null)}
        onCambio={() => recargar(true)}
      />
    </div>
  );
}
