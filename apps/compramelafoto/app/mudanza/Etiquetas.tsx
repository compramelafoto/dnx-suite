"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { colorAmbiente, nombreAmbiente, type MudanzaConfig, type MudanzaItem } from "@/lib/mudanza/packs";

type Formato = "A4" | "T58" | "T80";

const FORMATOS: { id: Formato; titulo: string; ayuda: string }[] = [
  { id: "A4", titulo: "Hoja A4", ayuda: "4 por hoja, a color. Recortás y pegás." },
  { id: "T58", titulo: "Ticketera 58 mm", ayuda: "La chica, la más común." },
  { id: "T80", titulo: "Ticketera 80 mm", ayuda: "La ancha." },
];

/** Ancho en puntos de la ticketera (203 ppp): 58 mm → 384, 80 mm → 576. */
const ANCHO_TICKET: Record<Exclude<Formato, "A4">, number> = { T58: 384, T80: 576 };

function urlDeCaja(codigo: string): string {
  return `${window.location.origin}/mudanza?c=${encodeURIComponent(codigo)}`;
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = mal;
    img.src = src;
  });
}

/** Parte un texto en líneas que entren en `ancho`, como mucho `max` líneas. */
function lineas(ctx: CanvasRenderingContext2D, texto: string, ancho: number, max: number): string[] {
  const palabras = texto.replace(/\s+/g, " ").trim().split(" ");
  const out: string[] = [];
  let linea = "";
  for (const p of palabras) {
    const prueba = linea ? `${linea} ${p}` : p;
    if (ctx.measureText(prueba).width <= ancho) linea = prueba;
    else {
      if (linea) out.push(linea);
      linea = p;
      if (out.length === max) break;
    }
  }
  if (linea && out.length < max) out.push(linea);
  if (out.length === max && palabras.join(" ").length > out.join(" ").length) out[max - 1] = `${out[max - 1].replace(/.{0,2}$/, "")}…`;
  return out;
}

/** Dibuja la etiqueta de ticketera en blanco y negro, lista para mandar a la app de la impresora. */
async function etiquetaComoImagen(p: MudanzaItem, config: MudanzaConfig, ancho: number, qr: string): Promise<Blob> {
  const c = document.createElement("canvas");
  const pad = Math.round(ancho * 0.04);
  const alto = Math.round(ancho * 1.25);
  c.width = ancho;
  c.height = alto;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, ancho, alto);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";
  const fuente = (px: number, peso = 700) => `${peso} ${px}px -apple-system, Helvetica, Arial, sans-serif`;

  // Franja negra con el ambiente
  const franja = Math.round(ancho * 0.14);
  ctx.fillRect(0, 0, ancho, franja);
  ctx.fillStyle = "#fff";
  ctx.font = fuente(Math.round(franja * 0.55), 800);
  ctx.textAlign = "center";
  ctx.fillText(nombreAmbiente(config, p.letra).toUpperCase(), ancho / 2, Math.round(franja * 0.22), ancho - pad * 2);

  // Código grande
  ctx.fillStyle = "#000";
  let px = Math.round(ancho * 0.36);
  ctx.font = fuente(px, 900);
  while (ctx.measureText(p.codigo).width > ancho - pad * 2 && px > 20) {
    px -= 4;
    ctx.font = fuente(px, 900);
  }
  let y = franja + pad;
  ctx.fillText(p.codigo, ancho / 2, y);
  y += px + pad / 2;

  // Destino y marcas
  ctx.font = fuente(Math.round(ancho * 0.065), 700);
  if (p.ambienteDestino && p.ambienteDestino !== p.letra) {
    ctx.fillText(`→ ${nombreAmbiente(config, p.ambienteDestino)}`, ancho / 2, y, ancho - pad * 2);
    y += Math.round(ancho * 0.085);
  }
  const marcas = [p.primero ? "★ ABRIR PRIMERO" : "", p.fragil ? "! FRÁGIL" : ""].filter(Boolean).join("   ");
  if (marcas) {
    ctx.font = fuente(Math.round(ancho * 0.06), 900);
    ctx.fillText(marcas, ancho / 2, y, ancho - pad * 2);
    y += Math.round(ancho * 0.085);
  }

  // QR a la izquierda, descripción a la derecha
  const lado = Math.round(ancho * 0.42);
  const img = await cargarImagen(qr);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, pad, y, lado, lado);
  ctx.textAlign = "left";
  const tam = Math.round(ancho * 0.05);
  ctx.font = fuente(tam, 500);
  const x = pad * 2 + lado;
  lineas(ctx, p.descripcion || "", ancho - x - pad, Math.floor(lado / (tam * 1.25))).forEach((l, i) => ctx.fillText(l, x, y + i * tam * 1.25));
  y += lado + pad;

  // Recorta lo que sobre abajo
  const final = document.createElement("canvas");
  final.width = ancho;
  final.height = Math.min(alto, y);
  final.getContext("2d")!.drawImage(c, 0, 0);
  return new Promise((ok) => final.toBlob((b) => ok(b!), "image/png"));
}

