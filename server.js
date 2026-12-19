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
const payments = require('./server/payments');
const auth = require('./server/auth');
const { orchestrate, agentsStatus } = require('./server/agents');
const { catalog, bus } = store;

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.json': 'application/json', '.ico': 'image/x-icon' };

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise(ok => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });

const needAccount = () => { const a = store.als.getStore()?.account; if (!a) throw Object.assign(new Error('Connexion requise'), { code: 401 }); return a; };
// Réponse fichier (téléchargement) : le handler a déjà répondu
const SENT = Symbol('sent');
function file(res, type, name, body) {
  res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body); return SENT;
}

// Routes API : [méthode, motif, handler(req, params, body, url)]
const routes = [
  ['GET', /^\/api\/state$/, async () => ({ user: store.user(), account: auth.publicAccount(store.als.getStore()?.account) || null, catalog, bookings: store.mine('bookings'), itinerary: store.mine('itinerary'), notifications: store.mine('notifications'), incidents: store.mine('incidents'), stats: tools.stats(), payments: payments.info(), assistant: { name: 'Yalla' } })],
  // Comptes
  ['POST', /^\/api\/auth\/register$/, async (r, p, b, u, res) => auth.register(r, res, b)],
  ['POST', /^\/api\/auth\/login$/, async (r, p, b, u, res) => auth.login(r, res, b)],
  ['POST', /^\/api\/auth\/logout$/, async (r, p, b, u, res) => auth.logout(r, res)],
  ['POST', /^\/api\/auth\/forgot$/, async (r, p, b) => auth.forgot(r, b)],
  ['POST', /^\/api\/auth\/reset$/, async (r, p, b) => auth.reset(r, b)],
  ['POST', /^\/api\/auth\/password$/, async (r, p, b) => auth.changePassword(needAccount(), b)],
  ['GET', /^\/api\/auth\/me$/, async () => ({ account: auth.publicAccount(store.als.getStore()?.account) || null, user: store.user() })],
  ['GET', /^\/api\/search$/, async (r, p, b, url) => tools.search(url.searchParams.get('q') || '')],
  ['GET', /^\/api\/weather$/, async (r, p, b, url) => tools.weather(url.searchParams.get('city') || store.user().city)],
  ['GET', /^\/api\/stats$/, async () => tools.stats()],
  // Avis sur une réponse (pouce haut / bas)
  ['POST', /^\/api\/feedback$/, async (r, p, b) => {
    if (!['up', 'down'].includes(b.rating) || !b.messageId) throw new Error('avis invalide');
    const list = (store.db.feedback ||= []);
    const prev = list.find(f => f.messageId === b.messageId);
    const f = prev || { id: store.uid('FB'), messageId: String(b.messageId).slice(0, 40), at: store.now() };
    Object.assign(f, { rating: b.rating, question: String(b.question || '').slice(0, 300), reply: String(b.reply || '').slice(0, 600), comment: String(b.comment || '').slice(0, 300) });
    if (!prev) list.unshift(f);
    store.db.feedback = list.slice(0, 500); store.save();
    return { ok: true };
  }],
  // « Parler à un conseiller » : demande de rappel transmise à l'équipe
  ['POST', /^\/api\/advisor$/, async (r, p, b) => {
    const list = (store.db.advisorRequests ||= []);
    const hist = (store.db.chats[`${store.owner()}:${b.sessionId}`] || []).slice(-6);
    const req = { id: store.uid('CONS'), at: store.now(), status: 'ouvert', name: store.user().name, contact: String(b.contact || '').slice(0, 80), message: String(b.message || 'Demande de rappel').slice(0, 400), transcript: hist };
    list.unshift(req); store.db.advisorRequests = list.slice(0, 200);
    store.notify(`Un conseiller Yalla vous contactera très vite (demande ${req.id}).`);
    store.save();
    return { ok: true, id: req.id };
  }],
  // Console d'administration (équipe uniquement)
  ['GET', /^\/api\/admin\/overview$/, async (r) => { requireAdmin(r); return adminOverview(); }],
  ['POST', /^\/api\/admin\/advisor\/([\w-]+)\/close$/, async (r, [id]) => { requireAdmin(r); const q = (store.db.advisorRequests || []).find(x => x.id === id); if (q) { q.status = 'traité'; store.save(); } return q || {}; }],
  ['POST', /^\/api\/chat$/, async (r, p, b) => { if (!b.message) throw Object.assign(new Error('message requis'), { code: 400 }); return orchestrate(b); }],
  ['GET', /^\/api\/bookings$/, async () => store.mine('bookings')],
  ['POST', /^\/api\/bookings$/, async (r, p, b) => tools.createBooking({ ...b, by: 'Voyageur' })],
  ['DELETE', /^\/api\/bookings\/([\w-]+)$/, async (r, [id]) => tools.cancelBooking(id)],
  ['GET', /^\/api\/payments$/, async () => ({ ...payments.info(), history: store.mine('payments').slice(0, 30) })],
  ['PUT', /^\/api\/payment-method$/, async (r, p, b) => payments.setSavedMethod(b)],
  ['GET', /^\/api\/itinerary$/, async () => store.mine('itinerary')],
  ['POST', /^\/api\/itinerary$/, async (r, p, b) => tools.addItinerary(b)],
  ['DELETE', /^\/api\/itinerary\/([\w-]+)$/, async (r, [id]) => tools.removeItinerary(id)],
  ['POST', /^\/api\/itinerary\/([\w-]+)\/move$/, async (r, [id], b) => tools.moveItinerary(id, b.dir)],
  ['GET', /^\/api\/notifications$/, async () => store.mine('notifications')],
  ['POST', /^\/api\/notifications\/read$/, async () => { store.mine('notifications').forEach(n => (n.read = true)); store.emit('notifications'); return { ok: true }; }],
  ['POST', /^\/api\/sos$/, async (r, p, b) => tools.createIncident(b)],
  ['GET', /^\/api\/incidents$/, async () => store.mine('incidents')],
  ['POST', /^\/api\/incidents\/([\w-]+)\/close$/, async (r, [id]) => { const i = store.mine('incidents').find(x => x.id === id); if (i) { i.status = 'résolu'; store.emit('incidents'); } return i || {}; }],
  ['PUT', /^\/api\/user$/, async (r, p, b) => {
    const acc = store.als.getStore()?.account;
    if (acc) { const u = auth.updateProfile(acc, b); store.emit('user'); return u; }
    const u = store.db.user; ['name', 'lang', 'city'].forEach(k => b[k] && (u[k] = String(b[k]).slice(0, 40))); u.first = u.name.split(' ')[0]; store.emit('user'); return u;
  }],
  // Exports : PDF et agenda
  ['GET', /^\/api\/bookings\/([\w-]+)\.ics$/, async (r, [id], b, u, res) => file(res, 'text/calendar; charset=utf-8', `reservation-${id}.ics`, tools.bookingICS(id))],
  ['GET', /^\/api\/itinerary\.pdf$/, async (r, p, b, u, res) => file(res, 'application/pdf', 'itineraire-mundial2030.pdf', tools.itineraryPDF())],
  ['GET', /^\/api\/itinerary\.ics$/, async (r, p, b, u, res) => file(res, 'text/calendar; charset=utf-8', 'agenda-mundial2030.ics', tools.itineraryICS())],
  ['POST', /^\/api\/reset$/, async () => { store.reset(); return { ok: true }; }]
];

