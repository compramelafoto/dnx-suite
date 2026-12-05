"use client";

import { useCallback, useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";

type Parte = { parte: number; desde: number; hasta: number; cantidad: number };
type Album = { albumId: number; title: string; totalFotos: number; porFotografo: Array<{ userId: number; name: string; fotos: number }>; partes: Parte[] };

/** Lo que pidió Diego: al terminar el día, bajar a su disco los originales que subió todo el equipo. */
export default function AgencyDailyBackup() {
  const [dia, setDia] = useState("");
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (d?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/fotografo/agencias/mi-agencia/backup${d ? `?dia=${d}` : ""}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "No pudimos armar el backup.");
      setDia(json.dia);
      setAlbums(json.albums);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-medium text-[#1a1a1a]">Backup del día</h2>
        <p className="text-sm text-[#6b7280]">
          Los originales que subió el equipo ese día, sin marca de agua, con una carpeta por fotógrafo. Se bajan en partes de 100 fotos:
          si una se corta, volvés a bajar sólo esa. Conviene hacerlo todos los días, antes de que el álbum venza.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Día<input type="date" className="mt-1 block rounded-xl border px-3 py-2" value={dia} onChange={(e) => setDia(e.target.value)} /></label>
        <Button size="sm" disabled={loading} onClick={() => load(dia)}>{loading ? "Cargando..." : "Ver"}</Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {albums && albums.length === 0 && <p className="text-sm text-[#6b7280]">Ese día no se subieron fotos a los álbumes de la agencia.</p>}
      {albums?.map((a) => (
        <div key={a.albumId} className="space-y-2 rounded-xl border p-3">
          <p className="text-sm">
            <strong>{a.title}</strong> · {a.totalFotos} fotos
          </p>
          <p className="text-xs text-[#6b7280]">{a.porFotografo.map((p) => `${p.name}: ${p.fotos}`).join(" · ")}</p>
          <div className="flex flex-wrap gap-2">
            {a.partes.map((p) => (
              <a
                key={p.parte}
                href={`/api/fotografo/agencias/mi-agencia/backup/zip?dia=${dia}&albumId=${a.albumId}&parte=${p.parte}`}
                className="rounded-xl border px-3 py-2 text-sm hover:bg-gray-50"
              >
                {a.partes.length > 1 ? `Parte ${p.parte} (fotos ${p.desde} a ${p.hasta})` : `Descargar ${p.cantidad} fotos`}
              </a>
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}
