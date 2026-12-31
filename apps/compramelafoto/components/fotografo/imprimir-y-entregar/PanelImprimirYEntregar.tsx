"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import BarraDePasos from "@/components/fotografo/BarraDePasos";
import FiltroDeCursos from "@/components/fotografo/escolar/FiltroDeCursos";
import { comoNumeroONulo, comoTexto, useEstadoGuardado, useRefrescoAutomatico } from "@/hooks/usePanelVivo";
import { comoListaDeCursos } from "@/lib/schools/filtro-de-cursos";
import { palabrasDe } from "@/lib/busqueda/buscar-en-todo";
import { pasoInicialDelPanel } from "@/lib/print-batches/panel";
import { juntarFilas, type PasoUnico, type Previo } from "@/lib/imprimir-y-entregar/filas";
import { DIAS_VIEJO, agruparPorLote, contar, cuentaEnSuPaso, filtrar, filtrosValidos, opciones } from "@/lib/imprimir-y-entregar/filtros";
import Comparacion from "./Comparacion";
import ListaDeFilas, { Grupo, TarjetaDeLoteUnico } from "./ListaDeFilas";
import { leerTodo, type Falla, type Lectura } from "./leer";

const PASOS: ReadonlyArray<{ clave: PasoUnico; numero: number; titulo: string; ayuda: string }> = [
  { clave: "PARA_IMPRIMIR", numero: 1, titulo: "Para imprimir", ayuda: "Pagados y listos para mandar al laboratorio." },
  { clave: "EN_LABORATORIO", numero: 2, titulo: "En el laboratorio", ayuda: "Ya los mandaste: el laboratorio los está imprimiendo." },
  { clave: "LISTOS", numero: 3, titulo: "Listos para entregar", ayuda: "Ya están impresos: falta que los retiren." },
  { clave: "ENTREGADOS", numero: 4, titulo: "Entregados", ayuda: "El cliente ya los recibió." },
];
const PREVIOS: ReadonlyArray<{ clave: Previo; titulo: string; paso: string }> = [
  { clave: "POR_ELEGIR", titulo: "Falta elegir las fotos", paso: "POR_CANJEAR" },
  { clave: "PARA_REVISAR", titulo: "Diseños para revisar", paso: "REVISAR_DISENO" },
  { clave: "ESPERANDO_CAMBIOS", titulo: "Esperando cambios de la familia", paso: "CAMBIOS_PEDIDOS" },
];
const NOMBRE_DE_LA_FALLA: Record<Falla, string> = { eventos: "los pedidos de eventos", colegio: "los pedidos de colegio" };
const VACIO: Record<PasoUnico, string> = {
  PARA_IMPRIMIR: "No hay pedidos para imprimir.", EN_LABORATORIO: "No hay pedidos en el laboratorio.",
  LISTOS: "No hay pedidos listos para entregar.", ENTREGADOS: "Todavía no hay pedidos entregados.",
};
const CAMPO = "min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900";
const BOTON = "min-h-[44px] rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50";
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** «Imprimir y entregar», etapa 1: eventos y colegios juntos, sólo para mirar. */
export default function PanelImprimirYEntregar() {
  const [datos, setDatos] = useState<{ lectura: Lectura; ahora: Date } | null>(null);
  const [fallas, setFallas] = useState<Falla[]>([]);
  const [cargando, setCargando] = useState(true);
  const enCurso = useRef(false);

  const [lugar, setLugar] = useEstadoGuardado<string>("imprimir-y-entregar:lugar", "", comoTexto);
  const [albumId, setAlbumId] = useEstadoGuardado<number | null>("imprimir-y-entregar:album", null, comoNumeroONulo);
  const [cursos, setCursos] = useEstadoGuardado<string[]>("imprimir-y-entregar:cursos", [], comoListaDeCursos);
  const [busqueda, setBusqueda] = useEstadoGuardado<string>("imprimir-y-entregar:busqueda", "", comoTexto);
  const [pasoElegido, setPaso] = useEstadoGuardado<PasoUnico | null>("imprimir-y-entregar:paso", null, (v) => PASOS.find((p) => p.clave === v)?.clave ?? null);
  const [verViejos, setVerViejos] = useState(false);
  const [verPruebas, setVerPruebas] = useState(false);

  const cargar = useCallback(async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setCargando(true);
    try {
      const r = await leerTodo();
      if (r.ok) setDatos({ lectura: r.datos, ahora: new Date() });
      setFallas(r.ok ? [] : r.fallas);
    } finally {
      enCurso.current = false;
      setCargando(false);
    }
  }, []);
  useEffect(() => void cargar(), [cargar]);
  useRefrescoAutomatico(cargar, { segundos: 60 });

  const junto = useMemo(() => (datos ? juntarFilas(datos.lectura) : null), [datos]);
  const vista = useMemo(() => {
    if (!junto || !datos) return null;
    const filtros = filtrosValidos({ lugar: lugar || null, albumId, cursos, busqueda, verViejos, verPruebas }, junto.filas);
    const r = filtrar(junto.filas, filtros, datos.ahora);
    return { filtros, ...r, ...contar(r.visibles), opciones: opciones(junto.filas, filtros.lugar) };
  }, [junto, datos, lugar, albumId, cursos, busqueda, verViejos, verPruebas]);

  const aviso = fallas.length ? (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      <p className="m-0 min-w-0 flex-1">
        No pudimos {datos ? "actualizar" : "cargar"} {fallas.map((f) => NOMBRE_DE_LA_FALLA[f]).join(" ni ")}.
        {datos ? " Lo que ves es de la última vez que se pudo leer." : ""}
      </p>
      <button type="button" className={BOTON} onClick={() => void cargar()} disabled={cargando}>Probar de nuevo</button>
    </div>
  ) : null;

  if (!vista || !junto || !datos) {
    return <div className="flex flex-col gap-4"><EnPrueba />{aviso ?? <p className="m-0 text-gray-600">Cargando tus pedidos…</p>}</div>;
  }

  const { filtros, visibles, pasos, previos } = vista;
  const enDosPasos = junto.repetidos.filter((r) => !r.coincide).map((r) => `#${r.pedidoId}`);
  const enLasDos = junto.repetidos.filter((r) => r.coincide).map((r) => `#${r.pedidoId}`);
  const paso = pasoElegido ?? pasoInicialDelPanel(pasos);
  const delPaso = visibles.filter((f) => f.paso === paso);
  const barra = PASOS.map((p) => ({ ...p, cantidad: pasos[p.clave] }));
  const enColegio = vista.opciones.colegios.some((c) => c.clave === filtros.lugar);
  const buscando = palabrasDe(filtros.busqueda).length > 0;
  const hayFiltros = filtros.lugar != null || buscando;
  // Sólo «de este colegio» cuando ése es el único filtro: con otros más, la frase sería falsa.
  const soloLugar = filtros.lugar != null && !buscando && filtros.albumId == null && filtros.cursos.length === 0;
  const filtrando = !hayFiltros ? null : soloLugar ? (enColegio ? "son de este colegio" : "son de este evento") : "coinciden con lo que buscás";
  const cual = `${paso}|${filtros.lugar}|${filtros.albumId}|${filtros.cursos.join()}|${filtros.busqueda}`;

  function elegirLugar(v: string) {
    setLugar(v);
    setAlbumId(null);
    setCursos([]);
  }

  return (
    <div className="flex flex-col gap-5">
      <EnPrueba />
      {aviso}

      <div className="relative grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <label className="block min-w-0 text-xs text-gray-600">
          <span className="mb-1 block">Buscar</span>
          <input type="search" className={CAMPO} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre, pedido, correo o lote" />
        </label>
        <label className="block min-w-0 text-xs text-gray-600">
          <span className="mb-1 block">Colegio o evento</span>
          <select className={CAMPO} value={filtros.lugar ?? ""} onChange={(e) => elegirLugar(e.target.value)}>
            <option value="">Todos</option>
            {vista.opciones.colegios.length ? (
              <optgroup label="Colegios">{vista.opciones.colegios.map((l) => <option key={l.clave} value={l.clave}>{l.nombre}</option>)}</optgroup>
            ) : null}
            {vista.opciones.eventos.length ? (
              <optgroup label="Eventos">{vista.opciones.eventos.map((l) => <option key={l.clave} value={l.clave}>{l.nombre}</option>)}</optgroup>
            ) : null}
          </select>
        </label>
        {enColegio && vista.opciones.cursos.length ? (
          <div className="min-w-0 [&_#filtro-curso]:min-h-[44px] [&_#filtro-curso]:w-full [&_#filtro-curso]:max-w-none [&_label]:min-h-[44px]">
            <FiltroDeCursos cursos={vista.opciones.cursos} elegidos={filtros.cursos} onCambiar={setCursos} />
          </div>
        ) : null}
        {enColegio && vista.opciones.albumes.length > 1 ? (
          <label className="block min-w-0 text-xs text-gray-600">
            <span className="mb-1 block">Álbum</span>
            <select className={CAMPO} value={filtros.albumId ?? ""} onChange={(e) => setAlbumId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Todos</option>
              {vista.opciones.albumes.map((a) => <option key={a.id} value={a.id}>{a.titulo}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      {datos.lectura.recortado ? (
        <p role="status" className="m-0 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Tenés más pedidos de los que podemos mostrar acá. Elegí los más viejos desde las pantallas actuales.
        </p>
      ) : null}

      {enDosPasos.length ? (
        <p role="alert" className="m-0 break-words rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          «Impresiones» y «Pedidos escolares» no coinciden en qué paso {enDosPasos.length === 1 ? "está el pedido" : "están los pedidos"} {enDosPasos.join(", ")}. Revisalo antes de mandarlo a imprimir, para no imprimirlo dos veces.
        </p>
      ) : null}
      {enLasDos.length ? (
        <p role="status" className="m-0 break-words rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          {enLasDos.length === 1 ? "Este pedido está" : "Estos pedidos están"} en «Impresiones» y también en «Pedidos escolares»: {enLasDos.join(", ")}. Acá se {enLasDos.length === 1 ? "cuenta" : "cuentan"} una sola vez.
        </p>
      ) : null}

      {PREVIOS.some((p) => previos[p.clave] > 0) ? (
        <section className="rounded-xl bg-blue-50 p-4">
          <h2 className="m-0 mb-2 text-sm font-bold text-gray-900">Antes de imprimir</h2>
          <div className="flex flex-wrap gap-2">
            {PREVIOS.filter((p) => previos[p.clave] > 0).map((p) => (
              <Link key={p.clave} href={`/fotografo/escuelas/pedidos?paso=${p.paso}`} className="inline-flex min-h-[44px] items-center rounded-full border border-blue-300 bg-white px-4 text-sm font-semibold text-blue-900 hover:bg-blue-100">
                {p.titulo}: {previos[p.clave]}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="hidden md:block">
        <BarraDePasos pasos={barra} activo={paso} onElegir={setPaso} anchoMinimo={640} />
      </div>
      <nav aria-label="Pasos del pedido" className="grid grid-cols-2 gap-2 md:hidden">
        {barra.map((p) => (
          <button
            key={p.clave} type="button" onClick={() => setPaso(p.clave)} aria-current={paso === p.clave ? "step" : undefined}
            className={`flex min-h-[64px] items-center gap-2 rounded-xl px-3 text-left ${paso === p.clave ? "bg-[#a9622a] text-white" : "bg-[#f7ebdf] text-[#50301a]"}`}
          >
            <span className="text-2xl font-bold tabular-nums">{p.cantidad}</span>
            <span className="min-w-0 text-sm font-semibold leading-tight">{p.titulo}</span>
          </button>
        ))}
      </nav>

      {paso === "PARA_IMPRIMIR" && (vista.viejosOcultos > 0 || verViejos) ? (
        <Oculto
          texto={verViejos ? `Estás viendo también los de más de ${DIAS_VIEJO} días.` : `Hay ${plural(vista.viejosOcultos, "pedido", "pedidos")} de más de ${DIAS_VIEJO} días sin mandar.`}
          abierto={verViejos} onCambiar={setVerViejos}
        />
      ) : null}

      <div key={cual} className="flex flex-col gap-6">
        {delPaso.length === 0 ? (
          <p className="m-0 rounded-xl border border-dashed border-gray-300 p-8 text-center text-gray-600">
            {hayFiltros ? "No hay pedidos en este paso con lo que elegiste arriba." : VACIO[paso]}
          </p>
        ) : null}

        {paso === "PARA_IMPRIMIR" ? (
          <>
            <Tarjetas grupos={agruparPorLote(paso, visibles, junto.filas).filter((g) => g.lote)} filtrando={filtrando} />
            <Lista titulo="Para mandar al laboratorio" filas={delPaso.filter((f) => !f.lote && cuentaEnSuPaso(f))} />
            <Lista titulo="Se manda aparte" nota="El sistema no tiene archivos para mandar de estos pedidos." filas={delPaso.filter((f) => !f.lote && f.aparte)} apagadas />
            <Lista titulo="No se pueden imprimir" filas={delPaso.filter((f) => !f.lote && f.motivo != null)} apagadas />
          </>
        ) : null}
        {paso === "EN_LABORATORIO" ? <Tarjetas grupos={agruparPorLote(paso, visibles, junto.filas)} filtrando={filtrando} /> : null}
        {paso === "LISTOS" ? (
          <>
            <Lista titulo="Falta avisarles" filas={delPaso.filter((f) => !f.avisado)} />
            <Lista titulo="Ya avisados" filas={delPaso.filter((f) => f.avisado)} />
          </>
        ) : null}
        {paso === "ENTREGADOS" && delPaso.length ? <ListaDeFilas filas={delPaso} /> : null}
      </div>

      {vista.pruebasOcultas > 0 || verPruebas ? (
        <Oculto
          texto={verPruebas ? "Estás viendo también los pedidos de prueba." : `Hay ${plural(vista.pruebasOcultas, "pedido de prueba", "pedidos de prueba")}.`}
          abierto={verPruebas} onCambiar={setVerPruebas}
        />
      ) : null}

      <Comparacion />
    </div>
  );
}

function EnPrueba() {
  const enlace = "font-semibold underline";
  return (
    <p className="m-0 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      Estás probando la pantalla nueva: por ahora es sólo para mirar. Para mandar o entregar usá{" "}
      <Link href="/fotografo/impresiones" className={enlace}>«Impresiones»</Link> o{" "}
      <Link href="/fotografo/escuelas/pedidos" className={enlace}>«Pedidos escolares»</Link>.
    </p>
  );
}

function Lista({ titulo, nota, filas, apagadas }: { titulo: string; nota?: string; filas: Parameters<typeof ListaDeFilas>[0]["filas"]; apagadas?: boolean }) {
  if (!filas.length) return null;
  return <Grupo titulo={titulo} nota={nota} cantidad={filas.length}><ListaDeFilas filas={filas} apagadas={apagadas} /></Grupo>;
}

function Tarjetas({ grupos, filtrando }: { grupos: ReturnType<typeof agruparPorLote>; filtrando: string | null }) {
  if (!grupos.length) return null;
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      {grupos.map((g) => <TarjetaDeLoteUnico key={g.lote?.clave ?? "sin-lote"} grupo={g} filtrando={filtrando} />)}
    </div>
  );
}

function Oculto({ texto, abierto, onCambiar }: { texto: string; abierto: boolean; onCambiar: (v: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700">
      <span>{texto}</span>
      <button type="button" className={BOTON} onClick={() => onCambiar(!abierto)}>{abierto ? "Ocultar" : "Ver"}</button>
    </div>
  );
}
