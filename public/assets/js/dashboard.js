/* =====================================================================
   Tableau de bord web — tout est branché sur l'API réelle (/api/*)
   et synchronisé en temps réel (SSE) avec l'application mobile.
   ===================================================================== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const TINT = { bot: 't-teal', ticket: 't-red', bus: 't-teal', leaf: 't-amber', bed: 't-gold', phone: 't-red', train: 't-teal', ball: 't-green', user: 't-teal' };
let S = null, map, bigMap, view = 'dashboard';
const rendered = new Set();       // étapes d'agents déjà affichées (runId+agentId)
const pendingRuns = new Set();    // requêtes envoyées depuis ce poste

/* ---------- Utilitaires UI ---------- */
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), ms); }
function modal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; hydrateIcons($('#modalBody')); }
function closeModal() { $('#modal').hidden = true; }
function closeDD(except) { ['#searchDD', '#langDD', '#notifDD', '#userDD'].forEach(id => { if (id !== except) $(id).hidden = true; }); }
const find = id => { for (const k of ['matches', 'transports', 'places', 'stays', 'fanzones']) { const it = S.catalog[k].find(x => x.id === id); if (it) return { kind: { matches: 'match', transports: 'transport', places: 'place', stays: 'stay', fanzones: 'fanzone' }[k], it }; } return null; };
const titleOf = (kind, it) => kind === 'match' ? `${it.teams} — ${it.stadium}` : kind === 'transport' ? `${it.name} : ${it.from} → ${it.to}` : it.name;
const price = v => v ? `${v} €` : 'gratuit';
function qrSVG(text, cell = 2) { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell, margin: 0 }); }
async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast('⚠️ ' + e.message, 4000); } }

/* ---------- Chargement & rendu global ---------- */
async function refresh() {
  S = await API.state();
  renderHeader(); renderKPIs(); renderCharts(); renderNotifs();
  if (view !== 'dashboard') renderView();
}
function renderHeader() {
  $('#agentCount').textContent = S.agents.length;
  $('#engine').textContent = S.provider.label;
  $('#engine').title = S.provider.model;
  $('#bookCount').textContent = S.stats.totalBookings.toLocaleString('fr-FR');
  $('#meName').textContent = S.user.name;
  $('#langLbl').textContent = I18N.lang.toUpperCase();
}
function renderKPIs() {
  const tix = S.bookings.find(b => b.kind === 'match');
  const m = tix ? find(tix.refId).it : S.catalog.matches[0];
  $('#kMatch').textContent = `${m.city} — ${m.stadium}`;
  $('#kMatch2').textContent = `${m.teams} • ${m.capacity}% • ${tix ? '🎟 ' + tix.persons + ' billet(s)' : m.seatsLeft + ' places'}`;
  const atlas = S.itinerary.filter(s => /imlil|atlas|toubkal|ourika|lodge/i.test(s.title)).length;
  $('#kItin').textContent = `${S.itinerary.length} étape(s) • Circuit Atlas (Imlil/Toubkal)`;
  $('#kItin2').textContent = atlas ? `${atlas} étape(s) terroir • Fluide` : 'Aucune étape terroir — ajoutez-en';
  const tr = S.bookings.filter(b => b.kind === 'transport');
  $('#kTr').textContent = tr[0] ? tr[0].title : 'TGV Al Boraq & Bus Régionaux';
  $('#kTr2').textContent = tr.length ? `${tr.length} trajet(s) réservé(s) • ${tr[0].seat || ''}` : 'Aucun trajet réservé';
}

