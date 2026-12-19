/* =====================================================================
   Application mobile — branchée sur l'API réelle et synchronisée
   en temps réel (SSE) avec le tableau de bord web.
   ===================================================================== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
let S = null, mmap, fmap, current = 'home';
const shown = new Set();

if (params.has('embed')) document.body.classList.add('embed');
else if (innerWidth > 520) document.body.classList.add('framed');

/* ---------- Utilitaires ---------- */
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), ms); }
function sheet(html) { $('#sheetBody').innerHTML = html; hydrateIcons($('#sheetBody')); $('#sheet').classList.add('on'); }
const closeSheet = () => $('#sheet').classList.remove('on');
const price = v => v ? `${v} €` : 'gratuit';
const find = id => { for (const [k, kind] of [['matches', 'match'], ['transports', 'transport'], ['places', 'place'], ['stays', 'stay'], ['fanzones', 'fanzone']]) { const it = S.catalog[k].find(x => x.id === id); if (it) return { kind, it }; } return null; };
const titleOf = (kind, it) => kind === 'match' ? `${it.teams} — ${it.stadium}` : kind === 'transport' ? `${it.name} : ${it.from} → ${it.to}` : it.name;
function qrSVG(text, cell = 2) { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell, margin: 0 }); }
async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast('⚠️ ' + e.message, 4000); } }

/* ---------- Onglets ---------- */
function tab(name) {
  current = name;
  $$('.page').forEach(p => p.classList.toggle('on', p.dataset.page === name));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'assistant') {
    if (!mmap) mmap = buildMap($('#mmap'), { compact: true, interactive: false });
    setTimeout(() => { mmap.invalidateSize(); mmap.fitBounds(L.latLngBounds([[41.2, -10.5], [30.2, -2]]), { paddingTopLeft: [4, 4], paddingBottomRight: [4, 30] }); }, 30);
  }
  if (name === 'fan' && S) {
    if (!fmap) { fmap = buildMap($('#fmap'), { compact: true }); addCatalogLayers(fmap, S.catalog).fanzone.addTo(fmap); }
    setTimeout(() => fmap.invalidateSize(), 30);
  }
}

