# Historias automáticas de eventos en @dnxestudio y @dnxfotografia — diseño

Fecha: 2026-12-07 · Estado: aprobado por Daniel el 07/12 · App: FOTOFFICE (workspace «DNX Estudio»)

## 1. Qué se quiere y por qué

Daniel quiere que FOTOFFICE haga con los eventos de DNX Estudio lo mismo que CompramelaFoto
ya hace con sus álbumes: tomar fotos de cada evento y publicar solo, sin intervención, de 1 a 3
historias de Instagram por evento. Las historias salen **alternadas** entre @dnxestudio y
@dnxfotografia, etiquetan **siempre** a las dos cuentas y, si están cargados, a los
**proveedores de la fiesta** (salón, DJ, ambientación, maquillaje…).

Las piezas son **collages** y **videos cortos con música que va cambiando**, con diseños
variados y **muy llamativos**. Es una vidriera: mostrar trabajo real todos los días y que los
proveedores, al ser etiquetados, compartan.

Esta etapa es **sólo historias**. Los reels (uno por semana en cada cuenta) y los carruseles
vienen después, cuando las historias salgan bien; lo que se construya ahora (motor de video,
banco de música en la nube, diseños) tiene que servir para esa etapa.

**Permiso de los clientes:** Daniel confirmó (07/12) que sus clientes lo autorizan a usar las
fotos de **cualquier evento**. No hace falta un permiso por galería.

## 2. Objetivos, no objetivos y anti-objetivos

**Objetivos**
- Historias diarias, solas, de todos los eventos de DNX Estudio con galería de entrega.
- Dos formatos: collage (imagen 1080×1920) y video (1080×1920, 15–20 s, con música).
- Alternar cuentas y etiquetar siempre a las dos cuentas DNX y a los proveedores conocidos.
- Panel con vista previa, cola y veto (sacar una historia antes de que salga).
- Proveedores: se toman del cuestionario de quinceañeras/bodas y se pueden corregir o cargar a
  mano en cada galería.

**No objetivos (esta etapa)**
- Reels, carruseles, publicaciones en el feed, Facebook, TikTok.
- Otros workspaces de FOTOFFICE (queda preparado, pero sólo se enciende para DNX Estudio).
- Elegir fotos con inteligencia artificial de rostros o calidad estética fina.

**Anti-objetivos (sería un fracaso aunque funcione)**
- Diseños sobrios o repetidos: Daniel pidió explícitamente piezas **muy llamativas** y que
  varíen. Dos historias seguidas no pueden tener el mismo diseño ni la misma canción.
- Fotos feas: movidas, oscuras, ojos cerrados evidentes, fotos de detalle sin gente cuando
  hay mejores.
- Música cantada en castellano (Daniel no la quiere: instrumental o en inglés).
- Que dependa de que la Mac de Daniel esté prendida.
- Llenar la cuenta: demasiadas historias por día cansa a los seguidores.

## 3. Lo que ya existe y se reutiliza

| Pieza | Dónde | Uso aquí |
|---|---|---|
| Motor de publicación (cola, horarios, reintentos, cupo de Meta, bóveda de tokens) | `packages/social-publisher`, modelos `DnxSocialAccount`, `DnxSocialPublishRequest`, `…Attempt`, `…Log` | Igual que CLF. |
| Historias de álbumes de CLF (plan puro, cola, worker, panel, conexión por token del sistema) | `apps/compramelafoto/lib/social/*` (`album-stories-plan.ts`, `album-stories.ts`, `worker.ts`, `system-token-account.ts`, `connect-account.ts`, `story-photo-crop.ts`) | Molde. Se copia la forma, no se importa entre apps. Lo genérico (plan de horarios, conexión por token del sistema) conviene moverlo a `packages/social-publisher`. |
| Dibujo de piezas (plantillas como datos) | `@repo/design-studio`, `packages/social-pieces`, `packages/media-composition` | Collages. |
| Galerías de entrega | `FotofficeGaleria` / `FotofficeGaleriaFoto` (R2 privado de FOTOFFICE; `viewKey` 2048 px, `thumbKey` 480 px) | Fuente de fotos. Al 07/12/2026: 268 galerías `ENTREGA` `PUBLICADA` de DNX Estudio con ~175.000 fotos `LISTA` (traídas de Proof). |
| Cuestionarios de clientes (XV y bodas) | `apps/fotoffice/lib/cuestionarios/*`, tablas `FotofficeCuestionario` y `FotofficeCuestionarioEnvio` | Sección «Proveedores de la fiesta» (`prov_salon`, `prov_ambientacion`, `prov_dj`, `prov_360`, `prov_catering`, `prov_vestido`, `prov_maquillaje`, `prov_peluqueria`, `prov_zapatos`, `prov_planner`, `prov_mesa_dulce`, `prov_otros`). Al 07/12: **0 envíos**. Las respuestas cuelgan del **cliente**, no del evento. |
| Worker de video en la nube | Proyecto GCP `dnx-video-worker`, Cloud Run Jobs, `us-east1`, imagen en Artifact Registry, disparado por Cloud Scheduler; código en `apps/compramelafoto-workers/video` (ffmpeg) | Molde para el renderizador de videos de historias (job nuevo en el mismo proyecto GCP). |
| Banco de música propio (IA, con comprobantes) | Local `~/Movies/DNX Video/Banco de musica/`, Drive «DNX Banco de musica» (privada) | Música de los videos. Incluye 21 temas de XV y temas de boda. |
| Banco de efectos propio (leaks, destellos, grano, film burn, logo DNX con trazos…) | Local `~/Movies/DNX Video/Superposiciones DNX/`, Drive «DNX - Banco de efectos de video»; `efectos.py` (ffmpeg) | Superposiciones y transiciones de los videos. |

