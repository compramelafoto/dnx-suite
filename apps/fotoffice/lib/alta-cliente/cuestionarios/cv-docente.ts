import type { Cuestionario } from "../tipos";

/**
 * Cuestionario para armar el currículum de una persona que enseña arte y quiere presentar un
 * taller (centros culturales, municipios, escuelas). Lo estrenó Belén Saldaña con su taller de
 * Dibujo; por eso el tono es cariñoso. Los datos ya conocidos NO van acá: se cargan como
 * respuestas en la fila del enlace, para que la persona sólo los confirme.
 */
export const CUESTIONARIO_CV_DOCENTE: Cuestionario = {
  clave: "cv-docente-v1",
  titulo: "Tu currículum",
  bienvenida:
    "Con esto armamos tu currículum para presentar el taller. Ya dejamos cargado lo que sabíamos: corregí lo que haga falta. Escribí como te salga, sin preocuparte por la redacción, que de eso nos ocupamos nosotros. Si no te acordás de una fecha exacta, poné el año aproximado. Se guarda solo y podés completarlo en varias veces.",
  despedida:
    "Con esto armamos tu currículum y te lo mostramos antes de mandarlo. Si te acordás de algo más, podés seguir completando: se guarda solo.",
  secciones: [
    {
      id: "datos",
      titulo: "Tus datos",
      intro: "Lo que va en el encabezado. No hace falta poner DNI ni domicilio.",
      preguntas: [
        { id: "nombre", titulo: "¿Cómo querés que figure tu nombre?", tipo: "texto", obligatoria: true },
        { id: "telefono", titulo: "Teléfono", ayuda: "La convocatoria pide uno de contacto.", tipo: "telefono", obligatoria: true },
        { id: "correo", titulo: "Correo que querés mostrar", tipo: "email", obligatoria: true },
        { id: "ciudad", titulo: "Ciudad", tipo: "texto" },
        { id: "redes", titulo: "Página y redes que querés mostrar", tipo: "parrafo" },
        { id: "foto", titulo: "Una foto tuya que te guste", ayuda: "Es opcional. Mejor si se te ve la cara con buena luz.", tipo: "fotos", maximo: 3 },
      ],
    },
    {
      id: "formacion",
      titulo: "Lo que estudiaste",
      preguntas: [
        {
          id: "estudios",
          titulo: "Carreras y profesorados",
          ayuda: "Un renglón por carrera. También suman las que están en curso o sin terminar.",
          tipo: "lista",
          obligatoria: true,
          textoAgregar: "Agregar otra carrera",
          campos: [
            { id: "titulo", titulo: "Carrera o título", tipo: "texto" },
            { id: "institucion", titulo: "Dónde", tipo: "texto" },
            {
              id: "estado",
              titulo: "¿Cómo está?",
              tipo: "opcion",
              opciones: [
                { valor: "terminada", etiqueta: "Terminada, con título" },
                { valor: "titulo_en_tramite", etiqueta: "Terminada, título en trámite" },
                { valor: "en_curso", etiqueta: "En curso" },
                { valor: "incompleta", etiqueta: "Sin terminar" },
              ],
            },
            { id: "anios", titulo: "Año en que terminaste, o años de cursada", tipo: "texto" },
          ],
        },
        {
          id: "cursos",
          titulo: "Cursos, talleres y capacitaciones que hiciste",
          ayuda: "Dibujo, acuarela, arte, educación, inclusión, lo que sientas que te formó. También con artistas o docentes particulares.",
          tipo: "lista",
          textoAgregar: "Agregar otro curso",
          campos: [
            { id: "curso", titulo: "Curso o taller", tipo: "texto" },
            { id: "donde", titulo: "Dónde o con quién", tipo: "texto" },
            { id: "anio", titulo: "Año", tipo: "texto" },
          ],
        },
      ],
    },
    {
      id: "experiencia",
      titulo: "Tu experiencia",
      preguntas: [
        {
          id: "escuelas",
          titulo: "Escuelas e instituciones donde das o diste clases",
          ayuda: "De la más nueva a la más vieja. Sumá también las de Educación Especial.",
          tipo: "lista",
          textoAgregar: "Agregar otra escuela",
          campos: [
            { id: "institucion", titulo: "Escuela o institución", tipo: "texto" },
            { id: "tarea", titulo: "Qué das o qué hacías", tipo: "texto" },
            { id: "desde", titulo: "Desde (año)", tipo: "texto" },
            { id: "hasta", titulo: "Hasta (año, o «actualidad»)", tipo: "texto" },
          ],
        },
        {
          id: "talleres",
          titulo: "Talleres de dibujo, acuarela o arte que diste",
          ayuda: "Presenciales o en línea, propios o en otros espacios. Es lo que más va a mirar el centro cultural.",
          tipo: "lista",
          textoAgregar: "Agregar otro taller",
          campos: [
            { id: "taller", titulo: "Taller", tipo: "texto" },
            { id: "lugar", titulo: "Dónde", tipo: "texto" },
            { id: "cuando", titulo: "Desde y hasta cuándo", tipo: "texto" },
            { id: "para_quienes", titulo: "Para quiénes y cuántas personas, más o menos", tipo: "texto" },
          ],
        },
        {
          id: "proyecto_propio",
          titulo: "Contanos de tu proyecto propio",
          ayuda: "Cuándo empezó, qué hacés ahí y qué te enorgullece.",
          tipo: "parrafo",
        },
        {
          id: "otras_experiencias",
          titulo: "Otras experiencias que quieras sumar",
          ayuda: "Proyectos en la escuela, voluntariados, murales, ferias, charlas, otros trabajos.",
          tipo: "parrafo",
        },
      ],
    },
    {
      id: "obra",
      titulo: "Tu obra",
      intro: "Si no expusiste nunca, no pasa nada: esta parte es opcional.",
      preguntas: [
        {
          id: "muestras",
          titulo: "Muestras, ferias, publicaciones o premios",
          tipo: "lista",
          textoAgregar: "Agregar otra",
          campos: [
            { id: "nombre", titulo: "Nombre", tipo: "texto" },
            { id: "lugar", titulo: "Dónde", tipo: "texto" },
            { id: "anio", titulo: "Año", tipo: "texto" },
          ],
        },
        { id: "tecnicas", titulo: "¿Con qué técnicas y materiales trabajás?", tipo: "parrafo", placeholder: "Acuarela, microfibra, lápiz…" },
        {
          id: "fotos_obra",
          titulo: "Fotos de tus dibujos o de tus clases",
          ayuda: "Hasta 8, las que más te gusten. Si se ve la cara de alguien, que esa persona esté de acuerdo.",
          tipo: "fotos",
          maximo: 8,
        },
      ],
    },
    {
      id: "vos",
      titulo: "Sobre vos",
      intro: "Con dos o tres frases alcanza. Nosotros lo redactamos.",
      preguntas: [
        { id: "por_que", titulo: "¿Por qué enseñás a dibujar?", tipo: "parrafo", obligatoria: true },
        { id: "como_ensena", titulo: "¿Cómo son tus clases? ¿Qué se lleva una persona que va?", tipo: "parrafo" },
        { id: "otros_saberes", titulo: "Idiomas, programas u otros saberes que quieras mostrar", tipo: "texto" },
        { id: "no_poner", titulo: "¿Hay algo que prefieras que no aparezca?", tipo: "parrafo" },
      ],
    },
    {
      id: "taller",
      titulo: "El taller",
      intro: "Lo último: confirmar cómo lo vamos a presentar.",
      preguntas: [
        {
          id: "propuesta_ok",
          titulo: "La propuesta es: 3 etapas (inicial, intermedia y avanzada), 12 clases por etapa, una por semana de 2 horas, hasta 15 participantes. ¿Te gusta así?",
          tipo: "opcion",
          obligatoria: true,
          opciones: [
            { valor: "si", etiqueta: "Sí, así está bien" },
            { valor: "cambios", etiqueta: "Le cambiaría algo" },
          ],
        },
        { id: "propuesta_cambios", titulo: "¿Qué le cambiarías?", tipo: "parrafo", mostrarSi: { pregunta: "propuesta_ok", igualA: "cambios" } },
        { id: "disponibilidad", titulo: "¿Qué días y horarios podrías darlo?", tipo: "parrafo", placeholder: "Martes y jueves a la tarde, sábados a la mañana…" },
        { id: "verano", titulo: "¿Te gustaría ofrecer también una versión corta de verano, de 4 encuentros?", tipo: "si_no" },
        {
          id: "correo_envio",
          titulo: "¿Desde qué correo mandamos la propuesta?",
          tipo: "opcion",
          conOtro: true,
          opciones: [
            { valor: "propio", etiqueta: "Desde el mío, el que puse al principio" },
            { valor: "daniel", etiqueta: "Desde el de Daniel" },
          ],
        },
        { id: "algo_mas", titulo: "¿Algo más que quieras contarnos?", tipo: "parrafo" },
      ],
    },
  ],
};
