"use client";

import { useEffect } from "react";

export const COOKIE_PESTANA = "fo_proyectos_pestana";

/** Guarda la última pestaña de Proyectos que usó esta persona: «Proyectos» del menú vuelve a ella. */
export function RecordarPestana({ clave }: { clave: string }) {
  useEffect(() => {
    document.cookie = `${COOKIE_PESTANA}=${encodeURIComponent(clave)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [clave]);
  return null;
}
