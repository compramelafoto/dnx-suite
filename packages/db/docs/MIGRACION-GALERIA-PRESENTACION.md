# Aplicar la migración de la Galería (FOTOFFICE: presentación de la galería del cliente)

Procedimiento manual, sin staging: el SQL va directo a la base de producción de FOTOFFICE (rama
`development`), **antes** que el código. No se fusiona el PR sin haber aplicado esto.

**Publicar el código antes que el SQL rompe** toda la Galería: los modelos `FotofficeGaleria`,
`FotofficeGaleriaFoto` y `FotofficeGaleriaAjustes` suman columnas que Prisma lee en cada consulta (ver una
galería, subir o mirar fotos, la página pública del cliente, los ajustes). Si el SQL falla a medias, no publicar.

| | |
|---|---|
| Migración | `20270311090000_fotoffice_galeria_presentacion` |
| Archivo | `packages/db/prisma/migrations/20270311090000_fotoffice_galeria_presentacion/migration.sql` |
| Checksum (sha256) | `06d5afd8047d27de48d738ee9b2e46f0ba01be4212a3d535c4355ed1d95b6f32` |
| Qué hace | Suma a `FotofficeGaleria` las columnas `coverStyle` (`TAPA`/`PARTIDA`/`MARCO`/`NOCHE`, por omisión `TAPA`), `gridStyle` (`CUADRADA`/`JUSTIFICADA`/`RELATO`, por omisión `JUSTIFICADA`), `coverFocusX` y `coverFocusY` (punto focal de 0 a 1, los dos nulos o los dos con valor), `coverUploadKey` y `musicKey` (nulas). Suma `defaultCoverStyle` y `defaultGridStyle` a `FotofficeGaleriaAjustes`. Suma `seccionId` (nula) a `FotofficeGaleriaFoto`. Crea `FotofficeGaleriaSeccion` (nombre de 1 a 60 caracteres, texto de hasta 400) con sus índices, claves foráneas y CHECK. No borra ni actualiza filas: las galerías y ajustes existentes quedan con los valores por omisión y la tabla nueva nace vacía. |

Si la copia que vas a correr tiene otro checksum que el de arriba, **no la corras**: el archivo cambió. Se
comprueba con `shasum -a 256 packages/db/prisma/migrations/20270311090000_fotoffice_galeria_presentacion/migration.sql`.

## Aplicar

1. Correr el contenido de `migration.sql` en la base de producción, todo junto en una transacción.
2. Registrarla sin volver a correrla: insertar en `_prisma_migrations` el nombre con el checksum de arriba
   (se registra con el checksum del archivo, `migrate resolve`).
3. Comprobar con las consultas de abajo.
4. Recién ahí fusionar el PR y dejar que se publique el código.

## Comprobar

```sql
-- 1. Las columnas nuevas de la galería existen (6 filas).
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'FotofficeGaleria'
   AND column_name IN ('coverStyle', 'gridStyle', 'coverFocusX', 'coverFocusY', 'coverUploadKey', 'musicKey');

-- 2. Las dos columnas nuevas de los ajustes existen (2 filas).
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'FotofficeGaleriaAjustes' AND column_name IN ('defaultCoverStyle', 'defaultGridStyle');

-- 3. La foto tiene seccionId y todas las filas viejas lo tienen en NULL.
SELECT count(*) FROM "FotofficeGaleriaFoto" WHERE "seccionId" IS NOT NULL;   -- 0

-- 4. La tabla de secciones existe y está vacía.
SELECT count(*) FROM "FotofficeGaleriaSeccion";   -- 0

-- 5. Las galerías existentes quedaron con el estilo por omisión.
SELECT count(*) FROM "FotofficeGaleria" WHERE "coverStyle" <> 'TAPA';   -- 0
SELECT count(*) FROM "FotofficeGaleria" WHERE "gridStyle" <> 'JUSTIFICADA';   -- 0

-- 6. Las restricciones nuevas (7 filas).
SELECT conname FROM pg_constraint
 WHERE conname IN ('FotofficeGaleria_coverStyle', 'FotofficeGaleria_gridStyle', 'FotofficeGaleria_coverFocus',
                   'FotofficeGaleriaAjustes_defaultCoverStyle', 'FotofficeGaleriaAjustes_defaultGridStyle',
                   'FotofficeGaleriaSeccion_name', 'FotofficeGaleriaSeccion_text');
```

