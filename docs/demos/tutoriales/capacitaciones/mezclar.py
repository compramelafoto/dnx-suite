#!/usr/bin/env python3
"""Reparte la respuesta correcta de cada pregunta de las mini evaluaciones en posiciones
distintas, para que no se pueda adivinar por la ubicación.

Uso: python3 mezclar.py <practica.json> [...]
Es estable: la mezcla sale del texto de la pregunta, así que correrlo dos veces da lo mismo.
Las opciones con «todas» / «ninguna» quedan al final.
"""
import hashlib
import json
import random
import sys
from collections import Counter
from pathlib import Path


def fija_al_final(o: str) -> bool:
    t = o.lower()
    return t.startswith(("todas las", "ninguna de", "todas las anteriores"))


for ruta in sys.argv[1:]:
    p = Path(ruta)
    datos = json.loads(p.read_text(encoding="utf-8"))
    cuenta = Counter()
    i = 0
    for mod in datos.values():
        for q in mod.get("evaluacion", []):
            ops = q["opciones"]
            correcta = ops[q["correcta"]]
            libres = sorted(o for o in ops if not fija_al_final(o) and o != correcta)
            fijas = [o for o in ops if fija_al_final(o)]
            semilla = int(hashlib.sha256(q["pregunta"].encode()).hexdigest(), 16)
            random.Random(semilla).shuffle(libres)
            if fija_al_final(correcta):
                q["opciones"] = libres + fijas
            else:
                # La correcta rota de lugar pregunta a pregunta: queda repartida en todas las posiciones.
                destino = (i + semilla % 2) % (len(libres) + 1)
                libres.insert(destino, correcta)
                q["opciones"] = libres + fijas
            q["correcta"] = q["opciones"].index(correcta)
            cuenta[q["correcta"]] += 1
            i += 1
    p.write_text(json.dumps(datos, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{p}: correctas por posición {dict(sorted(cuenta.items()))}")
