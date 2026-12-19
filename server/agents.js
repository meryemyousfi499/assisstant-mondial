/**
 * Système multi-agents — Mundial 2030 & Terroir
 *
 *  1. PLANIFICATION : l'Orchestrateur analyse la demande (LLM si une clé est configurée,
 *     sinon moteur NLU local) et produit un plan : agents à mobiliser + actions à exécuter.
 *  2. EXÉCUTION : chaque agent interroge ses outils (catalogue, réservations, itinéraire,
 *     incidents) et exécute réellement les actions (réserver, annuler, ajouter, alerter).
 *  3. RÉPONSE : chaque agent rédige sa réponse à partir de ses données, puis
 *     l'Orchestrateur synthétise. Chaque étape est diffusée en temps réel (SSE).
 */
const store = require('./db');
const tools = require('./tools');
const llm = require('./llm');
const { catalog, uid, now, bus } = store;
const { norm } = tools;

const AGENTS = [
  { id: 'orchestrateur', name: 'Agent Orchestrateur', icon: 'bot', role: 'Planifie, délègue aux agents et synthétise le parcours' },
  { id: 'matchs', name: 'Agent Matchs', icon: 'ticket', role: 'Calendrier FIFA, billets, stades, affluence' },
  { id: 'mobilite', name: 'Agent Mobilité', icon: 'bus', role: 'TGV Al Boraq, Renfe AVE, navettes, bus, ferry' },
  { id: 'tourisme', name: 'Agent Tourisme & Terroir', icon: 'leaf', role: 'Randonnées, coopératives, artisanat, écotourisme' },
  { id: 'hebergement', name: 'Agent Hébergement', icon: 'bed', role: 'Éco-lodges, riads, hôtels partenaires' },
  { id: 'urgence', name: 'Agent Urgence & Assistance', icon: 'phone', role: 'Assistance 24/7, santé, sécurité, objets perdus' }
];
const LANGS = { fr: 'français', en: 'anglais', es: 'espagnol', pt: 'portugais', ar: 'arabe' };
const KIND_AGENT = { match: 'matchs', transport: 'mobilite', place: 'tourisme', stay: 'hebergement', fanzone: 'tourisme' };

/* ================= Planification locale (sans LLM) ================= */
const INTENTS = {
  matchs: /match|stade|billet|fifa|coupe du monde|mundial|fan ?zone|equipe|ticket|\bvs\b|\bversus\b/,
  mobilite: /\btrain|\btgv|boraq|\bave\b|navette|\bbus\b|transport|trajet|\bgare|ferry|bateau|\btaxi|aller a|aller de|comment aller|rejoindre|itineraire pour aller/,
  tourisme: /randonn|terroir|coop|artisan|village|toubkal|visite|excursion|\beco|argan|souk|activite|decouvr|que faire|a voir/,
  hebergement: /hotel|lodge|riad|dormir|nuit|heberg|chambre|logement|auberge/,
  urgence: /urgence|medecin|police|perdu|perte|\bvole\b|\bvol de|hopital|pharmacie|secours|malade|\bsos\b|accident|bless|aide moi|\bhelp\b/
};
const STOP = new Set('le la les un une des de du et a au aux pour moi je veux voudrais reserve reserver reservez stp svp merci mon ma mes en sur dans avec est quel quelle quels comment puis ensuite apres avant ce cet cette il elle nous vous on y the to from'.split(' '));
const NUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };

