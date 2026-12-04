"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import {
  borrarSeccionAction, confirmarMusicaAction, crearSeccionAction, editarSeccionAction, establecerPortadaAction, guardarPresentacionGaleriaAction,
  ordenarSeccionesAction, pedirSubidaMusicaAction, pedirSubidaPortadaAction, quitarMusicaAction, quitarPortadaSubidaAction, vistasPorIdsAction,
} from "@/app/actions/galerias";
import { MAX_BYTES_MUSICA, TAMANO_MAXIMO_ORIGINAL, esTipoFotoPermitido } from "@/lib/galerias/constantes";
import {
  ESTILOS_GRILLA, ESTILOS_PORTADA, ETIQUETA_GRILLA, ETIQUETA_PORTADA, MAX_NOMBRE_SECCION, MAX_TEXTO_SECCION, posicionDeFoco,
  type EstiloGrilla, type EstiloPortada,
} from "@/lib/galerias/presentacion";
import type { SeccionGaleria } from "@/lib/galerias/secciones";

/*
 * Pestaña «Diseño» de la ficha de una galería: cómo la ve el cliente al abrir su enlace.
 *   1. Portada (4 estilos) y 2. Grilla (3 estilos): se eligen con una tarjeta y se guardan con «GUARDAR».
 *   3. Foto de portada: elegir una foto de la galería o subir otra (se guarda al instante); un toque sobre la foto
 *      marca el punto de foco (se guarda con «GUARDAR»). Al lado, la vista previa en computadora y en celular.
 *   4. Secciones: agregar, renombrar, borrar y ordenar (al instante).
 *   5. Música de la presentación: un MP3 (al instante).
 * El servidor vuelve a decidir el permiso en cada acción; acá sólo se apagan los controles.
 */

type Foco = { x: number; y: number };
type Mensaje = { tipo: "error" | "ok"; texto: string } | null;

export type PropsPestanaDiseno = {
  galeriaId: string;
  inicial: {
    coverStyle: EstiloPortada;
    gridStyle: EstiloGrilla;
    foco: Foco | null;
    /** Imagen firmada de la portada actual (la subida, la foto elegida o la primera); null = sin imagen. */
    portadaUrl: string | null;
    /** Nombre a mostrar de la música cargada; null = sin música. */
    musicaNombre: string | null;
    /** La portada actual es una imagen subida aparte (se puede quitar). */
    portadaSubida?: boolean;
    /** La foto de la galería elegida como portada, si hay. */
    portadaFotoId?: string | null;
    /** Enlace firmado para escuchar la música cargada. */
    musicaUrl?: string | null;
  };
  /** Las fotos LISTAS de la galería (sin videos), en su orden, con su miniatura firmada. */
  fotos: { id: string; thumbUrl: string | null }[];
  secciones: SeccionGaleria[];
  puedeGestionar: boolean;
  /** Nombre de la galería, para que la vista previa se parezca a lo que verá el cliente. */
  titulo?: string;
};

const ERROR_CONEXION = "No pudimos conectar con el servidor. Probá de nuevo.";
const TANDA_FOTOS = 60;

const DESCRIPCION_PORTADA: Record<EstiloPortada, string> = {
  TAPA: "La foto ocupa toda la pantalla y el título va encima.",
  PARTIDA: "La foto a un lado y el título al otro.",
  MARCO: "La foto enmarcada al centro, como en un libro.",
  NOCHE: "Fondo oscuro con la foto atenuada.",
};
const DESCRIPCION_GRILLA: Record<EstiloGrilla, string> = {
  CUADRADA: "Todas las fotos del mismo tamaño, en cuadrados.",
  JUSTIFICADA: "Filas parejas que respetan la forma de cada foto.",
  RELATO: "Fotos grandes, una tras otra, con el texto de cada sección.",
};

/** PUT directo al almacenamiento con el enlace firmado, informando el progreso (mismo patrón que `uploader-fotos`). */
function putConProgreso(url: string, archivo: File, tipo: string, alAvanzar: (porcentaje: number) => void): Promise<boolean> {
  return new Promise((resolver) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    // Tiene que ser el mismo tipo que se declaró al pedir el permiso: es parte de la firma.
    xhr.setRequestHeader("content-type", tipo);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) alAvanzar(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolver(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolver(false);
    xhr.onabort = () => resolver(false);
    xhr.send(archivo);
  });
}

const mismoFoco = (a: Foco | null, b: Foco | null) => (a === null || b === null ? a === b : Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4);
const recortar = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1000) / 1000));

// --- Piezas chicas ------------------------------------------------------------------------------------------

function Aviso({ mensaje }: { mensaje: Mensaje }) {
  return (
    <div aria-live="polite">
      {mensaje ? (
        <p role={mensaje.tipo === "error" ? "alert" : "status"} className={`text-sm ${mensaje.tipo === "error" ? "text-[var(--fo-danger)]" : "text-[var(--fo-success)]"}`}>
          {mensaje.texto}
        </p>
      ) : null}
    </div>
  );
}

