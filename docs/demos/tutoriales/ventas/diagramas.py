# Gráficos del cuaderno de estudio (HTML/CSS con los colores del tema).
# Cada clave es el código de la clase después de cuyo título se inserta.

RECORRIDO = """
<figure class="fig" aria-label="El recorrido de una venta">
  <ol class="flow">
    <li><b>Consulta</b><span>«info», «¿precio?»</span></li>
    <li><b>Calificar</b><span>fecha, invitados, quién decide</span></li>
    <li><b>Entrevista</b><span>videollamada o estudio</span></li>
    <li><b>Propuesta y precio</b><span>con su historia</span></li>
    <li><b>Objeciones</b><span>escuchar, preguntar, responder</span></li>
    <li class="hl"><b>Seña</b><span>la venta termina acá</span></li>
    <li><b>Seguimiento</b><span>días 2, 7 y 12</span></li>
  </ol>
  <figcaption>El recorrido de una venta. Cada módulo del curso trabaja uno de estos pasos.</figcaption>
</figure>
"""

FIGS = {
"V01": """
<figure class="fig" aria-label="Tres maneras de atender una consulta">
  <div class="cols3">
    <div class="card dim"><b>Despachante</b><p>Contesta lo que le preguntan: «sale tanto».</p><small>Pierde por no conectar</small></div>
    <div class="card dim"><b>Vendedor insistente</b><p>Presiona: «aprovechá, es hoy».</p><small>Pierde por empujar</small></div>
    <div class="card on"><b>Closer</b><p>Pregunta, escucha y propone.</p><small>Gana porque el cliente se siente entendido</small></div>
  </div>
  <figcaption>Tres maneras de atender la misma consulta.</figcaption>
</figure>""",

"V02": """
<figure class="fig" aria-label="Las tres capas de lo que compra el cliente">
  <div class="layers">
    <div class="l3"><span>Emoción · tranquilidad, orgullo, nostalgia</span>
      <div class="l2"><span>Resultado · la fiesta contada de principio a fin</span>
        <div class="l1"><span>Producto · horas, fotos, álbum</span></div>
      </div>
    </div>
  </div>
  <figcaption>Quien vende el producto compite por precio. Quien vende la emoción compite por confianza.</figcaption>
</figure>""",

"V03": """
<figure class="fig" aria-label="Balanza de precio y valor">
  <svg viewBox="0 0 520 210" class="svg" role="img">
    <line x1="260" y1="60" x2="260" y2="190" class="s-line" stroke-width="6"/>
    <path d="M220 195 L300 195 L260 175 Z" class="s-fill"/>
    <g transform="rotate(9 260 60)">
      <line x1="90" y1="60" x2="430" y2="60" class="s-line" stroke-width="6"/>
      <line x1="120" y1="60" x2="120" y2="100" class="s-thin"/>
      <line x1="400" y1="60" x2="400" y2="100" class="s-thin"/>
      <rect x="60" y="100" width="120" height="44" rx="8" class="s-box"/>
      <text x="120" y="128" class="s-t" text-anchor="middle">Precio</text>
      <rect x="340" y="100" width="120" height="44" rx="8" class="s-acc"/>
      <text x="400" y="128" class="s-ta" text-anchor="middle">Valor</text>
    </g>
  </svg>
  <figcaption>Si el valor que percibe el cliente pesa más que el precio, le parece barato. Si pesa menos, le parece caro: aunque sea el mismo número.</figcaption>
</figure>
<figure class="fig" aria-label="Las cuatro palancas del valor">
  <div class="grid2">
    <div class="card on"><small>Sube el valor</small><b>1 · El resultado que imagina</b><p>Mostrale un álbum terminado de una fiesta parecida.</p></div>
    <div class="card on"><small>Sube el valor</small><b>2 · La seguridad de lograrlo</b><p>Testimonios, años de trabajo, contrato claro.</p></div>
    <div class="card warn"><small>Baja el valor</small><b>3 · El tiempo de espera</b><p>Decile cuándo recibe un adelanto de fotos.</p></div>
    <div class="card warn"><small>Baja el valor</small><b>4 · El esfuerzo y el riesgo</b><p>Nos ocupamos de todo, cuotas, plan B si llueve.</p></div>
  </div>
  <figcaption>Antes de bajar el precio, preguntate cuál de las cuatro palancas no moviste.</figcaption>
</figure>""",

"V06": """
<figure class="fig" aria-label="Escalera de compromisos">
  <ol class="stairs">
    <li style="--i:0">«¿Te puedo hacer unas preguntas?»</li>
    <li style="--i:1">«¿Agendamos una llamada?»</li>
    <li style="--i:2">«¿Reservamos la fecha?»</li>
  </ol>
  <figcaption>Compromiso y coherencia: quien dice que sí a algo chico tiende a seguir diciendo que sí.</figcaption>
</figure>""",

"V07": """
<figure class="fig" aria-label="Tres paquetes mostrados del más completo al más simple">
  <div class="packs">
    <div class="pack"><small>Se muestra primero · es el ancla</small><b>Para siempre</b><div class="bar" style="--w:100%"></div><span>$400.000</span></div>
    <div class="pack rec"><small>Recomendado · el que más se vende</small><b>Toda la noche</b><div class="bar" style="--w:70%"></div><span>$280.000</span></div>
    <div class="pack"><small>El más simple</small><b>Esencial</b><div class="bar" style="--w:45%"></div><span>$180.000</span></div>
  </div>
  <figcaption>Ejemplo con montos inventados. El primer número que ve el cliente se vuelve su referencia.</figcaption>
</figure>""",

"V18": """
<figure class="fig" aria-label="Los cinco pasos de la entrevista con sus minutos">
  <div class="steps-bar">
    <div style="--f:3"><b>Conexión</b><span>3 min</span></div>
    <div style="--f:10" class="hl"><b>Descubrimiento</b><span>10 min</span></div>
    <div style="--f:5"><b>Presentación</b><span>5 min</span></div>
    <div style="--f:5"><b>Propuesta</b><span>5 min</span></div>
    <div style="--f:5"><b>Cierre</b><span>5 min</span></div>
  </div>
  <div class="talk"><div style="--w:70%">Habla el cliente · 70 %</div><div style="--w:30%">Vos · 30 %</div></div>
  <figcaption>El precio aparece recién en el cuarto paso. El ancho de cada bloque es proporcional a sus minutos.</figcaption>
</figure>""",

"V19": """
<figure class="fig" aria-label="Cuatro tipos de preguntas">
  <div class="grid2">
    <div class="card"><b>Situación</b><p>«¿Cuántos invitados son?»</p></div>
    <div class="card"><b>Sueño</b><p>«¿Qué momento no te querés perder?»</p></div>
    <div class="card"><b>Miedo</b><p>«¿Hay algo que te preocupe de las fotos?»</p></div>
    <div class="card on"><b>Importancia</b><p>«¿Por qué es tan importante para vos?»</p></div>
  </div>
  <figcaption>De los datos a lo que de verdad le importa. Anotá sus palabras exactas.</figcaption>
</figure>""",

"V24": """
<figure class="fig" aria-label="Método de cinco pasos para cualquier objeción">
  <ol class="flow small">
    <li><b>Escuchar</b><span>sin interrumpir</span></li>
    <li><b>Validar</b><span>«te entiendo»</span></li>
    <li><b>Preguntar</b><span>¿qué es lo que más te hace dudar?</span></li>
    <li><b>Responder</b><span>a esa duda, no a otra</span></li>
    <li class="hl"><b>Confirmar</b><span>¿eso te deja tranquila? → al cierre</span></li>
  </ol>
  <figcaption>Una objeción no es un no: es una duda que todavía no se resolvió.</figcaption>
</figure>""",

"V25": """
<figure class="fig" aria-label="Qué puede significar es caro">
  <div class="cols3">
    <div class="card"><b>No veo por qué vale eso</b><p>Volvé a lo que te dijo y conectalo con el paquete.</p></div>
    <div class="card"><b>Encontré algo más barato</b><p>Compará lo mismo con lo mismo (clase V27).</p></div>
    <div class="card"><b>No tengo ese dinero ahora</b><p>Cuotas o un paquete más simple. Nunca el mismo paquete más barato.</p></div>
  </div>
  <figcaption>Primero preguntá cuál de las tres es.</figcaption>
</figure>""",

"V33": """
<figure class="fig" aria-label="Calendario de seguimiento">
  <div class="timeline">
    <div class="tl-line"></div>
    <div class="tl" style="--x:0%"><b>Día 0</b><span>Mandás la propuesta</span></div>
    <div class="tl" style="--x:17%"><b>Día 2</b><span>Algo útil</span></div>
    <div class="tl" style="--x:58%"><b>Día 7</b><span>Novedad o pregunta</span></div>
    <div class="tl hl" style="--x:100%"><b>Día 12</b><span>Despedida</span></div>
  </div>
  <figcaption>Cada mensaje aporta algo. Nunca solo «¿y? ¿lo pensaste?».</figcaption>
</figure>""",

"F01": """
<figure class="fig" aria-label="Recorrido de una consulta en FOTOFFICE">
  <div class="fo">
    <div class="fo-in"><span>WhatsApp</span><span>Instagram</span><span>Formulario del sitio</span></div>
    <div class="fo-arrow" aria-hidden="true">↓</div>
    <div class="fo-box"><b>Bandeja</b><small>todo llega al mismo lugar</small></div>
    <div class="fo-arrow" aria-hidden="true">↓</div>
    <div class="fo-box"><b>El bot responde en segundos</b><small>pregunta fecha, horas e invitados y arma la cotización</small></div>
    <div class="fo-arrow" aria-hidden="true">↓</div>
    <div class="fo-box"><b>Daniel la aprueba por Telegram</b><small>sale al cliente por WhatsApp y correo, con el portfolio</small></div>
    <div class="fo-arrow" aria-hidden="true">↓</div>
    <div class="fo-box on"><b>Entrás vos</b><small>entrevista → propuesta → seña</small></div>
  </div>
  <figcaption>Si el bot tiene una duda, pasa el chat a una persona en cualquier momento.</figcaption>
</figure>""",
}