Cuentas (ver memoria `reference-meta-cuentas-dnx-estudio`): @dnxestudio (IG 17841411698803966,
página 340720999117999) y @dnxfotografia (IG 17841406371136701, página 1536487129734892).
**Ninguna está conectada** en la base de FOTOFFICE (`DnxSocialAccount` vacío en la rama
`development` del proyecto Neon `compramelafoto`, que es la producción de FOTOFFICE).

## 4. Enfoques considerados

1. **Todo en la nube, automático (ELEGIDO por Daniel el 07/12).** Collages en el servidor de
   FOTOFFICE (Vercel) con el motor de plantillas; videos en un job de Cloud Run con ffmpeg; banco
   de música y efectos copiados a un almacenamiento privado. Funciona con la Mac apagada; costo
   chico en Google (centavos por video). Es lo que más trabajo lleva, y sirve para reels después.
2. **Collages en la nube, videos en la Mac de Daniel** con `efectos.py`. Rápido y gratis, pero si
   la Mac duerme no salen videos (ya pasó con envíos programados locales). Descartado.
3. **Todo dentro de Vercel.** Las funciones cortan los procesos largos y los builds ya sufren por
   peso; un video con música y efectos no entra. Descartado.

## 5. Diseño

### 5.1 Qué eventos entran y en qué orden

- Galerías del workspace DNX Estudio con `kind = ENTREGA`, `status = PUBLICADA`, no archivadas,
  con **más de 50 fotos** `LISTA` de tipo `FOTO`.
- Entran **todos los tipos** (Daniel, 07/12: «cualquier evento no hay problema»), también sesiones
  y books. Interruptor por galería «Usar en historias» (encendido por defecto) para excluir alguna
  a mano; no hay que tocar nada antes de encender.
- Composición al 07/12 (por el nombre de la galería): 114 «Fotos de …» (tipo desconocido), 45 XV,
  ~28 bodas/parejas, 23 sesiones/books, 15 cumpleaños, 6 bautismos/comuniones y ~30 sueltas
  (eventos de empresa, graduaciones, actos). Ninguna tiene producto asociado.
- **Tipo de evento por galería** (XV, BODA, CUMPLE, SESION, BAUTISMO, EMPRESA, OTRO): campo nuevo,
  adivinado del nombre de la galería/proyecto al planificar y corregible en el panel. Sirve para
  elegir música, frases y diseños. Si es OTRO, se usan los neutros.
- Fechas: las 268 galerías tienen `FotofficeProyecto.eventDate` (2018-09 a 2026-12), así que el
  orden por fecha del evento funciona; «reciente» = publicada en FOTOFFICE en los últimos 30 días
  **y** con `eventDate` de los últimos 60 días (para que lo importado de Proof no cuente como
  nuevo).
- Orden: primero las galerías publicadas en los últimos 30 días (lo nuevo es lo que más vende),
  después las viejas, de la más reciente a la más vieja según `eventDate` del proyecto.
