import type { VideoFallido } from "@/lib/digitalizacion/cliente/guardar-en-carpeta";

const GB = 1024 ** 3;
const LIMITE_FAT32 = 4 * GB;

const enGb = (bytes: number) => `${(bytes / GB).toFixed(1).replace(".", ",")} GB`;

function PasosFat32() {
  return (
    <ol className="list-decimal space-y-1 pl-5">
      <li>Creá una carpeta en la computadora y <strong>copiá ahí todo lo que tiene el pendrive</strong> (copiar, no cortar).</li>
      <li>Compará la cantidad de archivos y el tamaño con clic derecho &gt; Propiedades, y abrí algunos para ver que funcionen.</li>
      <li>Clic derecho sobre el pendrive &gt; Formatear &gt; Sistema de archivos: <strong>exFAT</strong> &gt; Iniciar. <strong>Formatear borra todo lo que tiene:</strong> revisá que sea la letra del pendrive.</li>
      <li>Volvé a copiar los archivos de la carpeta al pendrive.</li>
      <li>Tocá de nuevo el botón de guardar y elegí el pendrive.</li>
      <li>Abrí los videos desde el pendrive. No borres la carpeta de la computadora hasta que el cliente confirme que ve todo bien.</li>
    </ol>
  );
}

/** Qué pasó y cómo resolverlo, cuando un video no entró en el disco o pendrive elegido. */
export function AyudaNoEntro({ fallidos }: { fallidos: readonly VideoFallido[] }) {
  const sinEntrar = fallidos.filter((f) => f.causa);
  if (sinEntrar.length === 0) return null;
  const esFat32 = sinEntrar.some((f) => f.causa === "FAT32");
  const puedeSerFat32 = sinEntrar.some((f) => f.totalBytes === null || f.totalBytes >= LIMITE_FAT32);
  const sabemosElPeso = sinEntrar.every((f) => f.totalBytes !== null);
  // Un poco más que el peso justo: el navegador necesita margen para terminar de escribir.
  const lugar = Math.ceil(sinEntrar.reduce((n, f) => n + (f.totalBytes ?? 0), 0) / GB) + 1;

  return (
    <div role="alert" className="fo-alert-warning w-full max-w-2xl space-y-2 rounded-lg p-3 text-sm">
      <p className="font-semibold">{esFat32 ? "El pendrive no acepta archivos tan grandes" : "No hay lugar suficiente en el disco o pendrive"}</p>
      <ul className="list-disc pl-5">
        {sinEntrar.map((f) => <li key={f.nombre} className="break-words">{f.nombre}{f.totalBytes ? ` (${enGb(f.totalBytes)})` : ""}</li>)}
      </ul>
      <p>
        {esFat32
          ? "La copia se cortó justo a los 4 GB. Casi seguro el pendrive está en formato FAT32, que no acepta archivos de más de 4 GB aunque tenga lugar libre. "
          : "El disco o pendrive se llenó antes de terminar la copia. "}
        <strong>El video no se perdió: sigue guardado en FOTOFFICE.</strong> No toques «Descartar», porque eso sí lo borra.
      </p>
      <p className="font-semibold">Cómo resolverlo</p>
      {esFat32 ? (
        <>
          <PasosFat32 />
          <p>¿No querés formatearlo? Guardá el video en otro pendrive que ya esté en exFAT. Si el cliente lo va a ver en un televisor viejo, consultá antes: algunos no leen exFAT.</p>
        </>
      ) : (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Abrí «Este equipo», hacé clic derecho sobre el disco o pendrive &gt; Propiedades y mirá el espacio libre.</li>
            <li>{sabemosElPeso ? `Necesitás unos ${lugar} GB libres.` : "Tiene que haber más lugar libre que lo que pesa el video."} Si hay menos, pasá archivos a otro disco o elegí uno con más lugar. En la computadora, vaciá también la papelera.</li>
            <li>Tocá de nuevo el botón de guardar.</li>
          </ol>
          {puedeSerFat32 ? (
            <details>
              <summary className="cursor-pointer font-semibold">¿Tiene lugar de sobra y en Propiedades dice FAT32?</summary>
              <div className="mt-2 space-y-2">
                <p>FAT32 no acepta archivos de más de 4 GB. Hay que pasar el pendrive a exFAT:</p>
                <PasosFat32 />
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
