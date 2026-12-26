# Visitas del álbum: plan

> Ejecución directa en la sesión (superpowers:executing-plans).

**Goal:** mostrar al dueño del álbum cuántos celulares buscaron fotos con selfie y cómo les fue.
**Architecture:** cálculo puro + carga con la base inyectada + ruta delgada + componente propio. Sin migraciones.
**Tech Stack:** Next.js, Prisma, node:test con tsx.
**Spec:** `docs/superpowers/specs/2026-12-26-clf-visitas-del-album-design.md`

## Global Constraints
- Períodos 7, 30 y 90; por defecto 30. Día argentino.
- La respuesta sólo lleva números y fechas.

## Review Focus
- Cookie que cambia entre intentos: un solo celular (tarea 1).
- Búsqueda de noche: cae en el día argentino (tarea 1).
- Álbum sin búsquedas: ceros, sin barras (tarea 1).
- Otro fotógrafo pide el álbum: 403, sin leer búsquedas (tarea 2).
- Período inválido: usa 30 (tarea 2).

### Tarea 1: cálculo
`apps/compramelafoto/lib/albums/visitas-album.ts`: `resumirVisitas(busquedas, compras): ResumenVisitas`; prueba al lado.
- [ ] Pruebas que fallan, implementación, pruebas que pasan.

### Tarea 2: carga con permisos y ruta
`lib/albums/cargar-visitas-album.ts`: `cargarVisitasAlbum(db, { albumId, user, dias, ahora })`; ruta `app/api/dashboard/albums/[id]/visitas/route.ts`; script `test:visitas-album`, sumado a `chequeos.yml`.
- [ ] Pruebas de permisos y período, implementación, ruta.

### Tarea 3: pantalla y guía del bot
`components/dashboard/albums/AlbumVisitasSection.tsx`, insertado antes de «Interesados»; párrafo en `lib/bot/guia/conocimiento.ts`.
- [ ] Verla con datos reales de un álbum, en computadora y celular; typecheck y lint.
