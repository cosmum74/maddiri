#!/bin/sh
# Riscarica i dati grezzi usati da strumenti/prepara_dati.py e strumenti/prepara_abitati.py
# (serve solo per rigenerare mappe, comuni e posti di Unni si?).
# Uso, dalla cartella principale del progetto:  sh strumenti/scarica_dati.sh && python3 strumenti/prepara_dati.py
set -e
mkdir -p dati_grezzi
cd dati_grezzi

# Confini comunali ISTAT al 1° gennaio 2025, versione non generalizzata (licenza CC BY 4.0).
# L'archivio pesa circa 100 MB: serve solo lo strato dei comuni.
mkdir -p istat
curl -sSL -o istat/Limiti01012025.zip \
  "https://www.istat.it/storage/cartografia/confini_amministrativi/non_generalizzati/2025/Limiti01012025.zip"
unzip -o -q istat/Limiti01012025.zip "Com01012025/*" -d istat

# Sezioni di censimento della Sicilia (Basi territoriali 2021, CC BY 4.0): centri e nuclei abitati
# con il numero di edifici, per scegliere i posti di Unni si? dove ci sono case, e i nomi delle
# località (frazioni e borgate) da mostrare alla fine di ogni turno. Circa 60 MB.
curl -sSL -o istat/R19_21.zip \
  "https://www.istat.it/storage/cartografia/basi_territoriali/2021/R19_21.zip"
unzip -o -q istat/R19_21.zip "SHP/*" "TAB/LOC_R19_21.csv" -d istat/R19_21

UA="Maddiri/1.0 (sito amatoriale)"
ENDPOINT="https://query.wikidata.org/sparql"

# Dati dei comuni da Wikidata (CC0)
cat > comuni.rq <<'Q'
SELECT ?item ?istat ?coord ?pop ?popdate ?ele ?area ?demonimo ?patronoLabel ?scn ?itLabel WHERE {
  ?item wdt:P635 ?istat . FILTER(STRSTARTS(?istat, "08"))
  ?item wdt:P31 wd:Q747074 .
  OPTIONAL { ?item wdt:P625 ?coord . }
  OPTIONAL { ?item p:P1082 ?st . ?st ps:P1082 ?pop . OPTIONAL { ?st pq:P585 ?popdate . } ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank) }
  OPTIONAL { ?item wdt:P2044 ?ele . }
  OPTIONAL { ?item wdt:P2046 ?area . }
  OPTIONAL { ?item wdt:P1549 ?demonimo . FILTER(LANG(?demonimo) = "it") }
  OPTIONAL { ?item wdt:P417 ?patrono . ?patrono rdfs:label ?patronoLabel . FILTER(LANG(?patronoLabel) = "it") }
  OPTIONAL { ?item rdfs:label ?scn . FILTER(LANG(?scn) = "scn") }
  OPTIONAL { ?item rdfs:label ?itLabel . FILTER(LANG(?itLabel) = "it") }
}
Q
curl -sSL -G -A "$UA" -H "Accept: application/sparql-results+json" "$ENDPOINT" --data-urlencode "query@comuni.rq" -o wikidata.json

# Patroni con il sesso (per scrivere «San», «Santa», «Sant'»)
cat > patroni.rq <<'Q'
SELECT DISTINCT ?patrono ?label ?sesso WHERE {
  ?item wdt:P635 ?istat . FILTER(STRSTARTS(?istat, "08"))
  ?item wdt:P31 wd:Q747074 ; wdt:P417 ?patrono .
  ?patrono rdfs:label ?label . FILTER(LANG(?label) = "it")
  OPTIONAL { ?patrono wdt:P21 ?sesso . }
}
Q
curl -sSL -G -A "$UA" -H "Accept: application/sparql-results+json" "$ENDPOINT" --data-urlencode "query@patroni.rq" -o patroni.json

echo "Dati scaricati in dati_grezzi/"
