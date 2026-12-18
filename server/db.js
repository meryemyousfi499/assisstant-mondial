// Base de données JSON persistante (data/db.json) + bus d'événements temps réel
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const catalog = require('./data');

const FILE = path.join(__dirname, '..', 'data', 'db.json');
const bus = new EventEmitter();
bus.setMaxListeners(100);

const uid = p => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
const now = () => new Date().toISOString();

function seed() {
  return {
    user: { ...catalog.user },
    bookings: [],
    itinerary: [
      { id: 'I1', when: 'Sam 08h30', title: 'TGV Al Boraq → Casablanca', sub: 'Voiture 4', refType: 'transport', refId: 'T1' },
      { id: 'I2', when: 'Sam 20h00', title: 'Maroc vs Portugal — Grand Stade Hassan II', sub: 'Navettes spéciales activées', refType: 'match', refId: 'M1' },
      { id: 'I3', when: 'Dim 09h00', title: 'Train Al Atlas → Marrakech', sub: 'Correspondance bus ligne 7', refType: 'transport', refId: 'T2' },
      { id: 'I4', when: 'Dim 14h00', title: "Éco-Lodge de l'Atlas • Imlil", sub: '★ 4.9 Tourisme Responsable', refType: 'stay', refId: 'S1' }
    ],
    notifications: [
      { id: 'N1', text: 'Navettes spéciales activées pour Maroc vs Portugal (samedi 20:00).', time: now(), read: false },
      { id: 'N2', text: 'Bienvenue ! 6 agents sont synchronisés pour votre séjour.', time: now(), read: false }
    ],
    incidents: [],
    agentStats: {},
    logs: [],
    chats: {}
  };
}

let db;
function load() {
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch { db = seed(); save(); }
  return db;
}
let timer;
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  clearTimeout(timer);
  timer = setTimeout(() => fs.writeFileSync(FILE, JSON.stringify(db, null, 2)), 50);
}
function reset() { db = seed(); save(); bus.emit('change', { scope: 'all' }); return db; }
load();

function emit(scope, payload = {}) { save(); bus.emit('change', { scope, ...payload }); }

function notify(text) {
  const n = { id: uid('N'), text, time: now(), read: false };
  db.notifications.unshift(n);
  db.notifications = db.notifications.slice(0, 50);
  emit('notifications', { notification: n });
  return n;
}

module.exports = { get db() { return db; }, catalog, bus, uid, now, save, emit, notify, reset };
