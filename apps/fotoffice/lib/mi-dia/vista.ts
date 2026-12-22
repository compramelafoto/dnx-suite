/**
 * Lo que muestra la pantalla «Mi día». Módulo PURO: lo importan componentes cliente.
 */
import { sumarDias } from "../equipo/fechas";

export type ItemMiDia = {
  tipo: "TAREA" | "CUOTA";
  id: string;
  titulo: string;
  detalle: string | null;
  /** "AAAA-MM-DD" en hora argentina. */
  vence: string;
  enlace: string | null;
  obligatoria: boolean;
  puedeNoAplica: boolean;
};

export type GruposMiDia = { atrasadas: ItemMiDia[]; hoy: ItemMiDia[]; semana: ItemMiDia[] };

export type MiDia = {
  encendido: boolean;
  nombre: string;
  grupos: GruposMiDia;
  hechasHoy: number;
  totalHoy: number;
  disponibles: number;
  /** Pedidos señados este mes y su comisión, como «Mis ventas»; null si no hay ninguno. */
  ventasMes: { cantidad: number; comisionArs: number } | null;
  /** null para quien no es dueño ni administrador. */
  cuotasParaRevisar: { cantidad: number } | null;
  telegramConectado: boolean;
};

/** Atrasadas, hoy y los siete días siguientes. Lo que vence más adelante no entra. */
export function agrupar(items: readonly ItemMiDia[], hoy: string): GruposMiDia {
  const finDeSemana = sumarDias(hoy, 7);
  const ordenados = [...items].sort((a, b) => a.vence.localeCompare(b.vence) || a.titulo.localeCompare(b.titulo, "es"));
  return {
    atrasadas: ordenados.filter((i) => i.vence < hoy),
    hoy: ordenados.filter((i) => i.vence === hoy),
    semana: ordenados.filter((i) => i.vence > hoy && i.vence <= finDeSemana),
  };
}

/** `$250.000`: punto de miles y sin decimales. */
function pesos(monto: number): string {
  return `$${String(Math.round(monto)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export function textoCuota(c: { numero: number; total: number; cliente: string; saldo: number; vence: string; hoy: string }): string {
  const diaYMes = `${c.vence.slice(8, 10)}/${c.vence.slice(5, 7)}`;
  const cuando = c.vence === c.hoy ? "vence hoy" : c.vence < c.hoy ? `venció el ${diaYMes}` : `vence el ${diaYMes}`;
  return `Cuota ${c.numero} de ${c.total} de ${c.cliente}, ${pesos(c.saldo)}, ${cuando}`;
}
