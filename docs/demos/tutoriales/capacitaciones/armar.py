#!/usr/bin/env python3
"""Arma el cuaderno de estudio de un curso de Capacitaciones.

Uso: python3 armar.py <carpeta-del-curso>
La carpeta tiene curso.md (el texto), practica.json (tareas y mini evaluaciones) y
meta.json (título, portada, plan, glosario, resúmenes «Para recordar», figuras). Escribe
<carpeta>/cuaderno.html (la página) y <carpeta>/index.html (la misma, envuelta para subir al R2).
Formato del curso: ver FORMATO.md.
"""
import html
import json
import re
import sys
from pathlib import Path

AQUI = Path(sys.argv[1]).resolve()
BASE = Path(__file__).parent
meta = json.loads((AQUI / "meta.json").read_text(encoding="utf-8"))
md = (AQUI / "curso.md").read_text(encoding="utf-8")
md = md.replace("&#32;", " ").replace("\\[", "[").replace("\\]", "]")

SALTEAR = tuple(meta.get("saltear", []))
YO = meta.get("yo", ["Vendedora", "Vos", "Mostrador", "Estudio", "DNX"])
FIGS = meta.get("figuras", {})
RECORDAR = meta.get("recordar", {})


def inline(t: str) -> str:
    t = html.escape(t, quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)
    return t


def etiqueta(lbl: str):
    """[Placa: «X»] → título corto para estudiar (o None si es solo una acotación visual)."""
    lbl = lbl.strip()
    if lbl.startswith(("Cierre con logo", "Chat animado", "Placa animada")):
        return None
    m = re.match(r"Placa (\d+): (.+)", lbl)
    if m:
        return f"{m.group(1)} · {m.group(2).strip('«»')}"
    m = re.match(r"(Placa|Chat|Escena|Pantalla)(?::\s*(.*))?$", lbl)
    if not m:
        return lbl
    tipo, txt = m.group(1), (m.group(2) or "").strip()
    q = re.search(r"«(.+)»", txt)
    cap = txt[:1].upper() + txt[1:] if txt else None
    if tipo == "Placa":
        return q.group(1) if q else cap
    if tipo == "Escena":
        return None if txt.startswith("una mamá") else cap
    if tipo == "Chat":
        return txt if txt.startswith("«") else cap
    return f"En FOTOFFICE: {txt}" if txt else "En FOTOFFICE"


def bloques(lineas):
    """Agrupa líneas en bloques: párrafo, lista, tabla."""
    out, cur, kind = [], [], None
    for ln in lineas + [""]:
        k = None
        s = ln.strip()
        if not s:
            k = None
        elif s.startswith("|"):
            k = "tabla"
        elif re.match(r"^(\s*)(- |\d+\. )", ln):
            k = "lista"
        elif kind == "lista" and ln.startswith("    "):
            k = "lista"
        else:
            k = "p"
        if k != kind or k == "p" or k is None:
            if cur:
                out.append((kind, cur))
            cur = []
        if k:
            cur.append(ln)
        kind = k
    return out


CHAT_RE = re.compile(r"^\*\*([^*]+?):\*\*\s*(.*)$")


def lista_html(items_raw):
    items = [re.sub(r"^\s*(- |\d+\. )", "", x) for x in items_raw]
    # ¿Es una conversación?
    if all(CHAT_RE.match(i) or i.startswith("*Voz:") for i in items) and any(CHAT_RE.match(i) for i in items):
        h = ['<div class="chat">']
        for i in items:
            if i.startswith("*Voz:"):
                txt = i.strip("*")[len("Voz:"):].strip()
                h.append(f'<p class="why"><b>Por qué:</b> {inline(txt)}</p>')
                continue
            quien, txt = CHAT_RE.match(i).groups()
            lado = "me" if any(quien.lower().startswith(y.lower()) for y in YO) else "them"
            h.append(f'<div class="msg {lado}"><span class="who">{html.escape(quien)}</span><p>{inline(txt)}</p></div>')
        h.append("</div>")
        return "".join(h)
    ordenada = re.match(r"^\s*\d+\. ", items_raw[0]) is not None
    check = items[0].startswith("[ ] ")
    tag = "ol" if ordenada else "ul"
    cls = ' class="check"' if check else ""
    lis = []
    for i in items:
        if check:
            i = i[4:]
        lis.append(f"<li>{inline(i)}</li>")
    return f"<{tag}{cls}>{''.join(lis)}</{tag}>"


