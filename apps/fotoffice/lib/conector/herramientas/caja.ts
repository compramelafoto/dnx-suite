import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { balancesByAccountMinor, periodSummary, totalsByCategory } from "@/lib/cash/balance";
import { cargarMovimiento, claveYaUsada, pasarEntreCuentas, saldoDeCuenta } from "@/lib/cash/carga-manual";
import { CASH_MODULE_KEY, MOVEMENT_KINDS, PAYMENT_METHODS } from "@/lib/cash/constants";
import { ultimosConteos } from "@/lib/cash/conteos";
import { listAccounts, listCategories, movementSelect, movementsForBalance, movementsForReport, openShiftFor, toMovementRow, type CashAccountRow } from "@/lib/cash/repository";
import { validateTransfer } from "@/lib/cash/transfer";
import { diasEntre, diaYMinuto, fechaLegible, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { formatMinorArs as pesos, minorToDecimalString } from "@/lib/membership/money";
import { ETIQUETA_MEDIO_COBRO, esMedioCobro } from "@/lib/pedidos/constantes";
import { aCentavos } from "@/lib/pedidos/plan-cuotas";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, contiene, diaExiste, elegir, enDosPasos, FECHA, HORA, instante, limite, normal, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";
import { importe } from "./pedidos";

/** Caja: los mismos números que ve la persona en pantalla, y anotar a mano algo que ya pasó. */

const MAX_DIAS = 366;
const DOS_DIAS_MS = 2 * 86_400_000;
const nombreCuenta = z.string().trim().min(2).max(100);
const claveDe = (codigo: string) => `conector-${codigo.replace(".", "-")}`;
const YA_ANOTADO = "Ese movimiento ya estaba anotado. No anoté otro.";
const lado = (kind: string) => (kind === "EGRESO" ? "egreso" : "ingreso");
const medioLegible = (m: string) => (esMedioCobro(m) ? ETIQUETA_MEDIO_COBRO[m] : m);

/**
 * Si el efectivo de esa cuenta ya se contó después de ese momento (al abrir o cerrar un turno, o con
 * el contador de billetes). Anotar algo de antes desarmaría una cuenta que ya cerró.
 */
async function yaSeConto(workspaceId: string, cuenta: CashAccountRow, momento: Date): Promise<boolean> {
  if (cuenta.kind !== "EFECTIVO") return false;
  const [turno, conteos] = await Promise.all([
    prisma.cashShift.findFirst({ where: { workspaceId, accountId: cuenta.id, OR: [{ openedAt: { gt: momento } }, { closedAt: { gt: momento } }] }, select: { id: true } }),
    ultimosConteos(workspaceId, cuenta.id, 1),
  ]);
  return turno !== null || (conteos[0] !== undefined && conteos[0].createdAt > momento);
}

export function registrarCaja(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;

  if (puede(persona.acceso, "ver", CASH_MODULE_KEY)) {
    tool("ver_caja", {
      title: "Ver la caja",
      description: "Los movimientos de Caja de un período, con lo que entró y salió por cuenta y por rubro, y cuánto hay hoy en cada cuenta. Sin fechas, muestra lo que va del mes.",
      inputSchema: {
        desde: FECHA.optional(), hasta: FECHA.optional(), cuenta: nombreCuenta.optional().describe("Nombre de la cuenta de Caja"),
        rubro: z.string().trim().min(2).max(100).optional(), tipo: z.enum(MOVEMENT_KINDS).optional(), limite, saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ desde, hasta, cuenta, rubro, tipo, limite: cuantos, saltear: salto }) => {
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const fin = hasta ?? (desde && desde > hoy ? desde : hoy);
      const inicio = desde ?? `${fin.slice(0, 7)}-01`;
      if (!diaExiste(inicio) || !diaExiste(fin)) return error("Esa fecha no existe.");
      if (inicio > fin) return error("La fecha «desde» es posterior a «hasta».");
      if (diasEntre(inicio, fin) > MAX_DIAS) return error("Es demasiado: pedí un período de hasta un año.");

      const [todas, rubros] = await Promise.all([listAccounts(workspaceId, { includeInactive: true }), listCategories(workspaceId, tipo, { includeInactive: true })]);
      const activas = todas.filter((c) => c.isActive);
      // Las dadas de baja también se pueden pedir: sirven para mirar movimientos viejos.
      const una = cuenta ? elegir(activas.map((c) => ({ ...c, nombre: c.name })), cuenta, "la cuenta") : null;
      const vieja = una && !una.ok ? elegir(todas.map((c) => ({ ...c, nombre: c.name })), cuenta!, "la cuenta") : una;
      if (vieja && !vieja.ok) return error(limpio(vieja.error));
      const cuentas = vieja?.ok ? [vieja.valor] : todas;
      const exactos = rubro ? rubros.filter((r) => normal(r.name) === normal(rubro)) : [];
      const elegidos = exactos.length > 0 ? exactos : rubro ? rubros.filter((r) => contiene(r.name, rubro)) : [];
      if (rubro && elegidos.length === 0) return error(limpio(`No encontré el rubro «${rubro}». Opciones: ${rubros.slice(0, 40).map((r) => `${r.name} (${lado(r.kind)})`).join(", ") || "ninguna"}.`));
      const idsRubro = new Set(elegidos.map((r) => r.id));

      const from = medianocheArgentina(inicio);
      const to = new Date(medianocheArgentina(sumarDias(fin, 1)).getTime() - 1);
      const where: Prisma.CashMovementWhereInput = {
        workspaceId, occurredAt: { gte: from, lte: to },
        ...(vieja?.ok ? { accountId: vieja.valor.id } : {}), ...(rubro ? { categoryId: { in: [...idsRubro] } } : {}), ...(tipo ? { kind: tipo } : {}),
      };
      // Los totales salen de todos los movimientos del período, no de la lista que se muestra.
      const [porCuenta, total, filas, paraSaldo, turnos] = await Promise.all([
        Promise.all(cuentas.map(async (c) => ({
          nombre: c.name,
          movs: (await movementsForReport(workspaceId, { from, to, accountId: c.id })).filter((m) => (!tipo || m.kind === tipo) && (!rubro || (m.categoryId !== null && idsRubro.has(m.categoryId)))),
        }))),
        prisma.cashMovement.count({ where }),
        prisma.cashMovement.findMany({ where, select: movementSelect, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: cuantos, skip: salto }),
        movementsForBalance(workspaceId),
        Promise.all(activas.filter((c) => c.kind === "EFECTIVO" && !c.isVault).map((c) => openShiftFor(workspaceId, c.id))),
      ]);
      const movs = porCuenta.flatMap((c) => c.movs);
      const r = periodSummary(movs);
      const saldos = balancesByAccountMinor(activas.map((c) => c.id), paraSaldo);
      const conSaldo = vieja?.ok ? activas.filter((c) => c.id === vieja.valor.id) : activas;
      const abierto = new Map(turnos.flatMap((t) => (t ? [[t.accountId, t.openedAt] as const] : [])));
      const filtros = [vieja?.ok && `cuenta ${ajeno(vieja.valor.name)}`, rubro && `rubro ${elegidos.map((x) => limpio(x.name)).join(", ")}`, tipo && `sólo ${lado(tipo)}s`].filter(Boolean);
      const conMovimientos = porCuenta.map((c) => ({ ...c, r: periodSummary(c.movs) })).filter((c) => c.r.incomeMinor > 0 || c.r.expenseMinor > 0);
      return ok([
        AVISO_AJENO, "", `Caja del ${fechaLegible(inicio)} al ${fechaLegible(fin)}${filtros.length > 0 ? ` (${filtros.join("; ")})` : ""}.`,
        `Entró ${pesos(r.incomeMinor)}, salió ${pesos(r.expenseMinor)}, resultado ${pesos(r.netMinor)}. No cuenta pases entre cuentas, saldos iniciales ni ajustes de apertura; una anulación suma del lado contrario.`,
        ...(conMovimientos.length > 0 ? ["", "Por cuenta:", ...conMovimientos.map((c) => `- ${ajeno(c.nombre)}: entró ${pesos(c.r.incomeMinor)}, salió ${pesos(c.r.expenseMinor)}`)] : []),
        ...(conMovimientos.length > 0 ? ["", "Por rubro:", ...totalsByCategory(movs).map((c) => `- ${limpio(c.categoryName)} (${lado(c.kind)}): ${pesos(c.totalMinor)} en ${c.count}`)] : []),
        "", total === 0 ? "No hay movimientos en ese período." : `${total} movimientos${tramo(total, cuantos, salto)}:`,
        ...filas.map(toMovementRow).map((m) => [
          `- ${fechaYHora(m.occurredAt)}`, `${m.transferId ? "pase entre cuentas, " : ""}${lado(m.kind)} ${pesos(m.amountMinor)}`, ajeno(m.accountName), ajeno(m.description),
          m.transferId ? null : limpio(m.categoryName ?? "sin rubro"), medioLegible(m.paymentMethod), m.clientName && ajeno(m.clientName), m.receiptRef && `comprobante ${ajeno(m.receiptRef)}`,
          m.isReversed && "ANULADO", m.reversesMovementId && "anula otro movimiento",
        ].filter(Boolean).join(" · ")),
        ...(conSaldo.length > 0 ? ["", "Saldos de hoy (según lo anotado):", ...conSaldo.map((c) => {
          const desdeCuando = abierto.get(c.id);
          return `- ${ajeno(c.name)}: ${pesos(saldos.get(c.id) ?? 0)}${desdeCuando ? ` · turno abierto desde el ${fechaYHora(desdeCuando)}` : ""}`;
        })] : []),
        ...(conSaldo.length > 1 ? [`Total: ${pesos([...saldos.values()].reduce((a, b) => a + b, 0))}`] : []),
      ].join("\n"));
    });
  }

  if (puede(persona.acceso, "operar", CASH_MODULE_KEY)) {
    tool("registrar_movimiento_caja", {
      title: "Anotar un movimiento de caja",
      description: "Anota en Caja un ingreso, un egreso o un pase entre cuentas propias que YA ocurrió. No mueve dinero. NO la uses para el cobro de un pedido (registrar_cobro) ni para pagarle a un proveedor una cuenta cargada (registrar_pago_a_proveedor): ésas ya lo anotan en Caja y quedaría dos veces." + PASOS,
      inputSchema: {
        tipo: z.enum([...MOVEMENT_KINDS, "PASE"]), importe, cuenta: nombreCuenta.describe("La cuenta de Caja donde entró o de donde salió"),
        hacia: nombreCuenta.optional().describe("Sólo en un PASE: la cuenta que lo recibe"),
        descripcion: z.string().trim().min(2).max(200).optional().describe("De qué se trata. Obligatoria salvo en un PASE"),
        rubro: z.string().trim().min(2).max(100).optional().describe("Rubro de Caja, del mismo tipo que el movimiento"),
        medio: z.enum(PAYMENT_METHODS).optional().describe("Por omisión, efectivo en una cuenta de efectivo"),
        comprobante: z.string().trim().min(1).max(100).optional(),
        fecha: FECHA.optional().describe("El día en que ocurrió; por omisión, ahora"), hora: HORA.optional(), ...CONFIRMAR,
      },
      annotations: CAMBIA,
    }, async ({ tipo, importe: monto, cuenta, hacia, descripcion, rubro, medio, comprobante, fecha, hora, confirmar, codigo }) => {
      // Si la respuesta anterior se perdió, el saldo ya cambió y el código no serviría: sin esto diría que no se anotó.
      if (confirmar && codigo && (await claveYaUsada(workspaceId, claveDe(codigo)))) return ok(YA_ANOTADO);
      const esPase = tipo === "PASE";
      if (esPase ? !hacia : !!hacia) return error(esPase ? "Falta a qué cuenta pasó (`hacia`)." : "`hacia` sólo va en un PASE.");
      if (esPase && (rubro || medio || comprobante)) return error("Un pase entre cuentas no lleva rubro, medio ni comprobante.");
      if (!esPase && !descripcion) return error("Falta de qué se trata el movimiento.");

      const cuentas = (await listAccounts(workspaceId)).map((c) => ({ ...c, nombre: c.name }));
      const c = elegir(cuentas, cuenta, "la cuenta");
      if (!c.ok) return error(limpio(c.error));
      const h = hacia ? elegir(cuentas, hacia, "la cuenta") : null;
      if (h && !h.ok) return error(limpio(h.error));
      const desde = c.valor;
      const destino = h?.valor ?? null;
      const forma = medio ?? (desde.kind === "EFECTIVO" ? "EFECTIVO" : null);
      if (!esPase && !forma) return error(`Falta el medio: «${limpio(desde.name)}» no es una cuenta de efectivo.`);
      const r = rubro ? elegir((await listCategories(workspaceId, tipo === "INGRESO" ? "INGRESO" : "EGRESO")).map((x) => ({ ...x, nombre: x.name })), rubro, `el rubro de ${lado(tipo)}`) : null;
      if (r && !r.ok) return error(limpio(r.error));

      const ahora = ctx.ahora();
      const hoy = diaYMinuto(ahora).fecha;
      if (hora && !fecha) return error("Con la hora va también la fecha.");
      // Sin hora, lo de hoy es de ahora y lo de otro día va al mediodía, como los cobros.
      const momento = !fecha || (fecha === hoy && !hora) ? ahora : instante(fecha, hora ?? "12:00");
      if (!momento) return error("Esa fecha no existe.");
      if (momento > ahora) return error("Sólo se anota lo que ya ocurrió: esa fecha es del futuro.");
      for (const x of destino ? [desde, destino] : [desde]) {
        if (await yaSeConto(workspaceId, x, momento)) return error(`No lo anoté: en «${limpio(x.name)}» ya se hizo un arqueo después de esa fecha, y el dinero ya estaba contado. Si igual hay que corregirlo, hacelo desde Caja en FOTOFFICE.`);
      }

      const centavos = aCentavos(monto);
      const [saldo, saldoDestino, turno, turnoDestino, parecidos] = await Promise.all([
        saldoDeCuenta(workspaceId, desde.id), destino ? saldoDeCuenta(workspaceId, destino.id) : null, openShiftFor(workspaceId, desde.id), destino ? openShiftFor(workspaceId, destino.id) : null,
        prisma.cashMovement.findMany({
          where: {
            workspaceId, kind: tipo === "INGRESO" ? "INGRESO" : "EGRESO", amountArs: minorToDecimalString(centavos), reversesMovementId: null, transferId: esPase ? { not: null } : null,
            occurredAt: { gte: new Date(momento.getTime() - DOS_DIAS_MS), lte: new Date(momento.getTime() + DOS_DIAS_MS) },
          },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 10, select: { id: true, occurredAt: true, description: true, reversedBy: { select: { id: true } } },
        }).then((l) => l.filter((m) => !m.reversedBy)),
      ]);
      if (destino) {
        const puedePasar = validateTransfer({ fromAccountId: desde.id, toAccountId: destino.id, amountMinor: centavos, fromBalanceMinor: saldo });
        if (!puedePasar.ok) return error(puedePasar.error);
      }
      const queda = tipo === "INGRESO" ? saldo + centavos : saldo - centavos;
      const arqueo = (x: CashAccountRow, t: unknown) => (x.kind !== "EFECTIVO" || x.isVault ? [] : [t ? `Entra en el arqueo del turno abierto de ${ajeno(x.name)}.` : `${ajeno(x.name)} no tiene un turno abierto: no entra en ningún arqueo.`]);

      return enDosPasos(ctx, "registrar_movimiento_caja", { confirmar, codigo }, {
        datos: { tipo, centavos, cuenta: desde.id, hacia: destino?.id ?? null, descripcion: descripcion ?? null, rubro: r?.valor.id ?? null, medio: forma, comprobante: comprobante ?? null, dia: fecha ?? hoy, hora: hora ?? null },
        antes: { saldo, saldoDestino, turno: turno?.id ?? null, turnoDestino: turnoDestino?.id ?? null, parecidos: parecidos.map((m) => m.id) },
        resumen: [
          `Anotar un ${esPase ? "pase" : lado(tipo)} de ${pesos(centavos)}, ${destino ? `de ${ajeno(desde.name)} a ${ajeno(destino.name)}` : `en ${ajeno(desde.name)}`}.`,
          `Cuándo: ${fechaYHora(momento)}`, ...(descripcion ? [`Descripción: ${limpio(descripcion)}`] : []),
          ...(esPase ? [] : [`Rubro: ${r ? limpio(r.valor.name) : "sin rubro"} · Medio: ${medioLegible(forma!)}${comprobante ? ` · Comprobante: ${limpio(comprobante)}` : ""}`]),
          `El saldo de ${ajeno(desde.name)} pasa de ${pesos(saldo)} a ${pesos(queda)}.${queda < 0 ? " OJO: queda en negativo." : ""}`,
          ...(destino ? [`El saldo de ${ajeno(destino.name)} pasa de ${pesos(saldoDestino!)} a ${pesos(saldoDestino! + centavos)}.`] : []),
          ...arqueo(desde, turno), ...(destino ? arqueo(destino, turnoDestino) : []),
          ...(parecidos.length > 0 ? ["OJO, puede estar repetido. Ya hay anotado por el mismo importe:", ...parecidos.slice(0, 3).map((m) => `- ${fechaYHora(m.occurredAt)} · ${ajeno(m.description)}`)] : []),
          "No se mueve dinero: sólo queda anotado.",
        ].join("\n"),
        hacer: async (usado) => {
          // El mismo código no anota dos movimientos aunque lleguen dos «sí» juntos.
          const clave = claveDe(usado);
          const g = tipo === "PASE"
            // La salida va al turno abierto de esa caja: si no, el arqueo daría un faltante.
            ? await pasarEntreCuentas(persona, { fromAccountId: desde.id, toAccountId: destino!.id, amountMinor: centavos, note: descripcion ?? null, fromShiftId: turno?.id ?? null, occurredAt: momento }, clave)
            : await cargarMovimiento(persona, {
              kind: tipo, amountMinor: centavos, occurredAt: momento, accountId: desde.id, categoryId: r?.valor.id ?? null, paymentMethod: forma!, clientId: null, description: descripcion!, receiptRef: comprobante ?? null,
            }, { idempotencyKey: clave });
          if (!g.ok) return error(`No lo anoté: ${g.error}`);
          if (!g.creado) return ok(YA_ANOTADO);
          return hecho(
            `Listo: anoté el ${esPase ? "pase" : lado(tipo)} de ${pesos(centavos)}.`,
            `${esPase ? "Pase" : tipo === "INGRESO" ? "Ingreso" : "Egreso"} de ${pesos(centavos)} en Caja: ${limpio(desde.name)}${destino ? ` a ${limpio(destino.name)}` : ""}${descripcion ? ` · ${limpio(descripcion)}` : ""}`,
          );
        },
      });
    });
  }
}
