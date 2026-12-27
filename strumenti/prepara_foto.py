#!/usr/bin/env python3
"""Scarica da Wikimedia Commons le foto di «Quannu fu?» elencate in contenuti/foto.toml,
le ritaglia se richiesto, le ridimensiona e le salva in public/foto/<id>.jpg.

Uso:  python3 strumenti/prepara_foto.py            (scarica solo le foto che mancano)
      python3 strumenti/prepara_foto.py --forza    (le riscarica tutte)
Serve Pillow:  pip install pillow
"""
import hashlib
import io
import sys
import time
import tomllib
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageOps

RADICE = Path(__file__).resolve().parent.parent
CONTENUTI = RADICE / "contenuti" / "foto.toml"
USCITA = RADICE / "public" / "foto"
UA = "Maddiri/1.0 (https://maddiri.com; foto storiche della Sicilia)"
MINIATURE = "https://thumb.wikimedia.org/wikipedia/commons/thumb"
LARGHEZZE = (1280, 960)  # misure standard delle miniature di Wikimedia: le altre vengono rifiutate
LARGHEZZE_RITAGLIO = (1920, 1280, 960)  # se il ritaglio toglie molto (cornici, margini) si parte da più grande
LATO_MASSIMO = 1200
QUALITA = 76
# le tre foto nella pagina iniziale (vedi pila_di_foto in genera_sito.py): lì sono grandi come un
# francobollo, quindi serve anche una copia piccola in public/foto/mini/
IN_COPERTINA = ("trezza1930", "spada1965", "vulcano1888")
LATO_MINI = 520


def scarica(titolo: str, larghezze: tuple[int, ...] = LARGHEZZE) -> bytes:
    """Miniatura del file in una misura standard. Gli originali non si chiedono: Wikimedia li concede con il
    contagocce, e le miniature standard arrivano anche quando l'originale è più piccolo (le ingrandisce lui).
    Se Wikimedia risponde «troppe richieste» si aspetta quanto chiede, ma almeno mezzo minuto e ogni volta di
    più, e si riprova la stessa misura; si passa a quella più piccola solo se la miniatura non esiste."""
    nome = titolo.split(":", 1)[1].replace(" ", "_")
    h = hashlib.md5(nome.encode("utf-8")).hexdigest()  # Wikimedia organizza i file così
    miniatura = f"{MINIATURE}/{h[0]}/{h[:2]}/{urllib.parse.quote(nome)}"
    if nome.lower().endswith((".tif", ".tiff")):
        indirizzi = [f"{miniatura}/lossy-page1-{l}px-{urllib.parse.quote(nome)}.jpg" for l in larghezze]
    else:
        indirizzi = [f"{miniatura}/{l}px-{urllib.parse.quote(nome)}" for l in larghezze]
    for url in indirizzi:
        for tentativo in range(8):
            richiesta = urllib.request.Request(url, headers={"User-Agent": UA})
            try:
                with urllib.request.urlopen(richiesta, timeout=120) as risposta:
                    return risposta.read()
            except urllib.error.HTTPError as errore:
                if errore.code in (400, 404):
                    break  # miniatura che non esiste: si passa alla prossima misura
                if errore.code not in (429, 503):
                    raise
                attesa = max(int(errore.headers.get("retry-after") or 0), 30) + 15 * tentativo
                print(f"  (Wikimedia chiede di rallentare: aspetto {attesa} secondi)", flush=True)
                time.sleep(attesa)
    raise RuntimeError("Wikimedia non ha dato la foto")


def prepara(foto: dict, forza: bool) -> None:
    destinazione = USCITA / f"{foto['id']}.jpg"
    if destinazione.exists() and not forza:
        return
    Image.MAX_IMAGE_PIXELS = 200_000_000  # alcune scansioni originali sono molto grandi
    sinistra, alto, destra, basso = foto.get("ritaglio", (0, 0, 0, 0))
    immagine = Image.open(io.BytesIO(scarica(foto["file"], LARGHEZZE_RITAGLIO if sinistra + destra > 15 else LARGHEZZE)))
    immagine = ImageOps.exif_transpose(immagine).convert("RGB")
    if foto.get("ritaglio"):
        l, a = immagine.size
        immagine = immagine.crop((round(l * sinistra / 100), round(a * alto / 100),
                                  round(l * (1 - destra / 100)), round(a * (1 - basso / 100))))
    immagine.thumbnail((LATO_MASSIMO, LATO_MASSIMO), Image.LANCZOS)
    immagine.save(destinazione, "JPEG", quality=QUALITA, optimize=True, progressive=True)
    print(f"{foto['id']}: {immagine.size[0]}×{immagine.size[1]}, {destinazione.stat().st_size // 1024} KB")
    time.sleep(4)  # con garbo verso i server di Wikimedia


def miniature() -> None:
    (USCITA / "mini").mkdir(exist_ok=True)
    for nome in IN_COPERTINA:
        if (USCITA / f"{nome}.jpg").exists():
            immagine = Image.open(USCITA / f"{nome}.jpg")
            immagine.thumbnail((LATO_MINI, LATO_MINI), Image.LANCZOS)
            immagine.save(USCITA / "mini" / f"{nome}.jpg", "JPEG", quality=74, optimize=True, progressive=True)


def main() -> None:
    forza = "--forza" in sys.argv
    USCITA.mkdir(parents=True, exist_ok=True)
    elenco = tomllib.loads(CONTENUTI.read_text(encoding="utf-8"))["foto"]
    mancanti = []
    for foto in elenco:
        try:
            prepara(foto, forza)
        except Exception as errore:  # una foto non scaricabile non deve fermare le altre
            mancanti.append(foto["id"])
            print(f"{foto['id']}: non scaricata ({errore}); riprova più tardi")
    miniature()
    if mancanti:
        print("Da riprovare:", ", ".join(mancanti))
    attese = {f"{f['id']}.jpg" for f in elenco}
    for vecchia in USCITA.glob("*.jpg"):
        if vecchia.name not in attese:
            vecchia.unlink()
            print("tolta", vecchia.name)


if __name__ == "__main__":
    main()
