#!/usr/bin/env python3
"""Graba el audio de cada clase del cuaderno con la voz Elena (es-AR) de Microsoft (edge-tts).

Entrada: lecturas.json  ({"v01": ["texto 1", "texto 2", ...], ...}), sacado de la página con
         window.__eveCola(id), así el audio sigue exactamente el mismo orden que el resaltado.
Salida:  audio/<clase>.mp3 y audio/tiempos.json ({"v01": [0, 2.31, ...]}: segundo en que empieza cada trozo).

Uso: <venv con edge-tts>/bin/python voz.py
Cada trozo se guarda en .cache-voz/ por su texto: si se corrige una frase, solo se vuelve a grabar esa.
"""
import asyncio
import hashlib
import json
import subprocess
from pathlib import Path

import edge_tts

AQUI = Path(__file__).parent
VOZ = "es-AR-ElenaNeural"
CACHE = AQUI / ".cache-voz"
SALIDA = AQUI / "audio"
CACHE.mkdir(exist_ok=True)
SALIDA.mkdir(exist_ok=True)

lecturas = json.loads((AQUI / "lecturas.json").read_text(encoding="utf-8"))


def archivo(texto: str) -> Path:
    h = hashlib.sha1(f"{VOZ}|{texto}".encode()).hexdigest()[:16]
    return CACHE / f"{h}.mp3"


async def grabar(texto: str, sem: asyncio.Semaphore):
    dest = archivo(texto)
    if dest.exists() and dest.stat().st_size > 0:
        return
    async with sem:
        for intento in range(4):
            try:
                tmp = dest.with_suffix(".tmp")
                await edge_tts.Communicate(texto, VOZ).save(str(tmp))
                tmp.rename(dest)
                return
            except Exception as e:  # red o límite del servicio: reintentar
                if intento == 3:
                    raise RuntimeError(f"No se pudo grabar: {texto[:60]}… ({e})")
                await asyncio.sleep(2 * (intento + 1))


def duracion(p: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                       capture_output=True, text=True, check=True, stdin=subprocess.DEVNULL)
    return float(r.stdout.strip())


async def main():
    sem = asyncio.Semaphore(6)
    todos = sorted({t for ts in lecturas.values() for t in ts})
    print(f"{len(todos)} trozos, {sum(map(len, todos))} caracteres")
    await asyncio.gather(*(grabar(t, sem) for t in todos))

    tiempos = {}
    for clase, textos in lecturas.items():
        inicio, t = [], 0.0
        lista = SALIDA / f".{clase}.txt"
        lineas = []
        for tx in textos:
            p = archivo(tx)
            inicio.append(round(t, 2))
            t += duracion(p)
            lineas.append(f"file '{p.resolve()}'")
        lista.write_text("\n".join(lineas))
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lista),
                        "-c:a", "libmp3lame", "-b:a", "48k", "-ac", "1", str(SALIDA / f"{clase}.mp3")], check=True)
        lista.unlink()
        tiempos[clase] = inicio
        print(f"{clase}: {len(textos)} trozos, {t/60:.1f} min")
    (SALIDA / "tiempos.json").write_text(json.dumps(tiempos))


asyncio.run(main())
