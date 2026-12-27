// Cunta puru tu: il modulo per proporre una parola o un proverbio, e l'elenco di quelli già pubblicati.
import { ANTEPRIMA, carica, escape, indirizzo } from "./base.js";
import { collegaRicerca } from "./cerca-comune.js";
import { dataScritta } from "./delgiorno.js";

const radice = document.querySelector("[data-cunta]");

async function invia(dati) {
  let r;
  try {
    r = await fetch(indirizzo("api/contributi"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(dati),
    });
  } catch {
    // il messaggio del browser («Failed to fetch») è in inglese e non aiuta nessuno
    throw new Error("Non riesco a collegarmi al sito: controlla la connessione e riprova. Il testo resta qui.");
  }
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok || !corpo.ok) throw new Error(corpo.messaggio || "Non sono riuscito a inviare la proposta: riprova tra poco.");
}

function collegaModulo() {
  const modulo = radice.querySelector("[data-modulo]");
  const esito = modulo.querySelector("[data-esito]");
  const campo = modulo.querySelector("#cunta-comune");
  const etichetta = modulo.querySelector("[data-etichetta-testo]");
  let comune = null;
  let ricerca = null; // arriva con l'elenco dei comuni: il resto del modulo funziona anche prima
  carica("dati/comuni.json").then(({ comuni }) => {
    ricerca = collegaRicerca({
      campo,
      lista: modulo.querySelector("#cunta-lista"),
      comuni,
      alla_scelta: (c) => {
        comune = c.id;
        campo.value = `${c.nome} (${c.prov})`;
        ricerca.chiudi();
      },
    });
  }).catch((errore) => console.error(errore));
  campo.addEventListener("input", () => {
    comune = null;
  });
  modulo.querySelectorAll('input[name="tipo"]').forEach((r) => r.addEventListener("change", () => {
    etichetta.textContent = r.value === "parola" ? "La parola, in siciliano" : "Il proverbio o il modo di dire, in siciliano";
  }));
  modulo.addEventListener("submit", async (e) => {
    e.preventDefault();
    esito.className = "messaggio";
    // anche il nome scritto per intero, senza toccare l'elenco, va bene
    if (!comune && campo.value.trim()) comune = ricerca?.esatto()?.id || null;
    const dati = {
      tipo: modulo.querySelector('input[name="tipo"]:checked').value,
      testo: modulo.testo.value.trim(),
      significato: modulo.significato.value.trim(),
      comune,
      sito: modulo.sito.value,
    };
    if (campo.value.trim() && !comune) {
      esito.textContent = "Scegli il comune dall'elenco che appare mentre scrivi, oppure lascia il campo vuoto.";
      esito.classList.add("errore");
      return campo.focus();
    }
    if (dati.testo.length < 2) {
      esito.textContent = dati.tipo === "parola" ? "Scrivi la parola." : "Scrivi il proverbio.";
      esito.classList.add("errore");
      return modulo.testo.focus();
    }
    if (dati.significato.length < 5) {
      esito.textContent = "Spiega in poche parole cosa vuol dire.";
      esito.classList.add("errore");
      return modulo.significato.focus();
    }
    if (ANTEPRIMA) {
      esito.textContent = "Nell'anteprima le proposte non si possono inviare.";
      return;
    }
    const bottone = modulo.querySelector('button[type="submit"]');
    bottone.disabled = true;
    try {
      await invia(dati);
      modulo.reset();
      comune = null;
      etichetta.textContent = "La parola, in siciliano";
      esito.textContent = "Grazie! La tua proposta comparirà qui sotto appena qualcuno l'avrà letta.";
      esito.classList.add("ok");
    } catch (errore) {
      esito.textContent = errore.message;
      esito.classList.add("errore");
    } finally {
      bottone.disabled = false;
    }
  });
}

async function mostraPubblicati() {
  const posto = radice.querySelector("[data-elenco]");
  if (ANTEPRIMA) {
    posto.innerHTML = `<p class="nota">Nell'anteprima l'elenco è vuoto.</p>`;
    return;
  }
  let elenco = [];
  try {
    const r = await fetch(indirizzo("api/contributi"), { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(String(r.status));
    elenco = (await r.json()).contributi || [];
  } catch {
    posto.innerHTML = `<p class="nota">In questo momento non riesco a caricare l'elenco.</p>`;
    return;
  }
  if (!elenco.length) {
    posto.innerHTML = `<p class="nota">Ancora niente: la prima proposta può essere la tua.</p>`;
    return;
  }
  const voce = (c) => `
    <li class="cunta-voce">
      <p class="cunta-testo" lang="scn">${escape(c.testo)}</p>
      <p>${escape(c.significato)}</p>
      <p class="nota">${[c.nome_comune, dataScritta(c.giorno, true)].filter(Boolean).map(escape).join(", ")}</p>
    </li>`;
  const gruppo = (tipo, titolo) => {
    const voci = elenco.filter((c) => c.tipo === tipo);
    return voci.length ? `<h3>${titolo}</h3><ul class="cunta-elenco">${voci.map(voce).join("")}</ul>` : "";
  };
  posto.innerHTML = gruppo("parola", "Parole") + gruppo("muttu", "Proverbi e modi di dire");
}

async function avvia() {
  collegaModulo();
  await mostraPubblicati();
}

if (radice) {
  avvia().catch((errore) => {
    console.error(errore);
    radice.querySelector("[data-elenco]").innerHTML = `<p class="avviso">Qualcosa non ha funzionato: ricarica la pagina tra poco.</p>`;
  });
}