- Cada evento recibe **3 historias**, en días distintos (separadas al menos 2 días), con fotos
  distintas. Mezcla por evento: 2 collages + 1 video (decisión del redactor; ver §8).
- Ninguna foto se usa dos veces entre historias del mismo evento.

### 5.2 Cuentas, cupo y horarios

- Cada historia sale en **una** cuenta. Las del mismo evento se reparten entre las dos cuentas
  (p. ej. evento A: estudio, fotografía, estudio; evento B empieza por fotografía), y en el día
  cada cuenta recibe la mitad.
- Tope inicial: **5 historias por día por cuenta** (10 en total), en horarios fijos de hora
  argentina, configurables en el panel. Propuesta: 10, 12, 14, 17, 19, 21 h, usando 5 de los 6
  según el día. Con 268 eventos × 3 = 804 historias el atraso viejo se cubre en ~80 días; lo nuevo
  se adelanta.
- La cola se planifica con horizonte de 7 días, como en CLF.
- Etiquetas (`user_tags`): siempre @dnxestudio y @dnxfotografia (la cuenta que publica no se
  etiqueta a sí misma: se etiqueta a la otra) + proveedores del evento, hasta el máximo que
  permita Meta. Si Meta rechaza una cuenta, se quita sólo esa y se reintenta (igual que CLF).

### 5.3 Proveedores de la fiesta

- Tabla nueva **por galería**: `FotofficeGaleriaProveedor { galeriaId, rubro, nombre?, instagram?,
  origen (CUESTIONARIO|MANUAL), orden }`. Los `rubro` son los mismos 12 del cuestionario.
- **Se llena sola** desde el cuestionario: galería → proyecto → cliente →
  `FotofficeCuestionarioEnvio` respondido (el más reciente). De cada renglón `prov_*` se extrae una
  cuenta de Instagram si el texto la contiene (`@usuario`, `instagram.com/usuario`); si es sólo un
  nombre o teléfono, se guarda el nombre y la cuenta queda vacía (no se etiqueta).
- En las galerías viejas no hay cuestionario: si nadie los carga, **salen sin proveedores**,
  sólo con las dos cuentas DNX (Daniel lo aceptó el 07/12). No se importa de otras fuentes.
- Pestaña/caja «Proveedores» en la galería del panel: ver, corregir, agregar o quitar. Lo manual
  gana sobre lo del cuestionario y no se pisa al volver a leerlo.
- En los cuestionarios de fábrica (XV y bodas), cambiar la descripción de la sección «Proveedores
  de la fiesta» para pedir **la cuenta de Instagram (@…)**.
- El tag sólo se aplica si la cuenta existe (Meta lo valida al publicar).

### 5.4 Elección de fotos

Sin IA de rostros (la credencial de AWS Rekognition está caída y cuesta). Se hace en el worker de
Cloud Run, que ya tiene el original/vista a mano:
- Muestra de ~60 candidatas repartidas a lo largo de la galería (el orden de la galería sigue la
  cronología de la fiesta).
- Descarta: muy oscuras o quemadas (histograma), movidas/fuera de foco (varianza del laplaciano
  baja), casi duplicadas (hash perceptual) y archivos chicos.
- Prefiere: verticales para fotos solas, mezcla vertical/horizontal para collages, y variedad de
  momentos (inicio, ceremonia/entrada, baile, final).
- Recorte a 9:16 o al hueco del collage con punto de interés por **detección de caras liviana**
  dentro del worker (p. ej. OpenCV/YuNet, sin servicio externo); si no hay caras, centro con sesgo
  hacia el tercio superior.
- Se guarda qué fotos usó cada historia para no repetirlas.

### 5.5 Collages

- Familia de plantillas **propia de DNX**, distinta de la sobria de CLF: fondos de color y
  degradados, marcos, fotos inclinadas, polaroid, tira de película, recortes con formas, letras
  grandes, bandas, logos DNX. Mínimo **20 modelos** (combinación de distribución × paleta ×
  tipografía), de 1 a 5 fotos.
- Texto: frase corta que cambia (banco de frases por tipo de evento) + **nombre del evento**
  (aprobado 07/12): «XV de Jazmín», «Sofía y Franco». Si la galería se llama «Fotos de Nombre
  Apellido», va sólo el nombre de pila; **nunca apellidos**. Editable en el panel por galería. Logo de DNX Estudio o DNX Fotografía según la cuenta que publica.
