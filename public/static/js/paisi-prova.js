// Paisi nell'anteprima, senza server e senza Google: al posto di Street View le foto storiche di
// Quannu fu?, al posto della mappa di Google la nostra mappa della Sicilia. Serve solo a provare il
// gioco (tempo, segno, punti, riepilogo, classifica) prima di pubblicare il sito.
import { archivio, carica, casuale, indirizzo, mescola, nuovoId, oggiRoma } from "./base.js";
import { km, proiettore, punteggio } from "./geo.js";

const NS = "http://www.w3.org/2000/svg";
const MARGINE_MS = 10000;
const PREFISSO = "maddiri.paisi.prova.";

async function dati() {
  const [config, foto, comuni] = await Promise.all([carica("dati/paisi.json"), carica("dati/foto.json"), carica("dati/comuni.json")]);
  const perId = new Map(comuni.comuni.map((c) => [c.id, c]));
  const posti = foto.foto
    .filter((f) => f.comune && perId.has(f.comune))
    .map((f) => ({ pano: f.id, lat: perId.get(f.comune).lat, lng: perId.get(f.comune).lon, comune: f.comune, direzione: 0 }));
  return { config, posti };
}

function scegli(posti, quanti, rnd) {
  const scelti = [];
  for (const p of mescola(posti, rnd)) {
    if (scelti.length >= quanti) break;
    if (!scelti.some((s) => s.comune === p.comune)) scelti.push(p);
  }
  return scelti;
}

const leggi = (id) => archivio.leggi(PREFISSO + id, null);
const scrivi = (p) => archivio.scrivi(PREFISSO + p.id, p);

function stato(p, config, extra = {}) {
  let corrente = null;
  if (!p.finita && p.turnoDal) {
    const passato = Date.now() - p.turnoDal;
    const l = p.luoghi[p.turno - 1];
    corrente = passato > config.secondi * 1000 + MARGINE_MS
      ? { turno: p.turno, scaduto: true }
      : { turno: p.turno, pano: l.pano, direzione: 0, restanoMs: Math.max(0, config.secondi * 1000 - passato) };
  }
  return {
    ok: true, id: p.id, modo: p.modo, giorno: p.giorno, numero: p.numero, prova: false, turni: config.turni, secondi: config.secondi,
    turno: Math.min(p.turno, config.turni), finita: p.finita, punti: p.punti, corrente,
    tentativi: p.tentativi.map((t) => ({ ...t, vero: { lat: p.luoghi[t.turno - 1].lat, lng: p.luoghi[t.turno - 1].lng, comune: p.luoghi[t.turno - 1].comune } })),
    ...extra,
  };
}

function registra(p, config, segno) {
  const l = p.luoghi[p.turno - 1];
  const passato = Date.now() - p.turnoDal;
  const valido = segno && passato <= config.secondi * 1000 + MARGINE_MS;
  const distanza = valido ? Math.round(km(segno, l) * 100) / 100 : null;
  const punti = punteggio(distanza);
  p.tentativi.push({ turno: p.turno, lat: valido ? segno.lat : null, lng: valido ? segno.lng : null, km: distanza, punti, ms: Math.min(passato, config.secondi * 1000) });
  p.punti += punti;
  p.finita = p.turno >= config.turni;
  p.turno += 1;
  p.turnoDal = null;
  scrivi(p);
}

const ESEMPIO = [["Ninetta", 4120], ["Turi", 3875], ["Saro_PA", 3410], ["Carmelina", 2960], ["Pippo 79", 2415], ["Totò", 1890]];

/** Classifiche inventate: `mia` è il risultato di chi sta provando, se ha messo un nome. */
function classificaDiEsempio(giorno, mia) {
  const inOrdine = (righe) => righe.sort((a, b) => b.punti - a.punti).map((r, i) => ({ ...r, posto: i + 1 }));
  const con = (punti, altro, mio) => inOrdine([...ESEMPIO.map(([nome, p], i) => ({ nome, punti: punti(p), ...altro(i) })), ...(mia ? [{ ...mia, ...mio }] : [])]);
  return {
    ok: true, esempio: true, giorno, partite: ESEMPIO.length + 3, media: 2700, meseScorso: null,
    oggi: con((p) => p, () => ({}), {}),
    mese: con((p) => p * 3, () => ({ giorni: 3 }), { giorni: 1 }),
    sempre: con((p) => p + 200, () => ({ giorno }), { giorno }),
  };
}

function posizioneDiEsempio(p) {
  const c = classificaDiEsempio(p.giorno, { nome: p.nome, punti: p.punti });
  const mia = (righe) => righe.find((r) => r.nome === p.nome && r.posto);
  return { classifica: c, posizione: { ...mia(c.oggi), mese: mia(c.mese), sempre: mia(c.sempre) } };
}

/** Quello che il server aggiunge a una partita del giorno finita. */
function rispettoAgliAltri(p) {
  if (!p.finita || p.modo !== "giorno") return {};
  const confronto = { partite: 9, peggiori: Math.min(8, Math.round(p.punti / 600)) };
  if (p.nome) return { confronto, ...posizioneDiEsempio(p) };
  return { confronto, classifica: classificaDiEsempio(p.giorno, null), possibile: ESEMPIO.filter(([, punti]) => punti > p.punti).length + 1 };
}

