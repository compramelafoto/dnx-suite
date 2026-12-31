import { EnlaceCliente } from "@/components/entidades/enlace-cliente";
import { esVistaFicha, esVistaPanel } from "@/lib/ficha/detalle-en-ficha";
import { prisma, type Prisma } from "@repo/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { MensajeRegistrado } from "@/components/mensajes/mensaje-registrado";
import { AccionesPedido } from "@/components/pedidos/acciones-pedido";
import { ChecklistDelPedido } from "@/components/pedidos/checklist-del-pedido";
import { CobrosDelPedido, type CobroVista } from "@/components/pedidos/cobros-del-pedido";
import { CostosYPagos } from "@/components/pedidos/costos-y-pagos";
import { EditarPlan } from "@/components/pedidos/editar-plan";
import { EnviarPedido } from "@/components/pedidos/enviar-pedido";
import { ProyectosDelPedido } from "@/components/pedidos/proyectos-del-pedido";
import { ContratantesDelPedido } from "@/components/contratos/contratantes-del-pedido";
import { ContratosDelPedido } from "@/components/contratos/contratos-del-pedido";
import { TarjetaClf } from "@/components/clf/tarjeta-clf";
import { vinculoParaTarjeta } from "@/lib/clf/vinculo";
import { aItemDePedido, ItemsPedido } from "@/components/pedidos/items-pedido";
import { AgregarAlPedido } from "@/components/pedidos/agregar-al-pedido";
import { catalogoParaEditor } from "@/lib/presupuestos/editor-datos";
import { RegistrarCobro } from "@/components/pedidos/registrar-cobro";
import { MarcarCompletado } from "@/components/pedidos/marcar-completado";
import { ResumenDelPedido } from "@/components/pedidos/resumen-pedido";
import { EntraYSale } from "@/components/finanzas/entra-y-sale";
import { dineroDelEvento } from "@/lib/informes/por-evento";
import { Desplegable } from "@/components/ficha/desplegable";
import { TarjetaCitas } from "@/components/agenda/tarjeta-citas";
import { puedeEnContexto } from "@/lib/access/policy";
import { citasDeOrigen } from "@/lib/agenda/de-origen";
import { puedeGestionarContratos, puedeVerContratos } from "@/lib/contratos/acceso";
import { contratosEncendidos } from "@/lib/contratos/contexto";
import { leerContratantes } from "@/lib/contratos/contratantes";
import { listarPlantillas } from "@/lib/contratos/plantillas";
import { contratosParaTarjeta } from "@/lib/contratos/tarjetas";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { claseDeColorEtiqueta, fechaHoraBA } from "@/lib/ficha/formato";
import { puedeGestionarPedidos } from "@/lib/pedidos/acceso";
import { EmbalajeDelPedido } from "@/components/pedidos/embalaje-del-pedido";
import { leerEmbalajeDe } from "@/lib/stock/embalaje-servidor";
import { normalizarRol } from "@/lib/access/roles";
import { equipoDelWorkspace } from "@/lib/comisiones/servidor";
import { leerChecklist } from "@/lib/pedidos/checklist";
import { costosYPagosDelPedido, proveedoresParaCuentas, puedeGestionarCuentas, rubrosDeCosto } from "@/lib/pedidos/cuentas-pagar";
import { ETIQUETA_ESTADO_CUOTA, ETIQUETA_ESTADO_PEDIDO, ETIQUETA_MEDIO_COBRO, esMedioCobro, type EstadoCuota } from "@/lib/pedidos/constantes";
import { opcionesDeEnvioPedido } from "@/lib/pedidos/envio";
import { estadosSiguientes } from "@/lib/pedidos/estado";
import { comprobantesDeCobros, costosDelPedido, mensajesDePedido, rubrosDeIngreso } from "@/lib/pedidos/ficha";
import { claseDeEstadoPedido } from "@/lib/pedidos/listado";
import { requirePedidos } from "@/lib/pedidos/pagina";
import { ajustePorFormaDePago, fechaCorta, pesosConSigno, pesosPedido } from "@/lib/pedidos/pantalla";
import { leerPedido } from "@/lib/pedidos/pedidos";
import { resumenDelPedido } from "@/lib/pedidos/resumen";
import { trabajosDePedidos } from "@/lib/pedidos/trabajos-lista";
import { QUOTES_MODULE_KEY } from "@/lib/presupuestos/acceso";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import { puedeGestionarProyectos, puedeVerProyectos } from "@/lib/proyectos/acceso";
import { proyectosEncendidos } from "@/lib/proyectos/crear";
import { proyectosDeUnPedido } from "@/lib/proyectos/del-pedido";
import { opcionesDeRegla } from "@/lib/proyectos/reglas-catalogo";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { contextoFacturacion } from "@/lib/invoicing/access";
import { facturasDe } from "@/lib/invoicing/servicio";
import { numeroComprobante } from "@/lib/invoicing/pdf";
import { decimalArsToMinor } from "@/lib/membership/money";
import { DigitalizacionDelPedido } from "@/components/digitalizacion/desde-el-trabajo";
import { DIGITALIZACION_MODULE_KEY } from "@/lib/digitalizacion/constants";
import { leerAjustes } from "@/lib/digitalizacion/servidor/grabaciones";
import { leerAjustes as leerAjustesConsultas } from "@/lib/consultas/ajustes";
import { entregaDelPedido, trabajosDeDigitalizacionDelPedido } from "@/lib/digitalizacion/servidor/trabajo";
import { getModuleLevel } from "@/lib/permissions/module-access";
import { hasLevel } from "@/lib/permissions/levels";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

