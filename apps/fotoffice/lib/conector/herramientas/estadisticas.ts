import "server-only";
import { z } from "zod";
import { diaYMinuto, fechaLegible, sumarDias } from "@/lib/equipo/fechas";
import { puedeVerInformes } from "@/lib/informes/acceso";
import { armarCronograma } from "@/lib/informes/cronograma";
import { cargarCronograma } from "@/lib/informes/cronograma-datos";
import { AGRUPAMIENTOS_EMBUDO, type FilaEmbudo } from "@/lib/informes/embudo";
import { cargarEmbudo } from "@/lib/informes/embudo-datos";
import { ATAJOS_INFORME, etiquetaMes } from "@/lib/informes/periodos";
import { cargarTablero } from "@/lib/informes/tablero-datos";
import { cargarVentas } from "@/lib/informes/ventas-datos";
import { formatMinorArs as pesosDeCentavos } from "@/lib/membership/money";
import { pesos } from "@/lib/presupuestos/editor";
import { ajeno, AVISO_AJENO, error, ok, type CtxConector, type Registrar } from "./comun";
import { SOLO_LEE } from "./pasos";

/** Estadísticas: los mismos números que Informes, para no tener dos versiones de la verdad. */

const SIN_PERMISO = "Tu cuenta no puede ver los informes.";
const DEMASIADO = "Es demasiado para un solo informe: pedí un período más corto.";
const FILAS = 30;
const periodo = z.string().regex(new RegExp(`^(${ATAJOS_INFORME.join("|")}|\\d{4}-(0[1-9]|1[0-2])\\.\\.\\d{4}-(0[1-9]|1[0-2]))$`))
  .describe(`${ATAJOS_INFORME.join(", ")}, o meses «AAAA-MM..AAAA-MM» (hasta 24; un solo mes se repite)`);
const porcentaje = (n: number | null) => (n === null ? "sin datos" : `${String(n).replace(".", ",")} %`);