/** Stesse funzioni del server (vedi paisi.js), ma tutto nel browser. */
export const api = {
  async crea(modo) {
    const { config, posti } = await dati();
    const giorno = oggiRoma();
    const [a, m, g] = config.lancio.split("-").map(Number);
    const [a2, m2, g2] = giorno.split("-").map(Number);
    const numero = Math.round((Date.UTC(a2, m2 - 1, g2) - Date.UTC(a, m - 1, g)) / 86400000) + 1;
    const rnd = modo === "giorno" ? casuale(a2 * 10000 + m2 * 100 + g2) : Math.random;
    const p = { id: nuovoId(), modo, giorno, numero: modo === "giorno" ? numero : null, turno: 1, turnoDal: null, punti: 0, finita: false, tentativi: [], luoghi: scegli(posti, config.turni, rnd) };
    scrivi(p);
    return stato(p, config);
  },
  async stato(id) {
    const { config } = await dati();
    const p = leggi(id);
    if (!p) throw Object.assign(new Error("Partita sconosciuta."), { stato: 404 });
    return stato(p, config, rispettoAgliAltri(p));
  },
  async turno(id) {
    const { config } = await dati();
    const p = leggi(id);
    if (p.turnoDal) {
      if (Date.now() - p.turnoDal <= config.secondi * 1000 + MARGINE_MS) return stato(p, config);
      const turno = p.turno;
      registra(p, config, null);
      return stato(p, config, { scaduto: turno });
    }
    p.turnoDal = Date.now();
    scrivi(p);
    return stato(p, config);
  },
  async tentativo(id, turno, segno) {
    const { config } = await dati();
    const p = leggi(id);
    if (p.turno === turno && !p.finita) registra(p, config, segno);
    return stato(p, config, rispettoAgliAltri(p));
  },
  async iscrivi(id, nome) {
    const p = leggi(id);
    const pulito = String(nome || "").trim();
    if (pulito.length < 3 || pulito.length > 18) throw Object.assign(new Error("Il nome deve avere da 3 a 18 caratteri."), { stato: 400 });
    p.nome = pulito;
    scrivi(p);
    return { ok: true, nome: pulito, chiave: "anteprima-senza-server-0000", gia: false, ...posizioneDiEsempio(p) };
  },
  async classifica(giorno) {
    return classificaDiEsempio(giorno, null);
  },
};

// ------------------------------------------------------------------ vista e mappa

function crea(tag, attributi = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributi)) el.setAttribute(k, v);
  return el;
}

export async function creaMotore({ config, vista, mappa, alSegno }) {
  const geo = await carica("dati/mappa.json");
  const p = proiettore(config.proiezione);
  const [rx, ry, rl, ra] = config.riquadroPelagie;
  const suMappa = ({ lat, lng }) => {
    const [x, y] = p.versoMappa(lat, lng);
    return lat < 36 && lng < 13 ? [x, y - p.spostamento] : [x, y]; // le Pelagie stanno nel riquadro
  };

  vista.innerHTML = `<figure class="prova-vista"><img alt=""><figcaption>Anteprima: sul sito vero qui c'è Street View, dove puoi guardarti intorno e camminare. Per provare il gioco usiamo le foto di Quannu fu?.</figcaption></figure>`;
  const immagine = vista.querySelector("img");

  const svg = crea("svg", { viewBox: geo.viewBox.join(" "), class: "prova-mappa", role: "img", "aria-label": "Mappa della Sicilia: tocca dove pensi di essere" });
  svg.append(
    crea("rect", { x: 0, y: 0, width: geo.viewBox[2], height: geo.viewBox[3], class: "mare" }),
    crea("path", { d: geo.costa, class: "terra" }),
    crea("path", { d: geo.province, class: "province" }),
    crea("rect", { x: rx, y: ry, width: rl, height: ra, rx: 8, class: "riquadro" }),
  );
  const disegni = crea("g");
  svg.append(disegni);
  mappa.replaceChildren(svg);

  let bloccata = false;
  const punto = (classe, [x, y], r = 22) => crea("circle", { cx: x, cy: y, r, class: `prova-punto ${classe}` });
  const linea = ([x1, y1], [x2, y2]) => crea("line", { x1, y1, x2, y2, class: "prova-linea" });

  svg.addEventListener("click", (evento) => {
    if (bloccata) return;
    const m = svg.getScreenCTM();
    if (!m) return;
    const q = new DOMPoint(evento.clientX, evento.clientY).matrixTransform(m.inverse());
    const dentroRiquadro = q.x >= rx && q.x <= rx + rl && q.y >= ry && q.y <= ry + ra;
    const [lat, lng] = p.daMappa(q.x, dentroRiquadro ? q.y + p.spostamento : q.y);
    disegni.replaceChildren(punto("segno", [q.x, q.y]));
    alSegno({ lat, lng });
  });

  return {
    nome: "prova",
    async mostraLuogo({ pano }) {
      immagine.src = indirizzo(`foto/${pano}.jpg`);
      await immagine.decode().catch(() => {});
    },
    tornaAllaPartenza() {},
    preparaMappa() {
      disegni.replaceChildren();
      bloccata = false;
    },
    blocca() {
      bloccata = true;
    },
    mostraRisposta({ segno, vero }) {
      bloccata = true;
      disegni.replaceChildren();
      if (segno) disegni.append(linea(suMappa(segno), suMappa(vero)), punto("segno", suMappa(segno)));
      disegni.append(punto("vero", suMappa(vero), 26));
    },
    mostraRiepilogo(tentativi) {
      bloccata = true;
      disegni.replaceChildren();
      for (const t of tentativi) {
        if (t.lat !== null && t.lat !== undefined) disegni.append(linea(suMappa(t), suMappa(t.vero)), punto("segno", suMappa(t), 16));
        disegni.append(punto("vero", suMappa(t.vero), 20));
      }
    },
  };
}