function localPlan(text) {
  const t = norm(text);
  let agents = Object.keys(INTENTS).filter(k => INTENTS[k].test(t));
  // Un simple nom de lieu n'appelle le tourisme que si aucun autre agent n'est concerné
  if (!agents.length && /imlil|atlas|ourika|essaouira|benhaddou|ounila/.test(t)) agents = ['tourisme'];
  const wantsBook = /reserv|achet|book|prend|commande|je veux (un|une|des|le|la)/.test(t);
  const wantsAdd = /ajout|itinerair|planifi|programme/.test(t) && !/voir|affich|montre/.test(t);
  const wantsCancel = /annul/.test(t);
  const pm = t.match(/(\d+|un|une|deux|trois|quatre|cinq|six)\s*(personnes?|pers\b|places?|billets?|adultes?|voyageurs?)/);
  const persons = pm ? (NUM[pm[1]] || +pm[1]) : 1;
  const nm = t.match(/(\d+|une|deux|trois|quatre)\s*nuits?/);
  const nights = nm ? (NUM[nm[1]] || +nm[1]) : 1;
  const cities = catalog.cities.filter(c => t.includes(norm(c.name)) || t.includes(c.key)).map(c => c.name);
  const toM = t.match(/(?:vers|pour|a destination de|jusqu'a|direction)\s+([a-z\- ]+)/);
  const to = toM && catalog.cities.find(c => toM[1].startsWith(norm(c.name)))?.name;
  const params = { city: cities[0] || null, to: to || null, persons, nights };
  const actions = [];
  const keywords = t.split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)).join(' ');

  const pick = kind => {
    const typeWanted = kind === 'transport' && (/navette/.test(t) ? 'navette' : /ferry|bateau/.test(t) ? 'ferry' : /bus/.test(t) ? 'bus' : /train|tgv|ave/.test(t) ? 'train' : null);
    let pool = tools.filter(kind, typeWanted ? { type: typeWanted } : {});
    if (kind === 'transport' && typeWanted === 'navette' && !params.to) {
      const mc = params.city || tools.findItem(store.db.bookings.find(b => b.kind === 'match')?.refId || 'M1').item.city;
      pool = pool.filter(x => norm(x.from).includes(norm(mc)) || norm(x.to).includes(norm(mc)) || catalog.matches.some(m => m.city === mc && norm(x.to).includes(norm(m.stadium).split(' ').pop()))) .concat(pool);
    }
    if (kind === 'transport' && params.to) { const p2 = pool.filter(x => norm(x.to).includes(norm(params.to))); if (p2.length) pool = p2; }
    const scored = pool.map(it => ({ it, s: keywords.split(' ').reduce((s, w) => s + (norm(Object.values(it).join(' ')).includes(w) ? 1 : 0), 0) }))
      .sort((a, b) => b.s - a.s);
    return scored[0] && (scored[0].s > 0 || typeWanted) ? scored[0].it : null;
  };

  if (wantsCancel) {
    const b = store.db.bookings.find(b => keywords.split(' ').some(w => norm(b.title).includes(w))) || store.db.bookings[0];
    if (b) { actions.push({ type: 'cancel', bookingId: b.id }); agents.push(KIND_AGENT[b.kind]); }
  } else if (wantsBook || wantsAdd) {
    // On ne réserve/ajoute que les types explicitement demandés
    const TARGET = {
      match: /billet|match|ticket| vs |maroc|espagne|portugal|bresil|argentine|france|senegal|japon|allemagne/,
      transport: /navette|train|tgv|bus|ferry|bateau|ave\b|boraq|transport/,
      stay: /nuit|lodge|hotel|riad|heberg|chambre|atelier|hostal/,
      place: /excursion|randonn|visite|toubkal|ourika|benhaddou|essaouira|cooperative|coop\b|activite/
    };
    const explicit = Object.keys(TARGET).filter(k => TARGET[k].test(` ${t} `));
    if (explicit.includes('transport') && !/billet|match|ticket/.test(t)) explicit.splice(explicit.indexOf('match') >>> 0, explicit.includes('match') ? 1 : 0);
    if (explicit.includes('stay') && !/excursion|randonn|visite|toubkal|ourika/.test(t) && explicit.includes('place')) explicit.splice(explicit.indexOf('place'), 1);
    const keep = new Set();
    const order = [['match', 'matchs'], ['transport', 'mobilite'], ['stay', 'hebergement'], ['place', 'tourisme']];
    for (const [kind, ag] of order) {
      if (!explicit.includes(kind)) continue;
      keep.add(ag);
      if (!agents.includes(ag)) agents.push(ag);
      const it = pick(kind);
      if (it) actions.push(wantsBook ? { type: 'book', refId: it.id, persons, nights } : { type: 'itinerary_add', refId: it.id });
    }
    // Réservation explicite : seuls les agents des éléments réservés répondent
    if (keep.size) agents = [...keep];
    if (wantsAdd && !actions.length) {
      const fz = catalog.fanzones.find(f => keywords.split(' ').some(w => norm(f.name + f.city).includes(w)));
      if (fz) actions.push({ type: 'itinerary_add', refId: fz.id });
    }
  }
  if (agents.includes('urgence')) {
    const category = /perdu|perte|oubli/.test(t) ? 'perte' : /vol/.test(t) ? 'vol' : /malade|medecin|hopital|pharmacie|bless/.test(t) ? 'sante' : /accident/.test(t) ? 'accident' : 'assistance';
    actions.push({ type: 'sos', category, description: text, location: params.city || '' });
  }
  // Aucune intention reconnue (salutation, bavardage…) → aucun agent : l'orchestrateur répond seul
  return { agents: [...new Set(agents)], params, actions, mode: 'local' };
}

