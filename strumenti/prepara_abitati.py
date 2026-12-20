"""Prepara i punti dove Unni si? cerca i posti: solo dove ci sono case.

Parte dalle sezioni di censimento della Sicilia (Istat, Basi territoriali 2021, CC BY 4.0), in
dati_grezzi/istat/R19_21/SHP/R19_21_WGS84.shp (le scarica strumenti/scarica_dati.sh). Ogni sezione
dice se è un centro abitato (paese o città), un nucleo abitato (frazione, borgata) o case sparse, e
quanti edifici ci sono.

Per ogni comune sceglie dei punti a caso:
- «c»: dentro i centri abitati, più spesso dove ci sono più edifici;
- «n»: dentro i nuclei abitati, se il comune ne ha.

Il server (lib/paisi.js) prende uno di questi punti, lo sposta di qualche decina di metri e cerca lì
vicino il panorama di Street View. I punti sono sempre gli stessi a ogni esecuzione (generatore con
seme fisso), così il file cambia solo se cambiano i dati.

Per ogni punto c'è anche la località Istat in cui cade (dati_grezzi/istat/R19_21/TAB/LOC_R19_21.csv),
così alla fine del turno il gioco può dire «dalle parti di Castanea delle Furie, nel comune di Messina».
Nel paese principale del comune (il capoluogo, per l'Istat) il nome si omette: basta quello del comune.

Scrive lib/paisi-abitati.js.

Uso: python3 strumenti/prepara_abitati.py  (dalla cartella principale del progetto)
"""

from __future__ import annotations

import json
import random
import re
import subprocess
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
GREZZI = RADICE / "dati_grezzi"
TMP = GREZZI / "tmp"
SORGENTE = GREZZI / "istat" / "R19_21" / "SHP" / "R19_21_WGS84.shp"
LOCALITA = GREZZI / "istat" / "R19_21" / "TAB" / "LOC_R19_21.csv"
COMUNI = RADICE / "public" / "dati" / "comuni.json"
USCITA = RADICE / "lib" / "paisi-abitati.js"
MAPSHAPER = RADICE / "strumenti" / "node_modules" / ".bin" / "mapshaper"

PUNTI_CENTRI = 24  # per comune
PUNTI_NUCLEI = 6  # per comune, se ha frazioni o borgate
CENTRO, NUCLEO = 1, 2  # TIPO_LOC dell'Istat (3 = località produttiva, 4 = case sparse)


def leggi_sezioni() -> list[dict]:
    """Le sezioni con almeno un edificio nei centri e nei nuclei abitati, in gradi WGS84."""
    if not SORGENTE.exists():
        sys.exit(f"Manca {SORGENTE.relative_to(RADICE)}: prima esegui  sh strumenti/scarica_dati.sh")
    TMP.mkdir(parents=True, exist_ok=True)
    uscita = TMP / "abitati.json"
    risultato = subprocess.run([
        str(MAPSHAPER), str(SORGENTE),
        "-filter", f"EDI21 > 0 && (TIPO_LOC == {CENTRO} || TIPO_LOC == {NUCLEO})",
        "-filter-fields", "PRO_COM,TIPO_LOC,EDI21,LOC21_ID",
        "-proj", "wgs84",
        "-o", "format=geojson", "precision=0.000001", str(uscita),
    ], capture_output=True, text=True)
    if risultato.returncode != 0:
        sys.exit(f"mapshaper ha dato errore:\n{risultato.stderr}")
    dati = json.loads(uscita.read_text(encoding="utf-8"))
    sezioni = []
    for f in dati["features"]:
        g = f["geometry"]
        if not g:
            continue
        poligoni = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        anelli = [anello for poligono in poligoni for anello in poligono]
        p = f["properties"]
        sezioni.append({
            "comune": f"{int(p['PRO_COM']):06d}",
            "tipo": int(p["TIPO_LOC"]),
            "edifici": int(p["EDI21"]),
            "localita": int(p["LOC21_ID"]),
            "anelli": anelli,
        })
    return sezioni


