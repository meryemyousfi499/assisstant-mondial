// Persistance SQLite (better-sqlite3) + bus d'événements temps réel.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { EventEmitter } = require('events');
const catalog = require('./data');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'mundial.sqlite');
const LEGACY_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

const sqlite = new Database(DB_FILE);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  );
`);
sqlite.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(1, new Date().toISOString());

const bus = new EventEmitter();
bus.setMaxListeners(100);
const uid = p => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
const now = () => new Date().toISOString();

function seed() {
  return {
    user: { name: 'Voyageur', first: 'Voyageur', role: 'Visiteur', city: 'Casablanca', lang: 'fr', authenticated: false },
    bookings: [], itinerary: [], notifications: [], incidents: [],
    agentStats: {}, logs: [], chats: {}, orders: [], payments: [], sessions: {}
  };
}
function sanitizeLegacy(state) {
  const clean = { ...seed(), ...(state || {}) };
  // Remove the former hard-coded demo identity and its pre-filled personal itinerary.
  if (clean.user?.name === 'Thomas M.') clean.user = seed().user;
  if (Array.isArray(clean.itinerary) && clean.itinerary.every(x => /^I[1-4]$/.test(x.id || ''))) clean.itinerary = [];
  if (Array.isArray(clean.notifications) && clean.notifications.every(x => /^N[12]$/.test(x.id || ''))) clean.notifications = [];
  clean.bookings = Array.isArray(clean.bookings) ? clean.bookings : [];
  clean.orders = Array.isArray(clean.orders) ? clean.orders : [];
  clean.payments = Array.isArray(clean.payments) ? clean.payments : [];
  clean.sessions = clean.sessions || {};
  return clean;
}
const readState = sqlite.prepare('SELECT payload FROM app_state WHERE id = 1');
const writeState = sqlite.prepare(`
  INSERT INTO app_state(id, payload, updated_at) VALUES (1, ?, ?)
  ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at
`);
function persist() {
  writeState.run(JSON.stringify(db), now());
}
function load() {
  const row = readState.get();
  if (row) {
    try { return sanitizeLegacy(JSON.parse(row.payload)); } catch {}
  }
  let initial = seed();
  if (fs.existsSync(LEGACY_FILE)) {
    try { initial = sanitizeLegacy(JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'))); } catch {}
  }
  db = initial;
  persist();
  return db;
}
let db;
db = load();

function save() { persist(); }
function reset() { db = seed(); save(); bus.emit('change', { scope: 'all' }); return db; }
function emit(scope, payload = {}) { save(); bus.emit('change', { scope, ...payload }); }
function notify(text) {
  const n = { id: uid('N'), text, time: now(), read: false };
  db.notifications.unshift(n);
  db.notifications = db.notifications.slice(0, 50);
  emit('notifications', { notification: n });
  return n;
}
function close() { sqlite.close(); }

module.exports = { get db() { return db; }, catalog, bus, uid, now, save, emit, notify, reset, close, sqlite };