/* ================= Planification par LLM ================= */
function catalogBrief() {
  const c = catalog;
  return [
    'MATCHS: ' + c.matches.map(m => `${m.id}=${m.teams} (${m.city}, ${m.stadium}, ${m.day} ${m.date} ${m.time}, ${m.price}€)`).join(' | '),
    'TRANSPORTS: ' + c.transports.map(t => `${t.id}=${t.name} ${t.type} ${t.from}→${t.to} ${t.depart} ${t.price}€`).join(' | '),
    'EXCURSIONS: ' + c.places.map(p => `${p.id}=${p.name} (${p.city}, ${p.price}€)`).join(' | '),
    'HEBERGEMENTS: ' + c.stays.map(s => `${s.id}=${s.name} (${s.city}, ${s.price}€)`).join(' | '),
    'FANZONES: ' + c.fanzones.map(f => `${f.id}=${f.name} (${f.city})`).join(' | '),
    'RESERVATIONS_DU_VOYAGEUR: ' + (store.db.bookings.map(b => `${b.id}=${b.title}`).join(' | ') || 'aucune')
  ].join('\n');
}
async function llmPlan(text, history) {
  const system = `Tu es l'Orchestrateur d'un assistant touristique multi-agents pour la Coupe du Monde 2030 (Maroc, Espagne, Portugal).
Agents disponibles : matchs, mobilite, tourisme, hebergement, urgence.
Catalogue (utilise UNIQUEMENT ces identifiants) :
${catalogBrief()}
RÈGLE ESSENTIELLE : mobilise le MINIMUM d'agents, uniquement ceux dont le domaine est directement concerné par la demande (le plus souvent un seul). Salutation, remerciement, bavardage, question sur toi ou hors sujet → "agents": [] et "reply" = ta réponse courte et chaleureuse (dans la langue de l'utilisateur) qui propose ton aide.
Produis un plan JSON : {"reply":"...(seulement si agents est vide)","agents":[...ids d'agents utiles...],"params":{"city":string|null,"to":string|null,"persons":number,"nights":number},
"actions":[ {"type":"book","refId":"M1","persons":2,"nights":1} | {"type":"itinerary_add","refId":"P1"} | {"type":"fifa_redirect","refId":"M1"} | {"type":"cancel","bookingId":"B..."} | {"type":"sos","category":"perte|vol|sante|accident|assistance","description":"...","location":"..."} ]}
Règles : n'ajoute une action "book" que si l'utilisateur demande explicitement de réserver/acheter ; "itinerary_add" s'il demande d'ajouter/planifier ; "sos" pour toute urgence ; "cancel" pour une annulation. Les billets de match ne se vendent PAS ici (vente exclusive FIFA) : pour toute demande d'achat/réservation de billet de match utilise "fifa_redirect" et jamais "book". Sinon actions = [].`;
  const out = await llm.complete({ system, messages: [...history.slice(-6), { role: 'user', content: text }], json: true, maxTokens: 500 });
  const plan = llm.parseJSON(out);
  plan.agents = (plan.agents || []).filter(a => KIND_AGENT_VALUES.has(a));
  plan.params = { persons: 1, nights: 1, ...(plan.params || {}) };
  plan.actions = (plan.actions || []).filter(a => a && a.type);
  plan.mode = 'llm';
  return plan;
}
const KIND_AGENT_VALUES = new Set(['matchs', 'mobilite', 'tourisme', 'hebergement', 'urgence']);

