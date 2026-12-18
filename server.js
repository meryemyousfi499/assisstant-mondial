/**
 * Mundial 2030 & Terroir — serveur Node.js (aucune dépendance, Node 18+)
 * Lancement : node server.js  →  http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

// Chargement du fichier .env (clés API optionnelles)
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch {}

const store = require('./server/db');
const tools = require('./server/tools');
const llm = require('./server/llm');
const { orchestrate, agentsStatus } = require('./server/agents');
const { catalog, bus } = store;

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise(ok => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });

// Routes API : [méthode, motif, handler(req, params, body, url)]
const routes = [
  ['GET', /^\/api\/state$/, async () => ({ user: store.db.user, catalog, availabilityMode: 'simulation', providers: { oncf: { mode: 'redirect', url: 'https://www.oncf-voyages.ma/resultats-disponibilites' }, renfe: { mode: 'simulation' }, hotels: { mode: 'simulation' }, payments: { mode: 'simulation', realChargesEnabled: false } }, bookings: store.db.bookings, itinerary: store.db.itinerary, notifications: store.db.notifications, incidents: store.db.incidents, stats: tools.stats(), agents: agentsStatus(), provider: llm.provider() })],
  ['GET', /^\/api\/agents$/, async () => agentsStatus()],
  ['GET', /^\/api\/logs$/, async () => store.db.logs.slice(0, 60)],
  ['GET', /^\/api\/search$/, async (r, p, b, url) => tools.search(url.searchParams.get('q') || '')],
  ['GET', /^\/api\/weather$/, async (r, p, b, url) => tools.weather(url.searchParams.get('city') || store.db.user.city)],
  ['GET', /^\/api\/stats$/, async () => tools.stats()],
  ['POST', /^\/api\/chat$/, async (r, p, b) => { if (!b.message) throw Object.assign(new Error('message requis'), { code: 400 }); return orchestrate(b); }],
  ['GET', /^\/api\/bookings$/, async () => store.db.bookings],
  ['POST', /^\/api\/bookings$/, async (r, p, b) => tools.createBooking({ ...b, by: 'Voyageur' })],
  ['POST', /^\/api\/payments\/simulate$/, async (r, p, b) => {
    const booking = store.db.bookings.find(x => x.id === b.bookingId);
    if (!booking) throw Object.assign(new Error('Réservation de test introuvable'), { code: 404 });
    if (booking.kind === 'match') throw Object.assign(new Error('Les billets FIFA ne peuvent pas être payés ou réservés ici.'), { code: 403 });
    const outcome = ['failed', 'cancelled'].includes(b.outcome) ? b.outcome : 'success';
    const payment = { id: store.uid('PAY'), bookingId: booking.id, amount: booking.total, currency: 'EUR', status: outcome === 'success' ? 'simulation_paid' : outcome === 'failed' ? 'simulation_failed' : 'simulation_cancelled', provider: 'local_simulator', isSimulation: true, createdAt: store.now() };
    store.db.payments.unshift(payment); booking.paymentStatus = payment.status; store.emit('payments', { payment });
    return { payment, message: 'Simulation uniquement : aucun paiement réel ni débit bancaire.' };
  }],
  ['DELETE', /^\/api\/bookings\/([\w-]+)$/, async (r, [id]) => tools.cancelBooking(id)],
  ['GET', /^\/api\/itinerary$/, async () => store.db.itinerary],
  ['POST', /^\/api\/itinerary$/, async (r, p, b) => tools.addItinerary(b)],
  ['DELETE', /^\/api\/itinerary\/([\w-]+)$/, async (r, [id]) => tools.removeItinerary(id)],
  ['POST', /^\/api\/itinerary\/([\w-]+)\/move$/, async (r, [id], b) => tools.moveItinerary(id, b.dir)],
  ['GET', /^\/api\/notifications$/, async () => store.db.notifications],
  ['POST', /^\/api\/notifications\/read$/, async () => { store.db.notifications.forEach(n => (n.read = true)); store.emit('notifications'); return { ok: true }; }],
  ['POST', /^\/api\/sos$/, async (r, p, b) => tools.createIncident(b)],
  ['GET', /^\/api\/incidents$/, async () => store.db.incidents],
  ['POST', /^\/api\/incidents\/([\w-]+)\/close$/, async (r, [id]) => { const i = store.db.incidents.find(x => x.id === id); if (i) { i.status = 'résolu'; store.emit('incidents'); } return i || {}; }],
  ['PUT', /^\/api\/user$/, async (r, p, b) => { const u = store.db.user; ['name', 'lang', 'city'].forEach(k => b[k] && (u[k] = String(b[k]).slice(0, 40))); u.first = u.name.split(' ')[0]; store.emit('user'); return u; }],
  ['POST', /^\/api\/reset$/, async () => { store.reset(); return { ok: true }; }]
];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // Flux temps réel (Server-Sent Events) : synchronise web + mobile
  if (url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    const on = e => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    bus.on('change', on);
    req.on('close', () => { bus.off('change', on); clearInterval(ping); });
    return;
  }
  if (url.pathname === '/api/itinerary.ics') {
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="itineraire-mundial2030.ics"' });
    return res.end(tools.itineraryICS());
  }

  for (const [method, re, handler] of routes) {
    const m = url.pathname.match(re);
    if (m && req.method === method) {
      try { return json(res, 200, await handler(req, m.slice(1), ['POST', 'PUT'].includes(method) ? await readBody(req) : {}, url)); }
      catch (e) { return json(res, e.code || 400, { error: e.message }); }
    }
  }
  if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Route inconnue' });

  const file = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(buf);
  });
});

server.listen(PORT, () => {
  const p = llm.provider();
  console.log(`\n  ⚽ Mundial 2030 & Terroir lancé`);
  console.log(`  ▸ Moteur des agents : ${p.label} (${p.model})${p.id === 'local' ? '  — ajoutez une clé dans .env pour activer un LLM' : ''}`);
  console.log(`  ▸ Vitrine (desktop + mobiles) : http://localhost:${PORT}/`);
  console.log(`  ▸ Tableau de bord web         : http://localhost:${PORT}/dashboard.html`);
  console.log(`  ▸ App mobile                  : http://localhost:${PORT}/mobile.html\n`);
});
