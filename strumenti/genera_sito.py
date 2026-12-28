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
import shutil
import sys
import tomllib
from pathlib import Path

import mappa_dialetti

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


# La descrizione scritta in sito.toml fino a dicembre 2026, con tre giochi: se è ancora questa, il sito usa
# quella nuova con tutti i giochi. Una descrizione cambiata a mano resta com'è.
DESCRIZIONE_VECCHIA = ("Giochi e mappe sul siciliano: Comu parri?, il quiz che indovina il tuo paese da come parli, "
                       "Unni si?, il gioco del giorno con Street View, e Quannu fu?, le foto della Sicilia di una volta.")


def descrizione_sito(sito: dict) -> str:
    if sito.get("descrizione") and sito["descrizione"].strip() != DESCRIZIONE_VECCHIA:
        return sito["descrizione"]
    return (f"Giochi e mappe sul siciliano: {sito['quiz_nome']}, il quiz che indovina il tuo paese da come parli; "
            f"{sito['paisi_nome']}, il gioco del giorno con Street View; {sito['quannu_nome']}, le foto della Sicilia "
            f"di una volta; «{impostazione(sito, 'muttu_nome')}», i proverbi.")


def carica_contenuti() -> tuple[dict, list[dict]]:
    sito = tomllib.loads((RADICE / "contenuti" / "sito.toml").read_text(encoding="utf-8"))
    sito["descrizione"] = descrizione_sito(sito)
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
    limiti = {}
    for voce in ("partite_al_giorno", "partite_al_mese"):
        valore = impostazione(sito, f"paisi_{voce}")
        if not valore.isdigit():
            errore(f"paisi_{voce} deve essere un numero intero (0 = nessun limite)")
        limiti[voce] = int(valore)
    impostazioni = {"turni": turni, "secondi": secondi, "lancio": sito["lancio_paisi"], **limiti}
    # gli altri giochi, da proporre quando qui le partite del giorno sono finite
    altri = [[PERCORSO_QUIZ, sito["quiz_nome"]], ["quannu/", sito["quannu_nome"]], [PERCORSO_MUTTU, impostazione(sito, "muttu_nome")]]
    (PUBBLICO / "dati" / "paisi.json").write_text(json.dumps(
        {"turni": turni, "secondi": secondi, "lancio": sito["lancio_paisi"], "nome": sito["paisi_nome"],
         "motto": sito.get("paisi_motto", ""), "chiave": chiave, "altri": altri, "proiezione": proiezione,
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
            "w": larghezza, "h": altezza, **data_di_ingresso(f, "foto.toml"),
        })
    (PUBBLICO / "dati" / "foto.json").write_text(json.dumps(
        {"lancio": sito["lancio_quannu"], "nome": sito["quannu_nome"], "motto": sito.get("quannu_motto", ""),
         "foto": pronte}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return pronte


# ------------------------------------------------------------------ parola del giorno, proverbi, curiosità

# Valori che non stanno in contenuti/sito.toml (quel file non si aggiorna con i pacchetti):
# se un giorno si vogliono cambiare, basta aggiungere la stessa voce in sito.toml.
PREDEFINITI = {
    "motto_sito": "A Sicilia, paisi pi paisi",
    # Partite di Unni si? al giorno (giorno di Google: si azzera alle 9 circa, ora italiana). Dev'essere sotto
    # il limite giornaliero messo su Google (nel README si consiglia il doppio): così chi arriva quando sono
    # finite legge un messaggio chiaro invece di un errore di Google. 0 = nessun limite.
    "paisi_partite_al_giorno": 150,
    # Partite al mese: un po' sotto i 5.000 caricamenti di Street View che Google regala ogni mese. Se si alza
    # il limite del giorno, il sito distribuisce da solo quelle che restano, così non si paga mai niente.
    "paisi_partite_al_mese": 4700,
    # Un indirizzo email da mostrare nella pagina «Come funziona» (vuoto: non si mostra niente)
    "contatto": "",
    "muttu_nome": "Comu si dicìa 'na vota",
    "muttu_motto": "Iu accuminciu u muttu, tu u finisci",
    "lancio_muttu": "2026-12-17",
    "lancio_parola": "2026-12-17",
}
PERCORSO_MUTTU = "muttu/"
DATA_VALIDA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def impostazione(sito: dict, voce: str) -> str:
    valore = sito.get(voce, PREDEFINITI[voce])
    if voce.startswith("lancio_") and not DATA_VALIDA.match(str(valore)):
        errore(f"{voce} deve essere una data come 2026-12-17")
    if voce == "contatto" and valore and not re.fullmatch(r"[^@\s<>\"]+@[^@\s<>\"]+\.[a-z]{2,}", str(valore)):
        errore("contatto deve essere un indirizzo email, per esempio ciao@maddiri.com")
    return str(valore)


def data_di_ingresso(voce: dict, nome_file: str) -> dict[str, str]:
    """La data da cui una voce aggiunta in seguito entra nella scelta del giorno (`dal`, vedi delgiorno.js)."""
    dal = str(voce.get("dal", "")).strip()
    if dal and not DATA_VALIDA.match(dal):
        errore(f"in {nome_file} la voce {voce['id']} ha una data «dal» non valida: serve una data come 2026-12-28")
    return {"dal": dal} if dal else {}


def _elenco(nome_file: str, chiave: str, campi: tuple[str, ...], facoltativi: tuple[str, ...] = ()) -> list[tuple[dict, dict]]:
    """Legge un elenco da contenuti/, controlla id e campi obbligatori e toglie gli spazi in più."""
    voci = tomllib.loads((RADICE / "contenuti" / nome_file).read_text(encoding="utf-8")).get(chiave, [])
    visti, pulite = set(), []
    for v in voci:
        for campo in ("id",) + campi:
            if not isinstance(v.get(campo), str) or not v[campo].strip():
                errore(f"in {nome_file} la voce {v.get('id', '?')} non ha il campo «{campo}»")
        if not ID_VALIDO.match(v["id"]) or v["id"] in visti:
            errore(f"in {nome_file} id non valido o ripetuto: {v['id']!r} (solo minuscole e numeri)")
        visti.add(v["id"])
        pulita = {campo: v[campo].strip() for campo in ("id",) + campi}
        for campo in facoltativi:
            if isinstance(v.get(campo), str) and v[campo].strip():
                pulita[campo] = v[campo].strip()
        pulita.update(data_di_ingresso(v, nome_file))
        pulite.append((pulita, v))
    return pulite


def carica_parole(sito: dict) -> list[dict]:
    parole = [p for p, _ in _elenco("parole.toml", "parola",
                                    ("parola", "categoria", "significato", "esempio", "traduzione", "origine"),
                                    ("varianti", "provenienza"))]
    if not parole:
        errore("contenuti/parole.toml non contiene parole")
    (PUBBLICO / "dati" / "parole.json").write_text(json.dumps(
        {"lancio": impostazione(sito, "lancio_parola"), "parole": parole}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    return parole


def carica_proverbi(sito: dict) -> list[dict]:
    proverbi = [p for p, _ in _elenco("proverbi.toml", "muttu", ("inizio", "fine", "significato"))]
    if len(proverbi) < 5:
        errore("per il gioco dei proverbi servono almeno cinque proverbi")
    finali = [p["fine"].lower() for p in proverbi]
    doppi = {f for f in finali if finali.count(f) > 1}
    if doppi:
        errore(f"in proverbi.toml due proverbi hanno lo stesso finale: {sorted(doppi)}")
    (PUBBLICO / "dati" / "proverbi.json").write_text(json.dumps(
        {"lancio": impostazione(sito, "lancio_muttu"), "proverbi": proverbi}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    return proverbi


def carica_sapivi(sito: dict) -> list[dict]:
    storie = []
    for s, originale in _elenco("sapivi.toml", "storia", ("titolo", "testo")):
        fonti = originale.get("fonti", [])
        if not fonti:
            errore(f"la storia {s['id']} di sapivi.toml non ha fonti")
        for f in fonti:
            if not f.get("nome") or not str(f.get("url", "")).startswith("https://"):
                errore(f"fonte non valida nella storia {s['id']}: servono nome e un indirizzo https://")
        storie.append({**s, "fonti": [{"nome": f["nome"], "url": f["url"]} for f in fonti]})
    (PUBBLICO / "dati" / "sapivi.json").write_text(json.dumps(
        {"lancio": impostazione(sito, "lancio_parola"), "storie": [{k: s[k] for k in ("id", "titolo", "testo", "dal") if k in s} for s in storie]},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return storie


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
    def __init__(self, sito: dict, domande: list[dict], foto: list[dict], paisi: dict, anteprima: bool,
                 parole: list[dict], proverbi: list[dict], storie: list[dict]):
        self.sito = sito
        self.domande = domande
        self.foto = foto
        self.dati_paisi = paisi
        self.anteprima = anteprima
        self.parole = parole
        self.proverbi = proverbi
        self.storie = storie
        self.muttu_nome = impostazione(sito, "muttu_nome")
        self.statico = PUBBLICO / "static"
        self.versione = impronta(self.statico / "stile.css", *sorted((self.statico / "js").glob("*.js")))
        self.copia_versione()

    def copia_versione(self) -> None:
        """
        Copia i file JavaScript in static/v/<versione>/, così a ogni aggiornamento cambiano tutti indirizzo.
        Cloudflare li fa tenere in memoria ai browser per ore: con gli stessi indirizzi, chi torna sul sito dopo
        un aggiornamento userebbe metà file nuovi e metà vecchi, e la pagina potrebbe non funzionare.
        """
        shutil.rmtree(self.statico / "v", ignore_errors=True)
        cartella = self.statico / "v" / self.versione
        cartella.mkdir(parents=True)
        for f in (self.statico / "js").glob("*.js"):
            shutil.copyfile(f, cartella / f.name)

    def dipendenze(self, script: str) -> list[str]:
        """I file importati dallo script, anche a catena: il browser li chiede tutti insieme invece che uno dopo l'altro."""
        trovati, da_leggere = [], [script]
        while da_leggere:
            testo = (self.statico / "js" / f"{da_leggere.pop()}.js").read_text(encoding="utf-8")
            # anche quelli chiesti più tardi con import(), tranne il finto gioco dell'anteprima
            for nome in re.findall(r'(?:^(?:import|\}) .*?from |import\()"\./([a-z-]+)\.js"', testo, flags=re.MULTILINE):
                if nome not in trovati and nome != script and nome != "paisi-prova":
                    trovati.append(nome)
                    da_leggere.append(nome)
        return sorted(trovati)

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
               classe: str, titolo_completo: bool = False, indicizza: bool = True, anteprima: str = "", in_testa: str = "") -> None:
        """`anteprima` è il nome dell'immagine che si vede quando si condivide il link (public/static/condividi/)."""
        s = self.sito
        e = html.escape
        url = s["url"].rstrip("/") + "/" + percorso
        titolo_pagina = titolo if titolo_completo else f"{titolo} · {s['nome']}"
        l = lambda a: self.link(percorso, a)  # noqa: E731
        js = lambda nome: l(f"static/v/{self.versione}/{nome}.js")  # noqa: E731
        script_tag = f'<script type="module" src="{js(script)}"></script>' if script else ""
        preparati = "".join(f'<link rel="modulepreload" href="{js(nome)}">\n' for nome in self.dipendenze(script)) if script else ""
        immagine = f"condividi/{anteprima}.png" if (self.statico / "condividi" / f"{anteprima}.png").exists() else "condivisione.png"
        # menu corto, come nella bozza: i giochi stanno tutti nella home, sotto «Jucamu?»
        giochi = (PERCORSO_QUIZ, PERCORSO_PAISI, "quannu/", PERCORSO_MUTTU)
        nav = [("#giochi", "I giochi", percorso.startswith(giochi)), ("parola/", "A parola", percorso.startswith("parola/")),
               ("mappe/", "Le mappe", percorso.startswith("mappe/"))]
        corrente = ' aria-current="page"'
        voci = "".join(
            f'<a href="{l("") + a if a.startswith("#") and percorso else a if a.startswith("#") else l(a)}"'
            f'{corrente if attuale else ""}>{t}</a>' for a, t, attuale in nav)
        robot = ('<link rel="canonical" href="{0}">\n<meta property="og:url" content="{0}">\n'.format(e(url)) if indicizza
                 else '<meta name="robots" content="noindex, nofollow">\n')
        radice_html = '<html lang="it" data-anteprima>' if self.anteprima else '<html lang="it">'
        documento = f"""<!doctype html>
{radice_html}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(titolo_pagina)}</title>
<meta name="description" content="{e(descrizione)}">
{robot}<meta property="og:type" content="website">
<meta property="og:locale" content="it_IT">
<meta property="og:site_name" content="{e(s['nome'])}">
<meta property="og:title" content="{e(titolo_pagina)}">
<meta property="og:description" content="{e(descrizione)}">
<meta property="og:image" content="{e(s['url'].rstrip('/'))}/static/{immagine}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{e(titolo_pagina)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#fbefda" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f1d26" media="(prefers-color-scheme: dark)">
<link rel="icon" href="{l('favicon.ico')}" sizes="32x32">
<link rel="icon" href="{l('static/icona.svg')}" type="image/svg+xml">
<link rel="apple-touch-icon" href="{l('static/icone/apple-touch-icon.png')}">
<link rel="manifest" href="{l('manifest.json')}">
<meta name="apple-mobile-web-app-title" content="{e(s['nome'])}">
<link rel="preload" href="{l('static/font/young-serif.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{l('static/font/hanken-grotesk.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{l('static/stile.css')}?v={self.versione}">
{preparati}{in_testa}</head>
<body class="{classe}">
<a class="salta" href="#contenuto">Vai al contenuto</a>
<header class="testata">
  <p class="testata-firma"><a class="marchio" href="{l('')}">{e(s['nome'])}</a> <span class="testata-motto" lang="scn">{e(impostazione(s, 'motto_sito'))}</span></p>
  <nav class="menu" aria-label="Sezioni">{voci}</nav>
</header>
<main id="contenuto">
{corpo}
</main>
<footer class="piede">
  <p class="piede-firma"><a class="marchio" href="{l('')}">{e(s['nome'])}</a> <span lang="scn">{e(impostazione(s, 'motto_sito'))}.</span></p>
  <p class="piede-link"><a href="{l('info/')}">Come funziona</a> <a href="{l('sapivi/')}">U sapivi?</a> <a href="{l('numeri/')}">I numeri</a> <a href="{l('cunta/')}">Cunta puru tu</a> <a href="{l('info/')}#privacy">Privacy</a> <a href="{l('info/')}#dati">Dati e fonti</a></p>
  <p class="nota">Senza pubblicità e senza raccogliere dati personali.</p>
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
        l = lambda a: self.link("", a)  # noqa: E731
        prima = self.domande[0]
        tessere = "".join(
            f'<a class="opzione" href="{l(PERCORSO_QUIZ)}?prima={e(prima["id"])}:{e(o["id"])}">'
            f'<span class="opzione-parola" lang="scn">{e(o["testo"])}</span></a>'
            for o in prima["opzione"])
        piu_viste = ["arancina", "carne", "trottola", "quando", "pacchiona", "soldi"]
        mappe = "".join(
            f'<li><a class="home-tessera" href="{l("mappe/" + d["id"] + "/")}">'
            f'<svg class="riggiola" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
            f'{DISEGNI[i % 4](f"var(--rg-{[1, 2, 3, 4, 1, 3][i]})", "var(--carta)")}</svg>'
            f'<span>{e(d["titolo"])}</span></a></li>'
            for i, d in enumerate(d for nome in piu_viste for d in self.domande if d["id"] == nome))
        p = self.dati_paisi

        def icona(n: int) -> str:
            return (f'<svg class="riggiola" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
                    f'{DISEGNI[n - 1](f"var(--rg-{n})", "var(--carta)")}</svg>')

        def gioco(classe: str, n: int, tema: str, nome: str, motto: str, testo: str, figura: str, link: str,
                  bottone: str, dato: str = "") -> str:
            return f"""
    <article class="home-gioco {classe}">
      <div class="home-gioco-figura">{figura}</div>
      <p class="home-gioco-tema">{icona(n)}{e(tema)}</p>
      <h3>{e(nome)}</h3>
      <p class="home-motto" lang="scn">{e(motto)}.</p>
      <p>{testo}</p>
      <p><a class="bottone" href="{l(link)}"{dato}>{e(bottone)}</a></p>
    </article>"""

        figura_quiz = f"""<div class="home-quiz-domanda">
        <p class="home-quiz-prima">{e(prima['testo'])}</p>
        <div class="opzioni opzioni-due">{tessere}</div>
      </div>"""
        giochi = "".join([
            gioco("gioco-parri", 1, "Le parole", s["quiz_nome"], s["motto"],
                  "Venti domande sulle parole che cambiano da un paese all'altro: alla fine la mappa indovina da dove vieni. "
                  "Tre minuti, anonimo, senza registrazione.",
                  figura_quiz, PERCORSO_QUIZ, "Accuminciamu"),
            gioco("gioco-unni", 2, "I luoghi", s["paisi_nome"], s.get("paisi_motto", ""),
                  f"Ogni giorno {IN_LETTERE[p['turni']]} posti a caso dentro Street View, {p['secondi']} secondi per guardarti "
                  "intorno e un segno sulla mappa. Con la classifica.",
                  f'<a href="{l(PERCORSO_PAISI)}" tabindex="-1" aria-hidden="true">{self.illustrazione_paisi()}</a>',
                  PERCORSO_PAISI, "Gioca", f' data-paisi-link data-lancio="{e(s["lancio_paisi"])}"'),
            gioco("gioco-quannu", 3, "I ricordi", s["quannu_nome"], s["quannu_motto"],
                  f"{IN_LETTERE[5].capitalize()} foto della Sicilia di una volta al giorno: indovina in che anno sono state scattate.",
                  f'<a href="{l("quannu/")}" tabindex="-1" aria-hidden="true">{self.pila_di_foto()}</a>',
                  "quannu/", "Gioca", f' data-quannu-link data-lancio="{e(s["lancio_quannu"])}"'),
            gioco("gioco-muttu", 4, "I proverbi", self.muttu_nome, impostazione(s, "muttu_motto"),
                  "Cinque proverbi siciliani al giorno: tu sai come cominciano, ma sai anche come finiscono?",
                  f'<a href="{l(PERCORSO_MUTTU)}" tabindex="-1" aria-hidden="true">{self.illustrazione_muttu()}</a>',
                  PERCORSO_MUTTU, "Gioca", f' data-muttu-link data-lancio="{e(impostazione(s, "lancio_muttu"))}"'),
        ])
        corpo = f"""
<section class="home-eroe">
  <div class="home-eroe-testo">
    <h1 class="home-titolo" lang="scn">A Sicilia, comu a canusci tu.</h1>
    <p class="home-eroe-frase">Parole, luoghi, ricordi e proverbi: giochi e mappe sul siciliano di tutti i giorni. Si comincia da {e(s['quiz_nome'])}, il quiz che indovina il tuo paese da come parli.</p>
    <p class="bottoni"><a class="bottone grande" href="#giochi">Jucamu?</a> <a class="bottone secondario grande" href="{l('mappe/')}">Le mappe</a></p>
  </div>
  {self.isola_maioliche()}
</section>

<section class="home-oggi" aria-label="Oggi">
  <article class="home-parola" data-parola-home>
    <h2 lang="scn"><a href="{l('parola/')}">A parola dû jornu</a></h2>
    <div data-contenuto><p><a class="freccia" href="{l('parola/')}">Scopri la parola di oggi</a></p></div>
  </article>
  <article class="home-sapivi" data-sapivi-home>
    <h2 lang="scn"><a href="{l('sapivi/')}">U sapivi?</a></h2>
    <div data-contenuto><p><a class="freccia" href="{l('sapivi/')}">Piccole storie sulla Sicilia</a></p></div>
  </article>
</section>

<section class="home-giochi" id="giochi" aria-labelledby="titolo-giochi">
  <div class="home-sezione-testa">
    <h2 id="titolo-giochi" lang="scn">Jucamu?</h2>
    <p>Quattro giochi: le parole, i luoghi, i ricordi e i proverbi della Sicilia.</p>
  </div>
  <div class="home-giochi-griglia">{giochi}
  </div>
</section>

<section class="home-mappe" aria-labelledby="titolo-mappe">
  <div class="home-mappe-testo">
    <h2 id="titolo-mappe" lang="scn">Un'isola, mille parole</h2>
    <p>Ogni risposta al quiz finisce su una mappa, comune per comune. Più si gioca, più la mappa diventa precisa.</p>
    <p class="home-mappe-numeri" data-numeri-home hidden></p>
    <a class="dl-invito" href="{l('mappe/dialetti/')}">
      {self.mappa_dialetti_piccola()}
      <span class="dl-invito-testo"><span class="dl-invito-titolo">La mappa dei dialetti</span>
      Dove si parla palermitano, catanese, messinese… e come si riconoscono.</span>
    </a>
    <ul class="home-tessere">{mappe}</ul>
    <p><a class="freccia" href="{l('mappe/')}">Tutte le mappe</a></p>
  </div>
  {self.mappa_parole()}
</section>

<section class="home-cunta" aria-labelledby="titolo-cunta">
  <div class="home-cunta-testo">
    <h2 id="titolo-cunta" lang="scn">Cunta puru tu</h2>
    <p>Conosci una parola, un proverbio o un modo di dire che rischia di andare perduto? Aiutaci a conservarlo: dopo una lettura compare sul sito, e i più belli diventano la parola del giorno o entrano nel gioco dei proverbi.</p>
    <p><a class="bottone secondario" href="{l('cunta/')}">Racconta una parola</a></p>
  </div>
  <figure class="home-vetrina" data-vetrina hidden></figure>
</section>
"""
        # il nome del sito da mostrare nei risultati di ricerca
        scheda = json.dumps({"@context": "https://schema.org", "@type": "WebSite", "name": s["nome"],
                             "alternateName": "maddiri.com", "url": s["url"].rstrip("/") + "/", "inLanguage": "it",
                             "description": s["descrizione"]}, ensure_ascii=False).replace("<", "\\u003c")
        self.pagina("", f"{s['nome']}: giochi e mappe sul siciliano",
                    s["descrizione"], corpo, "home", "pagina-home", titolo_completo=True,
                    in_testa=f'<script type="application/ld+json">{scheda}</script>\n')

    def isola_maioliche(self) -> str:
        """La Sicilia fatta di maioliche: la sagoma dell'isola riempita con quattro riggiole che si ripetono."""
        numeri = [int(n) for n in re.findall(r"\d+", self.dati_paisi["sagoma"])]
        xs, ys = numeri[0::2], numeri[1::2]
        margine = 60
        x0, y0 = min(xs) - margine, min(ys) - margine
        larghezza, altezza = max(xs) - x0 + margine + 40, max(ys) - y0 + margine + 40
        lato = 160  # lato di una riggiola, in unità della mappa
        riggiole = "".join(
            f'<g transform="translate({(i % 2) * lato} {(i // 2) * lato}) scale({lato / 40})">'
            f'{DISEGNI[i](f"var(--rg-{[1, 2, 3, 1][i]})", "var(--carta)")}</g>'
            for i in range(4))
        sagoma = self.dati_paisi["sagoma"]
        return (
            f'<figure class="home-isola">'
            f'<svg viewBox="{x0} {y0} {larghezza} {altezza}" role="img" aria-label="La Sicilia disegnata con le maioliche">'
            f'<defs><pattern id="maioliche" patternUnits="userSpaceOnUse" x="{x0}" y="{y0}" width="{2 * lato}" height="{2 * lato}">'
            f'{riggiole}</pattern></defs>'
            f'<path class="ombra" d="{sagoma}" transform="translate(28 28)"/>'
            f'<path class="maioliche" d="{sagoma}" fill="url(#maioliche)"/>'
            f'<path class="contorno" d="{sagoma}"/></svg></figure>')

    def illustrazione_muttu(self) -> str:
        """Un fumetto con l'inizio di un proverbio e tre finali, uno giusto (solo disegno)."""
        return (
            '<svg class="muttu-anteprima" viewBox="0 0 320 200" aria-hidden="true" focusable="false">'
            '<path class="fumetto" d="M24 22h272a14 14 0 0 1 14 14v58a14 14 0 0 1-14 14H110l-26 22 4-22H24a14 14 0 0 1-14-14V36a14 14 0 0 1 14-14z"/>'
            '<text class="inizio" x="160" y="74" text-anchor="middle" lang="scn">Cu’ mancia…</text>'
            '<rect class="finale" x="24" y="140" width="84" height="38" rx="8"/>'
            '<rect class="finale giusto" x="118" y="140" width="84" height="38" rx="8"/>'
            '<rect class="finale" x="212" y="140" width="84" height="38" rx="8"/>'
            '<path class="segno" d="M146 159l9 9 18-18"/></svg>')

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
            segni.append(f'<circle cx="{c["x"]}" cy="{c["y"]}" r="40"/>')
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
        # qui si vedono grandi come un francobollo: basta la copia piccola (strumenti/prepara_foto.py)
        piccola = {f["id"]: f"foto/mini/{f['id']}.jpg" for f in scelte if (PUBBLICO / "foto" / "mini" / f"{f['id']}.jpg").exists()}
        return '<span class="home-pila">' + "".join(
            f'<img src="{self.link("", piccola.get(f["id"], "foto/" + f["id"] + ".jpg"))}" alt="" width="{f["w"]}" height="{f["h"]}" '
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
                    "Alla fine la mappa indovina il tuo paese.", corpo, "quiz", "pagina-quiz", anteprima="comuparri")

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
                    corpo, "paisi", "pagina-paisi", anteprima="unnisi")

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
                    corpo, "quannu", "pagina-quannu", anteprima="quannu")

    def parola(self) -> None:
        corpo = f"""
<section class="parola" data-parola>
  <h1 class="parola-etichetta" lang="scn">A parola dû jornu</h1>
  <div class="parola-scheda" data-scheda aria-live="polite">
    <noscript><p class="avviso">Per vedere la parola di oggi serve JavaScript attivo nel browser.</p></noscript>
  </div>
  <section class="parola-passate" data-passate hidden>
    <h2>Le parole dei giorni passati</h2>
    <ul class="parola-elenco" data-elenco></ul>
  </section>
  <p class="nota">Ogni giorno una parola siciliana, con il suo significato e da dove viene. Ne conosci una che dovrebbe stare qui? <a href="{self.link('parola/', 'cunta/')}">Cunta puru tu</a>.</p>
</section>
"""
        self.pagina("parola/", "A parola dû jornu: una parola siciliana al giorno",
                    "Ogni giorno una parola siciliana: cosa vuol dire, come si usa e da dove viene, dall'arabo al catalano.",
                    corpo, "parola", "pagina-parola")

    def muttu(self) -> None:
        e = html.escape
        nome = self.muttu_nome
        corpo = f"""
<section class="muttu" data-muttu>
  <div class="muttu-intro">
    <h1>{e(nome)}</h1>
    <p lang="scn" class="nota">{e(impostazione(self.sito, 'muttu_motto'))}.</p>
    <p>Cinque proverbi siciliani al giorno: ti diciamo come cominciano, tu scegli come finiscono. Dopo ogni risposta trovi il proverbio intero e cosa vuol dire.</p>
    <noscript><p class="avviso">Per giocare serve JavaScript attivo nel browser.</p></noscript>
  </div>
</section>
"""
        # dopo un nome con il punto di domanda si va avanti con la maiuscola, altrimenti con i due punti
        titolo = f"{nome} Il gioco dei proverbi siciliani" if nome.endswith(("?", "!")) else f"{nome}: il gioco dei proverbi siciliani"
        self.pagina(PERCORSO_MUTTU, titolo,
                    "Cinque proverbi siciliani al giorno: indovina come finiscono e scopri cosa vogliono dire.",
                    corpo, "muttu", "pagina-muttu", anteprima="muttu")

    def sapivi(self) -> None:
        e = html.escape
        storie = []
        for s in self.storie:
            fonti = ", ".join('<a href="{}">{}</a>'.format(e(f["url"]), e(f["nome"])) for f in s["fonti"])
            storie.append(f'<article class="sapivi-storia" id="{e(s["id"])}"><h2>{e(s["titolo"])}</h2>'
                          f'<p>{e(s["testo"])}</p><p class="nota">Fonti: {fonti}.</p></article>')
        corpo = f"""
<section class="sapivi">
  <h1 lang="scn">U sapivi?</h1>
  <p class="sapivi-intro">Piccole storie sulla Sicilia: nomi, parole, leggende e tradizioni. Nella pagina iniziale ne trovi una al giorno; qui ci sono tutte.</p>
  {"".join(storie)}
</section>
"""
        self.pagina("sapivi/", "U sapivi? Piccole storie sulla Sicilia",
                    "Perché la Sicilia si chiama Trinacria, da dove viene il nome Mongibello, arancina o arancino: "
                    "piccole storie sulla Sicilia, con le fonti.", corpo, None, "pagina-sapivi")

    def numeri(self) -> None:
        corpo = f"""
<section class="numeri" data-numeri>
  <h1>{html.escape(self.sito['nome'])} in numeri</h1>
  <p class="numeri-intro">Quanto si gioca e cosa rispondono i siciliani, contato dalle risposte anonime arrivate al sito. I numeri si aggiornano da soli ogni pochi minuti.</p>
  <div data-contenuto aria-live="polite"><p class="nota">Sto contando…</p></div>
  <noscript><p class="avviso">Per vedere i numeri serve JavaScript attivo nel browser.</p></noscript>
</section>
"""
        self.pagina("numeri/", f"{self.sito['nome']} in numeri",
                    "Quanti quiz, quanti comuni e l'eterna disputa: arancina o arancino? I numeri del siciliano, "
                    "dalle risposte anonime dei giocatori.", corpo, "numeri", "pagina-numeri")

    def cunta(self) -> None:
        corpo = """
<section class="cunta" data-cunta>
  <h1 lang="scn">Cunta puru tu</h1>
  <p class="cunta-intro">Conosci una parola, un modo di dire o un proverbio che rischia di andare perduto? Scrivilo qui. Ogni proposta viene letta prima di comparire sul sito, e le più belle possono diventare una parola del giorno o un proverbio del gioco.</p>
  <form class="cunta-modulo" method="post" data-modulo novalidate>
    <fieldset class="scelte">
      <legend>Cosa vuoi raccontare?</legend>
      <label><input type="radio" name="tipo" value="parola" checked><span>Una parola</span></label>
      <label><input type="radio" name="tipo" value="muttu"><span>Un proverbio o un modo di dire</span></label>
    </fieldset>
    <label class="campo"><span data-etichetta-testo>La parola, in siciliano</span>
      <input name="testo" type="text" maxlength="120" required autocomplete="off" spellcheck="false" lang="scn">
    </label>
    <label class="campo"><span>Cosa vuol dire, e quando si usa</span>
      <textarea name="significato" rows="4" maxlength="500" required></textarea>
    </label>
    <div class="campo cerca">
      <label for="cunta-comune">Dove si dice così (facoltativo)</label>
      <input id="cunta-comune" type="text" autocomplete="off" spellcheck="false" role="combobox"
        aria-autocomplete="list" aria-expanded="false" aria-controls="cunta-lista" placeholder="Scrivi il nome del comune">
      <ul id="cunta-lista" class="suggerimenti" role="listbox" hidden></ul>
    </div>
    <label class="cunta-trappola" aria-hidden="true">Non scrivere qui <input name="sito" type="text" tabindex="-1" autocomplete="off"></label>
    <p class="nota">Non scrivere nomi di persone, indirizzi, email o numeri di telefono: le proposte non devono contenere dati personali.</p>
    <p><button class="bottone" type="submit">Invia la proposta</button></p>
    <p class="messaggio" data-esito role="status"></p>
  </form>
  <section class="cunta-pubblicati">
    <h2>Raccontati dai visitatori</h2>
    <div data-elenco aria-live="polite"><p class="nota">Sto caricando…</p></div>
  </section>
  <noscript><p class="avviso">Per inviare una proposta serve JavaScript attivo nel browser.</p></noscript>
</section>
"""
        self.pagina("cunta/", "Cunta puru tu: parole e proverbi dei visitatori",
                    "Proponi una parola, un modo di dire o un proverbio siciliano: dopo una lettura compare sul sito.",
                    corpo, "cunta", "pagina-cunta")

    def gestione(self) -> None:
        corpo = """
<section class="gestione" data-gestione>
  <h1>Gestione</h1>
  <p class="nota">Le proposte di «Cunta puru tu» da leggere e i nomi della classifica.</p>
  <form class="gestione-accesso" method="post" data-accesso novalidate>
    <label class="campo"><span>Parola segreta</span>
      <input name="segreto" type="password" autocomplete="current-password" required>
    </label>
    <p><button class="bottone" type="submit">Entra</button></p>
    <p class="messaggio" data-esito role="status"></p>
  </form>
  <div data-elenco hidden></div>
  <noscript><p class="avviso">Serve JavaScript attivo nel browser.</p></noscript>
</section>
"""
        self.pagina("gestione/", "Gestione", "Pagina riservata.", corpo, "gestione", "pagina-gestione",
                    indicizza=False)

    def mappe(self) -> None:
        e = html.escape

        def elenco(gruppo: str) -> str:
            return "".join(
                f'<li><a href="{self.link("mappe/", "mappe/" + d["id"] + "/")}">{e(d["titolo"])}</a></li>'
                for d in self.domande if d["gruppo"] == gruppo)

        corpo = f"""
<section class="sezione">
  <h1>Le mappe del siciliano</h1>
  <a class="dl-invito" href="{self.link("mappe/", "mappe/dialetti/")}">
    {self.mappa_dialetti_piccola()}
    <span class="dl-invito-testo"><span class="dl-invito-titolo">La mappa dei dialetti</span>
    Palermitano, catanese, messinese, nisseno-ennese e le altre parlate: dove si parlano e come si riconoscono.</span>
  </a>
  <p>Ogni domanda del quiz ha poi la sua mappa: per ogni comune mostriamo la risposta più data da chi ci è cresciuto. Le mappe si aggiornano da sole a ogni partita.</p>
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
  <p class="mappa-domanda-testo">La domanda del quiz: <q>{e(d['testo']).replace('«', '“').replace('»', '”')}</q> Le risposte possibili: {varianti}.</p>
  <div class="mappa-vista" data-vista>
    <p class="nota">Carico la mappa…</p>
  </div>
  <p><a class="bottone" href="{self.link(percorso, PERCORSO_QUIZ)}">Rispondi anche tu: fai il quiz</a></p>
</article>
"""
            self.pagina(percorso, d["titolo"],
                        f"{d['spiegazione']} La mappa comune per comune, costruita con le risposte dei siciliani.",
                        corpo, "mappe", "pagina-mappa")

    def geometria_dialetti(self) -> dict:
        """Aree di contenuti/dialetti.toml con i loro contorni (calcolati una volta sola)."""
        if hasattr(self, "_dialetti"):
            return self._dialetti
        comuni = self.dati_paisi["comuni"]
        geo = json.loads((PUBBLICO / "dati" / "mappa.json").read_text(encoding="utf-8"))
        dati, area_di = mappa_dialetti.leggi(RADICE / "contenuti" / "dialetti.toml", comuni)
        # le Pelagie stanno spostate in un riquadro e la classificazione non le considera
        fuori = {c["id"] for c in comuni if c["nome"] == "Lampedusa e Linosa"}
        area_di = {k: v for k, v in area_di.items() if k not in fuori}
        mappa = mappa_dialetti.Mappa({k: v for k, v in geo["comuni"].items() if k not in fuori})
        contorni = {}
        for a in dati["area"]:
            gruppo = {k for k, v in area_di.items() if v == a["id"]}
            if gruppo:
                contorni[a["id"]] = mappa.unisci(gruppo)
        self._dialetti = {"dati": dati, "area_di": area_di, "mappa": mappa, "contorni": contorni, "geo": geo}
        return self._dialetti

    def mappa_dialetti_piccola(self) -> str:
        """La mappa dei dialetti in miniatura (solo colori, isola maggiore), per i link alla pagina."""
        g = self.geometria_dialetti()
        pezzi = []
        for a in g["dati"]["area"]:
            percorso_area = ""
            for anello in g["contorni"].get(a["id"], []):
                if abs(mappa_dialetti.superficie(anello)) < 40_000:
                    continue  # isole e pezzetti: in miniatura non si vedono
                x0, y0 = anello[0]
                k = max(range(len(anello)), key=lambda i: (anello[i][0] - x0) ** 2 + (anello[i][1] - y0) ** 2)
                semplice = _rdp(anello[:k + 1], 9)[:-1] + _rdp(anello[k:] + [anello[0]], 9)[:-1]
                if len(semplice) >= 3:
                    percorso_area += "M" + " ".join(f"{x} {y}" for x, y in semplice) + "z"
            if percorso_area:
                pezzi.append(f'<path class="dl-area" style="--chiaro:{a["colore"]};--scuro:{a["colore_scuro"]}" '
                             f'd="{percorso_area}"/>')
        numeri = [int(n) for n in re.findall(r"\d+", self.dati_paisi["sagoma"])]
        xs, ys = numeri[0::2], numeri[1::2]
        x0, y0 = min(xs) - 20, min(ys) - 20
        return (f'<svg class="dl-piccola" viewBox="{x0} {y0} {max(xs) - x0 + 20} {max(ys) - y0 + 20}" '
                f'aria-hidden="true" focusable="false">{"".join(pezzi)}'
                f'<path class="dl-piccola-costa" d="{self.dati_paisi["sagoma"]}"/></svg>')

    def dialetti(self) -> None:
        """La mappa dei dialetti: aree da contenuti/dialetti.toml, disegnate unendo i confini dei comuni."""
        e = html.escape
        percorso = "mappe/dialetti/"
        l = lambda a: self.link(percorso, a)  # noqa: E731
        comuni = self.dati_paisi["comuni"]
        g = self.geometria_dialetti()
        dati, area_di, mappa, geo = g["dati"], g["area_di"], g["mappa"], g["geo"]
        per_nome = {c["nome"]: c for c in comuni}
        aree = dati["area"]
        famiglie = dati["famiglia"]
        per_famiglia = {f["id"]: [a for a in aree if a["famiglia"] == f["id"]] for f in famiglie}
        metafonetiche = {a["id"] for a in aree if a.get("metafonesi")}
        scrivi = mappa_dialetti.scrivi_percorso

        def corsivo(testo: str, lingua: str | None = "scn") -> str:
            attributo = f' lang="{lingua}"' if lingua else ""
            return re.sub(r"\*([^*]+)\*", rf"<i{attributo}>\1</i>", e(testo))

        def colori(a: dict) -> str:
            return f'style="--chiaro:{a["colore"]};--scuro:{a["colore_scuro"]}"'

        # le aree, i confini tra le aree, la linea della metafonesi e la costa
        disegno = []
        for a in aree:
            anelli = g["contorni"].get(a["id"])
            if not anelli:
                continue
            if "etichetta" not in a:
                a["etichetta"] = [round(v) for v in mappa_dialetti.centro_visivo(anelli)]
            disegno.append(f'<path class="dl-area" data-area="{e(a["id"])}" {colori(a)} d="{scrivi(anelli, True)}"/>')
        confini = scrivi(mappa.confini(area_di, lambda x, y: x != y), False)
        metafonesi = scrivi(mappa.confini(area_di, lambda x, y: (x in metafonetiche) != (y in metafonetiche)), False)
        costa = scrivi(mappa.unisci(set(area_di)), True)
        minoranze = []
        for m in dati.get("minoranza", []):
            for chiave, classe in (("comuni", ""), ("tracce", " tracce")):
                gruppo = {per_nome[n]["id"] for n in m.get(chiave, [])}
                if gruppo:
                    minoranze.append(f'<path class="dl-minoranza dl-{e(m["id"])}{classe}" data-minoranza="{e(m["id"])}" '
                                     f'd="{scrivi(mappa.unisci(gruppo), True)}"/>')
        minoranza_di = {per_nome[n]["id"]: m["id"] for m in dati.get("minoranza", []) for n in m.get("comuni", [])}
        parlate = dati.get("parlata", [])
        locali = []
        for p_ in parlate:
            c = per_nome[p_["comune"]]
            x, y = c["x"], c["y"]
            tx, ty, ancora = {"destra": (x + 28, y, "start"), "sinistra": (x - 28, y, "end"),
                              "sopra": (x, y - 42, "middle"), "sotto": (x, y + 46, "middle")}[p_.get("lato", "destra")]
            gruppo_ = f' data-minoranza="{e(minoranza_di[c["id"]])}"' if c["id"] in minoranza_di else ""
            locali.append(f'<g class="dl-locale" data-area="{e(area_di.get(c["id"], ""))}"{gruppo_}>'
                          f'<circle cx="{x}" cy="{y}" r="9"/>'
                          f'<text x="{tx}" y="{ty}" text-anchor="{ancora}" dominant-baseline="middle">{e(p_["nome"])}</text></g>')
        capoluoghi = ["Palermo", "Trapani", "Agrigento", "Caltanissetta", "Enna", "Catania", "Messina", "Siracusa", "Ragusa"]
        citta = "".join(
            f'<circle cx="{per_nome[n]["x"]}" cy="{per_nome[n]["y"]}" r="11"/>'
            f'<text x="{per_nome[n]["x"] + 22}" y="{per_nome[n]["y"] + 14}">{e(n)}</text>' for n in capoluoghi)
        etichette = []
        for a in aree:
            if "etichetta" not in a:
                continue
            x, y = a["etichetta"]
            righe = a.get("righe", [a["nome"]])
            primo = -0.5 * (len(righe) - 1) * 1.05
            pezzi = "".join(f'<tspan x="{x}" dy="{primo if i == 0 else 1.05:.2f}em">{e(r)}</tspan>' for i, r in enumerate(righe))
            ancora = a.get("ancora", "middle")
            etichette.append(f'<text class="dl-etichetta" data-area="{e(a["id"])}" x="{x}" y="{y}" '
                             f'text-anchor="{e(ancora)}" dominant-baseline="middle">{pezzi}</text>')
        x0, y0, larghezza, altezza = geo["viewBox"]
        svg = f"""<svg class="dl-svg" data-scelta="" viewBox="{x0} {y0} {larghezza} {altezza}" role="img" aria-labelledby="dl-svg-titolo">
      <title id="dl-svg-titolo">Mappa delle aree dialettali della Sicilia: {e(", ".join(a["nome"] for a in aree))}. A puntini i paesi galloitalici, a righe quelli arbëreshë.</title>
      <defs>
        <pattern id="dl-puntini" class="dl-motivo" patternUnits="userSpaceOnUse" width="18" height="18"><circle cx="9" cy="9" r="4"/></pattern>
        <pattern id="dl-puntini-radi" class="dl-motivo" patternUnits="userSpaceOnUse" width="26" height="26"><circle cx="13" cy="13" r="3.4"/></pattern>
        <pattern id="dl-righe" class="dl-motivo" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="rotate(45)"><rect width="6" height="16"/></pattern>
      </defs>
      <path class="dl-ombra" d="{costa}" transform="translate(18 18)"/>
      <path class="dl-terra" d="{costa}"/>
      <g class="dl-aree">{"".join(disegno)}</g>
      <path class="dl-confini" d="{confini}"/>
      <path class="dl-metafonesi" d="{metafonesi}"/>
      <g class="dl-minoranze">{"".join(minoranze)}</g>
      <path class="dl-costa" d="{costa}"/>
      <g class="dl-citta" aria-hidden="true">{citta}</g>
      <g class="dl-locali" aria-hidden="true">{"".join(locali)}</g>
      <g class="dl-etichette" aria-hidden="true">{"".join(etichette)}</g>
    </svg>"""

        # la legenda, divisa per famiglie
        def voce(a: dict, classe: str = "dl-campione") -> str:
            return (f'<li><a class="dl-voce" href="#{e(a["id"])}" data-area="{e(a["id"])}">'
                    f'<span class="{classe}" {colori(a)}></span>{e(a["nome"])}</a></li>')

        gruppi = "".join(
            f'<div class="dl-gruppo"><p class="dl-gruppo-nome">{e(f["nome"])}</p><p class="dl-gruppo-testo">{corsivo(f["testo"])}</p><ul>'
            + "".join(voce(a) for a in per_famiglia[f["id"]]) + "</ul></div>"
            for f in famiglie if per_famiglia[f["id"]])
        motivi = {"galloitalico": "dl-campione dl-campione-puntini", "arberesh": "dl-campione dl-campione-righe"}
        if dati.get("minoranza"):
            gruppi += ('<div class="dl-gruppo"><p class="dl-gruppo-nome">Le minoranze</p>'
                       '<p class="dl-gruppo-testo">Paesi dove, accanto al siciliano, si parla un\'altra lingua.</p><ul>' + "".join(
                f'<li><a class="dl-voce" href="#{e(m["id"])}" data-area="{e(m["id"])}">'
                f'<span class="{motivi.get(m["id"], "dl-campione dl-campione-puntini")}"></span>{e(m["nome"])}</a></li>'
                for m in dati["minoranza"]) + "</ul></div>")
        legenda = f'<nav class="dl-legenda" aria-label="Le aree della mappa">{gruppi}<p class="dl-linea"><span class="dl-campione-linea"></span>Dentro la linea tratteggiata c\'è la metafonesi</p></nav>'

        # le schede: tutte visibili senza JavaScript, una alla volta con JavaScript
        titoli = {d["id"]: d["titolo"] for d in self.domande}
        per_id_famiglia = {f["id"]: f for f in famiglie}

        def parlate_di(id_: str, minoranza: bool) -> list[dict]:
            risultato = []
            for p_ in parlate:
                cid = per_nome[p_["comune"]]["id"]
                if (minoranza_di.get(cid) == id_) if minoranza else (area_di.get(cid) == id_ and cid not in minoranza_di):
                    risultato.append(p_)
            return risultato

        def scheda(voce_: dict, sopra: str, minoranza: bool = False) -> str:
            lingua = None if minoranza else "scn"
            tratti = "".join(f"<li>{corsivo(t_, lingua)}</li>" for t_ in voce_.get("tratti", []))
            locali_ = parlate_di(voce_["id"], minoranza)
            if locali_:
                tratti_locali = "".join(
                    f'<li><b>{e(p_["nome"])}</b> ({e(p_["comune"])}){": " + corsivo(p_["nota"]) if p_.get("nota") else ""}</li>'
                    for p_ in locali_)
            parole = voce_.get("parole", [])
            mappe_ = [m for m in voce_.get("mappe", []) if m in titoli]
            altro = (f'<h3>Parole da qui</h3><ul class="dl-parole">{"".join(f"<li>{corsivo(p_)}</li>" for p_ in parole)}</ul>'
                     if parole else "")
            if locali_:
                altro += f'<h3>Parlate locali sulla mappa</h3><ul class="dl-locali-elenco">{tratti_locali}</ul>'
            if mappe_:
                altro += ('<h3>Sulle mappe del quiz</h3><ul class="dl-link">' + "".join(
                    f'<li><a href="{l("mappe/" + m + "/")}">{e(titoli[m])}</a></li>' for m in mappe_) + "</ul>")
            if voce_.get("nota_tracce"):
                altro += f'<p class="nota">{e(voce_["nota_tracce"])}</p>'
            return (f'<article class="dl-scheda" id="{e(voce_["id"])}" data-area="{e(voce_["id"])}" '
                    f'aria-labelledby="dl-t-{e(voce_["id"])}">'
                    f'<p class="dl-sopra">{sopra}</p>'
                    f'<h2 id="dl-t-{e(voce_["id"])}">{e(voce_["nome"])}</h2>'
                    f'<p class="dl-dove">{e(voce_["dove"])}</p>'
                    f'<h3>Come si riconosce</h3><ul class="dl-tratti">{tratti}</ul>{altro}</article>')

        schede = "".join(
            scheda(a, f'<span class="dl-campione" {colori(a)}></span>{e(per_id_famiglia[a["famiglia"]]["nome"])}')
            for a in aree)
        schede += "".join(
            scheda(m, f'<span class="{motivi.get(m["id"], "dl-campione dl-campione-puntini")}"></span>Minoranza linguistica',
                   minoranza=True) for m in dati.get("minoranza", []))

        corpo = f"""
<article class="dl-pagina">
  <p class="briciole"><a href="{l('mappe/')}">Le mappe</a></p>
  <h1>La mappa dei dialetti siciliani</h1>
  <p class="dl-attacco">Il siciliano cambia da un paese all'altro, ma non a caso: i linguisti lo dividono in tre grandi famiglie, occidentale, centrale e orientale, a seconda di come si comportano le vocali. Tocca un'area per scoprire come si riconosce, o cerca il tuo paese.</p>
  <div class="dl-vista">
    <figure class="dl-mappa">
      {svg}
      <p class="dl-fumetto" data-fumetto hidden></p>
    </figure>
    <div class="dl-pannello">
      <div class="campo cerca dl-cerca" data-cerca hidden>
        <label for="dl-comune">Trova il tuo paese</label>
        <input id="dl-comune" type="text" autocomplete="off" spellcheck="false" role="combobox"
          aria-autocomplete="list" aria-expanded="false" aria-controls="dl-lista" placeholder="Scrivi il nome del comune">
        <ul id="dl-lista" class="suggerimenti" role="listbox" hidden></ul>
      </div>
      <p class="dl-esito" data-esito aria-live="polite"></p>
      <div class="dl-schede" data-schede>
        <section class="dl-scheda dl-benvenuto" data-area="" aria-labelledby="dl-t-inizio">
          <h2 id="dl-t-inizio" lang="scn">Di unni si?</h2>
          <p>Scegli un'area sulla mappa o nella legenda per vedere dove si parla e come si riconosce.</p>
          <p class="nota">Ogni colore è un'area; i colori simili stanno nella stessa famiglia.</p>
        </section>
        {schede}
      </div>
    </div>
  </div>
  {legenda}
  <section class="dl-spiegazione" aria-labelledby="dl-t-perche">
    <h2 id="dl-t-perche">Perché tre famiglie</h2>
    <p>Tutto si vede in una parola: <i lang="scn">bonu</i>. Al centro dell'isola e nel sud-est, se la parola finisce in <i>-u</i> o in <i>-i</i>, la vocale accentata si apre: <i lang="scn">buonu</i> e <i lang="scn">buoni</i>, ma al femminile resta <i lang="scn">bona</i>. Lo stesso succede a <i lang="scn">beddu</i>, che diventa <i lang="scn">bieddu</i>. I linguisti la chiamano metafonesi, e nel 1950 Giorgio Piccitto la usò per dividere il siciliano: c'è al centro e nel sud-est, manca a ovest e sulla costa orientale, da Messina a Siracusa. Sulla mappa la linea tratteggiata racchiude le aree dove c'è.</p>
    <p>Palermo fa storia a sé: lì le vocali si aprono sempre, anche al femminile, e si dice <i lang="scn">bieddu</i> ma anche <i lang="scn">biedda</i>.</p>
    <p>Poi ci sono due isole linguistiche: i paesi galloitalici, dove si parla una lingua arrivata dal Nord nel Medioevo, e quelli arbëreshë, dove si parla albanese. Sulla mappa sono a puntini e a righe.</p>
    <p>I confini però sono sfumati: tra un'area e l'altra le parlate si mescolano, e ogni paese ha i suoi modi di dire. La mappa mostra le grandi linee, comune per comune; mancano Lampedusa e Linosa, che questa classificazione non considera.</p>
    <p><a class="bottone" href="{l(PERCORSO_QUIZ)}">E tu comu parri? Fai il quiz</a></p>
  </section>
  <section class="dl-fonti" aria-labelledby="dl-t-fonti">
    <h2 id="dl-t-fonti">Fonti</h2>
    <p>La divisione in aree è quella di Giorgio Piccitto (1950), come la riassume Giovanni Ruffino in <a href="https://www.csfls.it/res/wp-content/uploads/2020/03/Ruffino-PBS-5-2018-Introduzione-allo-studio-della-Sicilia-linguistica.pdf"><i>Introduzione allo studio della Sicilia linguistica</i></a> (Centro di studi filologici e linguistici siciliani, 2018); i confini delle aree con la metafonesi seguono le linee tracciate da Piccitto. I paesi galloitalici sono quelli del progetto <a href="https://gallosiciliani.unict.it/">Galloitalici di Sicilia</a> dell'Università di Catania. Gli esempi vengono da questi lavori e da altri studi sulle parlate dell'isola, tra cui quelli di Silvio Cruschina sulla classificazione dei dialetti e di Giuseppe Brincat sul pantesco. Confini dei comuni: ISTAT 2025.</p>
  </section>
</article>
"""
        self.pagina(percorso, "La mappa dei dialetti siciliani",
                    "Palermitano, catanese, messinese, nisseno-ennese e le altre parlate della Sicilia su una mappa, "
                    "comune per comune: dove si parlano e come si riconoscono.", corpo, "dialetti", "pagina-dialetti", anteprima="dialetti")
        (PUBBLICO / "dati" / "dialetti.json").write_text(json.dumps(
            {"aree": area_di, "nomi": {a["id"]: a["nome"] for a in aree},
             "minoranze": minoranza_di,
             "parlate": {per_nome[p_["comune"]]["id"]: p_["nome"] for p_ in parlate}},
            ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def info(self) -> None:
        e = html.escape
        crediti = "".join(
            f'<li>{e(f["titolo"])} ({f["anno"] if "da" not in f else str(f["da"]) + "–" + str(f["a"])}): '
            f'{e(f["autore"])}, {e(f["licenza"])}, <a href="{e(f["fonte"])}">Wikimedia Commons</a>.</li>'
            for f in sorted(self.foto, key=lambda x: x["anno"]))
        email = impostazione(self.sito, "contatto")
        contatto = ("" if not email else f"""

  <h2 id="contatti">Contatti</h2>
  <p>Per una correzione, per togliere qualcosa che ti riguarda o per qualunque domanda scrivi a <a href="mailto:{e(email)}">{e(email)}</a>.</p>""")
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
  <p>Per entrare in classifica basta scegliere un nome, senza registrazione e senza password. Il nome resta legato al tuo browser con un codice segreto, così nessun altro può usarlo; per giocare con lo stesso nome su un altro telefono c'è un link apposta. Le classifiche sono tre: quella di oggi, dove conta solo la prima partita; quella del mese, che somma i punti di ogni giorno e riparte da zero il primo del mese; e quella di sempre, con la partita migliore di ognuno. Sono classifiche tra amici, basate sulla fiducia: chi vuole imbrogliare ci riesce, ma non vince niente. I nomi offensivi vengono tolti.</p>

  <h2 id="parola">La parola del giorno e «{e(self.muttu_nome)}»</h2>
  <p>Ogni giorno, a mezzanotte, cambiano la parola del giorno, la storia di «U sapivi?» nella pagina iniziale e i {IN_LETTERE[5]} proverbi di «{e(self.muttu_nome)}»: sono uguali per tutti, così se ne può parlare con gli amici. In «{e(self.muttu_nome)}» i finali sbagliati sono i finali di altri proverbi veri, mai frasi inventate. Quando tutte le parole e tutti i proverbi sono usciti, l'ordine si rimescola e si ricomincia.</p>
  <p>La grafia è quella semplice di tutti i giorni, e molte parole si dicono in modi diversi da una zona all'altra: se da te si dice in un altro modo, puoi raccontarlo in <a href="{self.link('info/', 'cunta/')}">Cunta puru tu</a>.</p>

  <h2 id="cunta">Cunta puru tu</h2>
  <p>Chiunque può proporre una parola, un modo di dire o un proverbio, con la sua spiegazione e, se vuole, il comune dove si dice così. Ogni proposta viene letta prima di comparire sul sito; quelle pubblicate possono diventare, un giorno, una parola del giorno o un proverbio del gioco. Le proposte con offese, pubblicità o dati personali non vengono pubblicate.</p>

  <h2 id="privacy">Privacy</h2>
  <p>Non chiediamo email o numero di telefono e non usiamo cookie. Quando invii le risposte al quiz salviamo soltanto: le risposte, il comune in cui sei cresciuto, la fascia d'età e quanto parli siciliano (questi ultimi due sono facoltativi), il giorno dell'invio. Il tuo indirizzo IP non viene salvato: lo usiamo per pochi minuti, solo in memoria, per bloccare chi prova a inviare centinaia di risposte finte.</p>
  <p>Le eventuali parole scritte a mano («nessuna di queste») servono solo a migliorare le domande e non vengono pubblicate. Il tuo browser ricorda l'ultima partita e le statistiche dei giochi nella memoria locale del dispositivo: puoi cancellarle quando vuoi dalle impostazioni del browser. Le partite di «{e(self.sito['quannu_nome'])}» e di «{e(self.muttu_nome)}» non vengono inviate a nessuno, e le cartoline dei risultati si disegnano nel tuo browser.</p>
  <p>Quando proponi una parola o un proverbio in «Cunta puru tu» salviamo soltanto il testo, la spiegazione, il comune (se lo indichi) e il giorno: niente nome, niente email. Anche qui l'indirizzo IP non viene salvato, ma usato per poco tempo, solo in memoria, per fermare chi invia decine di proposte. Le proposte pubblicate sono visibili a tutti e restano sul sito; quelle scartate vengono cancellate dopo 30 giorni. Per questo è meglio non scrivere nomi di persone, indirizzi o numeri di telefono.</p>
  <p>La pagina <a href="{self.link('info/', 'numeri/')}">I numeri</a> mostra solo totali: quante partite, quanti comuni, quante risposte per ogni variante.</p>
  <p>Le partite di {e(self.sito['paisi_nome'])} passano dal nostro server, che sceglie i posti e calcola i punti: per ogni partita salviamo i segni che metti sulla mappa, i punti e i tempi, senza sapere chi sei, e li cancelliamo dopo 30 giorni. Se entri in classifica, il nome che scegli e i tuoi punteggi sono pubblici e restano finché la classifica esiste: non usare il tuo nome e cognome veri. Nel browser resta il codice segreto del nome.</p>
  <p>{e(self.sito['paisi_nome'])} usa Google Maps e Street View. Si caricano solo quando premi «Gioca»: da quel momento Google riceve il tuo indirizzo IP e i dati tecnici che servono a mostrare le immagini, come per qualunque mappa di Google su un altro sito. Giocando accetti i <a href="https://policies.google.com/terms">Termini di servizio di Google</a> e i <a href="https://www.google.com/help/terms_maps/">Termini di servizio aggiuntivi di Google Maps</a>; vale anche l'<a href="https://policies.google.com/privacy">Informativa sulla privacy di Google</a>.</p>
  <p>Per sapere quante persone passano di qui usiamo le statistiche di Cloudflare, che non usano cookie e non riconoscono chi visita: contano quante volte si apre ogni pagina, da quale paese e da quale sito si arriva, con che tipo di dispositivo e di browser, e quanto ci mette a caricarsi.</p>
  <p>Il sito è ospitato da Cloudflare, che per far funzionare il servizio tratta gli indirizzi IP dei visitatori come qualunque fornitore di hosting.</p>{contatto}

  <h2 id="dati">Dati e fonti</h2>
  <ul>
    <li>Confini dei comuni: ISTAT, confini amministrativi al 1° gennaio 2025, licenza CC BY 4.0, semplificati per il web.</li>
    <li>Centri abitati, frazioni, numero di edifici e nomi delle località (per scegliere i posti di Unni si? dove ci sono case e dire, alla fine del turno, dalle parti di quale frazione eri): ISTAT, basi territoriali 2021, licenza CC BY 4.0.</li>
    <li>Immagini e mappe di {e(self.sito['paisi_nome'])}: Google Maps e Google Street View, mostrate con gli strumenti ufficiali di Google.</li>
    <li>Popolazione, altitudine, abitanti, patroni e nomi in siciliano dei comuni: Wikidata, licenza CC0.</li>
    <li>Le zone usate per la stima iniziale seguono la classificazione dei dialetti siciliani di Giorgio Piccitto, ripresa negli studi successivi; le singole varianti vengono da lavori di dialettologia e da cataloghi dei beni etnografici della Regione. Per «anche» (macari, puru, videmma): Giovanni Ruffino, <i>Introduzione allo studio della Sicilia linguistica</i>, e il capitolo di Matranga e Sottile in <a href="https://www.identitasiciliana.eu/wp-content/uploads/2022/08/Matranga-Sottile.pdf"><i>Lingue e culture in Sicilia</i></a>.</li>
    <li>La <a href="{self.link('info/', 'mappe/dialetti/')}">mappa dei dialetti</a> segue la classificazione di Giorgio Piccitto come la riassume Giovanni Ruffino (<i>Introduzione allo studio della Sicilia linguistica</i>, Centro di studi filologici e linguistici siciliani, 2018); le fonti degli esempi sono in fondo alla pagina.</li>
    <li>I conteggi delle risposte, anonimi e aggregati per comune, sono pubblici: chiunque può usarli citando la fonte.</li>
    <li>Origini delle parole del giorno: Giovanni Ruffino e Roberto Sottile, <i>Parole migranti tra Oriente e Occidente</i>, Centro di studi filologici e linguistici siciliani, 2015, per le parole venute dall'arabo; per le altre, le sezioni sul lessico della voce «Sicilian language» di Wikipedia.</li>
    <li>Proverbi: molti vengono dall'indagine di Rossana Sidoti sui proverbi siciliani ancora in uso («The popular Sicilian proverbs in use today», <i>Paremia</i> 29, 2019); altri dalle raccolte di Giuseppe Pitrè, Antonino Traina e Vincenzo Scarcella, come le riporta la pagina <a href="https://it.wikiquote.org/wiki/Proverbi_siciliani">Proverbi siciliani</a> di Wikiquote; quelli sulle stagioni e sulle feste da <a href="https://stel2.ub.edu/paremio-rom/">ParemioRom</a> dell'Università di Barcellona e da un articolo di Fonso Genchi su <a href="https://www.balarm.it/news/la-vigilia-di-natali-mancianu-lu-duppiu-puru-l-armali-i-proverbi-delle-feste-da-conoscere-141864">Balarm</a>.</li>
    <li>Le storie di «U sapivi?» hanno ognuna le sue fonti, scritte sotto il testo nella <a href="{self.link('info/', 'sapivi/')}">pagina delle storie</a>.</li>
    <li>Caratteri tipografici: Young Serif e Hanken Grotesk, licenza SIL Open Font.</li>
  </ul>

  <h2 id="foto">Le foto di «{e(self.sito['quannu_nome'])}»</h2>
  <p>Vengono tutte da Wikimedia Commons e sono in pubblico dominio o con licenza libera. Sul sito sono ridimensionate, e alcune sono ritagliate per togliere bordi, cornici e didascalie che avrebbero svelato la data.</p>
  <ul class="crediti-foto">{crediti}</ul>
</article>
"""
        self.pagina("info/", "Come funziona, privacy e fonti",
                    "Come funzionano i giochi, quali dati raccogliamo (pochissimi) e da dove vengono mappe, parole e proverbi.",
                    corpo, None, "pagina-info")

    def non_trovata(self) -> None:
        corpo = f"""
<section class="sezione">
  <h1 lang="scn">Unni si' capitatu?</h1>
  <p>Questa pagina non esiste. Torna alla <a href="/">pagina iniziale</a> o gioca a <a href="/{PERCORSO_PAISI}">{html.escape(self.sito['paisi_nome'])}</a>.</p>
</section>
"""
        # la pagina 404 viene servita da qualunque percorso: link assoluti
        self.pagina("404/", "Pagina non trovata", "Pagina non trovata.", corpo, None, "pagina-404", indicizza=False)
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
            "background_color": "#fbefda",
            "theme_color": "#16609a",
            "icons": [
                {"src": "static/icone/icona-192.png", "sizes": "192x192", "type": "image/png"},
                {"src": "static/icone/icona-512.png", "sizes": "512x512", "type": "image/png"},
                {"src": "static/icone/icona-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            ],
        }
        (PUBBLICO / "manifest.json").write_text(json.dumps(dati, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    def sitemap(self) -> None:
        base = self.sito["url"].rstrip("/")
        percorsi = (["", PERCORSO_QUIZ, PERCORSO_PAISI, "quannu/", PERCORSO_MUTTU, "parola/", "sapivi/", "numeri/", "cunta/",
                     "mappe/", "mappe/dialetti/", "info/"] + [f"mappe/{d['id']}/" for d in self.domande])
        voci = "".join(f"<url><loc>{base}/{p}</loc></url>" for p in percorsi)
        (PUBBLICO / "sitemap.xml").write_text(
            f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            f"{voci}</urlset>\n", encoding="utf-8")
        (PUBBLICO / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /gestione/\n\nSitemap: {base}/sitemap.xml\n",
                                             encoding="utf-8")


def main() -> None:
    argomenti = argparse.ArgumentParser(description=__doc__)
    argomenti.add_argument("--anteprima", action="store_true", help="link espliciti a index.html")
    opzioni = argomenti.parse_args()
    sito, domande = carica_contenuti()
    scrivi_dati(sito, domande)
    paisi = scrivi_paisi(sito)
    foto = carica_foto(sito)
    parole, proverbi, storie = carica_parole(sito), carica_proverbi(sito), carica_sapivi(sito)
    pagine = Pagine(sito, domande, foto, paisi, opzioni.anteprima, parole, proverbi, storie)
    pagine.home()
    pagine.quiz()
    pagine.paisi()
    pagine.quannu()
    pagine.muttu()
    pagine.parola()
    pagine.sapivi()
    pagine.numeri()
    pagine.cunta()
    pagine.gestione()
    pagine.mappe()
    pagine.dialetti()
    pagine.info()
    pagine.non_trovata()
    pagine.manifest()
    pagine.sitemap()
    print(f"Pagine generate in {PUBBLICO} ({len(domande)} domande, {len(foto)} foto, {len(parole)} parole, "
          f"{len(proverbi)} proverbi, {len(storie)} storie, versione risorse {pagine.versione}).")


if __name__ == "__main__":
    main()