/* ================= Exécution des actions ================= */
function runActions(plan, ctx) {
  const results = [];
  for (const a of plan.actions) {
    try {
      // Billets de match : vendus uniquement par la FIFA → redirection vers la billetterie officielle
      if (a.type === 'fifa_redirect' || (a.type === 'book' && tools.findItem(a.refId)?.kind === 'match')) {
        const f = tools.findItem(a.refId);
        results.push({ agent: 'matchs', type: 'fifa', ok: true, match: f?.item || null, url: catalog.fifaTickets.url });
        continue;
      }
      if (a.type === 'book') {
        const f = tools.findItem(a.refId); if (!f) throw new Error(`Référence inconnue ${a.refId}`);
        const b = tools.createBooking({ refId: a.refId, persons: a.persons || plan.params.persons, nights: a.nights || plan.params.nights, by: KIND_AGENT[f.kind] });
        results.push({ agent: KIND_AGENT[f.kind], type: 'book', ok: true, booking: b });
      } else if (a.type === 'itinerary_add') {
        const f = tools.findItem(a.refId); if (!f) throw new Error(`Référence inconnue ${a.refId}`);
        const s = tools.addItinerary({ refId: a.refId });
        results.push({ agent: 'orchestrateur', type: 'itinerary_add', ok: true, step: s });
      } else if (a.type === 'cancel') {
        const b = tools.cancelBooking(a.bookingId);
        results.push({ agent: KIND_AGENT[b.kind], type: 'cancel', ok: true, booking: b });
      } else if (a.type === 'sos') {
        const inc = tools.createIncident({ category: a.category, description: a.description || ctx.text, location: a.location || ctx.location?.label || '', lat: ctx.location?.lat, lng: ctx.location?.lng });
        results.push({ agent: 'urgence', type: 'sos', ok: true, incident: inc });
      }
    } catch (e) { results.push({ agent: a.type === 'sos' ? 'urgence' : (tools.findItem(a.refId)?.kind && KIND_AGENT[tools.findItem(a.refId).kind]) || 'orchestrateur', type: a.type, ok: false, error: e.message }); }
  }
  return results;
}

/* ================= Données de chaque agent ================= */
function agentData(id, plan) {
  const { city, to } = plan.params || {};
  const c = city || to;
  if (id === 'matchs') { const m = tools.filter('match', c ? { city: c } : {}); return { matchs: (m.length ? m : catalog.matches).slice(0, 3), mesBillets: store.db.bookings.filter(b => b.kind === 'match').slice(0, 3) }; }
  if (id === 'mobilite') { let t = tools.filter('transport', to ? { to } : c ? { city: c } : {}); if (!t.length) t = catalog.transports.slice(0, 3); return { transports: t.slice(0, 4) }; }
  if (id === 'tourisme') { const p = tools.filter('place', c ? { city: c } : {}); return { excursions: (p.length ? p : catalog.places.filter(x => x.eco)).slice(0, 3), fanzones: tools.filter('fanzone', c ? { city: c } : {}).slice(0, 2) }; }
  if (id === 'hebergement') { const s = tools.filter('stay', c ? { city: c } : {}); return { hebergements: (s.length ? s : catalog.stays).slice(0, 3) }; }
  if (id === 'urgence') return { numeros: catalog.emergency };
  return {};
}

