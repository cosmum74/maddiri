"""Prepara i dati geografici del sito a partire da:
- confini comunali ISTAT al 1° gennaio 2025, versione non generalizzata (CC BY 4.0),
  in dati_grezzi/istat/Com01012025/Com01012025_WGS84.shp
- dati dei comuni da Wikidata (CC0) in dati_grezzi/wikidata.json e dati_grezzi/patroni.json

Scrive in public/dati/:
- comuni.json         i 391 comuni con nome, provincia, coordinate, curiosità
- mappa.json          percorsi SVG della Sicilia intera (comuni, costa, confini provinciali)
- dettaglio/XX.json   percorsi dettagliati dei comuni di ogni provincia, per Paisi
                      (sagoma del giorno e mappa dei dintorni); quello di Messina contiene anche
                      la punta della Calabria, che altrimenti nei dintorni sembrerebbe mare

Uso: python3 strumenti/prepara_dati.py  (dalla cartella principale del progetto)
"""

from __future__ import annotations

import json
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
GREZZI = RADICE / "dati_grezzi"
TMP = GREZZI / "tmp"
USCITA = RADICE / "public" / "dati"
MAPSHAPER = RADICE / "strumenti" / "node_modules" / ".bin" / "mapshaper"

PROIEZIONE = "+proj=tmerc +lat_0=37.5 +lon_0=14 +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs"
SORGENTE_ISTAT = GREZZI / "istat" / "Com01012025" / "Com01012025_WGS84.shp"
LAMPEDUSA = "084020"
INTERVALLO_DETTAGLIO = 35  # metri di tolleranza per le sagome e i dintorni
METRI_PER_UNITA_DETTAGLIO = 10
SPOSTAMENTO_PELAGIE = 130_000  # metri verso nord: le Pelagie finiscono in un riquadro a sud-ovest
LARGHEZZA_MAPPA = 3000  # unità del viewBox (1 unità ≈ 110 m)

SIGLE = {"081": "TP", "082": "PA", "083": "ME", "084": "AG", "085": "CL",
         "086": "EN", "087": "CT", "088": "RG", "089": "SR"}
PROVINCE_CALABRIA = (80, 102)  # Reggio Calabria e Vibo Valentia, di fronte allo Stretto


def riquadro_dintorni(bb: list[int]) -> tuple[float, float, float, float]:
    """Stesso calcolo di riquadroDintorni() in public/static/js/dettaglio.js (unità di dettaglio)."""
    x0, y0, x1, y1 = bb
    grandezza = max(x1 - x0, y1 - y0)
    margine = min(2000, max(500, grandezza * 0.8))
    lato = grandezza + 2 * margine
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return cx - lato / 2, cy - lato / 2, cx + lato / 2, cy + lato / 2


def esegui(*argomenti: str) -> None:
    risultato = subprocess.run([str(MAPSHAPER), *argomenti], capture_output=True, text=True)
    if risultato.returncode != 0:
        sys.exit(f"mapshaper ha dato errore:\n{risultato.stderr}")


def prepara_geometrie() -> None:
    TMP.mkdir(exist_ok=True)
    if not SORGENTE_ISTAT.exists():
        sys.exit(f"Manca {SORGENTE_ISTAT}: lancia prima sh strumenti/scarica_dati.sh")
    base = TMP / "sicilia_istat.json"
    esegui(str(SORGENTE_ISTAT), "-filter", "COD_REG == 19", "-filter-fields", "PRO_COM_T,COMUNE,COD_PROV",
           "-proj", PROIEZIONE, "-o", "format=geojson", "precision=0.1", str(base))
    esegui(str(base), "-simplify", "interval=170", "keep-shapes",
           "-affine", f"shift=0,{SPOSTAMENTO_PELAGIE}", f"where=PRO_COM_T=='{LAMPEDUSA}'",
           "-o", "format=geojson", "precision=1", str(TMP / "comuni_mappa.json"))
    esegui(str(TMP / "comuni_mappa.json"), "-dissolve",
           "-o", "format=geojson", "precision=1", str(TMP / "costa.json"))
    esegui(str(TMP / "comuni_mappa.json"), "-innerlines", "where=A.COD_PROV != B.COD_PROV",
           "-o", "format=geojson", "precision=1", str(TMP / "confini_prov.json"))
    esegui(str(base), "-simplify", f"interval={INTERVALLO_DETTAGLIO}", "keep-shapes",
           "-o", "format=geojson", "precision=1", str(TMP / "comuni_dettaglio.json"))


