"use client";

import { useActionState, useState, type CSSProperties, type FormEvent } from "react";
import { UbicacionDelEvento } from "@/components/coberturas/ubicacion-del-evento";
import {
  avisoDeProblemas,
  problemasAntesDeEnviar,
  type ProblemaDelFormulario,
} from "@/lib/coverages/antes-de-enviar";
import type { CoverageBrand } from "@/lib/coverages/branding";
import type { ConsentKind } from "@/lib/coverages/consents";
import type { LoEscrito } from "@/lib/coverages/lo-escrito";
import {
  choiceOptionDetail,
  consentInputName,
  OTHER_TEXT_MAX_LENGTH,
  requestFieldOptions,
  requestFieldOtherInputName,
  visibleRequestSections,
  type ResolvedRequestField,
  type RequestFormFieldConfig,
} from "@/lib/coverages/request-fields";
import {
  submitCoverageRequestAction,
  type CoverageRequestFormState,
} from "@/app/actions/coverage-request";

const inicial: CoverageRequestFormState = { error: null, ok: null };

/** Un permiso ya resuelto por el servidor: etiqueta, texto de la versión vigente y si es obligatorio. */
export type ConsentItem = {
  kind: ConsentKind;
  label: string;
  text: string;
  required: boolean;
};

/**
 * El formulario público.
 *
 * Lo completa alguien que no conoce el sistema, casi siempre desde el teléfono. De ahí las
 * decisiones de forma: una sola columna, campos táctiles de 44 px para arriba, y los permisos
 * al final con su texto completo a la vista en vez de detrás de un enlace que nadie abre.
 *
 * Las secciones están numeradas y cada una dice para qué sirve lo que pide. Veintiséis campos
 * seguidos se leen como un censo; en etapas, se leen como una conversación, y quien completa
 * sabe siempre cuánto le falta. El texto de 16 px no es un capricho: con menos, iOS hace zoom
 * solo al tocar un campo y la persona pierde de vista el formulario.
 *
 * `useActionState` deja el botón deshabilitado mientras se envía, que es lo que evita el doble
 * pedido cuando la conexión está lenta y la persona vuelve a apretar.
 *
 * Los permisos llegan ya armados desde `page.tsx` (`ConsentItem[]`), en vez de importar acá
 * `CONSENT_KINDS`/`CONSENT_LABELS`/`REQUIRED_CONSENTS` de `lib/coverages/consents`: ese módulo
 * usa `node:crypto` (`hashConsentText`) a nivel de módulo, y Webpack no puede empaquetarlo para
 * el cliente. Sólo el tipo `ConsentKind` cruza la frontera, como `import type` — se borra en
 * la compilación y no arrastra el módulo.
 */
