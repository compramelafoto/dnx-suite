# Estación de grabación ordenada y «Guardar en carpeta o pendrive»

Fecha: 11/12/2026 · Pedido de Daniel · Cambio chico

## Por qué

Eve empezó a grabar VHS en Lavalle y la estación (`/digitalizacion/grabar`) le mostró una lista
larga con todos los trabajos del negocio (álbumes Proof, ampliaciones, copias instantáneas).
Daniel la ve desprolija, tanto la de VHS como la de DVD. Además, el estudio entrega muchos videos
en pendrive y hoy no hay forma de guardar los videos terminados en una carpeta o un pendrive: sólo
existe «Descargar video», que baja de a uno a la carpeta Descargas.

## Objetivos

1. **Elegir el trabajo con un desplegable** que muestre sólo trabajos de digitalización todavía
   abiertos, con cliente y avance: «2026-0397 · Azucena Gambartes · Digitalización de VHS · 0 de
   2 grabados». Abajo del desplegable va un buscador, para cuando el trabajo no está en la lista
   (busca entre los trabajos de digitalización, también los cerrados).
2. **Pantalla ordenada** (ajuste de Daniel al aprobar: el botón Grabar estaba abajo de todo y no se
   veía la vista previa; CD y DVD en otra pestaña; todo más ordenado):
   - Arriba, dos pestañas: **«📼 VHS»** y **«💿 DVD y CD»**. Las dos quedan montadas: cambiar de
     pestaña no corta una subida en curso.
   - Pestaña VHS, en pantalla ancha, a dos columnas:
     - **Izquierda (la grande):** la vista previa, el medidor de audio y, **pegada abajo de la vista
       previa**, la barra de acción. La barra tiene «● Grabar» (o «⏹ Detener» y el tiempo grabado),
       lo que falta para poder grabar y «Abrir ventanita».
     - **Derecha, en tarjetas:**
       - «1. Trabajo»: el desplegable, el buscador, el cassette n.º, el título y «Sin pedido
         (prueba)».
       - «2. Equipo»: capturadora, audio, «se ve estirada», calibrar, calidad, monitorear audio y
         apagar al terminar. Queda plegada con «✓ Listo» cuando está todo, y abierta si falta algo.
     - En pantalla angosta, una sola columna: trabajo, vista previa con Grabar, equipo.
   - Los avisos van arriba de las columnas, en un solo lugar.
   - Pestaña DVD y CD: la misma tarjeta «Trabajo» y un paso único «Elegir la carpeta del DVD» con
     el avance. Aclara que es para DVD de video (carpeta VIDEO_TS) y que un CD con fotos o archivos
     se copia directo al pendrive.
3. **«Guardar en carpeta o pendrive»:**
   - se elige la carpeta una vez y se guardan **todos los videos listos del pedido**, en MP4
     Full HD con la marca, con el mismo nombre de archivo que usa «Descargar video»;
   - va en «Entregas por pedido» (`/digitalizacion`) y en la ficha del trabajo;
   - también hay uno por video, al lado de «Descargar video»;
   - muestra el avance («Guardando 2 de 3 · 45 %») y no cuenta como descarga del cliente.

## Fuera de alcance

- Copia local mientras graba (Daniel eligió el video final, con marca).
- Cambiar la grabación, la conversión o la entrega al cliente.

## Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Elegir carpeta con el navegador y bajar cada MP4 en streaming (elegido)** | Ya se usa en «Descargar crudo» (`descargarCrudo` con URL firmada de R2, que ya tiene CORS para fotoffice.com); no pasa por Vercel ni por la memoria; sirve para varios GB | Sólo Chrome o Edge de escritorio, que ya son un requisito de la estación |
| B. Un ZIP armado en el servidor | Un solo archivo | Videos de varios GB: no entra en una función de Vercel, y el ZIP hay que descomprimirlo |
| C. Seguir con «Descargar video» de a uno | Nada nuevo | Termina en Descargas y hay que moverlo a mano: es lo que Daniel quiere evitar |

## Cómo (lo decidido)

- **Selector:**
  - el servidor arma la lista inicial con los trabajos de digitalización
    (`esTrabajoDeDigitalizacion`) que tienen su recorrido abierto, del más nuevo al más viejo;
  - el buscador usa la misma regla, pero sin exigir que el recorrido esté abierto;
  - el trabajo que llega con `?proyecto=` aparece primero y ya elegido.
- **Guardar:**
  - `showDirectoryPicker({ mode: "readwrite" })` dentro del clic;
  - después, por cada video, una URL firmada de descarga (`urlDeVideoAction(id, "descargar")`,
    permiso VIEW) y su escritura en streaming al archivo de la carpeta;
  - si ya hay un archivo con ese nombre, se reemplaza;
  - si un video falla, se sigue con los demás y al final se dice cuál faltó.

## Para quien lo construya

Nombres de componentes, estilo de la pestaña y del desplegable: con las clases `fo-*` que ya usa
FOTOFFICE.
