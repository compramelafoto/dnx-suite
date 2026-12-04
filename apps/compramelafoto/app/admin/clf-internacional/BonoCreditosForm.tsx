"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { DsField } from "@/components/ui/DsField";

/** Carga de bonos y compensaciones en créditos (pesos si el fotógrafo es de Argentina, dólares si no). */
export default function BonoCreditosForm() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("BONUS");
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState("12");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const minor = Math.round(Number(amount.replace(",", ".")) * 100);
  const ready = Number(userId) > 0 && Number.isFinite(minor) && minor > 0 && note.trim().length >= 3;

  async function guardar() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/creditos/bono", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: Number(userId), type, amountMinor: minor, months: Number(months), note: note.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(typeof data?.error === "string" ? data.error : "No se pudo guardar.");
        return;
      }
      setAmount("");
      setNote("");
      setMsg(`Guardado (en ${data?.currency === "ARS" ? "pesos" : "dólares"}).`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <DsField label="Número de usuario del fotógrafo" htmlFor="bono-usuario">
        <Input id="bono-usuario" type="number" min={1} value={userId} onChange={(e) => setUserId(e.target.value)} />
      </DsField>
      <DsField label="Tipo" htmlFor="bono-tipo">
        <select
          id="bono-tipo"
          className="w-full rounded-lg border border-[#d1d5db] px-3 py-2"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="BONUS">Bono (premio, promoción)</option>
          <option value="COMPENSATION">Compensación (por una falla nuestra)</option>
        </select>
      </DsField>
      <DsField label="Monto (en pesos si es de Argentina, en dólares si no)" htmlFor="bono-monto">
        <Input id="bono-monto" type="number" step="0.01" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </DsField>
      <DsField label="Vence en (meses)" htmlFor="bono-meses">
        <Input id="bono-meses" type="number" min={1} max={24} value={months} onChange={(e) => setMonths(e.target.value)} />
      </DsField>
      <DsField label="Motivo" htmlFor="bono-motivo">
        <Input id="bono-motivo" value={note} onChange={(e) => setNote(e.target.value)} />
      </DsField>
      {msg ? <p className="text-sm">{msg}</p> : null}
      <Button variant="primary" onClick={guardar} disabled={busy || !ready}>
        {busy ? "Guardando…" : "Cargar créditos"}
      </Button>
    </div>
  );
}
