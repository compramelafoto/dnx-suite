# Tarea 10: Notas y períodos

## Implementado
- `lib/registro-docente/ui.ts`: `estadoDeNota(nota, aprobacion)`, `claseDeNota(estado)`, `estadoDeCelda(texto, notaMaxima, reglas)` (usa `leerCelda`, lleva la nota a la escala del curso). 
- Planilla: header en mayúscula chica gris, filas con separador punteado, `Avatar`, notas coloreadas en vivo (verde agua aprobada / coral desaprobada), texto oscuro sobre fondo suave. Edición, teclado (Enter baja) y autoguardado intactos. Tabla con `overflow-x-auto` dentro de su tarjeta. Vacío con `Vacio`.
- Tabla de período: mismo estilo; nota final y sugerida coloreadas; `Avatar`; aviso de pendientes en ámbar (texto existente).
- Página de período: botón «Bajar planilla» con ícono `Download` (`claseBoton`), botones con `Boton`, instrucciones en `Tarjeta`.
- Página de notas: períodos con `Pestanas`, formularios con `Tarjeta`/`Boton`/campos doc. Sin `fo-*` en el markup reescrito.
- `avisos.tsx`: mismo API, tonos del kit (peligro / verde) con ícono y role.

## «En riesgo»
Las reglas (`notaAprobacion`, `notaMinima`) sólo definen aprobar/desaprobar: no hay franja de riesgo. Se usan sólo verde y coral; no se inventó umbral. No existía una función de aprobación reutilizable (era `numero < f.aprobacion` en línea en tabla.tsx): `estadoDeNota` la reemplaza y es la única fuente. Se respeta la nota de aprobación por estudiante (`reglasDeEstudiante`).
Señal no sólo por color: la nota desaprobada lleva `title="Desaprobada"` (antes sólo color rojo en el texto; no había marcador de texto que conservar).

## TDD
- RED: `./node_modules/.bin/vitest run lib/registro-docente/ui.test.ts` -> 9 failed | 22 passed (funciones inexistentes).
- GREEN: mismo comando -> 31 passed.
- Suite: `vitest run lib/registro-docente components/docente lib/design-system` -> 22 files, 239 tests passed (incluye botones-con-variante).

## Typecheck
`tsc --noEmit -p .` muere por memoria (exit 134, también con 8 GB): NO se da por bueno. 

## Archivos
lib/registro-docente/ui.ts, ui.test.ts; app/(shell)/registro-docente/{_componentes/avisos.tsx, cursos/[id]/notas/{page,planilla}.tsx, cursos/[id]/periodo/[clave]/{page,tabla}.tsx}

## Notas
- «Borrar (con sus notas)» pasó de contorno rojo a botón `peligro` sólido (el kit no tiene contorno).
- No se probó en navegador (contraste calculado: #0f766e/#ccfbf1 y #be123c/#fff1f2, ambos >4,5:1).

## Fix report (revisión)
- «←» en tabla.tsx: `min-w-10 sm:min-w-0`. Checkbox «Pasada»: envuelto en `<label>` de `size-10` en celular (`sm:size-auto`) y checkbox `size-5` en celular.
- Notas desaprobadas: `aria-label` con « (desaprobada)» en celdas de planilla y en la nota final; la sugerida lleva texto `sr-only` « (desaprobada)».
- `estadoDeNota` compara `redondear2(nota)` (igual que lo que se muestra); prueba nueva (5,999 aprueba, 5,994 desaprueba).
- Comando: `./node_modules/.bin/vitest run lib/registro-docente components/docente lib/design-system`
- Salida: Test Files 22 passed (22); Tests 240 passed (240).
