import type { ReactNode } from "react";
import { FOTOS_INCLUIDAS, NOMBRE_FIESTA_ELECCION, PRECIO_FOTO_EXTRA } from "@/lib/presupuestos/fiesta-eleccion";
import { pesos } from "@/lib/presupuestos/editor";
import type { OpcionEconomica } from "@/lib/presupuestos/opcion-economica";

/**
 * La página que explica el paquete con QR, para alguien que nunca escuchó hablar del tema: frases
 * cortas, sin palabras técnicas y con un ejemplo en pesos. Dice sólo lo que ya está definido (lo
 * mismo que contesta el bot): nada de fotos durante la fiesta, descuentos por cantidad ni plazos de
 * publicación. Sin estado ni base: recibe todo armado.
 */

const extra = pesos(PRECIO_FOTO_EXTRA);
/** Cuántas fotos compra el invitado del ejemplo. */
const FOTOS_EJEMPLO = 3;

const PASOS: { titulo: string; texto: ReactNode }[] = [
  { titulo: "Vamos a tu fiesta y sacamos las fotos", texto: "Igual que siempre. De eso no te tenés que ocupar." },
  { titulo: "En el salón ponemos un cartel con un QR", texto: "El QR es ese cuadradito que se lee con la cámara del celular, como el de los menús de los bares." },
  { titulo: "Cada invitado lo escanea y se saca una selfie", texto: "Con esa selfie, el sistema le busca la cara y le muestra las fotos en las que aparece. No tiene que andar buscándose entre cientos." },
  { titulo: "El que quiere una foto, se la compra", texto: `Cada una sale ${extra} y la paga el que la compra. Nadie está obligado a comprar nada.` },
  { titulo: `Vos elegís tus ${FOTOS_INCLUIDAS} fotos`, texto: "Ya están pagas: son tuyas, en digital y en la máxima calidad. Las fotos están listas en 24 horas." },
];

