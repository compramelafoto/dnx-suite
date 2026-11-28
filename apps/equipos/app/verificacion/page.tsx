import { Boton, Pagina } from "@/app/_ui";

export const dynamic = "force-dynamic";

export default function VerificacionPage() {
  return (
    <Pagina
      titulo="Verificá tu identidad"
      bajada="Paso 3 de 3. Vamos a pedirte una foto del frente de tu DNI y una prueba de vida con la cámara del celular."
      volver={{ href: "/cuenta/verificacion", texto: "Mi verificación" }}
    >
      <form method="post" action="/api/identidad/iniciar" className="superficie formulario">
        <section className="pila" aria-labelledby="consentimiento">
          <h2 id="consentimiento">Consentimiento para el tratamiento de datos biométricos</h2>
          <ul className="lista-texto">
            <li>
              Las imágenes de tu DNI y de tu rostro se procesan con Amazon Rekognition, por cuenta de
              DNX, sólo para comprobar que sos la persona del documento.
            </li>
            <li>
              No las guardamos. Sólo si la verificación queda en revisión, una persona de DNX las mira
              y se borran al decidir, o como máximo a los 30 días.
            </li>
            <li>
              Sólo conservamos el resultado de la verificación, tu nombre según el DNI, una huella
              cifrada del número (para que nadie más use el mismo DNI) y sus últimos 3 dígitos.
            </li>
            <li>No usamos estos datos para vigilancia ni los cedemos a terceros con fines comerciales.</li>
            <li>Podés pedir que se eliminen tus datos escribiéndonos.</li>
          </ul>
        </section>
        <label className="opcion">
          <input type="checkbox" name="consent" required />
          <span className="opcion-texto">
            Leí y acepto el tratamiento de mis datos biométricos para verificar mi identidad.
          </span>
        </label>
        <div className="acciones">
          <Boton>Continuar a la verificación</Boton>
        </div>
      </form>
    </Pagina>
  );
}