export default function Etiquetas({ items, config, inicial, onCerrar }: { items: MudanzaItem[]; config: MudanzaConfig; inicial: string[]; onCerrar: () => void }) {
  const cajas = useMemo(() => items.filter((p) => p.tipo === "PACK" && p.accion === "LLEVAR"), [items]);
  const [elegidas, setElegidas] = useState<Set<string>>(() => new Set(inicial.length ? inicial : cajas.map((p) => p.id)));
  const [formato, setFormato] = useState<Formato>("A4");
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const lista = cajas.filter((p) => elegidas.has(p.id));

  useEffect(() => {
    let vivo = true;
    void Promise.all(
      cajas.map(async (p) => [p.id, await QRCode.toDataURL(urlDeCaja(p.codigo), { margin: 1, width: 360, errorCorrectionLevel: "M" })] as const),
    ).then((pares) => vivo && setQrs(Object.fromEntries(pares)));
    return () => {
      vivo = false;
    };
  }, [cajas]);

  function alternar(id: string) {
    const s = new Set(elegidas);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setElegidas(s);
  }

  function alternarAmbiente(letra: string) {
    const del = cajas.filter((p) => p.letra === letra).map((p) => p.id);
    const todas = del.every((id) => elegidas.has(id));
    const s = new Set(elegidas);
    del.forEach((id) => (todas ? s.delete(id) : s.add(id)));
    setElegidas(s);
  }

  async function compartirImagenes() {
    if (formato === "A4") return;
    setOcupado(true);
    setAviso(null);
    try {
      const archivos: File[] = [];
      for (const p of lista) {
        const blob = await etiquetaComoImagen(p, config, ANCHO_TICKET[formato], qrs[p.id]);
        archivos.push(new File([blob], `etiqueta-${p.codigo}.png`, { type: "image/png" }));
      }
      if (navigator.canShare?.({ files: archivos })) {
        await navigator.share({ files: archivos, title: "Etiquetas de la mudanza" });
      } else {
        for (const f of archivos) {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(f);
          a.download = f.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
        setAviso("Se descargaron las imágenes: abrilas con la app de la ticketera.");
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setAviso("No se pudieron armar las imágenes");
    } finally {
      setOcupado(false);
    }
  }

  const listo = lista.length > 0 && lista.every((p) => qrs[p.id]);
  const paginas: MudanzaItem[][] = [];
  if (formato === "A4") for (let i = 0; i < lista.length; i += 4) paginas.push(lista.slice(i, i + 4));

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-neutral-100 text-lg">
      <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={onCerrar} className="-ml-2 h-12 w-12 rounded-full text-3xl leading-none" aria-label="Volver">
          ←
        </button>
        <h2 className="flex-1 text-xl font-bold">🏷️ Etiquetas</h2>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-44 pt-4">
        <p className="mb-2 text-base font-bold uppercase tracking-wide text-neutral-600">¿Dónde imprimís?</p>
        <div className="mb-6 grid gap-2">
          {FORMATOS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFormato(f.id)}
              className={`rounded-2xl border-4 px-4 py-3 text-left ${formato === f.id ? "border-black bg-white" : "border-transparent bg-white"}`}
            >
              <span className="block text-lg font-bold">{f.titulo}</span>
              <span className="block text-base text-neutral-500">{f.ayuda}</span>
            </button>
          ))}
        </div>

        <div className="mb-2 flex items-baseline justify-between">
          <p className="text-base font-bold uppercase tracking-wide text-neutral-600">¿Cuáles? ({lista.length})</p>
          <button onClick={() => setElegidas(lista.length === cajas.length ? new Set() : new Set(cajas.map((p) => p.id)))} className="text-base font-bold underline">
            {lista.length === cajas.length ? "Ninguna" : "Todas"}
          </button>
        </div>
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {config.ambientes
            .filter((a) => cajas.some((p) => p.letra === a.letra))
            .map((a) => (
              <button
                key={a.letra}
                onClick={() => alternarAmbiente(a.letra)}
                className="shrink-0 whitespace-nowrap rounded-full px-4 py-2.5 text-base font-bold text-black"
                style={{ backgroundColor: colorAmbiente(config, a.letra) }}
              >
                {a.letra} {a.nombre}
              </button>
            ))}
        </div>
        {cajas.length === 0 ? (
          <p className="rounded-3xl bg-white p-6 text-center text-neutral-500">No hay cajas o bolsas para llevar.</p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {cajas.map((p) => {
              const si = elegidas.has(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() => alternar(p.id)}
                  className={`h-16 rounded-2xl border-4 text-xl font-black text-black ${si ? "border-black" : "border-transparent opacity-40"}`}
                  style={{ backgroundColor: colorAmbiente(config, p.letra) }}
                >
                  {p.codigo}
                </button>
              );
            })}
          </div>
        )}
        <p className="mt-4 text-base text-neutral-500">
          Cada etiqueta lleva un QR: lo escaneás con el celular y se abre esa caja con todo lo que tiene.
        </p>
      </div>

      <footer className="fixed inset-x-0 bottom-0 grid gap-2 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        {aviso && <p className="text-base text-neutral-700">{aviso}</p>}
        {formato !== "A4" && (
          <button onClick={() => void compartirImagenes()} disabled={!listo || ocupado} className="rounded-2xl bg-black py-4 text-xl font-bold text-white disabled:opacity-40">
            {ocupado ? "Armando…" : `📲 Mandar a la app de la ticketera (${lista.length})`}
          </button>
        )}
        <button
          onClick={() => window.print()}
          disabled={!listo}
          className={`rounded-2xl py-4 text-xl font-bold disabled:opacity-40 ${formato === "A4" ? "bg-black text-white" : "border-4 border-neutral-900"}`}
        >
          🖨️ Imprimir {formato === "A4" ? `(${paginas.length} ${paginas.length === 1 ? "hoja" : "hojas"})` : ""}
        </button>
      </footer>

      {typeof document !== "undefined" &&
        createPortal(
          <div id="mudanza-imprimir">
            <style>{`
              @media screen { #mudanza-imprimir { display: none; } }
              @media print {
                body > *:not(#mudanza-imprimir) { display: none !important; }
                #mudanza-imprimir { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-family: -apple-system, Helvetica, Arial, sans-serif; color: #000; }
                @page { size: ${formato === "A4" ? "A4" : formato === "T58" ? "58mm 75mm" : "80mm 100mm"}; margin: 0; }
              }
              .me-hoja { background: #fff; color: #000; width: 210mm; height: 297mm; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; break-after: page; }
              .me-a4 { border: 0.3mm dashed #999; padding: 8mm; display: flex; flex-direction: column; overflow: hidden; }
              .me-ticket { background: #fff; color: #000; break-after: page; padding: 2mm; text-align: center; overflow: hidden; }
            `}</style>
            {formato === "A4"
              ? paginas.map((pag, i) => (
                  <div key={i} className="me-hoja">
                    {pag.map((p) => (
                      <div key={p.id} className="me-a4">
                        <div style={{ background: colorAmbiente(config, p.letra), borderRadius: "4mm", padding: "3mm 4mm", fontSize: "9mm", fontWeight: 800, textAlign: "center" }}>
                          {nombreAmbiente(config, p.letra)}
                        </div>
                        <div style={{ fontSize: "34mm", fontWeight: 900, lineHeight: 1, textAlign: "center", margin: "5mm 0 2mm" }}>{p.codigo}</div>
                        {p.ambienteDestino && p.ambienteDestino !== p.letra && (
                          <div style={{ fontSize: "7mm", fontWeight: 700, textAlign: "center" }}>→ {nombreAmbiente(config, p.ambienteDestino)}</div>
                        )}
                        <div style={{ display: "flex", gap: "3mm", justifyContent: "center", margin: "3mm 0", fontSize: "5mm", fontWeight: 900, whiteSpace: "nowrap" }}>
                          {p.primero && <span style={{ background: "#FDE68A", padding: "1mm 3mm", borderRadius: "2mm" }}>★ ABRIR PRIMERO</span>}
                          {p.fragil && <span style={{ background: "#FCA5A5", padding: "1mm 3mm", borderRadius: "2mm" }}>⚠ FRÁGIL</span>}
                        </div>
                        <div style={{ display: "flex", gap: "4mm", marginTop: "auto", alignItems: "flex-end" }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={qrs[p.id]} alt="" style={{ width: "32mm", height: "32mm", imageRendering: "pixelated" }} />
                          <div style={{ fontSize: "4.2mm", lineHeight: 1.3, maxHeight: "32mm", overflow: "hidden" }}>{p.descripcion}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              : lista.map((p) => (
                  <div key={p.id} className="me-ticket" style={{ width: formato === "T58" ? "54mm" : "76mm" }}>
                    <div style={{ background: "#000", color: "#fff", fontWeight: 800, fontSize: formato === "T58" ? "5mm" : "7mm", padding: "1mm" }}>
                      {nombreAmbiente(config, p.letra).toUpperCase()}
                    </div>
                    <div style={{ fontSize: formato === "T58" ? "18mm" : "26mm", fontWeight: 900, lineHeight: 1.05 }}>{p.codigo}</div>
                    {p.ambienteDestino && p.ambienteDestino !== p.letra && <div style={{ fontWeight: 700 }}>→ {nombreAmbiente(config, p.ambienteDestino)}</div>}
                    {(p.primero || p.fragil) && (
                      <div style={{ fontWeight: 900 }}>
                        {p.primero ? "★ ABRIR PRIMERO " : ""}
                        {p.fragil ? "! FRÁGIL" : ""}
                      </div>
                    )}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrs[p.id]} alt="" style={{ width: formato === "T58" ? "26mm" : "34mm", imageRendering: "pixelated", margin: "1mm auto 0", display: "block" }} />
                  </div>
                ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
