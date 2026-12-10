"use client";

import { useState, useTransition } from "react";
import type { FormaDePagoOferta, MontosOferta, OfertaFotolibro as Oferta } from "@/lib/fotolibro-oferta/oferta";
import type { ResultadoConfirmarPublico, VistaPedidoOferta } from "@/lib/fotolibro-oferta/servidor";
import { fechaCorta, pesosPedido } from "@/lib/pedidos/pantalla";
import { clasesTema } from "./tema";

type Props = {
  saludo: string;
  estudio: string;
  /** Logo del estudio (https); null = no se muestra. */
  logoUrl?: string | null;
  textos: Oferta["textos"];
  montos: MontosOferta;
  venceTexto: string;
  galeriaHref: string;
  whatsappUrl: string | null;
  email: string | null;
  /** El pedido, si el cliente ya lo había pedido. */
  inicial: VistaPedidoOferta | null;
  confirmar: (forma: FormaDePagoOferta) => Promise<ResultadoConfirmarPublico>;
};

/**
 * La oferta del fotolibro de la fiesta en la galería del cliente (`/galeria/<token>/fotolibro`). Pensada para
 * el celular: una columna, botones anchos. Los montos llegan del servidor (`lib/fotolibro-oferta/oferta.ts`) y
 * al confirmar sólo viaja la forma de pago: el servidor vuelve a calcular todo.
 */
export function OfertaFotolibro(props: Props) {
  const [vista, setVista] = useState<VistaPedidoOferta | null>(props.inicial);
  return (
    <div className={`${clasesTema("claro")} min-h-dvh`}>
      <main className="mx-auto w-full max-w-xl px-5 pb-16 pt-10 sm:pt-14">
        {props.logoUrl ? (
          <div className="mb-6 flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo del estudio (URL pública suya) */}
            <img src={props.logoUrl} alt={props.estudio} className="h-[88px] w-auto max-w-[220px] object-contain sm:h-24" referrerPolicy="no-referrer" />
          </div>
        ) : null}
        <p className={`fo-gal-cap text-[var(--gal-muted)] ${props.logoUrl ? "text-center" : ""}`}>{props.estudio}</p>
        {vista ? <Listo {...props} vista={vista} /> : <Propuesta {...props} alConfirmar={setVista} />}
      </main>
    </div>
  );
}

