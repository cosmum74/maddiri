// Paisi con Google: Street View per guardarsi intorno e una mappa di Google per il segno.
// Le regole di Google chiedono una mappa di Google accanto a Street View (non la nostra), e il
// marchio e i crediti di Google restano sempre visibili.

let caricamento = null;
let problema = null; // funzione da chiamare se Google rifiuta la chiave

function caricaGoogle(chiave) {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (!caricamento) {
    caricamento = new Promise((ok, ko) => {
      const nome = "__paisiGooglePronto";
      const scadenza = setTimeout(() => ko(new Error("Google Maps non risponde")), 20000);
      window[nome] = () => {
        clearTimeout(scadenza);
        ok();
      };
      // Google chiama questa funzione quando la chiave non vale per questo sito
      window.gm_authFailure = () => problema?.("chiave");
      const script = document.createElement("script");
      const parametri = new URLSearchParams({ key: chiave, v: "weekly", language: "it", region: "IT", loading: "async", callback: nome });
      script.src = `https://maps.googleapis.com/maps/api/js?${parametri}`;
      script.async = true;
      script.onerror = () => {
        clearTimeout(scadenza);
        ko(new Error("Google Maps non si carica"));
      };
      document.head.append(script);
    }).catch((errore) => {
      caricamento = null;
      throw errore;
    });
  }
  return caricamento;
}

const SICILIA = { north: 38.82, south: 36.62, west: 12.38, east: 15.68 };
// L'isola principale, da Capo Lilibeo a Capo Peloro e da Capo Passero a Capo Rasocolmo: nella mappa
// del segno la riempie tutta; per le isole minori si sposta la mappa.
const ISOLA = { north: 38.3, south: 36.64, west: 12.42, east: 15.66 };
// in basso un po' di più: c'è la striscia con i crediti di Google
const MARGINI_ISOLA = { top: 6, right: 6, bottom: 16, left: 6 };
const MARGINE = 48; // pixel liberi attorno ai segni quando la mappa li inquadra
const STILE = [
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];

/**
 * Prepara Street View e la mappa. alSegno({lat, lng}) viene chiamata a ogni segno sulla mappa;
 * alProblema(tipo) se Google smette di funzionare (per esempio chiave non valida).
 */