def prepara_calabria(x0: float, y0: float, x1: float, y1: float) -> list[dict]:
    """Costa calabrese ritagliata al riquadro dato (metri proiettati): solo terra di contorno, senza comuni."""
    filtro = " || ".join(f"COD_PROV == {p}" for p in PROVINCE_CALABRIA)
    uscita = TMP / "calabria.json"
    esegui(str(SORGENTE_ISTAT), "-filter", filtro, "-proj", PROIEZIONE, "-dissolve",
           "-clip", f"bbox={x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f}", "-simplify", "interval=60",
           "-o", "format=geojson", "precision=1", str(uscita))
    return geometrie(json.loads(uscita.read_text()))


def proietta_punti(punti: dict[str, tuple[float, float]], sposta_pelagie: bool = True) -> dict[str, tuple[float, float]]:
    raccolta = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"id": k},
         "geometry": {"type": "Point", "coordinates": [lon, lat]}}
        for k, (lon, lat) in punti.items()]}
    entrata, uscita = TMP / "punti.json", TMP / "punti_proiettati.json"
    entrata.write_text(json.dumps(raccolta))
    esegui(str(entrata), "-proj", PROIEZIONE, "-o", "format=geojson", "precision=1", str(uscita))
    risultato = {}
    for f in json.loads(uscita.read_text())["features"]:
        x, y = f["geometry"]["coordinates"]
        if sposta_pelagie and f["properties"]["id"] == LAMPEDUSA:
            y += SPOSTAMENTO_PELAGIE
        risultato[f["properties"]["id"]] = (x, y)
    return risultato


# ---------------------------------------------------------------- Wikidata

def leggi_wikidata() -> dict[str, dict]:
    righe = json.loads((GREZZI / "wikidata.json").read_text())["results"]["bindings"]
    per_comune: dict[str, dict] = defaultdict(lambda: {"pop": {}, "demonimi": set(), "patroni": set()})
    for r in righe:
        codice = r["istat"]["value"]
        if codice[:3] not in SIGLE:
            continue
        c = per_comune[codice]
        if "coord" in r:
            lon, lat = r["coord"]["value"].removeprefix("Point(").removesuffix(")").split()
            c["lon"], c["lat"] = float(lon), float(lat)
        if "pop" in r:
            data = r.get("popdate", {}).get("value", "0000")
            c["pop"][data] = round(float(r["pop"]["value"]))
        if "ele" in r:
            c["alt"] = round(float(r["ele"]["value"]))
        if "area" in r:
            c["area"] = round(float(r["area"]["value"]), 1)
        if "demonimo" in r:
            c["demonimi"].add(r["demonimo"]["value"].strip())
        if "patronoLabel" in r:
            c["patroni"].add(r["patronoLabel"]["value"].strip())
        if "scn" in r:
            nome = r["scn"]["value"]
            if nome.endswith(")") and " (" in nome:
                nome = nome[: nome.rindex(" (")]
            c["scn"] = nome.strip()
    return per_comune


def leggi_sessi_patroni() -> dict[str, str]:
    """Etichetta del santo -> 'f' o 'm' (da Wikidata, P21)."""
    file = GREZZI / "patroni.json"
    if not file.exists():
        return {}
    sessi = {}
    for r in json.loads(file.read_text())["results"]["bindings"]:
        sesso = r.get("sesso", {}).get("value", "")
        sessi[r["label"]["value"].strip()] = "f" if sesso.endswith("Q6581072") else "m"
    return sessi