const COLOR_CUOTA: Record<EstadoCuota, string> = {
  PAGADA: "verde",
  PARCIAL: "violeta",
  VENCIDA: "rojo",
  PENDIENTE: "gris",
  CANCELADA: "gris",
};

type Hito = { clave: string; fecha: string; texto: string };

/**
 * Un bloque de la ficha: con contenido, una tarjeta con su título; vacío, una línea plegada (como en
 * la ficha del cliente) para que lo de todos los días quede a la vista.
 */
function Bloque({ id, titulo, vacio, detalle, children }: { id: string; titulo: string; vacio: boolean; detalle?: string; children: ReactNode }) {
  if (vacio) {
    return (
      <div id={id}>
        <Desplegable titulo={titulo} detalle={detalle}>
          {children}
        </Desplegable>
      </div>
    );
  }
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="fo-card space-y-3">
      <h2 id={`${id}-titulo`} className="text-base font-semibold text-[var(--fo-text)]">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/**
 * Ficha del pedido (0.3): evento, ítems, plan de cuotas con su estado, cobros con su recibo e
 * historial (los mensajes registrados en el pedido y los cobros). Con "Gestionar": registrar y
 * anular cobros, editar el plan, cambiar el estado y el rubro, copiar el enlace del cliente y
 * enviarlo por correo o WhatsApp.
 *
 * Costos (Global Constraints): `leerPedido` ya saca el cálculo de los ítems sin permiso, y el costo
 * y el margen se leen sólo con `detalle.veCostos` (`configurar` o `verDinero`). Al navegador de
 * quien no lo tiene no le llega ningún costo. Lo mismo "Costos y pagos" (cuentas a pagar, margen
 * previsto y margen real, Entrega B1): sólo se lee y se monta con `detalle.veCostos`.
 */
export default async function PedidoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ vista?: string | string[] }>;
}) {
  // Adentro de la ficha del cliente (`?vista=ficha`): sin los botones para volver al listado.
  // En el panel lateral de la lista (`?vista=panel`): igual que en la ficha del cliente, y todo en
  // una columna (el panel es angosto aunque la pantalla sea ancha).
  const vista = await searchParams;
  const enPanel = esVistaPanel(vista);
  const enFicha = esVistaFicha(vista);
  const incrustada = enFicha || enPanel;
  const { user, workspace, ctx } = await requirePedidos("ver");
  const { id } = await params;
  if (!ID_VALIDO.test(id)) notFound();
  const detalle = await leerPedido(ctx, id);
  if (!detalle) notFound();

  const gestiona = puedeGestionarPedidos(ctx);
  // Vendedor/a de la venta de evento: lo ve y lo cambia sólo el dueño o un administrador, y sólo si
  // las consultas de eventos van a Disponibles o el pedido ya tiene vendedor/a (en modo RESPONSABLE,
  // elegir uno lo sacaría de la comisión de fotolibros sin darle la de evento). El servidor lo vuelve a exigir.
  const rolCanonico = normalizarRol(ctx.role);
  const eligeVendedor = gestiona && (rolCanonico === "OWNER" || rolCanonico === "ADMIN");
  const [equipoVendedor, vendedorActual, modoEventos] = eligeVendedor
    ? await Promise.all([
        equipoDelWorkspace(workspace.id).then((e) => e.map((m) => ({ userId: m.userId, nombre: m.nombre }))),
        // `vendedorUserId` es columna nueva (cast); la migración tiene que estar aplicada antes del deploy.
        prisma.fotofficePedido
          .findFirst({ where: { id: detalle.id, workspaceId: workspace.id }, select: { vendedorUserId: true } as unknown as Prisma.FotofficePedidoSelect })
          .then((p) => ((p as { vendedorUserId?: number | null } | null)?.vendedorUserId ?? null)),
        leerAjustesConsultas(workspace.id).then((a) => a.consultasEventos),
      ])
    : [null, null, null];
  const vendedores = equipoVendedor && (modoEventos === "DISPONIBLES" || vendedorActual !== null) ? equipoVendedor : null;
  const cancelado = detalle.estado === "CANCELADO";
  const embalaje = await leerEmbalajeDe(workspace.id, { sourceModule: "pedidos", sourceRef: detalle.id }, prisma);
  // «Agregar producto» y «Editar» renglones: el catálogo (sin costos) sólo para quien gestiona y si el pedido sigue vivo.
  const catalogoEdicion = gestiona && !cancelado ? await catalogoParaEditor(workspace.id) : null;
  const hoy = diaEnBuenosAires(new Date());
  const costos = detalle.veCostos ? await costosDelPedido(ctx, detalle) : null;
  const costosYPagos = detalle.veCostos
    ? await costosYPagosDelPedido(ctx, { id: detalle.id, total: detalle.plan.total, cobrado: detalle.plan.cobrado })
    : null;
  const gestionaCuentas = costosYPagos !== null && puedeGestionarCuentas(ctx);
  const [proveedores, rubrosCosto] = gestionaCuentas
    ? await Promise.all([
        proveedoresParaCuentas(workspace.id, costosYPagos.cuentas.flatMap((c) => (c.proveedorId ? [c.proveedorId] : []))),
        rubrosDeCosto(workspace.id, costosYPagos.cuentas.flatMap((c) => (c.rubroId ? [c.rubroId] : []))),
      ])
    : [[], []];
  const checklist = await leerChecklist(ctx, detalle.id);
  const idsHechas = [...new Set((checklist?.tareas ?? []).flatMap((t) => (t.hechaPorId !== null ? [t.hechaPorId] : [])))];
  const usuarios =
    idsHechas.length > 0 ? await prisma.user.findMany({ where: { id: { in: idsHechas } }, select: { id: true, name: true, email: true } }) : [];
  const nombreDe = new Map(usuarios.map((u) => [u.id, etiquetaDeUsuario(u)]));
  const tareasVista = (checklist?.tareas ?? []).map((t) => ({
    id: t.id,
    titulo: t.titulo,
    hecha: t.hecha,
    detalle: t.hechaEn ? [t.hechaPorId !== null ? nombreDe.get(t.hechaPorId) : null, fechaHoraBA(t.hechaEn)].filter(Boolean).join(" · ") : null,
  }));
  // Proyectos (Etapa 4): sólo con el módulo encendido y "Ver" en Proyectos.
  const verProyectos = puedeVerProyectos(ctx) && (await proyectosEncendidos(workspace.id));
  const gestionaProyectos = verProyectos && puedeGestionarProyectos(ctx) && !cancelado;
  const [proyectos, opcionesProyecto] = verProyectos
    ? await Promise.all([
        proyectosDeUnPedido(ctx, detalle.id),
        gestionaProyectos ? opcionesDeRegla(workspace.id) : Promise.resolve({ circuitos: [], equipo: [] }),
      ])
    : [[], { circuitos: [], equipo: [] }];
  // Tarjeta "Citas": sólo con el módulo Agenda encendido y "Ver" en Agenda.
  const citas = await citasDeOrigen(ctx, { pedidoId: detalle.id });
  // Contratantes (Etapa 5): sólo con el módulo Contratos encendido y "Ver" en Contratos.
  const verContratos = puedeVerContratos(ctx) && (await contratosEncendidos(workspace.id));
  const contratantes = verContratos ? await leerContratantes(ctx, detalle.id) : null;
  // Tarjeta "Contratos": los contratos del pedido y, con "Gestionar", el selector de plantilla para generar uno.
  const gestionaContratos = verContratos && puedeGestionarContratos(ctx) && !cancelado;
  const [contratosDelPedido, plantillasContrato] = verContratos
    ? await Promise.all([
        contratosParaTarjeta(ctx, { pedidoId: detalle.id }),
        gestionaContratos ? listarPlantillas(ctx) : Promise.resolve([]),
      ])
    : [null, []];
  // Tarjeta "CompraMeLaFoto" (conexión con CLF, etapa 1): el álbum de CLF vinculado al pedido.
  const vinculoClf = await vinculoParaTarjeta(workspace.id, { pedidoId: detalle.id });
  const [mensajes, comprobantes, envio, rubros] = await Promise.all([
    mensajesDePedido(workspace.id, detalle.id),
    comprobantesDeCobros(workspace.id, detalle.cobros.map((c) => c.id)),
    gestiona ? opcionesDeEnvioPedido(ctx, detalle.id) : Promise.resolve(null),
    gestiona ? rubrosDeIngreso(workspace.id, detalle.incomeCategoryId) : Promise.resolve([]),
  ]);

  // Bloque "Digitalización": con el módulo encendido y "Ver" en Digitalización, si el pedido tiene
  // trabajos de digitalización (ver `esTrabajoDeDigitalizacion`). Grabar y enviar piden "Gestionar".
  const nivelDigitalizacion = await getModuleLevel(user.id, workspace.id, DIGITALIZACION_MODULE_KEY);
  const trabajosDigitalizacion = hasLevel(nivelDigitalizacion, "VIEW") ? await trabajosDeDigitalizacionDelPedido(workspace.id, detalle.id) : [];
  const [entregaDigitalizacion, ajustesDigitalizacion] =
    trabajosDigitalizacion.length > 0 ? await Promise.all([entregaDelPedido(workspace.id, detalle.id), leerAjustes(workspace.id)]) : [null, null];

  const plan = detalle.plan;
  // Descuento del contado o interés del plan, para que Total de los ítems + ajuste = Total.
  const totalItems = detalle.totals && typeof detalle.totals.total === "number" ? detalle.totals.total : null;
  const ajuste = totalItems !== null ? ajustePorFormaDePago(plan.total, totalItems) : null;
  const cuotasConSaldo = plan.cuotas
    .filter((c) => c.estado !== "PAGADA" && c.estado !== "CANCELADA" && c.saldo > 0)
    .map((c) => ({ id: c.id, position: c.position, dueDate: c.dueDate, amountArs: c.amountArs, saldo: c.saldo }));
  const cobros: CobroVista[] = detalle.cobros.map((c) => ({
    id: c.id,
    numero: c.receiptNumber,
    fecha: c.paidAt.toISOString(),
    medio: esMedioCobro(c.method) ? ETIQUETA_MEDIO_COBRO[c.method] : c.method,
    importe: c.amountArs,
    anulado: c.voidedAt !== null,
    motivo: c.voidReason,
    comprobante: comprobantes.get(c.id) ?? null,
  }));

  const hitos: Hito[] = [
    { clave: "alta", fecha: detalle.createdAt.toISOString(), texto: detalle.presupuestoId ? "Pedido confirmado desde la cotización." : "Pedido creado." },
    ...detalle.cobros.flatMap((c): Hito[] => [
      { clave: `cobro-${c.id}`, fecha: c.paidAt.toISOString(), texto: `Cobro de ${pesosPedido(c.amountArs)} · recibo N° ${c.receiptNumber}.` },
      ...(c.voidedAt ? [{ clave: `anulado-${c.id}`, fecha: c.voidedAt.toISOString(), texto: `Recibo N° ${c.receiptNumber} anulado.` }] : []),
    ]),
  ];
  type Entrada = { tipo: "hito"; hito: Hito; fecha: string } | { tipo: "mensaje"; mensaje: (typeof mensajes)[number]; fecha: string };
  const historial: Entrada[] = [
    ...hitos.map((h): Entrada => ({ tipo: "hito", hito: h, fecha: h.fecha })),
    ...mensajes.map((m): Entrada => ({ tipo: "mensaje", mensaje: m, fecha: m.fecha })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));

  // Facturación: sólo con el módulo encendido se consulta su tabla (puede no existir todavía).
  const fact = await contextoFacturacion();
  const facturas = fact ? await facturasDe(workspace.id, { pedidoId: detalle.id }) : [];
  const facturadoCentavos = facturas.filter((f) => f.status !== "ANULADA").reduce((a, f) => a + decimalArsToMinor(f.impTotal), 0);
  const puedeFacturar = !!fact?.puedeEmitir && !cancelado && facturadoCentavos < Math.round(plan.total * 100);

  const veContacto = puedeEnContexto(ctx, "ver", CLIENTS_MODULE_KEY);
  const vePresupuesto = detalle.presupuestoId !== null && puedeEnContexto(ctx, "ver", QUOTES_MODULE_KEY);
  const veConsulta = detalle.consultaLeadId !== null && puedeEnContexto(ctx, "ver", SERVICE_LEADS_MODULE_KEY);

  // Resumen de arriba: qué compró, para cuándo, cobrado, lo que falta y el próximo paso.
  const trabajosMapa = await trabajosDePedidos(ctx, [detalle.id]);
  const trabajos = trabajosMapa ? (trabajosMapa.get(detalle.id) ?? { abiertos: [], cerrados: 0 }) : null;
  const resumen = resumenDelPedido(
    {
      estado: detalle.estado,
      eventDate: detalle.eventDate,
      eventLabel: detalle.eventLabel,
      presupuestoId: detalle.presupuestoId,
      items: detalle.items,
      total: plan.total,
      cobrado: plan.cobrado,
      saldo: plan.saldo,
      vencido: plan.vencido,
      cuotas: plan.cuotas,
    },
    trabajos,
    hoy,
  );
  const fechaDeEntrega = resumen.etiquetaFecha === "Fecha de entrega";
  // «Entra y sale» (Finanzas › Por evento, el mismo bloque): sólo para quien ve costos. En una
  // entrega del mostrador sólo si tiene costos cargados (si no, repite el resumen de arriba).
  const dineroEvento =
    costosYPagos && (!fechaDeEntrega || costosYPagos.cuentas.length > 0)
      ? dineroDelEvento(
          {
            vendido: plan.total,
            cobrado: plan.cobrado,
            cancelado,
            cuotas: plan.cuotas,
            cuentas: costosYPagos.cuentas.map((c) => ({
              id: c.id,
              concepto: c.concepto,
              proveedor: c.proveedor,
              importe: c.importe,
              vence: c.vence,
              pagada: c.estado === "PAGADA",
            })),
          },
          hoy,
        )
      : null;
  const sinCitas = citas ? citas.proximas.length + citas.recientes.length === 0 : true;

  return (
    <div className="space-y-6">
      <PageHeader entidad="pedido"
        nivel={incrustada ? "h2" : "h1"}
        title={`Pedido N° ${detalle.numero}`}
        description={
          <>
            <EnlaceCliente clientId={veContacto ? detalle.clientId : null}>{detalle.contacto}</EnlaceCliente>
            {detalle.eventLabel ? ` · ${detalle.eventLabel}` : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {/* En la ficha del cliente ya estamos en el contacto; en el panel sirve para ir. */}
            {veContacto && !enFicha ? (
              <Link href={`/clientes/${encodeURIComponent(detalle.clientId)}`} className="fo-btn fo-btn-secondary text-sm">
                Ver el contacto
              </Link>
            ) : null}
            {vePresupuesto ? (
              <Link href={`/presupuestos/${encodeURIComponent(detalle.presupuestoId!)}`} className="fo-btn fo-btn-secondary text-sm">
                Ver la cotización
              </Link>
            ) : null}
            {veConsulta ? (
              <Link href={`/consultas/${encodeURIComponent(detalle.consultaLeadId!)}`} className="fo-btn fo-btn-secondary text-sm">
                Ver la consulta
              </Link>
            ) : null}
            {incrustada ? null : (
              <Link href="/pedidos" className="fo-btn fo-btn-secondary text-sm">
                Volver a Pedidos
              </Link>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${claseDeEstadoPedido(detalle.estado)}`}>{ETIQUETA_ESTADO_PEDIDO[detalle.estado]}</span>
        {cancelado && detalle.cancelReason ? <span className="text-[var(--fo-muted)]">Motivo: {detalle.cancelReason}</span> : null}
        {plan.descuadrado ? (
          <span className="rounded-full bg-[var(--fo-warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--fo-warning)]">Plan descuadrado</span>
        ) : null}
      </div>

      <ResumenDelPedido
        resumen={resumen}
        columnas={enPanel ? 2 : 4}
        accion={
          <span className="flex flex-wrap items-center gap-2">
            {/* «Registrar cobro» siempre montado acá (con Gestionar): si el cobro salda el pedido,
                la vista del recibo no desaparece al refrescar la ficha. El botón sólo sale sin
                cancelar y con saldo. */}
            {gestiona ? (
              <RegistrarCobro
                pedidoId={detalle.id}
                clientId={detalle.clientId}
                cuotas={cuotasConSaldo}
                saldoPedido={plan.saldo}
                hoy={hoy}
                puedeAdjuntar={puedeEnContexto(ctx, "operar", CLIENTS_MODULE_KEY)}
                envio={envio}
                puedeCobrar={!cancelado && plan.saldo > 0}
              />
            ) : null}
            {resumen.paso.accion === "completar" && gestiona && estadosSiguientes(detalle.estado).includes("COMPLETADO") ? (
              <MarcarCompletado pedidoId={detalle.id} />
            ) : null}
            {resumen.paso.accion === "proyectos" && verProyectos ? (
              <a href="#proyectos" className="fo-btn fo-btn-secondary text-sm">
                Ver los proyectos
              </a>
            ) : null}
          </span>
        }
      />

      {gestiona ? (
        <AccionesPedido
          pedidoId={detalle.id}
          siguientes={estadosSiguientes(detalle.estado)}
          rubros={rubros}
          rubroActual={detalle.incomeCategoryId}
          cancelado={cancelado}
          vendedores={vendedores}
          vendedorActual={vendedorActual}
        />
      ) : null}
      {envio ? <EnviarPedido pedidoId={detalle.id} opciones={envio} /> : null}

      {dineroEvento ? (
        <Bloque id="entra-y-sale" titulo={fechaDeEntrega ? "Entra y sale" : "Entra y sale del evento"} vacio={false}>
          <EntraYSale
            dinero={dineroEvento}
            angosto={enPanel}
            pieEntra={
              plan.cuotas.length > 0 ? (
                <a href="#plan" className="fo-btn fo-btn-ghost text-xs">
                  Ver el plan de cuotas
                </a>
              ) : null
            }
            pieSale={
              <a href="#costos" className="fo-btn fo-btn-ghost text-xs">
                {gestionaCuentas && !cancelado ? "Cargar o pagar costos" : "Ver los costos"}
              </a>
            }
          />
        </Bloque>
      ) : null}

      <div className={enPanel ? "grid gap-6" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"}>
        <div className="min-w-0 space-y-4 self-start">
          <section aria-labelledby="evento-titulo" className="fo-card space-y-3">
            <h2 id="evento-titulo" className="text-base font-semibold text-[var(--fo-text)]">
              {fechaDeEntrega ? "Entrega y pago" : "Evento y pago"}
            </h2>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">{resumen.etiquetaFecha}</dt>
                <dd>{fechaCorta(detalle.eventDate)}</dd>
              </div>
              {/* En una entrega de mostrador la etiqueta es «Entrega»: no suma nada repetirla. */}
              {fechaDeEntrega ? null : (
                <div>
                  <dt className="text-xs text-[var(--fo-muted)]">Evento</dt>
                  <dd>{detalle.eventLabel || "—"}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-[var(--fo-muted)]">Opción de pago</dt>
                <dd>{detalle.paymentOption?.etiqueta ?? "—"}</dd>
              </div>
              {/* Con Gestionar el rubro se ve (y se cambia) en las acciones de arriba. */}
              {gestiona ? null : (
                <div>
                  <dt className="text-xs text-[var(--fo-muted)]">Rubro de ingreso</dt>
                  <dd>{detalle.rubro ?? "Sin rubro"}</dd>
                </div>
              )}
            </dl>
            <dl className="space-y-1 border-t border-[var(--fo-border)] pt-3 text-sm">
              {ajuste ? (
                <>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--fo-muted)]">Total de los ítems</dt>
                    <dd className="tabular-nums">{pesosPedido(totalItems ?? 0)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--fo-muted)]">{ajuste.etiqueta}</dt>
                    <dd className="tabular-nums">{pesosConSigno(ajuste.importe)}</dd>
                  </div>
                </>
              ) : null}
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--fo-muted)]">Total</dt>
                <dd className="tabular-nums">{pesosPedido(plan.total)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--fo-muted)]">Cobrado</dt>
                <dd className="tabular-nums">{pesosPedido(plan.cobrado)}</dd>
              </div>
              <div className="flex justify-between gap-2 font-semibold">
                <dt>{cancelado ? "Saldo (cancelado)" : "Saldo"}</dt>
                <dd className="tabular-nums">{pesosPedido(plan.saldo)}</dd>
              </div>
              {plan.vencido > 0 ? (
                <div className="flex justify-between gap-2 text-[var(--fo-danger)]">
                  <dt>Vencido</dt>
                  <dd className="tabular-nums">{pesosPedido(plan.vencido)}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          <Bloque id="cobros" titulo="Cobros y recibos" vacio={cobros.length === 0} detalle="Sin cobros">
            <CobrosDelPedido pedidoId={detalle.id} cobros={cobros} gestiona={gestiona} envio={envio} />
          </Bloque>

          {fact ? (
            <Bloque id="facturas" titulo="Facturas" vacio={facturas.length === 0} detalle="Sin facturas">
              {facturas.length === 0 ? <p className="text-sm text-[var(--fo-muted)]">Todavía no se facturó.</p> : null}
              <ul className="space-y-1 text-sm">
                {facturas.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2">
                    <span>
                      {f.cbteNumero !== null ? `Factura C ${numeroComprobante(f.pointOfSale, f.cbteNumero)}` : "Factura en curso"}
                      {f.status === "ANULADA" ? " (anulada)" : ""}
                    </span>
                    <span className="tabular-nums">{pesosPedido(decimalArsToMinor(f.impTotal) / 100)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {facturas.length ? (
                  <Link href="/facturacion" className="text-sm underline">
                    Ver en Facturación
                  </Link>
                ) : null}
                {puedeFacturar ? (
                  <Link href={`/facturacion/nueva?pedido=${encodeURIComponent(detalle.id)}`} className="fo-btn fo-btn-secondary text-sm">
                    Facturar
                  </Link>
                ) : null}
              </div>
            </Bloque>
          ) : null}
        </div>

        <div className="min-w-0 space-y-6">
          <Bloque id="plan" titulo="Plan de cuotas" vacio={plan.cuotas.length === 0 && !(gestiona && !cancelado)} detalle="Sin cuotas">
            {plan.cuotas.length === 0 ? (
              <p className="text-sm text-[var(--fo-muted)]">El pedido no tiene cuotas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[var(--fo-muted)]">
                      <th className="py-1 pr-2 font-medium">Cuota</th>
                      <th className="py-1 pr-2 font-medium">Vence</th>
                      <th className="py-1 pr-2 text-right font-medium">Importe</th>
                      <th className="py-1 pr-2 text-right font-medium">Cobrado</th>
                      <th className="py-1 pr-2 text-right font-medium">Saldo</th>
                      <th className="py-1 pr-2 font-medium">Estado</th>
                      <th className="py-1 font-medium">Medio sugerido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.cuotas.map((c) => (
                      <tr key={c.id} className="border-t border-[var(--fo-border)]">
                        <td className="py-2 pr-2 tabular-nums">
                          {c.position} de {plan.cuotas.length}
                        </td>
                        <td className="py-2 pr-2">{fechaCorta(c.dueDate)}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">{pesosPedido(c.amountArs)}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">{pesosPedido(c.imputado)}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">{pesosPedido(c.saldo)}</td>
                        <td className="py-2 pr-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${claseDeColorEtiqueta(COLOR_CUOTA[c.estado])}`}>
                            {ETIQUETA_ESTADO_CUOTA[c.estado]}
                          </span>
                        </td>
                        <td className="py-2 text-[var(--fo-muted)]">{c.suggestedMethod && esMedioCobro(c.suggestedMethod) ? ETIQUETA_MEDIO_COBRO[c.suggestedMethod] : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {gestiona && !cancelado ? (
              <EditarPlan
                pedidoId={detalle.id}
                total={plan.total}
                hoy={hoy}
                cuotas={plan.cuotas.map((c) => ({
                  id: c.id,
                  dueDate: c.dueDate,
                  amountArs: c.amountArs,
                  suggestedMethod: c.suggestedMethod && esMedioCobro(c.suggestedMethod) ? c.suggestedMethod : null,
                  imputado: c.imputado,
                }))}
              />
            ) : null}
          </Bloque>

          {verProyectos ? (
            <Bloque id="proyectos" titulo="Proyectos" vacio={proyectos.length === 0 && !gestionaProyectos} detalle="Sin proyectos">
              <ProyectosDelPedido
                pedidoId={detalle.id}
                proyectos={proyectos}
                flujos={opcionesProyecto.circuitos}
                equipo={opcionesProyecto.equipo}
                puedeAgregar={gestionaProyectos}
              />
            </Bloque>
          ) : null}

          {trabajosDigitalizacion.length > 0 ? (
            <DigitalizacionDelPedido
              trabajos={trabajosDigitalizacion}
              entrega={entregaDigitalizacion}
              puedeGrabar={hasLevel(nivelDigitalizacion, "MANAGE") && !cancelado}
              envioAutomatico={ajustesDigitalizacion?.envioAutomatico ?? true}
              ahora={new Date()}
            />
          ) : null}

          <ItemsPedido
            items={detalle.items.map((i) => aItemDePedido(i))}
            totales={detalle.totals}
            costos={costos}
            edicion={catalogoEdicion ? { pedidoId: detalle.id, total: detalle.plan.total, cobrado: detalle.plan.cobrado, catalogo: catalogoEdicion } : null}
          />
          {catalogoEdicion ? <AgregarAlPedido pedidoId={detalle.id} numero={detalle.numero} catalogo={catalogoEdicion} /> : null}

          {costosYPagos ? (
            <Bloque id="costos" titulo="Costos y pagos" vacio={costosYPagos.cuentas.length === 0} detalle="Sin costos cargados">
              <CostosYPagos
                pedidoId={detalle.id}
                cuentas={costosYPagos.cuentas}
                margenes={costosYPagos.margenes}
                gestiona={gestionaCuentas}
                puedeAdjuntar={puedeEnContexto(ctx, "operar", CLIENTS_MODULE_KEY)}
                cancelado={cancelado}
                proveedores={proveedores}
                rubros={rubrosCosto}
                hoy={hoy}
              />
            </Bloque>
          ) : null}

          <Bloque id="checklist" titulo="Checklist" vacio={tareasVista.length === 0} detalle="Sin tareas">
            <ChecklistDelPedido pedidoId={detalle.id} tareas={tareasVista} plantillas={checklist?.plantillas ?? []} puedeEditar={gestiona && !cancelado} />
          </Bloque>

          {embalaje.opciones.length > 0 || embalaje.actual.length > 0 ? (
            <Bloque id="embalaje" titulo="Embalaje" vacio={embalaje.actual.length === 0} detalle="Sin embalaje">
              <EmbalajeDelPedido pedidoId={detalle.id} actual={embalaje.actual} opciones={embalaje.opciones} puedeEditar={gestiona && !cancelado} />
            </Bloque>
          ) : null}

          {contratantes ? (
            <Bloque id="contratantes" titulo="Contratantes" vacio={contratantes.length === 0} detalle="Sin contratantes">
              <ContratantesDelPedido
                pedidoId={detalle.id}
                contratantes={contratantes.map((c) => ({
                  orden: c.orden, clientId: c.clientId, nombre: c.nombre, email: c.email, telefono: c.telefono, porOmision: c.porOmision,
                }))}
                puedeEditar={puedeGestionarContratos(ctx)}
                puedeBuscar={puedeEnContexto(ctx, "ver", CLIENTS_MODULE_KEY)}
                puedeVerContactos={puedeEnContexto(ctx, "ver", CLIENTS_MODULE_KEY)}
              />
            </Bloque>
          ) : null}

          {contratosDelPedido ? (
            <Bloque id="contratos" titulo="Contratos" vacio={contratosDelPedido.length === 0} detalle="Sin contratos">
              <ContratosDelPedido
                pedidoId={detalle.id}
                contratos={contratosDelPedido}
                plantillas={plantillasContrato.filter((p) => p.isActive).map((p) => ({ id: p.id, nombre: p.name }))}
                puedeGenerar={gestionaContratos}
              />
            </Bloque>
          ) : null}

          {vinculoClf ? (
            <TarjetaClf destino={{ pedidoId: detalle.id }} vinculo={vinculoClf} puedeEditar={gestiona && !cancelado} sujeto="Este pedido" />
          ) : (
            <Desplegable titulo="CompraMeLaFoto" detalle="Sin álbum vinculado">
              <TarjetaClf destino={{ pedidoId: detalle.id }} vinculo={null} puedeEditar={gestiona && !cancelado} sujeto="Este pedido" />
            </Desplegable>
          )}

          {citas ? (
            sinCitas ? (
              <Desplegable titulo="Citas" detalle="Sin citas">
                <TarjetaCitas citas={citas} nueva={`pedido=${encodeURIComponent(detalle.id)}`} vacio="Este pedido todavía no tiene citas." />
              </Desplegable>
            ) : (
              <TarjetaCitas citas={citas} nueva={`pedido=${encodeURIComponent(detalle.id)}`} vacio="Este pedido todavía no tiene citas." />
            )
          ) : null}

          <Desplegable titulo="Historial" detalle={`${historial.length} ${historial.length === 1 ? "movimiento" : "movimientos"}`}>
            <ul className="space-y-4 text-sm">
              {historial.map((e) =>
                e.tipo === "hito" ? (
                  <li key={e.hito.clave} className="space-y-0.5">
                    <p className="text-xs text-[var(--fo-muted)]">
                      <time dateTime={e.fecha}>{fechaHoraBA(e.fecha)}</time>
                    </p>
                    <p className="text-[var(--fo-text)]">{e.hito.texto}</p>
                  </li>
                ) : (
                  <li key={`m-${e.mensaje.id}`}>
                    <MensajeRegistrado mensaje={e.mensaje} conEncabezado />
                  </li>
                ),
              )}
            </ul>
          </Desplegable>
        </div>
      </div>
    </div>
  );
}
