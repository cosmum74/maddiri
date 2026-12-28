// Pagina della mappa di una domanda: la risposta più data in ogni comune.
import { carica, caricaConteggi, escape, numero, percentuale } from "./base.js";
import { creaMappa } from "./mappa.js";
import { creaModello } from "./modello.js";

const pagina = document.querySelector("[data-mappa-domanda]");
const vista = pagina.querySelector("[data-vista]");
const PROVINCE = { TP: "Trapani", PA: "Palermo", ME: "Messina", AG: "Agrigento", CL: "Caltanissetta", EN: "Enna", CT: "Catania", RG: "Ragusa", SR: "Siracusa" };
const MINIMO_RISPOSTE = 20; // sotto questa soglia mostriamo le ipotesi degli studi
const PESO_MINIMO = 1.5; // risposte (pesate) sotto cui un comune resta bianco
const COLORI = ["var(--serie-1)", "var(--serie-2)", "var(--serie-3)"];

async function avvia() {
  const id = pagina.dataset.mappaDomanda;
  const [config, dati, conteggi] = await Promise.all([carica("dati/domande.json"), carica("dati/comuni.json"), caricaConteggi()]);
  const comuni = dati.comuni;
  const domanda = config.domande.find((d) => d.id === id);
  const modello = creaModello({ comuni, domande: [domanda], conteggi });
  const m = modello.modelli.get(id);
  const conDati = m.raccolte >= MINIMO_RISPOSTE;

  // quante risposte per ogni opzione in tutta la Sicilia
  const totaliOpzioni = m.opz.map((_, k) => {
    let t = 0;
    for (let i = 0; i < comuni.length; i++) t += m.conti[i * m.K + k];
    return t;
  });
  // le tre opzioni da colorare: le più date (o tutte, se sono al massimo tre); il colore segue l'ordine dell'elenco
  let mostrate = m.opz.map((_, k) => k);
  if (m.K > 3) {
    const peso = conDati ? totaliOpzioni : m.opz.map((_, k) => (domanda.opzioni[k].zone || []).length);
    mostrate = mostrate.sort((a, b) => peso[b] - peso[a]).slice(0, 3).sort((a, b) => a - b);
  }
  const coloreDi = new Map(mostrate.map((k, i) => [k, COLORI[i]]));

  vista.innerHTML = "";
  if (!conDati && !m.conZone) {
    // nessuno studio dice dove si usano queste parole: la mappa si disegna solo con le risposte
    const mancano = MINIMO_RISPOSTE - m.raccolte;
    vista.insertAdjacentHTML("beforeend", `
      <div class="mappa-attesa">
        <p class="mappa-attesa-titolo">Questa mappa la disegnate voi</p>
        <p>Per questa domanda gli studi di dialettologia non dicono dove si usa ogni parola, quindi la mappa comparirà con le risposte dei giocatori. Ne servono almeno ${MINIMO_RISPOSTE}: ${m.raccolte ? `finora sono ${m.raccolte}, ne mancano ${mancano}` : "per ora non ne è arrivata nessuna"}.</p>
        <p>${domanda.gruppo === "extra" ? "È una delle domande extra: le trovi alla fine del quiz, dopo il risultato." : "Fai il quiz e porta il tuo paese sulla mappa."}</p>
        <div class="mappa-attesa-barra" aria-hidden="true"><span style="width:${Math.min(100, (100 * m.raccolte) / MINIMO_RISPOSTE)}%"></span></div>
      </div>`);
    return;
  } else if (!conDati) {
    vista.insertAdjacentHTML("beforeend", `<p class="avviso">Per ora la mappa mostra l'ipotesi degli studi di dialettologia: ${m.raccolte === 1 ? "c'è ancora una risposta sola" : `le risposte raccolte sono ancora ${m.raccolte}`}. Appena saranno abbastanza, i colori verranno dalle vostre risposte.</p>`);
  }

  const descrivi = (c) => {
    const i = modello.indice.get(c.id);
    const propri = m.totali[i];
    let testo = `<strong>${escape(c.nome)}</strong>`;
    if (propri > 0) {
      const parti = m.opz
        .map((_, k) => [k, m.conti[i * m.K + k]])
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${escape(domanda.opzioni[k].testo)} ${percentuale(v / propri)}`);
      testo += `${numero(propri)} ${propri === 1 ? "risposta" : "risposte"}: ${parti.join(", ")}`;
    } else if (conDati && m.peso[i] >= PESO_MINIMO) {
      testo += "Nessuna risposta da qui: colore stimato dai paesi vicini";
    } else if (conDati) {
      testo += "Ancora nessuna risposta";
    } else {
      testo += "Ipotesi degli studi";
    }
    return testo;
  };

  const mappa = await creaMappa(vista, {
    etichetta: `Mappa: la risposta più data in ogni comune alla domanda «${domanda.titolo}»`,
    descrivi,
  });
  mappa.colora((cid) => {
    const i = modello.indice.get(cid);
    const fonte = conDati ? m.quota : m.prior;
    if (conDati && m.peso[i] < PESO_MINIMO) return null;
    if (!conDati && !m.conZone) return null;
    let migliore = 0;
    for (let k = 1; k < m.K; k++) if (fonte[i * m.K + k] > fonte[i * m.K + migliore]) migliore = k;
    return coloreDi.get(migliore) || "var(--serie-altre)";
  });

  // legenda: colori per le opzioni mostrate, poi «altre» e «senza dati»
  const totale = totaliOpzioni.reduce((a, b) => a + b, 0);
  const voci = mostrate.map((k) => {
    const quota = totale ? ` <span class="nota">${percentuale(totaliOpzioni[k] / totale)}</span>` : "";
    return `<li><span class="campione" style="background:${coloreDi.get(k)}"></span><span lang="scn">${escape(domanda.opzioni[k].testo)}</span>${quota}</li>`;
  });
  if (m.K > 3) voci.push(`<li><span class="campione" style="background:var(--serie-altre)"></span>altre risposte</li>`);
  if (conDati || !m.conZone) voci.push(`<li><span class="campione vuoto"></span>poche risposte</li>`);
  vista.insertAdjacentHTML("beforeend", `<ul class="legenda">${voci.join("")}</ul>`);

  // tabella per provincia (anche per chi non distingue i colori)
  if (totale > 0) {
    const perProvincia = {};
    for (let i = 0; i < comuni.length; i++) {
      const p = comuni[i].prov;
      perProvincia[p] ??= new Array(m.K).fill(0);
      for (let k = 0; k < m.K; k++) perProvincia[p][k] += m.conti[i * m.K + k];
    }
    const intestazione = `<tr><th>Provincia</th><th>Risposte</th>${domanda.opzioni.map((o) => `<th lang="scn">${escape(o.testo)}</th>`).join("")}</tr>`;
    const righe = Object.keys(PROVINCE)
      .map((p) => {
        const v = perProvincia[p] || new Array(m.K).fill(0);
        const t = v.reduce((a, b) => a + b, 0);
        return `<tr><td>${PROVINCE[p]}</td><td>${numero(t)}</td>${v.map((x) => `<td>${t ? percentuale(x / t) : "–"}</td>`).join("")}</tr>`;
      })
      .join("");
    const sicilia = `<tr><td><b>Sicilia</b></td><td><b>${numero(totale)}</b></td>${totaliOpzioni.map((x) => `<td><b>${percentuale(x / totale)}</b></td>`).join("")}</tr>`;
    vista.insertAdjacentHTML(
      "beforeend",
      `<details class="vista-tabella"><summary>Vedi i numeri per provincia</summary>
        <div class="tabella-scorri"><table class="dati"><thead>${intestazione}</thead><tbody>${righe}${sicilia}</tbody></table></div>
        <p class="nota">Le percentuali sono calcolate su chi ha scelto una delle risposte elencate, senza contare «nessuna di queste» e «non lo so».</p>
      </details>`,
    );
  }
}

avvia().catch((errore) => {
  console.error(errore);
  vista.innerHTML = `<p class="avviso">Non riesco a caricare la mappa. Ricarica la pagina tra poco.</p>`;
});
