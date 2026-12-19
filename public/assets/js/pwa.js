/** PWA (service worker, installation, hors connexion) + thème clair/sombre — partagé web, mobile, compte */
const Theme = {
  get() { try { return localStorage.getItem('m30-theme') || 'auto'; } catch { return 'auto'; } },
  set(v) {
    try { v === 'auto' ? localStorage.removeItem('m30-theme') : localStorage.setItem('m30-theme', v); } catch {}
    this.apply();
  },
  apply() {
    const v = this.get(), root = document.documentElement;
    v === 'auto' ? root.removeAttribute('data-theme') : root.setAttribute('data-theme', v);
    const dark = v === 'dark' || (v === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#14130f' : '#fbf8f2';
  }
};
Theme.apply();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => Theme.apply()); } catch {}

const PWA = {
  deferred: null,
  standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  isIOS: /iphone|ipad|ipod/i.test(navigator.userAgent),
  canInstall() { return !this.standalone && (!!this.deferred || this.isIOS); },
  async install() {
    if (this.deferred) { this.deferred.prompt(); const r = await this.deferred.userChoice; this.deferred = null; return r.outcome === 'accepted' ? 'ok' : 'dismissed'; }
    return this.isIOS ? 'ios' : 'unavailable';
  },
  /** Vide les données personnelles mises en cache (changement de compte) */
  clearPrivate() { try { navigator.serviceWorker?.controller?.postMessage('clear-api'); } catch {} }
};
addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.deferred = e; document.dispatchEvent(new Event('pwa-installable')); });
addEventListener('appinstalled', () => { PWA.deferred = null; PWA.standalone = true; });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}));
}

// Bandeau « hors connexion » : l'itinéraire et les réservations restent consultables
(function () {
  const L = (document.documentElement.lang || 'fr').slice(0, 2);
  const msg = L === 'fr' ? 'Hors connexion — itinéraire et réservations disponibles, certaines actions sont suspendues.' : 'Offline — itinerary and bookings are available, some actions are paused.';
  let bar;
  function update() {
    if (navigator.onLine) { bar?.remove(); bar = null; document.documentElement.classList.remove('is-offline'); return; }
    document.documentElement.classList.add('is-offline');
    if (bar) return;
    bar = document.createElement('div'); bar.id = 'offlineBar'; bar.setAttribute('role', 'status'); bar.textContent = '📡 ' + msg;
    document.body.prepend(bar);
  }
  addEventListener('online', update); addEventListener('offline', update);
  document.addEventListener('DOMContentLoaded', update);
})();
