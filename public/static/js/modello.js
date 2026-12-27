// Il modello che stima da dove viene chi risponde.
//
// Per ogni domanda e ogni comune stimiamo la probabilità di ogni risposta:
//   P = (risposte del comune e dei vicini + ALFA × stima degli studi) / (totale + ALFA)
// I vicini pesano meno con la distanza (gaussiana), e le grandi città contano al massimo come
// TETTO risposte quando prestano i loro dati ai paesi vicini. La stima finale moltiplica le
// probabilità delle risposte date (somma dei logaritmi), attenuata per la dipendenza tra domande.

import { distanzaKm } from "./base.js";

const SIGMA_DATI = 9; // km
const SIGMA_ZONE = 14; // km
const ALFA = 3;
const SPINTA_ZONA = 6;
const TETTO = 20;
const TEMPERA = 0.8;
const ESPONENTE_POPOLAZIONE = 0.35; // a parità di indizi, è più probabile che chi gioca venga da un comune grande
const VICINO_KM = 25; // «dalle parti di» un comune
const TRADISCE = 0.2; // sotto questo punteggio una risposta è comune a tutta l'isola: non tradisce nessuno
export const SPECIALI = ["nessuna", "nonso"];

function creaVicini(D, n, sigma) {
  const raggio = sigma * 3;
  const vicini = [];
  for (let i = 0; i < n; i++) {
    const j = [];
    const w = [];
    for (let k = 0; k < n; k++) {
      const d = D[i * n + k];
      if (d <= raggio) {
        j.push(k);
        w.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
      }
    }
    vicini.push({ j: Int32Array.from(j), w: Float32Array.from(w) });
  }
  return vicini;
}

