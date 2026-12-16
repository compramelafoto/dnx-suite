import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Autoguardador, ERROR_CONEXION, type EstadoAutoguardado, type ResultadoGuardado } from "./autoguardado";

function armar(guardar: (v: string) => Promise<ResultadoGuardado>) {
  const estados: EstadoAutoguardado[] = [];
  const errores: (string | null)[] = [];
  const a = new Autoguardador<string>({
    inicial: "hola",
    guardar,
    demoraMs: 1000,
    alCambiarEstado: (e, err) => {
      estados.push(e);
      errores.push(err);
    },
  });
  return { a, estados, errores };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Autoguardador", () => {
  it("guarda el último valor cuando se deja de escribir", async () => {
    const guardar = vi.fn(async () => ({ ok: true as const }));
    const { a, estados } = armar(guardar);
    a.cambiar("hola m");
    await vi.advanceTimersByTimeAsync(500);
    a.cambiar("hola mundo");
    await vi.advanceTimersByTimeAsync(999);
    expect(guardar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(guardar).toHaveBeenCalledTimes(1);
    expect(guardar).toHaveBeenCalledWith("hola mundo");
    expect(estados).toEqual(["sin-guardar", "guardando", "al-dia"]);
    expect(a.pendiente).toBe(false);
  });

  it("volver al valor guardado no guarda nada", async () => {
    const guardar = vi.fn(async () => ({ ok: true as const }));
    const { a, estados } = armar(guardar);
    a.cambiar("hola!");
    a.cambiar("hola");
    await vi.advanceTimersByTimeAsync(5000);
    expect(guardar).not.toHaveBeenCalled();
    expect(estados.at(-1)).toBe("al-dia");
  });

  it("si escribe mientras se guarda, guarda lo nuevo después, sin dos guardados a la vez", async () => {
    let soltar: () => void = () => {};
    let enVuelo = 0;
    let maximo = 0;
    const guardar = vi.fn(async () => {
      enVuelo++;
      maximo = Math.max(maximo, enVuelo);
      await new Promise<void>((r) => (soltar = r));
      enVuelo--;
      return { ok: true as const };
    });
    const { a } = armar(guardar);
    a.cambiar("uno");
    await vi.advanceTimersByTimeAsync(1000);
    expect(guardar).toHaveBeenCalledTimes(1);
    a.cambiar("uno dos");
    await vi.advanceTimersByTimeAsync(3000);
    expect(guardar).toHaveBeenCalledTimes(1);
    soltar();
    await vi.advanceTimersByTimeAsync(1000);
    expect(guardar).toHaveBeenCalledTimes(2);
    expect(guardar).toHaveBeenLastCalledWith("uno dos");
    soltar();
    await vi.advanceTimersByTimeAsync(0);
    expect(maximo).toBe(1);
    expect(a.pendiente).toBe(false);
    expect(a.estadoActual).toBe("al-dia");
  });

  it("un error del servidor queda a la vista y se reintenta con el próximo cambio", async () => {
    const guardar = vi
      .fn<(v: string) => Promise<ResultadoGuardado>>()
      .mockResolvedValueOnce({ ok: false, error: "Los pesos tienen que sumar 100 %." })
      .mockResolvedValue({ ok: true });
    const { a, errores } = armar(guardar);
    a.cambiar("malo");
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.estadoActual).toBe("error");
    expect(errores.at(-1)).toBe("Los pesos tienen que sumar 100 %.");
    expect(a.pendiente).toBe(true);
    a.cambiar("bueno");
    expect(a.estadoActual).toBe("error"); // el aviso sigue hasta que se guarde
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.estadoActual).toBe("al-dia");
    expect(guardar).toHaveBeenLastCalledWith("bueno");
  });

  it("sin conexión (la acción lanza) avisa con un texto claro", async () => {
    const { a, errores } = armar(async () => {
      throw new Error("fetch failed");
    });
    a.cambiar("x");
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.estadoActual).toBe("error");
    expect(errores.at(-1)).toBe(ERROR_CONEXION);
  });

  it("guardarYa no espera la demora y espera un guardado en curso", async () => {
    const guardar = vi.fn(async () => ({ ok: true as const }));
    const { a } = armar(guardar);
    a.cambiar("rápido");
    await a.guardarYa();
    expect(guardar).toHaveBeenCalledWith("rápido");
    await vi.advanceTimersByTimeAsync(5000);
    expect(guardar).toHaveBeenCalledTimes(1);
  });
});
