// Unni si? (nel codice «paisi», il vecchio nome), il gioco del giorno con Street View: la parte che gira
// sul server (Cloudflare Pages Functions).
//
// Il server sceglie i posti, tiene il tempo e calcola i punti, così il punteggio vale per tutti allo
// stesso modo. I posti vengono dall'API dei metadati di Street View, che è gratuita: per ogni posto
// si sceglie un comune a caso, un punto dove ci sono case (dai dati Istat sui centri abitati, vedi
// lib/paisi-abitati.js) e il panorama di Google più vicino a quel punto.
//
// Variabili d'ambiente (impostazioni del progetto su Cloudflare):
//   GOOGLE_CHIAVE_SERVER  chiave di Google limitata alla «Street View Static API» (segreta)
//   SEGRETO_PAISI         frase segreta qualunque: rende imprevedibili i posti dei giorni futuri
//   GOOGLE_METADATI_URL   solo per le prove in locale: un finto servizio dei metadati

import { COMUNI, CONFINI, IMPOSTAZIONI, PROIEZIONE } from "./paisi-dati.js";
import { ABITATI } from "./paisi-abitati.js";
import {
  anelli, casuale, dentro, dentroLimiti, distanzaDalBordo, km, proiettore, punteggio, riquadro,
} from "../public/static/js/geo.js";

const {
  turni: TURNI, secondi: SECONDI, lancio: LANCIO, partite_al_giorno: PARTITE_AL_GIORNO = 0, partite_al_mese: PARTITE_AL_MESE = 0,
} = IMPOSTAZIONI;
// Le partite libere si fermano prima, così resta posto per la partita del giorno
const QUOTA_LIBERE = 0.7;
// Quando un giorno si gioca tantissimo, per ognuno dei giorni che mancano a fine mese restano almeno queste
const RISERVA_AL_GIORNO = 100;
const MARGINE_MS = 10_000; // tolleranza per il caricamento delle immagini e per la rete
const DISTANZA_MINIMA_KM = 20; // tra due posti della stessa partita
const CANDIDATI_PER_GIRO = 10;
const GIRI_MASSIMI = 4; // al massimo 40 richieste a Google per preparare un giorno
const GIORNI_CONSERVATI = 30; // poi partite e posti si cancellano (regole di Google sulle coordinate)
const URL_METADATI = "https://maps.googleapis.com/maps/api/streetview/metadata";
const DIMENSIONE_MASSIMA = 2048;

// Dove cadono i posti. Quasi sempre in un paese o in una città; su cento posti, circa QUOTA_FRAZIONI
// in una frazione o in una borgata (i «nuclei abitati» dell'Istat). Mai in piena campagna, dove
// capire il posto è quasi impossibile. Per avere solo paesi e città, metti 0.
const QUOTA_FRAZIONI = 0.1;
const SPOSTAMENTO_M = 60; // ogni punto si sposta un po' a caso: lo stesso punto non dà sempre la stessa foto
// Niente posti a meno di tanti metri da un altro comune: i confini del gioco sono arrotondati (circa
// 100 metri) e lì non si saprebbe da che parte del confine si è. Così il comune mostrato è sempre giusto.
const LONTANO_DAL_CONFINE_M = 150;
// metri entro cui cercare il panorama: nei primi due giri e poi negli ultimi due
const RAGGI = { centro: [100, 200], nucleo: [200, 400], comune: [1000, 2500] };
// cambia quando cambia il modo di scegliere i posti: i giorni preparati prima e non ancora giocati
// da nessuno si rifanno con il metodo nuovo
const VERSIONE_POSTI = 3;

// ------------------------------------------------------------------ risposte ed errori

class Errore extends Error {
  constructor(messaggio, stato = 400, codice = undefined) {
    super(messaggio);
    this.stato = stato;
    this.codice = codice;
  }
}

function json(dati, stato = 200, cache = "no-store") {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" },
  });
}

// limiti per indirizzo IP, solo in memoria e per pochi minuti (mai salvati)
const FINESTRA_MS = 10 * 60 * 1000;
// larghi apposta: con la rete del telefono, o a scuola, molte persone hanno lo stesso indirizzo
const LIMITI_AZIONI = { partita: 60, turno: 600, tentativo: 600, classifica: 60 };
const recenti = new Map();

function limita(request, azione) {
  const indirizzo = request.headers.get("cf-connecting-ip") || "sconosciuto";
  const chiave = `${azione}|${indirizzo}`;
  const adesso = Date.now();
  const lista = (recenti.get(chiave) || []).filter((t) => adesso - t < FINESTRA_MS);
  const troppe = lista.length >= (LIMITI_AZIONI[azione] || 60);
  if (!troppe) lista.push(adesso); // oltre il limite l'elenco non cresce più
  recenti.set(chiave, lista);
  if (recenti.size > 20000) {
    for (const [k, v] of recenti) if (adesso - v[v.length - 1] > FINESTRA_MS) recenti.delete(k);
  }
  if (troppe) throw new Errore("Troppe richieste in poco tempo: riprova tra qualche minuto.", 429);
}

function controllaOrigine(request) {
  const origine = request.headers.get("origin");
  if (origine && origine !== new URL(request.url).origin) throw new Errore("Origine non ammessa.", 403);
}

async function leggiCorpo(request) {
  if (Number(request.headers.get("content-length") || 0) > DIMENSIONE_MASSIMA) throw new Errore("Richiesta troppo grande.", 413);
  const testo = await request.text();
  if (testo.length > DIMENSIONE_MASSIMA) throw new Errore("Richiesta troppo grande.", 413);
  try {
    const corpo = JSON.parse(testo || "{}");
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) throw new Error();
    return corpo;
  } catch {
    throw new Errore("Richiesta non valida.");
  }
}

// ------------------------------------------------------------------ date

export function oggiRoma(data = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(data);
}

function spostaGiorno(giorno, giorni) {
  const [a, m, g] = giorno.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g + giorni)).toISOString().slice(0, 10);
}

/**
 * La data di oggi per Google ('AAAA-MM-GG'): le quote e i conti di Google Maps cambiano giorno e mese a
 * mezzanotte in California, verso le 9 del mattino in Italia.
 */
export function giornoGoogle(adesso = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(adesso);
}

/**
 * Quante partite si possono cominciare oggi, contando i caricamenti di Street View (quelli che Google
 * fa pagare oltre i 5.000 al mese). Due limiti insieme: quello del giorno (paisi_partite_al_giorno) e
 * quello del mese (paisi_partite_al_mese). In un giorno di folla se ne possono usare tante, ma ne restano
 * sempre almeno RISERVA_AL_GIORNO per ognuno dei giorni che mancano a fine mese. 0 = nessun limite.
 */
export function limiteDiOggi(giorno, usatePrima, alGiorno = PARTITE_AL_GIORNO, alMese = PARTITE_AL_MESE) {
  const massimo = alGiorno || Infinity;
  if (!alMese) return massimo;
  const [a, m, g] = giorno.split("-").map(Number);
  const giorniRimasti = new Date(Date.UTC(a, m, 0)).getUTCDate() - g;
  return Math.max(0, Math.min(massimo, alMese - usatePrima - Math.min(massimo, RISERVA_AL_GIORNO) * giorniRimasti));
}

