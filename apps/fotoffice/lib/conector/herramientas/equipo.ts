import "server-only";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { INFO_AGENTE } from "@/lib/agentes/catalogo";
import { leerResponsables } from "@/lib/agentes/responsables";
import { comisionesDelWorkspace, equipoDelWorkspace, esDuenoOAdmin } from "@/lib/comisiones/servidor";
import { ETIQUETA_TIPO, leerCuentas, leerMovimientos } from "@/lib/cuentas/servidor";
import { EQUIPO_MODULE_KEY } from "@/lib/equipo/constantes";
import { diaYMinuto, fechaLegible, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { horarioDelDia, textoHorario } from "@/lib/equipo/horario";
import { fichaHorario, listarMiembros } from "@/lib/equipo/repositorio";
import { formatMinorArs } from "@/lib/membership/money";
import { leerAjustesMiDia } from "@/lib/mi-dia/ajustes";
import { cargarMiDia } from "@/lib/mi-dia/datos";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { ajeno, AVISO_AJENO, error, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { diaExiste, elegir, FECHA, limite, normal, saltear, SOLO_LEE, tramo } from "./pasos";

/** El equipo y las comisiones. Sólo lee. `ver_equipo` no muestra sueldos ni el valor de la jornada; en `comisiones`, los pagos de la cuenta pueden incluir los del sueldo. */

const ROL: Record<string, string> = { WORKSPACE_OWNER: "Dueño", WORKSPACE_ADMIN: "Administrador", STAFF: "Equipo", COLLABORATOR: "Colaborador" };
const pesos = formatMinorArs;
const dia = (d: Date) => fechaLegible(diaYMinuto(d).fecha);

export function registrarEquipo(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId, userId, role, acceso } = ctx.persona;

  // Como la pantalla Equipo: módulo encendido y ser dueño o administrador; un rol de la comisión no alcanza.
  if (puede(acceso, "ver", EQUIPO_MODULE_KEY) && puede(role, "configurar")) {
    tool("ver_equipo", {
      title: "Ver el equipo",
      description: "Quiénes trabajan en el estudio: su rol, el horario de hoy, qué tienen a cargo (postventa, estudio, agentes) y cuántas cosas pendientes tiene cada uno en «Mi día». Para ver cuáles son, usá que_hay_que_hacer con el nombre.",
      inputSchema: {},
      annotations: SOLO_LEE,
    }, async () => {
      const ahora = ctx.ahora();
      const hoy = diaYMinuto(ahora).fecha;
      const [miembros, ajustes, responsables] = await Promise.all([listarMiembros(workspaceId), leerAjustesMiDia(workspaceId), leerResponsables(workspaceId)]);
      const filas: string[] = [];
      for (const m of miembros) {
        const aCargo = [
          ajustes.roles.POSTVENTA === m.userId && "postventa",
          ajustes.roles.ESTUDIO === m.userId && "estudio",
          ajustes.respaldoUserId === m.userId && "lo que no tiene a nadie",
          ...responsables.filter((r) => r.userId === m.userId).map((r) => `agente ${INFO_AGENTE[r.agente].nombre}`),
        ].filter(Boolean);
        const f = m.ficha?.activa ? m.ficha : null;
        let carga: string | null = null;
        if (ajustes.encendido) {
          const { grupos, paraAprobar } = await cargarMiDia({ workspaceId, userId: m.userId, esAdmin: false }, ahora);
          const n = grupos.atrasadas.length;
          carga = `pendientes: ${n} ${n === 1 ? "atrasada" : "atrasadas"}, ${grupos.hoy.length} para hoy, ${grupos.semana.length} hasta dentro de 7 días${paraAprobar.length ? `, ${paraAprobar.length} para aprobar` : ""}`;
        }
        filas.push([
          `- ${limpio(m.nombre)}${f?.apodo ? ` («${limpio(f.apodo)}»)` : ""}`, ROL[m.role] ?? m.role,
          f && `hoy ${textoHorario(horarioDelDia(fichaHorario(f), f.cambios, hoy))}`,
          aCargo.length > 0 && `a cargo de: ${aCargo.join(", ")}`, carga,
        ].filter(Boolean).join(" · "));
      }
      return ok([
        `${miembros.length} ${miembros.length === 1 ? "persona" : "personas"}:`, ...filas,
        ...(ajustes.encendido ? [] : ["", "«Mi día» está apagado: no hay dato de la carga de trabajo de cada uno."]),
        ...(ajustes.encendido && !ajustes.agentesEncendido ? ["", "Los agentes con responsable están apagados: lo que proponen no le llega a la persona nombrada."] : []),
      ].join("\n"));
    });
  }

  tool("comisiones", {
    title: "Comisiones",
    description:
      "Lo ganado, lo pagado y lo pendiente de comisiones en un período (sin fechas, el mes en curso). Cada persona ve sólo lo suyo; quien administra ve lo de todo el equipo o lo de una persona.",
    inputSchema: {
      persona: z.string().trim().min(2).max(60).optional().describe("Nombre de alguien del equipo; sólo para quien administra"),
      desde: FECHA.optional().describe("Primer día, AAAA-MM-DD; sin esto, el 1° del mes de «hasta»"),
      hasta: FECHA.optional().describe("Último día, incluido, AAAA-MM-DD; sin esto, hoy"),
      limite,
      saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ persona, desde, hasta, limite: cuantos, saltear: salto }) => {
    const hoy = diaYMinuto(ctx.ahora()).fecha;
    const fin = hasta ?? (desde && desde > hoy ? desde : hoy);
    const inicio = desde ?? `${fin.slice(0, 7)}-01`;
    if (!diaExiste(inicio) || !diaExiste(fin)) return error("Esa fecha no existe.");
    if (inicio > fin) return error("La fecha «desde» es posterior a «hasta».");
    const [d, h] = [medianocheArgentina(inicio), medianocheArgentina(sumarDias(fin, 1))];
    const enPeriodo = (x: Date) => x >= d && x < h;

    // El rol se relee de la membresía, como en las dos pantallas: es lo que separa ver lo propio de ver lo de todos.
    const administra = puede(role, "configurar") && (await esDuenoOAdmin(userId, workspaceId));
    const conVentas = puede(acceso, "operar", SALES_MODULE_KEY);
    // «Mi cuenta» sólo pide el módulo encendido: el nivel en Equipo de quien no administra es siempre «sin acceso».
    const conCuentas = await isModuleEnabledForWorkspace(workspaceId, EQUIPO_MODULE_KEY);
    if (!conVentas && !conCuentas) return error("Tu cuenta no tiene comisiones para ver: hace falta Gestionar en Ventas, o que el estudio tenga encendido Equipo.");

    let solo: number | null = administra ? null : userId;
    const nombre = new Map<number, string>([[userId, "Vos"]]);
    if (administra) {
      const equipo = await equipoDelWorkspace(workspaceId);
      for (const m of equipo) nombre.set(m.userId, limpio(m.nombre));
      if (persona && normal(persona) === "yo") solo = userId;
      else if (persona) {
        const e = elegir(equipo, persona, "a la persona");
        if (!e.ok) return error(e.error);
        solo = e.valor.userId;
      }
    } else if (persona && normal(persona) !== "yo" && normal(persona) !== normal(ctx.persona.userLabel)) {
      return error("Sólo podés ver tus propias comisiones. Las de otras personas las ve quien administra el estudio.");
    }
    const quien = (id: number) => nombre.get(id) ?? "Alguien que ya no está en el equipo";
    const texto = [AVISO_AJENO, "", `Del ${fechaLegible(inicio)} al ${fechaLegible(fin)}.`];

    if (conVentas) {
      const { reglas, comisiones } = await comisionesDelWorkspace(workspaceId, solo);
      texto.push("", "Comisiones de venta (fotolibros y productos con comisión; se ganan cuando la venta queda cobrada entera):");
      if (reglas.length === 0) texto.push(solo === null ? "Nadie tiene comisión de venta activa." : "Sin comisión de venta activa.");
      for (const r of reglas) {
        const suyas = comisiones.filter((c) => c.vendedorId === r.userId);
        const suma = (l: typeof suyas) => pesos(l.reduce((s, c) => s + c.comisionMinor, 0));
        texto.push(`- ${quien(r.userId)} (${String(r.porcentaje).replace(".", ",")} %): ganado ${suma(suyas.filter((c) => c.ganadaEl && enPeriodo(c.ganadaEl)))} en el período · espera el cobro del saldo de pedidos, a hoy ${suma(suyas.filter((c) => !c.ganadaEl))}`);
      }
      if (solo !== null) {
        const detalle = comisiones.filter((c) => !c.ganadaEl || enPeriodo(c.ganadaEl));
        if (detalle.length > 0) {
          texto.push(`Detalle, ${detalle.length}${tramo(detalle.length, cuantos, salto)}:`);
          for (const c of detalle.slice(salto, salto + cuantos)) {
            texto.push(`  - ${c.origen === "PEDIDO" ? "Pedido" : "Venta"} ${c.numero} · ${ajeno(c.descripcion)} · comisión ${pesos(c.comisionMinor)} sobre ${pesos(c.baseMinor)} · ${c.ganadaEl ? `ganada el ${dia(c.ganadaEl)}` : "se gana al cobrar el saldo"}`);
          }
        }
      }
    }

    if (conCuentas) {
      const cuentas = (await leerCuentas(workspaceId)).filter((c) => solo === null || c.userId === solo);
      texto.push("", "Cuenta con el estudio (incluye las comisiones por ventas de eventos):");
      if (cuentas.length === 0) texto.push(solo === null ? "Nadie tiene la cuenta abierta." : "Sin cuenta abierta. La abre el dueño del estudio.");
      for (const c of cuentas) {
        const movs = (await leerMovimientos(workspaceId, c.userId)).filter((m) => !m.anulado && enPeriodo(m.fecha));
        const anotadas = movs.filter((m) => m.tipo === "COMISION");
        const pagos = movs.filter((m) => m.tipo === "PAGO" || m.tipo === "ADELANTO");
        const monto = (m: (typeof movs)[number]) => (m.tipo === "COMISION" ? m.aPagarMinor : -(m.aPagarMinor + m.deudaMinor));
        const suma = (l: typeof movs) => pesos(l.reduce((s, m) => s + monto(m), 0));
        texto.push([
          `- ${quien(c.userId)}: comisiones anotadas ${suma(anotadas)}`, `pagado ${suma(pagos)}`,
          c.aPagarMinor >= 0 ? `pendiente de pago hoy ${pesos(c.aPagarMinor)}` : `pagado por adelantado ${pesos(-c.aPagarMinor)}`, c.deudaMinor !== 0 && `deuda pactada: ${c.deudaMinor > 0 ? "el estudio le debe" : "le debe al estudio"} ${pesos(Math.abs(c.deudaMinor))}`, !c.activa && "cuenta cerrada",
        ].filter(Boolean).join(" · "));
        const detalle = [...anotadas, ...pagos].sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
        if (solo !== null && detalle.length > 0) {
          texto.push(`Movimientos, ${detalle.length}${tramo(detalle.length, cuantos, salto)}:`);
          for (const m of detalle.slice(salto, salto + cuantos)) texto.push(`  - ${dia(m.fecha)} · ${ETIQUETA_TIPO[m.tipo]} ${pesos(monto(m))} · ${ajeno(m.descripcion)}`);
        }
      }
      if (cuentas.length > 0) {
        texto.push(
          "Lo pagado y lo pendiente son de toda la cuenta (también sueldos y trabajos, si los hay), no sólo de comisiones. La cuenta se pone al día al abrirla en FOTOFFICE: algo de hoy puede no estar todavía.",
          ...(conVentas ? ["No sumes los dos bloques: las comisiones de venta ganadas también se anotan en la cuenta."] : []),
        );
      }
    }
    return ok(texto.join("\n"));
  });
}
