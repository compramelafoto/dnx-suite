import type { DatosDelPanel } from "@/lib/print-batches/panel";
import type { LoteEscolar, PedidoEscolar } from "@/lib/imprimir-y-entregar/filas";

/** Las lecturas de «Imprimir y entregar». Sólo GET: esta etapa no cambia nada. */
export type Lectura = { comunes: DatosDelPanel; escolares: PedidoEscolar[]; lotesEscolares: LoteEscolar[]; recortado: boolean };
/** Qué fuente falló, para decirlo en pantalla. */
export type Falla = "eventos" | "colegio";
export type Resultado = { ok: true; datos: Lectura } | { ok: false; fallas: Falla[] };

async function pedir(url: string): Promise<{ cuerpo: unknown; recortado: boolean }> {
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return { cuerpo: await res.json(), recortado: res.headers.get("X-Recortado") === "1" };
}

export async function leerImpresiones(completo: boolean): Promise<DatosDelPanel> {
  return (await pedir(`/api/fotografo/impresiones${completo ? "?completo=1" : ""}`)).cuerpo as DatosDelPanel;
}

/** Si una fuente falla no se devuelve la otra: con la mitad de los pedidos los contadores mentirían. */
export async function leerTodo(): Promise<Resultado> {
  const [comunes, escolares, lotes] = await Promise.allSettled([
    leerImpresiones(true),
    pedir("/api/fotografo/school-orders?completo=1"),
    pedir("/api/fotografo/escolar/lotes"),
  ]);
  if (comunes.status === "rejected" || escolares.status === "rejected" || lotes.status === "rejected") {
    const fallas: Falla[] = [];
    if (comunes.status === "rejected") fallas.push("eventos");
    if (escolares.status === "rejected" || lotes.status === "rejected") fallas.push("colegio");
    return { ok: false, fallas };
  }
  return {
    ok: true,
    datos: {
      comunes: comunes.value,
      escolares: escolares.value.cuerpo as PedidoEscolar[],
      lotesEscolares: (lotes.value.cuerpo as { lotes: LoteEscolar[] }).lotes,
      recortado: Boolean(comunes.value.recortado) || escolares.value.recortado,
    },
  };
}
