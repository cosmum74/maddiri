"""Genera le pagine statiche del sito e i file di regole a partire da contenuti/*.toml.

Uso (dalla cartella principale del progetto):
    python3 strumenti/genera_sito.py              # pagine per il sito pubblicato
    python3 strumenti/genera_sito.py --anteprima  # link espliciti a index.html (anteprima locale)

Non servono librerie esterne: basta Python 3.11 o più recente.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import re
import sys
import tomllib
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
PUBBLICO = RADICE / "public"
ID_VALIDO = re.compile(r"^[a-z0-9]{1,24}$")
ZONE = {"trapanese", "palermitano", "madonie", "agrigentino-ovest", "agrigentino-est",
        "nisseno-ennese", "catanese", "sudorientale", "messinese", "nordorientale"}
SPECIALI = ["nessuna", "nonso"]
ETA = [("0-24", "fino a 24 anni"), ("25-44", "25–44"), ("45-64", "45–64"), ("65+", "65 e più")]
PARLA = [("spesso", "sì, spesso"), ("a-volte", "ogni tanto"), ("capisco", "lo capisco ma non lo parlo"),
         ("no", "no")]
VERSIONE_QUIZ = 2  # cambiata dopo la revisione delle domande (novembre 2026)
# indirizzi delle pagine dei giochi (non cambiarli dopo la pubblicazione: i link condivisi smetterebbero di funzionare)
PERCORSO_QUIZ = "comuparri/"
PERCORSO_PAISI = "unnisi/"
IN_LETTERE = {3: "tre", 4: "quattro", 5: "cinque", 6: "sei", 7: "sette", 8: "otto", 9: "nove", 10: "dieci"}


def errore(messaggio: str) -> None:
    sys.exit(f"Errore nei contenuti: {messaggio}")


def carica_contenuti() -> tuple[dict, list[dict]]:
    sito = tomllib.loads((RADICE / "contenuti" / "sito.toml").read_text(encoding="utf-8"))
    domande = tomllib.loads((RADICE / "contenuti" / "domande.toml").read_text(encoding="utf-8"))["domanda"]
    visti = set()
    for d in domande:
        for campo in ("id", "gruppo", "titolo", "testo", "spiegazione", "opzione"):
            if campo not in d:
                errore(f"la domanda {d.get('id', '?')} non ha il campo «{campo}»")
        if not ID_VALIDO.match(d["id"]):
            errore(f"id domanda non valido: {d['id']!r} (solo minuscole e numeri)")
        if d["id"] in visti:
            errore(f"id domanda ripetuto: {d['id']}")
        visti.add(d["id"])
        if d["gruppo"] not in ("base", "extra"):
            errore(f"gruppo non valido in {d['id']}: {d['gruppo']}")
        id_opzioni = set()
        if not 2 <= len(d["opzione"]) <= 6:
            errore(f"la domanda {d['id']} deve avere da 2 a 6 opzioni")
        for o in d["opzione"]:
            if not ID_VALIDO.match(o["id"]) or o["id"] in SPECIALI:
                errore(f"id opzione non valido in {d['id']}: {o['id']!r}")
            if o["id"] in id_opzioni:
                errore(f"opzione ripetuta in {d['id']}: {o['id']}")
            id_opzioni.add(o["id"])
            if o.get("predefinita") and o.get("zone"):
                errore(f"in {d['id']} l'opzione predefinita {o['id']} non deve avere zone")
            sconosciute = set(o.get("zone", [])) - ZONE
            if sconosciute:
                errore(f"zone sconosciute in {d['id']}/{o['id']}: {sorted(sconosciute)}")
        if sum(1 for o in d["opzione"] if o.get("predefinita")) > 1:
            errore(f"la domanda {d['id']} ha più di un'opzione predefinita")
    base = [d for d in domande if d["gruppo"] == "base"]
    if len(base) > 30:
        errore("troppe domande base (massimo 30, per i limiti del database)")
    return sito, domande


# ------------------------------------------------------------------ dati per il browser e il server

def scrivi_dati(sito: dict, domande: list[dict]) -> None:
    comuni = json.loads((PUBBLICO / "dati" / "comuni.json").read_text())["comuni"]
    pubbliche = [{
        "id": d["id"], "gruppo": d["gruppo"], "titolo": d["titolo"], "testo": d["testo"],
        "opzioni": [{"id": o["id"], "testo": o["testo"], **({"nota": o["nota"]} if o.get("nota") else {}),
                     **({"zone": o["zone"]} if o.get("zone") else {}),
                     **({"predefinita": True} if o.get("predefinita") else {})} for o in d["opzione"]],
    } for d in domande]
    (PUBBLICO / "dati" / "domande.json").write_text(json.dumps({
        "versione": VERSIONE_QUIZ,
        "nome": sito["quiz_nome"],
        "soglia": sito.get("soglia_dati", 300),
        "eta": [{"id": a, "testo": b} for a, b in ETA],
        "parla": [{"id": a, "testo": b} for a, b in PARLA],
        "domande": pubbliche,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    regole = {
        "versione": VERSIONE_QUIZ,
        "domande": {d["id"]: {"gruppo": d["gruppo"], "opzioni": [o["id"] for o in d["opzione"]] + SPECIALI}
                    for d in domande},
        "comuni": [c["id"] for c in comuni] + ["fuori-italia", "fuori-estero"],
        "eta": [a for a, _ in ETA],
        "parla": [a for a, _ in PARLA],
    }
    (RADICE / "lib" / "regole.js").write_text(
        "// File generato da strumenti/genera_sito.py: non modificarlo a mano.\n"
        f"export const REGOLE = {json.dumps(regole, ensure_ascii=False)};\n", encoding="utf-8")


# ------------------------------------------------------------------ dati di Paisi (Street View)

# Stessa proiezione di strumenti/prepara_dati.py e di public/static/js/geo.js
_A, _F = 6378137.0, 1 / 298.257223563
_E2 = _F * (2 - _F)
_EP2 = _E2 / (1 - _E2)
_LAT0, _LON0 = math.radians(37.5), math.radians(14)
PELAGIE = "084020"  # Lampedusa e Linosa: sulla mappa stanno in un riquadro, spostate di 130 km a nord
SPOSTAMENTO_PELAGIE_M = 130_000


def _arco(phi: float) -> float:
    e2 = _E2
    return _A * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
                 - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
                 + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
                 - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))


def trasversa(lat: float, lon: float) -> tuple[float, float]:
    phi = math.radians(lat)
    n = _A / math.sqrt(1 - _E2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2
    c = _EP2 * math.cos(phi) ** 2
    a = (math.radians(lon) - _LON0) * math.cos(phi)
    x = n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * _EP2) * a ** 5 / 120)
    y = _arco(phi) - _arco(_LAT0) + n * math.tan(phi) * (
        a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * _EP2) * a ** 6 / 720)
    return x, y


def proiezione_mappa(comuni: list[dict]) -> dict:
    """Scala e origine della mappa del sito, ricavate dalla posizione dei comuni (x = s·E + bx, y = by − s·N)."""
    coppie = [(trasversa(c["lat"], c["lon"]), (c["x"], c["y"])) for c in comuni if c["id"] != PELAGIE]
    n = len(coppie)
    me = sum(p[0][0] for p in coppie) / n
    mn = sum(p[0][1] for p in coppie) / n
    mx = sum(p[1][0] for p in coppie) / n
    my = sum(p[1][1] for p in coppie) / n
    s = (sum((e - me) * (x - mx) - (nn - mn) * (y - my) for (e, nn), (x, y) in coppie)
         / sum((e - me) ** 2 + (nn - mn) ** 2 for (e, nn), _ in coppie))
    bx, by = mx - s * me, my + s * mn
    scarto = max(math.hypot(s * e + bx - x, by - s * nn - y) for (e, nn), (x, y) in coppie)
    if scarto > 2:
        errore(f"la proiezione della mappa non torna (scarto massimo {scarto:.1f} unità): rigenera i dati")
    return {"s": round(s, 10), "bx": round(bx, 4), "by": round(by, 4),
            "spostamento": round(SPOSTAMENTO_PELAGIE_M * s, 4), "pelagie": PELAGIE}


def _rdp(punti: list[tuple[int, int]], tolleranza: float) -> list[tuple[int, int]]:
    """Semplificazione di Ramer-Douglas-Peucker (iterativa)."""
    if len(punti) < 3:
        return punti
    tieni = [False] * len(punti)
    tieni[0] = tieni[-1] = True
    pila = [(0, len(punti) - 1)]
    while pila:
        i, j = pila.pop()
        (ax, ay), (bx, by) = punti[i], punti[j]
        lunghezza = math.hypot(bx - ax, by - ay) or 1
        migliore, indice = 0.0, None
        for k in range(i + 1, j):
            px, py = punti[k]
            d = abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / lunghezza
            if d > migliore:
                migliore, indice = d, k
        if indice is not None and migliore > tolleranza:
            tieni[indice] = True
            pila += [(i, indice), (indice, j)]
    return [p for p, t in zip(punti, tieni) if t]


def sagoma_sicilia(mappa: dict, tolleranza: float = 7, area_minima: float = 50_000) -> str:
    """Contorno semplificato dell'isola maggiore (senza isole minori) per le illustrazioni."""
    pezzi = []
    for pezzo in mappa["costa"].split("M"):
        if not pezzo.strip():
            continue
        inizio, resto = pezzo.split("l", 1)
        x, y = map(int, inizio.split())
        punti = [(x, y)]
        for dx, dy in zip(*[iter(map(int, re.findall(r"-?\d+", resto)))] * 2):
            x, y = x + dx, y + dy
            punti.append((x, y))
        area = abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(punti, punti[1:] + punti[:1]))) / 2
        rx, ry, rl, ra = mappa["riquadroPelagie"]
        if area < area_minima or (rx <= punti[0][0] <= rx + rl and ry <= punti[0][1] <= ry + ra):
            continue
        # anello chiuso: si divide nel punto più lontano dall'inizio e si semplificano le due metà
        x0, y0 = punti[0]
        k = max(range(len(punti)), key=lambda i: (punti[i][0] - x0) ** 2 + (punti[i][1] - y0) ** 2)
        semplice = _rdp(punti[:k + 1], tolleranza)[:-1] + _rdp(punti[k:] + [punti[0]], tolleranza)[:-1]
        if len(semplice) >= 3:
            pezzi.append("M" + " ".join(f"{a} {b}" for a, b in semplice) + "z")
    return "".join(pezzi)