export function CoverageRequestForm({
  workspaceSlug,
  institutionName,
  intro,
  outro,
  consents,
  fields,
  brand,
}: {
  workspaceSlug: string;
  institutionName: string;
  intro: string | null;
  outro: string | null;
  consents: ConsentItem[];
  fields: RequestFormFieldConfig;
  brand: CoverageBrand | null;
}) {
  const accion = submitCoverageRequestAction.bind(null, workspaceSlug);
  const [state, formAction, pending] = useActionState(accion, inicial);
  const [pendientes, setPendientes] = useState<ProblemaDelFormulario[]>([]);
  // `lib/coverages/request-fields` sí se puede importar acá —es un módulo puro, sin `node:crypto`
  // ni Prisma— así que la pantalla resuelve qué dibujar con la misma regla que usa la acción
  // para validar. Si las dos leyeran listas distintas, el formulario pediría una cosa y el
  // servidor exigiría otra.
  const secciones = visibleRequestSections(fields);

  /**
   * La marca, puesta como variables del sistema de diseño.
   *
   * Pisando `--fo-accent` y `--fo-accent-muted` en el formulario, todo lo que ya las usaba —el
   * borde de un campo enfocado, el número de cada etapa— toma el color de la institución sin
   * una regla nueva por elemento. Sin marca, no se pisa nada y rige el celeste de siempre.
   */
  const estilo: CSSProperties | undefined = brand
    ? ({
        accentColor: brand.accent,
        "--fo-accent": brand.accent,
        "--fo-accent-muted": brand.soft,
      } as CSSProperties)
    : undefined;

  if (state.ok) {
    return (
      <SolicitudRecibida
        mensaje={state.ok}
        publicCode={state.publicCode ?? null}
        institutionName={institutionName}
        outro={outro}
        brand={brand}
      />
    );
  }

  // Las etapas se numeran sobre lo que realmente se ve: si la institución apagó una sección
  // entera, la ONG tiene que leer 1, 2, 3 y no 1, 3, 4.
  const totalEtapas = secciones.length + 1;

  /**
   * Lo último antes de salir: si falta algo, se dice qué y se lleva el foco ahí.
   *
   * Lo que se revisa está en `lib/coverages/antes-de-enviar.ts`, con la misma configuración de
   * campos que dibujó el formulario. Acá sólo queda lo que no se puede hacer sin el navegador:
   * leer lo que escribieron y mover el foco.
   *
   * `preventDefault` frena la acción del servidor —React la corre después de los `onSubmit`, y
   * un evento cancelado no la alcanza—, así que el formulario se queda con todo lo escrito. Eso
   * es la mitad del arreglo: cuando el envío sale y el servidor lo rechaza, React rehace el
   * formulario y la ONG pierde los veintiséis campos junto con el aviso de qué faltaba.
   */
  function alEnviar(evento: FormEvent<HTMLFormElement>) {
    const formulario = evento.currentTarget;
    const valores: Record<string, string> = {};
    for (const [clave, valor] of new FormData(formulario).entries()) {
      if (typeof valor === "string") valores[clave] = valor;
    }

    const problemas = problemasAntesDeEnviar({ valores, campos: fields, consents });
    setPendientes(problemas);
    if (problemas.length === 0) return;

    evento.preventDefault();
    llevarElFocoA(formulario, problemas[0]!.name);
  }

  // El aviso del cliente gana sobre el del servidor: es el más nuevo, y el del servidor quedó
  // de un envío anterior que la persona ya está corrigiendo. Mientras el envío viaja no se
  // muestra ninguno: el de antes ya no describe lo que está pasando.
  const aviso = pending ? null : (avisoDeProblemas(pendientes) ?? state.error);

  /**
   * Lo que la ONG había escrito, cuando el servidor no pudo tomar el pedido.
   *
   * Es la otra mitad del arreglo. `alEnviar` frena los envíos que no iban a salir, pero hay
   * rechazos que sólo el servidor conoce —la convocatoria cerrada, el cupo lleno, un pedido
   * repetido, el tope de envíos—: ahí la acción corre, y al terminar React vacía el formulario.
   * `form.reset()` no borra los campos: los devuelve a su valor por defecto, y corre después de
   * que React aplicó las props de este render. Así que con lo escrito puesto acá abajo como
   * `defaultValue` y `defaultChecked`, el reset restaura justamente lo que la persona completó.
   *
   * Por qué se eligió este camino y no interceptar el envío está en `lib/coverages/lo-escrito.ts`.
   */
  const escrito = state.valores;

  return (
    // `accentColor` pinta las tildes de los permisos con el color de la institución. Es una
    // propiedad del navegador: si el color no sirviera, la tilde vuelve sola a la del sistema.
    //
    // `noValidate` apaga los globos del navegador, y no es un descuido: eran justamente el
    // callejón. Con la validación nativa encendida, un campo obligatorio vacío hace que el
    // navegador se quede con el envío sin disparar `submit`, así que `alEnviar` no corría y en
    // iOS no aparecía ningún globo: un botón que no hacía nada. Los `required` siguen puestos
    // —los lee quien usa un lector de pantalla— y ahora el aviso lo da el formulario.
    <form
      action={formAction}
      onSubmit={alEnviar}
      noValidate
      className="space-y-6"
      style={estilo}
    >
      {intro ? (
        <p className="rounded-xl border border-[var(--fo-border)] bg-[var(--fo-surface)] p-4 text-sm leading-relaxed text-[var(--fo-text-secondary)]">
          {intro}
        </p>
      ) : null}

      <p className="text-xs text-[var(--fo-muted)]">
        Los campos con <span className="font-semibold">*</span> son obligatorios. El resto, sólo
        si lo tenés a mano.
      </p>

      {secciones.map((seccion, i) => (
        <fieldset key={seccion.key} className="fo-card space-y-5 p-5 sm:p-6">
          {/*
            El nombre accesible del grupo va en el `legend`, escondido a la vista: arriba se
            dibuja el mismo título con su número y su para qué, que es lo que ordena la lectura.
          */}
          <legend className="sr-only">{seccion.legend}</legend>
          <Etapa numero={i + 1} total={totalEtapas} titulo={seccion.legend} ayuda={seccion.hint} />
          <div className="space-y-4">
            {seccion.fields.map((campo) => (
              <Campo key={campo.key} campo={campo} escrito={escrito} />
            ))}
          </div>
        </fieldset>
      ))}

      <fieldset className="fo-card space-y-5 p-5 sm:p-6">
        <legend className="sr-only">Permisos</legend>
        <Etapa
          numero={totalEtapas}
          total={totalEtapas}
          titulo="Permisos"
          ayuda={`Leé cada uno. Los marcados con * son necesarios para que ${institutionName} pueda tomar el pedido.`}
        />
        <div className="space-y-4">
          {consents.map((c) => (
            <label
              key={c.kind}
              className="flex gap-3 rounded-lg border border-[var(--fo-border)] p-3 text-sm leading-relaxed"
            >
              {/*
                El tilde vuelve marcado si la persona lo había marcado y el servidor rechazó el
                envío. No es un permiso puesto de antemano —nunca llega marcado la primera vez—
                sino el propio clic de la persona, restaurado como el de cualquier otro campo: el
                rechazo no lo decidió ella, y hacerla volver a leer y tildar cuatro permisos por
                un cupo lleno es un castigo, no un recaudo. El registro legal no cambia: la fila
                del permiso, con su texto y su versión, la escribe el servidor en el envío que sí
                se toma, y ese envío empieza con un clic nuevo en «Enviar el pedido».
              */}
              <input
                type="checkbox"
                name={consentInputName(c.kind)}
                className="mt-0.5 size-5 shrink-0"
                required={c.required}
                defaultChecked={escrito?.[consentInputName(c.kind)] === "on"}
              />
              <span>
                <span className="font-medium">
                  {c.label}
                  {c.required ? " *" : ""}
                </span>
                <br />
                <span className="text-[var(--fo-muted)]">{c.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {aviso ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {aviso}
        </p>
      ) : null}

      {/*
        El cierre, antes del botón. Es lo último que se lee habiendo completado todo: el lugar
        del agradecimiento y de lo que conviene decir cuando la persona ya hizo su parte. Se
        repite en la pantalla de "listo, lo recibimos", que es cuando más se agradece leerlo.
      */}
      {outro ? <TextoDeCierre texto={outro} /> : null}

      {/*
        Con la marca cargada, el botón va con el color de la institución y el texto que se lee
        encima —blanco o negro, lo decide la luminancia y no una suposición—. Sin marca,
        `fo-btn-primary` deja el botón como el resto del sistema. `.fo-btn` a secas no pinta
        ningún fondo, así que sin la variante el botón venía transparente.
      */}
      <button
        type="submit"
        className="fo-btn fo-btn-primary min-h-12 w-full"
        disabled={pending}
        style={brand ? { background: brand.primary, color: brand.onPrimary } : undefined}
      >
        {pending ? "Enviando…" : "Enviar el pedido"}
      </button>
    </form>
  );
}

/**
 * Lleva a la vista y al foco el control que falta completar.
 *
 * Decir qué falta y no llevar ahí sigue dejando a la persona buscando entre veintiséis campos,
 * sobre todo en el teléfono, donde el aviso y el campo nunca están en la misma pantalla.
 *
 * `namedItem` devuelve el control, o una lista cuando el `name` es de un grupo de botones de
 * opción: ahí se enfoca el primero, que es donde empieza a leer un lector de pantalla. El scroll
 * va suave y el foco con `preventScroll` para que no salten los dos a la vez.
 */
function llevarElFocoA(formulario: HTMLFormElement, name: string) {
  const nodo = formulario.elements.namedItem(name) as HTMLElement | RadioNodeList | null;
  const control = nodo instanceof HTMLElement ? nodo : (nodo?.[0] as HTMLElement | undefined);
  if (!control) return;
  control.scrollIntoView({ behavior: "smooth", block: "center" });
  control.focus({ preventScroll: true });
}

/** El encabezado de una etapa: en qué paso va, cómo se llama y para qué sirve lo que pide. */
function Etapa({
  numero,
  total,
  titulo,
  ayuda,
}: {
  numero: number;
  total: number;
  titulo: string;
  ayuda: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--fo-accent-muted)] text-sm font-semibold text-[var(--fo-accent)]"
      >
        {numero}
      </span>
      <div className="min-w-0 space-y-0.5">
        <h2 className="text-base font-semibold leading-tight">
          {titulo}{" "}
          <span className="text-xs font-normal text-[var(--fo-muted)]">
            paso {numero} de {total}
          </span>
        </h2>
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">{ayuda}</p>
      </div>
    </div>
  );
}

// 16 px (`text-base`) y no el 14 px del resto del sistema: con menos, iOS hace zoom al tocar
// el campo. El borde de foco sale de `--fo-accent`, que el formulario pisa con el color de la
// institución cuando tiene uno.
const CLASES_CONTROL =
  "w-full min-h-11 rounded-lg border border-[var(--fo-border-strong)] bg-[var(--fo-bg-elevated)] px-3 py-2.5 text-base outline-none transition focus:border-[var(--fo-accent)] focus:ring-4 focus:ring-[var(--fo-accent-muted)]";

/**
 * Un campo del catálogo, dibujado según su tipo.
 *
 * Recibe el campo entero y no sus partes sueltas: la etiqueta, la ayuda, las opciones y el
 * estado son todos del mismo catálogo, y pasarlos de a uno era la forma de que algún día
 * quedara uno afuera. Los de elección se van por su propio camino porque no son un `input`
 * sino un grupo de controles con su nombre accesible.
 *
 * `escrito` es lo que vuelve del servidor cuando el envío no se pudo tomar. Va como valor por
 * defecto del control, que es a lo que React devuelve el formulario al terminar la acción.
 */
function Campo({ campo, escrito }: { campo: ResolvedRequestField; escrito?: LoEscrito }) {
  const obligatorio = campo.state === "OBLIGATORIO";
  const puesto = escrito?.[campo.key];
  if (campo.input === "choice") {
    return <CampoEleccion campo={campo} required={obligatorio} escrito={escrito} />;
  }
  /*
    La dirección es el único campo del catálogo que no es sólo texto: además de escribirse, se
    puede marcar en un mapa. El control vive en `components/coberturas/ubicacion-del-evento.tsx`
    y manda el mismo `name` que mandaba el `input` de antes, más `latitude` y `longitude`.

    Se reconoce por la clave y no por un tipo nuevo en el catálogo a propósito: el `input` del
    catálogo describe la forma del control, y los otros dos consumidores del catálogo —el
    servidor que valida y la pantalla de configuración— siguen tratando la dirección como el
    texto que es. Si el campo está oculto, esta rama ni se alcanza (`visibleRequestSections` ya
    lo sacó) y el servidor descarta cualquier punto que igual llegue.
  */
  if (campo.key === "addressLine") {
    return (
      <UbicacionDelEvento
        name={campo.key}
        label={campo.label}
        hint={campo.hint}
        required={obligatorio}
        clasesControl={CLASES_CONTROL}
        direccionInicial={puesto}
        latitudInicial={escrito?.latitude}
        longitudInicial={escrito?.longitude}
      />
    );
  }
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">
        {campo.label}
        {obligatorio ? " *" : ""}
      </span>
      {campo.hint ? <Ayuda texto={campo.hint} /> : null}
      {campo.input === "textarea" ? (
        <textarea
          name={campo.key}
          rows={3}
          className={CLASES_CONTROL}
          required={obligatorio}
          defaultValue={puesto}
        />
      ) : (
        <input
          name={campo.key}
          type={campo.input}
          className={CLASES_CONTROL}
          required={obligatorio}
          defaultValue={puesto}
        />
      )}
    </label>
  );
}

