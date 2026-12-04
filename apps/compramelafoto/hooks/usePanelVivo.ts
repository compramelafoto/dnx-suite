"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Herramientas de los paneles de trabajo («Pedidos escolares», «Impresiones»): que se actualicen solos
 * mientras están abiertos y que recuerden los filtros al recargar la página.
 */

/** Cada cuánto se vuelve a pedir la lista mientras la pestaña está a la vista. */
export const SEGUNDOS_ENTRE_REFRESCOS = 20;

/**
 * Vuelve a llamar a `refrescar` cada `segundos` mientras la pestaña está a la vista, y enseguida al
 * volver a ella (cambiar de pestaña, desbloquear la compu). Con `pausado` no refresca: mientras el
 * usuario está haciendo algo (una acción en curso, una ventana abierta) la lista no cambia sola.
 * Nunca hay dos pedidos a la vez.
 */
export function useRefrescoAutomatico(
  refrescar: () => Promise<unknown> | unknown,
  opciones: { pausado?: boolean; segundos?: number } = {},
) {
  const { pausado = false, segundos = SEGUNDOS_ENTRE_REFRESCOS } = opciones;
  const ultimo = useRef(refrescar);
  ultimo.current = refrescar;
  const enCurso = useRef(false);

  useEffect(() => {
    if (pausado) return;
    const tocar = async () => {
      if (enCurso.current || document.visibilityState !== "visible") return;
      enCurso.current = true;
      try {
        await ultimo.current();
      } catch {
        // El panel muestra su propio error; acá sólo se reintenta en la próxima vuelta.
      } finally {
        enCurso.current = false;
      }
    };
    const id = window.setInterval(() => void tocar(), segundos * 1000);
    const alVolver = () => {
      if (document.visibilityState === "visible") void tocar();
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [pausado, segundos]);
}

/**
 * Lee un valor guardado en este navegador. Devuelve `null` si no hay, si el navegador no deja leer o
 * si lo guardado no pasa `validar` (por ejemplo, un filtro de una versión vieja de la pantalla).
 */
export function leerGuardado<T>(clave: string, validar: (v: unknown) => T | null): T | null {
  try {
    const crudo = window.localStorage.getItem(clave);
    return crudo == null ? null : validar(JSON.parse(crudo));
  } catch {
    return null;
  }
}

export function guardar(clave: string, valor: unknown) {
  try {
    window.localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Navegación privada o sin espacio: los filtros simplemente no se recuerdan.
  }
}

/**
 * Como `useState`, pero recuerda el valor en este navegador: al recargar la página vuelve el último.
 * Arranca con `inicial` (igual en el servidor y en el primer dibujo) y, ya en el navegador, toma lo
 * guardado. `listo` dice si ya se leyó, para no pedir datos con el filtro equivocado.
 */
export function useEstadoGuardado<T>(
  clave: string,
  inicial: T,
  validar: (v: unknown) => T | null,
): [T, (v: T | ((prev: T) => T)) => void, boolean] {
  const [valor, setValor] = useState<T>(inicial);
  const [listo, setListo] = useState(false);
  const validarRef = useRef(validar);
  validarRef.current = validar;

  useEffect(() => {
    const guardado = leerGuardado(clave, validarRef.current);
    if (guardado != null) setValor(guardado);
    setListo(true);
  }, [clave]);

  useEffect(() => {
    if (listo) guardar(clave, valor);
  }, [clave, valor, listo]);

  return [valor, setValor, listo];
}

/** Validadores para lo que se guarda. */
export const comoTexto = (v: unknown): string | null => (typeof v === "string" ? v : null);
export const comoNumeroONulo = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
