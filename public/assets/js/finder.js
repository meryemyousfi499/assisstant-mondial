/**
 * Navigation haute + fenêtres de recherche (Séjours, Transports, Restauration, Activités, Événements, Voyages).
 * Chaque fenêtre s'ouvre par-dessus le tableau de bord existant, qui reste en place derrière.
 */
(() => {
  const todayISO = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const nightsBetween = (a, b) => Math.max(1, Math.round((new Date(b) - new Date(a)) / 864e5) || 1);
  const imgOf = it => it.img ? `<img src="assets/img/${esc(it.img)}" alt="" loading="lazy">` : `<span class="ph">${icon('map', 26)}</span>`;
  const cities = () => [...new Set([...S.catalog.stays, ...S.catalog.places].map(x => x.city))].sort();

  /* Chaque rubrique : icône, titre, exemple de texte libre, champs et filtre sur le catalogue */
  const KINDS = {
    stay: {
      icon: 'bed', btn: 'Rechercher des séjours', title: 'Dites-moi ce qui compte le plus pour vous concernant ce séjour.',
      ph: 'Un riad calme près du stade, à moins de 100 € la nuit', seg: ['Tous', 'Hôtel', 'Riad', 'Éco-lodge'],
      fields: ['city', 'dates', 'pers', 'budget'], label: 'séjour',
      pool: () => S.catalog.stays.filter(s => !s.activity),
      segFilter: (s, v) => v === 'Tous' || (v === 'Éco-lodge' ? s.eco : new RegExp(v, 'i').test(s.type + ' ' + s.name))
    },
    transport: {
      icon: 'train', btn: 'Rechercher des trajets', title: 'Dites-moi ce qui compte le plus pour vous concernant ce trajet.',
      ph: 'Un train confortable pour aller au match, avant 10 h', seg: ['Tous', 'Train', 'Bus', 'Navette'],
      fields: ['from', 'to', 'date', 'pers'], label: 'trajet',
      pool: () => S.catalog.transports, segFilter: (t, v) => v === 'Tous' || new RegExp(v, 'i').test(t.type + ' ' + t.name)
    },
    activity: {
      icon: 'leaf', btn: 'Rechercher des activités', title: 'Dites-moi ce qui compte le plus pour vous concernant cette activité.',
      ph: 'Une randonnée dans l’Atlas avec déjeuner chez l’habitant', seg: ['Toutes', 'Écotourisme', 'Patrimoine', 'Artisanat'],
      fields: ['city', 'date', 'pers', 'budget'], label: 'activité',
      pool: () => [...S.catalog.places, ...S.catalog.stays.filter(s => s.activity)],
      segFilter: (p, v) => v === 'Toutes' || (v === 'Artisanat' ? p.activity || /coop|artisan|atelier/i.test(p.name + p.type) : new RegExp(v, 'i').test(p.type))
    },
    food: {
      icon: 'bowl', btn: 'Rechercher des tables & terroirs', title: 'Dites-moi ce qui compte le plus pour vous concernant vos repas.',
      ph: 'Un déjeuner de produits locaux, tajine et thé à la menthe', seg: ['Tous', 'Coopératives', 'Chez l’habitant'],
      fields: ['city', 'pers'], label: 'adresse',
      pool: () => [...S.catalog.places.filter(p => /habitant|déjeuner|terroir|coop|gastro/i.test(p.desc + p.type + p.name)), ...S.catalog.stays.filter(s => s.activity)],
      segFilter: (p, v) => v === 'Tous' || new RegExp(v === 'Coopératives' ? 'coop|atelier' : 'habitant', 'i').test(p.name + p.type + (p.desc || ''))
    }
  };
  const FIELD = {
    city: () => `<label class="f-row"><span>Destination</span><select data-f="city"><option value="">Toutes</option>${cities().map(c => `<option>${esc(c)}</option>`).join('')}</select></label>`,
    dates: () => `<div class="f-two"><label class="f-row"><span>Arrivée</span><input type="date" data-f="from" min="${todayISO()}" value="${todayISO(1)}"></label><label class="f-row"><span>Départ</span><input type="date" data-f="to" min="${todayISO()}" value="${todayISO(2)}"></label></div>`,
    date: () => `<label class="f-row"><span>Quand</span><input type="date" data-f="from" min="${todayISO()}" value="${todayISO(1)}"></label>`,
    pers: () => `<label class="f-row"><span>Voyageurs</span><input type="number" data-f="pers" min="1" max="10" value="2"></label>`,
    budget: () => `<label class="f-row"><span data-bl>Budget max (€)</span><input type="number" data-f="budget" min="0" step="5" placeholder="Illimité"></label>`,
    from: () => `<label class="f-row"><span>Au départ de</span><select data-f="tfrom"><option value="">Partout</option>${[...new Set(S.catalog.transports.map(t => t.from))].map(c => `<option>${esc(c)}</option>`).join('')}</select></label>`,
    to: () => `<label class="f-row"><span>Aller à</span><select data-f="tto"><option value="">Partout</option>${[...new Set(S.catalog.transports.map(t => t.to))].map(c => `<option>${esc(c)}</option>`).join('')}</select></label>`
  };

  function finderShell(inner, foot) { return `<div class="finder" role="dialog" aria-modal="true"><button class="f-x" id="fX" aria-label="Fermer"><span data-ic="x" data-size="18"></span></button>${inner}${foot || ''}</div>`; }
  function openFinder(kind, pre = {}) {
    const K = KINDS[kind]; if (!K) return;
    const L = I18N.lang === 'fr';
    modal(finderShell(`<div class="f-body">
      <div class="f-ic">${icon(K.icon, 22)}</div><h2 class="f-title">${esc(K.title)}</h2>
      <div class="f-text"><textarea id="fTxt" maxlength="500" placeholder="${esc(K.ph)}" aria-label="Décrivez ce que vous cherchez">${esc(pre.text || '')}</textarea>
        <button class="f-mic" id="fMic" type="button" aria-label="Dicter" hidden><span data-ic="mic" data-size="17"></span></button></div>
      <div class="f-count"><span id="fCnt">0</span>/500</div>
      <p class="f-sub">Vous avez des informations ? Partagez ce que vous savez.</p>
      <div class="f-seg" role="group" aria-label="Type">${K.seg.map((s, i) => `<button type="button" data-seg="${esc(s)}" aria-pressed="${i === 0}">${esc(s)}</button>`).join('')}</div>
      ${K.fields.map(f => FIELD[f]()).join('')}
    </div>`, `<div class="f-foot"><button class="f-link" id="fAsk" type="button">Demander à Yalla</button><button class="f-go" id="fGo">${esc(K.btn)}</button></div>`));
    hydrateIcons($('#modalBody'));
    const root = $('#modalBody'), txt = $('#fTxt');
    const val = k => (root.querySelector(`[data-f="${k}"]`) || {}).value || '';
    if (pre.city) root.querySelector('[data-f="city"]').value = pre.city;
    let seg = K.seg[0];
    root.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { seg = b.dataset.seg; root.querySelectorAll('[data-seg]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#fX').onclick = closeModal;
    const cnt = () => ($('#fCnt').textContent = txt.value.length); txt.oninput = cnt; cnt(); setTimeout(() => txt.focus(), 60);
    // Dictée vocale (si le navigateur la propose)
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      const mic = $('#fMic'); mic.hidden = false; let rec;
      mic.onclick = () => {
        if (rec) { rec.stop(); return; }
        rec = new SR(); rec.lang = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', pt: 'pt-PT', ar: 'ar-MA' }[I18N.lang] || 'fr-FR'; rec.interimResults = false;
        rec.onresult = e => { txt.value = (txt.value + ' ' + e.results[0][0].transcript).trim().slice(0, 500); cnt(); };
        rec.onend = () => { mic.classList.remove('on'); rec = null; }; rec.onerror = () => rec && rec.stop();
        mic.classList.add('on'); rec.start();
      };
    }
    const criteria = () => ({ text: txt.value.trim(), city: val('city'), from: val('from'), to: val('to'), tfrom: val('tfrom'), tto: val('tto'), pers: +val('pers') || 1, budget: +val('budget') || 0, seg });
    $('#fAsk').onclick = () => { const c = criteria(); closeModal(); askYalla(kind, c); };
    $('#fGo').onclick = () => { const c = criteria(); results(kind, c); if (c.text) askYalla(kind, c, true); };
  }

  /* Phrase envoyée à Yalla à partir du formulaire */
  function askYalla(kind, c, quiet) {
    const parts = [c.text];
    if (kind === 'stay') parts.push(`Je cherche un hébergement${c.city ? ' à ' + c.city : ''}${c.from ? ' du ' + c.from + ' au ' + c.to : ''} pour ${c.pers} personne(s)${c.budget ? ', budget max ' + c.budget + ' € par nuit' : ''}.`);
    else if (kind === 'transport') parts.push(`Je cherche un trajet${c.tfrom ? ' de ' + c.tfrom : ''}${c.tto ? ' vers ' + c.tto : ''}${c.from ? ' le ' + c.from : ''} pour ${c.pers} personne(s).`);
    else parts.push(`Je cherche une ${KINDS[kind].label}${c.city ? ' à ' + c.city : ''} pour ${c.pers} personne(s)${c.budget ? ', budget max ' + c.budget + ' €' : ''}.`);
    if (!quiet) openChat(true);
    else { try { sessionStorage.removeItem('chatClosed'); } catch {} openChat(true); }
    ask(parts.filter(Boolean).join(' '));
  }

  /* Résultats : même fenêtre, le tableau de bord reste derrière */
  function results(kind, c) {
    const K = KINDS[kind];
    let list = K.pool().filter(x => K.segFilter(x, c.seg));
    if (kind === 'transport') list = list.filter(t => (!c.tfrom || t.from === c.tfrom) && (!c.tto || t.to === c.tto));
    else list = list.filter(x => (!c.city || x.city === c.city) && (!c.budget || x.price <= c.budget));
    list.sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.price - b.price);
    const nights = kind === 'stay' && c.from && c.to ? nightsBetween(c.from, c.to) : 1;
    const card = x => {
      const isT = kind === 'transport', total = x.price * c.pers * (kind === 'stay' ? nights : 1);
      return `<article class="f-card">${isT ? `<span class="ph">${icon('train', 26)}</span>` : imgOf(x)}<div class="f-info">
        <b>${esc(x.name)}${x.eco ? '<span class="eco-tag">éco</span>' : ''}</b>
        <small>${isT ? `${esc(x.from)} → ${esc(x.to)} • départ ${esc(x.depart)} • ${esc(x.duration)}` : `${esc(x.type)} • ${esc(x.city)}${x.rating ? ' • ★ ' + x.rating : ''}`}</small>
        <div class="f-price">${price(x.price)}${kind === 'stay' ? '<small> / nuit</small>' : ''}${c.pers > 1 || nights > 1 ? `<small> • ${price(total)} au total</small>` : ''}</div>
        <div class="f-acts"><button class="mini solid" data-rb="${x.id}">Réserver</button><button class="mini" data-ra="${x.id}">+ Itinéraire</button><button class="mini" data-rd="${x.id}">Détails</button></div></div></article>`;
    };
    $('#modalBody').innerHTML = finderShell(`<div class="f-body"><div class="f-ic">${icon(K.icon, 22)}</div>
      <h2 class="f-title">${list.length} ${esc(K.label)}${list.length > 1 ? 's' : ''} pour vous</h2>
      <p class="f-sum">${[c.city, c.seg !== K.seg[0] ? c.seg : '', c.pers + ' voyageur(s)', kind === 'stay' && c.from ? nights + ' nuit(s)' : '', c.budget ? '≤ ' + c.budget + ' €' : ''].filter(Boolean).map(esc).join(' • ')}</p>
      <div class="f-res">${list.map(card).join('') || '<div class="f-empty">Aucun résultat avec ces critères. Élargissez votre recherche ou demandez à Yalla.</div>'}</div></div>`,
      `<div class="f-foot"><button class="f-link" id="fBack">← Modifier la recherche</button><button class="f-go" id="fAsk2">Affiner avec Yalla</button></div>`);
    hydrateIcons($('#modalBody'));
    $('#fX').onclick = closeModal; $('#fBack').onclick = () => openFinder(kind, c);
    $('#fAsk2').onclick = () => { closeModal(); askYalla(kind, c); };
    const root = $('#modalBody');
    root.querySelectorAll('[data-rb]').forEach(b => b.onclick = () => bookModal(b.dataset.rb, { persons: c.pers, nights: kind === 'stay' ? nights : 0, date: kind === 'stay' ? c.from : c.from }));
    root.querySelectorAll('[data-ra]').forEach(b => b.onclick = () => guard(() => API.addStep({ refId: b.dataset.ra }), 'Ajouté à l’itinéraire ✓'));
    root.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => detail(b.dataset.rd));
  }

  /* Événements : matchs (billetterie FIFA) et Fan Zones */
  function events() {
    const m = S.catalog.matches.map(x => `<article class="f-card"><span class="ph">${icon('ticket', 26)}</span><div class="f-info"><b>${esc(x.teams)}</b><small>${esc(x.stadium)} • ${esc(x.day)} ${esc(x.date)} ${esc(x.time)}</small>
      <div class="f-acts"><a class="mini solid" href="${S.catalog.fifaTickets.url}" target="_blank" rel="noopener">🎟 ${esc(S.catalog.fifaTickets.label)}</a><button class="mini" data-ra="${x.id}">+ Itinéraire</button><button class="mini" data-rd="${x.id}">Détails</button></div></div></article>`);
    const f = S.catalog.fanzones.map(x => `<article class="f-card"><span class="ph">${icon('ball', 26)}</span><div class="f-info"><b>${esc(x.name)}</b><small>${esc(x.city)} • ${esc(x.desc)}</small><div class="f-acts"><button class="mini" data-ra="${x.id}">+ Itinéraire</button><button class="mini" data-rd="${x.id}">Détails</button></div></div></article>`);
    modal(finderShell(`<div class="f-body"><div class="f-ic">${icon('ticket', 22)}</div><h2 class="f-title">Matchs &amp; Fan Zones</h2>
      <p class="f-sum">Les billets de match sont vendus uniquement par la FIFA : Yalla vous redirige vers la billetterie officielle.</p><div class="f-res">${m.join('')}${f.join('')}</div></div>`));
    hydrateIcons($('#modalBody')); $('#fX').onclick = closeModal;
    const root = $('#modalBody');
    root.querySelectorAll('[data-ra]').forEach(b => b.onclick = () => guard(() => API.addStep({ refId: b.dataset.ra }), 'Ajouté à l’itinéraire ✓'));
    root.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => detail(b.dataset.rd));
  }

  function downloadApp() {
    const url = location.origin + '/mobile.html';
    modal(finderShell(`<div class="f-body"><div class="f-ic">${icon('phone', 22)}</div><h2 class="f-title">Emportez Mundial 2030 dans votre poche</h2>
      <div class="dl-box"><div class="qrbig">${qrSVG(url)}</div><div><p class="f-sub">Scannez ce code avec votre téléphone pour ouvrir l’application, puis choisissez « Ajouter à l’écran d’accueil ».</p>
      <p class="f-sub">Votre itinéraire et vos réservations restent consultables <b>hors connexion</b>.</p>
      <div class="f-acts">${PWA.canInstall() ? '<button class="mini solid" id="dlInstall">📲 Installer sur cet appareil</button>' : ''}<a class="mini" href="mobile.html" target="_blank">Ouvrir l’app mobile</a></div></div></div></div>`));
    hydrateIcons($('#modalBody')); $('#fX').onclick = closeModal;
    const b = $('#dlInstall'); if (b) b.onclick = async () => { const r = await PWA.install(); if (r === 'ios') toast('Sur iPhone : Partager ⎋ puis « Sur l’écran d’accueil »', 6000); else if (r === 'ok') { toast('Application installée ✓'); closeModal(); } };
  }

  const OPEN = { stay: k => openFinder('stay'), transport: () => openFinder('transport'), activity: () => openFinder('activity'), food: () => openFinder('food'), event: events, trip: () => { closeModal(); show('itineraries'); } };
  window.openFinderKind = k => OPEN[k] && OPEN[k]();

  function bind() {
    document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { $('#topnav').classList.remove('open'); $('#burger').setAttribute('aria-expanded', 'false'); OPEN[b.dataset.open](); });
    $('#dlApp').onclick = downloadApp;
    $('#cfgBtn').onclick = profileModal;
    $('#burger').onclick = () => {
      if (matchMedia('(max-width:1180px)').matches) { const o = $('#topnav').classList.toggle('open'); $('#burger').setAttribute('aria-expanded', o); }
      else document.body.classList.toggle('side-collapsed');
    };
    $('#searchBtn').onclick = e => { e.stopPropagation(); const p = $('#searchPop'); p.hidden = !p.hidden; if (!p.hidden) $('#q').focus(); };
    document.addEventListener('click', e => { if (!e.target.closest('.search-wrap')) $('#searchPop').hidden = true; if (!e.target.closest('#topnav,#burger')) $('#topnav').classList.remove('open'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); $('#searchPop').hidden = true; } });
    // Fermer une fenêtre en cliquant à côté
    $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  }
  bind();

  // Liens profonds depuis la page d'accueil : ?open=stay  |  ?ask=…
  (async () => {
    const p = new URLSearchParams(location.search);
    if (!p.get('open') && !p.get('ask')) return;
    for (let i = 0; i < 100 && !(typeof S !== 'undefined' && S && S.catalog); i++) await new Promise(r => setTimeout(r, 100));
    if (p.get('open')) openFinderKind(p.get('open'));
    if (p.get('ask')) { try { sessionStorage.removeItem('chatClosed'); } catch {} openChat(true); ask(p.get('ask').slice(0, 500)); }
    history.replaceState(null, '', location.pathname);
  })();
})();
