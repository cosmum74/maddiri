"""La mappa dei dialetti: assegna ogni comune a un'area (contenuti/dialetti.toml) e unisce i confini
dei comuni di ogni area in un solo contorno, senza librerie esterne.

I percorsi dei comuni in public/dati/mappa.json condividono gli stessi punti lungo i confini
(li ha semplificati mapshaper rispettando la topologia), quindi per unire un gruppo di comuni basta
tenere i lati che non stanno tra due comuni dello stesso gruppo e rimetterli in fila.
"""

from __future__ import annotations

import heapq
import math
import re
import tomllib
from collections import defaultdict
from pathlib import Path

Punto = tuple[int, int]


def anelli(d: str) -> list[list[Punto]]:
    """Dal percorso SVG compatto (punto assoluto e poi spostamenti relativi) agli anelli di punti."""
    risultato = []
    for parte in re.findall(r"M[^M]+", d):
        numeri = [int(n) for n in re.findall(r"-?\d+", parte)]
        x, y = numeri[0], numeri[1]
        punti = [(x, y)]
        for i in range(2, len(numeri) - 1, 2):
            x += numeri[i]
            y += numeri[i + 1]
            punti.append((x, y))
        risultato.append(punti)
    return risultato


def scrivi_percorso(linee: list[list[Punto]], chiudi: bool) -> str:
    pezzi = []
    for punti in linee:
        if len(punti) < 2:
            continue
        x0, y0 = punti[0]
        passi = " ".join(f"{xb - xa} {yb - ya}" for (xa, ya), (xb, yb) in zip(punti, punti[1:]))
        pezzi.append(f"M{x0} {y0}l{passi}" + ("z" if chiudi else ""))
    return "".join(pezzi).replace(" -", "-")


class Mappa:
    def __init__(self, percorsi_comuni: dict[str, str]):
        self.anelli = {cid: anelli(d) for cid, d in percorsi_comuni.items()}
        self.proprietari: dict[frozenset, list[str]] = defaultdict(list)
        for cid, lista in self.anelli.items():
            for anello in lista:
                for p, q in zip(anello, anello[1:] + anello[:1]):
                    if p != q:
                        self.proprietari[frozenset((p, q))].append(cid)

    def unisci(self, gruppo: set[str]) -> list[list[Punto]]:
        """Contorno dell'unione dei comuni del gruppo: anelli chiusi, orientati come i comuni."""
        uscite: dict[Punto, list[Punto]] = defaultdict(list)
        for cid in sorted(gruppo):  # in ordine, così le pagine generate sono sempre uguali
            for anello in self.anelli[cid]:
                for p, q in zip(anello, anello[1:] + anello[:1]):
                    if p == q:
                        continue
                    chi = self.proprietari[frozenset((p, q))]
                    if len(chi) == 2 and chi[0] in gruppo and chi[1] in gruppo:
                        continue  # lato interno: lo condividono due comuni del gruppo
                    uscite[p].append(q)
        risultato = []
        for inizio in list(uscite):
            while uscite[inizio]:
                anello = [inizio]
                corrente = inizio
                while True:
                    successivo = uscite[corrente].pop()
                    if successivo == inizio:
                        break
                    anello.append(successivo)
                    corrente = successivo
                    if not uscite[corrente]:
                        break  # non dovrebbe succedere con una topologia pulita
                risultato.append(anello)
        return risultato

    def confini(self, area: dict[str, str], separa) -> list[list[Punto]]:
        """Linee lungo i confini tra comuni di aree diverse (separa(a, b) dice quali confini tenere)."""
        vicini: dict[Punto, set[Punto]] = defaultdict(set)
        for lato, chi in self.proprietari.items():
            if len(chi) == 2 and separa(area[chi[0]], area[chi[1]]):
                p, q = tuple(lato)
                vicini[p].add(q)
                vicini[q].add(p)
        linee = []
        # prima le linee aperte (dai punti dove la linea finisce o si dirama), poi gli anelli
        for partenze in ([p for p, v in vicini.items() if len(v) != 2], list(vicini)):
            for inizio in partenze:
                while vicini[inizio]:
                    linea = [inizio]
                    corrente = inizio
                    while vicini[corrente]:
                        successivo = vicini[corrente].pop()
                        vicini[successivo].discard(corrente)
                        linea.append(successivo)
                        corrente = successivo
                        if len(vicini[corrente]) != 1:
                            break
                    linee.append(linea)
        return linee

    def vicinanze(self, area: dict[str, str]) -> set[frozenset]:
        """Coppie di aree che hanno un tratto di confine in comune."""
        return {frozenset((area[a], area[b])) for a, b in
                (chi for chi in self.proprietari.values() if len(chi) == 2) if area[a] != area[b]}