GIA_FORMATTATI = ("san ", "santa ", "sant'", "santo ", "beato ", "beata ", "madonna", "maria",
                  "nostra signora", "immacolata", "assunzione", "santissim", "crocifiss", "cristo",
                  "gesù", "papa ", "spirito santo")


def patrono_leggibile(etichetta: str, sessi: dict[str, str]) -> str | None:
    """'Stefano' -> 'Santo Stefano', 'Anna' -> 'Sant'Anna'. Scarta le etichette non italiane."""
    e = etichetta.strip()
    if not e or " of " in e:
        return None
    if e.lower().startswith(GIA_FORMATTATI):
        return e[0].upper() + e[1:]
    vocale = e[0].lower() in "aeiouàèéìòù"
    if sessi.get(e) == "f":
        return ("Sant'" if vocale else "Santa ") + e
    if vocale:
        return "Sant'" + e
    inizio = e.lower()
    if (inizio[0] == "s" and len(inizio) > 1 and inizio[1] not in "aeiou") or inizio.startswith(("z", "gn", "ps", "x")):
        return "Santo " + e
    return "San " + e


# ---------------------------------------------------------------- zone dialettali (stima iniziale)

def zona_dialettale(prov: str, lon: float, lat: float, codice: str) -> str:
    """Macro-aree della classificazione Piccitto/Ruffino, approssimate su province e coordinate.
    Servono solo come stima di partenza: le risposte dei giocatori le sostituiscono."""
    if prov == "TP":
        return "trapanese"
    if prov == "PA":
        if lon >= 13.85:
            return "madonie"
        return "palermitano"
    if prov == "AG":
        return "agrigentino-ovest" if lon < 13.55 else "agrigentino-est"
    if prov in ("CL", "EN"):
        if prov == "EN" and lon >= 14.55:
            return "catanese"
        return "nisseno-ennese"
    if prov == "CT":
        if lat < 37.35 and lon < 14.75:
            return "sudorientale"
        return "catanese"
    if prov == "SR":
        return "catanese" if lat >= 37.0 else "sudorientale"
    if prov == "RG":
        return "sudorientale"
    if prov == "ME":
        if lon >= 15.35 and lat >= 38.05:
            return "messinese"
        if lon < 14.45:
            return "madonie"
        return "nordorientale"
    return "altro"


# ---------------------------------------------------------------- percorsi SVG

class Trasformazione:
    def __init__(self, xmin: float, ymax: float, scala: float):
        self.xmin, self.ymax, self.scala = xmin, ymax, scala

    def __call__(self, x: float, y: float) -> tuple[int, int]:
        return round((x - self.xmin) * self.scala), round((self.ymax - y) * self.scala)


def anelli(geometria: dict) -> list[list[list[float]]]:
    if geometria["type"] == "Polygon":
        return geometria["coordinates"]
    if geometria["type"] == "MultiPolygon":
        return [anello for poligono in geometria["coordinates"] for anello in poligono]
    if geometria["type"] == "LineString":
        return [geometria["coordinates"]]
    if geometria["type"] == "MultiLineString":
        return geometria["coordinates"]
    raise ValueError(geometria["type"])


def percorso(lista_anelli, trasforma, chiudi=True) -> str:
    """Percorso SVG compatto: punto assoluto iniziale e poi spostamenti relativi interi."""
    pezzi = []
    for anello in lista_anelli:
        punti = []
        for x, y in anello:
            p = trasforma(x, y)
            if not punti or p != punti[-1]:
                punti.append(p)
        if chiudi and len(punti) > 1 and punti[0] == punti[-1]:
            punti.pop()
        if len(punti) < (3 if chiudi else 2):
            continue
        x0, y0 = punti[0]
        delta = []
        for (xa, ya), (xb, yb) in zip(punti, punti[1:]):
            delta.append(f"{xb - xa} {yb - ya}")
        pezzi.append(f"M{x0} {y0}l" + " ".join(delta) + ("z" if chiudi else ""))
    return "".join(pezzi).replace(" -", "-")