/** La ayuda de un campo: por qué se pregunta, en las palabras de quien lo lee. */
function Ayuda({ texto }: { texto: string }) {
  return (
    <span className="block text-xs leading-relaxed text-[var(--fo-muted)]">{texto}</span>
  );
}

/**
 * Un campo de elección: una respuesta entre varias, y "Otros" con su texto libre.
 *
 * Botones de opción y no una lista desplegable: en el teléfono, un desplegable esconde las
 * respuestas hasta que se toca, y acá las respuestas son la pregunta —"con restricciones" y
 * "no suban ninguna foto" no significan lo mismo ni por asomo—. Toda la fila es tocable, no
 * sólo el círculo.
 *
 * El `required` va en cada opción del grupo: es como el navegador entiende "elegí una de
 * estas". Igual el control que manda es el del servidor, que valida contra la misma lista.
 *
 * El renglón para aclarar aparece recién cuando se elige una respuesta que lo pide: mostrarlo
 * siempre es ofrecer un campo que la mayoría no tiene que completar, y esconderlo del todo es
 * pedir una aclaración sin dónde escribirla. **Qué respuestas lo piden es del catálogo, no de
 * esta pantalla**: antes sólo lo abría "Otros", y "pueden subir fotos, pero con restricciones"
 * terminaba en una etiqueta que mandaba a la ONG a elegir "Otros" para poder escribirlas —con lo
 * que la respuesta real se perdía y el permiso de difusión quedaba sin otorgar—.
 */
