// /api/paisi/partita, /api/paisi/turno, /api/paisi/tentativo, /api/paisi/classifica — vedi lib/paisi.js
import { gestisci } from "../../../lib/paisi.js";

export const onRequest = (contesto) => gestisci(contesto);
