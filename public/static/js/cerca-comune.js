// Campo di ricerca dei comuni con suggerimenti (accessibile da tastiera).
// alla_scelta(comune, modo) riceve modo = "tastiera" (Invio) oppure "tocco" (clic o dito sull'elenco).
import { escape, normalizza } from "./base.js";

export function collegaRicerca({ campo, lista, comuni, alla_scelta, escludi = () => false, massimo = 8 }) {
  const indice = comuni.map((c) => ({ c, n: normalizza(c.nome), s: c.scn ? normalizza(c.scn) : "" }));
  let voci = [];
  let evidenziato = -1;
  let toccoInCorso = false; // un dito o il mouse premuto sull'elenco: il campo non deve chiuderlo
  const trova = (q) => indice.filter((x) => !escludi(x.c) && (x.n.includes(q) || (x.s && x.s.includes(q))));

  const chiudi = () => {
    lista.hidden = true;
    campo.setAttribute("aria-expanded", "false");
    campo.removeAttribute("aria-activedescendant");
  };
  const segna = () => {
    lista.querySelectorAll("li[data-id]").forEach((li, i) => li.setAttribute("aria-selected", String(i === evidenziato)));
    if (evidenziato >= 0) campo.setAttribute("aria-activedescendant", `${lista.id}-${voci[evidenziato].id}`);
  };
  const scegli = (c, modo) => {
    chiudi();
    alla_scelta(c, modo);
  };
  const aggiorna = () => {
    const q = normalizza(campo.value);
    if (!q) return chiudi();
    voci = trova(q)
      .sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || a.n.localeCompare(b.n, "it"))
      .slice(0, massimo)
      .map((x) => x.c);
    evidenziato = voci.length ? 0 : -1;
    lista.innerHTML = voci.length
      ? voci
          .map((c, i) => `<li id="${lista.id}-${c.id}" role="option" data-id="${c.id}" aria-selected="${i === evidenziato}">${escape(c.nome)}<span class="prov">${c.prov}</span></li>`)
          .join("")
      : `<li role="option" aria-disabled="true">Nessun comune trovato</li>`;
    lista.hidden = false;
    campo.setAttribute("aria-expanded", "true");
    segna();
  };

  campo.addEventListener("input", aggiorna);
  campo.addEventListener("keydown", (e) => {
    if (lista.hidden || !voci.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      evidenziato = (evidenziato + (e.key === "ArrowDown" ? 1 : -1) + voci.length) % voci.length;
      segna();
    } else if (e.key === "Enter") {
      e.preventDefault();
      scegli(voci[Math.max(0, evidenziato)], "tastiera");
    } else if (e.key === "Escape") {
      chiudi();
    }
  });
  // si sceglie al clic, non alla pressione: chi scorre l'elenco col dito non sceglie per sbaglio,
  // e il clic non «cade» su quello che c'è sotto quando l'elenco si chiude
  lista.addEventListener("pointerdown", (e) => {
    toccoInCorso = true;
    if (e.pointerType === "mouse") e.preventDefault(); // il campo resta attivo
  });
  lista.addEventListener("pointercancel", () => {
    toccoInCorso = false; // il gesto è diventato uno scorrimento
  });
  lista.addEventListener("click", (e) => {
    toccoInCorso = false;
    const li = e.target.closest("li[data-id]");
    if (li) scegli(comuni.find((c) => c.id === li.dataset.id), "tocco");
  });
  campo.addEventListener("blur", () => setTimeout(() => {
    if (!toccoInCorso) chiudi();
  }, 200));
  // un tocco fuori dal campo e dall'elenco lo chiude (anche se il campo aveva già perso il fuoco)
  const fuori = (e) => {
    if (!campo.isConnected) return document.removeEventListener("pointerdown", fuori);
    if (!lista.hidden && e.target !== campo && !lista.contains(e.target)) chiudi();
  };
  document.addEventListener("pointerdown", fuori);

  const testo = () => normalizza(campo.value.replace(/\s*\([A-Z]{2}\)\s*$/, ""));
  return {
    /** Il comune corrispondente esattamente al testo scritto, se c'è. */
    esatto() {
      const q = testo();
      return q ? comuni.find((c) => normalizza(c.nome) === q || (c.scn && normalizza(c.scn) === q)) || null : null;
    },
    /** Il comune, se il testo scritto (anche a metà) ne indica uno solo. */
    unico() {
      const q = testo();
      if (q.length < 3) return null;
      const trovati = trova(q);
      return trovati.length === 1 ? trovati[0].c : null;
    },
    chiudi,
  };
}
