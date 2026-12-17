"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";

type Estado = "ESPERANDO" | "VINCULADO" | "VENCIDO" | "BAJA";

type Celular = {
  id: number;
  nombre: string;
  estado: Estado;
  vinculadoAt: string | null;
  venceAt: string | null;
  ultimoUsoAt: string | null;
};

type Codigo = { id: number; nombre: string; qrDataUrl: string };

const ZONA = "America/Argentina/Buenos_Aires";

function dia(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit" });
}

function diaYHora(iso: string): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${dia(iso)} ${hora}`;
}

const ETIQUETA: Record<Estado, string> = {
  ESPERANDO: "Esperando el escaneo",
  VINCULADO: "Vinculado",
  VENCIDO: "Vencido",
  BAJA: "De baja",
};

export default function EquipoClient() {
  const [celulares, setCelulares] = useState<Celular[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [creando, setCreando] = useState(false);
  const [codigo, setCodigo] = useState<Codigo | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const montado = useRef(true);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch("/api/fotografo/equipo", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const data = (await r.json()) as { celulares: Celular[] };
      if (montado.current) setCelulares(data.celulares);
    } catch {
      if (montado.current) setError("No pude cargar los celulares. Probá de nuevo.");
    }
  }, []);

  useEffect(() => {
    montado.current = true;
    void cargar();
    return () => {
      montado.current = false;
    };
  }, [cargar]);

  // Consulta cada 2 s mientras el QR está en pantalla; se frena al vincular, al vencer o al salir.
  const codigoId = codigo?.id ?? null;
  const codigoNombre = codigo?.nombre ?? "";
  useEffect(() => {
    if (codigoId === null) return;
    let activo = true;
    const timer = setInterval(async () => {
      try {
        const r = await fetch(`/api/fotografo/equipo/${codigoId}`, { cache: "no-store" });
        if (r.status === 404 && activo) {
          // El código ya no existe (se dio de baja desde otro lado): frenar y refrescar.
          clearInterval(timer);
          setCodigo(null);
          void cargar();
          return;
        }
        if (!r.ok || !activo) return;
        const { estado } = (await r.json()) as { estado: Estado };
        if (!activo) return;
        if (estado === "VINCULADO") {
          clearInterval(timer);
          setCodigo(null);
          setMensaje(`Listo: ${codigoNombre} vinculada.`);
          void cargar();
        } else if (estado === "VENCIDO") {
          clearInterval(timer);
          setCodigo(null);
          setMensaje("El código venció. Generá otro.");
          void cargar();
        }
      } catch {
        // Un corte de red momentáneo: se reintenta en el próximo ciclo.
      }
    }, 2000);
    return () => {
      activo = false;
      clearInterval(timer);
    };
  }, [codigoId, codigoNombre, cargar]);

  async function vincular(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMensaje(null);
    setCreando(true);
    try {
      const r = await fetch("/api/fotografo/equipo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre }),
      });
      const data = (await r.json()) as { id?: number; qrDataUrl?: string; error?: string };
      if (!r.ok || data.id === undefined || !data.qrDataUrl) {
        setError(data.error || "No pude crear el código. Probá de nuevo.");
        return;
      }
      setCodigo({ id: data.id, nombre: nombre.trim(), qrDataUrl: data.qrDataUrl });
      setNombre("");
      void cargar();
    } catch {
      setError("No pude crear el código. Probá de nuevo.");
    } finally {
      setCreando(false);
    }
  }

  async function darDeBaja(c: Celular) {
    if (!window.confirm(`¿Dar de baja el celular de ${c.nombre}? Deja de ver los sobres al instante.`)) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await fetch(`/api/fotografo/equipo/${c.id}`, { method: "DELETE" });
      if (!r.ok && r.status !== 404) {
        setError("No pude dar de baja. Probá de nuevo.");
        return;
      }
      if (codigo?.id === c.id) setCodigo(null);
      void cargar();
    } catch {
      setError("No pude dar de baja. Probá de nuevo.");
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8 md:px-6">
      <div>
        <Link href="/fotografo/configuracion" className="text-sm text-[#c27b3d] hover:underline">
          ← Configuración
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#1a1a1a]">Celulares del equipo</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5a5a5a]">
          Con un celular vinculado, tu equipo escanea los sobres sin iniciar sesión: ve el pedido con sus fotos y
          puede marcarlo “Listo para entregar”. No ve nada más de tu cuenta.
        </p>
      </div>

      {error && <p className="rounded-xl bg-[#ef4444]/10 px-4 py-3 text-sm text-[#ef4444]">{error}</p>}
      {mensaje && <p className="rounded-xl bg-[#16a34a]/10 px-4 py-3 text-sm text-[#166534]">{mensaje}</p>}

      <Card>
        <h2 className="text-lg font-semibold text-[#1a1a1a]">Vincular un celular</h2>
        {codigo ? (
          <div className="mt-4 flex flex-col items-center gap-3 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={codigo.qrDataUrl} alt="Código QR para vincular el celular" className="h-72 w-72 max-w-full" />
            <p className="text-sm text-[#5a5a5a]">Escanealo desde la app Sobres en el celular. Vence en 10 minutos.</p>
            <Button variant="outline" size="sm" type="button" onClick={() => setCodigo(null)}>
              Cerrar
            </Button>
          </div>
        ) : (
          <form onSubmit={vincular} className="mt-4 space-y-3">
            <Input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre (por ejemplo, Sabina)"
              maxLength={40}
              aria-label="Nombre del celular"
            />
            <Button type="submit" disabled={creando || nombre.trim().length === 0}>
              {creando ? "Creando…" : "Vincular un celular"}
            </Button>
          </form>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-[#1a1a1a]">Celulares</h2>
        {celulares === null ? (
          <p className="mt-3 text-sm text-[#6b7280]">Cargando…</p>
        ) : celulares.length === 0 ? (
          <p className="mt-3 text-sm text-[#6b7280]">Todavía no vinculaste ningún celular.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#111827]/10">
            {celulares.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-[#1a1a1a]">
                    {c.nombre} <span className="font-normal text-[#6b7280]">· {ETIQUETA[c.estado]}</span>
                  </p>
                  {c.estado === "VINCULADO" && (
                    <p className="text-[#5a5a5a]">
                      {c.vinculadoAt && <>Vinculado el {dia(c.vinculadoAt)}</>}
                      {c.ultimoUsoAt && <> · Último uso {diaYHora(c.ultimoUsoAt)}</>}
                      {c.venceAt && <> · Vence el {dia(c.venceAt)}</>}
                    </p>
                  )}
                  {c.estado === "ESPERANDO" && c.venceAt && (
                    <p className="text-[#5a5a5a]">Vence el {dia(c.venceAt)}</p>
                  )}
                </div>
                <Button variant="outline" size="sm" type="button" onClick={() => void darDeBaja(c)}>
                  Dar de baja
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
