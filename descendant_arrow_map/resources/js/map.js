/* Map of the ancestors or descendants, with arrows leading away from the main person. Names and places are always inserted as text, never as HTML. */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const config = JSON.parse($('vk-config').textContent);
  const T = config.texte;
  const SVG = 'http://www.w3.org/2000/svg';

  // The darker, the closer to the main person (steps checked for sufficient contrast)
  const FARBEN = ['#65006c', '#811389', '#9931a1', '#b24ab9', '#cb63d2', '#e57bec'];
  const ABSTAND = 80;       // minimum distance of two places in pixels, closer ones are grouped
  const FAECHER = 17;       // distance of parallel arrows at their centre
  const NEBENEINANDER = [14, 6, 3, 2, 1]; // maximum number of arrows between two places …
  const IM_BILD = 36;       // … next step if there were more than this number in view
  const HOECHSTENS_IM_BILD = 150; // more arrows are neither readable nor fast: the closest generations win
  const WICHTIG = .25;      // from this share of the whole on, a person always belongs to the initial view
  const MAX_ZOOM = 19;

  const farbe = g => FARBEN[Math.min(Math.max(g, 1), FARBEN.length) - 1];
  const text = (muster, ...werte) => werte.reduce((t, w, i) => t.replace('%' + (i + 1) + '$s', () => w), muster).replace('%s', () => werte[0]);
  const nummer = g => text(T.nummer, g);
  const el = (name, klasse, inhalt) => { const e = document.createElement(name); if (klasse) e.className = klasse; if (inhalt !== undefined) e.textContent = inhalt; return e; };
  const svg = (name, werte, eltern) => { const e = document.createElementNS(SVG, name); for (const k in werte) e.setAttribute(k, werte[k]); if (eltern) eltern.appendChild(e); return e; };

  let personen = [], orte = [], nachStelle = new Map(); // “s” is the position: 1 = main person, then generation by generation
  let weiter = new Set();   // positions with further persons behind them
  let grenze = 4, ersatzErlaubt = true, fokus = null, fokusWeg = null;
  let punkte = [], strecken = [], stufen = [];
  let selbstBewegt = false, eigeneBewegung = false;
  let haupt = null;         // main person {x: XREF, n: name, j: lifespan}
  let pfad = [];            // previous main persons, for the way back
  let wunsch = 4;           // selected generations; a new main person may have fewer
  let anfrage = 0;
  let mehr = false;         // the server left out further generations

  // ------------------------------------------------------------------ Map

  const karte = webtrees.buildLeafletJsMap('vk-karte', config.karte, e => { e.preventDefault(); selbstBewegt = false; alleZeigen(); });
  karte.setView([50.5, 9], 5);
  karte.createPane('vkpfeile').style.zIndex = 450;
  const flaeche = svg('svg', {class: 'vk-svg leaflet-zoom-hide', width: 1, height: 1}, karte.getPane('vkpfeile'));
  const hinweis = L.tooltip({direction: 'top', className: 'vk-tooltip', opacity: 1, offset: [0, -8]});

  // Button at the bottom left: number of places outside the view; shows them on click
  const aussen = el('button', 'vk-aussen');
  aussen.type = 'button'; aussen.hidden = true;
  // … and a note if there are too many arrows to show them all
  const zuviele = el('div', 'vk-aussen vk-zuviele', T.zuviele);
  zuviele.hidden = true;
  const Ecke = L.Control.extend({options: {position: 'bottomleft'}, onAdd: () => { const d = el('div', 'vk-ecke'); d.append(zuviele, aussen); L.DomEvent.disableClickPropagation(d); return d; }});
  karte.addControl(new Ecke());
  aussen.addEventListener('click', () => { selbstBewegt = true; bewegen(() => karte.flyToBounds(rahmen(punkte), {padding: [60, 50], maxZoom: 12, duration: .6})); });

  // ------------------------------------------------------------------ Selected individuals and connections

  const ereignis = p => p.o && p.o.ort !== null ? p.o : (ersatzErlaubt && p.e && p.e.ort !== null ? p.e : (p.o || (ersatzErlaubt ? p.e : null)));
  const vor = p => p.v ? nachStelle.get(p.v) : null; // one step closer to the main person
  const ortVon = p => { const e = ereignis(p); return e ? e.ort : null; };

  /** If someone has no place, the arrow starts at the next person with a place on the way to the main person (dashed). */
  function vorherMitOrt(p) {
    let luecke = !!p.l;
    for (let q = vor(p); q; q = vor(q)) {
      if (ortVon(q) !== null) return {q, luecke};
      luecke = true;
    }
    return null;
  }

  /** Share of the whole: ancestors 1/2 for each parent, 1/4 for each grandparent, …; descendants the same share for each child */
  function anteile() {
    const kinder = new Map();
    for (const p of personen) kinder.set(p.v, (kinder.get(p.v) || 0) + 1);
    for (const p of personen) p.w = config.nachfahren ? (p.v ? vor(p).w / kinder.get(p.v) : 1) : 2 ** -p.g;
  }

  function auswahlBilden() {
    const sichtbar = personen.filter(p => p.g <= grenze);
    const jeOrt = new Map(), gesehen = new Map();
    strecken = [];

    for (const p of sichtbar) {
      const ort = ortVon(p);
      if (ort === null) continue;
      if (!jeOrt.has(ort)) jeOrt.set(ort, []);
      jeOrt.get(ort).push(p);

      const von = vorherMitOrt(p);
      if (!von) continue;
      // Marriages between relatives: the same connection has several positions, draw it once
      const schluessel = von.q.x + '>' + p.x + '>' + p.g;
      const alt = gesehen.get(schluessel);
      if (alt) { alt.stellen.push(p.s); continue; }
      const s = {von: von.q, nach: p, luecke: von.luecke, g: p.g, a: ortVon(von.q), b: ort, stellen: [p.s]};
      gesehen.set(schluessel, s);
      strecken.push(s);
    }

    punkte = [...jeOrt].map(([ort, leute]) => ({ort, leute, start: leute.some(p => p.s === 1), zahl: new Set(leute.map(p => p.x)).size, gewicht: leute.reduce((n, p) => n + p.w, 0)}));
    // Important places first: they keep their position and absorb the others nearby. See anteile() for the
    // weight: the closest generations separate first when zooming in.
    punkte.sort((a, b) => (b.start - a.start) || (b.gewicht - a.gewicht) || (b.zahl - a.zahl) || (a.ort - b.ort));
    stufen = [];
  }

  /**
   * Group the places for a zoom level. Zooming in only adds places, none of them jumps away: each level takes over
   * the main places of the previous one and adds those which are far enough apart by now.
   */
  function gruppen(zoom) {
    if (stufen[zoom]) return stufen[zoom];
    const anker = zoom > 0 ? gruppen(zoom - 1).map(g => g.haupt) : [];
    const lage = new Map(punkte.map(p => [p, karte.project([orte[p.ort].lat, orte[p.ort].lon], zoom)]));
    const naechster = p => {
      let bester = null, d = Infinity;
      for (const a of anker) { const w = lage.get(a).distanceTo(lage.get(p)); if (w < d) { d = w; bester = a; } }
      return [bester, d];
    };
    const drin = new Set(anker);
    for (const p of punkte) if (!drin.has(p) && naechster(p)[1] >= ABSTAND) { anker.push(p); drin.add(p); }
    const g = new Map(anker.map(a => [a, {haupt: a, teile: [a]}]));
    for (const p of punkte) if (!drin.has(p)) g.get(naechster(p)[0]).teile.push(p);
    const ergebnis = [...g.values()];
    for (const x of ergebnis) {
      x.leute = x.teile.flatMap(t => t.leute);
      x.zahl = new Set(x.leute.map(p => p.x)).size;
      x.start = x.teile.some(t => t.start);
      x.gen = Math.min(...x.leute.map(p => p.g));
    }
    return stufen[zoom] = ergebnis;
  }

  // ------------------------------------------------------------------ Drawing

  /** “1”, “2–4”, “1, 3” */
  function bereiche(gens) {
    const g = [...new Set(gens)].sort((a, b) => a - b), teile = [];
    for (let i = 0; i < g.length; i++) {
      let j = i;
      while (g[j + 1] === g[j] + 1) j++;
      teile.push(j === i ? nummer(g[i]) : j === i + 1 ? nummer(g[i]) + ', ' + nummer(g[j]) : nummer(g[i]) + '–' + nummer(g[j]));
      i = j;
    }
    return teile.length > 3 ? nummer(g[0]) + '–' + nummer(g[g.length - 1]) : teile.join(', ');
  }

  /** Split a bundle into as many arrows as fit side by side: one per person (descendants: one for all children of a parent), else one per generation, else neighbouring generations together */
  function zerlegen(buendel, platz) {
    buendel.sort((a, b) => a.g - b.g || a.stellen[0] - b.stellen[0]);
    const einzeln = new Map();
    for (const s of buendel) { const k = config.nachfahren ? s.von.x + '>' + s.g : s; if (!einzeln.has(k)) einzeln.set(k, []); einzeln.get(k).push(s); }
    if (einzeln.size <= platz) return [...einzeln.values()];
    const jeGen = new Map();
    for (const s of buendel) { if (!jeGen.has(s.g)) jeGen.set(s.g, []); jeGen.get(s.g).push(s); }
    const gens = [...jeGen.values()];
    if (gens.length <= platz) return gens;
    const teile = [];
    for (let i = 0; i < platz; i++) teile.push(gens.slice(Math.floor(i * gens.length / platz), Math.floor((i + 1) * gens.length / platz)).flat());
    return teile;
  }

  const kreuzt = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const flaecheVon = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

  function zeichnen() {
    hinweis.remove();
    const zoom = Math.min(MAX_ZOOM, Math.max(0, Math.round(karte.getZoom())));
    const alle = gruppen(zoom);
    const gruppeVon = new Map();
    alle.forEach(g => { g.pt = karte.latLngToLayerPoint([orte[g.haupt.ort].lat, orte[g.haupt.ort].lon]); g.r = Math.min(18, 10 + 0.8 * Math.sqrt(g.zahl)); g.im = karte.getBounds().contains([orte[g.haupt.ort].lat, orte[g.haupt.ort].lon]); g.teile.forEach(t => gruppeVon.set(t.ort, g)); });

    // Insert everything at once at the end: webtrees observes every single change of the page.
    const ebenePfeile = svg('g', {}), ebeneOrte = svg('g', {}), ebeneSchilder = svg('g', {});

    // Visible section
    const oben = karte.containerPointToLayerPoint([0, 0]), groesse = karte.getSize();
    const sicht = {x: oben.x, y: oben.y, w: groesse.x, h: groesse.y};
    const draussen = punkte.filter(p => !karte.getBounds().contains([orte[p.ort].lat, orte[p.ort].lon])).length;
    aussen.hidden = draussen === 0;
    aussen.textContent = (draussen === 1 ? T.ortAussen : text(T.orteAussen, draussen)) + ' – ' + T.alles;

    // Areas covered by the buttons of the map are occupied.
    const ecke = karte.getContainer().getBoundingClientRect();
    const belegt = [...karte.getContainer().querySelectorAll('.leaflet-control'), $('vk-pfad')].map(k => k.getBoundingClientRect()).filter(k => k.width)
      .map(k => ({x: oben.x + k.x - ecke.x - 4, y: oben.y + k.y - ecke.y - 4, w: k.width + 8, h: k.height + 8}));
    for (const g of alle) belegt.push({x: g.pt.x - g.r - 3, y: g.pt.y - g.r - 3, w: 2 * g.r + 6, h: 2 * g.r + 6});

    // Bundle the connections by pair of groups
    const paare = new Map();
    for (const s of strecken) {
      const a = gruppeVon.get(s.a), b = gruppeVon.get(s.b);
      if (a === b) continue;
      const imFokus = !fokusWeg || s.stellen.some(n => fokusWeg.has(n));
      const k = a.haupt.ort + '>' + b.haupt.ort + (imFokus ? '' : '-');
      if (!paare.has(k)) paare.set(k, {a, b, imFokus, liste: []});
      paare.get(k).liste.push(s);
    }

    const schilder = [];
    // Faded arrows first, then long before short: short ones are on top and can still be clicked.
    const folge = [...paare.values()].map(p => ({...p, laenge: p.a.pt.distanceTo(p.b.pt)})).sort((p, q) => (p.imFokus - q.imFokus) || (q.laenge - p.laenge));
    const ersteGen = p => Math.min(...p.liste.map(s => s.g));
    const grundbogen = p => Math.min(p.laenge < 160 ? 24 : 0.15 * p.laenge, 48);
    const platz = p => Math.max(1, 1 + Math.floor((0.42 * p.laenge - grundbogen(p)) / FAECHER));
    const sichtbare = folge.filter(p => abschnitt(p.a.pt, p.b.pt, sicht, 48));
    const imBild = sichtbare.filter(p => p.imFokus);
    const hoechstens = NEBENEINANDER.find(n => imBild.reduce((summe, p) => summe + zerlegen(p.liste, Math.min(n, platz(p))).length, 0) <= IM_BILD) || 1;
    const zeigen = new Set([...sichtbare].sort((p, q) => (q.imFokus - p.imFokus) || (ersteGen(p) - ersteGen(q))).slice(0, HOECHSTENS_IM_BILD));
    zuviele.hidden = zeigen.size === sichtbare.length;
    for (const p of folge) {
      if (!zeigen.has(p)) continue;
      const grund = grundbogen(p);
      const teile = p.imFokus ? zerlegen(p.liste, Math.min(hoechstens, platz(p))) : [p.liste];
      teile.forEach((liste, i) => { const s = pfeil(ebenePfeile, p, liste, grund + i * FAECHER, sicht); if (s) schilder.push(s); });
    }

    for (const g of alle) ortszeichen(ebeneOrte, g);
    // Label short arrows first, they have the least space to give way.
    schilder.sort((a, b) => a.laenge - b.laenge).forEach(s => schild(ebeneSchilder, s, belegt));
    for (const g of [...alle].sort((a, b) => (b.start - a.start) || (b.haupt.gewicht - a.haupt.gewicht))) ortsname(ebeneOrte, g, belegt, sicht);
    flaeche.replaceChildren(ebenePfeile, ebeneOrte, ebeneSchilder);
  }

  /** Which part (0 … 1) of the line A–B is inside the view plus margin? */
  function abschnitt(A, B, sicht, rand) {
    let t0 = 0, t1 = 1;
    for (const [k, weite] of [['x', sicht.w], ['y', sicht.h]]) {
      const d = B[k] - A[k], von = sicht[k] - rand, bis = sicht[k] + weite + rand;
      if (Math.abs(d) < 1e-6) { if (A[k] < von || A[k] > bis) return null; continue; }
      const u = (von - A[k]) / d, v = (bis - A[k]) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 < t1 ? [t0, t1] : null;
  }

  const ringradius = g => g.r + (g.teile.length > 1 ? 8 : 4);

  /** Curve from one person to the next, away from the main person. It always bends to the right, so there and back do not overlap. */
  function pfeil(ebene, p, liste, bogen, sicht) {
    const A = p.a.pt, B = p.b.pt, L0 = p.laenge;
    const n = {x: -(B.y - A.y) / L0, y: (B.x - A.x) / L0};
    const an = t => ({x: A.x + (B.x - A.x) * t + n.x * 4 * t * (1 - t) * bogen, y: A.y + (B.y - A.y) * t + n.y * 4 * t * (1 - t) * bogen});
    const entlang = t => { const x = B.x - A.x + n.x * 4 * (1 - 2 * t) * bogen, y = B.y - A.y + n.y * 4 * (1 - 2 * t) * bogen, l = Math.hypot(x, y); return {x: x / l, y: y / l}; };

    const breite = Math.min(7, 2.4 + 0.9 * Math.log2(liste.length + 1));
    const kopf = 11 + breite * 1.7;
    let t0 = Math.min(0.3, ringradius(p.a) / L0), t1 = 1 - Math.min(0.3, ringradius(p.b) / L0);
    const spitzeT = t1;

    // Draw the visible part only: when zoomed in, arrows are millions of pixels long.
    const stueck = abschnitt(A, B, sicht, bogen + 40);
    if (!stueck) return null;
    t0 = Math.max(t0, stueck[0]); t1 = Math.min(t1, stueck[1]);
    if (t0 >= t1) return null;

    const gen = Math.min(...liste.map(s => s.g));
    const f = farbe(gen);
    const zielSichtbar = t1 === spitzeT;
    const ende = zielSichtbar ? Math.max(t0, t1 - kopf * 0.7 / L0) : t1;

    const teil = [];
    const schritte = Math.max(2, Math.min(40, Math.ceil((ende - t0) * L0 / 14)));
    for (let i = 0; i <= schritte; i++) { const q = an(t0 + (ende - t0) * i / schritte); teil.push(q.x.toFixed(1) + ' ' + q.y.toFixed(1)); }
    const d = 'M' + teil.join('L');

    const g = svg('g', {class: 'vk-pfeil' + (p.imFokus ? '' : ' vk-blass'), 'data-gen': liste.map(s => s.g).join(',')}, ebene);
    const spitze = (t, k) => {
      const q = an(t), r = entlang(Math.max(0, t - k / 2 / L0));
      const x = q.x - r.x * k, y = q.y - r.y * k, w = k * 0.46;
      return `M${q.x.toFixed(1)} ${q.y.toFixed(1)}L${(x - r.y * w).toFixed(1)} ${(y + r.x * w).toFixed(1)}L${(x + r.x * k * 0.25).toFixed(1)} ${(y + r.y * k * 0.25).toFixed(1)}L${(x + r.y * w).toFixed(1)} ${(y - r.x * w).toFixed(1)}Z`;
    };
    const spitzen = zielSichtbar ? [spitze(t1, kopf)] : [];
    const strich = {d, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'};
    svg('path', {...strich, class: 'vk-saum', 'stroke-width': breite + 3.5}, g);
    const linie = svg('path', {...strich, stroke: f, 'stroke-width': breite}, g);
    if (liste.every(s => s.luecke)) { linie.setAttribute('stroke-dasharray', `${breite * 2.6} ${breite * 2.4}`); g.classList.add('vk-luecke'); }
    for (const s of spitzen) { svg('path', {d: s, class: 'vk-saum', 'stroke-width': 3.5, 'stroke-linejoin': 'round'}, g); svg('path', {d: s, fill: f, class: 'vk-spitze'}, g); }
    svg('path', {...strich, class: 'vk-treffer', 'stroke-width': Math.max(18, breite + 10)}, g);
    if (!p.imFokus) return null;
    bedienbar(g, () => streckenText(liste), () => streckenListe(liste), () => an((t0 + t1) / 2));

    return {g, liste, gen, f, an, n, entlang, spitze, kopf, laenge: L0, t0, t1, zielSichtbar, sicht, text: bereiche(liste.map(s => s.g))};
  }

  const messfeld = document.createElement('canvas').getContext('2d');
  const textbreite = (t, schrift) => { messfeld.font = schrift; return messfeld.measureText(t).width; };
  const SCHRIFT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

  /** Label with the generation, near the centre of the visible part and without covering others if possible */
  function schild(ebene, s, belegt) {
    const sichtbar = (s.t1 - s.t0) * s.laenge;
    const voll = text(T.kurz, s.text);
    const passt = textbreite(voll, '700 12px ' + SCHRIFT) + 14 < sichtbar * 0.62;
    const inhalt = passt ? voll : s.text;
    const w = textbreite(inhalt, '700 12px ' + SCHRIFT) + 13, h = 19;
    let bester = null, wenigste = Infinity;
    // On short arrows, keep the label away from the arrowhead.
    for (const u of s.laenge < 150 ? [.4, .32, .48, .24, .56, .64] : [.5, .42, .58, .34, .66, .26, .74, .18, .82]) {
      const t = s.t0 + (s.t1 - s.t0) * u, q = s.an(t), r = s.entlang(t);
      // If the arrow is hardly longer than the label, put it next to the arrow. Otherwise it would hide the arrow.
      if (Math.abs(r.x) * w + Math.abs(r.y) * h > 0.4 * sichtbar) {
        const weg = Math.abs(s.n.x) * w / 2 + Math.abs(s.n.y) * h / 2 - 1;
        q.x += s.n.x * weg; q.y += s.n.y * weg;
      }
      const kasten = {x: q.x - w / 2, y: q.y - h / 2, w, h};
      let kosten = 0;
      for (const b of belegt) kosten += flaecheVon(kasten, b);
      // The label should be completely in view, even if the arrow is not.
      if (kasten.x < s.sicht.x || kasten.y < s.sicht.y || kasten.x + w > s.sicht.x + s.sicht.w || kasten.y + h > s.sicht.y + s.sicht.h) kosten += 400;
      if (kosten < wenigste) { wenigste = kosten; bester = {t, q, kasten}; if (kosten === 0) break; }
    }
    belegt.push({x: bester.kasten.x - 1, y: bester.kasten.y - 1, w: w + 2, h: h + 2});
    const g = svg('g', {class: 'vk-schild', 'data-text': s.text}, ebene);
    // If the target is outside the view, an arrowhead next to the label shows the direction.
    if (!s.zielSichtbar) {
      const r = s.entlang(bester.t), weit = Math.min(w / 2 / Math.max(.01, Math.abs(r.x)), h / 2 / Math.max(.01, Math.abs(r.y))) + s.kopf + 3;
      const d = s.spitze(Math.min(1, bester.t + weit / s.laenge), s.kopf);
      svg('path', {d, class: 'vk-saum', 'stroke-width': 3.5}, g); svg('path', {d, fill: s.f}, g);
    }
    svg('rect', {x: bester.kasten.x.toFixed(1), y: bester.kasten.y.toFixed(1), width: w.toFixed(1), height: h, rx: 9.5, fill: '#fff', stroke: s.f, 'stroke-width': 2}, g);
    svg('text', {x: bester.q.x.toFixed(1), y: (bester.q.y + 4.2).toFixed(1), 'text-anchor': 'middle', class: 'vk-schild-text'}, g).textContent = inhalt;
    bedienbar(g, () => streckenText(s.liste), () => streckenListe(s.liste), () => bester.q, s.g);
  }

  function ortszeichen(ebene, g) {
    const f = farbe(g.gen);
    const e = svg('g', {class: 'vk-ort' + (g.start ? ' vk-start' : '') + (fokusWeg && !g.leute.some(p => fokusWeg.has(p.s)) ? ' vk-blass' : ''), 'data-ort': orte[g.haupt.ort].kurz, 'data-teile': g.teile.length, tabindex: 0, role: 'button', 'aria-label': ortsText(g).join(', ')}, ebene);
    // Double ring: a group of several places.
    if (g.teile.length > 1) svg('circle', {cx: g.pt.x, cy: g.pt.y, r: g.r + 4.5, fill: 'none', stroke: '#fff', 'stroke-width': 4}, e), svg('circle', {cx: g.pt.x, cy: g.pt.y, r: g.r + 4.5, fill: 'none', stroke: f, 'stroke-width': 1.6}, e);
    svg('circle', {cx: g.pt.x, cy: g.pt.y, r: g.r, fill: g.start ? '#ffd84d' : '#fff', stroke: f, 'stroke-width': 3}, e);
    svg('text', {x: g.pt.x, y: g.pt.y + 4.4, 'text-anchor': 'middle', class: 'vk-zahl'}, e).textContent = g.zahl;
    const bei = () => ({x: g.pt.x, y: g.pt.y - g.r});
    bedienbar(e, () => ortsText(g), g.teile.length > 1 ? () => { hinweis.remove(); bewegen(() => karte.flyToBounds(rahmen(g.teile), {padding: [70, 70], maxZoom: 14, duration: .6})); selbstBewegt = true; } : () => ortsListe(g), bei);
    e.addEventListener('keydown', x => { if (x.key === 'Enter' || x.key === ' ') { x.preventDefault(); e.dispatchEvent(new MouseEvent('click', {bubbles: true})); } });
  }

  function ortsname(ebene, g, belegt, sicht) {
    const lang = orte[g.haupt.ort].kurz;
    const name = (lang.length > 24 ? lang.slice(0, 22).trimEnd() + '…' : lang) + (g.teile.length > 1 ? ' +' + (g.teile.length - 1) : '');
    const w = textbreite(name, '600 12.5px ' + SCHRIFT) + 4, h = 15, r = g.r + (g.teile.length > 1 ? 7 : 3);
    const stellen = [[0, r + h / 2 + 1, 'middle'], [r + w / 2 + 2, 0, 'middle'], [-r - w / 2 - 2, 0, 'middle'], [0, -r - h / 2 - 1, 'middle']];
    for (const [dx, dy] of stellen) {
      const kasten = {x: g.pt.x + dx - w / 2, y: g.pt.y + dy - h / 2, w, h};
      if (belegt.some(b => kreuzt(kasten, b))) continue;
      if (g.im && (kasten.x < sicht.x || kasten.x + w > sicht.x + sicht.w || kasten.y < sicht.y || kasten.y + h > sicht.y + sicht.h)) continue;
      belegt.push(kasten);
      svg('text', {x: (g.pt.x + dx).toFixed(1), y: (g.pt.y + dy + 4).toFixed(1), 'text-anchor': 'middle', class: 'vk-name' + (fokusWeg && !g.leute.some(p => fokusWeg.has(p.s)) ? ' vk-blass' : '')}, ebene).textContent = name;
      return;
    }
  }

  // ------------------------------------------------------------------ Tooltips and popups

  function bedienbar(element, kurztext, klick, stelle, verwandt) {
    const inhalt = () => { const d = el('div'); kurztext().forEach((z, i) => d.appendChild(el(i ? 'div' : 'strong', '', z))); return d; };
    const ort = () => { const q = stelle(); return karte.layerPointToLatLng([q.x, q.y]); };
    element.addEventListener('pointerenter', e => { if (e.pointerType === 'touch') return; (verwandt || element).classList.add('vk-an'); hinweis.setLatLng(ort()).setContent(inhalt()).addTo(karte); });
    element.addEventListener('pointerleave', () => { (verwandt || element).classList.remove('vk-an'); hinweis.remove(); });
    element.addEventListener('click', e => {
      e.stopPropagation(); hinweis.remove();
      const inhalt = klick();
      if (inhalt) L.popup({maxWidth: 330, maxHeight: 300, minWidth: 210}).setLatLng(ort()).setContent(inhalt).openOn(karte);
    });
  }

  const kurzOrt = p => { const e = ereignis(p); return e ? (e.ort !== null ? orte[e.ort].kurz : e.name) : ''; };
  const kuerzen = (liste, n) => liste.length <= n ? liste : liste.slice(0, n - 1).concat(text(T.weitere, liste.length - n + 1));

  function streckenText(liste) {
    const titel = text(T.generation, bereiche(liste.map(s => s.g)));
    return [titel, ...kuerzen(liste.map(s => s.von.n + ' → ' + s.nach.n), 7), ...(liste.some(s => s.luecke) ? [T.uebersprungen] : [])];
  }

  function ortsText(g) {
    const kopf = orte[g.haupt.ort].name;
    const zahl = g.zahl === 1 ? T.person : text(T.personen, g.zahl);
    const gens = g.leute.filter(p => p.g > 0).map(p => p.g);
    const zeilen = [g.start ? T.start + ': ' + nachStelle.get(1).n : zahl];
    if (gens.length) zeilen.push(text(T.generation, bereiche(gens)));
    if (g.teile.length === 1) return [kopf, ...zeilen];
    return [text(T.orte, g.teile.length), ...zeilen, ...kuerzen(g.teile.map(t => orte[t.ort].kurz + ' (' + t.zahl + ')'), 7), T.hinein];
  }

  function streckenListe(liste) {
    const d = el('div', 'vk-fenster');
    d.appendChild(el('strong', '', text(T.generation, bereiche(liste.map(s => s.g)))));
    for (const s of liste) {
      const z = el('div', 'vk-zeile');
      z.append(personKnopf(s.von), hauptKnopf(s.von) || '', el('span', 'vk-klein', ' ' + kurzOrt(s.von) + ' '), el('span', '', '→ '), personKnopf(s.nach), hauptKnopf(s.nach) || '', el('span', 'vk-klein', ' ' + kurzOrt(s.nach) + ' · ' + text(T.kurz, nummer(s.g))));
      if (s.luecke) z.appendChild(el('div', 'vk-klein', T.uebersprungen));
      d.appendChild(z);
    }
    return d;
  }

  function ortsListe(g) {
    const d = el('div', 'vk-fenster'), gesehen = new Set();
    d.appendChild(el('strong', '', orte[g.haupt.ort].name));
    for (const p of [...g.leute].sort((a, b) => a.s - b.s)) {
      if (gesehen.has(p.x)) continue;
      gesehen.add(p.x);
      const z = el('div', 'vk-zeile');
      z.append(personKnopf(p), el('div', 'vk-klein', (p.g ? text(T.kurz, nummer(p.g)) + ' · ' + p.r : T.start) + ' · ' + ereignisText(p)));
      const k = hauptKnopf(p, true);
      if (k) z.appendChild(k);
      d.appendChild(z);
    }
    return d;
  }

  function personKnopf(p) {
    const k = el('button', 'vk-person', p.n);
    k.type = 'button'; k.title = text(T.linie, p.n);
    k.addEventListener('click', () => waehlen(p.s));
    return k;
  }

  /** Button “Make main person”: only if the map continues from there */
  function hauptKnopf(p, mitText) {
    if (p.s === 1 || !(p.m || weiter.has(p.s))) return null;
    const k = el('button', 'vk-zuhaupt' + (mitText ? ' vk-mittext' : ''));
    k.type = 'button'; k.title = text(T.alsHauptName, p.n); k.setAttribute('aria-label', k.title);
    const bild = svg('svg', {viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true'}, k);
    svg('circle', {cx: 8, cy: 8, r: 6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6}, bild);
    svg('circle', {cx: 8, cy: 8, r: 2.6, fill: 'currentColor'}, bild);
    if (mitText) k.appendChild(document.createTextNode(T.alsHaupt));
    k.addEventListener('click', () => hauptWerden(p.x));
    return k;
  }

  const ereignisText = p => { const e = ereignis(p); return e ? e.art + (e.jahr ? ' ' + e.jahr : '') : ''; };

  // ------------------------------------------------------------------ List

  function listeZeigen() {
    const liste = document.createDocumentFragment();
    let gen = -1, block = null;
    for (const p of personen) {
      if (p.g > grenze) continue;
      if (p.g !== gen) {
        gen = p.g;
        const titel = el('h3', 'vk-gentitel');
        const punkt = el('span', 'vk-punkt'); punkt.style.background = gen ? farbe(gen) : '#ffd84d';
        titel.append(punkt, document.createTextNode(gen ? text(T.generation, nummer(gen)) : T.start));
        block = el('ul', 'vk-gruppe');
        liste.append(titel, block);
      }
      const e = ereignis(p), aufKarte = e && e.ort !== null;
      const li = el('li', 'vk-karte-person' + (aufKarte ? '' : ' vk-ohne') + (fokus === p.s ? ' vk-gewaehlt' : ''));
      li.dataset.stelle = p.s;
      if (p.b) { const b = el('img'); b.src = p.b; b.alt = ''; b.loading = 'lazy'; b.width = 40; b.height = 40; li.appendChild(b); }
      const t = el('div', 'vk-angaben');
      // Descendants: “grandson” alone does not say whose child he is.
      if (p.g) t.append(el('div', 'vk-klein', p.r + (config.nachfahren && p.g > 1 && !p.l ? ' · ' + text(T.kindVon, vor(p).n) : '')));
      if (aufKarte) t.append(personKnopf(p)); else t.append(el('span', 'vk-name-ohne', p.n));
      const seite = el('a', 'vk-zurseite', '↗'); seite.href = p.u; seite.title = text(T.zurPerson, p.n); seite.setAttribute('aria-label', seite.title);
      t.append(document.createTextNode(' '), seite);
      t.append(el('div', 'vk-klein', e ? ereignisText(p) + ' · ' + e.name + (aufKarte ? '' : ' – ' + T.ohneLage) : (p.j ? p.j + ' · ' : '') + T.ohneOrt));
      li.appendChild(t);
      const k = hauptKnopf(p);
      if (k) li.appendChild(k);
      block.appendChild(li);
      if (!p.g && haupt.eltern && haupt.eltern.length) block.appendChild(hinauf());
    }
    $('vk-liste').replaceChildren(liste);
  }

  /** Descendants: the map grows by going up to the parents of the main person. */
  function hinauf() {
    const li = el('li', 'vk-hinauf');
    li.appendChild(el('span', 'vk-klein', T.eltern));
    for (const q of haupt.eltern) {
      const k = el('button', 'vk-zuhaupt vk-mittext', '↑ ' + q.n);
      k.type = 'button'; k.title = text(T.alsHauptName, q.n);
      k.addEventListener('click', () => hauptWerden(q.x));
      li.appendChild(k);
    }
    return li;
  }

  // ------------------------------------------------------------------ Selection, view, controls

  /**
   * The initial view leaves out a few remote places, because they would shrink everything else to a single point.
   * This is limited to 8 % of the persons and never affects a share of 1/4 or more: parents, grandparents, one of up to four children. The button at the bottom left shows everything.
   */
  function kern() {
    const zoom = l => karte.getBoundsZoom(rahmen(l), false, L.point(120, 100));
    const gesamt = punkte.reduce((n, p) => n + p.zahl, 0);
    const mitte = L.latLng(orte[punkte[0].ort].lat, orte[punkte[0].ort].lon);
    const rest = punkte.map(p => ({p, d: mitte.distanceTo([orte[p.ort].lat, orte[p.ort].lon])})).sort((a, b) => b.d - a.d).map(x => x.p);
    let bester = [...rest], z = zoom(rest), weg = 0;
    for (const p of [...rest]) {
      if (p.start || p.leute.some(q => q.w >= WICHTIG)) continue;
      weg += p.zahl;
      if (weg > Math.max(1, 0.08 * gesamt)) break;
      rest.splice(rest.indexOf(p), 1);
      const neu = zoom(rest);
      if (neu > z) { z = neu; bester = [...rest]; }
    }
    return bester;
  }

  const rahmen = teile => L.latLngBounds(teile.map(t => [orte[t.ort].lat, orte[t.ort].lon]));
  function bewegen(tun) { eigeneBewegung = true; tun(); }

  function ausschnitt(teile, sanft) {
    if (!teile.length) return;
    const o = {padding: [60, 50], maxZoom: 12, animate: sanft};
    bewegen(() => karte.fitBounds(rahmen(teile), o));
  }

  function waehlen(stelle) {
    karte.closePopup();
    if (fokus === stelle || stelle === 1) { alleZeigen(); return; }
    fokus = stelle; fokusWeg = new Set();
    for (let q = nachStelle.get(stelle); q; q = vor(q)) fokusWeg.add(q.s);
    const p = nachStelle.get(stelle);
    $('vk-auswahl').hidden = false;
    $('vk-alle').textContent = '✕ ' + text(T.linie, p.n) + ' – ' + T.alle;
    $('vk-haupt').textContent = text(T.alsHauptName, p.n);
    $('vk-haupt').hidden = hauptKnopf(p) === null;
    listeZeigen(); zeichnen();
    ausschnitt(punkte.filter(t => t.leute.some(q => fokusWeg.has(q.s))), true);
    const li = document.querySelector('.vk-gewaehlt');
    if (li) { const s = document.querySelector('.vk-seite'); s.scrollTo({top: li.offsetTop - s.clientHeight / 3, behavior: 'smooth'}); }
  }

  function fokusAus() { fokus = null; fokusWeg = null; $('vk-auswahl').hidden = true; }

  function alleZeigen() {
    fokusAus();
    karte.closePopup();
    listeZeigen(); zeichnen();
    if (punkte.length) ausschnitt(kern(), true);
  }

  function neu(sanft) {
    if (fokus !== null && nachStelle.get(fokus).g > grenze) fokusAus();
    auswahlBilden();
    $('vk-gen').value = grenze; $('vk-gen-zahl').textContent = grenze;
    $('vk-weniger').disabled = grenze <= 1; $('vk-mehr').disabled = grenze >= +$('vk-gen').max;
    const da = personen.filter(p => p.g <= grenze), mit = da.filter(p => ortVon(p) !== null);
    const zaehle = l => new Set(l.map(p => p.x)).size;
    const tiefste = Math.max(0, ...da.map(p => p.g));
    const allein = !personen.some(p => p.g > 0);
    $('vk-stand').textContent = mit.length ? text(T.mitOrt, zaehle(mit), zaehle(da)) + (tiefste ? ', ' + text(T.bis, nummer(tiefste)) : '') + '.' + (allein ? ' ' + T.allein : '') : (allein ? T.allein : T.leer);
    $('vk-mehr-hinweis').hidden = !(mehr && grenze === +$('vk-gen').max);
    $('vk-mehr-hinweis').textContent = text(T.mehr, nummer(tiefste));
    listeZeigen(); zeichnen();
    if (!selbstBewegt && fokus === null && punkte.length) ausschnitt(kern(), !!sanft);
    const adresse = new URL(location.href);
    adresse.searchParams.set('gen', grenze);
    history.replaceState({vk: haupt.x, pfad}, '', adresse);
  }

  karte.on('dragstart', () => { selbstBewegt = true; });
  karte.on('zoomstart', () => { if (!eigeneBewegung) selbstBewegt = true; });
  karte.on('moveend', () => { eigeneBewegung = false; if (personen.length) zeichnen(); });
  karte.on('zoomstart', () => hinweis.remove());

  const generationen = n => { wunsch = grenze = Math.min(+$('vk-gen').max, Math.max(1, n)); neu(); };
  $('vk-gen').addEventListener('input', e => generationen(+e.target.value));
  $('vk-weniger').addEventListener('click', () => generationen(grenze - 1));
  $('vk-mehr').addEventListener('click', () => generationen(grenze + 1));
  $('vk-ersatz').addEventListener('change', e => { ersatzErlaubt = e.target.checked; neu(); });
  $('vk-alle').addEventListener('click', alleZeigen);
  $('vk-haupt').addEventListener('click', () => hauptWerden(nachStelle.get(fokus).x));
  $('vk-person').addEventListener('change', e => { if (e.target.value && (!haupt || e.target.value !== haupt.x)) laden(e.target.value, [], true); });

  // ------------------------------------------------------------------ Main person

  /** Make someone the main person. If they have been before, go back to that point of the path. */
  function hauptWerden(xref) {
    const war = pfad.findIndex(q => q.x === xref);
    laden(xref, war >= 0 ? pfad.slice(0, war) : [...pfad, haupt], true);
  }

  function pfadZeigen() {
    const n = $('vk-pfad');
    n.replaceChildren();
    n.hidden = pfad.length === 0;
    pfad.forEach((q, i) => {
      const k = el('button', '', (i ? '' : '← ') + q.n);
      k.type = 'button'; k.title = text(T.zurueck, q.n);
      k.addEventListener('click', () => hauptWerden(q.x));
      n.append(k, el('span', '', '›'));
    });
    if (pfad.length) n.appendChild(el('strong', '', haupt.n));
  }

  function auswahlfeldSetzen() {
    const feld = $('vk-person');
    if (feld.value === haupt.x || !feld.tomselect) return;
    // The select box expects HTML.
    webtrees.resetTomSelect(feld.tomselect, haupt.x, el('i', '', haupt.n + (haupt.j ? ', ' + haupt.j : '')).innerHTML);
  }

  /** Load and show the map of an individual. neuerEintrag: the back button of the browser then leads to the previous main person. */
  function laden(xref, neuerPfad, neuerEintrag) {
    const nr = ++anfrage;
    karte.closePopup();
    $('vk').classList.add('vk-laedt');
    if (!haupt) $('vk-stand').textContent = T.laedt;
    const quelle = new URL(config.daten, location.href);
    quelle.searchParams.set('xref', xref);
    return fetch(quelle, {headers: {'X-Requested-With': 'XMLHttpRequest'}, credentials: 'same-origin'})
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(daten => {
        if (nr !== anfrage) return;
        const alterTitel = $('vk-titel').textContent.trim();
        haupt = daten.haupt; pfad = neuerPfad; mehr = daten.mehr;
        personen = daten.personen.sort((a, b) => a.s - b.s); orte = daten.orte;
        nachStelle = new Map(personen.map(p => [p.s, p]));
        weiter = new Set(personen.map(p => p.v));
        anteile();
        const hoechste = Math.max(1, ...personen.map(p => p.g));
        $('vk-gen').max = hoechste;
        grenze = Math.min(hoechste, wunsch);
        const ersatz = new Set(personen.filter(p => !(p.o && p.o.ort !== null) && p.e && p.e.ort !== null).map(p => p.x)).size;
        $('vk-ersatz-feld').hidden = ersatz === 0;
        $('vk-ersatz-feld').querySelector('span').textContent = text(T.ersatz, ersatz);
        if (neuerEintrag) {
          const adresse = new URL(location.href);
          adresse.searchParams.set('xref', haupt.x);
          history.pushState(null, '', adresse);
        }
        if ($('vk').classList.contains('vk-bereit')) {
          $('vk-titel').textContent = text(T.titel, haupt.n);
          document.title = document.title.replace(alterTitel, $('vk-titel').textContent);
        }
        $('vk-stand').classList.remove('vk-fehler');
        auswahlfeldSetzen(); pfadZeigen(); fokusAus();
        selbstBewegt = false;
        neu(neuerEintrag);
        document.querySelector('.vk-seite').scrollTop = 0;
        $('vk').classList.add('vk-bereit');
      })
      .catch(e => {
        if (nr !== anfrage) return;
        console.error(e);
        $('vk-stand').textContent = T.fehler; $('vk-stand').classList.add('vk-fehler');
        if (haupt) auswahlfeldSetzen();
      })
      .finally(() => { if (nr === anfrage) $('vk').classList.remove('vk-laedt'); });
  }

  const ausAdresse = () => { wunsch = Math.max(1, parseInt(new URL(location.href).searchParams.get('gen'), 10) || 4); };
  const pfadAus = (zustand, xref) => zustand && zustand.vk === xref && Array.isArray(zustand.pfad) ? zustand.pfad : [];

  addEventListener('popstate', e => {
    const xref = new URL(location.href).searchParams.get('xref');
    if (!xref || !haupt) return;
    ausAdresse();
    laden(xref, pfadAus(e.state, xref), false);
  });

  ausAdresse();
  laden(config.xref, pfadAus(history.state, config.xref), false);
})();