- Zona segura de Instagram: ~250 px arriba y abajo sin texto ni logos.
- Rotación: nunca el mismo modelo en dos historias seguidas de la misma cuenta.
- Se dibujan en el servidor de FOTOFFICE con el motor de plantillas, o en el worker si el
  dibujo necesita fotos en alta (decisión del constructor; preferir un solo lugar).

### 5.6 Videos

- 1080×1920, 15–20 s, H.264 + AAC, 30 fps, bajo 30 MB (Meta admite historias de video de hasta
  60 s y 100 MB).
- 6–10 fotos que pasan con zoom/paneo suave (Ken Burns), cortes **al ritmo** de la música (se
  detectan los golpes del tema o se usa el BPM guardado), transiciones variadas (las 44 de
  `xfade`, barridos, destellos), superposiciones del banco (leaks, destellos, grano, film burn) y
  cierre con logo DNX con trazos.
- **Recetas** de video (≥ 8): combinación de ritmo, transiciones y superposiciones. Rotan como los
  collages; nunca la misma receta ni la misma canción dos veces seguidas en la misma cuenta.
- Banco al 07/12: 33 temas, todos instrumentales o cantados en inglés (los comprobantes lo
  confirman): 21 de XV en 7 estilos y 12 de boda (piano y cuerdas, pop/folk en inglés, rock
  nacional instrumental, latino instrumental). El BPM está en el nombre del archivo y el estilo en
  la carpeta; el índice se arma de ahí y de los comprobantes.
- **Nada de música en tendencia ni temas comerciales** (decidido 07/12): la biblioteca de
  Instagram no se puede usar por API y un tema comercial dentro del video arriesga silencios,
  bloqueos y castigos a la cuenta. Se usa sólo música propia.
- Ampliación del banco: tandas chicas y variadas (p. ej. 4–6 temas por tanda) con ElevenLabs, en
  estilos que suenen actuales (RKT, guaracha, house, pop en inglés…), sin gastar todos los
  créditos de una vez. Cada tanda la pide Daniel.
- Música: del banco propio, sólo instrumental o en inglés; elegida por tipo de evento (XV →
  carpetas «XV - …», boda → temas de boda; si no se sabe, estilos neutros). Fragmento de 15–20 s
  desde un punto alto del tema, con entrada y salida suaves.

### 5.7 Bancos en la nube

- Copiar música y efectos a un bucket/carpeta **privada** de R2 de FOTOFFICE
  (`social/banco/musica/…`, `social/banco/efectos/…`), con un índice JSON por pista: estilo,
  idioma (instrumental/inglés), BPM, duración, puntos de corte, comprobante.
- Nunca enlaces públicos (en Drive ya pasó compartir sin querer).
- Script local para sincronizar altas del banco (`rclone` → R2) y regenerar el índice.

### 5.8 Procesamiento y publicación

1. **Cron de planificación** (FOTOFFICE, 1 vez al día, 07:30 ART): elige eventos, arma la cola de
   los próximos días (cuenta, horario, formato, fotos elegidas pendientes) y crea las historias en
   estado `PREPARANDO`.
2. **Job de Cloud Run `dnx-historias`** (proyecto GCP `dnx-video-worker`), disparado por Cloud
   Scheduler cada 30–60 min (o por pedido desde FOTOFFICE): toma las historias `PREPARANDO`, elige
   fotos, dibuja el collage o renderiza el video, sube el resultado al R2 de FOTOFFICE y las pasa a
   `LISTA` con su vista previa.
3. Las `LISTA` se convierten en `DnxSocialPublishRequest` programados (`application =
   FOTOFFICE_HISTORIAS`, sin aprobación previa: salen solas, con veto).
4. **Cron de publicación** (FOTOFFICE) sólo en los horarios configurados, como `social-publish` de
   CLF: espera `status_code = FINISHED` del contenedor (lección del PR 1166 de CLF; en video es
   indispensable) y publica.
5. Si algo falla: reintento en el siguiente horario; tras 3 fallas queda `FALLIDA` visible en el
   panel.

Los archivos para Meta se sirven con URL firmada de corta duración (Meta los descarga).

### 5.9 Panel `Comunicación → Historias` (sólo DNX Estudio)

