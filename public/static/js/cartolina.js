// La cartolina del risultato: un'immagine da mandare su WhatsApp o dove si vuole, disegnata nel
// browser (niente server). Formato 4:5, come le foto dei social, con le riggiole in alto e in basso.
import { carica, escape } from "./base.js";

const L = 1080;
const A = 1350;
const FASCIA = 72;
// gli stessi colori del sito, tema chiaro: sabbia, carbone, blu mare, terracotta, ocra
const C = {
  carta: "#fbefda",
  smalto2: "#eecfa2",
  inchiostro: "#2a2420",
  inchiostro2: "#5e5043",
  cobalto: "#16609a",
  ocra: "#f0b22a",
  verdeRiggiola: "#23996f",
  terracotta: "#d4532a",
  costa: "#9dafb8",
  verde: "#3aa273",
  giallo: "#f0b22a",
  arancio: "#a15a16",
  rosso: "#651818",
  vuoto: "#f6dfbd",
};
/** I sei passi della mappa di calore del quiz. */
export const CALORE = ["#cee2f6", "#a4c7e8", "#78a8d6", "#5089be", "#2d6a9f", "#174b75"];
const RIGGIOLE = [
  "M0 0h12A12 12 0 0 1 0 12zM40 0v12A12 12 0 0 1 28 0zM40 40H28a12 12 0 0 1 12-12zM0 40V28a12 12 0 0 1 12 12zM20 9l11 11-11 11L9 20z",
  "M0 0h10L0 10zM40 0v10L30 0zM40 40H30l10-10zM0 40V30l10 10zM30 20a10 10 0 1 1-20 0a10 10 0 1 1 20 0z",
  "M16 0h8v16h16v8H24v16h-8V24H0v-8h16z",
  "M20 3l17 17-17 17L3 20z",
];
const COLORI_FASCIA = [C.cobalto, C.ocra, C.cobalto, C.verdeRiggiola, C.cobalto, C.ocra, C.cobalto, C.terracotta, C.ocra, C.cobalto];
const LARGHEZZA_TESTO = L - 160;

const serif = (px) => `400 ${px}px "Young Serif", Georgia, serif`;
const sans = (px, peso = 500) => `${peso} ${px}px "Hanken Grotesk", system-ui, sans-serif`;

function fascia(ctx, y, lato) {
  const n = Math.ceil(L / lato);
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(i * lato, y);
    ctx.scale(lato / 40, lato / 40);
    ctx.fillStyle = COLORI_FASCIA[i % COLORI_FASCIA.length];
    ctx.fillRect(0, 0, 40, 40);
    ctx.fillStyle = C.carta;
    ctx.fill(new Path2D(RIGGIOLE[i % 4]));
    if (i % 4 === 3) {
      ctx.fillStyle = COLORI_FASCIA[i % COLORI_FASCIA.length];
      ctx.fill(new Path2D("M20 12l8 8-8 8-8-8z"));
    }
    if (i % 4 === 2) {
      ctx.fillStyle = COLORI_FASCIA[i % COLORI_FASCIA.length];
      ctx.fillRect(17, 17, 6, 6);
    }
    ctx.restore();
  }
}

/** Divide il testo in righe che stanno nella larghezza della cartolina. */
function righe(ctx, testo, font, massimo) {
  ctx.font = font;
  const out = [];
  let riga = "";
  for (const p of String(testo).split(/\s+/)) {
    const prova = riga ? `${riga} ${p}` : p;
    if (ctx.measureText(prova).width > LARGHEZZA_TESTO && riga) {
      out.push(riga);
      riga = p;
    } else riga = prova;
  }
  if (riga) out.push(riga);
  return out.slice(0, massimo);
}

/** La dimensione più grande (tra massimo e minimo) con cui il testo sta su una riga sola. */
function misuraAdatta(ctx, testo, massimo, minimo) {
  for (let px = massimo; px > minimo; px -= 4) {
    ctx.font = serif(px);
    if (ctx.measureText(testo).width <= LARGHEZZA_TESTO) return px;
  }
  return minimo;
}

