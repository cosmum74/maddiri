// Maddiri in numeri: quanto si gioca e cosa si risponde. I numeri del quiz vengono dai conteggi
// pubblici (/api/conteggi), quelli di Unni si? e dei contributi da /api/numeri.
import { ANTEPRIMA, carica, caricaConteggi, escape, indirizzo, numero, percentuale } from "./base.js";

const radice = document.querySelector("[data-numeri]");
const DISPUTE = ["arancina", "quando", "soldi", "guarda", "carne"];
const MINIMO = 10; // sotto questo numero di risposte le percentuali dicono poco

async function numeriServer() {
  if (ANTEPRIMA) return { partite: 0, giocatori: 0, contributi: 0 };
  try {
    const r = await fetch(indirizzo("api/numeri"), { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    return null;
  }
}

function disputa(d, conteggi) {
  const somma = new Map(d.opzioni.filter((o) => !["nessuna", "nonso"].includes(o.id)).map((o) => [o.id, 0]));
  for (const c of Object.values(conteggi.comuni)) {
    const r = c.r?.[d.id];
    if (!r) continue;
    for (const [id, n] of Object.entries(r)) if (somma.has(id)) somma.set(id, somma.get(id) + n);
  }
  const totale = [...somma.values()].reduce((a, b) => a + b, 0);
  const righe = d.opzioni
    .filter((o) => somma.has(o.id))
    .map((o) => ({ testo: o.testo, n: somma.get(o.id) }))
    .sort((a, b) => b.n - a.n);
  const corpo = totale < MINIMO
    ? `<p class="nota">Servono ancora un po' di risposte: per ora ${totale === 0 ? "nessuna" : totale === 1 ? "una sola" : numero(totale)}.</p>`
    : `<ul class="numeri-barre">${righe.map((r) => `
        <li><span class="numeri-voce" lang="scn">${escape(r.testo)}</span>
          <span class="barra" aria-hidden="true"><span style="width:${((100 * r.n) / totale).toFixed(1)}%"></span></span>
          <span class="numeri-quota">${percentuale(r.n / totale)}</span></li>`).join("")}</ul>
        <p class="nota">Su ${numero(totale)} risposte. <a href="${indirizzo(`mappe/${d.id}/`)}">La mappa, comune per comune</a></p>`;
  return `<section class="numeri-disputa"><h3>${escape(d.titolo)}</h3>${corpo}</section>`;
}

async function avvia() {
  const [conteggi, server, domande] = await Promise.all([caricaConteggi(), numeriServer(), carica("dati/domande.json")]);
  const elenco = Array.isArray(domande) ? domande : domande.domande;
  // «cresciuto fuori dalla Sicilia» e «all'estero» non sono comuni
  const comuni = Object.entries(conteggi.comuni).filter(([id, c]) => c.n > 0 && !id.startsWith("fuori")).length;
  let risposte = 0;
  for (const c of Object.values(conteggi.comuni)) {
    for (const r of Object.values(c.r || {})) for (const n of Object.values(r)) risposte += n;
  }
  const scatola = (n, testo) => `<div class="numeri-scatola"><b>${n === null ? "–" : numero(n)}</b><span>${testo}</span></div>`;
  const dispute = DISPUTE.map((id) => elenco.find((d) => d.id === id)).filter(Boolean);
  radice.querySelector("[data-contenuto]").innerHTML = `
    ${conteggi.online ? "" : `<p class="avviso">In questo momento non riesco a leggere i conteggi: riprova tra poco.</p>`}
    <div class="numeri-scatole">
      ${scatola(conteggi.totale, "quiz completati")}
      ${scatola(comuni, comuni === 1 ? "comune rappresentato" : "comuni rappresentati")}
      ${scatola(risposte, "risposte raccolte")}
      ${scatola(server ? server.partite : null, "partite di Unni si? nell'ultimo mese")}
      ${scatola(server ? server.contributi : null, "parole e proverbi dei visitatori")}
    </div>
    ${conteggi.totale < 30 ? `<p class="nota numeri-inizio">Siamo all'inizio: più persone fanno il quiz, più questi numeri diventano interessanti. <a href="${indirizzo("comuparri/")}">Fallo anche tu</a>.</p>` : ""}
    <h2>L'eterna disputa</h2>
    <p>Le risposte al quiz di tutta la Sicilia, messe insieme. Per vedere dove si dice cosa, ci sono le mappe.</p>
    <div class="numeri-dispute">${dispute.map((d) => disputa(d, conteggi)).join("")}</div>`;
}

if (radice) {
  avvia().catch((errore) => {
    console.error(errore);
    radice.querySelector("[data-contenuto]").innerHTML = `<p class="avviso">Non riesco a contare: ricarica la pagina tra poco.</p>`;
  });
}