- Conectar cada cuenta (botón «Conectar», token del sistema; estado y última verificación).
- Interruptor general «Publicar» apagado al principio (modo prueba: se genera todo pero no sale).
- Cola de los próximos 7 días por cuenta: vista previa (collage o video reproducible), evento,
  etiquetas, horario. Acciones: **Sacar** (veto), **Rehacer** (otra plantilla/fotos), **Publicar
  ya**.
- Historial con estado y enlace a la historia publicada.
- Ajustes: historias por día por cuenta, horarios, historias por evento, mezcla collage/video.
- Por galería: interruptor «Usar en historias» y la caja «Proveedores».

### 5.10 Conexión con Meta (tarea de configuración, no de código)

Igual que @compramelafoto: un **usuario del sistema** del negocio de Meta que tenga las páginas
«DNX Estudio» y «DNX Fotografía» (con sus Instagram) y una app con permiso de publicación;
token sin vencimiento guardado en Vercel (`fotoffice-dnxsuite`) y conectado desde el panel. Hay
que confirmar en qué negocio de Meta están esas páginas (puede no ser «Apps para fotógrafos») y si
la app «CLF Publicador» (ya con permiso de publicación) puede asignarse a ese usuario del sistema;
si hiciera falta una app nueva con revisión de Meta, la construcción sigue igual y se prueba con el
interruptor «Publicar» apagado hasta tener el permiso. Esto se averigua en Business Suite antes de
empezar.
Daniel tiene que aprobar en Meta lo que pida permisos o aceptar términos.

## 6. Lo que Instagram no deja (ya explicado a Daniel con CLF)

- Las etiquetas por API no se ven como sticker: sólo le llega el aviso al etiquetado.
- No se puede usar la música de la biblioteca de Instagram: va dentro del video.
- No hay sticker de enlace por API.
- Cupo de Meta: 100 publicaciones por API cada 24 h por cuenta (sobra).

## 7. Cómo se prueba

- Plan puro (qué evento entra, reparto de cuentas, horarios, rotación de diseños y canciones)
  con tests como `album-stories-plan.test.ts`.
- Extracción de cuentas de Instagram desde el texto del cuestionario: tests con casos reales.
- Worker: corrida local en Docker con 3 galerías reales → mirar collages y videos antes de nada.
- **Primera salida real con el interruptor «Publicar» apagado**: Daniel revisa una semana de cola
  en el panel; recién con su visto bueno se enciende.
- Producción: no hay staging (FOTOFFICE va directo a producción); migraciones a mano en la rama
  Neon `development` y registradas.

## 8. Decisiones que tomó el redactor (corregibles)

- 3 historias por evento: 2 collages + 1 video.
- 5 historias por día por cuenta y horarios 10–21 h.
- Más de 50 fotos para entrar; primero lo de los últimos 30 días.
- Selección de fotos con reglas simples + detección de caras local, sin servicios pagos.
- Interruptor general apagado hasta que Daniel apruebe la primera semana.
- Texto de las piezas sin apellidos ni datos del cliente.

## 9. Decisiones de Daniel (07/12)

- Entran todos los eventos; los clientes autorizan el uso.
- Proveedores desde el cuestionario + carga manual por galería; sin datos, sale sin proveedores.
- Enfoque 1: todo en la nube.
- Nombre del evento en las piezas: sí (sin apellidos).
- Música: sólo propia; ampliar el banco de a poco y variado.
- Reels (después): FOTOFFICE prepara el video sin música y Daniel lo sube desde el celular con
  audio en tendencia.

## 10. Lo que queda al constructor

- Esquema exacto de las tablas nuevas (historia de evento, fotos usadas, proveedores por galería,
  ajustes) y su migración manual.
- Dónde dibujar los collages (Vercel o worker) y cómo compartir plantillas con el worker.
- Técnica de detección de golpes musicales y de caras dentro del contenedor.
- Verificar que `packages/social-publisher` publique historias de **video** (`media_type=STORIES`
  con `video_url`) y que `user_tags` funcione en historias de video; si no, ampliar el paquete.
- Verificar que la llave de R2 de Vercel y la del job lleguen al R2 privado de FOTOFFICE donde
  están los originales de las galerías, y si existen originales o sólo `viewKey` en lo traído de
  Proof (con `viewKey` de 2048 px alcanza para 1080×1920).
- Cómo llega el job de Cloud Run a la base de FOTOFFICE (secreto en Secret Manager, como el
  worker de video de CLF).
