// Client API partagé (dashboard + mobile) + temps réel (SSE)
const SESSION = (() => { try { return localStorage.getItem('m30-session') || (localStorage.setItem('m30-session', 'u' + Math.random().toString(36).slice(2, 9)), localStorage.getItem('m30-session')); } catch { return 'u' + Math.random().toString(36).slice(2, 9); } })();

async function call(method, url, body) {
  let r;
  try { r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new Error('Hors connexion : cette action nécessite internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.error === 'Connexion requise') { location.href = 'account.html'; }
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j;
}
const API = {
  state: () => call('GET', '/api/state'),
  feedback: data => call('POST', '/api/feedback', data),
  advisor: data => call('POST', '/api/advisor', data),
  search: q => call('GET', '/api/search?q=' + encodeURIComponent(q)),
  weather: city => call('GET', '/api/weather' + (city ? '?city=' + encodeURIComponent(city) : '')),
  chat: (message, extra = {}) => call('POST', '/api/chat', { message, sessionId: SESSION, lang: I18N.lang, ...extra }),
  book: data => call('POST', '/api/bookings', data),
  cancel: id => call('DELETE', '/api/bookings/' + id),
  addStep: data => call('POST', '/api/itinerary', data),
  delStep: id => call('DELETE', '/api/itinerary/' + id),
  moveStep: (id, dir) => call('POST', `/api/itinerary/${id}/move`, { dir }),
  readAll: () => call('POST', '/api/notifications/read'),
  sos: data => call('POST', '/api/sos', data),
  closeIncident: id => call('POST', `/api/incidents/${id}/close`),
  saveUser: data => call('PUT', '/api/user', data),
  reset: () => call('POST', '/api/reset'),
  /** Abonnement temps réel : cb(event) pour chaque changement côté serveur */
  live(cb) {
    const es = new EventSource('/api/events');
    es.onmessage = e => { try { cb(JSON.parse(e.data)); } catch {} };
    return es;
  }
};

/** Position réelle du navigateur (géolocalisation) */
function geolocate() {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(new Error('Géolocalisation non disponible'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, label: `${p.coords.latitude.toFixed(4)}, ${p.coords.longitude.toFixed(4)}` }), e => ko(new Error(e.message || 'Position refusée')), { timeout: 8000 });
  });
}

const MAP_POINTS = {
  lisbonne: { name: 'Lisbonne', sub: '(Portugal)', ll: [38.722, -9.139] },
  madrid: { name: 'Madrid', sub: '(Espagne)', ll: [40.416, -3.703] },
  casablanca: { name: 'Grand Stade<br>de Casablanca', short: 'Casablanca', ll: [33.52, -7.62] },
  marrakech: { name: 'Marrakech', sub: "Vallée de<br>l'Ourika", ll: [31.629, -7.981] },
  imlil: { name: 'Imlil • Haut Atlas<br>& Terroir', short: 'Imlil (Haut Atlas)', ll: [31.137, -7.919] }
};
const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}';
const TILE_ATTR = 'Tiles &copy; Esri — US National Park Service';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = iso => { const d = new Date(iso); return d.toLocaleString(I18N.lang === 'ar' ? 'ar-MA' : I18N.lang, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const KIND_ICON = { match: 'ticket', transport: 'train', stay: 'bed', place: 'leaf', fanzone: 'ball' };
