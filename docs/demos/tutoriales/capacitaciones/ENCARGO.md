# Encargo común para escribir un curso de Capacitaciones

(worktree = /Users/danielcuart/Desktop/PROGRAMACIONES/dnx-suite/.claude/worktrees/capacitaciones-tareas)

1. Leé el formato obligatorio: `<worktree>/docs/demos/tutoriales/capacitaciones/FORMATO.md`.
2. Leé un curso ya hecho como modelo de tono, largo y práctica:
   `<worktree>/docs/demos/tutoriales/capacitaciones/atencion-al-publico/` (curso.md, practica.json, meta.json).
   Mirá también los títulos de los otros cursos (`grep -h "^###" <worktree>/docs/demos/tutoriales/capacitaciones/*/curso.md`)
   para NO repetir lo que ya enseñan: si un tema ya está, citá el curso («lo vimos en Atención al público») y profundizá
   lo tuyo.
3. Datos reales: las notas de `/Users/danielcuart/.claude/projects/-Users-danielcuart-Desktop-PROGRAMACIONES-dnx-suite/memory/`
   que te indica tu encargo (son internas: usá los hechos, no nombres de empleadas reales; Daniel es el dueño y el único
   nombre real que se usa) y el código de FOTOFFICE en `<worktree>/apps/fotoffice/` (pantallas, instructivos en
   `lib/instructivos/guias/`, guía del bot en `lib/bandeja/bot/guia.ts`). Solo nombrá pantallas y botones que existan.
4. No inventes datos del estudio (fechas, historia, precios, direcciones, horarios). Si hacen falta, hablá en general o
   escribí que lo cuenta Daniel. Los ejemplos con nombres y montos son inventados y el mapa del curso lo aclara.
5. En `meta.json` agregá también `"categoria"` y `"etiquetas"` (los que te indica tu encargo).
6. Al terminar corré, en este orden:
   `python3 <worktree>/docs/demos/tutoriales/capacitaciones/mezclar.py <carpeta>/practica.json`
   `python3 <worktree>/docs/demos/tutoriales/capacitaciones/armar.py <carpeta>`
   `python3 <worktree>/docs/demos/tutoriales/capacitaciones/revisar.py <carpeta>`
   y arreglá todo lo que marque (clases de 250 a 450 palabras, 2 a 4 tareas y 5 a 6 preguntas por módulo).
7. No toques nada fuera de tu carpeta. No hagas commits.
8. Respondé en español con: cantidades (módulos, clases, tareas, preguntas), la lista de módulos con sus clases (solo
   títulos), las pantallas de FOTOFFICE que nombraste y lo que quedó genérico o que Daniel tiene que confirmar.
