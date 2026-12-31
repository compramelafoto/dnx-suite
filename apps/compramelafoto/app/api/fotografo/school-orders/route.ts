import { NextRequest, NextResponse } from "next/server";
import { OrderOrigin, OrderStatus, prisma } from "@/lib/prisma";
import { parseExternalPreventaRefs } from "@/lib/canje-externo/external-preventa";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { logLegacyPreventaUsage } from "@/lib/observability/legacy-preventa-usage";
import { emptySlotIds, parseDesignV2Data } from "@/lib/design-v2/design-data";
import { conAvisoDeRetiro, ubicarPedido, type UbicacionEnEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import { avisosDeRetiro } from "@/lib/schools/aviso-de-retiro-server";
import type { PedidoDeRetiro } from "@/lib/schools/aviso-de-retiro";
import { quienElige, type ReglaEleccion } from "@/lib/schools/quien-elige-las-fotos";
import { cargarReglas } from "@/lib/schools/quien-elige-las-fotos-server";
import { fechaAvisoFotosListas } from "@/lib/preventa-canjeable/aviso-fotos-listas";
import { enEscuelaDe } from "@/lib/entrega-qr/servicio";
import { observacionEnEscuela } from "@/lib/entrega-qr/observacion-escuela";
import { comprasAparteEscolares } from "@/lib/orders/print-export/extras-de-la-familia";
import { canjesCompletosDeTienda } from "@/lib/schools/canje-de-tienda";
import { avanceDeCanjes, packsDeTienda } from "@/lib/schools/canje-de-tienda-server";
import { canjeDePreventas } from "@/lib/design-v2/contenido-escolar";
import { escolaresSegunModo } from "@/lib/imprimir-y-entregar/modo-completo";
import { cursoDelPedido } from "@/lib/preventa-canjeable/curso-del-pedido";

/** Desde cuándo la familia pudo elegir: el aviso «ya están las fotos». Sin aviso, `null` (no corre el plazo). */
function inicioDelPack(p: { redemptionPaymentRefsJson: unknown }): Date | null {
  const aviso = fechaAvisoFotosListas(p.redemptionPaymentRefsJson);
  const fecha = aviso ? new Date(aviso) : null;
  return fecha && Number.isFinite(fecha.getTime()) ? fecha : null;
}

type DisenoFila = {
  id: number;
  status: string;
  reviewNote: string | null;
  /** Cuándo se aprobó: desde ahí espera para imprimirse. */
  approvedAt: Date | null;
  /** Huecos sin foto (sólo se calcula para los que esperan revisión). */
  emptySlots: number;
  /** Producción: lote de impresión y fechas de enviado, impreso y entregado. */
  printBatchName: string | null;
  sentToPrintAt: Date | null;
  printedAt: Date | null;
  deliveredAt: Date | null;
};

/** Lo que se lee como mucho de la tienda escolar y de los packs. */
const TOPE_TIENDA = 200;
const TOPE_PACKS = 1000;

const PRODUCCION = { printBatchName: true, sentToPrintAt: true, printedAt: true, deliveredAt: true } as const;

function produccion(d: {
  printBatchName: string | null;
  sentToPrintAt: Date | null;
  printedAt: Date | null;
  deliveredAt: Date | null;
}) {
  return {
    printBatchName: d.printBatchName,
    sentToPrintAt: d.sentToPrintAt,
    printedAt: d.printedAt,
    deliveredAt: d.deliveredAt,
  };
}

/** Huecos vacíos de los diseños que esperan revisión: aprobar en lote avisa si van a salir vacíos. */
async function huecosVaciosDe(ids: number[]): Promise<Map<number, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.designProject.findMany({
    where: { id: { in: ids } },
    select: { id: true, currentRevision: { select: { dataJson: true } } },
  });
  const out = new Map<number, number>();
  for (const r of rows) {
    const data = parseDesignV2Data(r.currentRevision?.dataJson);
    out.set(r.id, data ? emptySlotIds(data).length : 0);
  }
  return out;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: Listar pedidos escolares (PreCompraOrder con schoolCourseId o álbum vinculado a escuela) */
export async function GET(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
    if (error || !user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const schoolId = searchParams.get("schoolId");
    const albumId = searchParams.get("albumId");
    const status = searchParams.get("status");

    const where: any = {
      album: { userId: user.id },
    };

    if (schoolId && Number.isFinite(Number(schoolId))) {
      where.album = { ...where.album, schoolId: Number(schoolId) };
    }
    if (albumId && Number.isFinite(Number(albumId))) {
      where.albumId = Number(albumId);
    }
    if (status && ["CREATED", "PAID_HELD", "CANCELED"].includes(status)) {
      where.status = status;
    }
    // Los estados de los packs cobrados por fuera no existen en la tienda escolar.
    const soloPacksExternos = status === "POR_CANJEAR" || status === "CANJEADO" || status === "DEMO";

    const orders = soloPacksExternos ? [] : await prisma.preCompraOrder.findMany({
      where,
      include: {
        album: { select: { id: true, title: true, publicSlug: true, schoolId: true, school: { select: { id: true, name: true } } } },
        schoolCourse: { select: { id: true, name: true, division: true } },
        items: {
          select: {
            id: true,
            status: true,
            designProject: {
              select: {
                id: true,
                status: true,
                reviewNote: true,
                approvedAt: true,
                ...PRODUCCION,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: TOPE_TIENDA,
    });

    let recortado = orders.length === TOPE_TIENDA;
    const pendientesTienda = orders.flatMap((o) =>
      o.items
        .map((i) => i.designProject)
        .filter((d): d is NonNullable<typeof d> => d?.status === "PENDING_PHOTOGRAPHER_APPROVAL")
        .map((d) => d.id),
    );
    const huecosTienda = await huecosVaciosDe(pendientesTienda);

    /** Los ítems de cada pedido de la tienda como los ve el embudo (para reubicarlo si ya se canjeó). */
    const itemsEmbudo = new Map(
      orders.map((o) => [
        o.id,
        o.items.map((i) => ({
          status: i.status as string,
          diseno: i.designProject ? { status: i.designProject.status as string, ...produccion(i.designProject) } : null,
        })),
      ]),
    );

    const payload: Array<Record<string, unknown>> = orders.map((o) => {
      const { items: rawItems, ...orderRest } = o;
      const disenos: DisenoFila[] = rawItems
        .map((i) => i.designProject)
        .filter((d): d is NonNullable<typeof d> => d != null)
        .map((d) => ({
          id: d.id,
          status: d.status,
          reviewNote: d.reviewNote,
          approvedAt: d.approvedAt,
          emptySlots: huecosTienda.get(d.id) ?? 0,
          ...produccion(d),
        }));
      const curso = cursoDelPedido(o);
      return {
        ...orderRest,
        // Si el padre escribió el curso a mano (escuela sin cursos), se muestra igual.
        schoolCourse: o.schoolCourse ?? (curso ? { id: 0, name: curso.name, division: curso.division } : null),
        kind: "TIENDA_ESCOLAR",
        isDemo: false,
        paso: ubicarPedido({
          kind: "TIENDA_ESCOLAR",
          orderStatus: o.status,
          items: rawItems.map((i) => ({
            status: i.status,
            diseno: i.designProject ? { status: i.designProject.status, ...produccion(i.designProject) } : null,
          })),
        }),
        disenos,
        items: rawItems.map((item) => ({
          id: item.id,
          status: item.status,
          designProjectId: item.designProject?.id ?? null,
          designProjectStatus: item.designProject?.status ?? null,
        })),
      };
    });

    /*
     * Quién elige las fotos (regla de la preventa del álbum) y qué packs se pueden elegir. En la
     * tienda escolar, los packs son los `Order` PREVENTA_PACK cuyo `preCompraPaymentRef` es la
     * pre-compra.
     */
    const ahora = new Date();
    const reglas = new Map<number, ReglaEleccion>();
    const reglaDe = async (albumId: number | null | undefined): Promise<ReglaEleccion | null> => {
      if (!albumId) return null;
      if (!reglas.has(albumId)) for (const [id, r] of await cargarReglas([albumId])) reglas.set(id, r);
      return reglas.get(albumId) ?? null;
    };
    for (const [id, r] of await cargarReglas(orders.map((o) => o.albumId))) reglas.set(id, r);
    const porCanjearTienda = payload.filter((f) => f.paso === "POR_CANJEAR").map((f) => Number(f.id));
    const todosLosPacksTienda = await packsDeTienda(porCanjearTienda);
    const packsTienda = todosLosPacksTienda.filter((p) => p.redemptionOrderId == null);

    /*
     * Pedidos de la tienda con el pack YA canjeado cuyo ítem no avanzó: pasa con los canjes sin
     * librito (sólo copias o digitales, como «Misma foto para todos» con la grupal), que dejan el
     * ítem en APPROVED_BY_MATCH. Sin esto quedaban en «Por canjear» y, sin pack para elegir, del
     * lado de la familia. Se ubican como cualquier canje: copias «Para imprimir», digitales
     * «Entregado». La misma regla usa el QR del sobre (`canje-de-tienda.ts`).
     */
    const canjesTienda = canjesCompletosDeTienda(todosLosPacksTienda);
    if (canjesTienda.size) {
      const avances = await avanceDeCanjes([...canjesTienda.values()]);
      for (const fila of payload) {
        const canjeId = canjesTienda.get(String(fila.id));
        if (canjeId == null) continue;
        const avance = avances.get(canjeId) ?? { disenos: [], tieneCopiasFisicas: false, copias: null };
        const delCanje = avance.disenos;
        fila.paso = ubicarPedido({
          kind: "TIENDA_ESCOLAR",
          orderStatus: "PAID_HELD",
          items: itemsEmbudo.get(Number(fila.id)) ?? [],
          canje: avance,
        });
        fila.redemptionOrderId = canjeId;
        fila.copias = avance.copias;
        if (delCanje.length) {
          fila.disenos = [
            ...((fila.disenos as DisenoFila[]) ?? []),
            ...delCanje.map((d): DisenoFila => ({ id: d.id, status: d.status, reviewNote: d.reviewNote, approvedAt: d.approvedAt, emptySlots: 0, ...produccion(d) })),
          ];
        }
      }
    }

    for (const fila of payload) {
      const packs = packsTienda.filter((p) => String(p.preCompraPaymentRef ?? "").trim() === String(fila.id));
      fila.packOrderIds = fila.paso === "POR_CANJEAR" ? packs.map((p) => p.id) : [];
      const regla = await reglaDe((fila.album as { id: number } | null)?.id);
      fila.eligeQuien =
        fila.paso === "POR_CANJEAR" && regla
          ? packs.length
            ? packs.some((p) => quienElige(regla, { inicio: inicioDelPack(p) }, ahora) === "FOTOGRAFO")
              ? "FOTOGRAFO"
              : "FAMILIA"
            : "FAMILIA" // sin pack para elegir desde acá: queda del lado de la familia
          : null;
    }

    /*
     * Packs cobrados por fuera (importados del Excel, como San Patricio) y sus pruebas DEMO.
     * Son pedidos del álbum, no de la tienda escolar, así que antes no aparecían acá: ni los 500
     * de las familias ni los canjes de prueba del fotógrafo.
     */
    const incluirExternos = !status || soloPacksExternos;
    if (incluirExternos) {
      const escuelaElegida =
        schoolId && Number.isFinite(Number(schoolId))
          ? await prisma.school.findUnique({ where: { id: Number(schoolId) }, select: { id: true, name: true } })
          : null;
      const packs = await prisma.order.findMany({
        where: {
          origin: OrderOrigin.PREVENTA_PACK,
          status: OrderStatus.PAID,
          album: { userId: user.id },
          ...(albumId && Number.isFinite(Number(albumId)) ? { albumId: Number(albumId) } : {}),
          ...(status === "DEMO" ? { isTest: true } : {}),
          ...(status === "POR_CANJEAR" ? { isTest: false, redemptionOrderId: null } : {}),
          ...(status === "CANJEADO" ? { isTest: false, redemptionOrderId: { not: null } } : {}),
        },
        select: {
          id: true,
          createdAt: true,
          buyerEmail: true,
          buyerName: true,
          buyerPhone: true,
          totalCents: true,
          isTest: true,
          preCompraPaymentRef: true,
          redemptionOrderId: true,
          redemptionPaymentRefsJson: true,
          album: { select: { id: true, title: true, publicSlug: true, schoolId: true, school: { select: { id: true, name: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: TOPE_PACKS,
      });
      recortado ||= packs.length === TOPE_PACKS;
      const canjes = packs.map((p) => p.redemptionOrderId).filter((id): id is number => id != null);
      const [disenos, conCopias, avancesDeCopias] = canjes.length
        ? await Promise.all([
            prisma.designProject.findMany({
              where: { albumOrderId: { in: canjes } },
              select: { id: true, status: true, albumOrderId: true, reviewNote: true, approvedAt: true, ...PRODUCCION },
              orderBy: { id: "asc" },
            }),
            // Canjes con copias impresas o cuadros: sin librito, igual hay algo para imprimir.
            prisma.orderItem.findMany({
              where: { orderId: { in: canjes }, productType: { not: "DIGITAL" } },
              select: { orderId: true },
              distinct: ["orderId"],
            }),
            // Avance de imprenta de los canjes de sólo copias (los libritos lo guardan en su diseño).
            prisma.schoolCopiesPrintJob.findMany({
              where: { orderId: { in: canjes } },
              select: { orderId: true, ...PRODUCCION },
            }),
          ])
        : [[], [], []];
      const avancePorCanje = new Map(avancesDeCopias.map((a) => [a.orderId, produccion(a)]));
      const canjesConCopias = new Set(conCopias.map((c) => c.orderId));
      const huecosPacks = await huecosVaciosDe(
        disenos.filter((d) => d.status === "PENDING_PHOTOGRAPHER_APPROVAL").map((d) => d.id),
      );
      for (const p of packs) {
        const externo = parseExternalPreventaRefs(p.redemptionPaymentRefsJson);
        // Sólo los packs cargados del Excel y las pruebas: los packs comprados en la plataforma
        // ya tienen su pedido escolar.
        if (!externo && !p.isTest) continue;
        // Preventa de prueba comprada en la tienda (pago simulado): ya figura por su pre-compra.
        if (p.isTest && p.preCompraPaymentRef) continue;
        const escuela = p.album?.school ?? (externo?.schoolName ? { id: 0, name: externo.schoolName } : null);
        if (escuelaElegida) {
          const coincide =
            p.album?.schoolId === escuelaElegida.id ||
            (escuela?.name ?? "").trim().toLowerCase() === escuelaElegida.name.trim().toLowerCase();
          if (!coincide) continue;
        }
        const reglaDelPack = await reglaDe(p.album?.id);
        const nombre = externo?.studentName?.trim() ?? "";
        const delCanje = disenos.filter((d) => p.redemptionOrderId != null && d.albumOrderId === p.redemptionOrderId);
        const tieneCopiasFisicas = p.redemptionOrderId != null && canjesConCopias.has(p.redemptionOrderId);
        // Sólo copias, sin librito: su avance viaja aparte (vacío hasta que entra en un lote).
        const copias =
          tieneCopiasFisicas && delCanje.length === 0
            ? (avancePorCanje.get(p.redemptionOrderId!) ?? {
                printBatchName: null,
                sentToPrintAt: null,
                printedAt: null,
                deliveredAt: null,
              })
            : null;
        payload.push({
          kind: "PACK_EXTERNO",
          id: p.id,
          createdAt: p.createdAt,
          buyerEmail: p.buyerEmail ?? "",
          buyerName: p.buyerName ?? externo?.parentName ?? null,
          buyerPhone: p.buyerPhone,
          studentFirstName: nombre || null,
          studentLastName: null,
          // Order.totalCents está en pesos; la pantalla espera centavos como la tienda escolar.
          totalCents: p.isTest ? 0 : Math.round(Number(p.totalCents ?? 0) * 100),
          status: p.isTest ? "DEMO" : p.redemptionOrderId != null ? "CANJEADO" : "POR_CANJEAR",
          redemptionOrderId: p.redemptionOrderId,
          packOrderIds: p.redemptionOrderId == null ? [p.id] : [],
          eligeQuien:
            p.redemptionOrderId == null && reglaDelPack
              ? quienElige(reglaDelPack, { inicio: inicioDelPack(p) }, ahora)
              : null,
          isDemo: p.isTest,
          paso: ubicarPedido({
            kind: "PACK_EXTERNO",
            canjeado: p.redemptionOrderId != null,
            disenos: delCanje.map((d) => ({ status: d.status, ...produccion(d) })),
            tieneCopiasFisicas,
            copias,
          }),
          copias,
          disenos: delCanje.map(
            (d): DisenoFila => ({
              id: d.id,
              status: d.status,
              reviewNote: d.reviewNote,
              approvedAt: d.approvedAt,
              emptySlots: huecosPacks.get(d.id) ?? 0,
              ...produccion(d),
            }),
          ),
          album: p.album ? { ...p.album, school: escuela } : null,
          schoolCourse: externo?.courseName ? { id: 0, name: externo.courseName, division: null } : null,
          items: delCanje.map((d) => ({ id: 0, status: "", designProjectId: d.id, designProjectStatus: d.status })),
        });
      }

      /*
       * Copias que una familia compró aparte de su pack (la galería o «¿Sumás más fotos?»): pedido
       * propio, con el alumno de su canje, que avanza solo por los lotes. Antes viajaban pegadas al
       * canje y, si el canje ya estaba en imprenta, quedaban sin aparecer en ningún lado.
       */
      if (status !== "DEMO" && status !== "POR_CANJEAR") {
        const compras = await comprasAparteEscolares({
          photographerId: user.id,
          ...(albumId && Number.isFinite(Number(albumId)) ? { albumId: Number(albumId) } : {}),
        });
        const [albumes, avancesCompras] = compras.length
          ? await Promise.all([
              prisma.album.findMany({
                where: { id: { in: [...new Set(compras.map((c) => c.albumId))] } },
                select: { id: true, title: true, publicSlug: true, schoolId: true, school: { select: { id: true, name: true } } },
              }),
              prisma.schoolCopiesPrintJob.findMany({
                where: { orderId: { in: compras.map((c) => c.orderId) } },
                select: { orderId: true, ...PRODUCCION },
              }),
            ])
          : [[], []];
        const albumDe = new Map(albumes.map((a) => [a.id, a]));
        const avanceDe = new Map(avancesCompras.map((a) => [a.orderId, produccion(a)]));
        for (const c of compras) {
          const album = albumDe.get(c.albumId) ?? null;
          const escuela = album?.school ?? (c.escuela ? { id: 0, name: c.escuela } : null);
          if (escuelaElegida) {
            const coincide =
              album?.schoolId === escuelaElegida.id ||
              (escuela?.name ?? "").trim().toLowerCase() === escuelaElegida.name.trim().toLowerCase();
            if (!coincide) continue;
          }
          const copias = avanceDe.get(c.orderId) ?? {
            printBatchName: null,
            sentToPrintAt: null,
            printedAt: null,
            deliveredAt: null,
          };
          payload.push({
            kind: "COMPRA_APARTE",
            id: c.orderId,
            createdAt: c.createdAt,
            buyerEmail: c.buyerEmail ?? "",
            buyerName: c.buyerName,
            buyerPhone: c.buyerPhone,
            studentFirstName: c.alumno,
            studentLastName: null,
            // Order.totalCents está en pesos; la pantalla espera centavos como la tienda escolar.
            totalCents: Math.round(c.totalCents * 100),
            status: "CANJEADO",
            // El pedido de la compra hace de «canje»: con él se descarga, se manda al lote y se marca.
            redemptionOrderId: c.orderId,
            canjeDelAlumno: c.canjeId,
            packOrderIds: [],
            eligeQuien: null,
            isDemo: false,
            paso: ubicarPedido({
              kind: "PACK_EXTERNO",
              canjeado: true,
              disenos: [],
              tieneCopiasFisicas: true,
              copias,
            }),
            copias,
            disenos: [],
            album: album ? { ...album, school: escuela } : null,
            schoolCourse: c.curso ? { id: 0, name: c.curso, division: null } : null,
            items: [],
          });
        }
      }
      payload.sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
    }

    /*
     * «Listo para retirar»: los pedidos «Para entregar» a los que el fotógrafo ya les mandó el
     * aviso de retiro. Sale del aviso guardado, no de las piezas (que siguen impresas).
     */
    const paraEntregar = payload
      .filter((f) => f.paso === "PARA_ENTREGAR")
      .map((f): PedidoDeRetiro => ({ kind: f.kind as PedidoDeRetiro["kind"], id: Number(f.id) }));
    // Si falla (p. ej. la tabla todavía no existe en la base) el listado sale igual, sin el paso.
    const avisos = await avisosDeRetiro(paraEntregar).catch((e) => {
      console.warn("[school-orders] no se pudieron leer los avisos de retiro", e);
      return new Map<string, { sentAt: Date; sendCount: number }>();
    });
    for (const fila of payload) {
      const aviso = avisos.get(`${fila.kind}-${fila.id}`) ?? null;
      fila.paso = conAvisoDeRetiro(fila.paso as UbicacionEnEmbudo, aviso != null);
      fila.avisoRetiro = fila.paso === "LISTO_PARA_RETIRAR" ? aviso : null;
    }

    /*
     * «En poder de la escuela»: el evento EN_ESCUELA del QR de entrega. Una sola consulta por tipo.
     * Tienda: lo registra el ítem (`PreCompraOrderItem`); canje: el pedido del canje (`Order`), que
     * en las filas es `redemptionOrderId` (las compras aparte lo usan como su propio canje).
     */
    const idsTienda = payload
      .filter((f) => f.kind === "TIENDA_ESCOLAR")
      .flatMap((f) => ((f.items as Array<{ id: number }> | undefined) ?? []).map((i) => i.id));
    /*
     * La familia de la tienda que ya canjeó tiene además la etiqueta de su canje: si la escuela
     * escaneó ésa, también vale para la fila de la tienda (aunque el ítem ya hubiera avanzado y la
     * fila no lleve `redemptionOrderId`). Mismo vínculo que usa la etiqueta (`canjeDePreventas`).
     */
    let canjeDeLaTienda = new Map<number, number>();
    try {
      canjeDeLaTienda = await canjeDePreventas(payload.filter((f) => f.kind === "TIENDA_ESCOLAR").map((f) => Number(f.id)));
    } catch (e) {
      console.warn("[school-orders] no se pudo leer el canje de la tienda para «En poder de la escuela»", e);
    }
    const canjeDeFila = (f: Record<string, unknown>): number | undefined =>
      typeof f.redemptionOrderId === "number"
        ? f.redemptionOrderId
        : f.kind === "TIENDA_ESCOLAR"
          ? canjeDeLaTienda.get(Number(f.id))
          : undefined;
    const idsCanje = payload.map(canjeDeFila).filter((id): id is number => typeof id === "number");
    // Si falla (p. ej. la tabla EntregaEvento todavía no existe en la base) el listado sale igual, sin la observación.
    let enEscuelaTienda = new Map<number, { nombre: string; at: Date }>();
    let enEscuelaCanje = new Map<number, { nombre: string; at: Date }>();
    try {
      [enEscuelaTienda, enEscuelaCanje] = await Promise.all([
        enEscuelaDe("ESCOLAR_TIENDA", idsTienda),
        enEscuelaDe("ESCOLAR_CANJE", [...new Set(idsCanje)]),
      ]);
    } catch (e) {
      console.warn("[school-orders] no se pudo leer «En poder de la escuela»; el listado sale sin esa observación", e);
    }
    for (const fila of payload) {
      const delItem =
        fila.kind === "TIENDA_ESCOLAR"
          ? ((fila.items as Array<{ id: number }> | undefined) ?? []).map((i) => enEscuelaTienda.get(i.id)).find((e) => e != null)
          : undefined;
      const canjeId = canjeDeFila(fila);
      const delCanje = canjeId != null ? enEscuelaCanje.get(canjeId) : undefined;
      fila.enEscuela = observacionEnEscuela(fila.paso as UbicacionEnEmbudo, delItem ?? delCanje);
    }

    logLegacyPreventaUsage({
      source: "legacy_school_orders",
      route: "/api/fotografo/school-orders",
      method: "GET",
      resultCount: payload.length,
      filters: {
        schoolId: schoolId ?? null,
        albumId: albumId ?? null,
        status: status ?? null,
      },
    });

    // `?completo=1` («Imprimir y entregar»): suma cuándo se aprobó cada diseño y cuándo se eligieron las fotos.
    let canjeadoEl: Map<number, Date> | null = null;
    if (searchParams.get("completo") === "1") {
      const ids = [...new Set(payload.map((f) => f.redemptionOrderId).filter((id): id is number => typeof id === "number"))];
      const canjes = ids.length ? await prisma.order.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true } }) : [];
      canjeadoEl = new Map(canjes.map((c) => [c.id, c.createdAt]));
    }

    // Avisa si hay más pedidos de los leídos; el cuerpo sigue siendo la lista.
    return NextResponse.json(escolaresSegunModo(payload, canjeadoEl), recortado ? { headers: { "X-Recortado": "1" } } : undefined);
  } catch (err: any) {
    console.error("GET /api/fotografo/school-orders:", err);
    return NextResponse.json({ error: "Error listando pedidos" }, { status: 500 });
  }
}