## Funcionamiento

- **Portada:** `coverStyle` elige el diseño (`TAPA`, `PARTIDA`, `MARCO` o `NOCHE`). El punto focal
  (`coverFocusX`, `coverFocusY`, relativos a la imagen, entre 0 y 1) dice qué parte de la foto no se recorta.
  `coverUploadKey` guarda la vista JPEG de una portada subida aparte, que no es una foto de la galería.
- **Grilla:** `gridStyle` elige cómo se acomodan las fotos (`CUADRADA`, `JUSTIFICADA` o `RELATO`).
- **Secciones:** `FotofficeGaleriaSeccion` agrupa fotos con un título y un texto corto. Al borrar una sección, sus
  fotos no se borran: `seccionId` pasa a `NULL` (`ON DELETE SET NULL`). Al borrar la galería, sus secciones se
  borran en cascada.
- **Música:** `musicKey` es la clave del audio de fondo en R2; nula, la galería no tiene música.
- **Ajustes:** `defaultCoverStyle` y `defaultGridStyle` son los estilos con que nacen las galerías nuevas.
- Lo que el SQL no puede chequear lo valida el código: que la foto y su sección sean de la misma galería, el tope
  de secciones por galería (30, `MAX_SECCIONES_POR_GALERIA` en `apps/fotoffice/lib/galerias/secciones.ts`) y que las
  claves de portada y música apunten a objetos de esa galería.

## Prueba en producción

1. Abrir una galería existente en el panel y en el enlace del cliente: debe verse igual que antes (portada
   `TAPA`, grilla `JUSTIFICADA`).
2. Cambiar el estilo de portada y de grilla, guardar y recargar el enlace del cliente: se ve el estilo elegido.
3. Crear una sección, mover fotos a ella y borrarla: las fotos siguen en la galería, sin sección.
4. Cambiar los estilos por omisión en los ajustes y crear una galería nueva: nace con esos estilos.

## Deshacer

Sólo si todavía no se usó la presentación (ninguna sección creada, ningún estilo distinto del de omisión):

```sql
ALTER TABLE "FotofficeGaleriaFoto" DROP COLUMN "seccionId";
DROP TABLE "FotofficeGaleriaSeccion";
ALTER TABLE "FotofficeGaleriaAjustes" DROP CONSTRAINT "FotofficeGaleriaAjustes_defaultCoverStyle";
ALTER TABLE "FotofficeGaleriaAjustes" DROP CONSTRAINT "FotofficeGaleriaAjustes_defaultGridStyle";
ALTER TABLE "FotofficeGaleriaAjustes" DROP COLUMN "defaultCoverStyle", DROP COLUMN "defaultGridStyle";
ALTER TABLE "FotofficeGaleria" DROP CONSTRAINT "FotofficeGaleria_coverStyle";
ALTER TABLE "FotofficeGaleria" DROP CONSTRAINT "FotofficeGaleria_gridStyle";
ALTER TABLE "FotofficeGaleria" DROP CONSTRAINT "FotofficeGaleria_coverFocus";
ALTER TABLE "FotofficeGaleria" DROP COLUMN "coverStyle", DROP COLUMN "gridStyle", DROP COLUMN "coverFocusX",
  DROP COLUMN "coverFocusY", DROP COLUMN "coverUploadKey", DROP COLUMN "musicKey";
```

Después borrar la fila de `_prisma_migrations`. Si ya hay secciones, estilos o música cargados, se pierden al
deshacer; con la presentación en uso no se deshace la migración: se corrige hacia adelante. Si hay una música o
una portada subida, borrar también de R2 los objetos de `musicKey` y `coverUploadKey` antes de quitar las columnas.
