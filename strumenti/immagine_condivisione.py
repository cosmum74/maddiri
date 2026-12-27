"""Genera con Chrome headless le immagini del sito:
- public/static/condivisione.png    anteprima dei link su WhatsApp e social
- public/static/condividi/*.png      la stessa cosa per ogni gioco e per la mappa dei dialetti
- public/static/icone/*.png          icone per chi aggiunge il sito alla schermata Home
Uso: python3 strumenti/immagine_condivisione.py   (con --senza-icone rifà solo le anteprime dei link)
Prima va eseguito genera_sito.py: i disegni dei giochi si prendono dalla pagina iniziale già pronta.
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
STATICO = RADICE / "public" / "static"

DISEGNI = [
    lambda a, b: f'<rect width="40" height="40" fill="{a}"/><path fill="{b}" d="M0 0h12A12 12 0 0 1 0 12zM40 0v12A12 12 0 0 1 28 0zM40 40H28a12 12 0 0 1 12-12zM0 40V28a12 12 0 0 1 12 12zM20 9l11 11-11 11L9 20z"/>',
    lambda a, b: f'<rect width="40" height="40" fill="{a}"/><circle cx="20" cy="20" r="10" fill="{b}"/><path fill="{b}" d="M0 0h10L0 10zM40 0v10L30 0zM40 40H30l10-10zM0 40V30l10 10z"/>',
    lambda a, b: f'<rect width="40" height="40" fill="{a}"/><path fill="{b}" d="M16 0h8v16h16v8H24v16h-8V24H0v-8h16z"/><rect x="17" y="17" width="6" height="6" fill="{a}"/>',
    lambda a, b: f'<rect width="40" height="40" fill="{a}"/><path fill="{b}" d="M20 3l17 17-17 17L3 20z"/><path fill="{a}" d="M20 12l8 8-8 8-8-8z"/>',
]
# blu mare, ocra, verde ramina e terracotta, con il disegno color sabbia
COLORI = ["#16609a", "#f0b22a", "#23996f", "#d4532a"]
AVORIO = "#fbefda"
SCHEMA = [0, 1, 0, 2, 1, 0, 2, 0, 1, 0, 1, 0, 3, 0, 2, 0, 2, 1, 0, 1]


def main():
    sito = (RADICE / "contenuti" / "sito.toml").read_text(encoding="utf-8")
    valori = {r.split("=", 1)[0].strip(): r.split("=", 1)[1].strip().strip('"')
              for r in sito.splitlines() if "=" in r and not r.lstrip().startswith("#")}
    nome, quiz = valori["nome"], valori["quiz_nome"]
    streetview = valori["paisi_nome"]
    quannu = valori["quannu_nome"]
    muttu = valori.get("muttu_nome", "Comu si dicìa 'na vota")
    tessere = "".join(
        f'<svg viewBox="0 0 40 40" width="88" height="88">{DISEGNI[i % 4](COLORI[c], AVORIO)}</svg>'
        for i, c in enumerate(SCHEMA))
    pagina = f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Y; src: url("{(STATICO / 'font/young-serif.woff2').as_uri()}"); }}
@font-face {{ font-family: H; src: url("{(STATICO / 'font/hanken-grotesk.woff2').as_uri()}"); font-weight: 100 900; }}
html, body {{ margin: 0; width: 1200px; height: 630px; background: {AVORIO}; }}
.tela {{ display: grid; grid-template-columns: 1fr 470px; align-items: center; gap: 40px; height: 630px; padding: 0 64px; box-sizing: border-box; }}
h1 {{ font: 400 92px/0.95 Y; white-space: nowrap; color: #16609a; margin: 0 0 18px; letter-spacing: -1px; }}
p {{ margin: 0; color: #2a2420; }}
.motto {{ font: 400 36px/1.25 Y; margin-bottom: 26px; }}
.sotto {{ font: 500 25px/1.4 H; color: #5e5043; }}
.pavimento {{ display: grid; grid-template-columns: repeat(5, 88px); gap: 6px; }}
.pavimento svg {{ display: block; border-radius: 3px; }}
</style></head><body><div class="tela"><div>
<h1>{nome}</h1><p class="motto">Giochi e mappe sul siciliano di tutti i giorni.</p>
<p class="sotto">{quiz}, il quiz che indovina il tuo paese da come parli; {streetview}, cinque posti al giorno con Street View; {quannu}, le foto di una volta; {muttu}, i proverbi.</p>
</div><div class="pavimento">{tessere}</div></div></body></html>"""
    with tempfile.TemporaryDirectory() as cartella:
        html = Path(cartella) / "condivisione.html"
        html.write_text(pagina, encoding="utf-8")
        subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                        "--allow-file-access-from-files", "--window-size=1200,630", "--virtual-time-budget=3000",
                        f"--screenshot={STATICO / 'condivisione.png'}", html.as_uri()],
                       check=True, capture_output=True)
    print("Scritto", STATICO / "condivisione.png")
    per_gioco(valori)
    if "--senza-icone" not in sys.argv:
        icone()