# Lo esencial de cada bloque, para repasar.
RECORDAR = {
"m1": ["Vender es ayudar a decidir: el cliente no tiene miedo de gastar, tiene miedo de equivocarse.",
       "Nadie compra fotos: compra una emoción (tranquilidad, orgullo, nostalgia).",
       "«Es caro» quiere decir «todavía no veo por qué vale eso»."],
"m2": ["Primero se siente, después se piensa: mostrá antes de cotizar.",
       "Los paquetes se muestran del más completo al más simple.",
       "La escasez se usa solo si es verdad: la fecha es una sola."],
"m3": ["Pocas fotos, por tipo de evento y contando una historia.",
       "El portfolio se manda con contexto y una pregunta.",
       "Para pagar menos se saca algo del paquete; el precio de tu trabajo no baja."],
"m4": ["Ninguna consulta sin respuesta el mismo día.",
       "Primera respuesta: saludo, felicitación, una o dos preguntas, y lo que viene.",
       "Preguntá quién decide, y proponé dos horarios para la entrevista."],
"m5": ["Cinco pasos: conexión, descubrimiento, presentación, propuesta, cierre.",
       "El cliente habla el 70 % del tiempo. Anotá sus palabras.",
       "Decí el precio seguro, con la forma de pago, y callate."],
"m6": ["Escuchar, validar, preguntar, responder, confirmar.",
       "«Si resolvemos esto, ¿reservamos la fecha?» encuentra la objeción real.",
       "Nunca hables mal de otro fotógrafo ni discutas."],
"m7": ["Si no pedís el sí, casi nunca llega solo.",
       "Sin seña no hay reserva: tené listo el link de pago.",
       "Seguimiento a los 2, 7 y 12 días, siempre aportando algo."],
"m8": ["Respondé rápido, preguntá antes de cotizar y llevá a la entrevista.",
       "Encontrá lo que solo vos podés ofrecerle a ese cliente.",
       "Escribí tu propio guion y practicalo en voz alta."],
"f": ["Antes de escribir, leé todo lo que el bot ya habló.",
      "Tomá el chat, personalizá y llevá a la entrevista.",
      "Cotización «Vista» sin respuesta: es el mejor momento para escribir."],
}