def tabla_html(rows):
    rows = [r.strip().strip("|").split("|") for r in rows if not re.match(r"^\|\s*-", r.strip())]
    head, body = rows[0], rows[1:]
    th = "".join(f"<th>{inline(c.strip())}</th>" for c in head)
    trs = "".join("<tr>" + "".join(f"<td>{inline(c.strip())}</td>" for c in r) + "</tr>" for r in body)
    return f'<div class="tw"><table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div>'


def cuerpo(lineas):
    h = []
    for kind, ls in bloques(lineas):
        if kind == "tabla":
            h.append(tabla_html(ls))
        elif kind == "lista":
            h.append(lista_html(ls))
        else:
            t = " ".join(x.strip() for x in ls)
            m = re.match(r"^\*Duración: (\d+) minutos?\..*\*$", t)
            if m:
                h.append(f'<p class="dur">Lectura · {m.group(1)} min</p>')
                continue
            m = re.match(r"^\*\*\[(.+?)\]\*\*\s*(.*)$", t)
            if m:
                tit = etiqueta(m.group(1))
                if tit:
                    h.append(f'<h4 class="idea">{inline(tit)}</h4>')
                if m.group(2):
                    h.append(f"<p>{inline(m.group(2))}</p>")
                continue
            h.append(f"<p>{inline(t)}</p>")
    return "\n".join(h)


# --- Recorrer el documento ---------------------------------------------------
secciones = []  # (id, titulo, intro_html, [clases])
cur_sec = None
cur_clase = None
buf = []


def cerrar_bloque():
    global buf
    if cur_clase is not None:
        cur_clase["lineas"] = buf
    elif cur_sec is not None:
        cur_sec["intro"] = buf
    buf = []


for ln in md.splitlines():
    if ln.startswith("# ") and not ln.startswith("## "):
        continue
    if ln.startswith("## "):
        cerrar_bloque()
        tit = ln[3:].strip()
        cur_clase = None
        if tit.startswith(SALTEAR):
            cur_sec = {"skip": True, "clases": []}
        else:
            m = re.match(r"Módulo (\d+)", tit)
            sid = f"m{m.group(1)}" if m else f"x{len(secciones) + 1}"
            cur_sec = {"id": sid, "titulo": tit, "clases": [], "skip": False}
        secciones.append(cur_sec)
        continue
    if ln.startswith("### "):
        cerrar_bloque()
        tit = ln[4:].strip()
        code = tit.split(" ·")[0].strip()
        cur_clase = {"code": code, "titulo": tit}
        cur_sec["clases"].append(cur_clase)
        continue
    buf.append(ln)
cerrar_bloque()

secciones = [s for s in secciones if not s["skip"]]

PRACTICA = json.loads((AQUI / "practica.json").read_text(encoding="utf-8")) if (AQUI / "practica.json").exists() else {}


def titulo_clase(t):
    code, _, resto = t.partition(" · ")
    return code, resto


toc = []
cuerpo_html = []
for s in secciones:
    nombre = s["titulo"].split(" · ", 1)[-1] if "·" in s["titulo"] else s["titulo"]
    etiqueta_sec = s["titulo"].split(" · ")[0] if "·" in s["titulo"] else ""
    lis = "".join(
        f'<li><a href="#{c["code"].lower()}"><span class="code">{c["code"]}</span> {inline(titulo_clase(c["titulo"])[1])}</a></li>'
        for c in s["clases"]
    )
    prac = f'<a class="toc-p" href="#practica-{s["id"]}">✎ Tareas y mini evaluación</a>' if s["id"] in PRACTICA else ""
    toc.append(
        f'<div class="toc-mod"><a class="toc-h" href="#{s["id"]}"><small>{html.escape(etiqueta_sec)}</small>{html.escape(nombre)}</a>'
        + (f'<ol>{lis}</ol>' if lis else "")
        + prac
        + "</div>"
    )
    partes = [f'<section class="mod" id="{s["id"]}">']
    partes.append(f'<header class="mod-h"><small>{html.escape(etiqueta_sec)}</small><h2>{html.escape(nombre)}</h2></header>')
    partes.append(f'<div class="mod-intro">{cuerpo(s.get("intro", []))}</div>')
    if s["id"] in RECORDAR:
        items = "".join(f"<li>{inline(x)}</li>" for x in RECORDAR[s["id"]])
        partes.append(f'<aside class="recordar"><b>Para recordar</b><ul>{items}</ul></aside>')
    for c in s["clases"]:
        code, resto = titulo_clase(c["titulo"])
        cid = code.lower()
        fig = FIGS.get(code, "")
        texto = cuerpo(c["lineas"])
        mdur = re.search(r'<p class="dur">.*?</p>\n?', texto)
        dur = ""
        if mdur:
            dur = mdur.group(0).replace('<p class="dur">', '<span class="dur">').replace("</p>", "</span>").strip()
            texto = texto.replace(mdur.group(0), "")
        partes.append(
            f'<article class="clase" id="{cid}" data-code="{code}">'
            f'<div class="clase-h"><span class="code">{code}</span><h3>{inline(resto)}</h3></div>'
            f'<div class="acciones"><button class="btn-play" data-lesson="{cid}" type="button" id="play-{cid}">'
            f'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>Escuchar</button>'
            f'<label class="hecha"><input type="checkbox" id="ok-{cid}" data-ok="{cid}"> Ya la estudié</label>{dur}</div>'
            f'{fig}<div class="leer">{texto}</div></article>'
        )
    if s["id"] in PRACTICA:
        partes.append(f'<div class="practica" id="practica-{s["id"]}" data-mod="{s["id"]}"></div>')
    partes.append("</section>")
    cuerpo_html.append("\n".join(partes))