/* ---------- Rendu ---------- */
async function refresh() {
  S = await API.state();
  render();
}
function render() {
  const u = S.user, B = S.bookings;
  $('#uName').textContent = u.first; $('#pName').textContent = u.name; $('#uCity').textContent = u.city;
  const tix = B.filter(b => b.kind === 'match'), tr = B.filter(b => b.kind === 'transport');
  $('#cTix').textContent = tix.length || ''; $('#cTr').textContent = tr.length || ''; $('#cItin').textContent = S.itinerary.length || '';
  $('#bellDot').hidden = !S.notifications.some(n => !n.read);

  // Prochain événement : billet réservé sinon prochain match
  const m = tix[0] ? find(tix[0].refId).it : S.catalog.matches[0];
  $('#evTitle').textContent = `Prochain événement : ${m.day} ${m.time}`;
  $('#evPlace').textContent = `${m.teams} — ${m.stadium}`;
  $('#evSub').textContent = tix[0] ? `🎟 ${tix[0].persons} billet(s) • Navettes spéciales activées` : `${m.seatsLeft} places • ${m.price} € — touchez pour réserver`;
  $('#eventCard').onclick = () => tix[0] ? ticketsSheet() : detail(m.id);

  // Échappées régionales
  const [hero, ...minis] = S.catalog.places;
  $('#hero').innerHTML = `<img src="assets/img/${hero.img}" alt=""><div><b>${esc(hero.name)}</b><span>${esc(hero.type)} • <i class="star" style="font-style:normal">★</i> ${hero.rating}</span></div>`;
  $('#hero').onclick = () => detail(hero.id);
  $('#minis').innerHTML = minis.slice(0, 3).map(p => `<div data-ref="${p.id}"><img src="assets/img/${p.img}" alt=""><b>${esc(p.name).replace(' &amp; ', ' &amp;<br>')}</b></div>`).join('');
  $$('#minis [data-ref]').forEach(d => d.onclick = () => detail(d.dataset.ref));

  // Assistant : cartes alimentées par les vraies réservations
  $('#nActive').textContent = S.agents.length - 1;
  $('#engineM').textContent = S.provider.label;
  const t = tr[0];
  $('#ticketCard').className = 'mcard ticketc' + (t ? '' : ' empty');
  $('#ticketCard').innerHTML = t
    ? `<div class="tk-l"><b>${esc(t.title.split(':')[0])}</b><span>Billet Validé QR Code • ${esc(t.title.split(':')[1] || '')}</span><div class="tk-row"><div><small>Départ</small><b>${t.time || '—'}</b></div><div><small>Siège</small><b>${esc((t.seat || '—').split('•')[0])}</b></div></div></div><div class="tk-r"><div id="qr">${qrSVG(t.qr)}</div><span>Billet validé</span></div>`
    : `<span>Aucun billet de train réservé.</span><button class="mini solid" id="tkBook">Réserver un train</button>`;
  $('#ticketCard').onclick = e => { if (e.target.id === 'tkBook') bookSheet('T1'); else if (t) ticketsSheet('transport'); };
  const stay = B.find(b => b.kind === 'stay' && !find(b.refId)?.it.activity);
  const act = B.find(b => (b.kind === 'stay' && find(b.refId)?.it.activity) || b.kind === 'place');
  const card = (el, b, fallbackId) => {
    const f = find(b ? b.refId : fallbackId), it = f.it;
    el.innerHTML = `<img src="assets/img/${it.img}" alt=""><div style="flex:1"><b>${esc(it.name)}</b><span>${b ? `✓ Réservé • ${b.persons} pers.${b.nights > 1 ? ' • ' + b.nights + ' nuits' : ''}` : `<i class="star">★</i> ${it.rating} ${esc(it.type)} • ${it.price} €`}</span></div>${b ? '' : '<button class="mini solid">Réserver</button>'}`;
    el.onclick = () => b ? ticketsSheet() : bookSheet(it.id);
  };
  card($('#stayCard'), stay, 'S1'); card($('#actCard'), act, 'S2');

  renderItin(); renderFan(); renderProfile();
  I18N.apply();
}
function renderItin() {
  $('#itinSub').textContent = `${S.itinerary.length} étape(s) • synchronisé avec le web`;
  $('#itinList').innerHTML = S.itinerary.map((s, i) => `<div class="li"><time>${esc(s.when)}</time><div class="grow"><b>${esc(s.title)}</b><span>${esc(s.sub)}</span></div><div class="ops">
    <button class="mini" data-mv="up" data-id="${s.id}" ${i ? '' : 'disabled'}>↑</button><button class="mini" data-del="${s.id}">✕</button></div></div>`).join('') || `<div class="empty">${T('empty')}</div>`;
  $$('#itinList [data-mv]').forEach(b => b.onclick = () => guard(() => API.moveStep(b.dataset.id, 'up')));
  $$('#itinList [data-del]').forEach(b => b.onclick = () => guard(() => API.delStep(b.dataset.del), 'Étape supprimée'));
}
function renderFan() {
  $('#fanList').innerHTML = S.catalog.fanzones.map(f => `<div class="li"><span class="tile-ic t-green">${icon('ball', 18)}</span><div class="grow"><b>${esc(f.name)}</b><span>${esc(f.city)} • ${esc(f.desc)}</span></div><button class="mini" data-fz="${f.id}">+ Itinéraire</button></div>`).join('');
  $$('[data-fz]').forEach(b => b.onclick = () => guard(() => API.addStep({ refId: b.dataset.fz }), 'Ajouté à l’itinéraire ✓'));
}
function renderProfile() {
  const B = S.bookings;
  const rows = [['ticket', T('my_bookings'), `${B.length} réservation(s) • ${B.reduce((s, b) => s + b.total, 0)} €`, 'bookings'], ['bell', T('notifs'), `${S.notifications.filter(n => !n.read).length} non lue(s)`, 'notifs'],
    ['leaf', 'Score éco-responsable', `${S.stats.ecoScore} / 100`, ''], ['shield', 'Assistance 24/7', `${S.incidents.filter(i => i.status !== 'résolu').length} dossier(s) ouvert(s)`, 'sos'],
    ['user', 'Modifier le profil', `${S.user.name} • ${S.user.city}`, 'edit'], ['chat', 'Langue', I18N.lang.toUpperCase(), 'lang'], ['x', T('reset'), 'Efface réservations et historique', 'reset']];
  $('#profList').innerHTML = rows.map(r => `<button class="li w100" data-p="${r[3]}" style="text-align:left"><span class="tile-ic t-teal">${icon(r[0], 18)}</span><div class="grow"><b>${r[1]}</b><span>${esc(r[2])}</span></div></button>`).join('');
  $$('[data-p]').forEach(b => b.onclick = () => ({ bookings: () => ticketsSheet(), notifs: notifSheet, sos: sosSheet, edit: editSheet, lang: langSheet,
    reset: async () => { if (confirm('Réinitialiser toutes les données ?')) { await guard(API.reset, 'Données réinitialisées'); $('#thread').innerHTML = ''; } } })[b.dataset.p]?.());
}

