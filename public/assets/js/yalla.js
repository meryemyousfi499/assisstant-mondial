/**
 * Yalla — assistant unique (web + mobile).
 * Une seule voix : réponse + cartes visuelles + suggestions + avis + « parler à un conseiller ».
 * Dépend de : api.js (API, SESSION, esc), i18n.js (I18N), qrcode.js (qrSVG), et des fonctions de page toast()/guard().
 */
const Yalla = (() => {
  const TX = {
    fr: {
      name: 'Yalla', hello: n => `Salut ${n} ! Je suis Yalla, votre assistant pour la Coupe du Monde 2030 et le terroir. Voici trois façons de m’utiliser :`,
      ex: ['Je veux des billets pour Maroc vs Portugal', 'Réserve une navette pour le stade', 'Que faire près d’Imlil ?'],
      disclaimer: 'Yalla est une IA : elle peut se tromper. Vérifiez les informations importantes (horaires, prix, billets).',
      tabs: { before: 'Avant le match', day: 'Jour du match', urgent: 'Urgence' },
      chips: { before: ['Quels matchs à Casablanca ?', 'Comment aller de Casablanca à Marrakech ?', 'Où dormir à Imlil ?'], day: ['Comment aller au stade ?', 'Réserve une navette pour le stade', 'Où regarder le match à Marrakech ?'], urgent: ['J’ai perdu mon passeport', 'Numéros d’urgence', 'J’ai besoin d’un médecin'] },
      book: 'Réserver', add: '+ Itinéraire', fifa: 'Billetterie FIFA', night: '/nuit', free: 'gratuit', pers: 'pers.', ref: 'Réf.',
      added: 'Ajouté à l’itinéraire ✓', booked: 'Réservation confirmée', cancelled: 'Réservation annulée', itin: 'Ajouté à votre itinéraire',
      sos: 'Dossier d’assistance', up: 'Réponse utile', down: 'Réponse à améliorer', thanks: 'Merci pour votre avis !', advisor: 'Parler à un conseiller',
      advPh: 'Téléphone ou e-mail (facultatif)', advSend: 'Envoyer', advOk: 'C’est noté : un conseiller vous contactera très vite.', paid: 'payé', typing: 'Yalla écrit…'
    },
    en: {
      name: 'Yalla', hello: n => `Hi ${n}! I’m Yalla, your assistant for the 2030 World Cup and local discoveries. Here are three ways to use me:`,
      ex: ['I want tickets for Morocco vs Portugal', 'Book a shuttle to the stadium', 'What to do near Imlil?'],
      disclaimer: 'Yalla is an AI and can make mistakes. Please double-check important information (times, prices, tickets).',
      tabs: { before: 'Before the match', day: 'Match day', urgent: 'Emergency' },
      chips: { before: ['Which matches are in Casablanca?', 'How do I get from Casablanca to Marrakech?', 'Where can I stay in Imlil?'], day: ['How do I get to the stadium?', 'Book a shuttle to the stadium', 'Where can I watch the match in Marrakech?'], urgent: ['I lost my passport', 'Emergency numbers', 'I need a doctor'] },
      book: 'Book', add: '+ Itinerary', fifa: 'FIFA ticket office', night: '/night', free: 'free', pers: 'pax', ref: 'Ref.',
      added: 'Added to itinerary ✓', booked: 'Booking confirmed', cancelled: 'Booking cancelled', itin: 'Added to your itinerary',
      sos: 'Assistance case', up: 'Helpful', down: 'Needs improvement', thanks: 'Thanks for your feedback!', advisor: 'Talk to an advisor',
      advPh: 'Phone or e-mail (optional)', advSend: 'Send', advOk: 'Noted: an advisor will contact you very soon.', paid: 'paid', typing: 'Yalla is typing…'
    }
  };
  const t = () => TX[I18N.lang === 'fr' ? 'fr' : 'en'];
  const linkify = s => esc(s).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const money = v => v ? `${v} €` : t().free;

  let cfg = null;
  const rendered = new Set(), pending = new Set(), memo = {};

  const scroll = () => { const s = cfg.scroller; s.scrollTop = s.scrollHeight; };
  const add = html => { cfg.feed.insertAdjacentHTML('beforeend', html); scroll(); };
  const userBubble = text => add(`<div class="bub me">${esc(text)}</div>`);
  const typing = on => { document.getElementById('yTyping')?.remove(); if (on) add(`<div class="bub ai ytyping" id="yTyping" role="status" aria-label="${esc(t().typing)}"><span class="ydots"><i></i><i></i><i></i></span></div>`); };

  function cardHTML(c) {
    const X = t();
    if (c.type === 'booking') {
      const b = c.booking;
      return `<div class="ycard ok"><span class="qr">${qrSVG(b.qr)}</span><div class="yc-body"><b>✅ ${esc(b.title)}</b><span>${esc(X.booked)} • ${esc(b.date)}${b.time ? ' ' + esc(b.time) : ''} • ${b.persons} ${X.pers}${b.seat ? ' • ' + esc(b.seat) : ''}</span><span>${X.ref} ${esc(b.id)} • ${money(b.total)}${b.payment ? ` • 💳 ${esc(b.payment.brand)} •••• ${esc(b.payment.last4)}` : ''}</span></div></div>`;
    }
    if (c.type === 'cancelled') return `<div class="ycard"><div class="yc-body"><b>❎ ${esc(c.booking.title)}</b><span>${esc(X.cancelled)} • ${X.ref} ${esc(c.booking.id)}</span></div></div>`;
    if (c.type === 'itinerary') return `<div class="ycard ok"><div class="yc-body"><b>📍 ${esc(c.step.title)}</b><span>${esc(X.itin)} • ${esc(c.step.when || '')}</span></div></div>`;
    if (c.type === 'fifa') return `<div class="ycard"><div class="yc-body"><b>🎟 ${esc(c.title)}</b>${c.sub ? `<span>${esc(c.sub)}</span>` : ''}<a class="ybtn solid" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.label || X.fifa)}</a></div></div>`;
    if (c.type === 'sos') return `<div class="ycard warn"><div class="yc-body"><b>🚨 ${esc(X.sos)} ${esc(c.incident.id)}</b><span>${esc(c.incident.advice || '')}</span><span class="ynum">${(c.numbers || []).map(n => `<a href="tel:${esc(n.number)}">${esc(n.label)} ${esc(n.number)}</a>`).join('')}</span></div></div>`;
    // type 'item' : fiche catalogue
    const btns = [];
    if (c.kind === 'match') btns.push(`<a class="ybtn solid" href="${esc(c.fifaUrl)}" target="_blank" rel="noopener">🎟 ${esc(X.fifa)}</a>`);
    else if (c.bookable) btns.push(`<button class="ybtn solid" data-yb="${esc(c.refId)}">${esc(X.book)}</button>`);
    btns.push(`<button class="ybtn" data-ya="${esc(c.refId)}">${esc(X.add)}</button>`);
    return `<div class="ycard">${c.img ? `<img src="assets/img/${esc(c.img)}" alt="">` : ''}<div class="yc-body"><button class="ylink" data-yd="${esc(c.refId)}"><b>${esc(c.title)}</b></button><span>${esc(c.sub)}</span><span><b>${money(c.price)}${c.price && c.perNight ? X.night : ''}</b></span><div class="yacts">${btns.join('')}</div></div></div>`;
  }

  function replyHTML(r) {
    const X = t();
    memo[r.messageId] = { q: r.question || '', reply: r.reply };
    return `<div class="ymsg" data-mid="${esc(r.messageId)}"><div class="bub ai yreply">${linkify(r.reply)}</div>
      ${(r.cards || []).length ? `<div class="ycards">${r.cards.map(cardHTML).join('')}</div>` : ''}
      <div class="yfoot"><button class="ybtn ghost" data-yf="up" aria-label="${esc(X.up)}" title="${esc(X.up)}">👍</button><button class="ybtn ghost" data-yf="down" aria-label="${esc(X.down)}" title="${esc(X.down)}">👎</button><button class="ybtn ghost" data-yadv>${esc(X.advisor)}</button><span class="yslot"></span></div>
      ${(r.suggestions || []).length ? `<div class="ysugg">${r.suggestions.map(s => `<button data-ys="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div>`;
  }

  function contextTab() {
    try {
      const S = cfg.getState();
      if (S.incidents.some(i => i.status !== 'résolu')) return 'urgent';
      const today = new Date().toISOString().slice(0, 10);
      if (S.catalog.matches.some(m => m.date === today)) return 'day';
    } catch {}
    return 'before';
  }
  function chipsHTML(tab) {
    const X = t();
    return `<div class="ytabs" role="tablist">${Object.keys(X.tabs).map(k => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-ytab="${k}">${esc(X.tabs[k])}</button>`).join('')}</div>
      <div class="ysugg" data-ychips>${X.chips[tab].map(s => `<button data-ys="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  }
  function welcome() {
    const X = t(), first = (() => { try { return cfg.getState().user.first; } catch { return ''; } })();
    cfg.feed.innerHTML = `<div class="ymsg ywelcome"><div class="bub ai">${esc(X.hello(first))}</div>
      <div class="yex">${X.ex.map((s, i) => `<button data-ys="${esc(s)}"><i>${i + 1}</i>${esc(s)}</button>`).join('')}</div>
      <div class="ynote">ⓘ ${esc(X.disclaimer)}</div>${chipsHTML(contextTab())}</div>`;
  }

  async function send(text) {
    text = String(text || '').trim(); if (!text) return;
    if (cfg.beforeSend) cfg.beforeSend();
    pending.add(text); userBubble(text); typing(true);
    try {
      const r = await API.chat(text, { source: cfg.source });
      typing(false);
      if (!rendered.has(r.runId)) { rendered.add(r.runId); r.question = text; add(replyHTML(r)); }
      if (cfg.afterReply) cfg.afterReply(r);
    } catch (e) { typing(false); add(`<div class="bub ai">⚠️ ${esc(e.message)}</div>`); }
    pending.delete(text);
  }

  // Synchronisation web ↔ mobile (même navigateur / même session)
  function onEvent(e) {
    if (!cfg || e.scope !== 'chat' || e.sessionId !== SESSION) return;
    if (e.type === 'user') {
      if (pending.has(e.text) || rendered.has('u' + e.runId)) return;
      rendered.add('u' + e.runId); userBubble(e.text); typing(true);
    } else if (e.type === 'reply' && !rendered.has(e.runId)) {
      rendered.add(e.runId); typing(false); add(replyHTML(e));
      if (cfg.afterReply) cfg.afterReply(e);
    }
  }

  function click(ev) {
    const b = ev.target.closest('button, a'); if (!b || !cfg.feed.contains(b)) return;
    const d = b.dataset, msg = b.closest('.ymsg');
    if (d.ys) return send(d.ys);
    if (d.ytab) { const w = b.closest('.ymsg'); w.querySelectorAll('[data-ytab]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); w.querySelector('[data-ychips]').innerHTML = t().chips[d.ytab].map(s => `<button data-ys="${esc(s)}">${esc(s)}</button>`).join(''); return; }
    if (d.yb) return cfg.onBook(d.yb);
    if (d.yd) return cfg.onDetail(d.yd);
    if (d.ya) return guard(() => API.addStep({ refId: d.ya }), t().added);
    if (d.yf) {
      const m = memo[msg.dataset.mid] || {};
      msg.querySelectorAll('[data-yf]').forEach(x => x.classList.toggle('on', x === b));
      API.feedback({ messageId: msg.dataset.mid, rating: d.yf, question: m.q, reply: m.reply }).then(() => { msg.querySelector('.yslot').textContent = t().thanks; }).catch(() => {});
      return;
    }
    if (b.hasAttribute('data-yadv')) {
      const slot = msg.querySelector('.yslot'), X = t();
      slot.innerHTML = `<form class="yadv"><input type="text" maxlength="80" placeholder="${esc(X.advPh)}" aria-label="${esc(X.advPh)}"><button class="ybtn solid">${esc(X.advSend)}</button></form>`;
      const f = slot.querySelector('form'); f.querySelector('input').focus();
      f.onsubmit = async e => { e.preventDefault(); try { await API.advisor({ sessionId: SESSION, contact: f.querySelector('input').value, message: (memo[msg.dataset.mid] || {}).q || '' }); slot.textContent = X.advOk; } catch (err) { toast('⚠️ ' + err.message, 3500); } };
    }
  }

  function init(c) { cfg = c; cfg.feed.addEventListener('click', click); welcome(); }
  return { init, send, onEvent, welcome, typing };
})();