function Lista({ titulo, items, si }: { titulo: string; items: string[]; si: boolean }) {
  return (
    <div className="rounded-2xl border border-[var(--fo-border)] bg-[var(--fo-surface)] p-6">
      <h3 className="text-lg font-semibold">{titulo}</h3>
      <ul className="mt-4 space-y-3">
        {items.map((t) => (
          <li key={t} className="flex gap-3">
            <span aria-hidden className={`font-bold ${si ? "text-[var(--fo-success,#047857)]" : "text-[var(--fo-muted)]"}`}>{si ? "✓" : "✕"}</span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** El celular del invitado: lo que ve después de la selfie. Es un dibujo, no una captura. */
function Celular() {
  return (
    <div aria-hidden className="mx-auto w-56 rounded-[2rem] bg-black p-2.5 shadow-2xl ring-1 ring-white/20">
      <div className="rounded-[1.5rem] bg-white p-4 text-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-2xl">🤳</div>
        <p className="mt-3 text-center text-sm font-semibold">¡Te encontramos!</p>
        <p className="text-center text-xs text-slate-500">Estas son tus fotos</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {["💃", "🥂", "🎂", "🕺"].map((e, i) => (
            <div key={e} className={`flex h-16 items-center justify-center rounded-lg text-2xl ${i % 3 === 0 ? "bg-amber-100" : "bg-sky-100"}`}>{e}</div>
          ))}
        </div>
        <div className="mt-3 rounded-lg bg-[var(--fo-accent)] py-2 text-center text-xs font-semibold text-[var(--fo-on-accent,#fff)]">Comprar esta foto · {extra}</div>
      </div>
    </div>
  );
}

export function ExplicacionQr({ opcion, nombrePila, hrefVolver, whatsappUrl, email }: {
  opcion: OpcionEconomica;
  nombrePila: string | null;
  hrefVolver: string;
  whatsappUrl: string | null;
  email: string | null;
}) {
  const precio = pesos(opcion.precio);
  const preguntas: { p: string; r: string }[] = [
    { p: "¿Tengo que pagar lo que compran mis invitados?", r: "No. Cada uno paga lo suyo, desde su celular. A vos no te llega ninguna cuenta." },
    { p: "¿Y si nadie compra nada?", r: `No pasa nada. Vos ya tenés tus ${FOTOS_INCLUIDAS} fotos y no debés un peso más.` },
    { p: `¿Y si quiero más de ${FOTOS_INCLUIDAS}?`, r: `Sumás las que quieras, a ${extra} cada una.` },
    ...(opcion.todasLasFotos
      ? [{ p: "¿Y si las quiero todas?", r: `También se puede. Para la fecha de tu fiesta, todas las fotos juntas salen aproximadamente ${pesos(opcion.todasLasFotos)}, aparte de los ${precio}.` }]
      : []),
    { p: "¿Cómo se paga?", r: `En un solo pago de ${precio}${opcion.pagarHasta ? `, hasta el ${opcion.pagarHasta}` : ""}. Este paquete no tiene cuotas ni descuentos: ya es el precio más bajo.` },
  ];

  const accion = opcion.yaEstaEnLaCotizacion ? (
    <a href={hrefVolver} className="fo-btn fo-btn-primary justify-center px-6 py-3.5 text-center text-base font-semibold">
      Volver a mi cotización y elegirla
    </a>
  ) : whatsappUrl ? (
    <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-primary justify-center px-6 py-3.5 text-center text-base font-semibold">
      Me interesa, escribir por WhatsApp
    </a>
  ) : email ? (
    <a href={`mailto:${email}`} className="fo-btn fo-btn-primary justify-center px-6 py-3.5 text-center text-base font-semibold">
      Me interesa, escribir por correo
    </a>
  ) : null;

  return (
    <>
      <section data-fondo-bajo-encabezado="" data-primer-bloque="" className="relative overflow-hidden bg-[var(--presupuesto-portada,#0b1220)] text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-28 md:grid-cols-[1.5fr_1fr] md:px-8 md:pb-20 md:pt-36">
          <div>
            <p className="text-sm font-medium text-white/75">{NOMBRE_FIESTA_ELECCION}</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight md:text-5xl">
              {nombrePila ? `${nombrePila}, pagás` : "Pagás"} la fiesta y {FOTOS_INCLUIDAS} fotos. El resto lo compra el que lo quiere.
            </h1>
            <p className="mt-5 text-4xl font-bold tabular-nums">{precio}</p>
            <p className="mt-1 text-white/80">En un solo pago. Lo más bajo de tu cotización sale {pesos(opcion.desde)}.</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              {accion}
              <a href="#como-funciona" className="py-2 text-center font-semibold underline underline-offset-4">Primero explicame cómo es</a>
            </div>
          </div>
          <Celular />
        </div>
      </section>

      <main className="mx-auto max-w-3xl space-y-14 px-4 pb-20 pt-12 text-base leading-relaxed md:px-8 md:pt-16">
        <section id="como-funciona" className="scroll-mt-28">
          <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">Cómo funciona</h2>
          <ol className="mt-6 space-y-7">
            {PASOS.map((p, i) => (
              <li key={p.titulo} className="flex gap-4">
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--fo-accent)] text-lg font-bold text-[var(--fo-on-accent,#fff)]">{i + 1}</span>
                <div>
                  <h3 className="text-lg font-semibold">{p.titulo}</h3>
                  <p className="mt-1">{p.texto}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl bg-[var(--fo-accent-soft)] p-6 md:p-8">
          <h2 className="text-xl font-semibold tracking-tight">Un ejemplo, con números</h2>
          <p className="mt-3">
            Tu tía va a la fiesta, escanea el QR y se saca la selfie. Le aparecen las fotos donde está ella y le gustan {FOTOS_EJEMPLO}. Las compra y paga {pesos(PRECIO_FOTO_EXTRA * FOTOS_EJEMPLO)} de su bolsillo.
          </p>
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-[var(--fo-surface)] p-4">
              <dt className="text-sm text-[var(--fo-muted)]">Tu tía paga</dt>
              <dd className="text-2xl font-bold tabular-nums">{pesos(PRECIO_FOTO_EXTRA * FOTOS_EJEMPLO)}</dd>
            </div>
            <div className="rounded-xl bg-[var(--fo-surface)] p-4">
              <dt className="text-sm text-[var(--fo-muted)]">Vos pagás por esas fotos</dt>
              <dd className="text-2xl font-bold tabular-nums">{pesos(0)}</dd>
            </div>
          </dl>
        </section>

        <section>
          <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">¿Por qué sale menos?</h2>
          <p className="mt-3">
            Porque no pagás todas las fotos de entrada. Pagás que estemos en la fiesta y tus {FOTOS_INCLUIDAS} preferidas. Las demás quedan a la venta y las compra sólo el que las quiere.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <Lista si titulo="Qué incluye" items={["La cobertura de la fiesta", `${FOTOS_INCLUIDAS} fotos digitales, las que vos elijas`, "En la máxima calidad", "Las fotos listas en 24 horas", "El QR para tus invitados"]} />
          <Lista si={false} titulo="Qué no incluye" items={["Video", "Sesión de fotos previa", "Fotos de los preparativos", "Álbum ni fotos impresas"]} />
        </section>

        <section>
          <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">Lo que más nos preguntan</h2>
          <dl className="mt-6 divide-y divide-[var(--fo-border)]">
            {preguntas.map((q) => (
              <div key={q.p} className="py-4">
                <dt className="font-semibold">{q.p}</dt>
                <dd className="mt-1">{q.r}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="space-y-5 rounded-2xl border border-[var(--fo-border)] bg-[var(--fo-surface)] p-6 text-center shadow-sm md:p-8">
          <h2 className="text-2xl font-semibold tracking-tight">¿Te cierra?</h2>
          {opcion.yaEstaEnLaCotizacion ? null : <p>Escribinos y te pasamos la cotización de este paquete para reservar tu fecha.</p>}
          <div className="flex flex-col items-center gap-4">
            {accion}
            {opcion.yaEstaEnLaCotizacion ? null : (
              <a href={hrefVolver} className="py-2 font-semibold underline underline-offset-4">Volver a mi cotización</a>
            )}
          </div>
        </section>
      </main>
    </>
  );
}
