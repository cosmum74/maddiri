// Disegna la mappa della Sicilia con i 391 comuni.
import { carica, escape } from "./base.js";

const NS = "http://www.w3.org/2000/svg";

function crea(tag, attributi = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributi)) el.setAttribute(k, v);
  return el;
}

/**
 * Inserisce la mappa in `contenitore`.
 * descrivi(comune) -> HTML del riquadro che appare passando sopra un comune (facoltativo).
 */
export async function creaMappa(contenitore, { etichetta = "Mappa della Sicilia divisa per comuni", descrivi = null } = {}) {
  const [geo, dati] = await Promise.all([carica("dati/mappa.json"), carica("dati/comuni.json")]);
  const comuni = dati.comuni;
  const perId = new Map(comuni.map((c) => [c.id, c]));
  const [, , larghezza, altezza] = geo.viewBox;

  const cornice = document.createElement("div");
  cornice.className = "mappa-cornice";
  const svg = crea("svg", { viewBox: geo.viewBox.join(" "), class: "mappa-svg", role: "img", "aria-label": etichetta });
  const gruppoComuni = crea("g");
  const percorsi = new Map();
  for (const [id, d] of Object.entries(geo.comuni)) {
    const p = crea("path", { d, class: "comune" });
    p.dataset.id = id;
    gruppoComuni.append(p);
    percorsi.set(id, p);
  }
  const [rx, ry, rl, ra] = geo.riquadroPelagie;
  const riquadro = crea("rect", { x: rx, y: ry, width: rl, height: ra, class: "riquadro", rx: 8 });
  const testoRiquadro = crea("text", { x: rx, y: ry - 18, class: "riquadro-testo" });
  testoRiquadro.textContent = "Pelagie (spostate)";
  const gruppoPunti = crea("g");
  svg.append(
    gruppoComuni,
    crea("path", { d: geo.province, class: "province" }),
    crea("path", { d: geo.costa, class: "costa" }),
    riquadro,
    testoRiquadro,
    gruppoPunti,
  );
  cornice.append(svg);
  contenitore.append(cornice);

  // etichette e punti a grandezza costante sullo schermo, senza sovrapposizioni
  let segnati = [];
  function ridimensiona() {
    const scala = (svg.clientWidth || 600) / larghezza;
    const px = (n) => n / scala;
    testoRiquadro.style.fontSize = `${px(11)}px`;
    testoRiquadro.setAttribute("y", ry - px(6)); // la base del testo resta 6 pixel sopra il riquadro
    const occupati = segnati.map((s) => ({ x0: s.comune.x - px(6), x1: s.comune.x + px(6), y0: s.comune.y - px(6), y1: s.comune.y + px(6) }));
    const libero = (b) =>
      b.x0 >= 0 && b.x1 <= larghezza && b.y0 >= 0 && b.y1 <= altezza &&
      !occupati.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
    for (const s of segnati) {
      s.cerchio.setAttribute("r", px(s.grande ? 6.5 : 5));
      s.testo.style.fontSize = `${px(13)}px`;
      s.testo.style.strokeWidth = `${px(3.5)}px`;
      const l = s.testo.getComputedTextLength?.() || px(8 * s.testo.textContent.length);
      const h = px(13);
      const { x, y } = s.comune;
      // sopra e sotto il punto l'etichetta può scivolare di lato per restare dentro la mappa
      const centro = Math.min(Math.max(x, l / 2 + px(2)), larghezza - l / 2 - px(2));
      const posti = [
        { tx: x + px(9), ty: y + px(4.5), ancora: "start", b: { x0: x + px(8), x1: x + px(10) + l, y0: y - h * 0.6, y1: y + h * 0.5 } },
        { tx: x - px(9), ty: y + px(4.5), ancora: "end", b: { x0: x - px(10) - l, x1: x - px(8), y0: y - h * 0.6, y1: y + h * 0.5 } },
        { tx: centro, ty: y - px(10), ancora: "middle", b: { x0: centro - l / 2, x1: centro + l / 2, y0: y - px(10) - h, y1: y - px(8) } },
        { tx: centro, ty: y + px(10) + h * 0.8, ancora: "middle", b: { x0: centro - l / 2, x1: centro + l / 2, y0: y + px(8), y1: y + px(12) + h } },
        { tx: centro, ty: y - px(12) - h, ancora: "middle", b: { x0: centro - l / 2, x1: centro + l / 2, y0: y - px(12) - h * 2, y1: y - px(10) - h } },
        { tx: centro, ty: y + px(12) + h * 1.8, ancora: "middle", b: { x0: centro - l / 2, x1: centro + l / 2, y0: y + px(10) + h, y1: y + px(14) + h * 2 } },
      ];
      const scelto = posti.find((p) => libero(p.b)) ||
        posti.find((p) => p.b.x0 >= 0 && p.b.x1 <= larghezza) || posti[0];
      s.testo.setAttribute("x", scelto.tx);
      s.testo.setAttribute("y", scelto.ty);
      s.testo.setAttribute("text-anchor", scelto.ancora);
      occupati.push(scelto.b);
    }
  }
  if ("ResizeObserver" in window) new ResizeObserver(ridimensiona).observe(svg);
  // le etichette si misurano col carattere del sito: quando arriva, si ridispongono
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(ridimensiona);

  // riquadro informativo al passaggio del dito o del mouse
  if (descrivi) {
    const info = document.createElement("div");
    info.className = "suggerimento-mappa";
    info.hidden = true;
    cornice.append(info);
    let attivo = null;
    const mostra = (evento) => {
      const p = evento.target.closest?.(".comune");
      if (!p) return nascondi();
      if (attivo !== p) {
        attivo?.classList.remove("attivo");
        attivo = p;
        p.classList.add("attivo");
        gruppoComuni.append(p); // in primo piano, per vedere il bordo
        info.innerHTML = descrivi(perId.get(p.dataset.id));
      }
      info.hidden = false;
      const box = cornice.getBoundingClientRect();
      const x = evento.clientX - box.left;
      const y = evento.clientY - box.top;
      const l = info.offsetWidth;
      const a = info.offsetHeight;
      info.style.left = `${Math.max(4, Math.min(box.width - l - 4, x + 14 > box.width - l ? x - l - 14 : x + 14))}px`;
      info.style.top = `${Math.max(4, y - a - 12 < 0 ? y + 18 : y - a - 12)}px`;
    };
    const nascondi = () => {
      info.hidden = true;
      attivo?.classList.remove("attivo");
      attivo = null;
    };
    svg.addEventListener("pointermove", mostra);
    svg.addEventListener("pointerdown", mostra);
    svg.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse") nascondi();
    });
    const fuori = (e) => {
      if (!cornice.isConnected) return document.removeEventListener("pointerdown", fuori);
      if (!cornice.contains(e.target)) nascondi();
    };
    document.addEventListener("pointerdown", fuori);
  }

  return {
    svg,
    comuni,
    perId,
    /** colore(id) -> valore CSS di riempimento, oppure null per il colore di base */
    colora(colore) {
      for (const [id, p] of percorsi) {
        const c = colore(id);
        if (c) p.style.fill = c;
        else p.style.removeProperty("fill");
      }
    },
    /** Fa «accendere» i comuni uno dopo l'altro (ritardo(id) in secondi). */
    accendi(ritardo) {
      for (const [id, p] of percorsi) p.style.setProperty("--ritardo", `${ritardo(id)}s`);
      svg.classList.remove("accendi");
      void svg.getBoundingClientRect();
      svg.classList.add("accendi");
    },
    evidenzia(id) {
      for (const [k, p] of percorsi) p.classList.toggle("evidenza", k === id);
    },
    /** Punti con etichetta: [{ id, testo, grande }] */
    segna(lista) {
      gruppoPunti.replaceChildren();
      segnati = lista
        .filter((s) => perId.has(s.id))
        .map((s) => {
          const comune = perId.get(s.id);
          const cerchio = crea("circle", { cx: comune.x, cy: comune.y, class: "punto" });
          const testo = crea("text", { class: "punto-etichetta" });
          testo.textContent = s.testo ?? comune.nome;
          gruppoPunti.append(cerchio, testo);
          return { comune, cerchio, testo, grande: s.grande };
        });
      ridimensiona();
    },
    ridimensiona,
  };
}

/** Testo semplice per i riquadri informativi. */
export function riga(etichetta, valore) {
  return `<span>${escape(etichetta)}: ${escape(valore)}</span><br>`;
}
