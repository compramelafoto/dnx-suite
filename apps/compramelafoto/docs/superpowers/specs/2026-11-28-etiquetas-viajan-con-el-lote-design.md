# Las etiquetas viajan con el lote (y lo que le faltaba al QR)

Pedido de Daniel, 28/11/2026. Cambio chico sobre el panel de impresiones (PR 1149) y la línea
escolar (PR 586/588/772/1130).

## Por qué

Daniel quiere que quien imprime reciba **las mismas etiquetas que ve el fotógrafo**, ya listas para
imprimir, y que el QR muestre lo que hace falta para entregar el sobre correcto. Hoy:

- Impresiones: el laboratorio recibe el ZIP con `REMITO.pdf`, pero no los sobres. Sólo el fotógrafo
  los baja desde la tarjeta del lote.
- Escolar: las etiquetas aparecen recién en «Para entregar» y no van dentro del ZIP de la imprenta.
- QR del sobre de impresiones: no dice qué copias lleva ni muestra las fotos.
- Etiqueta escolar: no dice quién compró.

## Qué cambia

1. **Sobres dentro del ZIP del lote de impresiones**, en la carpeta de control como `SOBRES.pdf`,
   sólo con los pedidos de esa parte (igual que el remito). Vale para el ZIP del laboratorio y el
   del fotógrafo. Si el PDF falla, el ZIP sale igual (como el remito).
2. **Página del laboratorio** (`/lab/lote/[token]`): botón «Etiquetas de los sobres (PDF)» con
   todos los sobres del lote, en la ruta nueva `GET /api/lab-lote/[token]/sobres`.
3. **Escolar**: botón «Etiquetas» en la tarjeta del lote «En imprenta», y `000 - ETIQUETAS.pdf`
   dentro de los ZIP de PDF y JPG del lote. Son las mismas que «Imprimir etiquetas»
   (`/api/fotografo/escolar/etiquetas`), armadas por la misma función.
4. **QR del sobre de impresiones** (`/pedido/entrega/[codigo]`): muestra el contenido
   («3× 13x18 brillo · 2× 10x15») y las fotos del pedido en miniatura, **siempre con marca de
   agua** (ruta nueva `/api/pedido/entrega/[codigo]/foto/[photoId]`, copia de la escolar).
5. **Etiqueta escolar**: suma una línea chica «Compró: <nombre>», el `buyerName` del pedido de
   preventa o del pack cobrado por fuera. Nunca teléfono ni correo.

## Límites

- Nada de teléfono, correo ni total en etiquetas, sobres ni QR: cualquiera que tenga el sobre
  puede escanearlo.
- Sin migraciones ni cambios de estados.

## Enfoques considerados

- **Elegido**: reusar los PDF que ya existen (`sobresDelLote`, `etiquetas()`) y sumarlos a lo que
  ya recibe quien imprime. Cero formatos nuevos: el laboratorio imprime lo mismo que ve el
  fotógrafo.
- Descartado: un correo aparte con las etiquetas. Duplica el envío, y el lab ya baja el ZIP.
- Descartado: armar las etiquetas recién al abrir el enlace. El ZIP tiene que alcanzar para trabajar
  sin conexión.