/* ---------- Feuilles (actions) ---------- */
function detail(refId) {
  const { kind, it } = find(refId);
  const info = kind === 'match' ? `${it.stadium} • ${it.day} ${it.date} ${it.time} • ${it.seatsLeft} places • ${it.price} €` : kind === 'transport' ? `${it.from} → ${it.to} • ${it.depart} • ${it.duration} • ${price(it.price)}` : `${it.type} • ${it.city} • ★ ${it.rating} • ${it.price} €`;
  sheet(`${it.img ? `<img src="assets/img/${it.img}" alt="">` : ''}<h3>${esc(it.teams || it.name)}</h3><p class="sub">${esc(info)}</p>${it.desc ? `<p style="margin-bottom:12px;line-height:1.5">${esc(it.desc)}</p>` : ''}
    ${kind === 'match' ? '<p class="sub">Billets vendus uniquement par la FIFA.</p>' : ''}<div class="acts">${kind === 'match' ? `<a class="btn-teal" id="dB" href="${S.catalog.fifaTickets.url}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center">🎟 ${S.catalog.fifaTickets.label}</a>` : `<button class="btn-teal" id="dB">${T('book')}</button>`}<button class="btn-ghost" id="dA">+ ${T('add_itin')}</button></div>`);
  if (kind !== 'match') $('#dB').onclick = () => bookSheet(refId);
  $('#dA').onclick = () => guard(() => API.addStep({ refId }), 'Ajouté à l’itinéraire ✓').then(closeSheet);
}
function bookSheet(refId, list) {
  const { kind, it } = find(refId);
  const nightly = kind === 'stay' && !it.activity;
  const options = list || S.catalog[{ match: 'matches', transport: 'transports', stay: 'stays', place: 'places' }[kind]];
  sheet(`<h3>${T('book')}</h3><p class="sub">Enregistré et synchronisé avec le tableau de bord web.</p>
    <div class="fld"><label>${T('item')}</label><select id="sI">${options.map(o => `<option value="${o.id}" ${o.id === refId ? 'selected' : ''}>${esc(titleOf(kind, o))} — ${price(o.price)}</option>`).join('')}</select></div>
    <div class="row2"><div class="fld"><label>${T('persons')}</label><input type="number" id="sP" value="1" min="1" max="10"></div>${nightly ? `<div class="fld"><label>${T('nights')}</label><input type="number" id="sN" value="1" min="1" max="14"></div>` : `<div class="fld"><label>${T('date')}</label><input type="date" id="sD" value="${it.date || new Date(Date.now() + 864e5).toISOString().slice(0, 10)}"></div>`}</div>
    <div class="tot"><span>${T('total')}</span><b id="sT"></b></div>
    <div id="sPay"><div class="fld"><label>Carte bancaire (${esc((S.payments && S.payments.label) || 'mode test')})</label><input id="cNum" value="4242 4242 4242 4242" inputmode="numeric" autocomplete="off"></div><div class="row2"><div class="fld"><label>Expiration</label><input id="cExp" value="12/30"></div><div class="fld"><label>CVC</label><input id="cCvc" value="123" inputmode="numeric"></div></div><p class="sub" style="font-size:11px">🔒 Mode test : 4242… accepté • 4000 0000 0000 0002 refusé • 4000 0000 0000 9995 fonds insuffisants</p></div><button class="btn-teal w100" id="sOk">${T('confirm')}</button>`);
  const upd = () => { const o = find($('#sI').value).it; const tot = (o.price || 0) * (+$('#sP').value || 1) * (nightly ? +$('#sN').value || 1 : 1); $('#sT').textContent = price(tot); $('#sPay').hidden = !tot; };
  ['#sI', '#sP', '#sN'].forEach(s => $(s) && ($(s).oninput = upd)); upd();
  $('#sOk').onclick = async () => {
    const b = await guard(() => API.book({ refId: $('#sI').value, persons: +$('#sP').value, nights: $('#sN') ? +$('#sN').value : 1, date: $('#sD')?.value, card: { number: $('#cNum').value, exp: $('#cExp').value, cvc: $('#cCvc').value } }));
    if (b) { S = await API.state(); render(); ticketsSheet(null, b.id); toast('✅ Réservation confirmée'); }
  };
}
function ticketsSheet(kind, highlight) {
  const kinds = kind === 'transport' ? ['transport'] : kind === 'match' ? ['match'] : null;
  const list = S.bookings.filter(b => !kinds || kinds.includes(b.kind));
  const title = kind === 'match' ? 'Mes Billets FIFA' : kind === 'transport' ? 'Mes Transports' : T('my_bookings');
  sheet(`<h3>${esc(title)} (${list.length})</h3><p class="sub">Présentez le QR code au contrôle.</p>
    ${list.map(b => `<div class="li ${b.id === highlight ? 'flash' : ''}"><span class="qr">${qrSVG(b.qr)}</span><div class="grow"><b>${esc(b.title)}</b><span>${b.date} ${b.time || ''} • ${b.persons} pers.${b.seat ? ' • ' + b.seat : ''}</span><span>Réf. ${b.id} • ${price(b.total)}${b.payment ? ` • 💳 ${b.payment.last4}` : ''}</span></div><button class="mini" data-c="${b.id}">✕</button></div>`).join('') || `<div class="empty">${T('empty')}</div>`}
    <div class="acts" style="margin-top:10px">${kind !== 'transport' ? `<a class="btn-teal" id="buyM" href="${S.catalog.fifaTickets.url}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center">🎟 ${S.catalog.fifaTickets.label}</a>` : ''}${kind !== 'match' ? '<button class="btn-ghost" id="buyT">Réserver un transport</button>' : ''}</div>`);
  $$('[data-c]').forEach(b => b.onclick = async () => { if (!confirm('Annuler cette réservation ?')) return; await guard(() => API.cancel(b.dataset.c), 'Réservation annulée'); S = await API.state(); render(); ticketsSheet(kind); });
  $('#buyT') && ($('#buyT').onclick = () => bookSheet('T1'));
}
function sosSheet() {
  sheet(`<h3>🚨 Assistance 24/7</h3><p class="sub">Appel direct ou alerte transmise à l'Agent Urgence.</p>
    ${S.catalog.emergency.map(n => `<a class="li" href="tel:${n.number}" style="color:inherit;text-decoration:none"><span class="tile-ic t-red">${icon('phone', 18)}</span><div class="grow"><b>${n.label}</b><span>${n.number}</span></div></a>`).join('')}
    <div class="fld" style="margin-top:12px"><label>Catégorie</label><select id="xC"><option value="perte">Perte d'objet / papiers</option><option value="vol">Vol</option><option value="sante">Santé</option><option value="accident">Accident</option><option value="assistance">Autre</option></select></div>
    <div class="fld"><label>Description</label><textarea id="xD" rows="2"></textarea></div>
    <button class="btn-red w100" id="xGo">${T('send_sos')} (avec ma position)</button>
    ${S.incidents.length ? `<h3 style="margin-top:14px">Mes dossiers</h3>` + S.incidents.map(i => `<div class="li"><span class="tile-ic t-red">${icon('shield', 18)}</span><div class="grow"><b>${i.id} • ${i.status}</b><span>${esc(i.advice)}</span></div></div>`).join('') : ''}`);
  $('#xGo').onclick = async () => {
    const data = { category: $('#xC').value, description: $('#xD').value || $('#xC').selectedOptions[0].text };
    try { Object.assign(data, await geolocate()); } catch (e) { toast('Position non jointe : ' + e.message); }
    const inc = await guard(() => API.sos(data));
    if (inc) { S = await API.state(); sosSheet(); toast(`Dossier ${inc.id} ouvert ✓`, 4000); }
  };
}
function notifSheet() {
  sheet(`<h3>${T('notifs')}</h3><button class="btn-ghost" id="nR" style="margin:4px 0 8px">${T('mark_read')}</button>${S.notifications.map(n => `<div class="nt ${n.read ? '' : 'unread'}">${esc(n.text)}<time>${fmtTime(n.time)}</time></div>`).join('') || `<div class="empty">${T('empty')}</div>`}`);
  $('#nR').onclick = async () => { await guard(API.readAll); S = await API.state(); notifSheet(); render(); };
}
function editSheet() {
  sheet(`<h3>Modifier le profil</h3><div class="fld"><label>Nom</label><input id="eN" value="${esc(S.user.name)}"></div>
    <div class="fld"><label>Ville (météo)</label><select id="eC">${S.catalog.cities.map(c => `<option ${c.name === S.user.city ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div><button class="btn-teal w100" id="eOk">Enregistrer</button>`);
  $('#eOk').onclick = async () => { await guard(() => API.saveUser({ name: $('#eN').value, city: $('#eC').value }), 'Profil enregistré ✓'); closeSheet(); loadWeather(); };
}
function langSheet() {
  sheet(`<h3>Langue</h3>${[['fr', '🇫🇷 Français'], ['en', '🇬🇧 English'], ['es', '🇪🇸 Español'], ['pt', '🇵🇹 Português'], ['ar', '🇲🇦 العربية']].map(([k, v]) => `<button class="li w100" data-l="${k}">${v}${k === I18N.lang ? ' ✓' : ''}</button>`).join('')}`);
  $$('[data-l]').forEach(b => b.onclick = () => { I18N.set(b.dataset.l); API.saveUser({ lang: b.dataset.l }); closeSheet(); render(); });
}
function itinAddSheet() {
  const opts = ['matches', 'transports', 'places', 'stays', 'fanzones'].flatMap(k => S.catalog[k].map(it => `<option value="${it.id}">${esc(it.teams || it.name)}${it.city ? ' (' + it.city + ')' : ''}</option>`)).join('');
  sheet(`<h3>Ajouter une étape</h3><div class="fld"><label>Élément</label><select id="aS">${opts}</select></div><button class="btn-teal w100" id="aOk">+ Ajouter</button>`);
  $('#aOk').onclick = () => guard(() => API.addStep({ refId: $('#aS').value }), 'Étape ajoutée ✓').then(closeSheet);
}

/* ---------- Chat avec les agents ---------- */
function bubble(s, mine) {
  const acts = (s.actions || []).map(a => a.ok ? `<span class="act">✓ ${a.type === 'book' ? 'Réservé • ' + a.booking.id : a.type === 'cancel' ? 'Annulé' : a.type === 'sos' ? 'Dossier ' + a.incident.id : 'Itinéraire mis à jour'}</span>` : `<span class="act err">✗ ${esc(a.error)}</span>`).join('');
  return mine ? `<div class="bub me">${esc(s)}</div>` : `<div class="bub ai"><b>${esc(s.agent)}</b>${esc(s.message)}${acts}</div>`;
}
async function send(text) {
  if (!text) return;
  tab('assistant');
  const th = $('#thread'), sc = $('#aScroll');
  th.insertAdjacentHTML('beforeend', bubble(text, true) + '<div class="typing" id="mTyping">Les agents travaillent…</div>');
  sc.scrollTop = sc.scrollHeight;
  $('#mSend').disabled = true;
  try {
    const r = await API.chat(text, { source: 'mobile' });
    $('#mTyping')?.remove();
    for (const s of r.steps) {
      await new Promise(z => setTimeout(z, 220));
      th.insertAdjacentHTML('beforeend', bubble(s));
      sc.scrollTop = sc.scrollHeight;
    }
    if (r.summary) th.insertAdjacentHTML('beforeend', `<div class="bub ai"><b>Orchestrateur</b>${esc(r.summary)}</div>`);
    $('#orchMsg').textContent = r.summary || r.steps.at(-1).message;
    sc.scrollTop = sc.scrollHeight;
  } catch (e) { $('#mTyping')?.remove(); th.insertAdjacentHTML('beforeend', `<div class="bub ai">⚠️ ${esc(e.message)}</div>`); }
  $('#mSend').disabled = false;
}
function bars(el, n) { el.innerHTML = Array.from({ length: n }, (_, i) => `<i style="height:${20 + Math.abs(Math.sin(i * 1.7)) * 70}%;animation-delay:${(i % 7) * .08}s"></i>`).join(''); }
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Dictée vocale non prise en charge (utilisez Chrome ou Edge)', 3500);
  const r = new SR(), w = $('#wave');
  r.lang = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', pt: 'pt-PT', ar: 'ar-MA' }[I18N.lang];
  w.classList.add('rec'); toast('🎙 Parlez…');
  r.onresult = e => send(e.results[0][0].transcript);
  r.onend = () => w.classList.remove('rec');
  r.onerror = e => { w.classList.remove('rec'); toast('Micro : ' + e.error); };
  r.start();
}
async function loadWeather() { try { const w = await API.weather(); $('#weather').textContent = `${w.temp}°C ${w.label}`; $('#weather').title = w.live ? 'Open-Meteo (temps réel)' : 'Hors-ligne'; } catch {} }

/* ---------- Initialisation ---------- */
(async function init() {
  hydrateIcons(); I18N.apply();
  bars($('#barsL'), 26); bars($('#barsR'), 26);
  const tick = () => $('#clock').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  tick(); setInterval(tick, 30000);
  tab(params.get('tab') || 'home');
  try { await refresh(); } catch { toast('⚠️ Serveur injoignable — lancez « node server.js »', 6000); return; }
  if (current === 'fan') tab('fan');
  loadWeather();

  let rT;
  API.live(e => {
    if (e.scope === 'agent') return;
    if (e.scope === 'notifications' && e.notification) toast('🔔 ' + e.notification.text, 3200);
    clearTimeout(rT); rT = setTimeout(refresh, 150);
  });

  const ex = ['Réserve une navette pour le stade', 'Réserve 2 nuits à l’éco-lodge', 'Ajoute Essaouira à mon itinéraire', 'Où regarder le match à Marrakech ?'];
  $('#mchips').innerHTML = ex.map(x => `<button>${esc(x)}</button>`).join('');
  $$('#mchips button').forEach(b => b.onclick = () => send(b.textContent));

  $$('[data-tab]').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
  $$('[data-go]').forEach(b => b.onclick = () => ({ tickets: () => ticketsSheet('match'), transports: () => ticketsSheet('transport'), sos: sosSheet })[b.dataset.go]());
  $('#bellM').onclick = notifSheet;
  $('#sheetClose').onclick = closeSheet;
  $('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
  $('#bookShuttle').onclick = () => {
    const tix = S.bookings.find(b => b.kind === 'match');
    const city = tix ? find(tix.refId).it.city : 'Casablanca';
    const sh = S.catalog.transports.filter(t => t.type === 'navette');
    const best = sh.find(t => t.from.includes(city) || t.to.includes(find(tix?.refId || 'M1').it.stadium.split(' ').pop())) || sh[0];
    bookSheet(best.id, sh);
  };
  $('#itinAdd').onclick = itinAddSheet;
  $('#itinOpt').onclick = () => send('Optimise mon itinéraire : ' + S.itinerary.map(s => s.title).join(', '));
  $('#mAsk').onsubmit = e => { e.preventDefault(); const v = $('#mIn').value.trim(); if (v) { send(v); $('#mIn').value = ''; } };
  $('#voice').onclick = voice; $('#mic').onclick = voice;
})();