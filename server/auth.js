/**
 * Comptes utilisateurs — sans dépendance (crypto Node).
 *  - Mots de passe : scrypt + sel aléatoire (jamais stockés en clair).
 *  - Sessions : jeton aléatoire dans un cookie HttpOnly ; seul son empreinte SHA-256 est stockée.
 *  - Mot de passe oublié : jeton à usage unique (1 h), e-mail SIMULÉ (boîte d'envoi visible en console admin)
 *    tant qu'aucun prestataire d'e-mail n'est branché.
 *  - Limitation des tentatives (connexion, inscription, mot de passe oublié).
 *  - Secrets stockés dans data/private.json (ignoré par Git), séparé de db.json.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./db');

const FILE = path.join(__dirname, '..', 'data', 'private.json');
const COOKIE = 'mt_session';
const SESSION_DAYS = 30, RESET_MIN = 60;
const TASTES = ['football', 'nature', 'gastronomie', 'culture', 'éco-tourisme', 'aventure', 'détente'];
const BUDGETS = ['€', '€€', '€€€'];

let pdb;
try { pdb = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { pdb = {}; }
['accounts', 'sessions', 'resets', 'outbox'].forEach(k => (pdb[k] ||= []));
let timer;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(pdb, null, 2), { mode: 0o600 }); }, 50);
}

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const fail = (msg, code = 400) => Object.assign(new Error(msg), { code });
const now = () => Date.now();

/* ---------- mots de passe ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64), exp = Buffer.from(hash, 'hex');
  return h.length === exp.length && crypto.timingSafeEqual(h, exp);
}
const DUMMY = hashPassword('dummy-password-for-timing'); // évite de révéler si l'e-mail existe par le temps de réponse
function validatePassword(pw, email) {
  pw = String(pw || '');
  if (pw.length < 8) throw fail('Le mot de passe doit contenir au moins 8 caractères.');
  if (pw.length > 200) throw fail('Mot de passe trop long.');
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) throw fail('Le mot de passe doit contenir au moins une lettre et un chiffre.');
  if (email && pw.toLowerCase() === String(email).toLowerCase()) throw fail('Le mot de passe ne peut pas être votre e-mail.');
  return pw;
}
const normEmail = e => String(e || '').trim().toLowerCase();
function validateEmail(e) {
  e = normEmail(e);
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw fail('Adresse e-mail invalide.');
  return e;
}

/* ---------- limitation des tentatives (mémoire) ---------- */
const hits = new Map();
function limit(key, max, windowMs) {
  const t = now(), arr = (hits.get(key) || []).filter(x => t - x < windowMs);
  if (arr.length >= max) { hits.set(key, arr); throw fail('Trop de tentatives. Réessayez dans quelques minutes.', 429); }
  arr.push(t); hits.set(key, arr);
}
const clearLimit = key => hits.delete(key);
setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.some(x => t - x < 3600000)) hits.delete(k); }, 600000).unref();

/* ---------- e-mails simulés ---------- */
function sendMail({ to, subject, text }) {
  const m = { id: store.uid('MAIL'), at: new Date().toISOString(), to, subject, text, simulated: true };
  pdb.outbox.unshift(m); pdb.outbox = pdb.outbox.slice(0, 50); save();
  console.log(`  ✉  [e-mail simulé] à ${to} — ${subject}\n     ${text.replace(/\n/g, '\n     ')}`);
  return m;
}

/* ---------- comptes ---------- */
function newProfile(name, email) {
  const clean = String(name || '').trim().slice(0, 40) || email.split('@')[0];
  return { name: clean, first: clean.split(' ')[0], role: 'Voyageur', city: 'Casablanca', lang: 'fr', budget: '€€', tastes: [], email };
}
const publicAccount = a => a && { id: a.id, email: a.email, createdAt: a.createdAt };