/* ================= Rédaction (templates locaux) ================= */
function fmtAction(r) {
  if (!r.ok) return `⚠️ Action impossible : ${r.error}`;
  if (r.type === 'book') { const b = r.booking; return `✅ Réservé : ${b.title} — ${b.persons} pers.${b.nights > 1 ? `, ${b.nights} nuits` : ''}${b.total ? `, ${b.total} €` : ' (gratuit)'}${b.seat ? `, ${b.seat}` : ''}${b.payment ? `, payé par ${b.payment.brand} •••• ${b.payment.last4} (mode test)` : ''}. Réf. ${b.id}.`; }
  if (r.type === 'cancel') return `❎ Réservation annulée : ${r.booking.title} (réf. ${r.booking.id})${r.booking.payment ? ', remboursée' : ''}.`;
  if (r.type === 'fifa') return `🎟 Les billets de match sont vendus uniquement par la FIFA${r.match ? ` (${r.match.teams})` : ''} : achetez-les sur la billetterie officielle ${r.url}`;
  if (r.type === 'itinerary_add') return `📍 Ajouté à votre itinéraire : ${r.step.title} (${r.step.when}).`;
  if (r.type === 'sos') return `🚨 Dossier ${r.incident.id} ouvert (${r.incident.category}). ${r.incident.advice}`;
  return '';
}
function localMessage(id, data, acts) {
  const done = acts.map(fmtAction).join(' ');
  if (id === 'matchs') return done || data.matchs.slice(0, 2).map(m => `${m.teams} — ${m.stadium}, ${m.day} ${m.time} (${m.capacity}% de capacité, ${m.seatsLeft} places, ${m.price} €)`).join(' • ') + '. Billets vendus uniquement par la FIFA (je ne peux pas les vendre) : ' + catalog.fifaTickets.url;
  if (id === 'mobilite') return done || data.transports.slice(0, 2).map(t => `${t.name} ${t.from} → ${t.to}, départ ${t.depart} (${t.duration}, ${t.price ? t.price + ' €' : 'gratuit'})`).join(' • ') + '.';
  if (id === 'tourisme') return done || data.excursions.slice(0, 2).map(p => `${p.name} (${p.type}, ★ ${p.rating}, ${p.price} €) : ${p.desc}`).join(' • ');
  if (id === 'hebergement') return done || data.hebergements.slice(0, 2).map(s => `${s.name} — ★ ${s.rating}, ${s.type}, ${s.price} €${s.activity ? '' : '/nuit'}`).join(' • ') + '.';
  if (id === 'urgence') return done || 'Assistance 24/7 : Police 19 · Gendarmerie 177 · SAMU 141 (Maroc) · 112 (Espagne/Portugal).';
  return done;
}
function localSummary(plan, results) {
  const ok = results.filter(r => r.ok);
  if (ok.some(r => r.type === 'sos')) return "J'ai alerté l'Agent Urgence : votre dossier est ouvert et un conseiller vous rappelle. Suivez les consignes ci-dessus.";
  if (ok.length) return `Vos agents ont exécuté ${ok.length} action(s) : ${ok.map(r => r.type === 'book' ? 'réservation' : r.type === 'fifa' ? 'redirection vers la billetterie FIFA' : r.type === 'cancel' ? 'annulation' : 'ajout à l’itinéraire').join(', ')}. Tout est synchronisé sur le web et le mobile.`;
  if (results.length) return 'Je n’ai pas pu exécuter votre demande — voir le détail ci-dessus.';
  return `Vos agents ont coordonné votre trajet${plan.params.city ? ' vers ' + plan.params.city : ''}. Demandez-moi de réserver, d’ajouter une étape ou d’annuler.`;
}

/* ================= Boucle principale ================= */
function track(id, ms, action) {
  const s = store.db.agentStats[id] ||= { calls: 0, totalMs: 0, actions: 0, last: null };
  s.calls++; s.totalMs += ms; s.last = now(); if (action) s.actions++;
}
function log(agentId, message, sessionId) {
  const e = { id: uid('L'), at: now(), agentId, agent: AGENTS.find(a => a.id === agentId)?.name, message: String(message).slice(0, 400), sessionId };
  store.db.logs.unshift(e); store.db.logs = store.db.logs.slice(0, 200);
  return e;
}
function stream(sessionId, step) { bus.emit('change', { scope: 'agent', sessionId, step }); }

