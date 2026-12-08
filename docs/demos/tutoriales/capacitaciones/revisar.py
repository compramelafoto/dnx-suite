#!/usr/bin/env python3
"""Revisa un curso de Capacitaciones antes de subirlo. Uso: python3 revisar.py <carpeta> [...]"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

PROHIBIDAS = [r"(?i)\bplata\b", r"(?i)\bvelocidad de obturaci", r"\bTODO\b", r"\bXXX\b"]

for carpeta in map(Path, sys.argv[1:]):
    avisos = []
    md = (carpeta / "curso.md").read_text(encoding="utf-8")
    meta = json.loads((carpeta / "meta.json").read_text(encoding="utf-8"))
    prac = json.loads((carpeta / "practica.json").read_text(encoding="utf-8"))
    modulos = re.findall(r"^## Módulo (\d+) · (.+)$", md, re.M)
    clases = re.split(r"^### ", md, flags=re.M)[1:]
    codigos = []
    for c in clases:
        cab, _, cuerpo = c.partition("\n")
        code = cab.split(" ·")[0].strip()
        codigos.append(code)
        cuerpo = cuerpo.split("\n## ")[0]
        n = len(re.findall(r"\w+", cuerpo))
        if n < 200 or n > 600:
            avisos.append(f"{code}: {n} palabras")
    dup = [c for c, k in Counter(codigos).items() if k > 1]
    if dup:
        avisos.append(f"códigos repetidos: {dup}")
    for pat in PROHIBIDAS:
        for m in re.finditer(pat, md + json.dumps(prac, ensure_ascii=False)):
            avisos.append(f"palabra a revisar: {m.group(0)}")
    ids = set()
    pos = Counter()
    nt = nq = 0
    for num, _ in modulos:
        m = prac.get(f"m{num}")
        if not m:
            avisos.append(f"m{num} sin práctica")
            continue
        if not 2 <= len(m["tareas"]) <= 4:
            avisos.append(f"m{num}: {len(m['tareas'])} tareas")
        if not 5 <= len(m["evaluacion"]) <= 6:
            avisos.append(f"m{num}: {len(m['evaluacion'])} preguntas")
        for t in m["tareas"]:
            nt += 1
            if t["id"] in ids:
                avisos.append(f"id repetido {t['id']}")
            ids.add(t["id"])
        for q in m["evaluacion"]:
            nq += 1
            pos[q["correcta"]] += 1
            if not 0 <= q["correcta"] < len(q["opciones"]):
                avisos.append(f"m{num}: correcta fuera de rango")
            if not q.get("explicacion"):
                avisos.append(f"m{num}: pregunta sin explicación")
    for k in ("slug", "titulo", "descripcion", "bajada"):
        if not meta.get(k):
            avisos.append(f"meta sin {k}")
    print(f"== {carpeta.name}: {len(modulos)} módulos, {len(clases)} clases, {nt} tareas, {nq} preguntas, correctas por posición {dict(sorted(pos.items()))}")
    for a in avisos:
        print("   ·", a)