def scrivi_paisi(sito: dict) -> dict:
    comuni = json.loads((PUBBLICO / "dati" / "comuni.json").read_text(encoding="utf-8"))["comuni"]
    mappa = json.loads((PUBBLICO / "dati" / "mappa.json").read_text(encoding="utf-8"))
    proiezione = proiezione_mappa(comuni)
    turni, secondi = int(sito.get("paisi_turni", 5)), int(sito.get("paisi_secondi", 30))
    if not 3 <= turni <= 10:
        errore("paisi_turni deve stare tra 3 e 10")
    if not 10 <= secondi <= 300:
        errore("paisi_secondi deve stare tra 10 e 300")
    chiave = sito.get("google_chiave", "").strip()
    if chiave and not re.fullmatch(r"[A-Za-z0-9_\-]{20,60}", chiave):
        errore("google_chiave non sembra una chiave di Google Maps (comincia di solito con AIza)")
    impostazioni = {"turni": turni, "secondi": secondi, "lancio": sito["lancio_paisi"]}
    (PUBBLICO / "dati" / "paisi.json").write_text(json.dumps(
        {**impostazioni, "nome": sito["paisi_nome"], "chiave": chiave, "proiezione": proiezione,
         "riquadroPelagie": mappa["riquadroPelagie"]},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    elenco = [[c["id"], c["nome"], c["prov"]] for c in comuni]
    (RADICE / "lib" / "paisi-dati.js").write_text(
        "// File generato da strumenti/genera_sito.py: non modificarlo a mano.\n"
        "// Impostazioni di Paisi, proiezione della mappa e confini semplificati dei comuni (ISTAT 2025, CC BY 4.0).\n"
        f"export const IMPOSTAZIONI = {json.dumps(impostazioni, ensure_ascii=False)};\n"
        f"export const PROIEZIONE = {json.dumps(proiezione)};\n"
        f"export const COMUNI = {json.dumps(elenco, ensure_ascii=False, separators=(',', ':'))};\n"
        f"export const CONFINI = {json.dumps(mappa['comuni'], separators=(',', ':'))};\n", encoding="utf-8")
    return {"sagoma": sagoma_sicilia(mappa), "viewBox": mappa["viewBox"], "proiezione": proiezione, "comuni": comuni,
            **impostazioni}


# ------------------------------------------------------------------ foto di Quannu fu?

def dimensioni_jpeg(percorso: Path) -> tuple[int, int]:
    """Larghezza e altezza di un JPEG, leggendo l'intestazione (senza librerie esterne)."""
    dati = percorso.read_bytes()
    i = 2
    while i + 9 < len(dati):
        if dati[i] != 0xFF:
            i += 1
            continue
        marcatore = dati[i + 1]
        if marcatore == 0xFF or 0xD0 <= marcatore <= 0xD9 or marcatore == 0x01:
            i += 1 if marcatore == 0xFF else 2
            continue
        if marcatore in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            return int.from_bytes(dati[i + 7:i + 9], "big"), int.from_bytes(dati[i + 5:i + 7], "big")
        i += 2 + int.from_bytes(dati[i + 2:i + 4], "big")
    raise ValueError(f"non riesco a leggere le dimensioni di {percorso}")


def carica_foto(sito: dict) -> list[dict]:
    elenco = tomllib.loads((RADICE / "contenuti" / "foto.toml").read_text(encoding="utf-8"))["foto"]
    comuni = {c["id"] for c in json.loads((PUBBLICO / "dati" / "comuni.json").read_text(encoding="utf-8"))["comuni"]}
    pronte, visti = [], set()
    for f in elenco:
        for campo in ("id", "file", "anno", "luogo", "alt", "titolo", "descrizione", "autore", "licenza"):
            if campo not in f:
                errore(f"la foto {f.get('id', '?')} non ha il campo «{campo}»")
        if not ID_VALIDO.match(f["id"]) or f["id"] in visti:
            errore(f"id foto non valido o ripetuto: {f['id']!r}")
        visti.add(f["id"])
        if not f["file"].startswith("File:"):
            errore(f"il file della foto {f['id']} deve cominciare con «File:»")
        if f.get("comune") and f["comune"] not in comuni:
            errore(f"comune sconosciuto nella foto {f['id']}: {f['comune']}")
        da, a = f.get("da", f["anno"]), f.get("a", f["anno"])
        if not 1839 <= da <= f["anno"] <= a <= 2030:
            errore(f"anni incoerenti nella foto {f['id']}")
        immagine = PUBBLICO / "foto" / f"{f['id']}.jpg"
        if not immagine.exists():
            print(f"Attenzione: manca public/foto/{f['id']}.jpg, la foto resta fuori (python3 strumenti/prepara_foto.py)")
            continue
        larghezza, altezza = dimensioni_jpeg(immagine)
        pronte.append({
            "id": f["id"], "anno": f["anno"], **({"da": da, "a": a} if (da, a) != (f["anno"], f["anno"]) else {}),
            "luogo": f["luogo"], **({"comune": f["comune"]} if f.get("comune") else {}),
            "alt": f["alt"], "titolo": f["titolo"], "descrizione": f["descrizione"],
            "autore": f["autore"], "licenza": f["licenza"],
            "fonte": "https://commons.wikimedia.org/wiki/" + f["file"].replace(" ", "_"),
            "w": larghezza, "h": altezza,
        })
    (PUBBLICO / "dati" / "foto.json").write_text(json.dumps(
        {"lancio": sito["lancio_quannu"], "foto": pronte}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return pronte


# ------------------------------------------------------------------ riggiole decorative (stessi disegni di riggiole.js)

DISEGNI = [
    lambda a, b: f'<rect width="40" height="40" style="fill:{a}"/><path style="fill:{b}" d="M0 0h12A12 12 0 0 1 0 12zM40 0v12A12 12 0 0 1 28 0zM40 40H28a12 12 0 0 1 12-12zM0 40V28a12 12 0 0 1 12 12zM20 9l11 11-11 11L9 20z"/>',
    lambda a, b: f'<rect width="40" height="40" style="fill:{a}"/><circle cx="20" cy="20" r="10" style="fill:{b}"/><path style="fill:{b}" d="M0 0h10L0 10zM40 0v10L30 0zM40 40H30l10-10zM0 40V30l10 10z"/>',
    lambda a, b: f'<rect width="40" height="40" style="fill:{a}"/><path style="fill:{b}" d="M16 0h8v16h16v8H24v16h-8V24H0v-8h16z"/><rect x="17" y="17" width="6" height="6" style="fill:{a}"/>',
    lambda a, b: f'<rect width="40" height="40" style="fill:{a}"/><path style="fill:{b}" d="M20 3l17 17-17 17L3 20z"/><path style="fill:{a}" d="M20 12l8 8-8 8-8-8z"/>',
]


def fascia_riggiole() -> str:
    colori = [1, 2, 1, 3, 1, 2, 1, 4, 2, 1]
    return "".join(
        f'<svg class="riggiola" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
        f'{DISEGNI[i % 4](f"var(--rg-{c})", "var(--carta)")}</svg>'
        for i, c in enumerate(colori))


# ------------------------------------------------------------------ pagine

def impronta(*file: Path) -> str:
    h = hashlib.sha1()
    for f in file:
        h.update(f.read_bytes())
    return h.hexdigest()[:8]


class Pagine:
    def __init__(self, sito: dict, domande: list[dict], foto: list[dict], paisi: dict, anteprima: bool):
        self.sito = sito
        self.domande = domande
        self.foto = foto
        self.dati_paisi = paisi
        self.anteprima = anteprima
        statico = PUBBLICO / "static"
        self.versione = impronta(statico / "stile.css", *sorted((statico / "js").glob("*.js")))

    def link(self, da: str, a: str) -> str:
        """Link relativo dalla pagina `da` (es. 'mappe/arancina/') alla destinazione `a`."""
        profondita = da.count("/")
        prefisso = "../" * profondita
        if a.endswith("/") and self.anteprima:
            a += "index.html"
        if a == "" and self.anteprima:
            a = "index.html"
        return prefisso + a if (prefisso + a) else "./"

    def pagina(self, percorso: str, titolo: str, descrizione: str, corpo: str, script: str | None,
               classe: str, titolo_completo: bool = False) -> None:
        s = self.sito
        e = html.escape
        url = s["url"].rstrip("/") + "/" + percorso
        titolo_pagina = titolo if titolo_completo else f"{titolo} · {s['nome']}"
        l = lambda a: self.link(percorso, a)  # noqa: E731
        script_tag = (f'<script type="module" src="{l("static/js/" + script + ".js")}?v={self.versione}"></script>'
                      if script else "")
        nav = [(PERCORSO_QUIZ, s["quiz_nome"]), (PERCORSO_PAISI, s["paisi_nome"]), ("quannu/", s["quannu_nome"]),
               ("mappe/", "Le mappe")]
        corrente = ' aria-current="page"'
        voci = "".join(
            f'<a href="{l(a)}"{corrente if percorso.startswith(a) else ""}>{t}</a>' for a, t in nav)
        radice_html = '<html lang="it" data-anteprima>' if self.anteprima else '<html lang="it">'
        documento = f"""<!doctype html>
{radice_html}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(titolo_pagina)}</title>
<meta name="description" content="{e(descrizione)}">
<link rel="canonical" href="{e(url)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="it_IT">
<meta property="og:site_name" content="{e(s['nome'])}">
<meta property="og:title" content="{e(titolo_pagina)}">
<meta property="og:description" content="{e(descrizione)}">
<meta property="og:url" content="{e(url)}">
<meta property="og:image" content="{e(s['url'].rstrip('/'))}/static/condivisione.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#2a4cb3" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#131b30" media="(prefers-color-scheme: dark)">
<link rel="icon" href="{l('static/icona.svg')}" type="image/svg+xml">
<link rel="apple-touch-icon" href="{l('static/icone/apple-touch-icon.png')}">
<link rel="manifest" href="{l('manifest.json')}">
<meta name="apple-mobile-web-app-title" content="{e(s['nome'])}">
<link rel="preload" href="{l('static/font/young-serif.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{l('static/font/hanken-grotesk.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{l('static/stile.css')}?v={self.versione}">
</head>
<body class="{classe}">
<a class="salta" href="#contenuto">Vai al contenuto</a>
<header class="testata">
  <a class="marchio" href="{l('')}">{e(s['nome'])}</a>
  <nav class="menu" aria-label="Sezioni">{voci}</nav>
</header>
<main id="contenuto">
{corpo}
</main>
<footer class="piede">
  <p><a href="{l('info/')}">Come funziona</a> <a href="{l('info/')}#privacy">Privacy</a> <a href="{l('info/')}#dati">Dati e fonti</a></p>
  <p>Fatto in Sicilia, senza pubblicità e senza raccogliere dati personali.</p>
</footer>
{script_tag}
</body>
</html>
"""
        destinazione = PUBBLICO / percorso / "index.html" if percorso else PUBBLICO / "index.html"
        if percorso == "404/":
            destinazione = PUBBLICO / "404.html"
        destinazione.parent.mkdir(parents=True, exist_ok=True)
        destinazione.write_text(documento, encoding="utf-8")

    # -------------------------------------------------------------- singole pagine

    def home(self) -> None:
        e = html.escape
        s = self.sito
        prima = self.domande[0]
        tessere = "".join(
            f'<a class="opzione" href="{self.link("", PERCORSO_QUIZ)}?prima={e(prima["id"])}:{e(o["id"])}">'
            f'<span class="opzione-parola">{e(o["testo"])}</span></a>'
            for o in prima["opzione"])
        piu_viste = ["arancina", "carne", "trottola", "quando", "pacchiona", "soldi"]
        mappe = "".join(
            f'<li><a class="home-tessera" href="{self.link("", "mappe/" + d["id"] + "/")}">'
            f'<svg class="riggiola" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
            f'{DISEGNI[i % 4](f"var(--rg-{[1, 2, 3, 4, 1, 3][i]})", "var(--carta)")}</svg>'
            f'<span>{e(d["titolo"])}</span></a></li>'
            for i, d in enumerate(d for nome in piu_viste for d in self.domande if d["id"] == nome))
        p = self.dati_paisi
        corpo = f"""
<section class="home-eroe">
  <div class="home-eroe-testo">
    <h1 class="eroe-titolo">{e(s['nome'])}</h1>
    <p class="home-eroe-frase">Giochi e mappe sul siciliano di tutti i giorni. Si comincia da {e(s['quiz_nome'])}, il quiz che indovina il tuo paese da come parli.</p>
    <div class="fascia" aria-hidden="true">{fascia_riggiole()}</div>
  </div>
  {self.mappa_parole()}
</section>

<section class="home-quiz" aria-labelledby="titolo-quiz">
  <div class="home-quiz-testo">
    <h2 id="titolo-quiz">{e(s['quiz_nome'])}</h2>
    <p class="home-motto" lang="scn">{e(s['motto'])}.</p>
    <p>Venti domande sulle parole che cambiano da un paese all'altro, e alla fine la mappa indovina da dove vieni. La prima è già qui.</p>
  </div>
  <div class="home-quiz-domanda">
    <p class="home-quiz-prima">{e(prima['testo'])}</p>
    <div class="opzioni opzioni-due">{tessere}</div>
    <p class="nota">Tre minuti, anonimo, senza registrazione.</p>
  </div>
</section>

<section class="home-giochi">
  <article class="home-gioco">
    <a class="home-gioco-figura" href="{self.link('', PERCORSO_PAISI)}" tabindex="-1" aria-hidden="true">{self.illustrazione_paisi()}</a>
    <h2>{e(s['paisi_nome'])} <span class="home-gioco-sotto">Il gioco del giorno</span></h2>
    <p class="home-motto" lang="scn">{e(s.get('paisi_motto', ''))}.</p>
    <p>Ogni giorno {IN_LETTERE[p['turni']]} posti a caso della Sicilia, dentro Street View. In ognuno hai {p['secondi']} secondi per guardarti intorno, poi metti un segno sulla mappa: più ti avvicini, più punti fai. C'è anche la classifica, senza registrazione.</p>
    <p><a class="bottone" href="{self.link('', PERCORSO_PAISI)}" data-paisi-link>Gioca a {e(s['paisi_nome'])}</a></p>
  </article>
  <article class="home-gioco">
    <a class="home-gioco-figura" href="{self.link('', 'quannu/')}" tabindex="-1" aria-hidden="true">{self.pila_di_foto()}</a>
    <h2>{e(s['quannu_nome'])} <span class="home-gioco-sotto">Le foto della Sicilia di una volta</span></h2>
    <p class="home-motto" lang="scn">{e(s['quannu_motto'])}.</p>
    <p>{IN_LETTERE[5].capitalize()} foto storiche al giorno, da Messina a Trapani: per ognuna devi indovinare l'anno. Più ti avvicini, più punti fai.</p>
    <p><a class="bottone" href="{self.link('', 'quannu/')}">Gioca a {e(s['quannu_nome'])}</a></p>
  </article>
</section>

<section class="home-mappe">
  <h2>Le mappe del siciliano</h2>
  <p>Ogni risposta al quiz finisce su una mappa, comune per comune. Più si gioca, più la mappa diventa precisa.</p>
  <ul class="home-tessere">{mappe}</ul>
  <p><a href="{self.link('', 'mappe/')}">Tutte le mappe</a></p>
</section>
"""
        self.pagina("", f"{s['nome']}: giochi e mappe sul siciliano",
                    s["descrizione"], corpo, "home", "pagina-home", titolo_completo=True)

    def mappa_parole(self) -> str:
        """La Sicilia con i nomi della trottola, ognuno nella zona dove lo collocano gli studi
        (le zone di contenuti/domande.toml), su una città di quella zona."""
        domanda = next((d for d in self.domande if d["id"] == "trottola"), None)
        if not domanda:
            return ""
        perno = {c["nome"]: c for c in self.dati_paisi["comuni"]}
        # per ogni zona: la città dove mettere il punto, e dove scrivere la parola rispetto al punto
        # (spostamento orizzontale e verticale, allineamento del testo)
        posti = {
            "trapanese": ("Trapani", 30, 165, "start"),
            "palermitano": ("Palermo", -40, 165, "start"),
            "agrigentino-ovest": ("Agrigento", 0, -70, "middle"),
            "agrigentino-est": ("Agrigento", 0, -70, "middle"),
            "nisseno-ennese": ("Caltanissetta", 40, -60, "start"),
            "catanese": ("Catania", -40, 170, "end"),
            "messinese": ("Messina", -50, 175, "end"),
        }
        numeri = [int(n) for n in re.findall(r"\d+", self.dati_paisi["sagoma"])]
        xs, ys = numeri[0::2], numeri[1::2]
        margine = 70
        x0, y0 = min(xs) - margine, min(ys) - margine
        larghezza, altezza = max(xs) - x0 + margine, max(ys) - y0 + margine
        segni, parole, etichette = [], [], []
        for o in domanda["opzione"]:
            zona = next((z for z in o.get("zone", []) if z in posti), None)
            if not zona:
                continue
            citta, dx, dy, ancora = posti[zona]
            c = perno[citta]
            segni.append(f'<circle cx="{c["x"]}" cy="{c["y"]}" r="34"/>')
            parole.append(f'<text x="{c["x"] + dx}" y="{c["y"] + dy}" text-anchor="{ancora}">{html.escape(o["testo"])}</text>')
            etichette.append(f'{html.escape(o["testo"])} ({html.escape(citta)})')
        descrizione = "Mappa della Sicilia con i nomi siciliani della trottola: " + ", ".join(etichette) + "."
        return (
            f'<figure class="home-parole">'
            f'<svg viewBox="{x0} {y0} {larghezza} {altezza}" role="img" aria-label="{html.escape(descrizione)}">'
            f'<path class="terra" d="{self.dati_paisi["sagoma"]}"/>'
            f'<g class="segni">{"".join(segni)}</g><g class="parole" lang="scn">{"".join(parole)}</g></svg>'
            f'<figcaption>Una trottola, cinque nomi. '
            f'<a href="{self.link("", "mappe/trottola/")}">E tu comu a chiami?</a></figcaption></figure>')

    def pila_di_foto(self) -> str:
        """Tre foto di Quannu fu? una sull'altra, come stampe sul tavolo (senza anni: non si svela niente)."""
        preferite = ["trezza1930", "spada1965", "vulcano1888"]
        per_id = {f["id"]: f for f in self.foto}
        scelte = [per_id[i] for i in preferite if i in per_id] or self.foto[:3]
        return '<span class="home-pila">' + "".join(
            f'<img src="{self.link("", "foto/" + f["id"] + ".jpg")}" alt="" width="{f["w"]}" height="{f["h"]}" '
            f'loading="lazy" decoding="async">' for f in scelte[:3]) + "</span>"

    def illustrazione_paisi(self) -> str:
        """La Sicilia con un segno sbagliato, il posto giusto e la distanza tra i due (solo disegno)."""
        perno = {c["nome"]: c for c in self.dati_paisi["comuni"]}
        vero, segno = perno["Enna"], perno["Corleone"]
        numeri = [int(n) for n in re.findall(r"\d+", self.dati_paisi["sagoma"])]
        xs, ys = numeri[0::2], numeri[1::2]
        margine = 60
        x0, y0 = min(xs) - margine, min(ys) - margine
        larghezza, altezza = max(xs) - x0 + margine, max(ys) - y0 + margine
        return (
            f'<svg class="paisi-anteprima" viewBox="{x0} {y0} {larghezza} {altezza}" aria-hidden="true" focusable="false">'
            f'<path class="terra" d="{self.dati_paisi["sagoma"]}"/>'
            f'<line class="distanza" x1="{segno["x"]}" y1="{segno["y"]}" x2="{vero["x"]}" y2="{vero["y"]}"/>'
            f'<circle class="segno" cx="{segno["x"]}" cy="{segno["y"]}" r="105"/>'
            f'<circle class="vero" cx="{vero["x"]}" cy="{vero["y"]}" r="125"/></svg>')

    def quiz(self) -> None:
        corpo = f"""
<section class="quiz" data-quiz>
  <div class="quiz-intro">
    <h1>{html.escape(self.sito['quiz_nome'])} Il quiz del siciliano</h1>
    <p>Venti domande su parole e pronunce che cambiano da una zona all'altra della Sicilia. Rispondi come parli a casa, non come si dovrebbe dire. Alla fine ti mostriamo il paese che parla più come te.</p>
    <noscript><p class="avviso">Per giocare serve JavaScript attivo nel browser.</p></noscript>
  </div>
</section>
"""
        self.pagina(PERCORSO_QUIZ, f"{self.sito['quiz_nome']} Il quiz che indovina il tuo paese da come parli siciliano",
                    "Venti domande sul dialetto siciliano: arancina o arancino, quannu o quandu, picciuli o soddi. "
                    "Alla fine la mappa indovina il tuo paese.", corpo, "quiz", "pagina-quiz")

    def paisi(self) -> None:
        e = html.escape
        p = self.dati_paisi
        corpo = f"""
<section class="paisi" data-paisi>
  <div class="paisi-intro" data-intro>
    <h1>{e(self.sito['paisi_nome'])} Il gioco del giorno</h1>
    <p lang="scn" class="nota">{e(self.sito.get('paisi_motto', ''))}.</p>
    <p>Ti portiamo in {IN_LETTERE[p['turni']]} posti a caso della Sicilia, dentro Street View. In ogni posto hai {p['secondi']} secondi per guardarti intorno, e se vuoi per fare qualche passo; poi metti un segno sulla mappa dove pensi di essere. Più ti avvicini, più punti fai: fino a mille a posto. I posti cambiano ogni giorno a mezzanotte e sono uguali per tutti.</p>
    <noscript><p class="avviso">Per giocare serve JavaScript attivo nel browser.</p></noscript>
  </div>
</section>
"""
        self.pagina(PERCORSO_PAISI, f"{self.sito['paisi_nome']} Indovina dove sei in Sicilia con Street View",
                    f"Il gioco del giorno sulla Sicilia: {IN_LETTERE[p['turni']]} posti a caso in Street View, {p['secondi']} secondi "
                    "per guardarti intorno e un segno sulla mappa. Con la classifica, senza registrazione.",
                    corpo, "paisi", "pagina-paisi")

    def quannu(self) -> None:
        e = html.escape
        nome = self.sito["quannu_nome"]
        corpo = f"""
<section class="quannu" data-quannu>
  <div class="quannu-intro">
    <h1>{e(nome)}</h1>
    <p lang="scn" class="nota">{e(self.sito['quannu_motto'])}.</p>
    <p>Cinque foto storiche della Sicilia al giorno: per ognuna scegli l'anno in cui è stata scattata. Più ti avvicini, più punti fai, fino a mille a foto.</p>
    <noscript><p class="avviso">Per giocare serve JavaScript attivo nel browser.</p></noscript>
  </div>
</section>
"""
        self.pagina("quannu/", f"{nome} Indovina l'anno delle foto storiche della Sicilia",
                    "Cinque foto storiche della Sicilia al giorno: indovina in che anno sono state scattate.",
                    corpo, "quannu", "pagina-quannu")

    def mappe(self) -> None:
        e = html.escape

        def elenco(gruppo: str) -> str:
            return "".join(
                f'<li><a href="{self.link("mappe/", "mappe/" + d["id"] + "/")}">{e(d["titolo"])}</a></li>'
                for d in self.domande if d["gruppo"] == gruppo)

        corpo = f"""
<section class="sezione">
  <h1>Le mappe del siciliano</h1>
  <p>Ogni domanda del quiz ha la sua mappa: per ogni comune mostriamo la risposta più data da chi ci è cresciuto. Le mappe si aggiornano da sole a ogni partita.</p>
  <h2>Le venti domande del quiz</h2>
  <ul class="elenco-mappe">{elenco('base')}</ul>
  <h2>Le domande extra</h2>
  <p>Per alcune domande extra gli studi non dicono dove si usa ogni parola: quelle mappe compaiono appena arrivano le prime venti risposte.</p>
  <ul class="elenco-mappe">{elenco('extra')}</ul>
</section>
"""
        self.pagina("mappe/", "Le mappe del dialetto siciliano, comune per comune",
                    "Dove si dice arancina e dove arancino, dove quannu e dove quandu: le mappe del siciliano "
                    "costruite con le risposte dei giocatori.", corpo, None, "pagina-mappe")

        for d in self.domande:
            percorso = f"mappe/{d['id']}/"
            varianti = ", ".join(e(o["testo"]) for o in d["opzione"])
            corpo = f"""
<article class="sezione mappa-domanda" data-mappa-domanda="{e(d['id'])}">
  <p class="briciole"><a href="{self.link(percorso, 'mappe/')}">Le mappe</a></p>
  <h1>{e(d['titolo'])}</h1>
  <p class="mappa-spiegazione">{e(d['spiegazione'])}</p>
  <p class="mappa-domanda-testo">La domanda del quiz: <q>{e(d['testo'])}</q> Le risposte possibili: {varianti}.</p>
  <div class="mappa-vista" data-vista>
    <p class="nota">Carico la mappa…</p>
  </div>
  <p><a class="bottone" href="{self.link(percorso, PERCORSO_QUIZ)}">Rispondi anche tu: fai il quiz</a></p>
</article>
"""
            self.pagina(percorso, d["titolo"],
                        f"{d['spiegazione']} La mappa comune per comune, costruita con le risposte dei siciliani.",
                        corpo, "mappe", "pagina-mappa")

    def info(self) -> None:
        e = html.escape
        crediti = "".join(
            f'<li>{e(f["titolo"])} ({f["anno"] if "da" not in f else str(f["da"]) + "–" + str(f["a"])}): '
            f'{e(f["autore"])}, {e(f["licenza"])}, <a href="{e(f["fonte"])}">Wikimedia Commons</a>.</li>'
            for f in sorted(self.foto, key=lambda x: x["anno"]))
        corpo = f"""
<article class="sezione testo-lungo">
  <h1>Come funziona</h1>
  <p>{html.escape(self.sito['nome'])}, in siciliano «{html.escape(self.sito['significato'])}», raccoglie giochi e mappe sul siciliano parlato. Non insegna come si dovrebbe dire: registra come si dice davvero, paese per paese.</p>

  <h2>Come «{html.escape(self.sito['quiz_nome'])}» indovina il tuo paese</h2>
  <p>Per ogni comune calcoliamo quanto sono comuni le tue risposte tra chi ci è cresciuto, tenendo conto anche dei comuni vicini. Il paese dove le tue venti risposte sono, tutte insieme, più frequenti è la nostra stima. La «parola che ti ha tradito» è la risposta che separa di più quel paese dal resto della Sicilia.</p>
  <p>All'inizio le risposte sono poche, così la stima parte da quello che dicono gli studi di dialettologia sulle grandi aree dell'isola (per esempio, che nel Messinese si dice <i>quandu</i> e non <i>quannu</i>). Man mano che arrivano le risposte, contano solo i dati raccolti.</p>

  <h2 id="unnisi">Come funziona {e(self.sito['paisi_nome'])}</h2>
  <p>Ogni giorno il sito sceglie {IN_LETTERE[self.dati_paisi['turni']]} posti a caso in Sicilia, isole comprese, tra quelli fotografati da Google Street View: prima un comune a caso, poi un punto dove ci sono case (quasi sempre in paese o in città, ogni tanto in una frazione) e la foto di Street View più vicina. In ogni posto hai {self.dati_paisi['secondi']} secondi; se allo scadere hai già messo il segno sulla mappa vale quello, altrimenti il posto vale zero.</p>
  <p>I punti dipendono dalla distanza tra il tuo segno e il posto vero: mille entro cento metri, circa 870 a 5 km, 750 a 10 km, 420 a 30 km, 240 a 50 km e quasi niente oltre i 150 km. Il conto lo fa il server, così vale per tutti allo stesso modo.</p>
  <p>Per entrare in classifica basta scegliere un nome, senza registrazione e senza password. Il nome resta legato al tuo browser con un codice segreto, così nessun altro può usarlo; per giocare con lo stesso nome su un altro telefono c'è un link apposta. Nella classifica di ogni giorno conta solo la prima partita. È una classifica tra amici, basata sulla fiducia: chi vuole imbrogliare ci riesce, ma non vince niente. I nomi offensivi vengono tolti.</p>

  <h2 id="privacy">Privacy</h2>
  <p>Non chiediamo email o numero di telefono e non usiamo cookie. Quando invii le risposte al quiz salviamo soltanto: le risposte, il comune in cui sei cresciuto, la fascia d'età e quanto parli siciliano (questi ultimi due sono facoltativi), il giorno dell'invio. Il tuo indirizzo IP non viene salvato: lo usiamo per pochi minuti, solo in memoria, per bloccare chi prova a inviare centinaia di risposte finte.</p>
  <p>Le eventuali parole scritte a mano («nessuna di queste») servono solo a migliorare le domande e non vengono pubblicate. Il tuo browser ricorda l'ultima partita e le statistiche dei giochi nella memoria locale del dispositivo: puoi cancellarle quando vuoi dalle impostazioni del browser. Le partite di {e(self.sito['quannu_nome'])} non vengono inviate a nessuno.</p>
  <p>Le partite di {e(self.sito['paisi_nome'])} passano dal nostro server, che sceglie i posti e calcola i punti: per ogni partita salviamo i segni che metti sulla mappa, i punti e i tempi, senza sapere chi sei, e li cancelliamo dopo 30 giorni. Se entri in classifica, il nome che scegli e i tuoi punteggi sono pubblici e restano finché la classifica esiste: non usare il tuo nome e cognome veri. Nel browser resta il codice segreto del nome.</p>
  <p>{e(self.sito['paisi_nome'])} usa Google Maps e Street View. Si caricano solo quando premi «Gioca»: da quel momento Google riceve il tuo indirizzo IP e i dati tecnici che servono a mostrare le immagini, come per qualunque mappa di Google su un altro sito. Giocando accetti i <a href="https://policies.google.com/terms">Termini di servizio di Google</a> e i <a href="https://www.google.com/help/terms_maps/">Termini di servizio aggiuntivi di Google Maps</a>; vale anche l'<a href="https://policies.google.com/privacy">Informativa sulla privacy di Google</a>.</p>
  <p>Il sito è ospitato da Cloudflare, che per far funzionare il servizio tratta gli indirizzi IP dei visitatori come qualunque fornitore di hosting.</p>

  <h2 id="dati">Dati e fonti</h2>
  <ul>
    <li>Confini dei comuni: ISTAT, confini amministrativi al 1° gennaio 2025, licenza CC BY 4.0, semplificati per il web.</li>
    <li>Centri abitati, frazioni e numero di edifici (per scegliere i posti di Unni si? dove ci sono case): ISTAT, basi territoriali 2021, licenza CC BY 4.0.</li>
    <li>Immagini e mappe di {e(self.sito['paisi_nome'])}: Google Maps e Google Street View, mostrate con gli strumenti ufficiali di Google.</li>
    <li>Popolazione, altitudine, abitanti, patroni e nomi in siciliano dei comuni: Wikidata, licenza CC0.</li>
    <li>Le zone usate per la stima iniziale seguono la classificazione dei dialetti siciliani di Giorgio Piccitto, ripresa negli studi successivi; le singole varianti vengono da lavori di dialettologia e da cataloghi dei beni etnografici della Regione.</li>
    <li>I conteggi delle risposte, anonimi e aggregati per comune, sono pubblici: chiunque può usarli citando la fonte.</li>
    <li>Caratteri tipografici: Young Serif e Hanken Grotesk, licenza SIL Open Font.</li>
  </ul>

  <h2 id="foto">Le foto di «{e(self.sito['quannu_nome'])}»</h2>
  <p>Vengono tutte da Wikimedia Commons e sono in pubblico dominio o con licenza libera. Sul sito sono ridimensionate, e alcune sono ritagliate per togliere bordi, cornici e didascalie che avrebbero svelato la data.</p>
  <ul class="crediti-foto">{crediti}</ul>
</article>
"""
        self.pagina("info/", "Come funziona, privacy e fonti",
                    "Come il quiz indovina il tuo paese, quali dati raccogliamo (pochissimi) e da dove vengono le mappe.",
                    corpo, None, "pagina-info")

    def non_trovata(self) -> None:
        corpo = f"""
<section class="sezione">
  <h1>Unni sì capitatu?</h1>
  <p>Questa pagina non esiste. Torna alla <a href="/">pagina iniziale</a> o gioca a <a href="/{PERCORSO_PAISI}">{html.escape(self.sito['paisi_nome'])}</a>.</p>
</section>
"""
        # la pagina 404 viene servita da qualunque percorso: link assoluti
        self.pagina("404/", "Pagina non trovata", "Pagina non trovata.", corpo, None, "pagina-404")
        testo = (PUBBLICO / "404.html").read_text(encoding="utf-8")
        testo = re.sub(r'(href|src)="(\.\./)+', r'\1="/', testo)
        (PUBBLICO / "404.html").write_text(testo, encoding="utf-8")

    def manifest(self) -> None:
        s = self.sito
        dati = {
            "name": s["nome"],
            "short_name": s["nome"],
            "description": s["descrizione"],
            "lang": "it",
            "start_url": "./",
            "scope": "./",
            "display": "standalone",
            "background_color": "#ffffff",
            "theme_color": "#2a4cb3",
            "icons": [
                {"src": "static/icone/icona-192.png", "sizes": "192x192", "type": "image/png"},
                {"src": "static/icone/icona-512.png", "sizes": "512x512", "type": "image/png"},
                {"src": "static/icone/icona-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            ],
        }
        (PUBBLICO / "manifest.json").write_text(json.dumps(dati, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    def sitemap(self) -> None:
        base = self.sito["url"].rstrip("/")
        percorsi = ["", PERCORSO_QUIZ, PERCORSO_PAISI, "quannu/", "mappe/", "info/"] + [f"mappe/{d['id']}/" for d in self.domande]
        voci = "".join(f"<url><loc>{base}/{p}</loc></url>" for p in percorsi)
        (PUBBLICO / "sitemap.xml").write_text(
            f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            f"{voci}</urlset>\n", encoding="utf-8")
        (PUBBLICO / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: {base}/sitemap.xml\n",
                                             encoding="utf-8")


def main() -> None:
    argomenti = argparse.ArgumentParser(description=__doc__)
    argomenti.add_argument("--anteprima", action="store_true", help="link espliciti a index.html")
    opzioni = argomenti.parse_args()
    sito, domande = carica_contenuti()
    scrivi_dati(sito, domande)
    paisi = scrivi_paisi(sito)
    foto = carica_foto(sito)
    pagine = Pagine(sito, domande, foto, paisi, opzioni.anteprima)
    pagine.home()
    pagine.quiz()
    pagine.paisi()
    pagine.quannu()
    pagine.mappe()
    pagine.info()
    pagine.non_trovata()
    pagine.manifest()
    pagine.sitemap()
    print(f"Pagine generate in {PUBBLICO} ({len(domande)} domande, {len(foto)} foto, versione risorse {pagine.versione}).")


if __name__ == "__main__":
    main()