def per_gioco(valori: dict) -> None:
    """Un'immagine per ogni gioco, con lo stesso disegno della pagina iniziale."""
    home = (RADICE / "public" / "index.html").read_text(encoding="utf-8")

    def disegno(classe: str) -> str:
        """La figura di un gioco nella pagina iniziale, senza il link che la avvolge."""
        articolo = re.search(rf'<article class="home-gioco {classe}">(.*?)</article>', home, re.DOTALL).group(1)
        figura = re.search(r'<div class="home-gioco-figura">(.*?)</div>\s*<p class="home-gioco-tema">', articolo, re.DOTALL).group(1)
        return re.sub(r"</?a\b[^>]*>", lambda m: "<span>" if m.group(0)[1] != "/" else "</span>", figura) \
            if classe != "gioco-parri" else figura

    dialetti = re.search(r'<svg class="dl-svg dl-piccola".*?</svg>|<svg[^>]*dl-piccola.*?</svg>', home, re.DOTALL).group(0)
    schede = [
        ("comuparri", "gioco-parri", valori["quiz_nome"], valori["quiz_motto"], "Venti domande e la mappa indovina il tuo paese.", disegno("gioco-parri")),
        ("unnisi", "gioco-unni", valori["paisi_nome"], valori["paisi_motto"], "Cinque posti al giorno in Street View: dove siamo in Sicilia?", disegno("gioco-unni")),
        ("quannu", "gioco-quannu", valori["quannu_nome"], valori["quannu_motto"], "Cinque foto al giorno della Sicilia di una volta: di che anno sono?", disegno("gioco-quannu")),
        ("muttu", "gioco-muttu", valori.get("muttu_nome", "Comu si dicìa 'na vota"), valori.get("muttu_motto", "Iu accuminciu u muttu, tu u finisci"),
         "Cinque proverbi al giorno: come vanno a finire?", disegno("gioco-muttu")),
        ("dialetti", "gioco-dialetti", "La mappa dei dialetti", "Dimmi comu parri e ti dicu di unni si",
         "Palermitano, catanese, messinese e gli altri: dove si parlano e come si riconoscono.", dialetti),
    ]
    cartella = STATICO / "condividi"
    cartella.mkdir(exist_ok=True)
    for nome, classe, titolo, motto, testo, figura in schede:
        figura = figura.replace('loading="lazy"', "")
        grandezza = 74 if len(titolo) < 12 else 60
        fotografa(f"""<!doctype html><html lang="it"><head><meta charset="utf-8"><base href="{(RADICE / 'public').as_uri()}/">
<link rel="stylesheet" href="static/stile.css"><style>
html, body {{ margin: 0; width: 1200px; height: 630px; overflow: hidden; background: {AVORIO}; }}
.tela {{ display: grid; grid-template-columns: 560px 640px; height: 630px; }}
.scritte {{ display: flex; flex-direction: column; justify-content: center; padding: 0 28px 0 64px; }}
.sito {{ margin: 0 0 30px; font: 400 34px/1 "Young Serif"; color: #2a2420; }}
.scritte h1 {{ margin: 0 0 18px; font: 400 {grandezza}px/1.02 "Young Serif"; letter-spacing: -1px; color: #16609a; text-wrap: balance; }}
.motto {{ margin: 0 0 24px; font: 400 31px/1.25 "Young Serif"; color: #5e5043; text-wrap: balance; }}
.testo {{ margin: 0; font: 500 28px/1.4 "Hanken Grotesk"; color: #2a2420; text-wrap: balance; }}
article.home-gioco {{ display: block; margin: 0; padding: 0; border: 0; border-radius: 0; }}
article.home-gioco .home-gioco-figura {{ width: 640px; height: 630px; box-sizing: border-box; margin: 0; padding: 0; aspect-ratio: auto; place-items: center; overflow: hidden; }}
.home-gioco-figura > span {{ display: grid; place-items: center; width: 100%; height: 100%; }}
* {{ animation: none !important; transition: none !important; }}
.home-quiz-domanda {{ width: 370px; zoom: 1.5; }}
.home-quiz-domanda .opzione-parola {{ white-space: nowrap; }}
.home-quiz-domanda .opzioni-due {{ grid-template-columns: 1fr 1fr; }}
.home-gioco-figura .paisi-anteprima, .home-gioco-figura .muttu-anteprima, .gioco-dialetti .home-gioco-figura svg {{ width: 540px; height: auto; max-width: none; }}
.home-pila {{ width: 560px; height: 420px; }}
.home-pila img {{ padding: 9px; }}
.gioco-dialetti .home-gioco-figura {{ background: #f6dfbd; }}
</style></head><body class="pagina-home"><div class="tela"><div class="scritte">
<p class="sito">{valori['nome']}</p><h1 lang="scn">{titolo}</h1><p class="motto" lang="scn">{motto}.</p><p class="testo">{testo}</p>
</div><article class="home-gioco {classe}"><div class="home-gioco-figura">{figura}</div></article></div></body></html>""",
                  1200, 630, cartella / f"{nome}.png")
        print("Scritto", cartella / f"{nome}.png", (cartella / f"{nome}.png").stat().st_size // 1024, "KB")


def fotografa(pagina: str, larghezza: int, altezza: int, destinazione: Path) -> None:
    with tempfile.TemporaryDirectory() as cartella:
        html = Path(cartella) / "pagina.html"
        html.write_text(pagina, encoding="utf-8")
        subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                        "--allow-file-access-from-files", "--virtual-time-budget=3000",
                        f"--window-size={larghezza},{altezza}", f"--screenshot={destinazione}", html.as_uri()],
                       check=True, capture_output=True)


def icone() -> None:
    """La riggiola dell'icona a tutta pagina (senza angoli arrotondati: li arrotonda il telefono)."""
    svg = (STATICO / "icona.svg").read_text(encoding="utf-8").replace(' rx="5"', "")
    cartella = STATICO / "icone"
    cartella.mkdir(exist_ok=True)
    for nome, lato in (("apple-touch-icon.png", 180), ("icona-192.png", 192), ("icona-512.png", 512)):
        pagina = (f'<!doctype html><html><head><style>html,body{{margin:0;background:#16609a}}'
                  f'svg{{display:block;width:{lato}px;height:{lato}px}}</style></head><body>{svg}</body></html>')
        fotografa(pagina, lato, lato, cartella / nome)
        print("Scritto", cartella / nome)


if __name__ == "__main__":
    main()