/* ---------- Graphiques ---------- */
function area(svg, values, w, h, color) {
  const max = Math.max(...values), min = Math.min(...values) * .8;
  const pts = values.map((v, i) => [i * w / (values.length - 1), h - 6 - (v - min) / (max - min || 1) * (h - 14)]);
  const d = pts.map((p, i) => { if (!i) return `M${p[0]},${p[1]}`; const q = pts[i - 1], cx = (q[0] + p[0]) / 2; return `C${cx},${q[1]} ${cx},${p[1]} ${p[0]},${p[1]}`; }).join(' ');
  const id = 'g' + svg.id;
  svg.innerHTML = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${w},${h} L0,${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke"/>`;
}
function intermodal(el, counts) {
  const y = [14, 32, 50], c = ['#2f6f6a', '#c0392b', '#d08a1e'];
  const left = y.map((yy, i) => `<g transform="translate(4 ${yy - 7})" color="${c[i]}">${icon(i === 1 ? 'bus' : 'train', 14)}</g>`).join('');
  const right = [8, 24, 40, 56].map((yy, i) => `<g transform="translate(176 ${yy - 7})" color="${['#2f6f6a', '#2e9e6b', '#2f6f6a', '#2e9e6b'][i]}">${icon(['train', 'bus', 'bus', 'mountain'][i], 14)}</g>`).join('');
  const lines = y.flatMap((a, i) => [8, 24, 40, 56].filter((_, j) => (i + j) % 2 === 0 || j === i + 1).map(b => `<path d="M24 ${a} C90 ${a} 100 ${b} 170 ${b}" fill="none" stroke="${c[i]}" stroke-width="1.4" opacity=".8"/>`)).join('');
  const lbl = `<text x="100" y="62" text-anchor="middle" font-size="7" fill="#7c7668">train ${counts.train} • navette ${counts.navette} • bus ${counts.bus} • rando ${counts.rando}</text>`;
  el.innerHTML = `<svg viewBox="0 0 200 64" width="100%" height="100%">${lines}${left}${right}<circle cx="100" cy="32" r="3" fill="#fff" stroke="#2f6f6a" stroke-width="1.5"/>${lbl}</svg>`;
}
function renderCharts() {
  area($('#chAff'), S.stats.affluence, 200, 70, '#2f6f6a');
  area($('#chEco'), S.stats.eco, 200, 60, '#2e9e6b');
  $('#vAff').textContent = S.stats.affluence.at(-1) + '%';
  $('#vEco').textContent = S.stats.ecoScore + '/100';
  intermodal($('#chInter'), S.stats.intermodal);
}

/* ---------- Notifications ---------- */
function renderNotifs() {
  const unread = S.notifications.filter(n => !n.read).length;
  $('#bellBadge').hidden = !unread;
  $('#notifDD').innerHTML = `<div class="notif-h"><b>${T('notifs')} (${unread})</b><button id="readAll">${T('mark_read')}</button></div>` +
    (S.notifications.map(n => `<div class="nt ${n.read ? '' : 'unread'}">${esc(n.text)}<time>${fmtTime(n.time)}</time></div>`).join('') || `<div class="nt">${T('empty')}</div>`);
  $('#readAll').onclick = e => { e.stopPropagation(); guard(API.readAll); };
}

/* ---------- Orchestrateur (chat temps réel) ---------- */
function stepHTML(s, source) {
  const acts = (s.actions || []).map(a => a.ok ? `<span class="act">✓ ${a.type === 'book' ? 'Réservation ' + a.booking.id : a.type === 'cancel' ? 'Annulation' : a.type === 'sos' ? 'Dossier ' + a.incident.id : 'Itinéraire mis à jour'}</span>` : `<span class="act err">✗ ${esc(a.error)}</span>`).join(' ');
  return `<div class="bub ai">${esc(s.message)}${acts ? `<div>${acts}</div>` : ''}</div>`;
}
const runSource = {};
function onAgentEvent(e) {
  const s = e.step, feed = $('#feed');
  if (s.phase === 'start') {
    runSource[s.runId] = s.source;
    if ($('#chatbox').hidden) $('#fabDot').hidden = false;
    if (!pendingRuns.has(s.text)) feed.insertAdjacentHTML('beforeend', `<div class="bub me">${esc(s.text)}</div>`);
    pendingRuns.delete(s.text);
    showTyping(true);
  } else if (s.phase === 'done') {
    showTyping(false);
    if (s.summary && !rendered.has(s.runId + 'sum')) { rendered.add(s.runId + 'sum'); feed.insertAdjacentHTML('beforeend', `<div class="bub ai">${esc(s.summary)}</div>`); }
  } else {
    const key = s.runId + s.agentId;
    if (rendered.has(key)) return;
    rendered.add(key);
    $('#typing')?.remove();
    feed.insertAdjacentHTML('beforeend', stepHTML(s, runSource[s.runId]));
    showTyping(true);
  }
  feed.scrollTop = feed.scrollHeight;
}
function openChat(on) {
  $('#chatbox').hidden = !on;
  $('#fab').hidden = false;
  if (on) { $('#fabDot').hidden = true; $('#feed').scrollTop = 1e9; setTimeout(() => $('#askIn').focus(), 50); }
}
function showTyping(on) {
  $('#typing')?.remove();
  if (on) $('#feed').insertAdjacentHTML('beforeend', `<div class="bub ai typing" id="typing"><span class="dots"><i></i><i></i><i></i></span></div>`);
}
async function ask(text) {
  if (!text) return;
  openChat(true);
  pendingRuns.add(text);
  $('#feed').insertAdjacentHTML('beforeend', `<div class="bub me">${esc(text)}</div>`);
  $('#feed').scrollTop = 1e9;
  $('#askBtn').disabled = true;
  try {
    const r = await API.chat(text, { source: 'web' });
    // si le flux SSE n'a pas tout affiché (ex. proxy), on complète avec la réponse
    r.steps.forEach(s => onAgentEvent({ step: { ...s, runId: r.runId } }));
    onAgentEvent({ step: { runId: r.runId, phase: 'done', summary: r.summary, ms: r.ms, provider: r.provider } });
    if (r.fallback) toast('LLM indisponible, moteur local utilisé : ' + r.fallback, 5000);
  } catch (e) { showTyping(false); toast('⚠️ ' + e.message, 4000); }
  $('#askBtn').disabled = false;
}
async function loadHistory() {
  $('#feed').innerHTML = `<div class="bub ai">Bonjour ${esc(S.user.first)} ! Je peux vous aider pour les matchs, les transports, les excursions, l'hébergement ou une urgence. Je peux aussi réserver, annuler et planifier pour vous.</div>`;
}
function renderChips() {
  const ex = ['Réserve 2 billets pour Maroc vs Portugal', 'Réserve une navette pour le stade', 'Ajoute la randonnée Toubkal à mon itinéraire', 'Comment aller à Madrid en train ?', "J'ai perdu mon passeport à Marrakech"];
  $('#chips').innerHTML = ex.map(x => `<button>${esc(x)}</button>`).join('');
  $$('#chips button').forEach(b => b.onclick = () => ask(b.textContent));
}

/* ---------- Recherche ---------- */
let sTimer, sIdx = -1;
async function doSearch(q) {
  const dd = $('#searchDD');
  if (!q.trim()) { dd.hidden = true; return; }
  const res = await API.search(q);
  dd.innerHTML = res.map((r, i) => `<button class="sr" data-ref="${r.id}"><span class="tile-ic ${TINT[KIND_ICON[r.kind]] || 't-teal'}">${icon(KIND_ICON[r.kind], 16)}</span><div><b>${esc(r.title)}</b><span>${esc(r.sub)}</span></div></button>`).join('') +
    `<button class="sr sr-ask" data-ask="1">${icon('bot', 16)} Demander à l'orchestrateur : « ${esc(q)} »</button>`;
  dd.hidden = false; sIdx = -1;
  $$('#searchDD .sr').forEach(b => b.onclick = () => { dd.hidden = true; if (b.dataset.ask) { ask(q); $('#q').value = ''; } else detail(b.dataset.ref); });
}

/* ---------- Modales ---------- */
function detail(refId) {
  const f = find(refId); if (!f) return;
  const { kind, it } = f;
  const img = it.img ? `<img src="assets/img/${it.img}" style="width:100%;height:170px;object-fit:cover;border-radius:10px;margin-bottom:12px" alt="">` : '';
  const info = kind === 'match' ? `${it.stadium}, ${it.city} • ${it.day} ${it.date} à ${it.time}<br>Affluence ${it.capacity}% • <b>${it.seatsLeft}</b> places restantes • ${it.price} €`
    : kind === 'transport' ? `${it.operator} • ${it.from} → ${it.to}<br>Départ ${it.depart} • durée ${it.duration} • ${price(it.price)}`
    : kind === 'fanzone' ? `${it.city} • ${it.desc} • accès libre`
    : `${it.type} • ${it.city} • ★ ${it.rating} • ${it.price} €${kind === 'stay' && !it.activity ? '/nuit' : ''}${it.desc ? '<br>' + esc(it.desc) : ''}`;
  modal(`${img}<h2>${esc(kind === 'match' ? it.teams : it.name)}</h2><p class="sub">${info}</p>${kind === 'match' ? `<p class="sub" style="margin-top:-4px">Les billets de match sont vendus uniquement par la FIFA : vous serez redirigé vers la billetterie officielle.</p>` : ''}
    <div class="btns"><button class="btn-ghost" id="dAdd">+ ${T('add_itin')}</button>${kind === 'match' ? `<a class="btn-teal" id="dFifa" href="${S.catalog.fifaTickets.url}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center">🎟 ${S.catalog.fifaTickets.label}</a>` : kind !== 'fanzone' ? `<button class="btn-teal" id="dBook">${T('book')}</button>` : ''}<button class="btn-ghost" id="dAsk">${icon('bot', 14)} Demander aux agents</button></div>`);
  $('#dAdd').onclick = () => guard(() => API.addStep({ refId }), 'Ajouté à l’itinéraire ✓').then(closeModal);
  if ($('#dBook')) $('#dBook').onclick = () => bookModal(refId);
  $('#dAsk').onclick = () => { closeModal(); ask(`Donne-moi des infos et conseils pour ${titleOf(kind, it)}`); };
}
function payFields(p) {
  const tests = (p && p.testCards || []).map(c => `${c.number} — ${c.note}`).join('<br>');
  return `<div class="fld"><label>Carte bancaire <small>(${esc((p && p.label) || 'paiement sécurisé')})</small></label><input id="cNum" value="4242 4242 4242 4242" inputmode="numeric" autocomplete="off"></div>
    <div class="row2"><div class="fld"><label>Expiration</label><input id="cExp" value="12/30" placeholder="MM/AA"></div><div class="fld"><label>CVC</label><input id="cCvc" value="123" inputmode="numeric"></div></div>
    <p class="sub" style="font-size:11px;margin:0 0 8px">🔒 Mode test — cartes acceptées :<br>${tests}</p>`;
}
function readCard(sel) { const r = $(sel); return { number: r.querySelector('#cNum').value, exp: r.querySelector('#cExp').value, cvc: r.querySelector('#cCvc').value }; }
function bookModal(refId) {
  const kinds = { transport: ['transports', 'Transport / navette'], stay: ['stays', 'Hébergement / atelier'], place: ['places', 'Excursion terroir'] };
  const pre = refId ? find(refId) : null;
  modal(`<h2>${T('book')}</h2><p class="sub">La réservation est enregistrée, notifiée et synchronisée avec l'app mobile.</p>
    <div class="fld"><label>${T('type')}</label><select id="bKind">${Object.entries(kinds).map(([k, v]) => `<option value="${k}">${v[1]}</option>`).join('')}</select></div>
    <div class="fld"><label>${T('item')}</label><select id="bItem"></select></div>
    <div class="row2"><div class="fld"><label>${T('date')}</label><input type="date" id="bDate"></div><div class="fld"><label>${T('persons')}</label><input type="number" id="bPers" min="1" max="10" value="1"></div></div>
    <div class="fld" id="bNightsF"><label>${T('nights')}</label><input type="number" id="bNights" min="1" max="14" value="1"></div>
    <div class="total"><span>${T('total')}</span><b id="bTotal">0 €</b></div>
    <div id="bPay">${payFields(S.payments)}</div>
    <div class="btns"><button class="btn-ghost" id="bCancel">${T('cancel')}</button><button class="btn-teal" id="bOk">${T('confirm')}</button></div>`);
  const fill = () => {
    const k = $('#bKind').value;
    $('#bItem').innerHTML = S.catalog[kinds[k][0]].map(it => `<option value="${it.id}">${esc(titleOf(k, it))} — ${price(it.price)}</option>`).join('');
  };
  const upd = () => {
    const f = find($('#bItem').value); if (!f) return;
    const nightly = f.kind === 'stay' && !f.it.activity;
    $('#bNightsF').hidden = !nightly;
    if (f.it.date && !$('#bDate').dataset.touched) $('#bDate').value = f.it.date;
    const tot = (f.it.price || 0) * (+$('#bPers').value || 1) * (nightly ? +$('#bNights').value || 1 : 1);
    $('#bTotal').textContent = price(tot);
    $('#bPay').hidden = !tot;
  };
  $('#bDate').value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  $('#bDate').oninput = () => ($('#bDate').dataset.touched = 1);
  if (pre && pre.kind !== 'fanzone') { $('#bKind').value = pre.kind; fill(); $('#bItem').value = refId; } else fill();
  upd();
  $('#bKind').onchange = () => { fill(); upd(); };
  ['#bItem', '#bPers', '#bNights'].forEach(s => $(s).oninput = upd);
  $('#bCancel').onclick = closeModal;
  $('#bOk').onclick = async () => {
    const b = await guard(() => API.book({ refId: $('#bItem').value, persons: +$('#bPers').value, nights: +$('#bNights').value, date: $('#bDate').value, card: readCard('#bPay') }));
    if (b) { S = await API.state(); renderHeader(); renderKPIs(); renderCharts(); bookingsModal(b.id); toast('✅ Réservation confirmée — réf. ' + b.id); }
  };
}
function bookingsModal(highlight) {
  const list = S.bookings;
  const render = () => modal(`<h2>${T('my_bookings')} (${S.bookings.length})</h2><p class="sub">Billets avec QR code, synchronisés avec l'app mobile.</p>
    ${S.bookings.map(b => `<div class="bk ${b.id === highlight ? 'flash' : ''}"><span class="qr">${qrSVG(b.qr)}</span><div class="grow"><b>${esc(b.title)}</b><span>${b.label} • ${b.date}${b.time ? ' ' + b.time : ''} • ${b.persons} pers.${b.nights > 1 ? ' • ' + b.nights + ' nuits' : ''}${b.seat ? ' • ' + b.seat : ''}</span><span>Réf. ${b.id} • ${price(b.total)} • ${b.status}${b.payment ? ` • 💳 ${b.payment.brand} •••• ${b.payment.last4}` : ''}</span></div><button class="mini red" data-cancel="${b.id}">${T('cancel')}</button></div>`).join('') || `<div class="empty">${T('empty')}</div>`}
    <div class="btns" style="margin-top:10px"><button class="btn-teal" id="newBk">+ Nouvelle réservation</button></div>`);
  render();
  $$('[data-cancel]').forEach(b => b.onclick = async () => { if (!confirm('Annuler cette réservation ?')) return; await guard(() => API.cancel(b.dataset.cancel), 'Réservation annulée'); S = await API.state(); bookingsModal(); });
  $('#newBk').onclick = () => bookModal();
  void list;
}
function profileModal() {
  modal(`<h2>${T('profile')}</h2><p class="sub">Ces informations sont partagées avec l'app mobile.</p>
    <div class="fld"><label>Nom</label><input id="pName" value="${esc(S.user.name)}"></div>
    <div class="fld"><label>Ville (météo)</label><select id="pCity">${S.catalog.cities.map(c => `<option ${c.name === S.user.city ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div>
    <p class="sub" id="pWeather">Météo…</p>
    <div class="btns"><button class="btn-ghost" id="pCancel">${T('cancel')}</button><button class="btn-teal" id="pSave">Enregistrer</button></div>`);
  const w = async () => { const x = await API.weather($('#pCity').value); $('#pWeather').textContent = `${x.city} : ${x.temp}°C, ${x.label}${x.live ? ' (temps réel Open-Meteo)' : ' (hors-ligne)'}`; };
  w(); $('#pCity').onchange = w;
  $('#pCancel').onclick = closeModal;
  $('#pSave').onclick = () => guard(() => API.saveUser({ name: $('#pName').value, city: $('#pCity').value }), 'Profil enregistré ✓').then(closeModal);
}

/* ---------- Vues secondaires ---------- */
const VIEWS = {
  map: () => `<div class="vhead"><div><h2>Carte Interactive 3D</h2><p class="sub">Cliquez un point pour réserver ou l'ajouter à l'itinéraire.</p></div><button class="mini" id="vLoc">${icon('locate', 13)} Ma position</button></div>
    <div class="layers">${Object.entries(LAYER_STYLE).map(([k, v]) => `<label><input type="checkbox" data-layer="${k}" checked><span style="width:9px;height:9px;border-radius:50%;background:${v[0]};display:inline-block"></span>${v[1]}</label>`).join('')}</div>
    <div class="card big-map"><div id="map2" style="position:absolute;inset:0"></div></div>`,
  agents: () => `<h2>Supervision Multi-Agents</h2><p class="sub">Moteur : <b>${esc(S.provider.label)}</b> (${esc(S.provider.model)}) — statistiques réelles des appels.</p>
    <div class="grid3">${S.agents.map(a => `<div class="card item agent-card"><span class="tile-ic ${TINT[a.icon]}">${icon(a.icon, 18)}</span><div><b>${a.name}</b><p>${a.role}</p><span class="badge"><span class="dot" style="width:6px;height:6px;margin-right:5px"></span>${a.status}</span>
      <div class="kpis2"><div><b>${a.calls}</b><span>appels</span></div><div><b>${a.actions}</b><span>actions</span></div><div><b>${a.avgMs}</b><span>ms moy.</span></div></div><p style="font-size:10.5px;margin-top:4px">${a.last ? 'Dernière activité : ' + fmtTime(a.last) : 'Aucune activité'}</p>
      <button class="mini" style="margin-top:8px" data-test="${a.id}">Tester l'agent</button></div></div>`).join('')}</div>
    <h2 style="margin-top:8px">Journal des agents</h2><div class="card" style="overflow:auto"><table class="tbl"><thead><tr><th>Heure</th><th>Agent</th><th>Message</th></tr></thead><tbody id="logBody"><tr><td colspan="3">Chargement…</td></tr></tbody></table></div>`,
  itineraries: () => `<div class="vhead"><div><h2>Itinéraires &amp; Terroir</h2><p class="sub">${S.itinerary.length} étape(s) — réorganisez, supprimez ou ajoutez.</p></div>
      <div class="btns"><a class="mini" href="/api/itinerary.ics" download>${icon('calendar', 13)} ${T('export')}</a><button class="mini solid" id="optimize">${icon('bot', 13)} Optimiser avec l'IA</button></div></div>
    <div class="card tl">${S.itinerary.map((s, i) => `<div class="st"><time>${esc(s.when)}</time><div class="grow"><b>${esc(s.title)}</b><p class="muted">${esc(s.sub)}</p></div><div class="ops">
      <button class="mini" data-mv="up" data-id="${s.id}" ${i ? '' : 'disabled'}>↑</button><button class="mini" data-mv="down" data-id="${s.id}" ${i < S.itinerary.length - 1 ? '' : 'disabled'}>↓</button>${s.refId ? `<button class="mini" data-detail="${s.refId}">Voir</button>` : ''}<button class="mini red" data-del="${s.id}">✕</button></div></div>`).join('') || `<div class="empty">${T('empty')}</div>`}</div>
    <div class="card item" style="align-items:flex-end;gap:10px"><div class="fld" style="flex:1;margin:0"><label>Ajouter une étape du catalogue</label><select id="addSel">${['matches', 'transports', 'places', 'stays', 'fanzones'].flatMap(k => S.catalog[k].map(it => `<option value="${it.id}">${esc(it.teams || it.name)} ${it.city ? '(' + it.city + ')' : ''}</option>`)).join('')}</select></div><button class="btn-teal" id="addBtn">+ Ajouter</button></div>`,
  transports: () => `<h2>Transports &amp; Navettes</h2><p class="sub">Catalogue intermodal — réservation immédiate avec QR code.</p>
    <div class="card" style="overflow:auto"><table class="tbl"><thead><tr><th>Ligne</th><th>Trajet</th><th>Départ</th><th>Durée</th><th>Prix</th><th></th></tr></thead><tbody>${S.catalog.transports.map(t => `<tr><td><b>${esc(t.name)}</b><br><span class="muted">${t.type} • ${t.operator}</span></td><td>${esc(t.from)} → ${esc(t.to)}</td><td>${t.depart}</td><td>${t.duration}</td><td>${price(t.price)}</td><td><button class="mini solid" data-book="${t.id}">${T('book')}</button></td></tr>`).join('')}</tbody></table></div>
    <h2 style="margin-top:6px">Mes trajets</h2>${S.bookings.filter(b => b.kind === 'transport').map(b => `<div class="card bk"><span class="qr">${qrSVG(b.qr)}</span><div class="grow"><b>${esc(b.title)}</b><span>${b.date} • ${b.time || ''} • ${b.persons} pers. • ${b.seat || ''}</span><span>Réf. ${b.id}</span></div><button class="mini red" data-cancel="${b.id}">${T('cancel')}</button></div>`).join('') || `<div class="empty">Aucun trajet réservé.</div>`}`,
  eco: () => `<h2>Écotourisme &amp; Coopératives</h2><p class="sub">Échappées régionales recommandées (hors-stades) — score éco actuel : <b>${S.stats.ecoScore}/100</b>.</p>
    <div class="grid2">${[...S.catalog.places, ...S.catalog.stays].map(p => `<div class="card photo"><img src="assets/img/${p.img}" alt=""><div><b>${esc(p.name)}</b><p class="muted">${esc(p.type)} • ${esc(p.city)} • <span class="star">★</span> ${p.rating} • ${p.price} €${p.eco ? ' • 🌿 éco' : ''}</p>
      <div class="btns" style="justify-content:flex-start;margin-top:8px"><button class="mini solid" data-book="${p.id}">${T('book')}</button><button class="mini" data-add="${p.id}">+ ${T('add_itin')}</button><button class="mini" data-detail="${p.id}">Détails</button></div></div></div>`).join('')}</div>`,
  urgence: () => `<h2>Urgence &amp; Assistance 24/7</h2><p class="sub">Appel direct, ou alerte SOS transmise à l'Agent Urgence avec votre position.</p>
    <div class="grid3">${S.catalog.emergency.map(n => `<a class="card item" href="tel:${n.number}" style="color:inherit;text-decoration:none"><span class="tile-ic t-red">${icon('phone', 18)}</span><div><b>${n.label}</b><div class="sos">${n.number}</div></div></a>`).join('')}</div>
    <div class="card" style="padding:16px"><h2 style="font-size:15px">Envoyer une alerte SOS</h2>
      <div class="row2"><div class="fld"><label>Catégorie</label><select id="sosCat"><option value="perte">Perte d'objet / papiers</option><option value="vol">Vol</option><option value="sante">Santé</option><option value="accident">Accident</option><option value="assistance">Autre assistance</option></select></div>
      <div class="fld"><label>Lieu</label><input id="sosLoc" placeholder="Ex. Grand Stade, porte B"></div></div>
      <div class="fld"><label>Description</label><textarea id="sosDesc" rows="2" placeholder="Décrivez la situation"></textarea></div>
      <label style="display:flex;gap:6px;align-items:center;font-size:12px;margin-bottom:10px"><input type="checkbox" id="sosGeo" checked> Joindre ma position GPS</label>
      <div class="btns"><button class="btn-red" id="sosSend">🚨 ${T('send_sos')}</button></div></div>
    <h2 style="margin-top:6px">Mes dossiers</h2>${S.incidents.map(i => `<div class="card bk"><span class="tile-ic t-red">${icon('shield', 18)}</span><div class="grow"><b>${i.id} — ${i.category} (${i.status})</b><span>${esc(i.description)}${i.location ? ' • ' + esc(i.location) : ''}${i.lat ? ` • GPS ${(+i.lat).toFixed(3)}, ${(+i.lng).toFixed(3)}` : ''}</span><span>${esc(i.advice)}</span></div>${i.status !== 'résolu' ? `<button class="mini" data-close="${i.id}">Clore</button>` : ''}</div>`).join('') || `<div class="empty">Aucun dossier ouvert.</div>`}`
};
function show(v) {
  view = v;
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.view === v));
  $('#main').hidden = v !== 'dashboard';
  $('#viewPane').hidden = v === 'dashboard';
  if (v === 'dashboard') return setTimeout(() => map.invalidateSize(), 30);
  renderView();
}
async function renderView() {
  const pane = $('#viewPane'), scroll = pane.scrollTop;
  pane.innerHTML = VIEWS[view]();
  pane.scrollTop = scroll;
  // Liaison des boutons communs
  pane.querySelectorAll('[data-book]').forEach(b => b.onclick = () => bookModal(b.dataset.book));
  pane.querySelectorAll('[data-add]').forEach(b => b.onclick = () => guard(() => API.addStep({ refId: b.dataset.add }), 'Ajouté à l’itinéraire ✓'));
  pane.querySelectorAll('[data-detail]').forEach(b => b.onclick = () => detail(b.dataset.detail));
  pane.querySelectorAll('[data-cancel]').forEach(b => b.onclick = () => confirm('Annuler cette réservation ?') && guard(() => API.cancel(b.dataset.cancel), 'Réservation annulée'));
  pane.querySelectorAll('[data-del]').forEach(b => b.onclick = () => guard(() => API.delStep(b.dataset.del), 'Étape supprimée'));
  pane.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => guard(() => API.moveStep(b.dataset.id, b.dataset.mv)));
  pane.querySelectorAll('[data-close]').forEach(b => b.onclick = () => guard(() => API.closeIncident(b.dataset.close), 'Dossier clos'));
  pane.querySelectorAll('[data-test]').forEach(b => b.onclick = () => ask({ matchs: 'Quels matchs à Casablanca ?', mobilite: 'Comment aller de Casablanca à Marrakech ?', tourisme: "Quelles excursions près d'Imlil ?", hebergement: 'Où dormir à Imlil ?', urgence: 'Numéros d’urgence ?', orchestrateur: 'Planifie mon week-end match + Atlas' }[b.dataset.test]));
  if (view === 'map') {
    bigMap = buildMap($('#map2'));
    const groups = addCatalogLayers(bigMap, S.catalog);
    Object.values(groups).forEach(g => g.addTo(bigMap));
    pane.querySelectorAll('[data-layer]').forEach(c => c.onchange = () => c.checked ? groups[c.dataset.layer].addTo(bigMap) : groups[c.dataset.layer].remove());
    $('#vLoc').onclick = () => locate(bigMap);
  }
  if (view === 'agents') {
    const logs = await API.logs();
    const tb = $('#logBody'); if (!tb) return;
    tb.innerHTML = logs.map(l => `<tr><td style="white-space:nowrap">${fmtTime(l.at)}</td><td style="white-space:nowrap">${esc(l.agent || '')}</td><td>${esc(l.message)}</td></tr>`).join('') || '<tr><td colspan="3">Aucune activité — posez une question à l’orchestrateur.</td></tr>';
  }
  if (view === 'itineraries') {
    $('#addBtn').onclick = () => guard(() => API.addStep({ refId: $('#addSel').value }), 'Étape ajoutée ✓');
    $('#optimize').onclick = () => ask('Optimise mon itinéraire : ' + S.itinerary.map(s => s.title).join(', '));
  }
  if (view === 'urgence') {
    $('#sosSend').onclick = async () => {
      const data = { category: $('#sosCat').value, description: $('#sosDesc').value || $('#sosCat').selectedOptions[0].text, location: $('#sosLoc').value };
      if ($('#sosGeo').checked) { try { Object.assign(data, await geolocate()); } catch (e) { toast('Position non jointe : ' + e.message); } }
      const inc = await guard(() => API.sos(data));
      if (inc) toast(`🚨 Dossier ${inc.id} ouvert — ${inc.advice}`, 6000);
    };
  }
}
async function locate(m) {
  try { const pos = await geolocate(); showMe(m, pos); toast('Position trouvée ✓'); }
  catch (e) { toast('📍 ' + e.message + ' — autorisez la localisation dans le navigateur.', 4500); m.flyToBounds(m._home, { duration: .8 }); }
}

/* ---------- Initialisation ---------- */
(async function init() {
  $('#logo').innerHTML = LOGO;
  hydrateIcons();
  I18N.apply();
  map = buildMap($('#map'));
  try { await refresh(); } catch { $('#feed').innerHTML = '<div class="bub ai">⚠️ Serveur injoignable. Lancez « node server.js » puis rechargez.</div>'; return; }
  addCatalogLayers(map, S.catalog).match.addTo(map);
  loadHistory(); renderChips();

  // Temps réel
  let rTimer;
  API.live(e => {
    if (e.scope === 'agent') return onAgentEvent(e);
    if (e.scope === 'notifications' && e.notification) toast('🔔 ' + e.notification.text, 3500);
    clearTimeout(rTimer); rTimer = setTimeout(refresh, 150);
  });

  // En-tête
  $('#q').oninput = e => { clearTimeout(sTimer); sTimer = setTimeout(() => doSearch(e.target.value), 180); };
  $('#q').onkeydown = e => {
    const items = $$('#searchDD .sr');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sIdx = (sIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((b, i) => b.classList.toggle('on', i === sIdx)); }
    if (e.key === 'Enter') { e.preventDefault(); if (sIdx >= 0 && items[sIdx]) items[sIdx].click(); else if (e.target.value.trim()) { ask(e.target.value.trim()); e.target.value = ''; $('#searchDD').hidden = true; } }
    if (e.key === 'Escape') $('#searchDD').hidden = true;
  };
  $('#syncBtn').onclick = () => show('agents');
  $('#lang').onclick = e => { e.stopPropagation(); closeDD('#langDD'); $('#langDD').hidden = !$('#langDD').hidden; };
  $$('#langDD [data-lang]').forEach(b => b.onclick = () => { I18N.set(b.dataset.lang); API.saveUser({ lang: b.dataset.lang }); $('#langDD').hidden = true; renderHeader(); renderNotifs(); if (view !== 'dashboard') renderView(); toast('Langue : ' + b.textContent.trim()); });
  $('#bell').onclick = e => { e.stopPropagation(); closeDD('#notifDD'); $('#notifDD').hidden = !$('#notifDD').hidden; };
  $('#avatarBtn').onclick = e => { e.stopPropagation(); closeDD('#userDD'); $('#userDD').hidden = !$('#userDD').hidden; };
  document.addEventListener('click', e => { if (!e.target.closest('.dd, .search-wrap')) closeDD(); });
  $$('[data-act]').forEach(b => b.onclick = async () => {
    closeDD();
    const a = b.dataset.act;
    if (a === 'bookings') bookingsModal();
    if (a === 'profile') profileModal();
    if (a === 'mobile') open('mobile.html', '_blank');
    if (a === 'reset' && confirm('Réinitialiser toutes les réservations, l’itinéraire et l’historique ?')) { await guard(API.reset, 'Données réinitialisées'); rendered.clear(); loadHistory(); }
  });

  // Navigation & cartes KPI
  $$('#nav a').forEach(a => a.onclick = () => show(a.dataset.view));
  $$('[data-goto]').forEach(b => b.onclick = () => {
    if (b.dataset.goto === 'eco-match') { const t = S.bookings.find(x => x.kind === 'match'); detail(t ? t.refId : S.catalog.matches[0].id); }
    else show(b.dataset.goto);
  });

  // Carte : actions dans les popups + géolocalisation
  document.addEventListener('click', e => {
    const p = e.target.closest('[data-pop]'); if (!p) return;
    if (p.dataset.pop === 'book') bookModal(p.dataset.ref);
    else guard(() => API.addStep({ refId: p.dataset.ref }), 'Ajouté à l’itinéraire ✓');
  });
  $('#locate').onclick = () => locate(map);

  // Orchestrateur
  $('#fab').onclick = () => openChat($('#chatbox').hidden);
  $('#chatClose').onclick = () => openChat(false);
  $('#ask').onsubmit = e => { e.preventDefault(); const v = $('#askIn').value.trim(); if (v) { ask(v); $('#askIn').value = ''; } };
  $('#book').onclick = () => bookModal();
  $('#modalX').onclick = closeModal;
  $('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
})();