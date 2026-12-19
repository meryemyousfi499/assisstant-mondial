/**
 * Paiement SANDBOX — simule le parcours Stripe / CMI sans aucun prestataire réel.
 *
 *  - Seules des cartes de TEST sont acceptées (jamais de vraie carte bancaire).
 *  - Même contrat qu'un vrai PSP : charge() → paiement ou refus, refund() à l'annulation.
 *  - Pour passer en production : remplacer le corps de charge()/refund() par l'appel
 *    à Stripe (paymentIntents) ou CMI, le reste de l'application ne change pas.
 */
const store = require('./db');
const { uid, now } = store;

const PROVIDER = { id: 'sandbox', label: 'Paiement sécurisé • mode test', currency: 'EUR' };

const TEST_CARDS = {
  '4242424242424242': { brand: 'Visa', result: 'ok', note: 'Paiement accepté' },
  '5555555555554444': { brand: 'Mastercard', result: 'ok', note: 'Paiement accepté' },
  '4000000000000002': { brand: 'Visa', result: 'declined', msg: 'carte refusée par la banque.', note: 'Carte refusée' },
  '4000000000009995': { brand: 'Visa', result: 'declined', msg: 'fonds insuffisants.', note: 'Fonds insuffisants' },
  '4000000000000069': { brand: 'Visa', result: 'declined', msg: 'carte expirée.', note: 'Carte expirée' }
};
const spaced = n => n.replace(/(\d{4})(?=\d)/g, '$1 ');

/** Valide une carte saisie (test uniquement) → { brand, last4, number, result, msg } */
function normalize(card, { checkDetails = true } = {}) {
  const number = String((card && card.number) || '').replace(/\D/g, '');
  const known = TEST_CARDS[number];
  if (!known) throw new Error('Mode test : utilisez une carte de test (ex. 4242 4242 4242 4242). Les vraies cartes bancaires ne sont pas acceptées.');
  if (checkDetails) {
    const m = String(card.exp || '').match(/^(\d{2})\s*\/\s*(\d{2})$/);
    if (!m || +m[1] < 1 || +m[1] > 12) throw new Error('Date d’expiration invalide (format MM/AA).');
    const end = new Date(2000 + +m[2], +m[1], 1); // 1er jour du mois suivant
    if (end <= new Date()) throw new Error('Carte expirée.');
    if (!/^\d{3,4}$/.test(String(card.cvc || ''))) throw new Error('Code de sécurité (CVC) invalide.');
  }
  return { ...known, number, last4: number.slice(-4) };
}

function savedMethod() {
  const u = store.user();
  if (!u.paymentMethod || !TEST_CARDS[u.paymentMethod.testNumber]) u.paymentMethod = { brand: 'Visa', last4: '4242', testNumber: '4242424242424242' };
  return u.paymentMethod;
}
const publicMethod = m => ({ brand: m.brand, last4: m.last4 });

function setSavedMethod(card) {
  const c = normalize(card, { checkDetails: false });
  store.user().paymentMethod = { brand: c.brand, last4: c.last4, testNumber: c.number };
  store.emit('user');
  return publicMethod(store.user().paymentMethod);
}

/** Débite `amount` € (carte saisie, sinon carte enregistrée). Retourne le paiement ou lève une erreur. */
function charge({ amount, card, description = '' }) {
  amount = Math.round(+amount * 100) / 100;
  if (!(amount > 0)) return null;
  let c;
  if (card && card.number) c = normalize(card);
  else { const m = savedMethod(); c = { ...TEST_CARDS[m.testNumber], last4: m.last4 }; }
  const p = { id: uid('PAY'), provider: PROVIDER.id, amount, currency: PROVIDER.currency, description, brand: c.brand, last4: c.last4, createdAt: now(), status: 'payé', owner: store.owner() };
  const list = (store.db.payments ||= []);
  if (c.result !== 'ok') {
    p.status = 'refusé'; p.error = c.msg;
    list.unshift(p); store.db.payments = list.slice(0, 200); store.save();
    throw new Error(`Paiement refusé : ${c.msg}`);
  }
  list.unshift(p); store.db.payments = list.slice(0, 200); store.save();
  return p;
}

/** Rembourse un paiement (annulation d'une réservation). */
function refund(paymentId) {
  const p = (store.db.payments || []).find(x => x.id === paymentId && store.owned(x));
  if (!p || p.status !== 'payé') return null;
  p.status = 'remboursé'; p.refundedAt = now();
  store.save();
  return p;
}

function info() {
  return {
    mode: 'test', provider: PROVIDER.id, label: PROVIDER.label, currency: PROVIDER.currency,
    method: publicMethod(savedMethod()),
    testCards: Object.entries(TEST_CARDS).map(([n, c]) => ({ number: spaced(n), brand: c.brand, result: c.result, note: c.note }))
  };
}

module.exports = { charge, refund, info, setSavedMethod, savedMethod, TEST_CARDS };
