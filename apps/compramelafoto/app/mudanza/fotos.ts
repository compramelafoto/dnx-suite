/** Achica la foto del celular antes de subirla (lado mayor 1600 px, JPEG) y la sube. */
async function achicarFoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const lado = 1600;
  const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return await new Promise<Blob>((ok, mal) =>
    canvas.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo leer la foto"))), "image/jpeg", 0.82),
  );
}

export async function subirFoto(file: File): Promise<string> {
  const blob = await achicarFoto(file);
  const fd = new FormData();
  fd.append("file", new File([blob], "pack.jpg", { type: "image/jpeg" }));
  const r = await fetch("/api/mudanza/upload", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) throw new Error(j.error || "No se pudo subir la foto");
  return j.url as string;
}

export async function pedirJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Algo salió mal");
  return j as T;
}