/** Ferma le partite nuove quando i caricamenti di Street View di oggi sono arrivati al limite. */
async function controllaLimite(db, modo) {
  if (!PARTITE_AL_GIORNO && !PARTITE_AL_MESE) return;
  const giorno = giornoGoogle();
  const { results } = await db
    .prepare("SELECT giorno, n FROM paisi_carichi WHERE giorno BETWEEN ?1 AND ?2")
    .bind(`${giorno.slice(0, 7)}-01`, giorno)
    .all();
  let oggi = 0;
  let prima = 0;
  for (const r of results) {
    if (r.giorno === giorno) oggi = r.n;
    else prima += r.n;
  }
  const limite = limiteDiOggi(giorno, prima);
  if (oggi >= limite) {
    throw new Errore("Per ora le partite sono finite: si ricomincia verso le 9 del mattino. Intanto puoi giocare agli altri giochi del sito.", 429, "pieno");
  }
  if (modo === "libera" && oggi >= Math.floor(limite * QUOTA_LIBERE)) {
    throw new Errore("Per ora le partite libere sono finite: si ricomincia verso le 9 del mattino. La partita del giorno invece si può ancora giocare.", 429, "pieno-libere");
  }
}

/** Segna un caricamento di Street View: una pagina che apre il gioco, non ogni partita. */
const contaCarico = (db) => db
  .prepare("INSERT INTO paisi_carichi (giorno, n) VALUES (?1, 1) ON CONFLICT(giorno) DO UPDATE SET n = n + 1")
  .bind(giornoGoogle());

function numeroDelGiorno(giorno) {
  const [a1, m1, g1] = LANCIO.split("-").map(Number);
  const [a2, m2, g2] = giorno.split("-").map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, g2) - Date.UTC(a1, m1 - 1, g1)) / 86400000) + 1;
}

// ------------------------------------------------------------------ database

