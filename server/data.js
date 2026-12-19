// Catalogue de référence (seed). Les données vivantes (réservations, itinéraire…) sont dans data/db.json
module.exports = {
  user: { name: 'Thomas M.', first: 'Thomas', role: 'Voyageur', city: 'Casablanca', lang: 'fr' },
  cities: [
    { key: 'casablanca', name: 'Casablanca', country: 'Maroc', lat: 33.573, lng: -7.589 },
    { key: 'marrakech', name: 'Marrakech', country: 'Maroc', lat: 31.629, lng: -7.981 },
    { key: 'rabat', name: 'Rabat', country: 'Maroc', lat: 34.02, lng: -6.84 },
    { key: 'tanger', name: 'Tanger', country: 'Maroc', lat: 35.76, lng: -5.83 },
    { key: 'imlil', name: 'Imlil', country: 'Maroc', lat: 31.137, lng: -7.919 },
    { key: 'essaouira', name: 'Essaouira', country: 'Maroc', lat: 31.51, lng: -9.77 },
    { key: 'madrid', name: 'Madrid', country: 'Espagne', lat: 40.416, lng: -3.703 },
    { key: 'barcelone', name: 'Barcelone', country: 'Espagne', lat: 41.39, lng: 2.17 },
    { key: 'seville', name: 'Séville', country: 'Espagne', lat: 37.39, lng: -5.99 },
    { key: 'lisbonne', name: 'Lisbonne', country: 'Portugal', lat: 38.722, lng: -9.139 },
    { key: 'porto', name: 'Porto', country: 'Portugal', lat: 41.15, lng: -8.61 }
  ],
  matches: [
    { id: 'M1', teams: 'Maroc vs Portugal', city: 'Casablanca', stadium: 'Grand Stade Hassan II', date: '2030-06-15', day: 'Samedi', time: '20:00', capacity: 94, seatsLeft: 3120, price: 120, lat: 33.52, lng: -7.62 },
    { id: 'M2', teams: 'Espagne vs Brésil', city: 'Madrid', stadium: 'Santiago Bernabéu', date: '2030-06-16', day: 'Dimanche', time: '21:00', capacity: 88, seatsLeft: 6400, price: 150, lat: 40.453, lng: -3.688 },
    { id: 'M3', teams: 'Portugal vs Argentine', city: 'Lisbonne', stadium: 'Estádio da Luz', date: '2030-06-18', day: 'Mardi', time: '18:00', capacity: 91, seatsLeft: 4100, price: 140, lat: 38.753, lng: -9.185 },
    { id: 'M4', teams: 'France vs Sénégal', city: 'Rabat', stadium: 'Stade Prince Moulay Abdellah', date: '2030-06-19', day: 'Mercredi', time: '17:00', capacity: 82, seatsLeft: 7800, price: 90, lat: 33.96, lng: -6.89 },
    { id: 'M5', teams: 'Maroc vs Japon', city: 'Tanger', stadium: 'Grand Stade de Tanger', date: '2030-06-21', day: 'Vendredi', time: '20:00', capacity: 96, seatsLeft: 1500, price: 110, lat: 35.74, lng: -5.86 },
    { id: 'M6', teams: 'Espagne vs Allemagne', city: 'Barcelone', stadium: 'Spotify Camp Nou', date: '2030-06-22', day: 'Samedi', time: '21:00', capacity: 90, seatsLeft: 5200, price: 160, lat: 41.38, lng: 2.12 }
  ],
  transports: [
    { id: 'T1', type: 'train', name: 'TGV Al Boraq', from: 'Tanger', to: 'Casablanca', depart: '08h30', duration: '2h10', price: 35, operator: 'ONCF' },
    { id: 'T2', type: 'train', name: 'Train Al Atlas', from: 'Casablanca', to: 'Marrakech', depart: '09h00', duration: '2h40', price: 15, operator: 'ONCF' },
    { id: 'T3', type: 'navette', name: 'Navette Grand Stade', from: 'Casablanca Centre', to: 'Grand Stade Hassan II', depart: '17h45', duration: '35 min', price: 0, operator: 'Mundial 2030' },
    { id: 'T4', type: 'bus', name: 'Bus Régional ligne 7', from: 'Marrakech', to: 'Imlil', depart: '10h00', duration: '1h30', price: 6, operator: 'ALSA Maroc' },
    { id: 'T5', type: 'ferry', name: 'Ferry Tanger Med – Tarifa', from: 'Tanger', to: 'Tarifa', depart: '11h00', duration: '1h', price: 42, operator: 'FRS' },
    { id: 'T6', type: 'train', name: 'Renfe AVE', from: 'Algeciras', to: 'Madrid', depart: '14h20', duration: '5h20', price: 65, operator: 'Renfe' },
    { id: 'T7', type: 'train', name: 'Alfa Pendular', from: 'Lisbonne', to: 'Porto', depart: '07h39', duration: '2h50', price: 32, operator: 'CP' },
    { id: 'T8', type: 'navette', name: 'Navette Bernabéu', from: 'Madrid Atocha', to: 'Santiago Bernabéu', depart: '19h30', duration: '25 min', price: 0, operator: 'Mundial 2030' },
    { id: 'T9', type: 'bus', name: 'Bus Séville – Lisbonne', from: 'Séville', to: 'Lisbonne', depart: '08h00', duration: '6h', price: 28, operator: 'FlixBus' },
    { id: 'T10', type: 'navette', name: 'Navette Estádio da Luz', from: 'Lisboa Oriente', to: 'Estádio da Luz', depart: '16h30', duration: '20 min', price: 0, operator: 'Mundial 2030' }
  ],
  places: [
    { id: 'P1', name: "Vallée de l'Ourika & Haut Atlas", type: 'Écotourisme', city: 'Marrakech', rating: 4.9, price: 35, img: 'ourika.jpg', eco: true, lat: 31.36, lng: -7.76, desc: 'Randonnée guidée vers les cascades de Setti Fatma, déjeuner chez l’habitant.' },
    { id: 'P2', name: 'Aït Benhaddou & Ounila', type: 'Patrimoine UNESCO', city: 'Ouarzazate', rating: 4.8, price: 45, img: 'ait-benhaddou.jpg', eco: false, lat: 31.047, lng: -7.13, desc: 'Ksar classé UNESCO et vallée de l’Ounila, excursion à la journée.' },
    { id: 'P3', name: "Coopératives de l'Atlas & Terroir", type: 'Artisanat', city: 'Imlil', rating: 4.7, price: 20, img: 'cooperative.jpg', eco: true, lat: 31.15, lng: -7.9, desc: 'Visite d’une coopérative féminine d’huile d’argan et atelier de tissage.' },
    { id: 'P4', name: 'Essaouira & Côte Atlantique', type: 'Côte', city: 'Essaouira', rating: 4.8, price: 30, img: 'essaouira.jpg', eco: true, lat: 31.51, lng: -9.77, desc: 'Médina, port de pêche et balade côtière à vélo.' },
    { id: 'P5', name: 'Randonnée Toubkal (2 jours)', type: 'Écotourisme', city: 'Imlil', rating: 4.9, price: 90, img: 'ourika.jpg', eco: true, lat: 31.06, lng: -7.91, desc: 'Ascension du plus haut sommet d’Afrique du Nord avec guide certifié.' }
  ],
  stays: [
    { id: 'S1', name: "Éco-Lodge de l'Atlas • Imlil", type: 'Tourisme Responsable', city: 'Imlil', rating: 4.9, price: 85, img: 'ecolodge.jpg', eco: true, lat: 31.13, lng: -7.92 },
    { id: 'S2', name: "Atelier d'Artisanat & Terroir", type: '(Coopérative)', city: 'Imlil', rating: 4.8, price: 25, img: 'atelier.jpg', eco: true, lat: 31.14, lng: -7.915, activity: true },
    { id: 'S3', name: 'Riad Médina Casablanca', type: 'Riad', city: 'Casablanca', rating: 4.6, price: 110, img: 'atelier.jpg', eco: false, lat: 33.6, lng: -7.61 },
    { id: 'S4', name: 'Hostal Sol Madrid', type: 'Hôtel', city: 'Madrid', rating: 4.4, price: 95, img: 'ecolodge.jpg', eco: false, lat: 40.417, lng: -3.70 }
  ],
  fanzones: [
    { id: 'F1', name: 'Fan Zone Corniche Aïn Diab', city: 'Casablanca', desc: 'Écran géant • 40 000 places', lat: 33.59, lng: -7.67 },
    { id: 'F2', name: 'Fan Zone Jemaa el-Fna', city: 'Marrakech', desc: 'Animations & gastronomie', lat: 31.626, lng: -7.989 },
    { id: 'F3', name: 'Fan Zone Plaza de Colón', city: 'Madrid', desc: 'Concerts avant-match', lat: 40.425, lng: -3.69 },
    { id: 'F4', name: 'Fan Zone Praça do Comércio', city: 'Lisbonne', desc: 'Vue sur le Tage', lat: 38.708, lng: -9.136 }
  ],
  emergency: [
    { label: 'Police (Maroc)', number: '19' }, { label: 'Gendarmerie Royale', number: '177' }, { label: 'SAMU / Ambulance (Maroc)', number: '141' },
    { label: 'Urgences Espagne', number: '112' }, { label: 'Urgences Portugal', number: '112' }, { label: 'Assistance Mundial 2030', number: '+212522002030' }
  ],
  // Les billets de match sont vendus uniquement par la FIFA : l'application redirige, elle ne vend pas.
  fifaTickets: { url: 'https://www.fifa.com/tickets', label: 'Billetterie officielle FIFA' },
  baseBookings: 2386
};
