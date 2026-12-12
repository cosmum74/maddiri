// Geografia condivisa dal browser e dal server (functions/): proiezione delle mappe del sito,
// confini dei comuni, distanze e punteggio di Paisi. Niente dipendenze dal browser.

// ------------------------------------------------------------------ proiezione

// Trasversa di Mercatore centrata sulla Sicilia (lat 37,5°, lon 14°, ellissoide WGS84): è la
// proiezione usata da strumenti/prepara_dati.py per disegnare le mappe.
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const LAT0 = (37.5 * Math.PI) / 180;
const LON0 = (14 * Math.PI) / 180;
const rad = (g) => (g * Math.PI) / 180;
const gradi = (r) => (r * 180) / Math.PI;

function arcoMeridiano(phi) {
  return A * (
    (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi
    - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi)
    + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi)
    - ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi)
  );
}
const M0 = arcoMeridiano(LAT0);

/** Da latitudine e longitudine a metri sul piano della mappa (est, nord). */
export function trasversa(lat, lon) {
  const phi = rad(lat);
  const seno = Math.sin(phi);
  const N = A / Math.sqrt(1 - E2 * seno * seno);
  const T = Math.tan(phi) ** 2;
  const C = EP2 * Math.cos(phi) ** 2;
  const a = (rad(lon) - LON0) * Math.cos(phi);
  const x = N * (a + ((1 - T + C) * a ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * EP2) * a ** 5) / 120);
  const y = arcoMeridiano(phi) - M0 + N * Math.tan(phi) * (
    (a * a) / 2 + ((5 - T + 9 * C + 4 * C * C) * a ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * EP2) * a ** 6) / 720
  );
  return [x, y];
}

/** L'inverso di trasversa(): da metri a [lat, lon]. */
export function inversaTrasversa(x, y) {
  const m = M0 + y;
  const mu = m / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 = mu
    + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu)
    + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu)
    + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const seno = Math.sin(phi1);
  const C1 = EP2 * Math.cos(phi1) ** 2;
  const T1 = Math.tan(phi1) ** 2;
  const N1 = A / Math.sqrt(1 - E2 * seno * seno);
  const R1 = (A * (1 - E2)) / (1 - E2 * seno * seno) ** 1.5;
  const D = x / N1;
  const phi = phi1 - ((N1 * Math.tan(phi1)) / R1) * (
    (D * D) / 2
    - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4) / 24
    + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6) / 720
  );
  const lambda = LON0 + (
    D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5) / 120
  ) / Math.cos(phi1);
  return [gradi(phi), gradi(lambda)];
}

/**
 * Conversioni tra coordinate geografiche e unità della mappa del sito (public/dati/mappa.json).
 * `p` = { s, bx, by, spostamento, pelagie }: scala e origine ricavate da strumenti/genera_sito.py.
 * Sulla mappa le Pelagie sono spostate verso nord di `spostamento` unità (riquadro in basso a sinistra).
 */
export function proiettore(p) {
  return {
    /** Posizione vera sulla mappa (senza spostare le Pelagie). */
    versoMappa(lat, lon) {
      const [x, y] = trasversa(lat, lon);
      return [p.s * x + p.bx, -p.s * y + p.by];
    },
    /** Da unità di mappa (posizione vera) a [lat, lon]. */
    daMappa(x, y) {
      return inversaTrasversa((x - p.bx) / p.s, (p.by - y) / p.s);
    },
    spostamento: p.spostamento,
    pelagie: p.pelagie,
  };
}

// ------------------------------------------------------------------ confini

/** Anelli di un percorso SVG del sito («M x y l dx dy … z», anche più di uno), come liste piatte [x0, y0, x1, y1, …]. */
export function anelli(d) {
  const risultato = [];
  for (const pezzo of d.split("M")) {
    if (!pezzo.trim()) continue;
    const [inizio, resto = ""] = pezzo.split("l");
    const [x0, y0] = inizio.trim().split(/\s+/).map(Number);
    const passi = (resto.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    const punti = [x0, y0];
    let x = x0;
    let y = y0;
    for (let i = 0; i + 1 < passi.length; i += 2) {
      x += passi[i];
      y += passi[i + 1];
      punti.push(x, y);
    }
    if (punti.length >= 6) risultato.push(punti);
  }
  return risultato;
}

export function riquadro(listaAnelli) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of listaAnelli) {
    for (let i = 0; i < p.length; i += 2) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < y0) y0 = p[i + 1];
      if (p[i + 1] > y1) y1 = p[i + 1];
    }
  }
  return [x0, y0, x1, y1];
}

/** Il punto (x, y) è dentro gli anelli? (regola pari-dispari: i buchi restano fuori) */
export function dentro(listaAnelli, x, y) {
  let d = false;
  for (const p of listaAnelli) {
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i];
      const yi = p[i + 1];
      const xj = p[j];
      const yj = p[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
    }
  }
  return d;
}

/** Distanza (in unità di mappa) del punto dal bordo più vicino. */
export function distanzaDalBordo(listaAnelli, x, y) {
  let minimo = Infinity;
  for (const p of listaAnelli) {
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ax = p[j];
      const ay = p[j + 1];
      const dx = p[i] - ax;
      const dy = p[i + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (d < minimo) minimo = d;
    }
  }
  return minimo;
}

// ------------------------------------------------------------------ distanze e punti

const R_TERRA = 6371.0088;

/** Distanza in chilometri tra due punti { lat, lng }. */
export function km(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_TERRA * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const PUNTI_MASSIMI = 1000;

/**
 * Punti di un turno di Paisi: 1000 entro 100 metri, poi calano con la distanza
 * (circa 870 a 5 km, 750 a 10 km, 420 a 30 km, 240 a 50 km, 60 a 100 km). Senza segno: 0.
 */
export function punteggio(distanza) {
  if (distanza === null || distanza === undefined || !Number.isFinite(distanza)) return 0;
  if (distanza <= 0.1) return PUNTI_MASSIMI;
  return Math.round(PUNTI_MASSIMI * Math.exp(-distanza / 35));
}

/** Generatore pseudo-casuale con seme (lo stesso di base.js, qui per il server). */
export function casuale(seme) {
  let a = seme >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Riquadro geografico entro cui un segno sulla mappa è accettato (Sicilia e isole, con margine). */
export const LIMITI = { nord: 39.2, sud: 35.2, ovest: 11.6, est: 16.2 };

export function dentroLimiti(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= LIMITI.sud && lat <= LIMITI.nord && lng >= LIMITI.ovest && lng <= LIMITI.est;
}