def superficie(anello: list[Punto]) -> float:
    return sum(xa * yb - xb * ya for (xa, ya), (xb, yb) in zip(anello, anello[1:] + anello[:1])) / 2


def centro_visivo(lista_anelli: list[list[Punto]], precisione: float = 6.0) -> tuple[float, float]:
    """Il punto più lontano dai bordi dentro l'anello più grande (algoritmo «polylabel»)."""
    esterno = max(lista_anelli, key=lambda a: abs(superficie(a)))
    xs = [p[0] for p in esterno]
    ys = [p[1] for p in esterno]
    # i buchi sono gli anelli dentro l'esterno
    dentro = [a for a in lista_anelli if a is not esterno and punto_dentro(a[0], esterno)]
    poligono = [esterno] + dentro
    lati = [(p, q) for a in poligono for p, q in zip(a, a[1:] + a[:1])]

    def distanza(x: float, y: float) -> float:
        dentro_ = False
        minimo = math.inf
        for (xa, ya), (xb, yb) in lati:
            if (ya > y) != (yb > y) and x < (xb - xa) * (y - ya) / (yb - ya) + xa:
                dentro_ = not dentro_
            dx, dy = xb - xa, yb - ya
            t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((x - xa) * dx + (y - ya) * dy) / (dx * dx + dy * dy)))
            minimo = min(minimo, (x - xa - t * dx) ** 2 + (y - ya - t * dy) ** 2)
        return math.sqrt(minimo) * (1 if dentro_ else -1)

    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    lato = min(x1 - x0, y1 - y0)
    meta = lato / 2
    coda = []
    x = x0
    while x < x1:
        y = y0
        while y < y1:
            d = distanza(x + meta, y + meta)
            heapq.heappush(coda, (-(d + meta * math.sqrt(2)), x + meta, y + meta, meta, d))
            y += lato
        x += lato
    migliore = (sum(xs) / len(xs), sum(ys) / len(ys))
    migliore_d = distanza(*migliore)
    while coda:
        _, cx, cy, h, d = heapq.heappop(coda)
        if d > migliore_d:
            migliore, migliore_d = (cx, cy), d
        if d + h * math.sqrt(2) - migliore_d <= precisione:
            continue
        h /= 2
        for sx in (-h, h):
            for sy in (-h, h):
                nd = distanza(cx + sx, cy + sy)
                heapq.heappush(coda, (-(nd + h * math.sqrt(2)), cx + sx, cy + sy, h, nd))
    return migliore


def punto_dentro(punto: Punto, anello: list[Punto]) -> bool:
    x, y = punto
    dentro = False
    for (xa, ya), (xb, yb) in zip(anello, anello[1:] + anello[:1]):
        if (ya > y) != (yb > y) and x < (xb - xa) * (y - ya) / (yb - ya) + xa:
            dentro = not dentro
    return dentro


COLORE = re.compile(r"#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?")


