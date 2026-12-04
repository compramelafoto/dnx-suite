# Prueba de extracción de Alboom Proof — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Es una investigación, no un desarrollo: cada paso termina en un dato anotado en el informe. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saber cómo sacar las galerías de Alboom Proof de DNX (fotos, cliente, categoría, fecha, selección y comentarios), en qué tamaño están las fotos y cuánto costaría bajar los 334 GB, para poder planificar el importador del §12.2.

**Architecture:** Se miran 3 galerías reales en Claude in Chrome, con la sesión de Daniel en `proof.alboompro.com`. El navegador integrado no pasa Cloudflare. Se anota todo en un informe y no se escribe nada en Alboom.

**Tech Stack:** Claude in Chrome (`mcp__claude-in-chrome__*`), lectura de pantallas y de solicitudes de red.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-01-galeria-de-pruebas-y-portal-del-cliente-design.md` (§12.1)

## Global Constraints

- **Nunca escribir en Alboom:** no tocar botones de guardar, borrar, enviar, finalizar ni reabrir.
- **No inyectar JavaScript que llame a la API de Alboom.** El 29/09 el control de seguridad lo denegó; no se reintenta por esa vía. Sí se puede navegar, leer páginas y mirar solicitudes de red con `read_network_requests`.
- **Contraseñas:** Daniel inicia sesión él mismo. No se escriben contraseñas.
- **Descargas:** cada descarga de archivo pide permiso explícito a Daniel, con nombre, origen y tamaño.
- **Correos y nombres de clientes:** se anotan en el informe local, nunca en servicios externos.
- **Informe:** `apps/fotoffice/docs/alboom/11-proof-extraccion-prueba.md`, en español.

## Review Focus

1. **Proof guarda sólo una versión para ver (por ejemplo 4K) y no el original.** El informe lo dice en la primera línea, porque cambia qué es «archivo en alta».
2. **Las URL de las fotos vencen o dependen de la cookie.** Si es así, un importador del lado del servidor sin sesión no sirve, y se anota.
3. **Galerías con varios clientes o sin correo.** Anotar cómo aparecen, porque afecta la agrupación por cliente.
4. **Galerías de álbum (láminas) y de entrega.** Pueden tener otra estructura que las de selección.
5. **Límite de descargas o bloqueo por volumen** del lado de Alboom o de Cloudflare.

---

### Task 1: Elegir las 3 galerías y abrir Proof

**Files:**
- Create: `apps/fotoffice/docs/alboom/11-proof-extraccion-prueba.md`

- [ ] **Step 1:** Cargar las herramientas de Chrome en una sola ToolSearch y abrir una pestaña nueva en `https://proof.alboompro.com/`. Si pide inicio de sesión, pedirle a Daniel que entre él.
- [ ] **Step 2:** Del listado, elegir una galería de **selección** con selección enviada y comentarios, una de **álbum** con láminas y una de **entrega**. Anotar en el informe el nombre, la categoría, la fecha, la cantidad de fotos y la de clientes de cada una.

### Task 2: Qué datos muestra cada galería

- [ ] **Step 1:** En cada galería, abrir la pestaña de clientes y la de actividades. Anotar qué datos hay de cada cliente (nombre, correo, teléfono), su estado, la selección (cantidad y nombres de archivo) y los comentarios.
- [ ] **Step 2:** Con `read_network_requests` (filtro por `proof`), anotar qué solicitudes trae la lista de fotos y los datos de los clientes: dirección sin parámetros sensibles, forma de la respuesta y si es JSON. No reproducir esas solicitudes con código.

### Task 3: Tamaño real y origen de las fotos

- [ ] **Step 1:** Abrir una foto en grande y anotar, de las solicitudes de imagen:
  - el dominio que las sirve (S3, CDN propio u otro);
  - si la dirección lleva firma o vencimiento;
  - el ancho y alto en píxeles;
  - el peso aproximado.
- [ ] **Step 2:** Ver si el panel del fotógrafo ofrece «Descargar» o «Descargar todo» y qué tamaño promete. No descargar todavía.
- [ ] **Step 3:** Pedirle permiso a Daniel para bajar **una** foto con el botón de descarga del fotógrafo, indicando el nombre y el tamaño estimado. Con su sí, comparar sus píxeles y su peso con lo que muestra la galería.

### Task 4: Conclusión y opciones

- [ ] **Step 1:** Escribir en el informe una de estas tres conclusiones, con su evidencia:
  - **A:** hay una descarga masiva del fotógrafo con originales;
  - **B:** sólo hay versión para ver, con URL estables;
  - **C:** sólo hay versión para ver, con URL firmadas o atadas a la sesión.
- [ ] **Step 2:** Para la conclusión que corresponda, listar los caminos de importación posibles y qué permiso o paso de Daniel necesita cada uno. Entre ellos:
  - un ZIP por galería bajado por Daniel;
  - un extractor del lado del servidor con una credencial que Daniel cargue él mismo;
  - pedir la exportación a Alboom.

  Agregar una estimación de tiempo para 334 GB.
- [ ] **Step 3:** Anotar cómo se puede atar cada galería a un cliente de FOTOFFICE (correo o nombre) y a un proyecto (el nombre «número de pedido – cliente – evento»).
- [ ] **Step 4:** Guardar el informe en la rama del diseño:

```bash
git add apps/fotoffice/docs/alboom/11-proof-extraccion-prueba.md
git commit -m "Documentar la prueba de extracción de Alboom Proof"
```