function Bloque({ id, titulo, ayuda, children, extra }: { id: string; titulo: string; ayuda: ReactNode; children: ReactNode; extra?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="fo-card space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 id={id} className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
            {titulo}
          </h2>
          <p className="text-sm text-[var(--fo-muted)]">{ayuda}</p>
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

/** Rayitas grises que hacen de texto en las miniaturas. */
function Raya({ ancho, claro = false, grueso = false }: { ancho: string; claro?: boolean; grueso?: boolean }) {
  return <span className={`block ${grueso ? "h-[3px]" : "h-[2px]"} ${claro ? "bg-white/85" : "bg-[#1a1a1a]/70"}`} style={{ width: ancho }} aria-hidden="true" />;
}

function ImagenPrevia({ url, foco, className = "" }: { url: string | null; foco: string; className?: string }) {
  if (!url) return <div className={`h-full w-full bg-[#888] ${className}`} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" draggable={false} style={{ objectPosition: foco }} className={`h-full w-full object-cover ${className}`} />;
}

/**
 * Maqueta chica de una portada, para las tarjetas de estilo y las vistas previas. No copia el componente público:
 * sólo la disposición (dónde va la foto y dónde el título) y el recorte con el punto de foco.
 */
function MiniPortada({ estilo, url, foco, celular = false, titulo }: { estilo: EstiloPortada; url: string | null; foco: string; celular?: boolean; titulo?: string }) {
  const textoTitulo = titulo ? (
    <span className={`line-clamp-2 font-serif leading-tight ${celular ? "text-[9px]" : "text-[11px]"}`}>{titulo}</span>
  ) : (
    <Raya ancho="60%" grueso claro={estilo === "TAPA" || estilo === "NOCHE"} />
  );
  if (estilo === "PARTIDA") {
    return (
      <div className={`flex h-full w-full bg-white text-[#1a1a1a] ${celular ? "flex-col" : "flex-row"}`}>
        <div className={celular ? "h-[58%] w-full overflow-hidden" : "h-full w-[54%] overflow-hidden"}>
          <ImagenPrevia url={url} foco={foco} />
        </div>
        <div className="flex flex-1 flex-col justify-center gap-1.5 p-2">
          <Raya ancho="40%" />
          <span className="italic">{textoTitulo}</span>
          <span className="mt-1 block h-2 w-8 bg-[#1a1a1a]" aria-hidden="true" />
        </div>
      </div>
    );
  }
  if (estilo === "MARCO") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-white p-2 text-center text-[#1a1a1a]">
        <div className={`aspect-[4/3] overflow-hidden ${celular ? "w-[88%]" : "w-[52%]"}`}>
          <ImagenPrevia url={url} foco={foco} />
        </div>
        {textoTitulo}
        <span className="block h-2 w-8 border border-[#1a1a1a]" aria-hidden="true" />
      </div>
    );
  }
  if (estilo === "NOCHE") {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#111] text-white">
        <ImagenPrevia url={url} foco={foco} className="absolute inset-0 opacity-[0.55]" />
        <div className="absolute inset-0 flex flex-col justify-end gap-1.5 p-2 text-left">
          <Raya ancho="30%" claro />
          {textoTitulo}
          <span className="block h-2 w-8 border border-white/85" aria-hidden="true" />
        </div>
      </div>
    );
  }
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#1a1a1a] text-white">
      <ImagenPrevia url={url} foco={foco} className="absolute inset-0" />
      <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(0,0,0,0.7), rgba(0,0,0,0.1) 55%, transparent)" }} aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 p-2 text-center">
        <Raya ancho="35%" claro />
        {textoTitulo}
        <span className="block h-2 w-8 border border-white/85" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Maqueta chica de cada grilla: bloques grises. */
