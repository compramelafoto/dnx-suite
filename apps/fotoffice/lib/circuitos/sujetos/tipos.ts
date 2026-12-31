import type { Prisma } from "@repo/db";
import type { TipoSujeto } from "../constantes";

/** El registro que recorre un circuito: una consulta de Captación, más adelante un proyecto, etc. */
export type Sujeto = { tipo: TipoSujeto; id: string };

export type NombreDeSujeto = { titulo: string; subtitulo?: string; href: string };

/**
 * Lo que el motor necesita saber de cada tipo de registro. El motor no conoce las tablas de los
 * módulos: pregunta al adaptador si el registro existe, cómo se llama y cómo actualizar su
 * estado compatible cuando cambia de etapa.
 */
export type Adaptador = {
  /** Módulo que tiene que estar encendido para operar sobre este tipo de registro. */
  moduleKey: string;
  /** Pantalla donde se ven todos los registros de este tipo (se revalida después de cada cambio). */
  rutaTablero: string;
  /** Ficha de un registro. */
  rutaFicha(id: string): string;
  /** El registro existe y es de este workspace. */
  existe(tx: Prisma.TransactionClient, workspaceId: string, id: string): Promise<boolean>;
  /** Nombre, detalle y enlace a la ficha de cada id (sólo los del workspace). */
  nombre(workspaceId: string, ids: string[]): Promise<Map<string, NombreDeSujeto>>;
  /**
   * Fecha planificada ("YYYY-MM-DD", calendario de Argentina) de una etapa para este registro, si
   * el tipo tiene un plan (Proyectos). Con ella las tareas modelo de la etapa vencen en
   * "fecha + días de la tarea" en vez de contar desde la entrada. null = sin plan: el motor cuenta
   * desde la entrada, como siempre.
   */
  fechaPlanificada?(tx: Prisma.TransactionClient, workspaceId: string, id: string, stageId: string): Promise<string | null>;
  /**
   * Responsable base del registro (Proyectos: el responsable del proyecto). Al entrar a una etapa
   * sin responsable propio, el recorrido vuelve a esta persona. Sin método: queda el que estaba.
   */
  responsableBase?(tx: Prisma.TransactionClient, workspaceId: string, id: string): Promise<number | null>;
  /**
   * Se llama dentro de la misma transacción del movimiento. `etapa` es la etapa de destino
   * (null al cerrar) y `salida` el resultado del cierre (null al mover).
   */
  alCambiarEtapa?(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    id: string,
    etapa: { leadStatus: string | null } | null,
    salida: string | null,
  ): Promise<void>;
};
