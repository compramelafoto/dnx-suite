import type { Metadata } from "next";
import Link from "next/link";
import Card from "@/components/ui/Card";

export const metadata: Metadata = {
  title: "ComprameLaFoto con Claude · Ayuda",
  description:
    "Cómo conectar tu cuenta de ComprameLaFoto con Claude, qué le podés pedir, qué puede y qué no puede hacer, y cómo resolver problemas.",
  alternates: { canonical: "/ayuda/claude" },
};

const SERVIDOR = "https://www.compramelafoto.com/api/mcp";
const SOPORTE = "info@compramelafoto.com";

const EJEMPLOS: Array<{ pedido: string; resultado: string }> = [
  {
    pedido: "¿Cuánto vendí en los últimos 30 días y cuánta gente abandonó la compra?",
    resultado: "Ventas pagadas, ticket promedio, conversión, pedidos abandonados y dinero recuperado del período.",
  },
  {
    pedido: "¿Qué álbumes vencen esta semana y cuánto vendieron?",
    resultado: "La lista de tus álbumes con su vencimiento, pedidos iniciados, pedidos pagados y monto vendido.",
  },
  {
    pedido: "¿Qué puedo hacer esta semana para vender más?",
    resultado: "Hasta cinco oportunidades concretas, ordenadas por importancia, con el dato que las justifica.",
  },
  {
    pedido: "Quiero crear el álbum de la colación del sábado: ayudame a armarlo y decime cómo venderlo mejor.",
    resultado:
      "Claude te pregunta lo necesario, te muestra un resumen y crea el álbum solo cuando le confirmás. (Requiere el permiso para cambiar álbumes.)",
  },
  {
    pedido: "Ayudame a armar mi perfil desde cero.",
    resultado:
      "Claude revisa qué te falta, te pregunta de a poco (estudio, WhatsApp, redes, página pública, precio) y guarda los cambios cuando le confirmás. Mercado Pago lo conectás vos con el enlace que te pasa.",
  },
  {
    pedido: "¿El pedido de Lucía en el álbum de la colación se pagó? ¿Ya le llegaron las fotos?",
    resultado: "Claude busca el pedido y te dice si está pagado, si se entregó y hasta cuándo sirve el enlace de descarga.",
  },
  {
    pedido: "¿Cuántos interesados del álbum de la colación no compraron? Preparales un aviso de que los packs tienen descuento hasta el domingo.",
    resultado: "Claude te dice cuántas personas anotadas compraron y cuántas no, y deja en tu panel un borrador del aviso para que lo revises y lo envíes vos.",
  },
  {
    pedido: "Sacá de la venta la foto IMG_1234 del álbum del torneo.",
    resultado: "Claude busca la foto por el nombre del archivo, te muestra el cambio y lo hace cuando le confirmás.",
  },
  {
    pedido: "Preparame un recordatorio para los pedidos sin pagar del álbum de la colación.",
    resultado:
      "Claude deja un borrador en tu panel, en Recordatorios. Lo revisás y lo enviás vos; Claude no le escribe a nadie.",
  },
];

