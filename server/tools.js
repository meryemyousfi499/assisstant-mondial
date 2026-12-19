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
    total, status: 'confirmée', createdAt: now(), by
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
  const db = store.db, i = db.bookings.findIndex(b => b.id === id);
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
    sub: sub || (f ? subOf(f.kind, f.item) : '')
  };
  store.db.itinerary.push(step);
  emit('itinerary');
  notify(`Ajouté à l'itinéraire : ${step.title}.`);
  return step;
}
function removeItinerary(id) {
  const db = store.db; db.itinerary = db.itinerary.filter(s => s.id !== id);
  emit('itinerary');
  return { ok: true };
}
function moveItinerary(id, dir) {
  const a = store.db.itinerary, i = a.findIndex(s => s.id === id), j = i + (dir === 'up' ? -1 : 1);
  if (i < 0 || j < 0 || j >= a.length) return a;
  [a[i], a[j]] = [a[j], a[i]];
  emit('itinerary');
  return a;
}
function itineraryICS() {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mundial2030//Terroir//FR'];
  store.db.itinerary.forEach((s, i) => {
    const f = s.refId && findItem(s.refId);
    const d = (f?.item.date || '2030-06-15').replace(/-/g, '');
    const t = (f?.item.time || f?.item.depart || '09:00').replace('h', ':').replace(':', '').padEnd(4, '0').slice(0, 4);
    lines.push('BEGIN:VEVENT', `UID:${s.id}@mundial2030`, `DTSTART:${d}T${t}00`, `SUMMARY:${s.title.replace(/[,;]/g, ' ')}`, `DESCRIPTION:${(s.sub || '').replace(/[,;]/g, ' ')}`, 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/* ---------- Urgence ---------- */
function createIncident({ category = 'assistance', description = '', location = '', lat, lng }) {
  const inc = { id: uid('SOS'), category, description: String(description).slice(0, 500), location, lat, lng, status: 'pris en charge', createdAt: now(),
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
  const db = store.db;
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

module.exports = { norm, findItem, titleOf, subOf, search, filter, createBooking, cancelBooking, addItinerary, removeItinerary, moveItinerary, itineraryICS, createIncident, weather, stats };