# ---------------------------------------------------------------- principale

def main() -> None:
    prepara_geometrie()
    wikidata = leggi_wikidata()
    sessi = leggi_sessi_patroni()
    mappa_geo = json.loads((TMP / "comuni_mappa.json").read_text())
    dettaglio_geo = json.loads((TMP / "comuni_dettaglio.json").read_text())
    costa = json.loads((TMP / "costa.json").read_text())
    confini = json.loads((TMP / "confini_prov.json").read_text())
    if len(dettaglio_geo["features"]) != 391:
        print(f"Attenzione: {len(dettaglio_geo['features'])} comuni invece di 391")

    # mappa dell'isola intera: riquadro con un piccolo margine
    xs, ys = [], []
    for f in mappa_geo["features"]:
        for anello in anelli(f["geometry"]):
            for x, y in anello:
                xs.append(x)
                ys.append(y)
    margine = 4000
    xmin, xmax, ymin, ymax = min(xs) - margine, max(xs) + margine, min(ys) - margine, max(ys) + margine
    scala = LARGHEZZA_MAPPA / (xmax - xmin)
    altezza = round((ymax - ymin) * scala)
    trasforma = Trasformazione(xmin, ymax, scala)

    # dettaglio: posizioni vere (Pelagie non spostate), 1 unità = 10 m
    dxs, dys = [], []
    for f in dettaglio_geo["features"]:
        for anello in anelli(f["geometry"]):
            for x, y in anello:
                dxs.append(x)
                dys.append(y)
    trasforma_dettaglio = Trasformazione(min(dxs) - 2000, max(dys) + 2000, 1 / METRI_PER_UNITA_DETTAGLIO)

    punti = {}
    for codice, w in wikidata.items():
        if "lon" in w:
            punti[codice] = (w["lon"], w["lat"])
    punti_mappa = proietta_punti(punti)
    punti_veri = proietta_punti(punti, sposta_pelagie=False)

    percorsi = {f["properties"]["PRO_COM_T"]: percorso(anelli(f["geometry"]), trasforma) for f in mappa_geo["features"]}

    comuni = []
    per_provincia: dict[str, dict] = defaultdict(dict)
    for f in sorted(dettaglio_geo["features"], key=lambda f: f["properties"]["PRO_COM_T"]):
        p = f["properties"]
        codice = p["PRO_COM_T"]
        w = wikidata[codice]
        pop = w["pop"][max(w["pop"])] if w["pop"] else None
        x, y = trasforma(*punti_mappa[codice])
        dx, dy = trasforma_dettaglio(*punti_veri[codice])
        prov = SIGLE[codice[:3]]
        punti_d = [trasforma_dettaglio(px, py) for anello in anelli(f["geometry"]) for px, py in anello]
        riquadro_d = [min(q[0] for q in punti_d), min(q[1] for q in punti_d),
                      max(q[0] for q in punti_d), max(q[1] for q in punti_d)]
        per_provincia[prov][codice] = percorso(anelli(f["geometry"]), trasforma_dettaglio)
        comuni.append({
            "id": codice,
            "nome": p["COMUNE"],
            "prov": prov,
            "lat": round(w["lat"], 4),
            "lon": round(w["lon"], 4),
            "x": x,
            "y": y,
            "dx": dx,
            "dy": dy,
            "bb": riquadro_d,
            "pop": pop,
            "alt": w.get("alt"),
            "area": w.get("area"),
            "abitanti": sorted(w["demonimi"])[:2],
            "patrono": [q for q in (patrono_leggibile(e, sessi) for e in sorted(w["patroni"])) if q][:2],
            "scn": w.get("scn") if w.get("scn") and w.get("scn") != p["COMUNE"] else None,
            "zona": zona_dialettale(prov, w["lon"], w["lat"], codice),
        })

    # riquadro tratteggiato attorno alle Pelagie spostate
    f_lamp = [f for f in mappa_geo["features"] if f["properties"]["PRO_COM_T"] == LAMPEDUSA][0]
    pts = [trasforma(x, y) for anello in anelli(f_lamp["geometry"]) for x, y in anello]
    px = [q[0] for q in pts]
    py = [q[1] for q in pts]
    riquadro = [min(px) - 40, min(py) - 40, max(px) - min(px) + 80, max(py) - min(py) + 80]

    mappa = {
        "viewBox": [0, 0, LARGHEZZA_MAPPA, altezza],
        "comuni": percorsi,
        "costa": "".join(percorso(anelli(g), trasforma) for g in geometrie(costa)),
        "province": "".join(percorso(anelli(g), trasforma, chiudi=False) for g in geometrie(confini)),
        "riquadroPelagie": riquadro,
        "fonte": "Confini ISTAT 2025 (CC BY 4.0), semplificati",
    }

    # Calabria: ritagliata all'unione dei riquadri dei dintorni dei comuni messinesi
    riquadri = [riquadro_dintorni(c["bb"]) for c in comuni if c["prov"] == "ME"]
    t = trasforma_dettaglio
    u = METRI_PER_UNITA_DETTAGLIO
    calabria = prepara_calabria(t.xmin + min(r[0] for r in riquadri) * u, t.ymax - max(r[3] for r in riquadri) * u,
                                t.xmin + max(r[2] for r in riquadri) * u, t.ymax - min(r[1] for r in riquadri) * u)
    terre = {"ME": ["".join(percorso(anelli(g), trasforma_dettaglio) for g in calabria)]}

    USCITA.mkdir(parents=True, exist_ok=True)
    (USCITA / "dettaglio").mkdir(exist_ok=True)
    vecchie = USCITA / "sagome.json"
    if vecchie.exists():
        vecchie.unlink()
    scrivi(USCITA / "comuni.json", {"comuni": comuni, "fonte": "Wikidata (CC0) e ISTAT 2025 (CC BY 4.0)"})
    scrivi(USCITA / "mappa.json", mappa)
    for prov, percorsi_prov in per_provincia.items():
        contenuto = {"provincia": prov, "metriPerUnita": METRI_PER_UNITA_DETTAGLIO, "comuni": percorsi_prov}
        if prov in terre:
            contenuto["terre"] = terre[prov]
        scrivi(USCITA / "dettaglio" / f"{prov.lower()}.json", contenuto)

    zone = defaultdict(int)
    for c in comuni:
        zone[c["zona"]] += 1
    print("Comuni:", len(comuni), "| zone:", dict(sorted(zone.items())))
    print("Senza popolazione:", [c["nome"] for c in comuni if not c["pop"]])
    print("Senza nome siciliano:", sum(1 for c in comuni if not c["scn"]))
    for nome in ("comuni.json", "mappa.json"):
        print(f"{nome}: {(USCITA / nome).stat().st_size / 1024:.0f} KB")
    for f in sorted((USCITA / "dettaglio").glob("*.json")):
        print(f"dettaglio/{f.name}: {f.stat().st_size / 1024:.0f} KB")


def geometrie(oggetto: dict) -> list[dict]:
    """mapshaper scrive FeatureCollection o GeometryCollection a seconda degli attributi."""
    if oggetto["type"] == "FeatureCollection":
        return [f["geometry"] for f in oggetto["features"] if f["geometry"]]
    if oggetto["type"] == "GeometryCollection":
        return oggetto["geometries"]
    return [oggetto]


def scrivi(percorso_file: Path, dati) -> None:
    percorso_file.write_text(json.dumps(dati, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