- Cómo mover lo genérico de CLF a `packages/social-publisher` sin romper CLF.

## 11. Cambios pedidos por Daniel (08/12), después de ver la hoja de collages

Estos puntos **reemplazan** lo que diga el resto del documento donde choquen.

### 11.1 Collages: sobrios, sin frases, sin cortar cabezas

- **No le gustaron** los 29 primeros: palabras como «princesa», las cursivas doradas, los recortes
  redondos, lo «colorinche», las frases («trilladas, poco naturales») y las fotos con cabezas cortadas.
- **Texto de la pieza:** sólo el **nombre del evento**, sin frase. Formato: «XV Jazmin»,
  «Boda de Sofía y Franco», «Cumple Juan», «Bautismo Gianni», «Sesión Guillermina». Sigue valiendo
  **nunca apellidos** (galerías «Fotos de Nombre Apellido» → sólo el nombre de pila, o nada si no se
  puede). Editable por galería con `nombreHistoria`. Se borra el banco de frases.
- **Estilo:** sobrio y editorial. Fondos lisos (blanco, negro, gris muy oscuro, crema), una sola
  tipografía de palo seco o serif recta, **sin cursivas doradas, sin círculos ni óvalos, sin neón,
  sin degradados de colores**. Marcos rectos finos, márgenes, tira de película o contacto en blanco y
  negro están bien.
- **Cabezas:** cada hueco tiene **la misma proporción que la foto** que recibe (2:3 vertical o 3:2
  horizontal, que es como salen de la cámara), así la foto entra **entera, sin recorte**. Si una
  plantilla necesita otra proporción, el recorte sólo puede sacar de los costados de una vertical o
  de arriba/abajo de una horizontal un máximo de 10 %, y nunca de arriba en una vertical.
- Mínimo **12** plantillas (menos variedad pero buenas), de 1 a 4 fotos. Se vuelve a mostrar una hoja
  a Daniel, **con las fotos de una sola galería real por collage** y su nombre real.

### 11.2 Historias con dedicatoria (nuevo)

- **Bodas:** cada año, en la fecha de la boda, una historia «Feliz aniversario» para los novios.
- **XV:** cada año en el cumpleaños de la quinceañera, «Felices 16», «Felices 17»… (15 + los años que
  pasaron desde la fiesta). Daniel aceptó también «Feliz cumple» a secas: se usa «Felices N» hasta
  los 20 y «Feliz cumple» desde los 21.
- **Fecha del cumpleaños:** la de la pintada. Si la fiesta fue de noche y pasó la medianoche, cuenta
  la fecha **después de las 00:00**; si fue de día, la de ese día.
- **Siempre en @dnxfotografia**, etiquetando a los **protagonistas** (quinceañera, novia, novio) y a
  @dnxestudio. Se publica a las **00:00 ART** del día (saludo de medianoche).
- **Pieza:** una foto (la mejor vertical de la protagonista o de la pareja) con el texto
  «Felices 16, Jazmín» / «Feliz aniversario, Sofía y Franco» y el logo de DNX Fotografía.
  Mismo estilo sobrio de 11.1.
- Sólo para galerías de **fiesta**: tipo XV o BODA y nombre sin «sesión», «pre», «book», «previa».
- No cuentan para el cupo de 3 historias por evento; sí para el de 5 por día de la cuenta.

### 11.3 Fechas reales: se leen de las fotos

- La fecha de `FotofficeProyecto.eventDate` **no es la del evento** en muchas galerías (es la de
  creación o entrega: «Boda Marilina y Matías» figura un martes). La fecha y hora reales están en
  los datos de cámara (EXIF `DateTimeOriginal`) de los originales.
- FOTOFFICE lee, en producción, el EXIF de una muestra de originales de cada galería XV/BODA de
  fiesta (pidiendo sólo los primeros 256 KB de cada archivo): las primeras fotos y las últimas por
  `order`. La hora de la cámara se toma **tal cual** como hora argentina (se lee el texto EXIF, no se
  convierte por zona del servidor).
- Guarda en la galería: `fechaEvento` (día de la ceremonia/fiesta), `pasoMedianoche` (hay fotos entre
  00:00 y 06:00 del día siguiente) y `fechaFestejo` (aniversario = `fechaEvento`; cumpleaños =
  `fechaEvento` + 1 día si `pasoMedianoche`, si no `fechaEvento`). Si las fotos muestran fechas
  imposibles (más de 2 días de diferencia, o año distinto del de la galería por más de 1), la marca
  «revisar» y no programa dedicatorias.
