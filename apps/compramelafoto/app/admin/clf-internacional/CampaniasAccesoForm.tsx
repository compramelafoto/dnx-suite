"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import { DsField } from "@/components/ui/DsField";

/** Quién usa las campañas de correo: sólo la lista piloto o todos los fotógrafos. */
export default function CampaniasAccesoForm({ mode, userIds }: { mode: "pilot" | "all"; userIds: number[] }) {
  const router = useRouter();
  const [modo, setModo] = useState(mode);
  const [ids, setIds] = useState(userIds.join(", "));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function guardar() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/creditos/campanias-acceso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: modo, userIds: ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(typeof data?.error === "string" ? data.error : "No se pudo guardar.");
        return;
      }
      setMsg("Guardado.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 text-sm text-[#1a1a1a]">
        <label className="flex items-center gap-2">
          <input type="radio" name="campanias-modo" checked={modo === "pilot"} onChange={() => setModo("pilot")} />
          Sólo los fotógrafos del piloto
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="campanias-modo" checked={modo === "all"} onChange={() => setModo("all")} />
          Todos los fotógrafos
        </label>
      </div>
      <DsField label="Números de usuario del piloto (separados por coma)" htmlFor="campanias-piloto">
        <Textarea id="campanias-piloto" rows={2} value={ids} onChange={(e) => setIds(e.target.value)} placeholder="1203, 805" />
      </DsField>
      {msg ? <p className="text-sm text-[#1a1a1a]">{msg}</p> : null}
      <Button variant="primary" onClick={guardar} disabled={busy}>
        {busy ? "Guardando…" : "Guardar"}
      </Button>
    </div>
  );
}