export async function creaMotore({ config, vista, mappa, alSegno, alProblema }) {
  problema = alProblema;
  await caricaGoogle(config.chiave);
  const [{ Map, OverlayView, Polyline }, { StreetViewPanorama }, { LatLngBounds, ControlPosition, event }] = await Promise.all([
    google.maps.importLibrary("maps"),
    google.maps.importLibrary("streetView"),
    google.maps.importLibrary("core"),
  ]);

  /** Segnaposto disegnato da noi (cerchio colorato), sopra la mappa di Google. */
  class Segnaposto extends OverlayView {
    constructor(classe) {
      super();
      this.div = document.createElement("div");
      this.div.className = `segnaposto ${classe}`;
      this.posizione = null;
    }
    onAdd() {
      this.getPanes().floatPane.append(this.div);
    }
    draw() {
      const punto = this.posizione && this.getProjection()?.fromLatLngToDivPixel(this.posizione);
      if (!punto) return;
      this.div.style.left = `${punto.x}px`;
      this.div.style.top = `${punto.y}px`;
    }
    onRemove() {
      this.div.remove();
    }
    metti(posizione) {
      this.posizione = posizione;
      if (this.getMap() !== carta) this.setMap(carta);
      else this.draw();
    }
  }

  const carta = new Map(mappa, {
    center: { lat: 37.55, lng: 14.1 },
    zoom: 7,
    minZoom: 6,
    maxZoom: 19,
    disableDefaultUI: true,
    zoomControl: true,
    clickableIcons: false,
    gestureHandling: "greedy",
    draggableCursor: "crosshair",
    // Niente «restriction» (i limiti in cui si può spostare la mappa): quando la mappa è piccola e
    // poco ingrandita Google blocca il centro a metà dei limiti, e poi fitBounds cambia solo lo zoom.
    // La risposta finiva così sempre tra Canicattì e Caltanissetta, invece che sul posto vero.
    styles: STILE,
    // zoom anche a metà tra due livelli: così la Sicilia riempie la scatola, qualunque misura abbia
    isFractionalZoomEnabled: true,
  });
  carta.fitBounds(ISOLA, MARGINI_ISOLA);

  let bloccata = false;
  const mio = new Segnaposto("segno");
  let disegnati = []; // segnaposti e linee della risposta o del riepilogo

  carta.addListener("click", (evento) => {
    if (bloccata || !evento.latLng) return;
    mio.metti(evento.latLng);
    alSegno({ lat: evento.latLng.lat(), lng: evento.latLng.lng() });
  });

  function linea(da, a) {
    return new Polyline({
      map: carta,
      path: [da, a],
      clickable: false,
      strokeOpacity: 0,
      icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.9, strokeColor: "#2a2420", strokeWeight: 3, scale: 3 }, offset: "0", repeat: "12px" }],
    });
  }

  function pulisci() {
    for (const d of disegnati) d.setMap(null);
    disegnati = [];
    mio.setMap(null);
  }

  // I punti da tenere in vista nella risposta e nel riepilogo. Quando la scatola della mappa cambia
  // misura (da piccola a grande, o se si gira il telefono) si inquadrano di nuovo.
  let inquadratura = null;
  let rinvio = 0;

  /** Margini per fitBounds: in alto si lascia libera la barra del turno, che sta sopra la mappa. */
  function margini() {
    const barra = mappa.closest(".scena")?.querySelector(".scena-barra");
    const r = barra?.getBoundingClientRect();
    const coperto = r?.height ? Math.max(0, r.bottom - mappa.getBoundingClientRect().top) : 0;
    return { top: coperto + MARGINE, right: MARGINE, bottom: MARGINE, left: MARGINE };
  }

  function applicaInquadratura() {
    if (!inquadratura) return;
    const { punti, zoomSeUno } = inquadratura;
    if (punti.length === 1) {
      carta.setCenter(punti[0]);
      carta.setZoom(zoomSeUno);
      return;
    }
    const limiti = new LatLngBounds();
    for (const p of punti) limiti.extend(p);
    carta.fitBounds(limiti, margini());
    // se il segno è quasi sul posto vero, non ingrandire fino ai singoli palazzi
    event.addListenerOnce(carta, "idle", () => {
      if (carta.getZoom() > 15) carta.setZoom(15);
    });
  }

  function inquadra(punti, zoomSeUno = 10) {
    inquadratura = { punti, zoomSeUno };
    applicaInquadratura();
    // Google a volte nota in ritardo la nuova misura della scatola: si inquadra ancora una volta
    clearTimeout(rinvio);
    rinvio = setTimeout(applicaInquadratura, 450);
  }

  function smettiDiInquadrare() {
    inquadratura = null;
    clearTimeout(rinvio);
  }

  // Durante il turno l'isola riempie la mappa, piccola o ingrandita che sia. Se però il giocatore
  // l'ha già spostata o ingrandita, la sua vista resta com'è.
  let turnoInCorso = false;
  let vistaNostra = null; // zoom e centro subito dopo l'ultima volta che abbiamo inquadrato l'isola

  function inquadraIsola() {
    vistaNostra = null;
    carta.fitBounds(ISOLA, MARGINI_ISOLA);
    event.addListenerOnce(carta, "idle", () => {
      const c = carta.getCenter();
      vistaNostra = { zoom: carta.getZoom(), lat: c.lat(), lng: c.lng() };
    });
  }

  function vistaIntatta() {
    if (!vistaNostra) return true;
    const c = carta.getCenter();
    return (
      Math.abs(carta.getZoom() - vistaNostra.zoom) < 0.01 &&
      Math.abs(c.lat() - vistaNostra.lat) < 1e-4 &&
      Math.abs(c.lng() - vistaNostra.lng) < 1e-4
    );
  }

  function adattaIsola() {
    if (turnoInCorso && vistaIntatta()) inquadraIsola();
  }

  // Quando la scatola cambia misura (si ingrandisce sotto il mouse, si gira il telefono) si inquadra
  // di nuovo: subito dopo, e ancora una volta poco più tardi, se Google ha notato la misura in ritardo.
  new ResizeObserver(() => {
    clearTimeout(rinvio);
    if (inquadratura) {
      rinvio = setTimeout(applicaInquadratura, 150);
    } else if (turnoInCorso && vistaIntatta()) {
      rinvio = setTimeout(() => {
        adattaIsola();
        rinvio = setTimeout(adattaIsola, 350);
      }, 100);
    }
  }).observe(mappa);

  let panorama = null;
  let partenza = null;

  return {
    nome: "google",

    /** Vero se in questa pagina Street View si è già caricato (Google conta un caricamento per ogni panorama creato). */
    caricato: () => panorama !== null,

    /** Mostra il posto in Street View; si risolve quando l'immagine c'è (o dopo 15 secondi comunque). */
    mostraLuogo({ pano, direzione }) {
      partenza = { pano, direzione };
      const pov = { heading: direzione || 0, pitch: 0 };
      if (!panorama) {
        // un solo panorama per tutta la partita: Google conta un caricamento per ogni panorama creato
        panorama = new StreetViewPanorama(vista, {
          pano,
          pov,
          zoom: 0,
          addressControl: false,
          showRoadLabels: false,
          fullscreenControl: false,
          motionTracking: false,
          motionTrackingControl: false,
          enableCloseButton: false,
          imageDateControl: false,
          linksControl: true,
          panControl: true,
          zoomControl: true,
          clickToGo: true,
          // a destra in basso c'è la nostra mappa: i comandi di Street View vanno a sinistra, sopra il logo
          panControlOptions: { position: ControlPosition.LEFT_BOTTOM },
          zoomControlOptions: { position: ControlPosition.LEFT_BOTTOM },
        });
      } else {
        panorama.setPano(pano);
        panorama.setPov(pov);
        panorama.setZoom(0);
      }
      return new Promise((ok, ko) => {
        const inizio = Date.now();
        const controlla = () => {
          const stato = panorama.getStatus?.();
          if (panorama.getPano() === pano && stato === "OK") return ok();
          if (panorama.getPano() === pano && stato && stato !== "OK") return ko(new Error(`Street View: ${stato}`));
          if (Date.now() - inizio > 15000) return ok();
          setTimeout(controlla, 120);
        };
        controlla();
      });
    },

    /** Riporta Street View al punto di partenza del turno. */
    tornaAllaPartenza() {
      if (!panorama || !partenza) return;
      panorama.setPano(partenza.pano);
      panorama.setPov({ heading: partenza.direzione || 0, pitch: 0 });
      panorama.setZoom(0);
    },

    preparaMappa() {
      pulisci();
      smettiDiInquadrare();
      bloccata = false;
      turnoInCorso = true;
      carta.setOptions({ draggableCursor: "crosshair" });
      inquadraIsola();
    },

    blocca() {
      bloccata = true;
      carta.setOptions({ draggableCursor: null });
    },

    mostraRisposta({ segno, vero }) {
      pulisci();
      bloccata = true;
      turnoInCorso = false;
      const giusto = new Segnaposto("vero");
      giusto.metti(vero);
      disegnati.push(giusto);
      if (segno) {
        const tuo = new Segnaposto("segno");
        tuo.metti(segno);
        disegnati.push(tuo, linea(segno, vero));
        inquadra([segno, vero]);
      } else {
        inquadra([vero], 10);
      }
    },

    mostraRiepilogo(tentativi) {
      pulisci();
      bloccata = true;
      turnoInCorso = false;
      const punti = [];
      for (const t of tentativi) {
        if (!t.vero) continue;
        const giusto = new Segnaposto("vero piccolo");
        giusto.metti(t.vero);
        disegnati.push(giusto);
        punti.push(t.vero);
        if (t.lat !== null && t.lat !== undefined) {
          const segno = { lat: t.lat, lng: t.lng };
          const tuo = new Segnaposto("segno piccolo");
          tuo.metti(segno);
          disegnati.push(tuo, linea(segno, t.vero));
          punti.push(segno);
        }
      }
      if (punti.length) {
        inquadra(punti, 9);
      } else {
        smettiDiInquadrare();
        carta.fitBounds(SICILIA, 0);
      }
    },
  };
}
