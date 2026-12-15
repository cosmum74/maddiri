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
UA = "Maddiri/1.0 (https://maddiri.pages.dev; foto storiche della Sicilia)"
LARGHEZZE = (1280, 960)  # misure standard delle miniature di Wikimedia: le altre vengono rifiutate
LATO_MASSIMO = 1200
QUALITA = 76


def scarica(titolo: str) -> bytes:
    """Miniatura del file in una misura standard. Gli originali non si chiedono: Wikimedia li concede con il
    contagocce, e le miniature standard arrivano anche quando l'originale è più piccolo (le ingrandisce lui).
    Se Wikimedia risponde «troppe richieste» si aspetta quanto chiede, ma almeno mezzo minuto e ogni volta di
    più, e si riprova la stessa misura; si passa a quella più piccola solo se la miniatura non esiste."""
    nome = titolo.split(":", 1)[1].replace(" ", "_")
    h = hashlib.md5(nome.encode("utf-8")).hexdigest()  # Wikimedia organizza i file così
    miniatura = f"https://upload.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{urllib.parse.quote(nome)}"
    if nome.lower().endswith((".tif", ".tiff")):
        indirizzi = [f"{miniatura}/lossy-page1-{l}px-{urllib.parse.quote(nome)}.jpg" for l in LARGHEZZE]
    else:
        indirizzi = [f"{miniatura}/{l}px-{urllib.parse.quote(nome)}" for l in LARGHEZZE]
    for url in indirizzi:
        for tentativo in range(8):
            richiesta = urllib.request.Request(url, headers={"User-Agent": UA})
            try:
                with urllib.request.urlopen(richiesta, timeout=120) as risposta:
                    return risposta.read()
            except urllib.error.HTTPError as errore:
                if errore.code == 404:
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
    immagine = Image.open(io.BytesIO(scarica(foto["file"])))
    immagine = ImageOps.exif_transpose(immagine).convert("RGB")
    if foto.get("ritaglio"):
        sinistra, alto, destra, basso = foto["ritaglio"]
        l, a = immagine.size
        immagine = immagine.crop((round(l * sinistra / 100), round(a * alto / 100),
                                  round(l * (1 - destra / 100)), round(a * (1 - basso / 100))))
    immagine.thumbnail((LATO_MASSIMO, LATO_MASSIMO), Image.LANCZOS)
    immagine.save(destinazione, "JPEG", quality=QUALITA, optimize=True, progressive=True)
    print(f"{foto['id']}: {immagine.size[0]}×{immagine.size[1]}, {destinazione.stat().st_size // 1024} KB")
    time.sleep(8)  # con garbo verso i server di Wikimedia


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
    if mancanti:
        print("Da riprovare:", ", ".join(mancanti))
    attese = {f"{f['id']}.jpg" for f in elenco}
    for vecchia in USCITA.glob("*.jpg"):
        if vecchia.name not in attese:
            vecchia.unlink()
            print("tolta", vecchia.name)


if __name__ == "__main__":
    main()
