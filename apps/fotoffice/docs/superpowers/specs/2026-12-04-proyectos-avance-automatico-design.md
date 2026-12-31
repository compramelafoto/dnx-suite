# Etapa 4 de Proyectos: avance automático

Fecha: 04/12/2026. Plan general: etapas 0–7 de Proyectos (memoria `project_fotoffice_proyectos_por_grupos`).
Daniel dijo «seguí con la 4» y antes «implementá todo»: las decisiones de este documento son mías y
están marcadas como tales.

## Para qué

Que el trabajo se mueva solo cuando pasa algo que FOTOFFICE ya sabe: pasó el día del evento, DNX FLUX
terminó el backup o subió las fotos editadas, se publicó la galería, el cliente eligió sus fotos o
aprobó el álbum. Así nadie tiene que acordarse de mover la tarjeta, y con la etapa 3 el que sigue
recibe el «Te toca» en el momento justo (por ejemplo: el cliente eligió → le llega al diseñador).

## Cómo está hoy

- Ya existe un motor de reglas por etapa (`FotofficeStageRule` + `notificarEvento` en
  `lib/circuitos/eventos.ts`): «Avanza sola a esta etapa cuando…». Mueve sólo hacia adelante, como
  «Sistema», y el mismo hecho con la misma referencia no mueve dos veces (`FotofficeProcessedEvent`).
- La pantalla (Configuración → Circuitos, en cada etapa) ya muestra las casillas. Hoy sólo las usan
  las consultas (cotización enviada/aceptada). «DNX FLUX terminó el backup» y «Se publicó la galería»
  aparecen como «Todavía no conectado».
- En los circuitos de Eventos de DNX todas las etapas son grises, así que el avance por fase
  (`moverAFase`, del laboratorio) no sirve: hace falta decir la etapa exacta. Eso es justo lo que hace
  la regla por etapa.
- DNX FLUX ya habla con FOTOFFICE (`/api/flux/v1`): busca los proyectos del pedido y sube las fotos
  editadas a la galería del proyecto.

## Qué se construye

1. **Hechos de trabajo** (nuevos en `EVENTOS`), cada uno conectado a su origen:
   | Hecho | Texto en pantalla | Cuándo ocurre | A qué trabajos |
   |---|---|---|---|
   | `EVENTO_REALIZADO` | Pasó el día del evento | Todas las mañanas (cron de las 8), para los trabajos cuyo `eventDate` ya pasó | El trabajo |
   | `BACKUP_TERMINADO` | DNX FLUX terminó el backup | DNX FLUX avisa al terminar la copia a la nube | Los trabajos del pedido |
   | `FOTOS_SUBIDAS` | DNX FLUX subió las fotos editadas | DNX FLUX avisa al terminar de subir a la galería | El trabajo de la galería |
   | `GALERIA_PUBLICADA` | Se publicó la galería | Al publicar una galería del trabajo | El trabajo de la galería |
   | `SELECCION_ENVIADA` | El cliente envió su selección | El cliente envía su elección en la galería (también al pagar fotos extra) | El trabajo de la galería **y los otros trabajos del mismo pedido** (el fotolibro espera esa elección) |
   | `ALBUM_APROBADO` | El cliente aprobó el álbum | El cliente aprueba la prueba de álbum | El trabajo de la galería |
   | `ALBUM_CAMBIOS` | El cliente pidió cambios en el álbum | El cliente pide cambios | El trabajo de la galería |
2. **Pantalla**: en cada etapa se ven sólo los hechos que corresponden (los de consultas en los
   circuitos de venta, los de trabajo en los demás), sin la marca «Todavía no conectado».
3. **«Te toca»**: cuando un hecho de un solo trabajo lo mueve y cambia de responsable, el nuevo
   responsable recibe el correo de la etapa 3. El cron del día del evento no avisa uno por uno: lo
   cubre el resumen de las 8, que corre después del avance.
4. **DNX FLUX**: endpoint `POST /api/flux/v1/proyectos/hechos` con `{ pedido | proyectoId, hecho }`
   (sólo `BACKUP_TERMINADO` y `FOTOS_SUBIDAS`), y DNX FLUX lo llama al terminar cada paso. Si falla, el
   pedido de DNX FLUX sigue igual (sólo se pierde el avance automático).

## Decisiones mías

- Reusar el motor de reglas existente: sin tablas nuevas ni migración.
- Los hechos de galería mueven sólo el trabajo dueño de la galería, salvo la selección del cliente,
  que también mueve los otros trabajos del mismo pedido. Si no, publicar la galería de la cobertura
  movería el fotolibro, que escucha «Se publicó la galería» para su propia prueba.
- Los trabajos suspendidos y los «para revisar» (viejos de Alboom) no se mueven solos.
- Sin reglas cargadas: todo sigue igual hasta que Daniel marque las casillas. Le propongo cargar las
  de DNX (ver abajo) y lo hago si dice que sí.
- Las rondas siguientes del álbum (corregir → volver a mostrar) no mueven hacia atrás: el motor nunca
  retrocede. El ida y vuelta de correcciones se sigue moviendo a mano.

## Propuesta para los circuitos de DNX (no se carga sin su sí)

- Cobertura de fotografía / Sesión: «Descarga / Backup» ← pasó el día del evento; «Edición» ← DNX FLUX
  terminó el backup; «Publicación de galería» ← DNX FLUX subió las fotos editadas; la etapa siguiente
  ← se publicó la galería.
- Video: «Descarga/Backup» ← pasó el día del evento.
- Fotolibro: «Diseño de fotolibro» ← el cliente envió su selección; «Esperar aprobación» ← se publicó
  la galería; «Corregir diseño» ← pidió cambios; «Aprobación final» o «Envío a impresión» ← aprobó.

## Fuera de alcance

Enlaces de YouTube y Drive (etapa 6). Cuestionarios (etapa 5). Abrir solo el trabajo de fotolibro
cuando el cliente elige (hoy el fotolibro ya nace como trabajo del pedido).

## Cómo se prueba

- Motor (base en memoria): cada hecho mueve a la etapa con la regla; no retrocede; no mueve dos veces;
  la selección mueve también los trabajos hermanos del pedido; suspendidos y «para revisar» no.
- Cron: sólo trabajos con fecha pasada, abiertos, no suspendidos ni para revisar.
- Endpoint de DNX FLUX: clave inválida, hecho inválido, pedido sin trabajos.
- En producción: marcar una regla en un circuito de prueba, publicar una galería y ver el movimiento.
