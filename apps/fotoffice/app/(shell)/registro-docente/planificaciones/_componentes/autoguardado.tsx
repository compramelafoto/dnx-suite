"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Autoguardador, type EstadoAutoguardado, type ResultadoGuardado } from "@/lib/registro-docente/autoguardado";

/**
 * Guarda solo mientras la docente escribe (un momento después de que deja de tipear), al ocultar
 * la pestaña y al irse de la pantalla. Si quedó algo sin guardar, el navegador pregunta antes de
 * cerrar o recargar.
 */
export function useAutoguardado<T>(valor: T, guardar: (v: T) => Promise<ResultadoGuardado>, activo = true) {
  const [estado, setEstado] = useState<EstadoAutoguardado>("al-dia");
  const [error, setError] = useState<string | null>(null);
  const guardarRef = useRef(guardar);
  guardarRef.current = guardar;
  const ref = useRef<Autoguardador<T> | null>(null);
  if (!ref.current) {
    ref.current = new Autoguardador<T>({
      inicial: valor,
      guardar: (v) => guardarRef.current(v),
      alCambiarEstado: (e, err) => {
        setEstado(e);
        setError(err);
      },
    });
  }
  const clave = JSON.stringify(valor);

  useEffect(() => {
    if (activo) ref.current?.cambiar(valor);
    // `clave` resume `valor`: sólo se avisa cuando cambia de verdad
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, activo]);

  useEffect(() => {
    if (!activo) return;
    const a = ref.current!;
    const alOcultar = () => {
      if (document.visibilityState === "hidden") void a.guardarYa();
    };
    const antesDeSalir = (e: BeforeUnloadEvent) => {
      if (!a.pendiente) return;
      void a.guardarYa();
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", alOcultar);
    window.addEventListener("beforeunload", antesDeSalir);
    return () => {
      document.removeEventListener("visibilitychange", alOcultar);
      window.removeEventListener("beforeunload", antesDeSalir);
      // se fue a otra pantalla de FOTOFFICE: se guarda lo último igual
      void a.guardarYa();
    };
  }, [activo]);

  const guardarYa = useCallback(() => ref.current!.guardarYa(), []);
  return { estado, error, guardarYa };
}

/** Pregunta antes de cerrar o recargar la pestaña mientras `sucio` sea verdadero. */
export function useAvisoAlSalir(sucio: boolean) {
  useEffect(() => {
    if (!sucio) return;
    const antesDeSalir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", antesDeSalir);
    return () => window.removeEventListener("beforeunload", antesDeSalir);
  }, [sucio]);
}

/**
 * Estado que además queda guardado en este navegador, para formularios que todavía no existen en
 * el servidor (planificación nueva, unidad nueva): si se cierra la pestaña, al volver sigue ahí.
 */
export function useBorrador<T>(clave: string, inicial: T) {
  const [valor, setValor] = useState<T>(inicial);
  const [recuperado, setRecuperado] = useState(false);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    try {
      const crudo = window.localStorage.getItem(clave);
      if (crudo) {
        setValor({ ...inicial, ...(JSON.parse(crudo) as T) });
        setRecuperado(true);
      }
    } catch {
      /* sin almacenamiento local: sigue sin borrador */
    }
    setListo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  // recién después de leer el borrador guardado: si no, el valor inicial lo borraría
  useEffect(() => {
    if (!listo) return;
    try {
      if (JSON.stringify(valor) === JSON.stringify(inicial)) window.localStorage.removeItem(clave);
      else window.localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      /* lleno o bloqueado: no pasa nada */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, valor, listo]);

  const borrar = useCallback(() => {
    try {
      window.localStorage.removeItem(clave);
    } catch {
      /* nada */
    }
    setRecuperado(false);
    setValor(inicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  return { valor, setValor, recuperado, borrar };
}

/** Texto chico al lado del formulario: «Guardando…», «Guardado», o el error con «Reintentar». */
export function EstadoGuardado({ estado, error, onReintentar }: { estado: EstadoAutoguardado; error: string | null; onReintentar: () => void }) {
  if (estado === "error") {
    return (
      <span role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--doc-peligro)]">
        Sin guardar: {error}
        <Boton variante="secundario" icono={RefreshCw} onClick={onReintentar}>
          Reintentar
        </Boton>
      </span>
    );
  }
  const texto = { "al-dia": "Todo guardado ✓", "sin-guardar": "Cambios sin guardar…", guardando: "Guardando…" }[estado];
  const color = estado === "al-dia" ? "text-[var(--doc-primario)]" : "text-[var(--doc-texto-2)]";
  return (
    <span aria-live="polite" className={`text-[13px] ${color}`}>
      {texto}
    </span>
  );
}