export function creaModello({ comuni, domande, conteggi }) {
  const n = comuni.length;
  const indice = new Map(comuni.map((c, i) => [c.id, i]));
  const D = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let k = i + 1; k < n; k++) {
      const d = distanzaKm(comuni[i], comuni[k]);
      D[i * n + k] = d;
      D[k * n + i] = d;
    }
  }
  const viciniDati = creaVicini(D, n, SIGMA_DATI);
  const viciniZone = creaVicini(D, n, SIGMA_ZONE);

  const modelli = new Map();
  let totaleRisposte = 0;
  for (const c of Object.values(conteggi.comuni || {})) totaleRisposte += c.n || 0;

  for (const domanda of domande) {
    const opz = domanda.opzioni.map((o) => o.id);
    const K = opz.length;
    const conZone = domanda.opzioni.some((o) => o.zone && o.zone.length);

    // stima degli studi, ammorbidita sui confini delle zone. Dove nessuna variante con zone è
    // documentata vale la risposta «predefinita» (la forma comune al resto dell'isola), se c'è.
    const coperte = new Set(domanda.opzioni.flatMap((o) => o.zone || []));
    const predefinita = domanda.opzioni.findIndex((o) => o.predefinita);
    const grezza = new Float32Array(n * K);
    for (let i = 0; i < n; i++) {
      let somma = 0;
      const scoperta = !coperte.has(comuni[i].zona);
      for (let k = 0; k < K; k++) {
        const z = domanda.opzioni[k].zone;
        const v = (z && z.includes(comuni[i].zona)) || (scoperta && k === predefinita) ? SPINTA_ZONA : 1;
        grezza[i * K + k] = v;
        somma += v;
      }
      for (let k = 0; k < K; k++) grezza[i * K + k] /= somma;
    }
    const prior = new Float32Array(n * K);
    for (let i = 0; i < n; i++) {
      const { j, w } = viciniZone[i];
      let somma = 0;
      for (let t = 0; t < j.length; t++) {
        for (let k = 0; k < K; k++) prior[i * K + k] += w[t] * grezza[j[t] * K + k];
      }
      for (let k = 0; k < K; k++) somma += prior[i * K + k];
      for (let k = 0; k < K; k++) prior[i * K + k] /= somma;
    }

    // risposte raccolte
    const conti = new Float32Array(n * K);
    const totali = new Float32Array(n);
    let raccolte = 0;
    for (const [id, c] of Object.entries(conteggi.comuni || {})) {
      const i = indice.get(id);
      const r = c.r && c.r[domanda.id];
      if (i === undefined || !r) continue;
      for (let k = 0; k < K; k++) {
        const v = r[opz[k]] || 0;
        conti[i * K + k] = v;
        totali[i] += v;
        raccolte += v;
      }
    }
    const lisci = new Float32Array(n * K);
    for (let i = 0; i < n; i++) {
      const { j, w } = viciniDati[i];
      for (let t = 0; t < j.length; t++) {
        const jj = j[t];
        if (!totali[jj]) continue;
        const peso = jj === i ? 1 : w[t] * Math.min(1, TETTO / totali[jj]);
        for (let k = 0; k < K; k++) lisci[i * K + k] += peso * conti[jj * K + k];
      }
    }
    const P = new Float32Array(n * K);
    const quota = new Float32Array(n * K); // solo dati, per le mappe
    const peso = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let M = 0;
      for (let k = 0; k < K; k++) M += lisci[i * K + k];
      peso[i] = M;
      for (let k = 0; k < K; k++) {
        P[i * K + k] = (lisci[i * K + k] + ALFA * prior[i * K + k]) / (M + ALFA);
        quota[i * K + k] = M > 0 ? lisci[i * K + k] / M : 0;
      }
    }
    modelli.set(domanda.id, { domanda, opz, K, P, prior, quota, peso, conti, totali, raccolte, conZone });
  }

  const logPopolazione = comuni.map((c) => ESPONENTE_POPOLAZIONE * Math.log(Math.max(500, c.pop || 500)));

  function stima(risposte) {
    const L = new Float64Array(n);
    let usate = 0;
    for (const [qid, oid] of Object.entries(risposte)) {
      const m = modelli.get(qid);
      if (!m) continue;
      const k = m.opz.indexOf(oid);
      if (k < 0) continue;
      usate += 1;
      for (let i = 0; i < n; i++) L[i] += Math.log(m.P[i * m.K + k]);
    }
    let massimo = -Infinity;
    for (let i = 0; i < n; i++) massimo = Math.max(massimo, L[i]);
    const post = new Float64Array(n);
    let somma = 0;
    let massimoTotale = -Infinity;
    const T = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      T[i] = TEMPERA * (L[i] - massimo) + logPopolazione[i];
      massimoTotale = Math.max(massimoTotale, T[i]);
    }
    for (let i = 0; i < n; i++) {
      post[i] = Math.exp(T[i] - massimoTotale);
      somma += post[i];
    }
    for (let i = 0; i < n; i++) post[i] /= somma;
    const ordine = [...post.keys()].sort((a, b) => post[b] - post[a]);

    const province = {};
    for (let i = 0; i < n; i++) province[comuni[i].prov] = (province[comuni[i].prov] || 0) + post[i];
    const provinceOrdinate = Object.entries(province).sort((a, b) => b[1] - a[1]);

    // quanto è concentrata la stima: probabilità dalle parti del comune stimato
    const top = ordine[0];
    let vicino = 0;
    for (let i = 0; i < n; i++) if (D[top * n + i] <= VICINO_KM) vicino += post[i];

    return { post, ordine, province: provinceOrdinate, informative: usate, vicino };
  }

  /**
   * La risposta che distingue di più un comune (il suo indice) dal resto dell'isola, oppure null.
   * Le probabilità del modello non sono percentuali di persone: finché le risposte sono poche vengono dagli
   * studi. Per dire «tanti su cento» ci sono i conti delle sole risposte vere, dalle sue parti e altrove.
   */
  function rivelatrice(risposte, centro) {
    let scelta = null;
    for (const [qid, oid] of Object.entries(risposte)) {
      const m = modelli.get(qid);
      const k = m ? m.opz.indexOf(oid) : -1;
      if (k < 0) continue;
      const p = m.P[centro * m.K + k];
      let mediaLog = 0;
      for (let i = 0; i < n; i++) mediaLog += Math.log(m.P[i * m.K + k]) / n;
      const punteggio = Math.log(p) - mediaLog;
      if (p >= 0.35 && punteggio > (scelta?.punteggio ?? TRADISCE)) scelta = { punteggio, m, k, qid, oid };
    }
    if (!scelta) return null;
    const { m, k, qid, oid } = scelta;
    const qui = { uguali: 0, tutte: 0 };
    const altrove = { uguali: 0, tutte: 0 };
    let mediaStudi = 0;
    for (let i = 0; i < n; i++) {
      const posto = D[centro * n + i] <= VICINO_KM ? qui : altrove;
      posto.uguali += m.conti[i * m.K + k];
      posto.tutte += m.totali[i];
      mediaStudi += m.prior[i * m.K + k] / n;
    }
    return { qid, oid, qui, altrove, daStudi: m.prior[centro * m.K + k] > mediaStudi * 1.1 };
  }

  return { modelli, stima, rivelatrice, totaleRisposte, comuni, indice, distanza: (i, k) => D[i * n + k] };
}