function CampoEleccion({
  campo,
  required,
  escrito,
}: {
  campo: ResolvedRequestField;
  required: boolean;
  escrito?: LoEscrito;
}) {
  // Arranca en lo que vuelva del servidor: así, cuando la respuesta llega sin pasar por el
  // navegador —un envío sin JavaScript—, el renglón para aclarar aparece ya abierto con lo que
  // la persona había escrito, y no vacío al lado de una respuesta elegida.
  const [elegida, setElegida] = useState(escrito?.[campo.key] ?? "");
  const opciones = requestFieldOptions(campo);
  const detalle = choiceOptionDetail(campo, elegida);

  return (
    <fieldset className="block space-y-1.5">
      <legend className="text-sm font-medium">
        {campo.label}
        {required ? " *" : ""}
      </legend>
      {campo.hint ? <Ayuda texto={campo.hint} /> : null}
      <div className="space-y-2 pt-1">
        {opciones.map((opcion) => (
          <label
            key={opcion.value}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-[var(--fo-border)] p-3 text-base leading-relaxed has-[:checked]:border-[var(--fo-accent)]"
          >
            {/*
              `defaultChecked` y no `checked`: la respuesta elegida es la única cosa del
              formulario que además se perdía al mandarla de nuevo. React no sincroniza el valor
              por defecto de un control que maneja él (`checked`), así que el reset del final de
              la acción devolvía el grupo a «ninguna elegida» —y el `FormData` del siguiente
              intento salía sin la respuesta, aunque en la pantalla el renglón para aclarar
              siguiera abierto—. Marcándolo así, el valor por defecto acompaña a cada clic y el
              reset deja elegida la misma respuesta. `elegida` queda sólo para saber si hay que
              dibujar el renglón para aclarar.
            */}
            <input
              type="radio"
              name={campo.key}
              value={opcion.value}
              defaultChecked={elegida === opcion.value}
              onChange={() => setElegida(opcion.value)}
              className="mt-0.5 size-5 shrink-0"
              required={required}
            />
            <span>{opcion.label}</span>
          </label>
        ))}
        {detalle ? (
          // La etiqueta va a la vista y no sólo como `aria-label`: el `placeholder` desaparece
          // en cuanto se escribe la primera letra, y con él el asterisco que decía que esto
          // había que completarlo.
          <label className="block space-y-1.5 pt-1">
            <span className="text-sm font-medium">
              {detalle.prompt}
              {detalle.required ? " *" : ""}
            </span>
            <input
              name={requestFieldOtherInputName(campo.key)}
              type="text"
              className={CLASES_CONTROL}
              defaultValue={escrito?.[requestFieldOtherInputName(campo.key)]}
              maxLength={OTHER_TEXT_MAX_LENGTH}
              required={detalle.required}
            />
          </label>
        ) : null}
      </div>
    </fieldset>
  );
}