function startSession(account, res, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  pdb.sessions.push({ h: sha(token), userId: account.id, exp: now() + SESSION_DAYS * 86400000, at: now() });
  pdb.sessions = pdb.sessions.filter(s => s.exp > now()).slice(-2000);
  save();
  const secure = process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`);
}
function cookieOf(req) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}
/** Retourne le compte lié à la requête (ou null) */
function accountFrom(req) {
  const t = cookieOf(req); if (!t) return null;
  const h = sha(t), s = pdb.sessions.find(x => x.h === h && x.exp > now());
  return s ? pdb.accounts.find(a => a.id === s.userId) || null : null;
}
function ipOf(req) {
  const xf = process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket.remoteAddress || '?';
}

function register(req, res, { email, password, name }) {
  limit('reg:' + ipOf(req), 10, 3600000);
  email = validateEmail(email); validatePassword(password, email);
  if (pdb.accounts.some(a => a.email === email)) throw fail('Un compte existe déjà avec cette adresse e-mail.', 409);
  const acc = { id: store.uid('U'), email, passHash: hashPassword(password), profile: newProfile(name, email), createdAt: new Date().toISOString() };
  pdb.accounts.push(acc); save();
  startSession(acc, res, req);
  store.als.run({ owner: acc.id, account: acc }, () => store.notify(`Bienvenue ${acc.profile.first} ! Votre compte est créé : vos réservations et votre itinéraire sont sauvegardés.`));
  return { account: publicAccount(acc), user: acc.profile };
}
function login(req, res, { email, password }) {
  email = normEmail(email);
  const key = 'login:' + ipOf(req) + ':' + email;
  limit(key, 8, 15 * 60000);
  const acc = pdb.accounts.find(a => a.email === email);
  const ok = checkPassword(String(password || ''), acc ? acc.passHash : DUMMY);
  if (!acc || !ok) throw fail('E-mail ou mot de passe incorrect.', 401);
  clearLimit(key);
  startSession(acc, res, req);
  return { account: publicAccount(acc), user: acc.profile };
}
function logout(req, res) {
  const t = cookieOf(req);
  if (t) { const h = sha(t); pdb.sessions = pdb.sessions.filter(s => s.h !== h); save(); }
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return { ok: true };
}
function forgot(req, { email }) {
  limit('forgot:' + ipOf(req), 5, 3600000);
  email = normEmail(email);
  const acc = pdb.accounts.find(a => a.email === email);
  const out = { ok: true, message: 'Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d’être envoyé.' };
  if (!acc) return out;
  const token = crypto.randomBytes(32).toString('base64url');
  pdb.resets = pdb.resets.filter(r => r.exp > now() && r.userId !== acc.id);
  pdb.resets.push({ h: sha(token), userId: acc.id, exp: now() + RESET_MIN * 60000 }); save();
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  const link = `${base}/account.html?reset=${token}`;
  sendMail({ to: acc.email, subject: 'Réinitialisation de votre mot de passe', text: `Bonjour ${acc.profile.first},\n\nPour choisir un nouveau mot de passe (lien valable ${RESET_MIN} minutes) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.` });
  if (process.env.NODE_ENV !== 'production') out.devLink = link; // pratique en test : pas de vrai e-mail envoyé
  return out;
}
function reset(req, { token, password }) {
  limit('reset:' + ipOf(req), 10, 3600000);
  const h = sha(String(token || '')), r = pdb.resets.find(x => x.h === h && x.exp > now());
  if (!r) throw fail('Lien invalide ou expiré. Refaites une demande.', 400);
  const acc = pdb.accounts.find(a => a.id === r.userId);
  validatePassword(password, acc.email);
  acc.passHash = hashPassword(password);
  pdb.resets = pdb.resets.filter(x => x !== r);
  pdb.sessions = pdb.sessions.filter(s => s.userId !== acc.id); // déconnecte tous les appareils
  save();
  return { ok: true };
}
function changePassword(account, { current, password }) {
  if (!checkPassword(String(current || ''), account.passHash)) throw fail('Mot de passe actuel incorrect.', 401);
  validatePassword(password, account.email);
  account.passHash = hashPassword(password); save();
  return { ok: true };
}

/** Mise à jour du profil de préférences (compte connecté) */
function updateProfile(account, b) {
  const p = account.profile;
  if (b.name) { p.name = String(b.name).trim().slice(0, 40); p.first = p.name.split(' ')[0]; }
  if (b.lang && ['fr', 'en', 'es', 'pt', 'ar'].includes(b.lang)) p.lang = b.lang;
  if (b.city) p.city = String(b.city).slice(0, 40);
  if (b.budget && BUDGETS.includes(b.budget)) p.budget = b.budget;
  if (Array.isArray(b.tastes)) p.tastes = b.tastes.filter(t => TASTES.includes(t)).slice(0, 7);
  save();
  return p;
}

const count = () => pdb.accounts.length;
const outbox = () => pdb.outbox.slice(0, 20);
module.exports = { accountFrom, register, login, logout, forgot, reset, changePassword, updateProfile, publicAccount, outbox, count, save, TASTES, BUDGETS };