/** Il rettangolo che contiene la costa: il percorso è fatto di «M x y» seguiti da passi relativi «l». */
function riquadroCosta(costa) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const pezzo of costa.split("M")) {
    const numeri = pezzo.match(/-?\d+(\.\d+)?/g)?.map(Number);
    if (!numeri || numeri.length < 2) continue;
    let [x, y] = numeri;
    for (let i = 0; i < numeri.length; i += 2) {
      if (i > 0) {
        x += numeri[i];
        y += numeri[i + 1] ?? 0;
      }
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return [x0, y0, x1, y1];
}

async function disegnaIsola(ctx, dati, y, altezza) {
  const mappa = await carica("dati/mappa.json");
  const [x0, y0, x1, y1] = riquadroCosta(mappa.costa);
  const scala = Math.min(LARGHEZZA_TESTO / (x1 - x0), altezza / (y1 - y0));
  ctx.save();
  ctx.translate((L - (x1 - x0) * scala) / 2 - x0 * scala, y - y0 * scala);
  ctx.scale(scala, scala);
  const costa = new Path2D(mappa.costa);
  ctx.fillStyle = C.smalto2;
  ctx.fill(costa);
  for (const { id, colore } of dati.comuni || []) {
    if (!mappa.comuni[id]) continue;
    const forma = new Path2D(mappa.comuni[id]);
    ctx.fillStyle = colore || C.cobalto;
    ctx.fill(forma);
    // un filo bianco tra un comune e l'altro, come nella mappa del sito
    ctx.strokeStyle = C.carta;
    ctx.lineWidth = 1.2 / scala;
    ctx.stroke(forma);
  }
  ctx.strokeStyle = C.costa;
  ctx.lineWidth = 2 / scala;
  ctx.stroke(costa);
  if (dati.segno) {
    ctx.beginPath();
    ctx.arc(dati.segno.x, dati.segno.y, 15 / scala, 0, 2 * Math.PI);
    ctx.fillStyle = C.ocra;
    ctx.fill();
    ctx.lineWidth = 6 / scala;
    ctx.strokeStyle = C.carta;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Disegna la cartolina e restituisce il canvas. `dati`: gioco, sottotitolo, risultato, riga,
 * quadratini (verde/giallo/arancio/rosso/vuoto), isola {comuni: [{id, colore}], segno: {x, y}}, indirizzo.
 */
export async function disegnaCartolina(dati) {
  if (document.fonts?.load) {
    await Promise.all([
      document.fonts.load('400 80px "Young Serif"'),
      document.fonts.load('600 40px "Hanken Grotesk"'),
    ]).catch(() => {});
  }
  const canvas = document.createElement("canvas");
  canvas.width = L;
  canvas.height = A;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = C.carta;
  ctx.fillRect(0, 0, L, A);
  fascia(ctx, 0, FASCIA);
  fascia(ctx, A - FASCIA, FASCIA);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  // prima si misura tutto, poi si disegna centrato nello spazio tra le riggiole e l'indirizzo
  const blocchi = [];
  const testo = (t, font, px, colore, prima, { massimo = 2, interlinea = 1.2 } = {}) => {
    const r = righe(ctx, t, font, massimo);
    blocchi.push({
      prima,
      altezza: px + (r.length - 1) * px * interlinea,
      disegna: (y) => {
        ctx.font = font;
        ctx.fillStyle = colore;
        r.forEach((riga, i) => ctx.fillText(riga, L / 2, y + i * px * interlinea));
      },
    });
  };
  // senza l'isola c'è più posto: tutto un po' più grande, così la cartolina non resta vuota
  const grande = !dati.isola;
  testo("Maddiri", serif(grande ? 52 : 44), grande ? 52 : 44, C.cobalto, 0);
  const pxGioco = misuraAdatta(ctx, dati.gioco, grande ? 92 : 76, 60);
  testo(dati.gioco, serif(pxGioco), pxGioco, C.inchiostro, grande ? 40 : 30);
  if (dati.sottotitolo) testo(dati.sottotitolo, sans(grande ? 42 : 36), grande ? 42 : 36, C.inchiostro2, 18);
  if (dati.isola) {
    const altezza = 420;
    blocchi.push({ prima: 44, altezza, disegna: (y) => disegnaIsola(ctx, dati.isola, y, altezza) });
  }
  const px = misuraAdatta(ctx, dati.risultato, grande ? 156 : 100, 64);
  testo(dati.risultato, serif(px), px, C.cobalto, grande ? 84 : 40, { interlinea: 1.05 });
  if (dati.quadratini?.length) {
    const n = dati.quadratini.length;
    const spazio = 20;
    const lato = Math.min(104, Math.floor((LARGHEZZA_TESTO - (n - 1) * spazio) / n));
    const totale = n * lato + (n - 1) * spazio;
    blocchi.push({
      prima: 64,
      altezza: lato,
      disegna: (y) => {
        dati.quadratini.forEach((colore, i) => {
          ctx.fillStyle = C[colore] || C.vuoto;
          const x = (L - totale) / 2 + i * (lato + spazio);
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, y, lato, lato, 12);
          else ctx.rect(x, y, lato, lato);
          ctx.fill();
        });
      },
    });
  }
  if (dati.riga) testo(dati.riga, sans(grande ? 46 : 40), grande ? 46 : 40, C.inchiostro, grande ? 64 : 44, { interlinea: 1.25 });

  const yIndirizzo = A - FASCIA - 44 - 36;
  const alto = FASCIA + 56;
  const spazioLibero = yIndirizzo - 48 - alto;
  const totale = blocchi.reduce((t, b) => t + b.prima + b.altezza, 0);
  let y = alto + Math.max(0, (spazioLibero - totale) / 2);
  for (const b of blocchi) {
    y += b.prima;
    await b.disegna(y);
    y += b.altezza;
  }
  ctx.font = sans(36, 600);
  ctx.fillStyle = C.cobalto;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(dati.indirizzo.replace(/^https?:\/\//, "").replace(/\/$/, ""), L / 2, yIndirizzo);
  return canvas;
}

/**
 * Collega un pulsante «Crea la cartolina»: al clic disegna l'immagine e la mostra nel `posto`,
 * con i pulsanti per mandarla (dal telefono) o scaricarla. `dati` è una funzione: i valori si
 * leggono al momento del clic.
 */
export function collegaCartolina(bottone, posto, dati) {
  if (!bottone || !posto) return;
  let link = null;
  bottone.addEventListener("click", async () => {
    bottone.disabled = true;
    try {
      const d = dati();
      const nomeFile = d.nomeFile || "maddiri.png";
      const canvas = await disegnaCartolina(d);
      const blob = await new Promise((ok) => {
        canvas.toBlob(ok, "image/png");
      });
      const file = new File([blob], nomeFile, { type: "image/png" });
      const condivisibile = Boolean(navigator.canShare?.({ files: [file] }));
      if (link) URL.revokeObjectURL(link);
      link = URL.createObjectURL(blob);
      posto.innerHTML = `
        <figure class="cartolina">
          <img src="${canvas.toDataURL("image/png")}" width="${L}" height="${A}" alt="${escape(`La cartolina con il risultato: ${d.gioco}, ${d.risultato}.`)}">
          <figcaption class="bottoni">
            ${condivisibile ? `<button type="button" class="bottone" data-manda>Manda la cartolina</button>` : ""}
            <a class="bottone${condivisibile ? " secondario" : ""}" href="${link}" download="${escape(nomeFile)}">Scarica la cartolina</a>
          </figcaption>
          ${!condivisibile && matchMedia("(pointer: coarse)").matches ? `<p class="nota">Se non si salva, tieni premuto sull'immagine e scegli «Salva immagine».</p>` : ""}
        </figure>`;
      posto.querySelector("[data-manda]")?.addEventListener("click", async () => {
        try {
          await navigator.share({ files: [file], text: d.indirizzo });
        } catch {
          /* condivisione annullata */
        }
      });
      const piano = matchMedia("(prefers-reduced-motion: reduce)").matches;
      posto.querySelector(".cartolina").scrollIntoView({ block: "nearest", behavior: piano ? "auto" : "smooth" });
    } catch (errore) {
      console.error(errore);
      posto.innerHTML = `<p class="avviso">Non sono riuscito a creare la cartolina su questo browser.</p>`;
    } finally {
      bottone.disabled = false;
    }
  });
}