function Propuesta(props: Props & { alConfirmar: (v: VistaPedidoOferta) => void }) {
  const { montos, textos } = props;
  const [forma, setForma] = useState<FormaDePagoOferta>("UN_PAGO");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function pedir() {
    setError(null);
    iniciar(async () => {
      try {
        const r = await props.confirmar(forma);
        if (!r.ok) return setError(r.error);
        props.alConfirmar({ estado: r.estado, transferencia: r.transferencia, enlacePedido: r.enlacePedido });
        window.scrollTo({ top: 0 });
      } catch {
        setError("No pudimos tomar tu pedido. Probá de nuevo en un rato.");
      }
    });
  }

  return (
    <>
      <h1 className="fo-gal-titulo mt-3 text-4xl sm:text-5xl">
        {props.saludo}.
        <span className="mt-2 block text-3xl sm:text-4xl">{textos.titulo}</span>
      </h1>
      <p className="mt-5 text-base leading-relaxed text-[var(--gal-muted)]">{textos.bajada}</p>

      <section aria-label="Qué incluye" className="mt-8 border-y border-[var(--gal-line)] py-6">
        <h2 className="fo-gal-cap">Qué incluye</h2>
        <ul className="mt-4 space-y-3">
          {textos.incluye.map((t) => (
            <li key={t} className="flex gap-3 text-[15px] leading-relaxed">
              <span aria-hidden className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gal-text)]" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Precio y formas de pago" className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="fo-gal-cap">Elegí cómo pagarlo</h2>
          <p className="text-sm text-[var(--gal-muted)]">
            Precio normal <span className="tabular-nums">{pesosPedido(montos.precio)}</span>
          </p>
        </div>
        <p className="fo-gal-aviso fo-gal-aviso-hecho mt-3 text-center">
          Promoción especial para vos, válida <strong>{props.venceTexto}</strong>.
        </p>

        <fieldset className="mt-4 space-y-3">
          <legend className="sr-only">Forma de pago</legend>
          <Opcion
            elegida={forma === "UN_PAGO"}
            alElegir={() => setForma("UN_PAGO")}
            titulo="1 solo pago por transferencia"
            destacado={pesosPedido(montos.unPago.total)}
            tachado={pesosPedido(montos.precio)}
            detalle={`${montos.unPago.descuentoPorcentaje}% de descuento: ahorrás ${pesosPedido(montos.unPago.ahorro)}.`}
            etiqueta={`${montos.unPago.descuentoPorcentaje}% OFF`}
          />
          <Opcion
            elegida={forma === "CUOTAS"}
            alElegir={() => setForma("CUOTAS")}
            titulo={`${montos.cuotas.cantidad} pagos sin recargo`}
            destacado={`${montos.cuotas.cantidad} × ${pesosPedido(montos.cuotas.importe)}`}
            detalle={`Total ${pesosPedido(montos.cuotas.total)}, por transferencia. El primero ahora y ${restoDeCuotas(montos.cuotas.cantidad)}.`}
          />
        </fieldset>

        <button type="button" onClick={pedir} disabled={pendiente} className="fo-gal-btn fo-gal-btn-lleno mt-6 w-full !min-h-[3.25rem] !text-[12px]">
          {pendiente ? "Tomando tu pedido…" : "Quiero mi fotolibro"}
        </button>
        <div aria-live="polite" className="mt-3">
          {error ? (
            <p role="alert" className="fo-gal-aviso fo-gal-aviso-error">
              {error}
            </p>
          ) : null}
        </div>
        <p className="mt-2 text-center text-xs leading-relaxed text-[var(--gal-muted)]">
          Al confirmar te mostramos los datos para transferir. Después elegís tus fotos con calma desde tu galería.
        </p>
      </section>

      <p className="mt-10 text-center">
        <a href={props.galeriaHref} className="text-sm underline underline-offset-4">
          Volver a tu galería
        </a>
      </p>
    </>
  );
}

/** «los otros dos, uno por mes» (con 3 pagos); «el otro, al mes siguiente» (con 2). */
function restoDeCuotas(n: number): string {
  if (n <= 2) return "el otro, al mes siguiente";
  const palabras: Record<number, string> = { 2: "dos", 3: "tres", 4: "cuatro", 5: "cinco" };
  return `los otros ${palabras[n - 1] ?? n - 1}, uno por mes`;
}

function Opcion(p: { elegida: boolean; alElegir: () => void; titulo: string; destacado: string; tachado?: string; detalle: string; etiqueta?: string }) {
  return (
    <label
      className={`block cursor-pointer border p-4 transition-colors ${p.elegida ? "border-[var(--gal-text)] bg-[var(--gal-relleno)]" : "border-[var(--gal-line-fuerte)]"}`}
    >
      <span className="flex items-start gap-3">
        <input type="radio" name="forma-de-pago" checked={p.elegida} onChange={p.alElegir} className="mt-1 h-4 w-4 shrink-0 accent-[var(--gal-text)]" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{p.titulo}</span>
            {p.etiqueta ? <span className="bg-[var(--gal-hecho)] px-2 py-0.5 text-[11px] font-semibold tracking-wider text-white">{p.etiqueta}</span> : null}
          </span>
          <span className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <span className="text-2xl font-semibold tabular-nums">{p.destacado}</span>
            {p.tachado ? <span className="text-sm tabular-nums text-[var(--gal-muted)] line-through">{p.tachado}</span> : null}
          </span>
          <span className="mt-1 block text-sm leading-relaxed text-[var(--gal-muted)]">{p.detalle}</span>
        </span>
      </span>
    </label>
  );
}

function Listo(props: Props & { vista: VistaPedidoOferta }) {
  const { estado, transferencia, enlacePedido } = props.vista;
  const prox = estado.proxima;
  const aTransferir = prox ? (prox.aTransferir ?? prox.saldo) : null;
  const conMontoUnico = prox?.aTransferir != null && prox.aTransferir !== prox.saldo;
  const enCuotas = estado.forma === "CUOTAS" && estado.cuotas.length > 1;

  return (
    <>
      <h1 className="fo-gal-titulo mt-3 text-4xl sm:text-5xl">{estado.cancelado ? props.saludo + "." : "¡Listo!"}</h1>
      {estado.cancelado ? (
        <p className="mt-4 text-base leading-relaxed">
          Este pedido (N° {estado.numero}) quedó cancelado. Si querés retomarlo, escribinos y lo vemos juntos.
        </p>
      ) : (
        <p className="mt-4 text-base leading-relaxed">
          Tomamos tu pedido del fotolibro (N° {estado.numero}). {estado.forma === "UN_PAGO" ? `Total con descuento: ${pesosPedido(estado.total)}.` : `Total: ${pesosPedido(estado.total)} en ${estado.cuotas.length} pagos sin recargo.`}
        </p>
      )}

      {!estado.cancelado && prox && aTransferir !== null ? (
        <section aria-label="Pago por transferencia" className="fo-gal-panel mt-6 p-5">
          <p className="fo-gal-cap text-[var(--gal-muted)]">{enCuotas ? `Pago ${prox.posicion} de ${estado.cuotas.length} · transferí ahora` : "Transferí ahora"}</p>
          <p className="mt-2 text-4xl font-semibold tabular-nums">{pesosPedido(aTransferir)}</p>
          {conMontoUnico ? (
            <p className="mt-2 text-sm leading-relaxed text-[var(--gal-muted)]">
              Transferí este monto exacto: los pesos de más nos ayudan a reconocer tu transferencia enseguida.
            </p>
          ) : null}
          {transferencia ? (
            <dl className="mt-5 divide-y divide-[var(--gal-line)] border-t border-[var(--gal-line)]">
              {transferencia.alias ? <Dato rotulo="Alias" valor={transferencia.alias} /> : null}
              {transferencia.cbuCvu ? <Dato rotulo="CBU / CVU" valor={transferencia.cbuCvu} /> : null}
              {transferencia.titular ? <Dato rotulo="Titular" valor={transferencia.titular} copiable={false} /> : null}
              {transferencia.cuit ? <Dato rotulo="CUIT" valor={transferencia.cuit} /> : null}
              {transferencia.banco ? <Dato rotulo="Banco" valor={transferencia.banco} copiable={false} /> : null}
            </dl>
          ) : (
            <p className="mt-4 text-sm leading-relaxed">Te escribimos en breve con los datos para transferir.</p>
          )}
          <p className="mt-5 text-sm leading-relaxed">
            Cuando transfieras, mandanos el comprobante
            {props.whatsappUrl ? (
              <>
                {" "}por{" "}
                <a href={props.whatsappUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
                  WhatsApp
                </a>
              </>
            ) : null}
            {props.whatsappUrl ? " o" : null} respondiendo el correo que te mandamos{props.email && !props.whatsappUrl ? ` (${props.email})` : ""}.
          </p>
        </section>
      ) : null}

      {!estado.cancelado && !prox ? (
        <p className="fo-gal-aviso fo-gal-aviso-hecho mt-6">Ya está todo pago. ¡Gracias!</p>
      ) : null}

      {enCuotas && !estado.cancelado ? (
        <section aria-label="Tus pagos" className="mt-6">
          <h2 className="fo-gal-cap">Tus pagos</h2>
          <ul className="mt-3 divide-y divide-[var(--gal-line)] border-y border-[var(--gal-line)] text-sm">
            {estado.cuotas.map((c) => (
              <li key={c.posicion} className="flex items-baseline justify-between gap-3 py-2.5">
                <span>
                  Pago {c.posicion} · {c.posicion === 1 ? "ahora" : `antes del ${fechaCorta(c.vence)}`}
                </span>
                <span className="tabular-nums">
                  {pesosPedido(c.importe)}
                  {c.pagada ? <span className="ml-2 text-[var(--gal-hecho-texto)]">Pagado</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-[var(--gal-muted)]">Para los próximos pagos te avisamos y los ves también en tu pedido.</p>
        </section>
      ) : null}

      <section aria-label="Elegir las fotos" className="mt-8">
        <p className="text-base leading-relaxed">Ahora, lo más lindo: elegí las fotos que querés en tu fotolibro desde tu galería.</p>
        <a href={props.galeriaHref} className="fo-gal-btn fo-gal-btn-lleno mt-4 w-full !min-h-[3.25rem] !text-[12px]">
          Elegir mis fotos
        </a>
        {enlacePedido ? (
          <p className="mt-4 text-center">
            <a href={enlacePedido} className="text-sm underline underline-offset-4">
              Ver mi pedido
            </a>
          </p>
        ) : null}
      </section>
    </>
  );
}

function Dato({ rotulo, valor, copiable = true }: { rotulo: string; valor: string; copiable?: boolean }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <dt className="text-xs text-[var(--gal-muted)]">{rotulo}</dt>
        <dd className="break-all font-medium tabular-nums">{valor}</dd>
      </div>
      {copiable ? (
        <button type="button" onClick={copiar} className={`fo-gal-btn fo-gal-btn-chico shrink-0 ${copiado ? "fo-gal-btn-hecho" : ""}`} aria-label={`Copiar ${rotulo}`}>
          {copiado ? "Copiado" : "Copiar"}
        </button>
      ) : null}
    </div>
  );
}