// Una riga sola se la tabella è vuota, altrimenti nessuna: messa per prima in un CROSS JOIN evita di leggere
// tutto il resto quando non c'è niente da riempire. (Con «WHERE NOT EXISTS» SQLite legge lo stesso ogni riga,
// e queste istruzioni girano a ogni avvio della funzione.)
const SE_VUOTA = (tabella) => `(SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM ${tabella}))`;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS paisi_luoghi (
    giorno TEXT NOT NULL, n INTEGER NOT NULL, pano TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
    direzione INTEGER NOT NULL, comune TEXT NOT NULL, localita TEXT, PRIMARY KEY (giorno, n))`,
  `CREATE TABLE IF NOT EXISTS paisi_partite (
    id TEXT PRIMARY KEY, giorno TEXT NOT NULL, modo TEXT NOT NULL, creata INTEGER NOT NULL, giocatore TEXT,
    turno INTEGER NOT NULL DEFAULT 1, turno_dal INTEGER, punti INTEGER NOT NULL DEFAULT 0,
    finita INTEGER NOT NULL DEFAULT 0, luoghi TEXT NOT NULL DEFAULT '[]')`,
  `CREATE INDEX IF NOT EXISTS paisi_partite_giorno ON paisi_partite (giorno, modo, giocatore)`,
  `CREATE INDEX IF NOT EXISTS paisi_partite_creata ON paisi_partite (creata)`,
  `CREATE TABLE IF NOT EXISTS paisi_tentativi (
    partita TEXT NOT NULL, turno INTEGER NOT NULL, lat REAL, lng REAL, km REAL, punti INTEGER NOT NULL,
    ms INTEGER NOT NULL, PRIMARY KEY (partita, turno))`,
  `CREATE TABLE IF NOT EXISTS paisi_giocatori (
    chiave_nome TEXT PRIMARY KEY, nome TEXT NOT NULL, impronta TEXT NOT NULL, creato TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS paisi_classifica (
    giorno TEXT NOT NULL, chiave_nome TEXT NOT NULL, nome TEXT NOT NULL, punti INTEGER NOT NULL,
    km REAL NOT NULL, ms INTEGER NOT NULL, partita TEXT NOT NULL, PRIMARY KEY (giorno, chiave_nome))`,
  `CREATE INDEX IF NOT EXISTS paisi_classifica_ordine ON paisi_classifica (giorno, punti DESC, ms)`,
  `CREATE INDEX IF NOT EXISTS paisi_classifica_nome ON paisi_classifica (chiave_nome, giorno, punti)`,
  `DROP INDEX IF EXISTS paisi_classifica_settimana`, // serviva alla vecchia classifica degli ultimi sette giorni
  // le classifiche del mese (somma dei punti di ogni giorno) e di sempre (la partita migliore di ognuno), già
  // pronte: ricavarle ogni volta da paisi_classifica farebbe rileggere tutte le partite del mese o di sempre
  `CREATE TABLE IF NOT EXISTS paisi_mesi (
    mese TEXT NOT NULL, chiave_nome TEXT NOT NULL, nome TEXT NOT NULL, punti INTEGER NOT NULL,
    giorni INTEGER NOT NULL, PRIMARY KEY (mese, chiave_nome))`,
  `CREATE INDEX IF NOT EXISTS paisi_mesi_ordine ON paisi_mesi (mese, punti DESC, giorni, nome)`,
  `CREATE TABLE IF NOT EXISTS paisi_record (
    chiave_nome TEXT PRIMARY KEY, nome TEXT NOT NULL, punti INTEGER NOT NULL, ms INTEGER NOT NULL, giorno TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS paisi_record_ordine ON paisi_record (punti DESC, ms, nome, giorno)`,
  // la prima volta si riempiono con le partite già in classifica
  `INSERT INTO paisi_mesi (mese, chiave_nome, nome, punti, giorni)
    SELECT substr(giorno, 1, 7), chiave_nome, MAX(nome), SUM(punti), COUNT(*)
    FROM ${SE_VUOTA("paisi_mesi")} CROSS JOIN paisi_classifica GROUP BY 1, 2`,
  `INSERT INTO paisi_record (chiave_nome, nome, punti, ms, giorno)
    SELECT chiave_nome, nome, punti, ms, giorno FROM (
      SELECT c.*, ROW_NUMBER() OVER (PARTITION BY chiave_nome ORDER BY punti DESC, ms, giorno) AS ordine
      FROM ${SE_VUOTA("paisi_record")} CROSS JOIN paisi_classifica c)
    WHERE ordine = 1`,
  // con quale metodo sono stati scelti i posti di ogni giorno (senza riga: il primo metodo)
  `CREATE TABLE IF NOT EXISTS paisi_giorni (giorno TEXT PRIMARY KEY, versione INTEGER NOT NULL)`,
  // caricamenti di Street View, per giorno di Google (vedi limiteDiOggi)
  `CREATE TABLE IF NOT EXISTS paisi_carichi (giorno TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  // partite finite di ogni giorno, già contate: contarle ogni volta leggerebbe tutte le partite, e il
  // piano gratuito di Cloudflare ha un limite di righe lette al giorno
  `CREATE TABLE IF NOT EXISTS paisi_totali (
    giorno TEXT PRIMARY KEY, partite INTEGER NOT NULL, somma INTEGER NOT NULL, libere INTEGER NOT NULL)`,
  `INSERT INTO paisi_totali (giorno, partite, somma, libere)
    SELECT giorno, SUM(modo = 'giorno'), SUM(CASE WHEN modo = 'giorno' THEN punti ELSE 0 END), SUM(modo = 'libera')
    FROM ${SE_VUOTA("paisi_totali")} CROSS JOIN paisi_partite WHERE finita = 1 GROUP BY giorno`,
];

let tabellePronte = null;

/** Le colonne aggiunte dopo: nelle tabelle create prima si aggiungono una volta sola. */
async function aggiungiColonne(db) {
  try {
    const { results } = await db.prepare("PRAGMA table_info(paisi_luoghi)").all();
    if (results.some((c) => c.name === "localita")) return;
  } catch {
    // se l'elenco delle colonne non si può leggere, si prova ad aggiungerla comunque
  }
  try {
    await db.prepare("ALTER TABLE paisi_luoghi ADD COLUMN localita TEXT").run();
  } catch (errore) {
    // un'altra copia della funzione può averla appena aggiunta
    if (!/duplicate column/i.test(String(errore?.message))) throw errore;
  }
}

export function preparaTabelle(db) {
  if (!tabellePronte) {
    tabellePronte = db.batch(SCHEMA.map((sql) => db.prepare(sql)))
      .then(() => aggiungiColonne(db))
      .catch((errore) => {
        tabellePronte = null;
        throw errore;
      });
  }
  return tabellePronte;
}

let ultimaPulizia = 0;

/** Cancella partite, tentativi e posti più vecchi di 30 giorni (le classifiche restano). */
async function pulisci(db) {
  const limiteMs = Date.now() - GIORNI_CONSERVATI * 86400000;
  const limiteGiorno = spostaGiorno(oggiRoma(), -GIORNI_CONSERVATI);
  await db.batch([
    db.prepare("DELETE FROM paisi_tentativi WHERE partita IN (SELECT id FROM paisi_partite WHERE creata < ?1)").bind(limiteMs),
    db.prepare("DELETE FROM paisi_partite WHERE creata < ?1").bind(limiteMs),
    db.prepare("DELETE FROM paisi_luoghi WHERE giorno < ?1").bind(limiteGiorno),
    db.prepare("DELETE FROM paisi_giorni WHERE giorno < ?1").bind(limiteGiorno),
  ]);
}

/** La partita che finisce con questo turno entra nei totali del suo giorno. Va nello stesso batch che la
 * chiude, prima della chiusura: così si conta una volta sola, anche se la risposta arriva due volte. */
const contaPartitaFinita = (db, id, turno, punti) => db
  .prepare(`INSERT INTO paisi_totali (giorno, partite, somma, libere)
            SELECT giorno, modo = 'giorno', CASE WHEN modo = 'giorno' THEN punti + ?3 ELSE 0 END, modo = 'libera'
            FROM paisi_partite WHERE id = ?1 AND turno = ?2 AND finita = 0
            ON CONFLICT(giorno) DO UPDATE SET partite = partite + excluded.partite, somma = somma + excluded.somma,
              libere = libere + excluded.libere`)
  .bind(id, turno, punti);

/** Le partite finite negli ultimi 30 giorni, per la pagina dei numeri. */
export async function partiteUltimoMese(db) {
  await preparaTabelle(db);
  const r = await db
    .prepare("SELECT COALESCE(SUM(partite + libere), 0) AS n FROM paisi_totali WHERE giorno > ?1")
    .bind(spostaGiorno(oggiRoma(), -30))
    .first();
  return Number(r?.n || 0);
}

// ------------------------------------------------------------------ comuni e confini

// I confini si preparano una volta sola, quando Cloudflare avvia la funzione: così il lavoro (una
// decina di millisecondi) non pesa sul tempo di calcolo delle singole richieste.
const GEOMETRIE = (() => {
  const p = proiettore(PROIEZIONE);
  const lista = COMUNI.map(([id, nome, prov]) => {
    const a = anelli(CONFINI[id]);
    return { id, nome, prov, anelli: a, bb: riquadro(a), pelagie: id === PROIEZIONE.pelagie };
  });
  return { p, lista };
})();

const geo = () => GEOMETRIE;

/** Il comune in cui cade il punto (anche se è a pochi metri dalla costa semplificata), oppure null. */
export function comuneDi(lat, lng) {
  const { p, lista } = geo();
  const [x, yVero] = p.versoMappa(lat, lng);
  let vicino = null;
  let distanza = 4; // unità di mappa, circa 450 metri
  for (const c of lista) {
    const y = c.pelagie ? yVero - p.spostamento : yVero;
    const [x0, y0, x1, y1] = c.bb;
    if (x < x0 - 5 || x > x1 + 5 || y < y0 - 5 || y > y1 + 5) continue;
    if (dentro(c.anelli, x, y)) return c;
    const d = distanzaDalBordo(c.anelli, x, y);
    if (d < distanza) {
      distanza = d;
      vicino = c;
    }
  }
  return vicino;
}

/** Un punto a caso dentro il comune (stessa sequenza a parità di generatore). */
function puntoNelComune(c, rnd) {
  const { p } = geo();
  const [x0, y0, x1, y1] = c.bb;
  for (let i = 0; i < 40; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = y0 + rnd() * (y1 - y0);
    if (dentro(c.anelli, x, y)) {
      const [lat, lng] = p.daMappa(x, c.pelagie ? y + p.spostamento : y);
      return { lat, lng };
    }
  }
  const [lat, lng] = p.daMappa((x0 + x1) / 2, (y0 + y1) / 2 + (c.pelagie ? p.spostamento : 0));
  return { lat, lng };
}

/**
 * Un punto da cui cercare il panorama: un comune a caso e, dentro, uno dei punti dove ci sono case
 * (spostato di qualche decina di metri). Se del comune non ci sono dati, tutto il territorio.
 */
function candidato(rnd) {
  const { lista } = geo();
  const c = lista[Math.floor(rnd() * lista.length)];
  const direzione = Math.floor(rnd() * 360);
  const abitati = ABITATI[c.id];
  if (!abitati?.c.length) return { ...puntoNelComune(c, rnd), direzione, tipo: "comune", comune: c.id, localita: null };
  const nucleo = abitati.n.length > 0 && rnd() < QUOTA_FRAZIONI;
  const punti = nucleo ? abitati.n : abitati.c;
  const i = 2 * Math.floor(rnd() * (punti.length / 2));
  const angolo = rnd() * 2 * Math.PI;
  const metri = Math.sqrt(rnd()) * SPOSTAMENTO_M;
  const lat = punti[i] / 1e5 + (metri * Math.cos(angolo)) / 111_320;
  const lng = punti[i + 1] / 1e5 + (metri * Math.sin(angolo)) / (111_320 * Math.cos((lat * Math.PI) / 180));
  // la frazione o la borgata del punto (niente nome se è il paese principale del comune)
  const k = (nucleo ? abitati.ln : abitati.lc)?.[i / 2] || 0;
  return { lat, lng, direzione, tipo: nucleo ? "nucleo" : "centro", comune: c.id, localita: k ? abitati.l[k - 1] : null };
}

/** Il posto da salvare: il panorama, il suo comune e, se è quello del punto di partenza, la località. */
function posto(panorama, comune, punto) {
  return { ...panorama, comune: comune.id, direzione: punto.direzione, localita: punto.comune === comune.id ? punto.localita : null };
}

/** Il raggio di ricerca del panorama per il giro (0, 1, 2…) e il tipo di punto. */
const raggioPer = (punto, giro) => RAGGI[punto.tipo][giro < 2 ? 0 : 1];

// ------------------------------------------------------------------ Google Street View

/** Il panorama di Google più vicino al punto, oppure null se lì intorno non ce n'è. */
async function cercaPanorama(env, punto, raggio) {
  if (!env.GOOGLE_CHIAVE_SERVER) {
    throw new Errore("Il gioco non è ancora pronto: sul server manca la chiave di Google.", 503, "senza-chiave");
  }
  const url = new URL(env.GOOGLE_METADATI_URL || URL_METADATI);
  url.searchParams.set("location", `${punto.lat.toFixed(6)},${punto.lng.toFixed(6)}`);
  url.searchParams.set("radius", String(raggio));
  url.searchParams.set("source", "outdoor");
  url.searchParams.set("key", env.GOOGLE_CHIAVE_SERVER);
  let dati;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    dati = await r.json();
  } catch {
    return null; // rete lenta o risposta strana: si prova un altro punto
  }
  if (dati.status === "OK" && dati.pano_id && dati.location && /google/i.test(dati.copyright || "")) {
    return { pano: String(dati.pano_id), lat: Number(dati.location.lat), lng: Number(dati.location.lng) };
  }
  if (["REQUEST_DENIED", "OVER_QUERY_LIMIT", "INVALID_REQUEST"].includes(dati.status)) {
    console.error("Street View metadati:", dati.status, dati.error_message || "");
    throw new Errore("Google non risponde alle richieste del gioco: riprova più tardi.", 503, `google-${dati.status}`);
  }
  return null; // ZERO_RESULTS, foto di privati, errori passeggeri
}

/** Vero se a LONTANO_DAL_CONFINE_M metri dal punto, in qualche direzione, comincia un altro comune. */
export function vicinoAUnConfine(lat, lng, id) {
  const gradiLat = LONTANO_DAL_CONFINE_M / 111_320;
  const gradiLng = LONTANO_DAL_CONFINE_M / (111_320 * Math.cos((lat * Math.PI) / 180));
  for (let k = 0; k < 8; k++) {
    const angolo = (k * Math.PI) / 4;
    const c = comuneDi(lat + gradiLat * Math.cos(angolo), lng + gradiLng * Math.sin(angolo));
    if (c && c.id !== id) return true; // il mare (null) non conta
  }
  return false;
}

/** Il comune del panorama, se è in Sicilia, lontano dai confini e abbastanza lontano dagli altri posti scelti. */
function comuneValido(panorama, scelti) {
  const c = comuneDi(panorama.lat, panorama.lng);
  if (!c) return null;
  if (scelti.some((s) => s.comune === c.id || s.pano === panorama.pano || km(s, panorama) < DISTANZA_MINIMA_KM)) return null;
  if (vicinoAUnConfine(panorama.lat, panorama.lng, c.id)) return null;
  return c;
}

async function seme(env, giorno) {
  const codifica = new TextEncoder();
  const chiave = await crypto.subtle.importKey(
    "raw", codifica.encode(env.SEGRETO_PAISI || "maddiri: cambia questa frase"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", chiave, codifica.encode(`paisi:${giorno}`)));
  return ((firma[0] << 24) | (firma[1] << 16) | (firma[2] << 8) | firma[3]) >>> 0;
}

/** I posti di un giorno: stessa sequenza di candidati per tutti (dipende solo dal giorno e dal segreto). */
async function generaGiorno(env, giorno) {
  const rnd = casuale(await seme(env, giorno));
  const scelti = [];
  for (let giro = 0; giro < GIRI_MASSIMI && scelti.length < TURNI; giro++) {
    const candidati = Array.from({ length: CANDIDATI_PER_GIRO }, () => candidato(rnd));
    const trovati = await Promise.all(candidati.map((c) => cercaPanorama(env, c, raggioPer(c, giro))));
    for (let i = 0; i < candidati.length && scelti.length < TURNI; i++) {
      const t = trovati[i];
      const c = t && comuneValido(t, scelti);
      if (c) scelti.push(posto(t, c, candidati[i]));
    }
  }
  if (scelti.length < TURNI) throw new Errore("Oggi non trovo abbastanza posti con Street View: riprova tra poco.", 503, "pochi-posti");
  return scelti;
}

const memoriaGiorni = new Map();
const giorniInCorso = new Map();

async function leggiGiorno(db, giorno) {
  const { results } = await db
    .prepare("SELECT n, pano, lat, lng, direzione, comune, localita FROM paisi_luoghi WHERE giorno = ?1 ORDER BY n")
    .bind(giorno)
    .all();
  return results;
}

/**
 * Posti preparati con un metodo vecchio e mai visti da nessuno (nessuna partita del giorno è
 * cominciata): si cancellano, così si rifanno con il metodo nuovo. Se qualcuno ha già giocato,
 * restano quelli: i posti del giorno devono essere uguali per tutti.
 */
async function scartaPostiVecchi(db, giorno) {
  const [versione, cominciata] = await db.batch([
    db.prepare("SELECT versione FROM paisi_giorni WHERE giorno = ?1").bind(giorno),
    db.prepare("SELECT 1 AS si FROM paisi_partite WHERE giorno = ?1 AND modo = 'giorno' AND (turno_dal IS NOT NULL OR turno > 1) LIMIT 1").bind(giorno),
  ]);
  if ((versione.results[0]?.versione ?? 1) >= VERSIONE_POSTI || cominciata.results.length) return false;
  await db
    .prepare("DELETE FROM paisi_luoghi WHERE giorno = ?1 AND NOT EXISTS (SELECT 1 FROM paisi_giorni WHERE giorno = ?1 AND versione >= ?2)")
    .bind(giorno, VERSIONE_POSTI)
    .run();
  return true;
}

async function luoghiDelGiorno(env, giorno) {
  if (memoriaGiorni.has(giorno)) return memoriaGiorni.get(giorno);
  if (!giorniInCorso.has(giorno)) {
    const lavoro = (async () => {
      let righe = await leggiGiorno(env.DB, giorno);
      if (righe.length && (await scartaPostiVecchi(env.DB, giorno))) righe = await leggiGiorno(env.DB, giorno);
      if (righe.length < TURNI) {
        const nuovi = await generaGiorno(env, giorno);
        await env.DB.batch([
          ...nuovi.map((l, i) => env.DB
            .prepare("INSERT OR IGNORE INTO paisi_luoghi (giorno, n, pano, lat, lng, direzione, comune, localita) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
            .bind(giorno, i + 1, l.pano, l.lat, l.lng, l.direzione, l.comune, l.localita ?? null)),
          env.DB.prepare("INSERT OR REPLACE INTO paisi_giorni (giorno, versione) VALUES (?1, ?2)").bind(giorno, VERSIONE_POSTI),
        ]);
        righe = await leggiGiorno(env.DB, giorno);
      }
      memoriaGiorni.set(giorno, righe);
      if (memoriaGiorni.size > 4) memoriaGiorni.delete(memoriaGiorni.keys().next().value);
      return righe;
    })().finally(() => giorniInCorso.delete(giorno));
    giorniInCorso.set(giorno, lavoro);
  }
  return giorniInCorso.get(giorno);
}

/** Un posto a caso per le partite libere, lontano da quelli già usciti nella partita. */
async function luogoLibero(env, gia) {
  for (let giro = 0; giro < 3; giro++) {
    const candidati = Array.from({ length: 8 }, () => candidato(Math.random));
    const trovati = await Promise.all(candidati.map((c) => cercaPanorama(env, c, raggioPer(c, 2 * giro))));
    for (let i = 0; i < candidati.length; i++) {
      const t = trovati[i];
      const c = t && comuneValido(t, gia);
      if (c) return posto(t, c, candidati[i]);
    }
  }
  throw new Errore("Non trovo un posto con Street View: riprova.", 503, "pochi-posti");
}

// ------------------------------------------------------------------ partite

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function leggiPartita(db, id) {
  if (typeof id !== "string" || !ID.test(id)) throw new Errore("Partita sconosciuta.", 404);
  const p = await db.prepare("SELECT * FROM paisi_partite WHERE id = ?1").bind(id).first();
  if (!p) throw new Errore("Partita sconosciuta: forse è di più di 30 giorni fa.", 404, "partita-sconosciuta");
  return p;
}

async function luoghiPartita(env, partita) {
  return partita.modo === "giorno" ? luoghiDelGiorno(env, partita.giorno) : JSON.parse(partita.luoghi || "[]");
}

const tempoScaduto = (partita, adesso = Date.now()) => adesso - partita.turno_dal > SECONDI * 1000 + MARGINE_MS;

/** Quello che il browser deve sapere della partita: mai i posti dei turni che non ha ancora giocato. */
async function stato(env, partita, extra = {}) {
  const { results: tentativi } = await env.DB
    .prepare("SELECT turno, lat, lng, km, punti, ms FROM paisi_tentativi WHERE partita = ?1 ORDER BY turno")
    .bind(partita.id)
    .all();
  const inCorso = !partita.finita && partita.turno_dal;
  const luoghi = tentativi.length || inCorso ? await luoghiPartita(env, partita) : [];
  const vero = (n) => {
    const l = luoghi[n - 1];
    return l ? { lat: l.lat, lng: l.lng, comune: l.comune, localita: l.localita ?? null } : null;
  };
  let corrente = null;
  if (inCorso) {
    const l = luoghi[partita.turno - 1];
    const passato = Date.now() - partita.turno_dal;
    corrente = tempoScaduto(partita)
      ? { turno: partita.turno, scaduto: true }
      : { turno: partita.turno, pano: l.pano, direzione: l.direzione, restanoMs: Math.max(0, SECONDI * 1000 - passato) };
  }
  const numero = partita.modo === "giorno" ? numeroDelGiorno(partita.giorno) : null;
  return {
    ok: true,
    id: partita.id,
    modo: partita.modo,
    giorno: partita.giorno,
    numero,
    prova: numero !== null && numero < 1,
    turni: TURNI,
    secondi: SECONDI,
    turno: Math.min(partita.turno, TURNI),
    finita: Boolean(partita.finita),
    punti: partita.punti,
    tentativi: tentativi.map((t) => ({ ...t, vero: vero(t.turno) })),
    corrente,
    inClassifica: Boolean(partita.giocatore),
    ...extra,
  };
}

async function creaPartita(env, corpo, waitUntil) {
  if (!env.GOOGLE_CHIAVE_SERVER) {
    throw new Errore("Il gioco non è ancora pronto: sul server manca la chiave di Google.", 503, "senza-chiave");
  }
  const modo = corpo.modo === "libera" ? "libera" : "giorno";
  const giorno = oggiRoma();
  let giocatore = null;
  if (modo === "giorno" && corpo.nome && corpo.chiave) {
    const g = await verificaGiocatore(env.DB, corpo.nome, corpo.chiave);
    if (g) {
      giocatore = g.chiaveNome;
      // con lo stesso nome si gioca una volta al giorno: si riprende la partita già cominciata
      const esistente = await env.DB
        .prepare("SELECT * FROM paisi_partite WHERE giorno = ?1 AND modo = 'giorno' AND giocatore = ?2 ORDER BY creata LIMIT 1")
        .bind(giorno, giocatore)
        .first();
      if (esistente) return { partita: esistente, ripresa: true };
    }
  }
  // «pronto»: Street View è già nella pagina, quindi per Google questa partita non è un caricamento nuovo
  const pronto = corpo.pronto === true;
  if (!pronto) await controllaLimite(env.DB, modo);
  const partita = {
    id: crypto.randomUUID(), giorno, modo, creata: Date.now(), giocatore, turno: 1, turno_dal: null, punti: 0, finita: 0, luoghi: "[]",
  };
  await env.DB.batch([
    env.DB.prepare("INSERT INTO paisi_partite (id, giorno, modo, creata, giocatore) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(partita.id, giorno, modo, partita.creata, giocatore),
    ...(pronto ? [] : [contaCarico(env.DB)]),
  ]);
  // si preparano subito i posti del giorno, così il primo turno parte senza attese
  if (modo === "giorno") waitUntil(luoghiDelGiorno(env, giorno).catch(() => {}));
  return { partita, ripresa: false };
}

async function avviaTurno(env, partita, contesto) {
  if (partita.finita) throw new Errore("La partita è finita.", 409, "finita");
  if (partita.turno_dal) {
    if (!tempoScaduto(partita)) return stato(env, partita); // pagina ricaricata: si riprende lo stesso posto
    // tempo scaduto senza risposta: il posto vale zero e si passa al successivo
    const { partita: aggiornata } = await registraTentativo(env, partita, { turno: partita.turno, lat: null, lng: null });
    return dopoIlTurno(env, aggiornata, contesto, { scaduto: partita.turno });
  }
  let luoghi = await luoghiPartita(env, partita);
  if (partita.modo === "libera" && luoghi.length < partita.turno) {
    luoghi = [...luoghi, await luogoLibero(env, luoghi)];
  }
  if (!luoghi[partita.turno - 1]) throw new Errore("Posto non disponibile: riprova.", 503);
  const adesso = Date.now();
  const r = await env.DB
    .prepare("UPDATE paisi_partite SET turno_dal = ?1, luoghi = ?2 WHERE id = ?3 AND turno = ?4 AND turno_dal IS NULL")
    .bind(adesso, partita.modo === "libera" ? JSON.stringify(luoghi) : "[]", partita.id, partita.turno)
    .run();
  if (!r.meta.changes) return stato(env, await leggiPartita(env.DB, partita.id)); // doppio clic: vale il primo
  return stato(env, { ...partita, turno_dal: adesso, luoghi: JSON.stringify(luoghi) });
}

async function registraTentativo(env, partita, { turno, lat, lng }) {
  const db = env.DB;
  const leggiTentativo = () => db
    .prepare("SELECT turno, lat, lng, km, punti, ms FROM paisi_tentativi WHERE partita = ?1 AND turno = ?2")
    .bind(partita.id, turno)
    .first();
  if (turno !== partita.turno || partita.finita) {
    const gia = Number.isInteger(turno) ? await leggiTentativo() : null; // stesso invio arrivato due volte
    if (gia) return { partita, tentativo: gia };
    throw new Errore("Questo turno non è in corso.", 409, "turno-sbagliato");
  }
  if (!partita.turno_dal) throw new Errore("Il turno non è ancora cominciato.", 409, "turno-sbagliato");
  const adesso = Date.now();
  const luogo = (await luoghiPartita(env, partita))[turno - 1];
  const inTempo = !tempoScaduto(partita, adesso);
  const segno = inTempo && dentroLimiti(lat, lng) ? { lat, lng } : null;
  const distanza = segno ? Math.round(km(segno, luogo) * 100) / 100 : null;
  const punti = punteggio(distanza);
  const ms = Math.min(adesso - partita.turno_dal, SECONDI * 1000);
  const finita = turno >= TURNI ? 1 : 0;
  const esiti = await db.batch([
    db.prepare("INSERT OR IGNORE INTO paisi_tentativi (partita, turno, lat, lng, km, punti, ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
      .bind(partita.id, turno, segno?.lat ?? null, segno?.lng ?? null, distanza, punti, ms),
    ...(finita ? [contaPartitaFinita(db, partita.id, turno, punti)] : []),
    db.prepare("UPDATE paisi_partite SET turno = turno + 1, turno_dal = NULL, punti = punti + ?1, finita = ?2 WHERE id = ?3 AND turno = ?4 RETURNING *")
      .bind(punti, finita, partita.id, turno),
  ]);
  const aggiornata = esiti.at(-1).results?.[0];
  return { partita: aggiornata || (await leggiPartita(db, partita.id)), tentativo: await leggiTentativo() };
}

/**
 * Com'è andata rispetto agli altri: tutte le partite di oggi, con o senza nome, le classifiche e il proprio
 * posto. Per chi non ha messo un nome, il posto che avrebbe mettendolo adesso.
 */
async function rispettoAgliAltri(db, partita, contesto) {
  const [classifica, [tutte, tempo], posizione] = await Promise.all([
    classificaFresca(db, partita.giorno, contesto),
    db.batch([
      db.prepare(`SELECT COUNT(*) AS partite, COALESCE(SUM(punti < ?2), 0) AS peggiori
                  FROM paisi_partite WHERE giorno = ?1 AND modo = 'giorno' AND finita = 1`).bind(partita.giorno, partita.punti),
      db.prepare("SELECT COALESCE(SUM(ms), 0) AS ms FROM paisi_tentativi WHERE partita = ?1").bind(partita.id),
    ]),
    partita.giocatore ? posizioni(db, partita.giorno, partita.giocatore) : null,
  ]);
  const confronto = tutte.results[0];
  if (posizione) return { confronto, classifica, posizione };
  const r = await db
    .prepare(`SELECT ${PRIMA_DI_ME("paisi_classifica a WHERE a.giorno = ?1", "a.punti", "?2", "a.ms", "?3")} AS prima`)
    .bind(partita.giorno, partita.punti, tempo.results[0].ms)
    .first();
  return { confronto, classifica, possibile: numeroDiPosto(r.prima) };
}

/** Lo stesso, per una partita del giorno finita; se qualcosa non va, il risultato della partita si vede comunque. */
async function esitoFinale(env, partita, contesto) {
  if (!partita.finita || partita.modo !== "giorno") return {};
  try {
    return await rispettoAgliAltri(env.DB, partita, contesto);
  } catch (errore) {
    console.error("Paisi: classifiche non disponibili", errore);
    return {};
  }
}

/** La risposta dopo ogni posto giocato. All'ultimo della partita del giorno chi ha un nome entra in classifica. */
async function dopoIlTurno(env, partita, contesto, extra = {}) {
  if (partita.finita && partita.modo === "giorno") {
    if (partita.giocatore) await iscriviConNome(env.DB, partita);
    // i posti di domani si preparano ora, con calma
    contesto.waitUntil(luoghiDelGiorno(env, spostaGiorno(oggiRoma(), 1)).catch(() => {}));
  }
  return stato(env, partita, { ...extra, ...(await esitoFinale(env, partita, contesto)) });
}

// ------------------------------------------------------------------ nomi e classifica

// pezzi di parola vietati in qualunque punto del nome
const VIETATI = [
  "cazz", "minchi", "minki", "stronz", "puttan", "buttan", "bottan", "troia", "merd", "fanculo", "vaffa", "coglion", "cugghiun",
  "froci", "ricchion", "negr", "nazi", "hitler", "siegheil", "mussolini", "porcodio", "porcoddio", "diocan", "dioporc", "dioladr",
  "diobest", "porcamadonn", "madonnaputt", "porcogesu", "porcocrist", "sucami", "bocchin", "pompin", "culatton", "mignott",
  "zoccol", "bastard", "pedofil", "stupr", "mongoloid", "handicappat", "fuck", "shit", "bitch", "porno",
  "mafia", "mafios", "cosanostra", "totoriina", "messinadenaro", "bernardoprovenzano",
];
// parole vietate solo quando stanno da sole («Suca», «Suca forte»): dentro altri nomi sono innocue, come
// in Sucato, Ficarra, Culicchia, cuntu o «Cunta puru tu»
const VIETATE_DA_SOLE = new Set([
  "suca", "sucala", "sucalo", "sucatela", "sucate", "sucati", "culo", "culi", "culu", "fica", "figa", "fighe", "arrusu", "arruso",
  "arrusi", "jarrusu", "garrusu", "garruso", "pulla", "pulle", "cornuto", "cornuta", "cornuti", "curnutu", "curnuta", "curnuti",
  "sticchiu", "sticchio", "pacchiu", "cunnu", "duce", "ritardato", "ritardata",
]);
// nomi e parole normalissimi che contengono per caso un pezzo vietato: si tolgono prima del controllo
const INNOCUI = /gnazi|nazion|nazim|mastroiann|troian|montenegr|negron|negrin|zoccoli|shii?take|antimafia/g;
const TOLTO = "tolto"; // l'«impronta» di un nome tolto dalla classifica: nessun codice può corrispondere
const RISERVATI = [
  "maddiri", "admin", "amministratore", "moderatore", "anonimo", "paisi", "google", "classifica", "unnisi", "comuparri", "quannufu",
];

function chiaveDelNome(nome) {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function validaNome(nome) {
  if (typeof nome !== "string") throw new Errore("Scrivi un nome.");
  const pulito = nome.normalize("NFC").replace(/\s+/g, " ").trim();
  if (pulito.length < 3 || pulito.length > 18) throw new Errore("Il nome deve avere da 3 a 18 caratteri.");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '’._-]*$/u.test(pulito)) {
    throw new Errore("Nel nome usa lettere, numeri e spazi (vanno bene anche ' . _ -).");
  }
  const chiaveNome = chiaveDelNome(pulito);
  if (chiaveNome.length < 3) throw new Errore("Il nome deve avere almeno tre lettere o numeri.");
  // i numeri al posto delle lettere non bastano a passare («M3rda»)
  const conLettere = (s) => s.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");
  const interi = [chiaveNome, conLettere(chiaveNome)].map((s) => s.replace(INNOCUI, " "));
  const parole = pulito.split(/[^\p{L}\p{N}]+/u).map(chiaveDelNome).concat(chiaveNome.replace(/\d+$/, ""));
  if (RISERVATI.includes(chiaveNome)
    || VIETATI.some((v) => interi.some((s) => s.includes(v)))
    || parole.some((p) => VIETATE_DA_SOLE.has(p) || VIETATE_DA_SOLE.has(conLettere(p)))) {
    throw new Errore("Questo nome non si può usare: scegline un altro.", 400, "nome-vietato");
  }
  return { nome: pulito, chiaveNome };
}

async function impronta(chiave) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chiave));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function nuovaChiave() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const CHIAVE = /^[A-Za-z0-9_-]{20,64}$/;

async function verificaGiocatore(db, nome, chiave) {
  let v;
  try {
    v = validaNome(nome);
  } catch {
    return null;
  }
  if (typeof chiave !== "string" || !CHIAVE.test(chiave)) return null;
  const riga = await db.prepare("SELECT impronta FROM paisi_giocatori WHERE chiave_nome = ?1").bind(v.chiaveNome).first();
  return riga && riga.impronta === (await impronta(chiave)) ? v : null;
}

// Quanti giocatori sono davanti: più punti oppure, a pari punti, il secondo valore più basso (il tempo, o i
// giorni giocati). Si contano fino a POSTI_CONTATI: oltre, il numero non direbbe niente e costerebbe letture.
const POSTI_CONTATI = 1000;
const PRIMA_DI_ME = (da, punti, mieiPunti, altro, mioAltro) =>
  `(SELECT COUNT(*) FROM (SELECT 1 FROM ${da} AND ${punti} >= ${mieiPunti}
    AND NOT (${punti} = ${mieiPunti} AND ${altro} >= ${mioAltro}) LIMIT ${POSTI_CONTATI}))`;
const numeroDiPosto = (prima) => (prima < POSTI_CONTATI ? prima + 1 : null);

const meseDi = (giorno) => giorno.slice(0, 7);
const mesePrima = (giorno) => meseDi(spostaGiorno(`${meseDi(giorno)}-01`, -1));

/** Il posto di un giocatore nelle tre classifiche: oggi (nome, punti, posto), questo mese e di sempre. */
async function posizioni(db, giorno, chiaveNome) {
  const [oggi, mese, sempre] = (await db.batch([
    db.prepare(`SELECT m.nome, m.punti, ${PRIMA_DI_ME("paisi_classifica a WHERE a.giorno = m.giorno", "a.punti", "m.punti", "a.ms", "m.ms")} AS prima
                FROM paisi_classifica m WHERE m.giorno = ?1 AND m.chiave_nome = ?2`).bind(giorno, chiaveNome),
    db.prepare(`SELECT m.punti, m.giorni, ${PRIMA_DI_ME("paisi_mesi a WHERE a.mese = m.mese", "a.punti", "m.punti", "a.giorni", "m.giorni")} AS prima
                FROM paisi_mesi m WHERE m.mese = ?1 AND m.chiave_nome = ?2`).bind(meseDi(giorno), chiaveNome),
    db.prepare(`SELECT m.punti, m.giorno, ${PRIMA_DI_ME("paisi_record a WHERE 1", "a.punti", "m.punti", "a.ms", "m.ms")} AS prima
                FROM paisi_record m WHERE m.chiave_nome = ?1`).bind(chiaveNome),
  ])).map((r) => r.results[0]);
  if (!oggi) return null;
  const conPosto = (riga) => {
    if (!riga) return null;
    const { prima, ...resto } = riga;
    return { ...resto, posto: numeroDiPosto(prima) };
  };
  return { ...conPosto(oggi), mese: conPosto(mese), sempre: conPosto(sempre) };
}

/** Il posto di ogni riga di una classifica già in ordine: chi è pari in tutto ha lo stesso posto. */
function conPosti(righe, altro) {
  let ultimo = 0;
  return righe.map((r, i) => {
    const prima = righe[i - 1];
    if (!prima || prima.punti !== r.punti || prima[altro] !== r[altro]) ultimo = i + 1;
    return { ...r, posto: ultimo };
  });
}

/** Le tre classifiche (i primi venti di ognuna), quante partite oggi e la media, e chi ha vinto il mese scorso. */
async function leggiClassifiche(db, giorno) {
  const [oggi, totali, mese, sempre, scorso] = (await db.batch([
    db.prepare("SELECT nome, punti, km, ms FROM paisi_classifica WHERE giorno = ?1 ORDER BY punti DESC, ms LIMIT 20").bind(giorno),
    db.prepare("SELECT partite, somma FROM paisi_totali WHERE giorno = ?1").bind(giorno),
    db.prepare("SELECT nome, punti, giorni FROM paisi_mesi WHERE mese = ?1 ORDER BY punti DESC, giorni, nome LIMIT 20").bind(meseDi(giorno)),
    db.prepare("SELECT nome, punti, ms, giorno FROM paisi_record ORDER BY punti DESC, ms, nome LIMIT 20"),
    db.prepare("SELECT mese, nome, punti, giorni FROM paisi_mesi WHERE mese = ?1 ORDER BY punti DESC, giorni, nome LIMIT 1").bind(mesePrima(giorno)),
  ])).map((r) => r.results);
  const { partite = 0, somma = 0 } = totali[0] || {};
  return {
    giorno,
    numero: numeroDelGiorno(giorno),
    partite,
    media: partite ? Math.round(somma / partite) : null,
    oggi: conPosti(oggi, "ms"),
    mese: conPosti(mese, "giorni"),
    sempre: conPosti(sempre, "ms"),
    meseScorso: scorso[0] || null,
  };
}

/**
 * Dopo un risultato nuovo nella classifica del giorno, il mese e il record di quel giocatore. Si ricavano
 * sempre da paisi_classifica: rifarlo due volte non cambia niente.
 */
const aggiornaMeseERecord = (db, giorno, chiaveNome) => [
  db.prepare(`INSERT INTO paisi_mesi (mese, chiave_nome, nome, punti, giorni)
              SELECT ?1, chiave_nome, nome, punti, giorni
              FROM (SELECT chiave_nome, nome, SUM(punti) AS punti, COUNT(*) AS giorni, MAX(giorno)
                    FROM paisi_classifica WHERE chiave_nome = ?2 AND giorno BETWEEN ?1 || '-01' AND ?1 || '-31' GROUP BY chiave_nome)
              WHERE true
              ON CONFLICT(mese, chiave_nome) DO UPDATE SET nome = excluded.nome, punti = excluded.punti, giorni = excluded.giorni`)
    .bind(meseDi(giorno), chiaveNome),
  db.prepare(`INSERT INTO paisi_record (chiave_nome, nome, punti, ms, giorno)
              SELECT chiave_nome, nome, punti, ms, giorno FROM paisi_classifica WHERE giorno = ?1 AND chiave_nome = ?2
              ON CONFLICT(chiave_nome) DO UPDATE SET nome = excluded.nome, punti = excluded.punti, ms = excluded.ms, giorno = excluded.giorno
              WHERE excluded.punti > paisi_record.punti OR (excluded.punti = paisi_record.punti AND excluded.ms < paisi_record.ms)`)
    .bind(giorno, chiaveNome),
];

/** Una partita cominciata con un nome già verificato entra in classifica da sola. */
const iscriviConNome = (db, partita) => db.batch([
  db.prepare(`INSERT INTO paisi_classifica (giorno, chiave_nome, nome, punti, km, ms, partita)
              SELECT ?1, g.chiave_nome, g.nome, ?2, ROUND(COALESCE(SUM(t.km), 0), 1), COALESCE(SUM(t.ms), 0), ?3
              FROM paisi_giocatori g LEFT JOIN paisi_tentativi t ON t.partita = ?3
              WHERE g.chiave_nome = ?4 AND g.impronta <> ?5 GROUP BY g.chiave_nome
              ON CONFLICT(giorno, chiave_nome) DO NOTHING`)
    .bind(partita.giorno, partita.punti, partita.id, partita.giocatore, TOLTO),
  ...aggiornaMeseERecord(db, partita.giorno, partita.giocatore),
]);

async function iscrivi(env, corpo, contesto) {
  const db = env.DB;
  const partita = await leggiPartita(db, corpo.id);
  if (partita.modo !== "giorno" || !partita.finita) throw new Errore("In classifica vanno solo le partite del giorno finite.", 409);
  const v = validaNome(corpo.nome);
  if (partita.giocatore && partita.giocatore !== v.chiaveNome) {
    throw new Errore("Questa partita è già in classifica con un altro nome.", 409, "altro-nome");
  }
  let chiaveNuova = null;
  const riga = await db.prepare("SELECT impronta FROM paisi_giocatori WHERE chiave_nome = ?1").bind(v.chiaveNome).first();
  if (riga?.impronta === TOLTO) throw new Errore("Questo nome non si può usare: scegline un altro.", 400, "nome-vietato");
  if (riga) {
    if (typeof corpo.chiave !== "string" || !CHIAVE.test(corpo.chiave) || riga.impronta !== (await impronta(corpo.chiave))) {
      throw new Errore("Questo nome è già di un altro giocatore: scegline un altro.", 409, "nome-preso");
    }
  } else {
    chiaveNuova = nuovaChiave();
    const r = await db
      .prepare("INSERT INTO paisi_giocatori (chiave_nome, nome, impronta, creato) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(chiave_nome) DO NOTHING")
      .bind(v.chiaveNome, v.nome, await impronta(chiaveNuova), oggiRoma())
      .run();
    if (!r.meta.changes) throw new Errore("Questo nome è appena stato preso: scegline un altro.", 409, "nome-preso");
  }
  const totali = await db
    .prepare("SELECT COALESCE(SUM(km), 0) AS km, COALESCE(SUM(ms), 0) AS ms FROM paisi_tentativi WHERE partita = ?1")
    .bind(partita.id)
    .first();
  const [inserimento] = await db.batch([
    db.prepare(`INSERT INTO paisi_classifica (giorno, chiave_nome, nome, punti, km, ms, partita) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(giorno, chiave_nome) DO NOTHING`)
      .bind(partita.giorno, v.chiaveNome, v.nome, partita.punti, Math.round(totali.km * 10) / 10, totali.ms, partita.id),
    ...aggiornaMeseERecord(db, partita.giorno, v.chiaveNome),
    db.prepare("UPDATE paisi_partite SET giocatore = ?1 WHERE id = ?2").bind(v.chiaveNome, partita.id),
  ]);
  return {
    ok: true,
    nome: v.nome,
    chiave: chiaveNuova,
    gia: !inserimento.meta.changes, // con questo nome oggi c'era già un risultato: conta il primo
    posizione: await posizioni(db, partita.giorno, v.chiaveNome),
    classifica: await classificaFresca(db, partita.giorno, contesto),
  };
}

// ------------------------------------------------------------------ smistamento delle richieste

// Le classifiche si tengono da parte per un po', nella memoria della funzione e nella cache di Cloudflare:
// chi apre la pagina non fa rileggere ogni volta il database.
const SECONDI_IN_MEMORIA = 60;
const memoria = new Map(); // giorno → { quando, dati }
const chiaveCache = (giorno, url) => new Request(new URL(`/api/paisi/cache/classifiche-${giorno}`, url).href);
const recente = (voce) => Boolean(voce?.dati) && Date.now() - voce.quando < SECONDI_IN_MEMORIA * 1000;

function ricorda(giorno, dati, { url, waitUntil }) {
  const voce = { quando: Date.now(), dati };
  memoria.set(giorno, voce);
  if (memoria.size > 20) memoria.delete(memoria.keys().next().value);
  if (typeof caches === "undefined") return;
  waitUntil(caches.default.put(chiaveCache(giorno, url), json(voce, 200, `public, max-age=${SECONDI_IN_MEMORIA}`)).catch(() => {}));
}

/** Quando si toglie un nome deve sparire subito, non quando scade la copia salvata. */
export async function svuotaClassifica(giorno, url) {
  memoria.delete(giorno);
  if (typeof caches !== "undefined") await caches.default.delete(chiaveCache(giorno, url)).catch(() => {});
}

async function classificaPubblica(env, giorno, contesto) {
  let voce = memoria.get(giorno);
  if (!recente(voce) && typeof caches !== "undefined") {
    voce = await caches.default.match(chiaveCache(giorno, contesto.url)).then((r) => r?.json()).catch(() => null);
    if (recente(voce)) memoria.set(giorno, voce);
  }
  let dati = voce?.dati;
  if (!recente(voce)) {
    dati = await leggiClassifiche(env.DB, giorno);
    ricorda(giorno, dati, contesto);
  }
  return json({ ok: true, ...dati }, 200, "public, max-age=30");
}

/** Le classifiche di adesso, per chi ha appena finito o torna a vedere il suo posto (e la copia si rinnova per tutti). */
async function classificaFresca(db, giorno, contesto) {
  const dati = await leggiClassifiche(db, giorno);
  ricorda(giorno, dati, contesto);
  return dati;
}

// ------------------------------------------------------------------ moderazione (pagina di gestione)

/** I nomi in classifica, chi ha giocato da poco per primo, e quelli già tolti. */
export async function nomiInClassifica(db) {
  await preparaTabelle(db);
  const mese = meseDi(oggiRoma());
  // i trecento nomi con la partita più recente, più tutti quelli che si leggono nelle classifiche del mese e di sempre
  const [presenti, tolti] = await db.batch([
    db.prepare(`SELECT r.chiave_nome AS chiave, r.nome, r.punti AS record, MAX(c.giorno) AS ultimo, COUNT(*) AS giorni
                FROM paisi_record r JOIN paisi_classifica c ON c.chiave_nome = r.chiave_nome
                GROUP BY r.chiave_nome
                ORDER BY r.chiave_nome IN (SELECT chiave_nome FROM paisi_record ORDER BY punti DESC, ms, nome LIMIT 20)
                  OR r.chiave_nome IN (SELECT chiave_nome FROM paisi_mesi WHERE mese = ?1 ORDER BY punti DESC, giorni, nome LIMIT 20)
                  OR r.chiave_nome IN (SELECT chiave_nome FROM paisi_mesi WHERE mese = ?2 ORDER BY punti DESC, giorni, nome LIMIT 1) DESC,
                  ultimo DESC, record DESC LIMIT 300`)
      .bind(mese, mesePrima(oggiRoma())),
    db.prepare("SELECT chiave_nome AS chiave, nome FROM paisi_giocatori WHERE impronta = ?1 ORDER BY nome LIMIT 200").bind(TOLTO),
  ]);
  const perData = (a, b) => (a.ultimo === b.ultimo ? b.record - a.record : a.ultimo < b.ultimo ? 1 : -1);
  return { presenti: presenti.results.sort(perData), tolti: tolti.results };
}

/** Toglie un nome da tutte le classifiche e lo blocca: chi lo usava dovrà sceglierne un altro. */
export async function togliNome(db, chiave) {
  await preparaTabelle(db);
  const [bloccato] = await db.batch([
    db.prepare("UPDATE paisi_giocatori SET impronta = ?2 WHERE chiave_nome = ?1").bind(chiave, TOLTO),
    ...["paisi_classifica", "paisi_mesi", "paisi_record"].map((tabella) => db.prepare(`DELETE FROM ${tabella} WHERE chiave_nome = ?1`).bind(chiave)),
    db.prepare("UPDATE paisi_partite SET giocatore = NULL WHERE giocatore = ?1").bind(chiave),
  ]);
  return bloccato.meta.changes > 0;
}

/** Un nome tolto torna libero: può sceglierlo chi vuole. */
export async function liberaNome(db, chiave) {
  await preparaTabelle(db);
  const r = await db.prepare("DELETE FROM paisi_giocatori WHERE chiave_nome = ?1 AND impronta = ?2").bind(chiave, TOLTO).run();
  return r.meta.changes > 0;
}

export async function gestisci({ request, env, params, waitUntil }) {
  const azione = String(params.azione || "");
  try {
    if (!env.DB) throw new Errore("Il database non è ancora collegato.", 503, "senza-database");
    await preparaTabelle(env.DB);
    if (Date.now() - ultimaPulizia > 6 * 3600 * 1000) {
      ultimaPulizia = Date.now();
      waitUntil(pulisci(env.DB).catch((e) => console.error("pulizia di Paisi non riuscita", e)));
    }
    const url = new URL(request.url);
    const contesto = { url, waitUntil };

    if (request.method === "GET") {
      if (azione === "partita") {
        const partita = await leggiPartita(env.DB, url.searchParams.get("id"));
        // chi torna più tardi sulla pagina vede il suo posto di adesso, non quello di quando ha finito
        return json(await stato(env, partita, await esitoFinale(env, partita, contesto)));
      }
      if (azione === "classifica") {
        const oggi = oggiRoma();
        const giorno = url.searchParams.get("giorno") || oggi;
        // le date si confrontano come testo: niente giorni futuri (domani sì, per chi ha l'orologio avanti)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno) || giorno < LANCIO || giorno > spostaGiorno(oggi, 1)) throw new Errore("Giorno non valido.");
        return await classificaPubblica(env, giorno, contesto);
      }
      throw new Errore("Richiesta sconosciuta.", 404);
    }
    if (request.method !== "POST") throw new Errore("Metodo non ammesso.", 405);
    controllaOrigine(request);
    const corpo = await leggiCorpo(request);
    limita(request, azione);

    if (azione === "partita") {
      const { partita, ripresa } = await creaPartita(env, corpo, waitUntil);
      // con un nome che oggi ha già giocato si ritrova la partita di prima, magari già finita
      return json(await stato(env, partita, { ripresa, ...(await esitoFinale(env, partita, contesto)) }));
    }
    if (azione === "turno") {
      const partita = await leggiPartita(env.DB, corpo.id);
      // partita ripresa in una pagina nuova: lì Street View si carica un'altra volta
      if (corpo.ripresa === true && !partita.finita) waitUntil(contaCarico(env.DB).run().catch(() => {}));
      return json(await avviaTurno(env, partita, contesto));
    }
    if (azione === "tentativo") {
      const partita = await leggiPartita(env.DB, corpo.id);
      const lat = corpo.lat === null || corpo.lat === undefined ? null : Number(corpo.lat);
      const lng = corpo.lng === null || corpo.lng === undefined ? null : Number(corpo.lng);
      const { partita: dopo } = await registraTentativo(env, partita, { turno: Number(corpo.turno), lat, lng });
      return json(await dopoIlTurno(env, dopo, contesto));
    }
    if (azione === "classifica") {
      return json(await iscrivi(env, corpo, contesto));
    }
    throw new Errore("Richiesta sconosciuta.", 404);
  } catch (errore) {
    if (errore instanceof Errore) return json({ ok: false, messaggio: errore.message, codice: errore.codice }, errore.stato);
    console.error("Paisi:", azione, errore);
    return json({ ok: false, messaggio: "Il server del gioco ha un problema: riprova tra poco." }, 503);
  }
}