- Daniel puede **corregir a mano** `fechaFestejo` y los protagonistas en la caja de la galería.
- El panel muestra la **lista de aniversarios y cumpleaños** (fecha, evento, años, protagonistas,
  estado) ordenada por próxima fecha.

### 11.4 Protagonistas

- Se guardan en la galería como lista de cuentas de Instagram (`protagonistas`).
- Se llenan del cuestionario (XV: `instagram`; bodas: `novia_instagram`, `novio_instagram`) con la
  misma regla de `extraerInstagram`, y a mano en la caja de la galería para los eventos viejos.
- También se etiquetan en las historias comunes del evento (además de DNX y proveedores).

## 12. Collages a pantalla llena (09/12)

Daniel vio una prueba con fotos reales y pidió llevarla: «collages que completen la mayoría de
la pantalla; si hay que recortar, que no corte caras ni cabezas y que respete la composición».
También eligió las tipografías: Montserrat, Poppins y Outfit (reemplazan a DM Sans y Playfair).

**Qué cambia**
- Familia nueva de plantillas sobrias «llenas»: 2 a 5 fotos que ocupan casi toda la historia
  (borde de 30 px, 14 px entre fotos), y una franja con el nombre y el logo dentro de la zona
  segura (por encima de y = 1670). Debajo de la franja queda fondo liso: ahí Instagram pone la
  barra de respuesta.
- Los huecos ya no tienen la proporción de la cámara: cada foto se recorta para llenar el suyo.
- El recorte se calcula con las caras (Amazon Rekognition `DetectFaces`, el mismo servicio que
  usa CompraMeLaFoto, sobre la foto ya derecha y achicada a 1600 px):
  - Una cara importante (al menos 35 % del alto de la cara más grande) entra entera, con aire
    arriba (0,85 alto de cara: pelo) y abajo (mentón y cuello), o queda afuera del todo.
  - Las caras de fondo, enteras o afuera; nunca por la mitad (penalización, no prohibición).
  - Composición: ojos cerca del tercio superior; un grupo centrado; una persona sola en un tercio
    o al centro; nada de cortar justo debajo del mentón.
  - Se puede acercar hasta 85 % si no hay otra forma.
  - En los huecos que tocan arriba, ninguna cara importante en los primeros 200 px de la
    historia (ahí Instagram pone la foto de perfil y el nombre).
- Elección: se eligen 5 fotos con las reglas de siempre, se detectan sus caras y se prueban las
  plantillas llenas (sin repetir las dos últimas de la cuenta) con todas las formas de repartir
  las fotos; gana la que mejor puntaje da sin cortar ninguna cara. El hueco más grande prefiere
  la foto con la cara principal más grande.

**Qué no cambia**
- Neón (XV y sesiones de noche) y dedicatorias siguen como estaban.
- Si Rekognition no está configurado en FOTOFFICE (`AWS_REGION`, `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY`), falla, o ninguna combinación respeta las caras, se usa la plantilla
  sobria de antes (fotos enteras): nunca se recorta a ciegas.

**Costo:** ~USD 1 cada 1000 fotos; son 5 por historia.

## 13. Saludos de cumpleaños y datos del cuestionario (09/12)

- Pedido de Daniel: los cumpleaños de las quinceañeras dicen «Feliz cumple»; sólo los 18 dicen «Felices 18 años», porque es una edad importante. Después de los 18 no se saluda más. Los aniversarios de boda siguen todos los años.
- Sin fecha de nacimiento se toma que tenía 15 el día de la fiesta: saludos a los 16, 17 y 18.
- El panel muestra «Ya cumplió 18: no se saluda más» en las que pasaron esa edad.
- Del cuestionario de posventa, además de protagonistas, proveedores y nacimiento, se completan:
  - el nombre de la historia: «XV <apodo o primer nombre>» o «Boda de <novia> y <novio>», sólo nombres de pila;
  - la fecha de la fiesta: XV `fecha_fiesta`; boda, la primera fecha que aparezca en `fiesta`, `ceremonia` o `civil` (texto libre).
- Cada dato se completa sólo si la galería no lo tiene: lo cargado a mano o leído de las fotos no se pisa. Una fiesta sin fecha busca primero el cuestionario y, si no lo hay, lee las fotos.
