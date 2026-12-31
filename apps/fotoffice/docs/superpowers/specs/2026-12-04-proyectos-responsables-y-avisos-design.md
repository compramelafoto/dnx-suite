# Etapa 3 de Proyectos: responsables por paso y avisos al equipo

Fecha: 04/12/2026. Plan general: etapas 0–7 de Proyectos (ver memoria `project_fotoffice_proyectos_por_grupos`).
Daniel pidió «implementá todo» sin otra ronda de preguntas: las decisiones de este documento son
mías y están marcadas como tales.

## Para qué

Que cada trabajo tenga en cada paso a alguien a cargo («lo tiene Sabi», «lo tiene Dani») y que esa
persona se entere sola cuando le toca algo y cuando se le atrasa, sin depender de mirar el tablero.

## Cómo está hoy

- El proyecto tiene un responsable (`FotofficeProyecto.ownerUserId`) que se copia al recorrido
  (`FotofficeJourney.ownerUserId`) al crearlo. Al avanzar de etapa no cambia.
- Las tareas modelo de cada etapa se asignan al responsable del recorrido. Las de la primera etapa
  nacen sin responsable, porque el recorrido se crea antes de copiarle el dueño (error).
- No hay ningún aviso al equipo en Proyectos: sólo el bloque «Mis tareas»/«Mis entregas» del inicio.
- Telegram es un solo chat por estudio (el de quien lo conectó): no sirve para avisar a una persona.

## Qué se construye

1. **Responsable por etapa (en el flujo).** `FotofficeStage.responsableUserId` (opcional). Se elige
   en Configuración del flujo, junto a los días de la etapa: «Responsable de esta etapa».
2. **Al entrar a una etapa** (crear, avanzar, retroceder, reabrir, cambiar de flujo) el recorrido
   pasa a la persona de la etapa. Si la etapa no tiene, o esa persona ya no es del equipo, vuelve al
   responsable del proyecto; si tampoco hay, queda el que estaba. Las tareas de la etapa nacen
   asignadas a ese mismo responsable (arregla el error de la primera etapa).
   - El cambio a mano («Asignar responsable» en el recorrido) dura hasta el próximo cambio de etapa.
   - Consultas usa el mismo motor: sin responsable por etapa no cambia nada para ellas.
3. **Aviso «Te pasaron un trabajo»**: correo interno a la persona que recibe el trabajo, cuando el
   responsable cambia por un movimiento o por una asignación a mano, salvo que se lo haya pasado ella
   misma. Dice qué trabajo, de qué cliente, en qué etapa, hasta cuándo, y trae el enlace.
4. **Resumen del día**: a las 8 de Buenos Aires, un correo a cada persona del equipo con sus trabajos
   atrasados, los que vencen hoy y mañana, y sus tareas atrasadas o de hoy. Sólo si tiene algo.
5. **Inicio: «Me toca ahora»**: bloque con los trabajos que hoy están a mi cargo (recorrido abierto de
   un proyecto con responsable = yo), atrasados primero, con la etapa y el vencimiento.

## Decisiones mías

- Canal: **correo** (ya existe y llega al celular). Telegram por persona queda fuera: necesita un
  vínculo por usuario que hoy no existe. Se puede sumar después sin cambiar las reglas.
- El responsable del proyecto (`ownerUserId`) sigue siendo «el responsable general» y es el respaldo
  cuando la etapa no tiene a nadie. El delegado no participa.
- No hay interruptor para apagar los avisos: sólo se manda cuando hay algo que hacer, a quien tiene
  correo y con Proyectos encendido. Si molesta, se agrega en Configuración.
- Los cambios en lote no mandan un correo por trabajo (para no inundar): el resumen del día los cubre.
- Sin datos sembrados: las etapas nacen sin responsable y todo funciona como hoy hasta que Daniel
  elija una persona en cada etapa.
- Proyectos suspendidos no entran en el resumen ni en «Me toca ahora».

## Fuera de alcance

Avance automático (etapa 4), avisos al cliente nuevos, Telegram por persona, permisos nuevos.

Quedan para más adelante (salieron de la revisión final):

- Reabrir un trabajo, cambiarlo de circuito o crearlo no manda el «Te toca»: el responsable lo ve en «Me toca ahora» y en el resumen del día.
- Los avances en lote o de sistema (importar la planilla, el cron que manda los pedidos al laboratorio, los pedidos de impresión) tampoco avisan uno por uno, para no mandar un correo por trabajo.
- El aviso le llega a quien es responsable aunque su rol no tenga «Ver» en Proyectos (hoy todos los roles del estudio lo tienen).
- Si el cron del resumen corriera dos veces el mismo día, mandaría el resumen dos veces (Vercel lo corre una vez).

## Cómo se prueba

- Funciones puras: quién queda a cargo al entrar a una etapa; qué entra en el resumen del día.
- Motor: mover/crear/reabrir con y sin responsable de etapa (base en memoria de `lib/circuitos`).
- Correos con `enviar` inyectado: no se avisa a quien se lo pasó a sí mismo, ni sin correo.
- En producción: elegir un responsable en una etapa de prueba, mover un trabajo y ver el correo y el
  bloque del inicio.