def campi_mancanti(dati: dict) -> list[str]:
    """Controlla che ogni voce di dialetti.toml abbia i campi che servono, con un messaggio chiaro."""
    errori = [f"manca la sezione [{s}]" if s == "province" else f"manca almeno un [[{s}]]"
              for s in ("famiglia", "area", "province") if s not in dati]

    def manca(sezione: str, voce: dict, campi: tuple[str, ...]) -> None:
        chi = voce.get("id") or voce.get("nome") or "senza nome"
        errori.extend(f"{sezione} {chi}: manca «{c}»" for c in campi if c not in voce)

    for f in dati.get("famiglia", []):
        manca("famiglia", f, ("id", "nome"))
    famiglie = {f.get("id") for f in dati.get("famiglia", [])}
    visti: set[str] = set()
    for a in dati.get("area", []):
        manca("area", a, ("id", "nome", "famiglia", "colore", "colore_scuro", "etichetta"))
        if a.get("id") in visti:
            errori.append(f"area {a['id']}: c'è due volte")
        visti.add(a.get("id"))
        if "famiglia" in a and a["famiglia"] not in famiglie:
            errori.append(f"area {a.get('id')}: famiglia «{a['famiglia']}» sconosciuta")
        for campo in ("colore", "colore_scuro"):
            if campo in a and not COLORE.fullmatch(str(a[campo])):
                errori.append(f"area {a.get('id')}: {campo} «{a[campo]}» non è un colore come \"#85c4ef\"")
        posto = a.get("etichetta", [0, 0])
        if not (isinstance(posto, list) and len(posto) == 2 and all(isinstance(n, (int, float)) for n in posto)):
            errori.append(f"area {a.get('id')}: etichetta deve essere [x, y], per esempio [720, 1075]")
    for m in dati.get("minoranza", []):
        manca("minoranza", m, ("id", "nome"))
    for p in dati.get("parlata", []):
        manca("parlata", p, ("nome", "comune"))
    return errori


def leggi(file: Path, comuni: list[dict]) -> tuple[dict, dict[str, str]]:
    """Legge il file delle aree e restituisce (dati, area di ogni comune per codice ISTAT)."""
    dati = tomllib.loads(file.read_text(encoding="utf-8"))
    per_nome = {c["nome"]: c for c in comuni}
    errori = campi_mancanti(dati)
    if errori:
        raise SystemExit("Errori in contenuti/dialetti.toml:\n  " + "\n  ".join(errori))
    aree = {a["id"] for a in dati["area"]}
    for prov, area in dati["province"].items():
        if area not in aree:
            errori.append(f"[province] {prov}: area «{area}» sconosciuta")
    assegnate: dict[str, str] = {}
    for a in dati["area"]:
        for nome in a.get("comuni", []):
            if nome not in per_nome:
                errori.append(f"area {a['id']}: comune «{nome}» sconosciuto")
            elif nome in assegnate:
                errori.append(f"comune «{nome}» in due aree: {assegnate[nome]} e {a['id']}")
            else:
                assegnate[nome] = a["id"]
    for m in dati.get("minoranza", []):
        for nome in m.get("comuni", []) + m.get("tracce", []):
            if nome not in per_nome:
                errori.append(f"minoranza {m['id']}: comune «{nome}» sconosciuto")
    for p in dati.get("parlata", []):
        if p.get("comune") not in per_nome:
            errori.append(f"parlata {p.get('nome')}: comune «{p.get('comune')}» sconosciuto")
        if p.get("lato", "destra") not in ("destra", "sinistra", "sopra", "sotto"):
            errori.append(f"parlata {p.get('nome')}: lato «{p.get('lato')}» (vale destra, sinistra, sopra o sotto)")
    if errori:
        raise SystemExit("Errori in contenuti/dialetti.toml:\n  " + "\n  ".join(errori))
    area_di = {c["id"]: assegnate.get(c["nome"], dati["province"][c["prov"]]) for c in comuni}
    return dati, area_di
