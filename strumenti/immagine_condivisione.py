"""Genera con Chrome headless le immagini del sito:
- public/static/condivisione.png  anteprima dei link su WhatsApp e social
- public/static/icone/*.png        icone per chi aggiunge il sito alla schermata Home
Uso: python3 strumenti/immagine_condivisione.py   (con --senza-icone rifà solo l'anteprima dei link)
"""
import json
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
    if "--senza-icone" not in sys.argv:
        icone()


def fotografa(pagina: str, larghezza: int, altezza: int, destinazione: Path) -> None:
    with tempfile.TemporaryDirectory() as cartella:
        html = Path(cartella) / "pagina.html"
        html.write_text(pagina, encoding="utf-8")
        subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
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