def dentro(anelli: list[list[list[float]]], x: float, y: float) -> bool:
    """Punto nel poligono (regola pari-dispari: i buchi restano fuori)."""
    esito = False
    for anello in anelli:
        j = len(anello) - 1
        for i in range(len(anello)):
            xi, yi = anello[i]
            xj, yj = anello[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                esito = not esito
            j = i
    return esito


def punto_nella_sezione(sezione: dict, rnd: random.Random) -> tuple[float, float] | None:
    xs = [x for anello in sezione["anelli"] for x, _ in anello]
    ys = [y for anello in sezione["anelli"] for _, y in anello]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    for _ in range(200):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        if dentro(sezione["anelli"], x, y):
            return y, x
    return None


def punti(sezioni: list[dict], quanti: int, rnd: random.Random) -> tuple[list[int], list[int]]:
    """
    Punti a caso, scegliendo prima la sezione (più edifici, più probabile) e poi un punto dentro.
    Restituisce le coordinate a coppie e, per ogni punto, il codice della sua località.
    """
    if not sezioni:
        return [], []
    pesi = [s["edifici"] for s in sezioni]
    lista: list[int] = []
    localita: list[int] = []
    tentativi = 0
    while len(lista) < 2 * quanti and tentativi < 20 * quanti:
        tentativi += 1
        sezione = rnd.choices(sezioni, weights=pesi)[0]
        p = punto_nella_sezione(sezione, rnd)
        if p:
            lista += [round(p[0] * 1e5), round(p[1] * 1e5)]
            localita.append(sezione["localita"])
    return lista, localita


def leggi_localita() -> dict[int, tuple[str, bool]]:
    """
    Le località Istat della Sicilia, per codice: il nome e se è il capoluogo del comune (il paese
    principale). Il file è in UTF-16, separato da tabulazioni.
    """
    if not LOCALITA.exists():
        sys.exit(f"Manca {LOCALITA.relative_to(RADICE)}: prima esegui  sh strumenti/scarica_dati.sh")
    righe = LOCALITA.read_text(encoding="utf-16").splitlines()
    intestazione = righe[0].split("\t")
    i_id, i_nome, i_capo = intestazione.index("LOC21_ID"), intestazione.index("NOME"), intestazione.index("CENTRO_CL")
    localita = {}
    for r in righe[1:]:
        campi = r.split("\t")
        if r.strip():
            localita[int(campi[i_id])] = (pulisci_nome(campi[i_nome]), campi[i_capo].strip() == "1")
    return localita


def pulisci_nome(nome: str) -> str:
    """«Sparta'» diventa «Spartà», «Sant' Antonio» «Sant'Antonio», «C/DA ZOTTA» «Contrada Zotta»."""
    nome = re.sub(r"\s+", " ", nome.strip())
    nome = re.sub(r"'\s+", "'", nome)
    if nome.isupper():
        nome = " ".join(p if p.lower() in ("di", "del", "della", "dei", "e") else p.capitalize() for p in nome.lower().split())
    nome = re.sub(r"^(?:C/da|C\.da|Cda)\.?\s+", "Contrada ", nome, flags=re.IGNORECASE)
    # parole tutte maiuscole dentro un nome normale («Contrada MAGAZZINAZZO»), ma non i numeri romani
    nome = re.sub(r"\b[A-ZÀ-Ý]{4,}\b", lambda m: m.group(0) if re.fullmatch(r"[IVXLC]+", m.group(0)) else m.group(0).capitalize(), nome)
    nome = re.sub(r"\b(S)\.(?=\S)", r"\1. ", nome)
    accenti = {"a": "à", "e": "è", "i": "ì", "o": "ò", "u": "ù", "A": "À", "E": "È", "I": "Ì", "O": "Ò", "U": "Ù"}
    return re.sub(r"([aeiouAEIOU])'(?=$|[\s,-])", lambda m: accenti[m.group(1)], nome)


def chiave(nome: str) -> str:
    """Per confrontare due nomi senza badare a maiuscole, accenti, apostrofi e trattini."""
    nome = unicodedata.normalize("NFKD", nome.casefold())
    return "".join(ch for ch in nome if ch.isalnum())


def indici(codici: list[int], localita: dict[int, tuple[str, bool]], comune: str, elenco: list[str]) -> list[int]:
    """
    Per ogni punto, la posizione del nome della sua località in «elenco» (da 1), oppure 0 se il punto
    è nel paese principale del comune (lì il nome del comune basta).
    """
    uscita = []
    for codice in codici:
        nome, capoluogo = localita.get(codice, ("", False))
        if not nome or capoluogo or chiave(nome) == chiave(comune):
            uscita.append(0)
            continue
        if nome not in elenco:
            elenco.append(nome)
        uscita.append(elenco.index(nome) + 1)
    return uscita


def main() -> None:
    comuni = json.loads(COMUNI.read_text(encoding="utf-8"))
    comuni = comuni.get("comuni", comuni) if isinstance(comuni, dict) else comuni
    per_comune: dict[str, dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for s in leggi_sezioni():
        per_comune[s["comune"]][s["tipo"]].append(s)

    nomi_localita = leggi_localita()
    righe = []
    senza_centri = []
    totale_c = totale_n = con_nome = 0
    for c in sorted(comuni, key=lambda c: c["id"]):
        sezioni = per_comune.get(c["id"], {})
        rnd = random.Random(int(c["id"]))
        centri, loc_centri = punti(sezioni.get(CENTRO, []), PUNTI_CENTRI, rnd)
        nuclei, loc_nuclei = punti(sezioni.get(NUCLEO, []), PUNTI_NUCLEI, rnd)
        if not centri:
            senza_centri.append(c["nome"])
            continue
        totale_c += len(centri) // 2
        totale_n += len(nuclei) // 2
        elenco: list[str] = []
        lc = indici(loc_centri, nomi_localita, c["nome"], elenco)
        ln = indici(loc_nuclei, nomi_localita, c["nome"], elenco)
        con_nome += sum(1 for i in lc + ln if i)
        riga = f'"{c["id"]}":{{c:[{",".join(map(str, centri))}],n:[{",".join(map(str, nuclei))}]'
        if elenco:
            riga += f',lc:[{",".join(map(str, lc))}],ln:[{",".join(map(str, ln))}],l:{json.dumps(elenco, ensure_ascii=False)}'
        righe.append(riga + "}")

    corpo = ",\n".join(righe)
    USCITA.write_text(
        "// Generato da strumenti/prepara_abitati.py: non modificare a mano.\n"
        "// Fonte: Istat, Basi territoriali 2021 (sezioni di censimento), licenza CC BY 4.0.\n"
        "// Per ogni comune, punti a caso dove ci sono case: «c» nei centri abitati (paesi e città),\n"
        "// «n» nei nuclei abitati (frazioni e borgate). Coordinate in centomillesimi di grado,\n"
        "// a coppie: lat, lng, lat, lng, …\n"
        "// «lc» e «ln»: per ogni punto di «c» e di «n», il nome della sua località nell'elenco «l»\n"
        "// (contando da 1); 0 se è il paese che dà il nome al comune.\n"
        f"export const ABITATI = {{\n{corpo},\n}};\n",
        encoding="utf-8",
    )
    print(f"{len(righe)} comuni, {totale_c} punti nei centri e {totale_n} nei nuclei abitati ({con_nome} con il nome di una località)")
    if senza_centri:
        print("Senza centri abitati (si usa tutto il territorio del comune):", ", ".join(senza_centri))
    print(f"Scritto {USCITA.relative_to(RADICE)} ({USCITA.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