async function orchestrate({ message, sessionId = 'web', lang = 'fr', location = null, source = 'web' }) {
  const text = String(message).slice(0, 600);
  const t0 = Date.now();
  const p = llm.provider();
  const history = (store.db.chats[sessionId] ||= []);
  const runId = uid('R');
  stream(sessionId, { runId, phase: 'start', text, source });

  // 1. Plan
  let plan;
  try { plan = p.id === 'local' ? localPlan(text) : await llmPlan(text, history); }
  catch (e) { plan = localPlan(text); plan.fallback = e.message.slice(0, 120); }
  const orchStep = { runId, agentId: 'orchestrateur', agent: 'Agent Orchestrateur', icon: 'bot',
    message: `Scénario : « ${text} » → délégation à ${plan.agents.length} agent(s) : ${plan.agents.map(a => AGENTS.find(x => x.id === a).name.replace('Agent ', '')).join(', ')}${plan.actions.length ? ` • ${plan.actions.length} action(s) planifiée(s)` : ''}.` };
  log('orchestrateur', orchStep.message, sessionId);
  track('orchestrateur', Date.now() - t0);

  // Aucun agent concerné (salutation, remerciement, hors-sujet) → l'orchestrateur répond seul
  if (!plan.agents.length && !plan.actions.length) {
    let reply = (plan.reply || '').trim();
    if (!reply && p.id !== 'local') {
      try { reply = (await llm.complete({ system: `Tu es l'Orchestrateur IA d'un assistant touristique Mundial 2030 (matchs, transports, excursions terroir, hébergements, urgences). Réponds en ${LANGS[lang] || 'français'}, en 1 à 2 phrases, chaleureux, sans markdown, et propose ton aide.`, messages: [...history.slice(-4), { role: 'user', content: text }], maxTokens: 140 })).trim(); } catch {}
    }
    if (!reply && /merci|thanks|shukran|gracias|obrigad/i.test(text)) reply = `Avec plaisir ${store.db.user.first} ! Je reste disponible pour vos matchs, transports, excursions, hébergements ou urgences.`;
    if (!reply) reply = `Bonjour ${store.db.user.first} ! Je suis l'orchestrateur Mundial 2030. Je peux vous aider pour les matchs et billets, les transports et navettes, les excursions terroir, l'hébergement ou une urgence. Que souhaitez-vous faire ?`;
    const step = { runId, agentId: 'orchestrateur', agent: 'Agent Orchestrateur', icon: 'bot', message: reply, ms: Date.now() - t0, actions: [] };
    stream(sessionId, step); log('orchestrateur', reply, sessionId);
    history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
    store.db.chats[sessionId] = history.slice(-12);
    stream(sessionId, { runId, phase: 'done', summary: '', ms: step.ms, provider: p.label });
    store.save();
    return { runId, scenario: text, provider: p.label, mode: plan.mode, fallback: plan.fallback, agentsUsed: 1, route: orchStep.message, steps: [step], results: [], summary: '', ms: step.ms, actions: [] };
  }

  // 2. Exécution
  const results = runActions(plan, { text, location });
  results.filter(r => r.type === 'itinerary_add' && !plan.agents.includes(KIND_AGENT[tools.findItem(r.step.refId)?.kind])).forEach(r => { const a = KIND_AGENT[tools.findItem(r.step.refId)?.kind]; if (a) plan.agents.push(a); });
  results.forEach(r => { if (r.type === 'itinerary_add') r.agent = KIND_AGENT[tools.findItem(r.step.refId)?.kind] || 'orchestrateur'; });

  // 3. Réponses des agents (en parallèle)
  const steps = await Promise.all(plan.agents.map(async id => {
    const a0 = Date.now(), a = AGENTS.find(x => x.id === id);
    const data = agentData(id, plan), acts = results.filter(r => r.agent === id);
    let msg;
    if (p.id !== 'local') {
      try {
        msg = await llm.complete({
          system: `Tu es ${a.name} (${a.role}) dans un assistant touristique multi-agents Mundial 2030. Réponds en ${LANGS[lang] || 'français'}, en 2 à 3 phrases maximum, concrètes, sans markdown. Base-toi UNIQUEMENT sur les DONNÉES et ACTIONS fournies ; si une action a été exécutée, confirme-la avec sa référence et son prix. N'invente rien. Les billets de match sont vendus uniquement par la FIFA : donne le lien de la billetterie officielle fourni et ne prétends jamais les vendre.`,
          messages: [{ role: 'user', content: `Demande du voyageur : ${text}\nDONNÉES : ${JSON.stringify(data)}\nACTIONS EXÉCUTÉES : ${JSON.stringify(acts.map(r => r.ok ? { type: r.type, ...(r.booking ? { ref: r.booking.id, titre: r.booking.title, total: r.booking.total, personnes: r.booking.persons, siege: r.booking.seat, paiement: r.booking.payment ? `${r.booking.payment.brand} ${r.booking.payment.last4} (mode test)` : undefined } : {}), ...(r.url ? { lien_billetterie_FIFA: r.url } : {}), ...(r.incident ? { dossier: r.incident.id, consigne: r.incident.advice } : {}), ...(r.step ? { etape: r.step.title } : {}) } : { type: r.type, erreur: r.error }))}` }],
          maxTokens: 260
        });
      } catch (e) { msg = localMessage(id, data, acts); }
    } else msg = localMessage(id, data, acts);
    const step = { runId, agentId: id, agent: a.name, icon: a.icon, message: msg.trim(), ms: Date.now() - a0, actions: acts };
    track(id, Date.now() - a0, acts.length); log(id, step.message, sessionId); stream(sessionId, step);
    return step;
  }));

  // 4. Synthèse : uniquement si plusieurs agents ont répondu (sinon la réponse de l'agent suffit)
  let summary = '';
  if (steps.length < 2) { /* réponse unique : pas de synthèse */ }
  else if (p.id !== 'local') {
    try {
      summary = (await llm.complete({ system: `Tu es l'Orchestrateur IA. Résume en ${LANGS[lang] || 'français'} en 1 à 2 phrases ce que les agents ont fait pour le voyageur et la prochaine étape conseillée. Sans markdown.`,
        messages: [{ role: 'user', content: `Demande : ${text}\nRéponses des agents : ${steps.map(s => s.agent + ': ' + s.message).join('\n')}` }], maxTokens: 160 })).trim();
    } catch { summary = localSummary(plan, results); }
  } else summary = localSummary(plan, results);

  history.push({ role: 'user', content: text }, { role: 'assistant', content: summary || steps.map(x => x.message).join(' ') });
  store.db.chats[sessionId] = history.slice(-12);
  if (summary) log('orchestrateur', 'Synthèse : ' + summary, sessionId);
  const out = { runId, scenario: text, provider: p.label, mode: plan.mode, fallback: plan.fallback, agentsUsed: plan.agents.length + 1, route: orchStep.message,
    steps, results, summary, ms: Date.now() - t0,
    actions: ["Voir l'itinéraire complet", 'Réserver navettes'] };
  stream(sessionId, { runId, phase: 'done', summary, ms: out.ms, provider: p.label });
  store.save();
  return out;
}

function agentsStatus() {
  const p = llm.provider();
  return AGENTS.map(a => {
    const s = store.db.agentStats[a.id] || { calls: 0, totalMs: 0, actions: 0, last: null };
    return { ...a, status: 'synchronisé', engine: p.label, calls: s.calls, actions: s.actions, avgMs: s.calls ? Math.round(s.totalMs / s.calls) : 0, last: s.last };
  });
}

module.exports = { AGENTS, orchestrate, agentsStatus, localPlan };