// Construction de la carte (dashboard + mobile) avec Leaflet
const MAP_SVG = {
  stadium: '<svg width="44" height="30" viewBox="0 0 44 30"><ellipse cx="22" cy="19" rx="20" ry="9" fill="#8d8b86"/><ellipse cx="22" cy="15" rx="20" ry="9" fill="#e9e7e2" stroke="#6d6b66"/><ellipse cx="22" cy="15" rx="13" ry="5.5" fill="#4c9a4a" stroke="#fff"/><path d="M22 9.5v11M9 15h26" stroke="#fff" stroke-width=".6"/></svg>',
  kasbah: '<svg width="34" height="28" viewBox="0 0 34 28"><path d="M3 27V10h6v-3h3v3h4V5h4v5h4V7h3v3h4v17z" fill="#c98b5a" stroke="#8a5530"/><path d="M14 27v-7a3 3 0 0 1 6 0v7" fill="#7a4524"/><rect x="6" y="14" width="3" height="4" fill="#7a4524"/><rect x="25" y="14" width="3" height="4" fill="#7a4524"/></svg>',
  palace: '<svg width="28" height="24" viewBox="0 0 28 24"><path d="M2 23V11l4-3 4 3V7l4-5 4 5v4l4-3 4 3v12z" fill="#e7d3b0" stroke="#8a6b3f"/><path d="M12 23v-6a2 2 0 0 1 4 0v6" fill="#8a6b3f"/></svg>'
};
const ROUTES = {
  main: [[40.416,-3.703],[38.9,-4.6],[37.4,-5.98],[36.13,-5.45],[35.77,-5.81],[34.6,-6.5],[34.02,-6.84],[33.52,-7.62],[32.4,-7.9],[31.629,-7.981],[31.35,-7.94],[31.137,-7.919]],
  west: [[38.722,-9.139],[37.6,-8.2],[36.8,-6.9],[36.13,-5.45]]
};
function buildMap(el, { compact = false, interactive = true } = {}) {
  const map = L.map(el, { zoomControl: !compact && interactive, attributionControl: !compact, dragging: interactive, scrollWheelZoom: interactive, doubleClickZoom: interactive, touchZoom: interactive });
  const bounds = L.latLngBounds([[42, -9.6], [30.8, -1.8]]);
  map.fitBounds(bounds, { padding: compact ? [4, 4] : [10, 10] });
  if (typeof COUNTRIES !== 'undefined') L.geoJSON(COUNTRIES, { style: f => ({ color: '#c9b993', weight: 1, fillColor: ['Morocco', 'Spain', 'Portugal'].includes(f.properties.name) ? '#eadfc4' : '#f1ead9', fillOpacity: 1 }), interactive: false }).addTo(map);
  L.tileLayer(TILE_URL, { maxNativeZoom: 8, maxZoom: 11, attribution: TILE_ATTR }).addTo(map);
  L.polyline(ROUTES.main, { color: '#2f8f6a', weight: compact ? 2.5 : 3, opacity: .9 }).addTo(map);
  L.polyline(ROUTES.west, { color: '#2f8f6a', weight: compact ? 2 : 2.5, opacity: .7, dashArray: '5 6' }).addTo(map);
  const P = MAP_POINTS;
  // pin = point exact ; lbl/art positionnés autour (pos : r droite, l gauche, b bas)
  const mk = (ll, { label = '', pos = 'r', art = '', artStyle = '', pinStyle = '', size = 12 }) =>
    L.marker(ll, { icon: L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      html: `<div class="mk2"><span class="pin" style="width:${size}px;height:${size}px;${pinStyle}"></span>${label ? `<span class="lbl ${pos}">${label}</span>` : ''}${art ? `<span class="art" style="${artStyle}">${art}</span>` : ''}</div>` }) }).addTo(map);
  if (compact) {
    mk(P.lisbonne.ll, { label: 'Lisbonne', pos: 'b', size: 9 });
    mk(P.madrid.ll, { label: 'Madrid', pos: 'r', size: 9 });
    mk(P.casablanca.ll, { label: 'Casablanca', pos: 'l', size: 9 });
    mk(P.marrakech.ll, { size: 9 });
    mk(P.imlil.ll, { size: 9, pinStyle: 'background:#b8862b' });
  } else {
    mk(P.lisbonne.ll, { label: `${P.lisbonne.name}<small>${P.lisbonne.sub}</small>`, pos: 'l', art: MAP_SVG.palace, artStyle: 'left:10px;top:-26px' });
    mk(P.madrid.ll, { label: `${P.madrid.name}<small>${P.madrid.sub}</small>`, pos: 'r' });
    mk(P.casablanca.ll, { label: P.casablanca.name, pos: 'lt', art: MAP_SVG.stadium, artStyle: 'left:6px;top:-26px' });
    mk(P.marrakech.ll, { label: `${P.marrakech.name}<small>${P.marrakech.sub}</small>`, pos: 'lb', art: MAP_SVG.kasbah, artStyle: 'left:12px;top:-30px' });
    mk(P.imlil.ll, { label: P.imlil.name, pos: 'r', pinStyle: 'background:#b8862b' });
  }
  map._home = bounds;
  return map;
}

// Couches du catalogue (matchs, excursions, hébergements, fan zones) avec popups d'action
const LAYER_STYLE = { match: ['#c0392b', 'Stades'], place: ['#d08a1e', 'Excursions'], stay: ['#b8862b', 'Hébergements'], fanzone: ['#2e9e6b', 'Fan Zones'] };
function addCatalogLayers(map, catalog) {
  const groups = {};
  const src = { match: catalog.matches, place: catalog.places, stay: catalog.stays, fanzone: catalog.fanzones };
  for (const [kind, list] of Object.entries(src)) {
    groups[kind] = L.layerGroup();
    list.forEach(it => {
      const title = kind === 'match' ? it.teams : it.name;
      const sub = kind === 'match' ? `${it.stadium} • ${it.day} ${it.time} • ${it.price} €` : kind === 'fanzone' ? `${it.city} • ${it.desc}` : `${it.city} • ★ ${it.rating} • ${it.price} €`;
      L.circleMarker([it.lat, it.lng], { radius: 6, color: '#fff', weight: 2, fillColor: LAYER_STYLE[kind][0], fillOpacity: 1 })
        .bindPopup(`<div class="pop"><b>${esc(title)}</b><span>${esc(sub)}</span><div class="btns">${kind !== 'fanzone' ? `<button class="mini solid" data-pop="book" data-ref="${it.id}">Réserver</button>` : ''}<button class="mini" data-pop="add" data-ref="${it.id}">+ Itinéraire</button></div></div>`)
        .addTo(groups[kind]);
    });
  }
  return groups;
}
function showMe(map, pos) {
  if (map._me) map._me.remove();
  map._me = L.circleMarker([pos.lat, pos.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).bindPopup('Vous êtes ici').addTo(map);
  map.flyTo([pos.lat, pos.lng], Math.max(map.getZoom(), 7), { duration: .8 });
  map._me.openPopup();
}