def recorrido_html(pasos):
    if not pasos:
        return ""
    lis = "".join(
        ('<li class="hl">' if p.get("hl") else "<li>") + f'<b>{inline(p["t"])}</b><span>{inline(p.get("s", ""))}</span></li>' for p in pasos
    )
    cap = inline(meta.get("recorrido_pie", ""))
    return f'<figure class="fig"><ol class="flow">{lis}</ol><figcaption>{cap}</figcaption></figure>'


def plan_html(plan):
    if not plan:
        return ""
    head = "".join(f"<th>{inline(c)}</th>" for c in plan["columnas"])
    body = "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in fila) + "</tr>" for fila in plan["filas"])
    return f'<div class="tw"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


plantilla = (BASE / "plantilla.html").read_text(encoding="utf-8")
tiempos_f = AQUI / "audio" / "tiempos.json"
audio = {}
if tiempos_f.exists():
    for k, v in json.loads(tiempos_f.read_text()).items():
        audio[k] = {"src": f"audio/{k}.mp3", "t": v}
glosario = "".join(f"<div><b>{inline(t)}</b><p>{inline(d)}</p></div>" for t, d in meta.get("glosario", []))
como = "".join(f"<p>{inline(p)}</p>" for p in meta.get("como_estudiar", []))
out = (
    plantilla.replace("{{TITULO}}", html.escape(meta["titulo"]))
    .replace("{{TITULO_HTML}}", meta.get("titulo_html", html.escape(meta["titulo"])))
    .replace("{{KICKER}}", html.escape(meta.get("kicker", "DNX Estudio · Cuaderno de estudio")))
    .replace("{{BAJADA}}", inline(meta.get("bajada", "")))
    .replace("{{COMO_ESTUDIAR}}", como)
    .replace("{{RECORRIDO}}", recorrido_html(meta.get("recorrido")))
    .replace("{{PLAN}}", plan_html(meta.get("plan")))
    .replace("{{GLOSARIO}}", glosario)
    .replace("{{CORRIGE}}", html.escape(meta.get("corrige", "Daniel")))
    .replace("{{SLUG}}", meta["slug"])
    .replace("{{TOC}}", "\n".join(toc))
    .replace("{{CUERPO}}", "\n".join(cuerpo_html))
    .replace("{{AUDIO}}", json.dumps(audio, separators=(",", ":")))
    .replace("{{PRACTICA}}", json.dumps(PRACTICA, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
)
if not meta.get("glosario"):
    out = re.sub(r'<section class="bloque" id="glosario">.*?</section>', "", out, flags=re.S)
(AQUI / "cuaderno.html").write_text(out, encoding="utf-8")
ENVOLTORIO = (
    '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
    '<meta name="robots" content="noindex, nofollow">\n'
    "<style>[hidden]{display:none!important}body{margin:0}img{max-width:100%}"
    ":root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}</style>\n"
    "</head>\n<body>\n"
)
(AQUI / "index.html").write_text(ENVOLTORIO + out + "\n</body>\n</html>\n", encoding="utf-8")
n = sum(len(s["clases"]) for s in secciones)
falta = [s["id"] for s in secciones if s["id"] not in PRACTICA]
print(f"{meta['slug']}: {len(secciones)} secciones, {n} clases, {len(out)//1024} KB" + (f" · sin práctica: {falta}" if falta else ""))
