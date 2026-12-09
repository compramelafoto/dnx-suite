#!/usr/bin/env python3
"""Arma el indice.json de Capacitaciones a partir de los meta.json de cada curso.

    python3 indice.py [salida.json]

El curso de closer («Del info a la seña») vive en ../ventas y no tiene meta.json: va fijo acá.
El orden de ORDEN es el que se ve dentro de cada categoría en FOTOFFICE; un curso que no esté
en la lista va al final. Después se sube con:

    npx wrangler@4 r2 object put "fotoffice-private/capacitaciones/<ws>/indice.json" \
      --file <salida.json> --content-type application/json --remote
"""
import datetime
import json
import pathlib
import sys

AQUI = pathlib.Path(__file__).resolve().parent
SUFIJO = "Con tareas y mini evaluación en cada módulo."

CLOSER = {
    "slug": "del-info-a-la-sena",
    "titulo": "Del «info» a la seña: curso de ventas",
    "descripcion": "Cómo cerrar ventas de fotografía social y cómo trabajar la venta en FOTOFFICE. "
    "48 clases con gráficos, chats de ejemplo y lectura en voz alta.",
    "categoria": "Ventas y clientes",
    "etiquetas": ["Ventas", "Eventos", "WhatsApp", "FOTOFFICE"],
}

ORDEN = [
    "induccion-dnx",
    "atencion-al-publico",
    "ventas-en-el-local",
    "whatsapp-avanzado",
    "del-info-a-la-sena",
    "eventos-para-el-mostrador",
    "remarketing",
    "conocer-los-productos",
    "foto-carnet-y-retrato",
    "fotografia-de-producto",
    "edicion-de-archivos",
    "administracion-del-local",
    "organizacion-y-productividad",
    "seguridad-y-cuidado",
]


def entrada(m: dict, hoy: str) -> dict:
    desc = m.get("descripcion", "").strip()
    if "tarea" not in desc.lower():
        desc = f"{desc} {SUFIJO}".strip()
    if not m.get("categoria") or not m.get("etiquetas"):
        raise SystemExit(f"{m['slug']}: falta categoria o etiquetas en meta.json")
    return {
        "slug": m["slug"],
        "titulo": m["titulo"],
        "descripcion": desc,
        "actualizado": m.get("actualizado") or hoy,
        "categoria": m["categoria"],
        "etiquetas": m["etiquetas"],
    }


def main() -> None:
    hoy = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date().isoformat()
    cursos = [CLOSER] + [json.loads(p.read_text()) for p in sorted(AQUI.glob("*/meta.json"))]
    lista = [entrada(m, hoy) for m in cursos]
    lista.sort(key=lambda e: ORDEN.index(e["slug"]) if e["slug"] in ORDEN else len(ORDEN))
    salida = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "indice.json"
    salida.write_text(json.dumps(lista, ensure_ascii=False, indent=1) + "\n")
    for e in lista:
        print(f"{e['categoria']:<20} {e['slug']:<30} {', '.join(e['etiquetas'])}")
    print(f"→ {salida} ({len(lista)} cursos)")


if __name__ == "__main__":
    main()