export function registrarEstadisticas(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  if (!persona.informes || !puedeVerInformes(persona)) return;
  const embudoEnTexto = (f: FilaEmbudo) => `entraron ${f.entraron}, ganadas ${f.ganadas}, perdidas ${f.perdidas}, abiertas ${f.abiertas}, conversión ${porcentaje(f.conversion)}, vendido ${pesosDeCentavos(f.vendido)}${f.diasPromedio !== null ? `, ${String(f.diasPromedio).replace(".", ",")} días promedio hasta cerrar` : ""}`;

  tool("resumen_de_ventas", {
    title: "Resumen de ventas",
    description: "Cuánto se vendió en un período, agrupado por producto, cliente, vendedor, categoría u origen, con el total de cada mes. Es lo vendido en pedidos, no lo cobrado.",
    inputSchema: { periodo: periodo.default("este-mes"), agrupar: z.enum(["producto", "cliente", "vendedor", "categoria", "origen"]).default("producto") },
    annotations: SOLO_LEE,
  }, async ({ periodo: p, agrupar }) => {
    const v = await cargarVentas(persona, { periodo: p, agrupar }, ctx.ahora());
    if (!v) return error(SIN_PERMISO);
    if (!v.matriz) return error([DEMASIADO, ...v.avisos].join(" "));
    const m = v.matriz;
    const filas = [...m.filas].sort((a, b) => b.total - a.total);
    return ok([
      AVISO_AJENO, "", `Ventas de ${v.periodo.etiqueta}: ${pesosDeCentavos(m.total)} en ${v.cantidadPedidos} pedidos.`, ...v.avisos,
      ...(m.meses.length > 1 ? ["", "Por mes:", ...m.meses.map((mes, i) => `- ${etiquetaMes(mes)}: ${pesosDeCentavos(m.totalPorMes[i])}`)] : []),
      ...(filas.length > 0 ? ["", `Por ${agrupar}${filas.length > FILAS ? ` (los ${FILAS} primeros de ${filas.length})` : ""}:`, ...filas.slice(0, FILAS).map((f) => `- ${ajeno(f.etiqueta)}: ${pesosDeCentavos(f.total)} · ${f.cantidad} ${m.unidad.toLowerCase()}`)] : []),
    ].join("\n"));
  });

  tool("embudo_de_consultas", {
    title: "De consulta a venta",
    description: "De las consultas que entraron en un período, cuántas se ganaron, se perdieron o siguen abiertas, por categoría o por origen.",
    inputSchema: { periodo: periodo.default("este-mes"), agrupar: z.enum(AGRUPAMIENTOS_EMBUDO).default("categoria") },
    annotations: SOLO_LEE,
  }, async ({ periodo: p, agrupar }) => {
    const e = await cargarEmbudo(persona, { periodo: p, agrupar }, ctx.ahora());
    if (!e) return error(SIN_PERMISO);
    if (!e.tabla) return error([DEMASIADO, ...e.avisos].join(" "));
    return ok([`Consultas de ${e.periodo.etiqueta}: ${embudoEnTexto(e.tabla.total)}.`, ...e.avisos, "", ...(e.tabla.filas.length > FILAS ? [`Muestro ${FILAS} de ${e.tabla.filas.length}:`] : []), ...e.tabla.filas.slice(0, FILAS).map((f) => `- ${f.etiqueta}: ${embudoEnTexto(f)}`)].join("\n"));
  });

  tool("caja_y_cronograma", {
    title: "Caja y lo que viene",
    description: "Cuánto dinero hay hoy en cada cuenta, qué falta cobrar y pagar, cómo viene el mes y las entradas y salidas de las próximas semanas.",
    inputSchema: { semanas: z.number().int().min(1).max(12).default(4) },
    annotations: SOLO_LEE,
  }, async ({ semanas }) => {
    const hoy = diaYMinuto(ctx.ahora()).fecha;
    const [t, datos] = await Promise.all([cargarTablero(persona, ctx.ahora()), cargarCronograma(persona, hoy, sumarDias(hoy, semanas * 7))]);
    if (!t) return error(SIN_PERMISO);
    const mes = (r: NonNullable<typeof t.resultadoMes>) => `${etiquetaMes(r.mes)}: entró ${pesosDeCentavos(r.ingresos)}, salió ${pesosDeCentavos(r.egresos)}, resultado ${pesosDeCentavos(r.resultado)}`;
    return ok([
      AVISO_AJENO, "", `Hoy hay ${pesosDeCentavos(t.saldos.total)}:`, ...t.saldos.cuentas.map((c) => `- ${ajeno(c.nombre)}: ${pesosDeCentavos(c.centavos)}`),
      ...(t.porCobrar ? ["", `Para cobrar: vencido ${pesosDeCentavos(t.porCobrar.vencido)}, en 7 días ${pesosDeCentavos(t.porCobrar.en7)}, en 30 días ${pesosDeCentavos(t.porCobrar.en30)}.`] : []),
      ...(t.porPagar ? [`Para pagar: vencido ${pesosDeCentavos(t.porPagar.vencido)}, en 7 días ${pesosDeCentavos(t.porPagar.en7)}, en 30 días ${pesosDeCentavos(t.porPagar.en30)}, sin fecha ${pesosDeCentavos(t.porPagar.sinFecha)}.`] : []),
      ...(t.primeraFechaBajoMinimo ? [`Ojo: a este ritmo la caja baja del mínimo el ${fechaLegible(t.primeraFechaBajoMinimo)}.`] : []),
      "", "Cobrado y pagado por mes:", ...[t.resultadoMes, t.resultadoMesAnterior].flatMap((r) => (r ? [`- ${mes(r)}`] : [])),
      "", "Lo que viene:", ...armarCronograma(datos, hoy, { semanas }).grupos.map((g) => `- ${g.titulo}: entra ${pesos(g.entra)}, sale ${pesos(g.sale)}, queda ${pesos(g.neto)}`),
      ...(datos.demasiados ? ["Hay tantos vencimientos que no entraron todos: el cronograma es parcial."] : []), ...t.avisos,
    ].join("\n"));
  });

  tool("comparar_periodos", {
    title: "Comparar dos períodos",
    description: "Compara lo vendido y las consultas de dos períodos: por ejemplo este mes contra el mes pasado, o diciembre contra diciembre del año anterior. Ojo al comparar un mes que todavía no terminó.",
    inputSchema: { periodo: periodo.default("este-mes"), contra: periodo.default("mes-pasado") },
    annotations: SOLO_LEE,
  }, async ({ periodo: a, contra: b }) => {
    const [va, vb, ea, eb] = await Promise.all([cargarVentas(persona, { periodo: a }, ctx.ahora()), cargarVentas(persona, { periodo: b }, ctx.ahora()), cargarEmbudo(persona, { periodo: a }, ctx.ahora()), cargarEmbudo(persona, { periodo: b }, ctx.ahora())]);
    if (!va || !vb || !ea || !eb) return error(SIN_PERMISO);
    if (!va.matriz || !vb.matriz || !ea.tabla || !eb.tabla) return error(DEMASIADO);
    const diferencia = (x: number, y: number) => (y === 0 ? (x === 0 ? "igual" : "antes no hubo") : `${x >= y ? "+" : ""}${Math.round(((x - y) / y) * 100)} %`);
    const fila = (que: string, x: number, y: number, f: (n: number) => string) => `- ${que}: ${f(x)} contra ${f(y)} (${diferencia(x, y)})`;
    const [x, y, cx, cy] = [va.matriz, vb.matriz, ea.tabla.total, eb.tabla.total];
    const ticket = (total: number, n: number) => (n === 0 ? 0 : Math.round(total / n));
    return ok([
      `${va.periodo.etiqueta} contra ${vb.periodo.etiqueta}:`,
      fila("Vendido", x.total, y.total, pesosDeCentavos), fila("Pedidos", va.cantidadPedidos, vb.cantidadPedidos, String),
      fila("Venta promedio", ticket(x.total, va.cantidadPedidos), ticket(y.total, vb.cantidadPedidos), pesosDeCentavos),
      fila("Consultas que entraron", cx.entraron, cy.entraron, String), fila("Consultas ganadas", cx.ganadas, cy.ganadas, String),
      `- Conversión: ${porcentaje(cx.conversion)} contra ${porcentaje(cy.conversion)}`,
      ...new Set([...va.avisos, ...vb.avisos, ...ea.avisos, ...eb.avisos]),
    ].join("\n"));
  });
}