/**
 * El cierre que escribió la institución.
 *
 * Se respetan los renglones tal como los escribió —`whitespace-pre-line`— porque casi siempre
 * son varios párrafos cortos: un agradecimiento escrito de corrido deja de leerse.
 */
function TextoDeCierre({ texto }: { texto: string }) {
  return (
    <p className="whitespace-pre-line rounded-xl border border-[var(--fo-border)] bg-[var(--fo-surface)] p-4 text-sm leading-relaxed text-[var(--fo-text-secondary)]">
      {texto}
    </p>
  );
}

/**
 * Lo que la ONG recibe a cambio.
 *
 * Es el único momento del circuito en que quien pidió se lleva algo, y hasta acá era un párrafo.
 * El número va grande y con un botón para copiarlo porque es lo que después le va a dar a la
 * institución cuando pregunte por su pedido; y abajo dice qué va a pasar, para que nadie se
 * quede esperando una respuesta que no sabe por dónde llega.
 *
 * Si el portapapeles falla —o el navegador no lo permite— el número igual está a la vista para
 * copiarlo a mano: no se muestra un error por algo que la persona puede resolver sola.
 */
function SolicitudRecibida({
  mensaje,
  publicCode,
  institutionName,
  outro,
  brand,
}: {
  mensaje: string;
  publicCode: string | null;
  institutionName: string;
  outro: string | null;
  brand: CoverageBrand | null;
}) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    if (!publicCode) return;
    try {
      await navigator.clipboard.writeText(publicCode);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  }

  return (
    <section className="fo-card space-y-6 p-6">
      <div className="space-y-2">
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-full text-xl"
          style={{
            background: brand?.soft ?? "var(--fo-success-soft)",
            color: brand?.primary ?? "var(--fo-success)",
          }}
        >
          ✓
        </span>
        <h2 className="text-xl font-semibold tracking-tight">Listo, lo recibimos</h2>
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">{mensaje}</p>
      </div>

      {publicCode ? (
        <div className="space-y-3 rounded-xl border border-dashed border-[var(--fo-border-strong)] p-4 text-center">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--fo-muted)]">
            Tu número de pedido
          </p>
          <p className="select-all text-3xl font-bold tabular-nums tracking-tight">{publicCode}</p>
          <button type="button" onClick={copiar} className="fo-btn fo-btn-secondary min-h-11 w-full">
            {copiado ? "¡Copiado!" : "Copiar el número"}
          </button>
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Qué pasa ahora</h3>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[var(--fo-text-secondary)]">
          <li>
            El número también te llega por correo, a la dirección que dejaste, con un enlace para
            seguir el pedido cuando quieras.
          </li>
          <li>Alguien de {institutionName} lo revisa.</li>
          <li>Te escribimos con una respuesta, sea cual sea.</li>
        </ol>
        <p className="text-xs leading-relaxed text-[var(--fo-muted)]">
          Si el correo no aparece, mirá en el correo no deseado antes de volver a enviar el
          pedido.
        </p>
      </div>

      {/*
        El mismo cierre que está al pie del formulario, otra vez acá. No es una repetición por
        descuido: al pie lo lee quien todavía está completando y tiene la cabeza en el próximo
        campo; acá lo lee alguien que ya terminó. Es el momento en que más se agradece leerlo.
      */}
      {outro ? <TextoDeCierre texto={outro} /> : null}
    </section>
  );
}
