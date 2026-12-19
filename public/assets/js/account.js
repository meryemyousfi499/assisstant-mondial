/** Compte, préférences, apparence, exports — blocs partagés par le profil web et mobile */
const Account = (() => {
  const TASTES = [['football', '⚽ Football'], ['nature', '🌿 Nature'], ['gastronomie', '🍽 Gastronomie'], ['culture', '🏛 Culture'], ['éco-tourisme', '♻️ Éco-tourisme'], ['aventure', '🧗 Aventure'], ['détente', '🧘 Détente']];
  const goto = (mode, page) => `account.html?${mode ? 'mode=' + mode + '&' : ''}next=${page}`;

  function html(S, page) {
    const acc = S.account, u = S.user;
    const themeSel = `<div class="fld"><label for="xTheme">Apparence</label><select id="xTheme"><option value="auto">Automatique (appareil)</option><option value="light">Clair</option><option value="dark">Sombre</option></select></div>`;
    const prefs = acc ? `<div class="fld"><label for="xBudget">Budget</label><select id="xBudget">${[['€', '€ — économique'], ['€€', '€€ — confortable'], ['€€€', '€€€ — haut de gamme']].map(([v, l]) => `<option value="${v}" ${u.budget === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="fld"><label>Centres d’intérêt</label><div class="tastes">${TASTES.map(([k, l]) => `<label class="taste"><input type="checkbox" name="xTaste" value="${k}" ${(u.tastes || []).includes(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>` : '';
    const exp = `<div class="xrow"><a class="mini" href="/api/itinerary.pdf" download>📄 Itinéraire PDF</a><a class="mini" href="/api/itinerary.ics" download>📅 Agenda (.ics)</a></div>`;
    const install = (typeof PWA !== 'undefined' && PWA.canInstall()) ? `<div class="xrow"><button class="mini solid" id="xInstall">📲 Installer l’application</button></div>` : '';
    const box = acc
      ? `<div class="acc-box"><div><b>${esc(acc.email)}</b><span>Compte connecté — vos données sont sauvegardées.</span></div><button class="mini red" id="xLogout">Se déconnecter</button></div>`
      : `<div class="acc-box guest"><div><b>Vous naviguez en invité</b><span>Créez un compte pour sauvegarder vos réservations, votre itinéraire et vos préférences.</span></div><div class="xrow"><a class="mini solid" href="${goto('register', page)}">Créer un compte</a><a class="mini" href="${goto('', page)}">Se connecter</a></div></div>`;
    return `${box}${prefs}${themeSel}${exp}${install}`;
  }
  /** À appeler après insertion du HTML : branche thème, installation, déconnexion */
  function bind(root, S) {
    const th = root.querySelector('#xTheme'); if (th) { th.value = Theme.get(); th.onchange = () => Theme.set(th.value); }
    const ins = root.querySelector('#xInstall');
    if (ins) ins.onclick = async () => { const r = await PWA.install(); if (r === 'ios') toast('Sur iPhone : bouton Partager ⎋ puis « Sur l’écran d’accueil »', 6000); else if (r === 'ok') toast('Application installée ✓'); };
    const lo = root.querySelector('#xLogout');
    if (lo) lo.onclick = async () => { try { await call('POST', '/api/auth/logout', {}); } catch {} PWA.clearPrivate(); location.reload(); };
  }
  /** Préférences à enregistrer (compte connecté uniquement) */
  function read(root) {
    const out = {}; const b = root.querySelector('#xBudget');
    if (b) { out.budget = b.value; out.tastes = [...root.querySelectorAll('[name=xTaste]:checked')].map(x => x.value); }
    return out;
  }
  return { html, bind, read, goto };
})();