export default function AyudaClaudePage() {
  return (
    <section className="min-h-screen bg-gray-50 py-12 md:py-16">
      <div className="container-custom">
        <div className="mx-auto max-w-3xl space-y-8">
          <div className="space-y-2">
            <p className="text-sm text-[#6b7280]">Ayuda · Conector con Claude</p>
            <h1 className="text-2xl font-semibold text-[#1a1a1a] md:text-3xl">ComprameLaFoto con Claude</h1>
            <p className="text-sm leading-relaxed text-[#6b7280]">
              Claude es un asistente de inteligencia artificial. Si conectás tu cuenta de ComprameLaFoto, le podés preguntar
              cómo vienen tus ventas, pedirle ideas para vender más y, si lo permitís, que te cree y configure álbumes. Todo
              conversando, con tus datos reales.
            </p>
          </div>

          <Card className="space-y-3" id="conectar">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Cómo conectarlo</h2>
            <p className="text-sm text-[#374151]">
              Necesitás una cuenta de fotógrafo en ComprameLaFoto y una cuenta de Claude.
            </p>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#374151]">
              <li>
                En claude.ai, entrá en <strong>Personalizar → Conectores</strong> y buscá <strong>ComprameLaFoto</strong>. Si
                no aparece, tocá <strong>«+» → Agregar conector personalizado</strong> y pegá esta dirección:{" "}
                <code className="break-all rounded bg-gray-100 px-1.5 py-0.5 text-xs">{SERVIDOR}</code>
              </li>
              <li>Tocá <strong>Conectar</strong>. Se abre ComprameLaFoto: iniciá sesión con tu cuenta de fotógrafo.</li>
              <li>
                Elegí los permisos. Siempre puede <strong>consultar</strong> tus ventas, álbumes y pedidos. Si marcás{" "}
                <strong>«También puede crear y cambiar álbumes por vos»</strong>, además puede crear y configurar álbumes y
                preparar recordatorios.
              </li>
              <li>Tocá <strong>Permitir</strong>. Listo: volvé a Claude y escribile.</li>
            </ol>
          </Card>

          <Card className="space-y-4" id="ejemplos">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Qué le podés pedir</h2>
            <ul className="space-y-3">
              {EJEMPLOS.map((e) => (
                <li key={e.pedido} className="text-sm leading-relaxed">
                  <p className="font-medium text-[#1a1a1a]">«{e.pedido}»</p>
                  <p className="text-[#374151]">{e.resultado}</p>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="space-y-3" id="limites">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Qué puede y qué no puede hacer</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#374151]">
              <li>Ve lo mismo que ves vos en tu panel, y nada más. Sólo tus álbumes, tus pedidos y tu perfil.</li>
              <li>
                <strong>No conecta Mercado Pago ni ve tus datos de cobro.</strong> Te dice si está conectado y te pasa el enlace para
                conectarlo vos desde tu panel. Nunca te va a pedir claves ni contraseñas.
              </li>
              <li>
                <strong>Nunca ve el correo ni el teléfono de tus compradores.</strong> En los pedidos sin pagar ve el nombre
                de pila solo si en tu configuración elegiste ver los datos de esos clientes; si no, ve «Pedido #número».
              </li>
              <li>
                Los cambios se hacen en dos pasos: primero un resumen y después la confirmación. Leé el resumen antes de
                decirle que sí. No borra álbumes ni fotos y no mueve dinero.
              </li>
              <li>
                <strong>Los recordatorios y los avisos especiales los enviás vos.</strong> Quedan como borrador en{" "}
                <Link href="/fotografo/recordatorios" className="text-[#c27b3d] hover:underline">
                  Recordatorios
                </Link>{" "}
                y salen recién cuando vos tocás «Enviar».
              </li>
              <li>
                <strong>Extender un álbum reactiva sus correos automáticos.</strong> Si le pedís extender el vencimiento,
                ComprameLaFoto vuelve a empezar la serie de correos a las personas anotadas en ese álbum que todavía no
                compraron, igual que cuando lo extendés desde el panel.
              </li>
            </ul>
          </Card>

          <Card className="space-y-3" id="desconectar">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Cómo desconectarlo</h2>
            <p className="text-sm leading-relaxed text-[#374151]">
              Entrá en{" "}
              <Link href="/fotografo/configuracion/conexiones" className="text-[#c27b3d] hover:underline">
                Configuración → Conexiones
              </Link>{" "}
              y tocá <strong>Desconectar</strong>. Claude deja de tener acceso en el momento. También podés quitarlo desde la
              configuración de conectores de Claude.
            </p>
          </Card>

          <Card className="space-y-3" id="problemas">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Si algo no funciona</h2>
            <dl className="space-y-3 text-sm leading-relaxed text-[#374151]">
              <div>
                <dt className="font-medium text-[#1a1a1a]">Al conectar dice «Este conector es para fotógrafos».</dt>
                <dd>
                  Sólo se pueden conectar cuentas de fotógrafo. Si entraste con una cuenta de comprador, cerrá sesión en
                  ComprameLaFoto y entrá con la de fotógrafo.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1a1a1a]">Claude dice que no tiene permiso para cambiar álbumes.</dt>
                <dd>
                  Al conectarlo no marcaste el permiso de cambios. Desconectalo en Configuración → Conexiones y volvé a
                  conectarlo marcando «También puede crear y cambiar álbumes por vos».
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1a1a1a]">Claude dice que la conexión venció o pide conectar de nuevo.</dt>
                <dd>Volvé a tocar Conectar en Claude e iniciá sesión. No se pierde nada.</dd>
              </div>
              <div>
                <dt className="font-medium text-[#1a1a1a]">Necesito que me ayude una persona.</dt>
                <dd>
                  Pedile a Claude «abrí un pedido de soporte»: te muestra el resumen del problema y, si le confirmás, lo
                  abre a tu nombre (hasta 3 por día). La respuesta te llega en Soporte de tu panel y por correo.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1a1a1a]">El recordatorio no se envió a todos.</dt>
                <dd>
                  Al enviar se vuelve a revisar cada pedido: no se manda a quien ya pagó, a quien ya recibió un recordatorio
                  tuyo, a quien pidió no recibir más, a pedidos de más de 30 días ni si el aviso automático salió hace menos
                  de 24 horas. El tope es de 50 por día.
                </dd>
              </div>
            </dl>
            <p className="text-sm text-[#374151]">
              ¿Seguís con problemas? Escribinos a{" "}
              <a href={`mailto:${SOPORTE}`} className="text-[#c27b3d] hover:underline">
                {SOPORTE}
              </a>
              .
            </p>
          </Card>

          <p className="text-sm text-[#6b7280]">
            Más detalles sobre los datos en la{" "}
            <Link href="/privacidad#claude" className="text-[#c27b3d] hover:underline">
              política de privacidad
            </Link>{" "}
            y una guía paso a paso con ejemplos en el{" "}
            <Link href="/blog/conectar-compramelafoto-con-claude" className="text-[#c27b3d] hover:underline">
              blog
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