// Accès admin : clé ADMIN_KEY (en-tête x-admin-key) ; sans clé configurée, uniquement depuis la machine locale
const isLoopback = a => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);
function isAdmin(req, url) {
  const key = process.env.ADMIN_KEY;
  if (!key) return isLoopback(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
  const given = req.headers['x-admin-key'] || (url && url.searchParams.get('key')) || '';
  return given.length === key.length && require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(key));
}
function requireAdmin(req) { if (!isAdmin(req, new URL(req.url, 'http://x'))) throw Object.assign(new Error('Accès réservé à l’équipe'), { code: 403 }); }
function adminOverview() {
  const fb = store.db.feedback || [], bk = store.db.bookings;
  return {
    provider: llm.provider(), agents: agentsStatus(), logs: store.db.logs.slice(0, 80),
    feedback: { up: fb.filter(f => f.rating === 'up').length, down: fb.filter(f => f.rating === 'down').length, recent: fb.slice(0, 30) },
    advisor: (store.db.advisorRequests || []).slice(0, 50),
    business: { model: 'commissions', rate: parseFloat(process.env.COMMISSION_RATE ?? '0.08'), bookings: bk.length, revenue: bk.reduce((s, b) => s + (b.total || 0), 0), commission: Math.round(bk.reduce((s, b) => s + (b.commission || 0), 0) * 100) / 100 },
    incidents: store.db.incidents.length, accounts: auth.count(), outbox: auth.outbox()
  };
}

const server = http.createServer((req, res) => {
  const account = auth.accountFrom(req);
  store.als.run({ owner: account ? account.id : 'guest', account }, () => handle(req, res, account));
});
async function handle(req, res, account) {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // Flux temps réel (Server-Sent Events) : synchronise web + mobile
  if (url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    const admin = isAdmin(req, url);
    const me = account ? account.id : 'guest';
    const on = e => { if (e.scope === 'agent' && !admin) return; if (e.owner && e.owner !== me) return; res.write(`data: ${JSON.stringify(e)}\n\n`); };
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    bus.on('change', on);
    req.on('close', () => { bus.off('change', on); clearInterval(ping); });
    return;
  }

  for (const [method, re, handler] of routes) {
    const m = url.pathname.match(re);
    if (m && req.method === method) {
      try { const out = await handler(req, m.slice(1), ['POST', 'PUT'].includes(method) ? await readBody(req) : {}, url, res); return out === SENT ? undefined : json(res, 200, out); }
      catch (e) { return json(res, e.code || 400, { error: e.message }); }
    }
  }
  if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Route inconnue' });

  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const full = path.normalize(path.join(PUBLIC, rel));
  if (full !== PUBLIC && !full.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const h = { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
    if (rel === '/sw.js') { h['Cache-Control'] = 'no-cache'; h['Service-Worker-Allowed'] = '/'; }
    res.writeHead(200, h);
    res.end(buf);
  });
}

server.listen(PORT, () => {
  const p = llm.provider();
  console.log(`\n  ⚽ Mundial 2030 & Terroir lancé`);
  console.log(`  ▸ Moteur des agents : ${p.label} (${p.model})${p.id === 'local' ? '  — ajoutez une clé dans .env pour activer un LLM' : ''}`);
  console.log(`  ▸ Vitrine (desktop + mobiles) : http://localhost:${PORT}/`);
  console.log(`  ▸ Tableau de bord web         : http://localhost:${PORT}/dashboard.html`);
  console.log(`  ▸ App mobile                  : http://localhost:${PORT}/mobile.html\n`);
});
