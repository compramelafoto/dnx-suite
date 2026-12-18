import type { Metadata } from "next";
import Card from "@/components/ui/Card";
import {
  INTL_HELP_NUMBERS,
  MP_CONNECT_STEPS,
  WOMPI_CONNECT_STEPS,
  commissionExample,
  salesCovered,
} from "@/lib/international/intl-help";
import { isWompiEnabled } from "@/lib/international/flag";
import { formatUsdCents } from "@/lib/international/wallet-labels";

export const metadata: Metadata = {
  title: "Vender desde fuera de Argentina · CompraMeLaFoto",
  description:
    "Cómo cobrar tus ventas con tu propio Mercado Pago y cómo funciona el saldo para comisiones si sos fotógrafo fuera de Argentina.",
};

const CONFIG_URL = "/fotografo/configuracion?tab=mercadopago";
const SALDO_URL = "/fotografo/configuracion?tab=saldo";

export default function CobrosInternacionalesAyudaPage() {
  const n = INTL_HELP_NUMBERS;
  const ex = commissionExample(n.examplePriceUsdCents);
  const recargaEjemplo = 2500;
  // Página estática: la variable se lee al compilar. Cambiarla exige un nuevo despliegue (igual que en Vercel).
  const conWompi = isWompiEnabled();

  return (
    <section className="min-h-screen bg-gray-50 py-12 md:py-16">
      <div className="container-custom">
        <div className="mx-auto max-w-3xl space-y-8">
          <div className="space-y-2">
            <p className="text-sm text-[#6b7280]">Ayuda · Fotógrafos fuera de Argentina</p>
            <h1 className="text-2xl font-semibold text-[#1a1a1a] md:text-3xl">Cómo vender desde tu país</h1>
            <p className="text-sm leading-relaxed text-[#6b7280]">
              Tus clientes te pagan directo a tu Mercado Pago, en tu moneda. CompraMeLaFoto cobra su comisión aparte, de un
              saldo en dólares que vos manejás. Acá está todo el proceso, de principio a fin.
            </p>
          </div>

          <Card className="space-y-3">
            <h2 className="text-lg font-medium text-[#1a1a1a]">En resumen: 3 pasos</h2>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#374151]">
              <li>
                <span className="font-medium text-[#1a1a1a]">Conectá tu Mercado Pago</span> (una sola vez, unos 10
                minutos). Así el dinero de cada venta entra directo en tu cuenta.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Poné el precio de tus fotos</span> en tu moneda, como
                siempre. El cliente va a ver tu precio más {n.commissionPercent} %.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Vendé.</span> Arrancás con{" "}
                {formatUsdCents(n.advanceUsdCents)} de adelanto para la comisión; cuando se termine, recargás con PayPal.
              </li>
            </ol>
          </Card>

          <Card className="space-y-4" id="conectar">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Paso 1: conectar tu Mercado Pago</h2>
            <p className="text-sm leading-relaxed text-[#374151]">
              Para que tus clientes te paguen a vos, necesitás crear una «aplicación» dentro de tu cuenta de Mercado Pago y
              copiar una clave que se llama <strong>Access Token</strong>. Suena técnico, pero son clics: no hace falta
              programar y es gratis. Mercado Pago te cobra su comisión habitual por cada cobro, como en cualquier venta.
            </p>
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[#374151]">
              {MP_CONNECT_STEPS.map((step) => (
                <li key={step.title}>
                  <span className="font-medium text-[#1a1a1a]">{step.title}.</span> {step.detail}
                </li>
              ))}
            </ol>
            <p className="text-sm text-[#374151]">
              El lugar para pegarlo es{" "}
              <a href={CONFIG_URL} className="font-medium underline">
                Configuración › Mercado Pago
              </a>
              . Los nombres de los botones de Mercado Pago pueden cambiar un poco según el país.
            </p>
            <div className="rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-4 text-sm leading-relaxed text-[#374151]">
              <p className="font-medium text-[#1a1a1a]">¿Es seguro?</p>
              <p>
                Esa clave sirve para crear cobros a tu nombre. La guardamos cifrada y nunca se vuelve a mostrar completa.
                Si querés cortar el acceso, tocá «Desconectar» en CompraMeLaFoto o renová las credenciales de tu aplicación
                en Mercado Pago.
              </p>
            </div>
          </Card>

          {conWompi && (
            <Card className="space-y-4" id="colombia">
              <h2 className="text-lg font-medium text-[#1a1a1a]">Colombia: Mercado Pago o Wompi</h2>
              <p className="text-sm leading-relaxed text-[#374151]">
                Si vendes desde Colombia puedes conectar Mercado Pago, Wompi o las dos. Con Wompi tus clientes pagan con
                Nequi, PSE, Bancolombia o tarjeta. Si conectas las dos, tu cliente elige cómo pagar. En cualquier caso, el
                dinero de cada venta llega directo a tu cuenta: no pasa por CompraMeLaFoto.
              </p>
              <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[#374151]">
                {WOMPI_CONNECT_STEPS.map((step) => (
                  <li key={step.title}>
                    <span className="font-medium text-[#1a1a1a]">{step.title}.</span> {step.detail}
                  </li>
                ))}
              </ol>
              <p className="text-sm text-[#374151]">
                El lugar para pegarlas es{" "}
                <a href={CONFIG_URL} className="font-medium underline">
                  Configuración › Mercado Pago
                </a>
                .
              </p>
              <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#374151]">
                <li>
                  <span className="font-medium text-[#1a1a1a]">Pagos que el banco aún confirma:</span> Nequi o PSE pueden
                  tardar unos minutos en confirmarse. Mientras un pago está en confirmación, tu cliente no puede iniciar
                  otro por el mismo pedido durante 30 minutos, para evitar cobros dobles. Si de todos modos entran dos
                  pagos, te avisamos por correo para que devuelvas el segundo.
                </li>
                <li>
                  <span className="font-medium text-[#1a1a1a]">Devoluciones:</span> se hacen desde tu panel de Wompi
                  (comercios.wompi.co), no desde CompraMeLaFoto. Cuando devuelvas una venta, escríbenos a la mesa de
                  ayuda para que la marquemos como devuelta y te reintegremos la comisión.
                </li>
              </ul>
            </Card>
          )}

          <Card className="space-y-4" id="comision">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Paso 2: cómo se reparte cada venta</h2>
            <p className="text-sm leading-relaxed text-[#374151]">
              Vos ponés tu precio. El cliente paga ese precio más {n.commissionPercent} % de comisión. Todo el pago entra en
              tu Mercado Pago, y la comisión se descuenta de tu saldo en dólares. Tu precio queda entero para vos.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-[#374151]">
                <tbody className="divide-y divide-[#e5e7eb]">
                  <tr>
                    <td className="py-2 pr-4">Precio de tu foto</td>
                    <td className="py-2 font-medium text-[#1a1a1a]">{formatUsdCents(ex.priceUsdCents)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4">Lo que paga el cliente (precio + {n.commissionPercent} %)</td>
                    <td className="py-2 font-medium text-[#1a1a1a]">{formatUsdCents(ex.clientPaysUsdCents)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4">Lo que entra en tu Mercado Pago</td>
                    <td className="py-2 font-medium text-[#1a1a1a]">{formatUsdCents(ex.clientPaysUsdCents)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4">Lo que se descuenta de tu saldo</td>
                    <td className="py-2 font-medium text-[#1a1a1a]">{formatUsdCents(ex.commissionUsdCents)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-xs text-[#6b7280]">
              El ejemplo está en dólares para que se entienda. En la práctica ponés el precio en tu moneda y la comisión se
              pasa a dólares con la cotización del día de la venta. Mercado Pago descuenta además su propia comisión.
            </p>
          </Card>

          <Card className="space-y-4" id="saldo">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Paso 3: tu saldo para comisiones</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#374151]">
              <li>
                <span className="font-medium text-[#1a1a1a]">Adelanto:</span> al empezar te prestamos{" "}
                {formatUsdCents(n.advanceUsdCents)} de saldo para que vendas sin pagar nada antes. No es un regalo: lo
                devolvés junto con tu primera recarga. Promoción: si estás entre los primeros {n.advanceGiftLimit}{" "}
                fotógrafos de afuera en concretar su primera venta, te lo regalamos y no lo devolvés.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Recarga:</span> desde{" "}
                <a href={SALDO_URL} className="underline">
                  Configuración › Saldo
                </a>
                , con PayPal. El mínimo es {formatUsdCents(n.minTopupUsdCents)}. Por ejemplo, una recarga de{" "}
                {formatUsdCents(recargaEjemplo)} alcanza para unas {salesCovered(recargaEjemplo, n.examplePriceUsdCents)}{" "}
                ventas de una foto de {formatUsdCents(n.examplePriceUsdCents)}.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Avisos:</span> te escribimos por correo cuando te quedan menos
                de {formatUsdCents(n.lowBalanceUsdCents)} y cuando llega a cero.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Sin saldo:</span> tus álbumes dejan de aceptar compras
                nuevas hasta que recargues. Las ventas ya hechas no se tocan.
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Qué es:</span> son créditos de CompraMeLaFoto. Sirven solo
                para pagar comisiones: no se cambian por dinero ni se transfieren. Ver las{" "}
                <a href="/terminos#creditos" className="underline">
                  condiciones de los créditos
                </a>
                .
              </li>
              <li>
                <span className="font-medium text-[#1a1a1a]">Movimientos:</span> en tu saldo ves cada venta, con la
                comisión en tu moneda y en dólares, y cada recarga.
              </li>
            </ul>
          </Card>

          <Card className="space-y-3" id="preguntas">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Preguntas frecuentes</h2>
            <div className="space-y-3 text-sm leading-relaxed text-[#374151]">
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Qué se puede vender?</p>
                <p>Fotos digitales, fotos impresas y videos. Todos los precios los ponés en tu moneda y tu cliente paga ese precio más el 15 %.</p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Gano algo si recomiendo a otro fotógrafo?</p>
                <p>
                  Sí. Si un fotógrafo se registra con tu link de Referidos y vende, ganás la mitad de la comisión de cada
                  venta durante su primer año. Si vivís en otro país, se te acredita como saldo en dólares para pagar tus propias comisiones
                  (vence a los 12 meses). Si vivís en Argentina, lo ves en pesos en tu sección Referidos. Da igual
                  de qué país sea el fotógrafo que recomendás: si vivís afuera y recomendás a uno argentino, también te
                  llega en dólares a tu saldo.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Cómo funcionan las fotos impresas?</p>
                <p>
                  Cargás tus tamaños y precios en Configuración › Mis Productos Impresos, en tu moneda, contando lo que te cobra tu
                  laboratorio. El cliente elige el tamaño y te paga todo a tu Mercado Pago. Después, en «Impresiones», armás
                  el lote y se lo mandás a tu laboratorio con un link para descargar las fotos. Al laboratorio le pagás vos,
                  por tu cuenta. Si cargás un punto de retiro en tu agenda de laboratorios, el cliente lo elige al comprar;
                  si no, coordinás la entrega con él por WhatsApp o email.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Qué pasa si devuelvo una venta?</p>
                <p>
                  Si devolvés el dinero desde tu Mercado Pago, el pedido queda como devuelto, el cliente ya no puede descargar
                  las fotos y la comisión que se te había descontado vuelve a tu saldo. Si lo devolvés por fuera de Mercado
                  Pago, escribinos a la mesa de ayuda para que te la reintegremos.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Mi cuenta de Mercado Pago tiene que ser de mi país?</p>
                <p>
                  Sí. La cuenta tiene que ser del mismo país que la moneda de tus álbumes. Si no coinciden, el álbum no
                  puede vender. Al conectar te mostramos el país de la cuenta para que lo confirmes.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">
                  Ya había tocado «Conectar Mercado Pago» hace tiempo. ¿Tengo que hacer algo más?
                </p>
                <p>
                  Sí. Esa conexión sirve para vender en Argentina, pero Mercado Pago no deja cobrar con ella en otros
                  países. Para vender en tu moneda tenés que pegar tu Access Token, como se explica en el paso 1.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">¿Sirve para álbumes de un evento con organizador?</p>
                <p>Todavía no: por ahora vale para tus álbumes propios.</p>
              </div>
              <div>
                <p className="font-medium text-[#1a1a1a]">Pegué la clave y da error. ¿Qué reviso?</p>
                <p>
                  Que empiece con APP_USR- (no TEST-), que sea el Access Token y no la Public Key, y que hayas activado las
                  credenciales de producción. Si sigue fallando, escribinos y te ayudamos.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
