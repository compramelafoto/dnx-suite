# MercadoFotoRaw: verificación de identidad propia (sin proveedor pago)

Fecha: 2026-11-28. Pedido de Daniel: verificar la identidad con la foto del DNI y una prueba de vida
«de girar la cabeza», sin pagar US$0,53 por persona a Didit. Reemplaza al proveedor externo del spec
2026-11-25 §5 como opción por defecto. Didit queda programado como alternativa (`IDENTITY_PROVIDER=didit`).

## Por qué

- Costo: Didit cuesta US$0,33 más US$0,20 por la consulta al RENAPER, por persona. Este sistema cuesta unos US$0,007 por intento.
- Aceptado por Daniel: se pierde la consulta al RENAPER, así que un DNI falsificado no se detecta.
  Ese riesgo se cubre con la revisión manual de los casos dudosos.

## Cómo funciona

1. **Consentimiento.** Es el que ya existe, con el texto actualizado: las imágenes las procesa Amazon Rekognition por cuenta de DNX.
2. **Foto del DNI.**
   - La persona saca una foto del frente del DNI.
   - El código de barras (PDF417) se lee en el navegador: primero con `BarcodeDetector`, y si el navegador no lo tiene, con ZXing cargado desde un CDN.
   - Del código salen el número, el apellido, el nombre, el sexo y la fecha de nacimiento.
   - Si no se puede leer, la persona carga el número a mano y el caso va a revisión.
3. **Prueba de vida.**
   - MediaPipe Face Landmarker, cargado desde un CDN, corre en el celular.
   - Se piden 3 gestos en orden al azar, entre «girá a la izquierda», «girá a la derecha» y «parpadeá».
   - Se captura una foto de frente y una por cada gesto.
   - El modelo no se agrega como dependencia: se carga con `import(/* webpackIgnore */ url)`.
4. **Controles en el servidor** (Amazon Rekognition, con la cuenta de AWS de CLF):
   - `DetectText` sobre el DNI: el número leído del código tiene que figurar impreso en la foto.
   - `CompareFaces` entre la foto del DNI y la foto de frente.
   - `CompareFaces` entre la foto de frente y cada gesto: tiene que ser la misma persona.
   - `DetectFaces` sobre los gestos:
     - en los giros, que el ángulo de la cara (yaw) sea de más de 15° hacia cada lado;
     - en el parpadeo, que los ojos estén cerrados;
     - en todas las fotos, que haya una sola cara.
5. **Decisión** (función pura, probada aparte):
   - **Aprobada:** se pudo leer el código, el número aparece impreso, la cara coincide con el DNI en un 90% o más, todos los gestos son de la misma persona y los gestos se cumplen.
   - **Rechazada:** la cara coincide en menos de un 60% (motivo `CARA_NO_COINCIDE`). La persona puede volver a intentar.
   - **En revisión:** todo lo demás, incluido el número cargado a mano.
6. **Imágenes.**
   - **Aprobada o rechazada:** no se guarda ninguna imagen; se procesan en memoria.
   - **En revisión:** se suben al depósito privado `equipos-privado`, en `identidad/{id de la verificación}/`, junto con `datos.json` (lo leído del código y los puntajes).
   - Se borran cuando el administrador decide, o a los 30 días con el cron diario.
   - El panel de revisión las muestra con enlaces firmados de 10 minutos y precarga el DNI y el nombre.
7. **Límites:** 5 intentos por usuario por día. Las fotos se reducen en el navegador (el DNI a 1600 px, las caras a 720 px) y el servidor rechaza cualquier imagen de más de 2 MB.

## Fuera de alcance

- La consulta al RENAPER.
- La detección de cámaras virtuales o videos falsos: un atacante con conocimientos técnicos puede engañar la prueba de vida que corre en el celular.