function MiniGrilla({ estilo }: { estilo: EstiloGrilla }) {
  const gris = "bg-[#bbb]";
  if (estilo === "CUADRADA") {
    return (
      <div className="grid h-full w-full grid-cols-4 content-start gap-1 bg-white p-2" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={`aspect-square ${gris}`} />
        ))}
      </div>
    );
  }
  if (estilo === "JUSTIFICADA") {
    const filas = [[3, 2, 4], [2, 3, 2, 2], [4, 3]];
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-white p-2" aria-hidden="true">
        {filas.map((fila, i) => (
          <div key={i} className="flex h-[30%] gap-1">
            {fila.map((peso, j) => (
              <span key={j} className={gris} style={{ flexGrow: peso, flexBasis: 0 }} />
            ))}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="flex h-full w-full flex-col items-center gap-1 bg-white p-2" aria-hidden="true">
      <span className={`h-[46%] w-[80%] ${gris}`} />
      <Raya ancho="40%" />
      <span className="block h-[2px] w-[55%] bg-[#1a1a1a]/30" />
      <div className="flex h-[30%] w-[80%] gap-1">
        <span className={`flex-1 ${gris}`} />
        <span className={`flex-1 ${gris}`} />
      </div>
    </div>
  );
}

function TarjetaEleccion({ elegida, nombre, descripcion, onElegir, deshabilitada, children }: { elegida: boolean; nombre: string; descripcion: string; onElegir: () => void; deshabilitada: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={elegida}
      disabled={deshabilitada}
      onClick={onElegir}
      className={`group flex flex-col overflow-hidden rounded-lg border text-left transition ${
        elegida ? "border-[#1a1a1a] ring-2 ring-[#1a1a1a]" : "border-[var(--fo-border)] hover:border-[var(--fo-muted)]"
      } disabled:cursor-not-allowed disabled:opacity-70`}
    >
      <span className="block aspect-[16/10] w-full overflow-hidden border-b border-[var(--fo-border)]">{children}</span>
      <span className="flex items-start justify-between gap-2 p-2">
        <span className="space-y-0.5">
          <span className="block text-sm font-medium text-[var(--fo-text)]">{nombre}</span>
          <span className="block text-xs text-[var(--fo-muted)]">{descripcion}</span>
        </span>
        {elegida ? (
          <span className="shrink-0 text-xs font-medium text-[#2e7d4f]" aria-hidden="true">
            ✓
          </span>
        ) : null}
      </span>
    </button>
  );
}

// --- Pestaña ------------------------------------------------------------------------------------------------

export function PestanaDiseno({ galeriaId, inicial, fotos, secciones: seccionesIniciales, puedeGestionar, titulo }: PropsPestanaDiseno) {
  const bloqueado = !puedeGestionar;

  // Portada, grilla y foco: se guardan juntos con «GUARDAR».
  const [estilo, setEstilo] = useState<EstiloPortada>(inicial.coverStyle);
  const [grilla, setGrilla] = useState<EstiloGrilla>(inicial.gridStyle);
  const [foco, setFoco] = useState<Foco | null>(inicial.foco);
  const [guardado, setGuardado] = useState({ estilo: inicial.coverStyle, grilla: inicial.gridStyle, foco: inicial.foco });
  const [guardando, setGuardando] = useState(false);
  const [msjGuardar, setMsjGuardar] = useState<Mensaje>(null);
  const sinGuardar = estilo !== guardado.estilo || grilla !== guardado.grilla || !mismoFoco(foco, guardado.foco);

  // Foto de portada: se guarda al instante.
  const [portadaUrl, setPortadaUrl] = useState<string | null>(inicial.portadaUrl);
  const [portadaSubida, setPortadaSubida] = useState(!!inicial.portadaSubida);
  const [portadaFotoId, setPortadaFotoId] = useState<string | null>(inicial.portadaFotoId ?? null);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [fotosVisibles, setFotosVisibles] = useState(TANDA_FOTOS);
  const [progresoPortada, setProgresoPortada] = useState<number | null>(null);
  const [ocupadaPortada, setOcupadaPortada] = useState(false);
  const [msjPortada, setMsjPortada] = useState<Mensaje>(null);
  const entradaPortada = useRef<HTMLInputElement>(null);

  // Secciones y música: al instante.
  const [secciones, setSecciones] = useState<SeccionGaleria[]>(seccionesIniciales);
  const [msjSecciones, setMsjSecciones] = useState<Mensaje>(null);
  const [ocupadaSecciones, setOcupadaSecciones] = useState(false);
  const [nueva, setNueva] = useState({ nombre: "", texto: "" });
  const [editando, setEditando] = useState<{ id: string; nombre: string; texto: string } | null>(null);

  const [musicaNombre, setMusicaNombre] = useState<string | null>(inicial.musicaNombre);
  const [musicaUrl, setMusicaUrl] = useState<string | null>(inicial.musicaUrl ?? null);
  const [progresoMusica, setProgresoMusica] = useState<number | null>(null);
  const [ocupadaMusica, setOcupadaMusica] = useState(false);
  const [msjMusica, setMsjMusica] = useState<Mensaje>(null);
  const entradaMusica = useRef<HTMLInputElement>(null);

  // Las vistas previas locales (`blob:`) se liberan al salir.
  const blobs = useRef<string[]>([]);
  useEffect(() => () => blobs.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const urlLocal = (archivo: File) => {
    const u = URL.createObjectURL(archivo);
    blobs.current.push(u);
    return u;
  };

  // Aviso del navegador si se sale con cambios sin guardar.
  useEffect(() => {
    if (!sinGuardar) return;
    const alSalir = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [sinGuardar]);

  // Un cambio nuevo borra el «Listo» del guardado anterior.
  useEffect(() => {
    if (sinGuardar) setMsjGuardar((m) => (m?.tipo === "ok" ? null : m));
  }, [sinGuardar]);

  const posicion = posicionDeFoco(foco);

  // --- Guardar portada, grilla y foco ---
  async function guardar() {
    if (bloqueado || guardando) return;
    setGuardando(true);
    setMsjGuardar(null);
    const r = await guardarPresentacionGaleriaAction(galeriaId, { coverStyle: estilo, gridStyle: grilla, foco }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setGuardando(false);
    if (!r.ok) return setMsjGuardar({ tipo: "error", texto: r.error });
    setGuardado({ estilo, grilla, foco });
    setMsjGuardar({ tipo: "ok", texto: "Listo: el cliente ya ve el diseño nuevo." });
  }

  // --- Foto de portada ---
  async function elegirFoto(foto: { id: string; thumbUrl: string | null }) {
    if (bloqueado || ocupadaPortada) return;
    setOcupadaPortada(true);
    setMsjPortada(null);
    const r = await establecerPortadaAction(galeriaId, foto.id).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    if (!r.ok) {
      setOcupadaPortada(false);
      return setMsjPortada({ tipo: "error", texto: r.error });
    }
    setPortadaFotoId(foto.id);
    setPortadaSubida(false);
    setPortadaUrl(foto.thumbUrl);
    setSelectorAbierto(false);
    setFoco(null);
    setMsjPortada({ tipo: "ok", texto: "Portada cambiada. Tocá la foto para marcar lo importante y después «GUARDAR»." });
    // La miniatura sirve para empezar; se cambia por la vista grande para ver bien el recorte.
    const v = await vistasPorIdsAction(galeriaId, [foto.id]).catch(() => null);
    if (v && v.ok && v.vistas[foto.id]) setPortadaUrl(v.vistas[foto.id]!);
    setOcupadaPortada(false);
  }

  async function subirPortada(archivo: File) {
    if (bloqueado || ocupadaPortada) return;
    setMsjPortada(null);
    if (!esTipoFotoPermitido(archivo.type)) return setMsjPortada({ tipo: "error", texto: "La portada tiene que ser una foto JPG o PNG." });
    if (archivo.size <= 0 || archivo.size > TAMANO_MAXIMO_ORIGINAL) return setMsjPortada({ tipo: "error", texto: "La portada puede pesar hasta 50 MB." });
    setOcupadaPortada(true);
    setProgresoPortada(0);
    try {
      const pedido = await pedirSubidaPortadaAction(galeriaId, { tipo: archivo.type, tamano: archivo.size }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
      if (!pedido.ok) return setMsjPortada({ tipo: "error", texto: pedido.error });
      const subio = await putConProgreso(pedido.url, archivo, archivo.type, setProgresoPortada);
      if (!subio) return setMsjPortada({ tipo: "error", texto: "No se pudo subir la imagen. Revisá la conexión y probá de nuevo." });
      setProgresoPortada(100);
      const res = await fetch(`/api/galerias/${encodeURIComponent(galeriaId)}/portada/confirmar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clave: pedido.clave }),
      }).catch(() => null);
      const cuerpo = res ? ((await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null) : null;
      if (!res || !res.ok || !cuerpo?.ok) return setMsjPortada({ tipo: "error", texto: cuerpo?.error ?? ERROR_CONEXION });
      setPortadaUrl(urlLocal(archivo));
      setPortadaSubida(true);
      setPortadaFotoId(null);
      setSelectorAbierto(false);
      setFoco(null);
      setMsjPortada({ tipo: "ok", texto: "Portada subida. Tocá la foto para marcar lo importante y después «GUARDAR»." });
    } finally {
      setOcupadaPortada(false);
      setProgresoPortada(null);
    }
  }

  async function quitarSubida() {
    if (bloqueado || ocupadaPortada) return;
    if (!window.confirm("¿Quitar la portada subida? La galería vuelve a usar una de sus fotos.")) return;
    setOcupadaPortada(true);
    setMsjPortada(null);
    const r = await quitarPortadaSubidaAction(galeriaId).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaPortada(false);
    if (!r.ok) return setMsjPortada({ tipo: "error", texto: r.error });
    setPortadaSubida(false);
    const respaldo = fotos.find((f) => f.id === portadaFotoId) ?? fotos[0] ?? null;
    setPortadaUrl(respaldo?.thumbUrl ?? null);
    setFoco(null);
    setMsjPortada({ tipo: "ok", texto: "Quitamos la portada subida." });
  }

  function marcarFoco(e: MouseEvent<HTMLImageElement>) {
    if (bloqueado) return;
    const caja = e.currentTarget.getBoundingClientRect();
    if (caja.width <= 0 || caja.height <= 0) return;
    setFoco({ x: recortar((e.clientX - caja.left) / caja.width), y: recortar((e.clientY - caja.top) / caja.height) });
  }

  function focoConTeclado(e: KeyboardEvent<HTMLDivElement>) {
    if (bloqueado) return;
    const paso = e.shiftKey ? 0.1 : 0.02;
    const actual = foco ?? { x: 0.5, y: 0.5 };
    const mov: Record<string, [number, number]> = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] };
    const d = mov[e.key];
    if (!d) return;
    e.preventDefault();
    setFoco({ x: recortar(actual.x + d[0]), y: recortar(actual.y + d[1]) });
  }

  // --- Secciones ---
  async function agregarSeccion(e: React.FormEvent) {
    e.preventDefault();
    if (bloqueado || ocupadaSecciones) return;
    const nombre = nueva.nombre.trim();
    if (!nombre) return setMsjSecciones({ tipo: "error", texto: "Escribí el nombre de la sección." });
    setOcupadaSecciones(true);
    setMsjSecciones(null);
    const r = await crearSeccionAction(galeriaId, { nombre, texto: nueva.texto }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaSecciones(false);
    if (!r.ok) return setMsjSecciones({ tipo: "error", texto: r.error });
    setSecciones((a) => [...a, r.seccion]);
    setNueva({ nombre: "", texto: "" });
    setMsjSecciones({ tipo: "ok", texto: `Agregamos «${r.seccion.nombre}».` });
  }

  async function guardarEdicion() {
    if (!editando || bloqueado || ocupadaSecciones) return;
    const nombre = editando.nombre.trim();
    if (!nombre) return setMsjSecciones({ tipo: "error", texto: "Escribí el nombre de la sección." });
    setOcupadaSecciones(true);
    setMsjSecciones(null);
    const r = await editarSeccionAction(galeriaId, editando.id, { nombre, texto: editando.texto }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaSecciones(false);
    if (!r.ok) return setMsjSecciones({ tipo: "error", texto: r.error });
    setSecciones((a) => a.map((s) => (s.id === r.seccion.id ? r.seccion : s)));
    setEditando(null);
    setMsjSecciones({ tipo: "ok", texto: "Sección guardada." });
  }

  async function borrarSeccion(s: SeccionGaleria) {
    if (bloqueado || ocupadaSecciones) return;
    if (!window.confirm(`¿Borrar la sección «${s.nombre}»? Las fotos no se borran: quedan sin sección.`)) return;
    setOcupadaSecciones(true);
    setMsjSecciones(null);
    const r = await borrarSeccionAction(galeriaId, s.id).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaSecciones(false);
    if (!r.ok) return setMsjSecciones({ tipo: "error", texto: r.error });
    setSecciones((a) => a.filter((x) => x.id !== s.id));
    if (editando?.id === s.id) setEditando(null);
    setMsjSecciones({ tipo: "ok", texto: `Borramos «${s.nombre}».` });
  }

  async function moverSeccion(indice: number, paso: -1 | 1) {
    const destino = indice + paso;
    if (bloqueado || ocupadaSecciones || destino < 0 || destino >= secciones.length) return;
    const anterior = secciones;
    const nuevaLista = [...secciones];
    const [movida] = nuevaLista.splice(indice, 1);
    nuevaLista.splice(destino, 0, movida!);
    setSecciones(nuevaLista.map((s, i) => ({ ...s, orden: i })));
    setOcupadaSecciones(true);
    setMsjSecciones(null);
    const r = await ordenarSeccionesAction(galeriaId, nuevaLista.map((s) => s.id)).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaSecciones(false);
    if (!r.ok) {
      setSecciones(anterior);
      setMsjSecciones({ tipo: "error", texto: r.error });
    }
  }

  // --- Música ---
  async function subirMusica(archivo: File) {
    if (bloqueado || ocupadaMusica) return;
    setMsjMusica(null);
    // Algunos navegadores no informan el tipo del MP3: alcanza con la extensión. El servidor vuelve a mirar el tamaño.
    const esMp3 = archivo.type === "audio/mpeg" || archivo.type === "audio/mp3" || /\.mp3$/i.test(archivo.name);
    if (!esMp3) return setMsjMusica({ tipo: "error", texto: "La música tiene que ser un MP3." });
    if (archivo.size <= 0 || archivo.size > MAX_BYTES_MUSICA) return setMsjMusica({ tipo: "error", texto: "La música puede pesar hasta 20 MB." });
    const tipo = "audio/mpeg";
    setOcupadaMusica(true);
    setProgresoMusica(0);
    try {
      const pedido = await pedirSubidaMusicaAction(galeriaId, { tipo, tamano: archivo.size }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
      if (!pedido.ok) return setMsjMusica({ tipo: "error", texto: pedido.error });
      const subio = await putConProgreso(pedido.url, archivo, tipo, setProgresoMusica);
      if (!subio) return setMsjMusica({ tipo: "error", texto: "No se pudo subir la música. Revisá la conexión y probá de nuevo." });
      const r = await confirmarMusicaAction(galeriaId, pedido.clave).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
      if (!r.ok) return setMsjMusica({ tipo: "error", texto: r.error });
      setMusicaNombre(archivo.name);
      setMusicaUrl(urlLocal(archivo));
      setMsjMusica({ tipo: "ok", texto: "Música cargada: suena en la presentación de diapositivas." });
    } finally {
      setOcupadaMusica(false);
      setProgresoMusica(null);
    }
  }

  async function quitarMusica() {
    if (bloqueado || ocupadaMusica) return;
    if (!window.confirm("¿Quitar la música de la presentación?")) return;
    setOcupadaMusica(true);
    setMsjMusica(null);
    const r = await quitarMusicaAction(galeriaId).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
    setOcupadaMusica(false);
    if (!r.ok) return setMsjMusica({ tipo: "error", texto: r.error });
    setMusicaNombre(null);
    setMusicaUrl(null);
    setMsjMusica({ tipo: "ok", texto: "Quitamos la música." });
  }

  return (
    <div className="space-y-4">
      {bloqueado ? (
        <p role="status" className="fo-card p-4 text-sm text-[var(--fo-muted)]">
          Podés mirar el diseño, pero sólo quien gestiona galerías lo puede cambiar.
        </p>
      ) : null}

      {/* 1. Portada */}
      <Bloque id="diseno-portada" titulo="Portada" ayuda="Lo primero que ve el cliente al abrir su enlace.">
        <div role="radiogroup" aria-labelledby="diseno-portada" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {ESTILOS_PORTADA.map((e) => (
            <TarjetaEleccion key={e} elegida={estilo === e} nombre={ETIQUETA_PORTADA[e]} descripcion={DESCRIPCION_PORTADA[e]} onElegir={() => setEstilo(e)} deshabilitada={bloqueado}>
              <MiniPortada estilo={e} url={portadaUrl} foco={posicion} />
            </TarjetaEleccion>
          ))}
        </div>
      </Bloque>

      {/* 2. Grilla */}
      <Bloque id="diseno-grilla" titulo="Grilla" ayuda="Cómo se acomodan las fotos debajo de la portada.">
        <div role="radiogroup" aria-labelledby="diseno-grilla" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {ESTILOS_GRILLA.map((g) => (
            <TarjetaEleccion key={g} elegida={grilla === g} nombre={ETIQUETA_GRILLA[g]} descripcion={DESCRIPCION_GRILLA[g]} onElegir={() => setGrilla(g)} deshabilitada={bloqueado}>
              <MiniGrilla estilo={g} />
            </TarjetaEleccion>
          ))}
        </div>
      </Bloque>

      {/* 3. Foto de portada */}
      <Bloque
        id="diseno-foto"
        titulo="Foto de portada"
        ayuda="Elegí una foto de la galería o subí otra (se guarda al instante). Después tocá la foto en lo más importante, por ejemplo una cara: ese punto nunca queda cortado."
      >
        <div className="flex flex-wrap gap-2">
          <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={bloqueado || ocupadaPortada || fotos.length === 0} aria-expanded={selectorAbierto} onClick={() => setSelectorAbierto((a) => !a)}>
            ELEGIR DE LA GALERÍA
          </button>
          <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={bloqueado || ocupadaPortada} onClick={() => entradaPortada.current?.click()}>
            SUBIR OTRA
          </button>
          {portadaSubida ? (
            <button type="button" className="fo-btn fo-btn-ghost text-xs text-[var(--fo-danger)]" disabled={bloqueado || ocupadaPortada} onClick={() => void quitarSubida()}>
              Quitar la portada subida
            </button>
          ) : null}
          <input
            ref={entradaPortada}
            type="file"
            accept="image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              e.target.value = "";
              if (archivo) void subirPortada(archivo);
            }}
          />
        </div>
        {fotos.length === 0 ? <p className="text-xs text-[var(--fo-muted)]">Todavía no hay fotos listas en la galería para elegir. Podés subir una imagen aparte.</p> : null}
        {progresoPortada !== null ? (
          <p role="status" className="text-sm text-[var(--fo-muted)]">
            {progresoPortada < 100 ? `Subiendo la portada… ${progresoPortada}%` : "Preparando la portada…"}
          </p>
        ) : null}
        <Aviso mensaje={msjPortada} />

        {selectorAbierto ? (
          <div className="space-y-2 rounded-lg border border-[var(--fo-border)] p-3">
            <p className="text-xs text-[var(--fo-muted)]">Tocá la foto que querés de portada.</p>
            <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-6">
              {fotos.slice(0, fotosVisibles).map((f, i) => (
                <li key={f.id}>
                  <button
                    type="button"
                    disabled={ocupadaPortada}
                    onClick={() => void elegirFoto(f)}
                    aria-label={`Usar la foto ${i + 1} como portada`}
                    aria-pressed={!portadaSubida && portadaFotoId === f.id}
                    className={`block aspect-square w-full overflow-hidden rounded border ${!portadaSubida && portadaFotoId === f.id ? "border-[#1a1a1a] ring-2 ring-[#1a1a1a]" : "border-[var(--fo-border)] hover:border-[var(--fo-muted)]"}`}
                  >
                    {f.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.thumbUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <span className="block h-full w-full bg-[var(--fo-surface-hover)]" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {fotos.length > fotosVisibles ? (
              <button type="button" className="fo-btn fo-btn-secondary text-xs" onClick={() => setFotosVisibles((v) => v + TANDA_FOTOS)}>
                Mostrar {Math.min(TANDA_FOTOS, fotos.length - fotosVisibles)} más
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <p className="fo-label">Punto de foco</p>
            {portadaUrl ? (
              <div className="flex justify-center rounded-lg bg-[var(--fo-surface-muted)] p-2">
                <div
                  className="relative inline-block max-w-full outline-none focus-visible:ring-2 focus-visible:ring-[#1a1a1a]"
                  tabIndex={bloqueado ? -1 : 0}
                  role="group"
                  aria-label="Foto de portada: tocá o usá las flechas para mover el punto de foco"
                  onKeyDown={focoConTeclado}
                >
                  {/* La imagen se dibuja entera y a su proporción: así el toque cae en el mismo lugar de la foto real. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={portadaUrl} alt="Foto de portada" draggable={false} onClick={marcarFoco} className={`block max-h-[22rem] max-w-full select-none ${bloqueado ? "" : "cursor-crosshair"}`} />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_6px_rgba(0,0,0,0.5)]"
                    style={{ left: `${(foco?.x ?? 0.5) * 100}%`, top: `${(foco?.y ?? 0.5) * 100}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="rounded-lg bg-[var(--fo-surface-muted)] p-6 text-center text-sm text-[var(--fo-muted)]">Sin foto de portada: el cliente ve una portada sólo con el título.</p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fo-muted)]">
              <span>{foco ? "Punto marcado." : "Sin marcar: se usa el centro de la foto."}</span>
              {foco && !bloqueado ? (
                <button type="button" className="fo-btn fo-btn-ghost px-2 py-0.5 text-xs" onClick={() => setFoco(null)}>
                  Volver al centro
                </button>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <p className="fo-label">Así se ve · {ETIQUETA_PORTADA[estilo]}</p>
            <div className="flex items-end gap-3">
              <figure className="min-w-0 flex-1 space-y-1">
                <div className="aspect-[16/10] w-full overflow-hidden rounded border border-[var(--fo-border)]">
                  <MiniPortada estilo={estilo} url={portadaUrl} foco={posicion} titulo={titulo} />
                </div>
                <figcaption className="text-center text-xs text-[var(--fo-muted)]">Computadora</figcaption>
              </figure>
              <figure className="w-[26%] max-w-[7rem] shrink-0 space-y-1">
                <div className="aspect-[9/19.5] w-full overflow-hidden rounded-md border border-[var(--fo-border)]">
                  <MiniPortada estilo={estilo} url={portadaUrl} foco={posicion} titulo={titulo} celular />
                </div>
                <figcaption className="text-center text-xs text-[var(--fo-muted)]">Celular</figcaption>
              </figure>
            </div>
          </div>
        </div>
      </Bloque>

      {/* 4. Secciones */}
      <Bloque
        id="diseno-secciones"
        titulo="Secciones"
        ayuda={
          <>
            Separan la galería en partes, por ejemplo «Ceremonia» y «Fiesta». Se guardan al instante. Para poner fotos en una sección, andá a{" "}
            <Link href={`/galerias/${encodeURIComponent(galeriaId)}?tab=fotos`} className="underline">
              Fotos
            </Link>
            , marcalas y elegí la sección.
          </>
        }
      >
        {secciones.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Todavía no hay secciones: el cliente ve todas las fotos juntas.</p>
        ) : (
          <ol className="divide-y divide-[var(--fo-border)] rounded-lg border border-[var(--fo-border)]">
            {secciones.map((s, i) =>
              editando?.id === s.id ? (
                <li key={s.id} className="space-y-2 p-3">
                  <div className="fo-field-stack">
                    <label className="fo-label" htmlFor={`sec-nombre-${s.id}`}>Nombre</label>
                    <input id={`sec-nombre-${s.id}`} className="fo-input" maxLength={MAX_NOMBRE_SECCION} value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
                  </div>
                  <div className="fo-field-stack">
                    <label className="fo-label" htmlFor={`sec-texto-${s.id}`}>Texto (opcional)</label>
                    <textarea id={`sec-texto-${s.id}`} className="fo-input min-h-20" maxLength={MAX_TEXTO_SECCION} value={editando.texto} onChange={(e) => setEditando({ ...editando, texto: e.target.value })} />
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="fo-btn fo-btn-primary text-xs" disabled={ocupadaSecciones} onClick={() => void guardarEdicion()}>
                      Guardar sección
                    </button>
                    <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={ocupadaSecciones} onClick={() => setEditando(null)}>
                      Cancelar
                    </button>
                  </div>
                </li>
              ) : (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      <span className="mr-2 text-xs text-[var(--fo-muted)]">{i + 1}.</span>
                      {s.nombre}
                    </p>
                    {s.texto ? <p className="line-clamp-2 whitespace-pre-line text-xs text-[var(--fo-muted)]">{s.texto}</p> : null}
                  </div>
                  {!bloqueado ? (
                    <div className="flex shrink-0 flex-wrap gap-1">
                      <button type="button" className="fo-btn fo-btn-secondary px-2 py-0.5 text-xs" disabled={ocupadaSecciones || i === 0} aria-label={`Subir «${s.nombre}»`} onClick={() => void moverSeccion(i, -1)}>
                        ↑
                      </button>
                      <button type="button" className="fo-btn fo-btn-secondary px-2 py-0.5 text-xs" disabled={ocupadaSecciones || i === secciones.length - 1} aria-label={`Bajar «${s.nombre}»`} onClick={() => void moverSeccion(i, 1)}>
                        ↓
                      </button>
                      <button type="button" className="fo-btn fo-btn-secondary px-2 py-0.5 text-xs" disabled={ocupadaSecciones} onClick={() => setEditando({ id: s.id, nombre: s.nombre, texto: s.texto ?? "" })}>
                        Renombrar
                      </button>
                      <button type="button" className="fo-btn fo-btn-secondary px-2 py-0.5 text-xs text-[var(--fo-danger)]" disabled={ocupadaSecciones} onClick={() => void borrarSeccion(s)}>
                        Borrar
                      </button>
                    </div>
                  ) : null}
                </li>
              ),
            )}
          </ol>
        )}

        {!bloqueado ? (
          <form onSubmit={agregarSeccion} className="space-y-2 rounded-lg border border-dashed border-[var(--fo-border)] p-3" aria-label="Agregar una sección">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
              <div className="fo-field-stack">
                <label className="fo-label" htmlFor="sec-nueva-nombre">Nombre de la sección nueva</label>
                <input id="sec-nueva-nombre" className="fo-input" placeholder="Por ejemplo: Ceremonia" maxLength={MAX_NOMBRE_SECCION} value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
              </div>
              <div className="fo-field-stack">
                <label className="fo-label" htmlFor="sec-nueva-texto">Texto (opcional)</label>
                <input id="sec-nueva-texto" className="fo-input" placeholder="Unas palabras que aparecen arriba de esas fotos" maxLength={MAX_TEXTO_SECCION} value={nueva.texto} onChange={(e) => setNueva({ ...nueva, texto: e.target.value })} />
              </div>
            </div>
            <button type="submit" className="fo-btn fo-btn-secondary text-xs" disabled={ocupadaSecciones}>
              Agregar sección
            </button>
          </form>
        ) : null}
        <Aviso mensaje={msjSecciones} />
      </Bloque>

      {/* 5. Música */}
      <Bloque id="diseno-musica" titulo="Música" ayuda="Suena cuando el cliente mira la presentación de diapositivas. Un MP3 de hasta 20 MB; se guarda al instante.">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={bloqueado || ocupadaMusica} onClick={() => entradaMusica.current?.click()}>
            {musicaNombre ? "CAMBIAR MP3" : "SUBIR MP3"}
          </button>
          <input
            ref={entradaMusica}
            type="file"
            accept="audio/mpeg,.mp3"
            className="hidden"
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              e.target.value = "";
              if (archivo) void subirMusica(archivo);
            }}
          />
          {musicaNombre ? (
            <span className="flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate" title={musicaNombre}>
                ♪ {musicaNombre}
              </span>
              {!bloqueado ? (
                <button type="button" className="fo-btn fo-btn-ghost px-2 py-0.5 text-xs text-[var(--fo-danger)]" disabled={ocupadaMusica} onClick={() => void quitarMusica()}>
                  Quitar
                </button>
              ) : null}
            </span>
          ) : (
            <span className="text-sm text-[var(--fo-muted)]">Sin música: la presentación pasa en silencio.</span>
          )}
        </div>
        {musicaUrl ? <audio controls preload="none" src={musicaUrl} className="w-full max-w-md" /> : null}
        {progresoMusica !== null ? (
          <p role="status" className="text-sm text-[var(--fo-muted)]">
            Subiendo la música… {progresoMusica}%
          </p>
        ) : null}
        <Aviso mensaje={msjMusica} />
      </Bloque>

      {/* 6. Guardar (portada, grilla y foco) */}
      {!bloqueado ? (
        <div className="fo-card sticky bottom-2 z-10 flex flex-wrap items-center gap-3 p-3 shadow-md">
          <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={guardando || !sinGuardar} onClick={() => void guardar()}>
            {guardando ? "GUARDANDO…" : "GUARDAR"}
          </button>
          {sinGuardar ? (
            <p className="text-sm text-[var(--fo-text)]">Tenés cambios en la portada, la grilla o el punto de foco sin guardar.</p>
          ) : msjGuardar ? null : (
            <p className="text-sm text-[var(--fo-muted)]">Todo guardado.</p>
          )}
          <Aviso mensaje={msjGuardar} />
        </div>
      ) : null}
    </div>
  );
}
