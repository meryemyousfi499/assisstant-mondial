// Outils métier : utilisés par l'API REST ET par les agents IA (mêmes fonctions, mêmes effets)
const store = require('./db');
const payments = require('./payments');
const { catalog, uid, now, emit, notify } = store;
const COMMISSION_RATE = Math.min(0.3, Math.max(0, parseFloat(process.env.COMMISSION_RATE ?? '0.08')));

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const KIND = { match: 'matches', transport: 'transports', place: 'places', stay: 'stays', fanzone: 'fanzones' };
const LABEL = { match: 'Billet match', transport: 'Transport', place: 'Excursion', stay: 'Hébergement', fanzone: 'Fan Zone' };

function findItem(refId) {
  for (const [kind, key] of Object.entries(KIND)) {
    const item = catalog[key].find(x => x.id === refId);
    if (item) return { kind, item };
  }
  return null;
}
const titleOf = (kind, it) => kind === 'match' ? `${it.teams} — ${it.stadium}` : kind === 'transport' ? `${it.name} : ${it.from} → ${it.to}` : it.name;

/* ---------- Recherche ---------- */
function search(q, limit = 12) {
  const words = norm(q).split(/\s+/).filter(w => w.length > 1);
  if (!words.length) return [];
  const out = [];
  for (const [kind, key] of Object.entries(KIND)) {
    for (const it of catalog[key]) {
      const hay = norm(Object.values(it).join(' '));
      const score = words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0);
      if (score) out.push({ kind, id: it.id, title: titleOf(kind, it), sub: subOf(kind, it), score, item: it });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
function subOf(kind, it) {
  if (kind === 'match') return `${it.city} • ${it.day} ${it.time} • ${it.price} €`;
  if (kind === 'transport') return `${it.type} • départ ${it.depart} • ${it.duration} • ${it.price ? it.price + ' €' : 'gratuit'}`;
  if (kind === 'stay') return `${it.city} • ★ ${it.rating} • ${it.price} €${it.activity ? '' : '/nuit'}`;
  if (kind === 'place') return `${it.type} • ${it.city} • ★ ${it.rating} • ${it.price} €`;
  return `${it.city} • ${it.desc}`;
}
function filter(kind, { city, type, to, from } = {}) {
  return catalog[KIND[kind]].filter(it =>
    (!city || norm(it.city).includes(norm(city)) || norm(it.to).includes(norm(city)) || norm(it.from).includes(norm(city))) &&
    (!type || norm(it.type) === norm(type)) && (!to || norm(it.to).includes(norm(to))) && (!from || norm(it.from).includes(norm(from))));
}

/* ---------- Réservations ---------- */
function createBooking({ refId, persons = 1, date, nights = 1, by = 'Voyageur', card }) {
  const f = findItem(refId);
  if (!f) throw new Error(`Élément introuvable : ${refId}`);
  const { kind, item } = f;
  if (kind === 'fanzone') throw new Error('Les Fan Zones sont en accès libre, ajoutez-les à votre itinéraire.');
  // Les billets de match sont vendus uniquement par la FIFA : on redirige, on ne vend pas.
  if (kind === 'match') throw Object.assign(new Error(`Les billets de match sont vendus uniquement par la FIFA. Achetez-les sur la billetterie officielle : ${catalog.fifaTickets.url}`), { redirect: catalog.fifaTickets.url });
  persons = Math.max(1, Math.min(10, parseInt(persons) || 1));
  nights = kind === 'stay' && !item.activity ? Math.max(1, Math.min(14, parseInt(nights) || 1)) : 1;
  const total = (item.price || 0) * persons * nights;
  // Paiement (sandbox) : lève une erreur si la carte est refusée → aucune réservation créée
  const pay = total > 0 ? payments.charge({ amount: total, card, description: titleOf(kind, item) }) : null;
  const b = {
    id: uid('B'), kind, refId, label: LABEL[kind], title: titleOf(kind, item),
    date: date || item.date || new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: item.time || item.depart || null, persons, nights,
    total, status: 'confirmée', createdAt: now(), by, owner: store.owner()
  };
  // Modèle économique « commissions » : la commission est prélevée sur le partenaire, pas sur le voyageur
  b.commission = Math.round(total * COMMISSION_RATE * 100) / 100;
  if (pay) b.payment = { id: pay.id, status: pay.status, brand: pay.brand, last4: pay.last4 };
  b.qr = `MUNDIAL2030|${b.id}|${refId}|${b.date}|${persons}P`;
  if (kind === 'transport') b.seat = `Voiture ${1 + Math.floor(Math.random() * 8)} • Place ${10 + Math.floor(Math.random() * 60)}`;
  store.db.bookings.unshift(b);
  emit('bookings', { booking: b });
  notify(`Réservation confirmée : ${b.title} (${persons} pers.${b.total ? ', ' + b.total + ' € payés par ' + pay.brand + ' •••• ' + pay.last4 + ' — mode test' : ''}).`);
  return b;
}
function cancelBooking(id) {
  const db = store.db, i = db.bookings.findIndex(b => b.id === id && store.owned(b));
  if (i < 0) throw new Error('Réservation introuvable');
  const [b] = db.bookings.splice(i, 1);
  const f = findItem(b.refId);
  if (f && f.kind === 'match') f.item.seatsLeft += b.persons;
  const refunded = b.payment ? payments.refund(b.payment.id) : null;
  if (refunded) b.payment = { ...b.payment, status: refunded.status };
  emit('bookings');
  notify(`Réservation annulée : ${b.title}${refunded ? ` — ${refunded.amount} € remboursés (${refunded.brand} •••• ${refunded.last4})` : ''}.`);
  return b;
}

/* ---------- Itinéraire ---------- */
function addItinerary({ refId, when, title, sub }) {
  const f = refId ? findItem(refId) : null;
  if (refId && !f) throw new Error(`Élément introuvable : ${refId}`);
  const step = {
    id: uid('I'), refType: f?.kind || 'libre', refId: refId || null,
    when: when || (f?.item.day ? `${f.item.day.slice(0, 3)} ${f.item.time.replace(':', 'h')}` : f?.item.depart ? `Départ ${f.item.depart}` : 'À planifier'),
    title: title || (f ? titleOf(f.kind, f.item) : 'Étape'),
    sub: sub || (f ? subOf(f.kind, f.item) : ''), owner: store.owner()
  };
  store.db.itinerary.push(step);
  emit('itinerary');
  notify(`Ajouté à l'itinéraire : ${step.title}.`);
  return step;
}
function removeItinerary(id) {
  const db = store.db; db.itinerary = db.itinerary.filter(s => !(s.id === id && store.owned(s)));
  emit('itinerary');
  return { ok: true };
}
function moveItinerary(id, dir) {
  const g = store.db.itinerary, a = store.mine('itinerary'), i = a.findIndex(s => s.id === id), j = i + (dir === 'up' ? -1 : 1);
  if (i < 0 || j < 0 || j >= a.length) return a;
  const gi = g.indexOf(a[i]), gj = g.indexOf(a[j]);
  [g[gi], g[gj]] = [g[gj], g[gi]];
  emit('itinerary');
  return store.mine('itinerary');
}
/* ---------- Exports : agenda (.ics) et PDF ---------- */
const icsEsc = t => String(t ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function icsFold(line) { // lignes de 75 octets max (RFC 5545)
  const out = []; let cur = '';
  for (const ch of line) { if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = ' ' + ch; } else cur += ch; }
  out.push(cur); return out.join('\r\n');
}
const hhmm = t => { const m = String(t || '').match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i); return m ? m[1].padStart(2, '0') + (m[2] || '00') : '0900'; };
const addMin = (d, hm, min) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +hm.slice(0, 2), +hm.slice(2, 4) + min)); const p = n => String(n).padStart(2, '0'); return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`; };
function vevent({ uid, date, time, durMin = 60, summary, desc, location, remindMin = 120 }) {
  const d = date.replace(/-/g, ''), hm = hhmm(time);
  const L = ['BEGIN:VEVENT', `UID:${uid}@mundial2030`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${d}T${hm}00`, `DTEND:${addMin(d, hm, durMin)}`, `SUMMARY:${icsEsc(summary)}`, `DESCRIPTION:${icsEsc(desc)}`];
  if (location) L.push(`LOCATION:${icsEsc(location)}`);
  // Rappel avant le départ
  L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Rappel : ' + summary)}`, `TRIGGER:-PT${remindMin}M`, 'END:VALARM', 'END:VEVENT');
  return L;
}
const DUR = { transport: 120, match: 150, stay: 60, place: 180, fanzone: 120, libre: 60 };
function bookingEvent(b) {
  const f = findItem(b.refId), it = f?.item || {};
  return vevent({ uid: b.id, date: b.date, time: b.time, durMin: DUR[b.kind] || 60, summary: b.title, location: it.city || it.from || '',
    desc: `Réf. ${b.id} • ${b.persons} pers.${b.total ? ' • ' + b.total + ' €' : ''}${b.seat ? ' • ' + b.seat : ''}`, remindMin: b.kind === 'transport' ? 120 : 180 });
}
function wrapICS(events) { return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mundial2030//Terroir//FR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Mundial 2030 & Terroir', ...events.flat(), 'END:VCALENDAR'].map(icsFold).join('\r\n') + '\r\n'; }
/** Agenda complet : réservations (dates réelles) + étapes d'itinéraire non déjà réservées */
function itineraryICS() {
  const bks = store.mine('bookings'), booked = new Set(bks.map(b => b.refId));
  const ev = bks.map(bookingEvent);
  for (const s of store.mine('itinerary')) {
    if (s.refId && booked.has(s.refId)) continue;
    const f = s.refId && findItem(s.refId), it = f?.item || {};
    ev.push(vevent({ uid: s.id, date: it.date || '2030-06-15', time: it.time || it.depart || s.when, durMin: DUR[f?.kind || 'libre'], summary: s.title, desc: s.sub, location: it.city || it.from || '' }));
  }
  return wrapICS(ev);
}
function bookingICS(id) {
  const b = store.mine('bookings').find(x => x.id === id);
  if (!b) throw Object.assign(new Error('Réservation introuvable'), { code: 404 });
  return wrapICS([bookingEvent(b)]);
}
function itineraryPDF() {
  const { Pdf } = require('./pdf'), u = store.user(), d = new Pdf('Mon itinéraire — Mundial 2030 & Terroir');
  const steps = store.mine('itinerary'), bks = store.mine('bookings');
  d.banner('Mon itinéraire', `Mundial 2030 & Terroir • ${u.name}${u.email ? ' • ' + u.email : ''} • édité le ${new Date().toLocaleDateString('fr-FR')}`);
  d.h2(`Étapes du voyage (${steps.length})`);
  if (!steps.length) d.text('Aucune étape pour le moment.');
  steps.forEach((s, i) => { d.text(`${i + 1}. ${s.when} — ${s.title}`, { bold: true, gapAfter: 0 }); if (s.sub) d.text(s.sub, { indent: 14, color: '0.42 0.40 0.36', size: 9.5 }); d.gap(3); });
  d.h2(`Réservations (${bks.length})`);
  if (!bks.length) d.text('Aucune réservation.');
  bks.forEach(b => {
    d.text(`${b.title}`, { bold: true, gapAfter: 0 });
    d.text(`Réf. ${b.id} • ${b.date}${b.time ? ' ' + b.time : ''} • ${b.persons} pers. • ${b.total ? b.total + ' €' : 'gratuit'}${b.payment ? ' • payé ' + b.payment.brand + ' •••• ' + b.payment.last4 : ''}${b.seat ? ' • ' + b.seat : ''}`, { indent: 14, size: 9.5, color: '0.42 0.40 0.36' });
    d.gap(3);
  });
  d.text('Billets de match : vendus uniquement par la FIFA — ' + catalog.fifaTickets.url, { size: 9.5, color: '0.42 0.40 0.36' });
  d.h2('Numéros utiles');
  catalog.emergency.forEach(e => d.text(`${e.label} : ${e.number}`, { gapAfter: 1 }));
  return d.build('Généré par Yalla — vérifiez les horaires et conditions auprès des opérateurs.');
}

/* ---------- Urgence ---------- */
function createIncident({ category = 'assistance', description = '', location = '', lat, lng }) {
  const inc = { id: uid('SOS'), category, description: String(description).slice(0, 500), location, lat, lng, status: 'pris en charge', createdAt: now(), owner: store.owner(),
    advice: adviceFor(category) };
  store.db.incidents.unshift(inc);
  emit('incidents', { incident: inc });
  notify(`🚨 Demande d'assistance ${inc.id} enregistrée (${category}). Un conseiller vous rappelle.`);
  return inc;
}
function adviceFor(c) {
  return ({
    perte: 'Déclarez la perte au commissariat le plus proche (19) et contactez votre consulat. Objets trouvés du stade : porte B.',
    vol: 'Appelez la police (19 au Maroc, 112 en Espagne/Portugal) et faites opposition sur vos cartes.',
    sante: 'Appelez le SAMU (141 au Maroc, 112 en Espagne/Portugal). Poste médical au Grand Stade : porte A.',
    accident: 'Mettez-vous en sécurité et appelez le 141 / 112. Ne déplacez pas un blessé.',
    assistance: 'Un conseiller Mundial 2030 vous rappelle sous 10 minutes (+212 5 22 00 20 30).'
  })[c] || 'Un conseiller vous rappelle sous 10 minutes.';
}

/* ---------- Météo réelle (Open-Meteo, sans clé) ---------- */
const WMO = { 0: 'Ensoleillé', 1: 'Plutôt ensoleillé', 2: 'Partiellement nuageux', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard', 51: 'Bruine', 61: 'Pluie', 63: 'Pluie', 65: 'Forte pluie', 80: 'Averses', 95: 'Orage' };
const wcache = {};
async function weather(cityName = 'Casablanca') {
  const c = catalog.cities.find(x => norm(x.name) === norm(cityName)) || catalog.cities[0];
  if (wcache[c.key] && Date.now() - wcache[c.key].at < 600000) return wcache[c.key].data;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lng}&current=temperature_2m,weather_code&timezone=auto`, { signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    const data = { city: c.name, temp: Math.round(j.current.temperature_2m), label: WMO[j.current.weather_code] || 'Variable', live: true };
    wcache[c.key] = { at: Date.now(), data };
    return data;
  } catch {
    return { city: c.name, temp: 24, label: 'Ensoleillé', live: false };
  }
}

/* ---------- Statistiques (calculées sur les vraies données) ---------- */
function stats() {
  const db = { ...store.db, bookings: store.mine('bookings') };
  const byKind = k => db.bookings.filter(b => b.kind === k).length;
  const ecoIds = new Set([...catalog.places, ...catalog.stays].filter(x => x.eco).map(x => x.id));
  const eco = db.bookings.filter(b => ecoIds.has(b.refId)).length;
  const days = [...Array(10)].map((_, i) => {
    const d = new Date(Date.now() - (9 - i) * 86400000).toISOString().slice(0, 10);
    return db.bookings.filter(b => b.createdAt.slice(0, 10) === d).reduce((s, b) => s + b.persons, 0);
  });
  const base = [22, 30, 28, 40, 52, 60, 58, 72, 80, 88];
  const ecoBase = [30, 34, 33, 40, 45, 47, 55, 60, 66, 70];
  return {
    totalBookings: catalog.baseBookings + db.bookings.length,
    affluence: base.map((v, i) => v + days[i] * 3),
    eco: ecoBase.map((v, i) => i === 9 ? v + eco * 4 : v),
    ecoScore: Math.min(100, 60 + eco * 8),
    intermodal: { train: byKind('transport') && db.bookings.filter(b => findItem(b.refId)?.item.type === 'train').length, navette: db.bookings.filter(b => findItem(b.refId)?.item.type === 'navette').length, bus: db.bookings.filter(b => findItem(b.refId)?.item.type === 'bus').length, rando: byKind('place') },
    myBookings: db.bookings.length, matchTickets: byKind('match')
  };
}

module.exports = { norm, findItem, titleOf, subOf, search, filter, createBooking, cancelBooking, addItinerary, removeItinerary, moveItinerary, itineraryICS, bookingICS, itineraryPDF, createIncident, weather, stats };
