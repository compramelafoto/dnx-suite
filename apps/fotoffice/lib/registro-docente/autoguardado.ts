/**
 * Autoguardado de los formularios de la planificación (sin React, para poder probarlo).
 *
 * Cada cambio reinicia una espera corta; cuando la docente deja de escribir, se guarda el último
 * valor. Si llega un cambio mientras se está guardando, al terminar se vuelve a guardar con lo
 * último: nunca quedan dos guardados en vuelo ni se pisa un valor nuevo con uno viejo.
 */

export type ResultadoGuardado = { ok: true } | { ok: false; error: string };

/** al-dia: no hay nada por guardar · sin-guardar: hay cambios esperando · guardando · error. */
export type EstadoAutoguardado = "al-dia" | "sin-guardar" | "guardando" | "error";

export const ERROR_CONEXION = "No hay conexión o el servidor no respondió. Se vuelve a intentar con el próximo cambio.";

type Opciones<T> = {
  inicial: T;
  guardar: (valor: T) => Promise<ResultadoGuardado>;
  alCambiarEstado: (estado: EstadoAutoguardado, error: string | null) => void;
  demoraMs?: number;
  /** Cómo comparar valores; por defecto, JSON. */
  clave?: (valor: T) => string;
};

export class Autoguardador<T> {
  private readonly guardarFn: Opciones<T>["guardar"];
  private readonly avisar: Opciones<T>["alCambiarEstado"];
  private readonly demoraMs: number;
  private readonly clave: (valor: T) => string;

  private guardado: string;
  private ultimo: T;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private enCurso: Promise<void> | null = null;
  private estado: EstadoAutoguardado = "al-dia";
  private error: string | null = null;

  constructor(o: Opciones<T>) {
    this.guardarFn = o.guardar;
    this.avisar = o.alCambiarEstado;
    this.demoraMs = o.demoraMs ?? 1500;
    this.clave = o.clave ?? ((v) => JSON.stringify(v));
    this.ultimo = o.inicial;
    this.guardado = this.clave(o.inicial);
  }

  /** Hay algo escrito que todavía no llegó al servidor. */
  get pendiente(): boolean {
    return this.clave(this.ultimo) !== this.guardado;
  }

  get estadoActual(): EstadoAutoguardado {
    return this.estado;
  }

  /** Registra un valor nuevo y reinicia la espera. */
  cambiar(valor: T): void {
    this.ultimo = valor;
    this.limpiarTimer();
    if (this.enCurso) return; // al terminar el guardado en curso se mira de nuevo
    if (!this.pendiente) {
      this.poner("al-dia", null);
      return;
    }
    if (this.estado !== "error") this.poner("sin-guardar", null);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.guardarYa();
    }, this.demoraMs);
  }

  /** Guarda ya lo último (botón «Guardar ahora», salir de la pantalla, pestaña oculta). */
  async guardarYa(): Promise<void> {
    this.limpiarTimer();
    if (this.enCurso) {
      await this.enCurso;
      if (this.pendiente && !this.enCurso) await this.guardarYa();
      return;
    }
    if (!this.pendiente) {
      if (this.estado !== "error") this.poner("al-dia", null);
      return;
    }
    this.enCurso = this.correr();
    await this.enCurso;
  }

  /** Corta la espera (al desmontar, después de un guardarYa). */
  detener(): void {
    this.limpiarTimer();
  }

  private async correr(): Promise<void> {
    const valor = this.ultimo;
    const clave = this.clave(valor);
    this.poner("guardando", null);
    let r: ResultadoGuardado;
    try {
      r = await this.guardarFn(valor);
    } catch {
      r = { ok: false, error: ERROR_CONEXION };
    }
    this.enCurso = null;
    if (r.ok) {
      this.guardado = clave;
      if (this.pendiente) {
        // escribió mientras se guardaba: se guarda lo nuevo después de la espera
        this.poner("sin-guardar", null);
        this.cambiar(this.ultimo);
      } else {
        this.poner("al-dia", null);
      }
    } else {
      this.poner("error", r.error);
    }
  }

  private poner(estado: EstadoAutoguardado, error: string | null) {
    if (estado === this.estado && error === this.error) return;
    this.estado = estado;
    this.error = error;
    this.avisar(estado, error);
  }

  private limpiarTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
