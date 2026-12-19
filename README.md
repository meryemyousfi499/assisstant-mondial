# MUNDIAL 2030 & TERROIR — v2
### Yalla, assistant de voyage — Coupe du Monde 2030 (Maroc • Espagne • Portugal) & tourisme régional

Application **fonctionnelle** : web + mobile + serveur + agents IA.
Chaque bouton exécute une vraie action : les données sont enregistrées dans `data/db.json` et synchronisées **en temps réel** entre le tableau de bord web et l'app mobile.

---

## 🚀 Lancer le projet (2 minutes)

**Prérequis :** [Node.js 18 ou plus](https://nodejs.org). **Aucun `npm install` nécessaire** (zéro dépendance).

```bash
cd mundial2030
node server.js            # ou : npm start
```

| Page | URL |
|---|---|
| Vitrine (navigateur + 2 téléphones, comme la maquette) | http://localhost:3000/ |
| Tableau de bord web | http://localhost:3000/dashboard.html |
| Application mobile | http://localhost:3000/mobile.html |

👉 Ouvrez le **web et le mobile dans deux onglets** : une réservation faite sur l'un apparaît instantanément sur l'autre.
👉 Sur un vrai téléphone (même Wi-Fi) : `http://<IP-de-votre-PC>:3000/mobile.html`.

> ⚠️ Passez toujours par `http://localhost:3000` (pas de double-clic sur les fichiers HTML).

---

## 🤖 Activer un vrai modèle d'IA pour les agents (recommandé)

Sans configuration, les agents utilisent un **moteur local** (compréhension par mots-clés). Ils réservent, annulent, planifient et ouvrent des dossiers SOS pour de vrai, mais leurs réponses sont plus simples.

Pour qu'ils comprennent n'importe quelle formulation et répondent en langage naturel :

1. Copiez `.env.example` en `.env`
2. Décommentez **une** des options et collez votre clé :

| Fournisseur | Variable | Remarque |
|---|---|---|
| **Google Gemini** | `GEMINI_API_KEY` | Offre gratuite : https://aistudio.google.com/apikey |
| **Claude (Anthropic)** | `ANTHROPIC_API_KEY` | https://console.anthropic.com |
| **OpenAI** ou compatible (Groq, OpenRouter, Mistral…) | `OPENAI_API_KEY` (+ `OPENAI_BASE_URL`) | |
| **Ollama** (100 % local, gratuit) | `OLLAMA_MODEL=llama3.1` | Installer https://ollama.com puis `ollama pull llama3.1` |

3. Relancez `node server.js`. La console affiche alors `Moteur des agents : Gemini` (ou autre), et le nom du moteur apparaît sous « ORCHESTRATEUR IA ».

En cas d'erreur du fournisseur (clé invalide, quota dépassé…), le moteur local prend le relais automatiquement et un message vous prévient.

---

## ✅ Ce qui fonctionne

### Agents (orchestrateur + 5 agents spécialisés)
```
Voyageur ─► Orchestrateur ─► PLAN (agents + actions)
                 ├─► Agent Matchs          → recherche matchs, REDIRIGE vers la billetterie officielle FIFA (vente exclusive FIFA)
                 ├─► Agent Mobilité        → trains, navettes, bus, ferry → RÉSERVE avec siège + QR
                 ├─► Agent Tourisme        → excursions, coopératives → RÉSERVE / AJOUTE à l'itinéraire
                 ├─► Agent Hébergement     → lodges, riads → RÉSERVE (nuits × personnes)
                 └─► Agent Urgence         → OUVRE un dossier SOS + consignes + numéros
           ◄── synthèse ── diffusée en direct (web + mobile)
```
Le routage est strict : seuls les agents concernés répondent (« salut » → l’orchestrateur répond seul ; « Comment aller à Madrid ? » → Agent Mobilité uniquement).
Exemples à taper :
- `Je veux des billets pour Maroc vs Portugal` → l'assistant redirige vers la billetterie officielle FIFA
- `Réserve une navette pour le stade`
- `Je veux 2 nuits à l'éco-lodge`
- `Réserve un train vers Marrakech pour 3 personnes`
- `Ajoute la randonnée Toubkal à mon itinéraire`
- `Annule la navette`
- `J'ai perdu mon passeport à Marrakech`

### Tableau de bord web
| Élément | Action réelle |
|---|---|
| Barre de recherche | Recherche dans le catalogue (↑ ↓ Entrée), fiche détaillée, ou question posée à l'orchestrateur |
| « 6 Agents Synchronisés » | Ouvre la supervision (appels, actions, temps de réponse, journal) |
| FR ▾ | Interface en FR / EN / ES / PT / AR (arabe de droite à gauche) ; les agents IA répondent dans la langue choisie |
| 🔔 | Notifications réelles (réservations, SOS…), compteur de non-lues, tout marquer comme lu |
| Avatar | Mes réservations (QR codes, annulation), profil (nom, ville météo), app mobile, réinitialisation |
| Cartes du haut | Calculées à partir de vos réservations et de votre itinéraire ; cliquables |
| Carte | Stades cliquables (réserver / ajouter), bouton ◎ = votre position GPS réelle |
| Graphiques | Calculés à partir des réservations (affluence, score éco, répartition des transports) |
| Réserver | Formulaire : type, élément, date, voyageurs, nuits, total calculé |
| Menu de gauche | Carte (calques), Supervision, Itinéraire (ajouter, réordonner, supprimer, **export calendrier .ics**, optimiser avec l'IA), Transports, Écotourisme, Urgence (appel direct, alerte SOS avec GPS, suivi des dossiers) |

### Application mobile
Billets FIFA (QR), Mon itinéraire, Mes transports, Assistance SOS (GPS), prochain événement selon vos billets, échappées régionales réservables, **météo réelle** (Open-Meteo), chat avec les agents, **dictée vocale** (Chrome/Edge), réservation de navettes, fan zones sur carte, profil, langue, notifications.

---

## 🔌 API REST

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/state` | Tout l'état (catalogue, réservations, itinéraire, stats, agents…) |
| POST | `/api/chat` | `{message, lang}` → plan, étapes des agents, actions, synthèse |
| GET/POST/DELETE | `/api/bookings[/:id]` | Réservations (transport, hébergement, excursions) avec paiement ; les matchs renvoient vers la FIFA |
| GET | `/api/payments` | Mode de paiement, cartes de test, historique |
| PUT | `/api/payment-method` | Carte enregistrée (utilisée par les agents) |
| GET/POST/DELETE | `/api/itinerary[/:id]` · POST `/:id/move` | Itinéraire |
| GET | `/api/itinerary.ics` | Export calendrier |
| POST | `/api/sos` · GET `/api/incidents` | Urgences |
| GET | `/api/search?q=` · `/api/weather?city=` · `/api/agents` · `/api/logs` | Recherche, météo, supervision |
| GET | `/api/events` | Flux temps réel (Server-Sent Events) |
| POST | `/api/reset` | Réinitialiser les données de démonstration |

---

## 📁 Structure
```
mundial2030/
├── server.js              Serveur HTTP + routes API + SSE
├── .env.example           Configuration du modèle d'IA (à copier en .env)
├── server/
│   ├── agents.js          Orchestrateur, planification (IA ou locale), exécution, synthèse
│   ├── llm.js             Connecteur Claude / Gemini / OpenAI / Ollama
│   ├── tools.js           Outils métier : réservations, itinéraire, SOS, recherche, météo, stats
│   ├── db.js              Base JSON persistante + bus d'événements
│   └── data.js            Catalogue (matchs, transports, excursions, hébergements, fan zones)
├── data/db.json           Créé au premier lancement (vos données)
└── public/                index.html (vitrine) · dashboard.html · mobile.html · assets/
```

## ℹ️ Bon à savoir
- **Catalogue** : matchs, horaires et prix sont des données de démonstration modifiables dans `server/data.js` . Les billets de match ne sont **jamais vendus** ici : redirection vers `catalog.fifaTickets.url` (billetterie officielle FIFA).
- **Paiement sandbox** (`server/payments.js`) : simule Stripe/CMI sans prestataire. Seules les cartes de test sont acceptées : `4242 4242 4242 4242` (accepté), `5555 5555 5555 4444` (accepté), `4000 0000 0000 0002` (refusé), `4000 0000 0000 9995` (fonds insuffisants), `4000 0000 0000 0069` (expirée). Remboursement automatique à l'annulation. Pour la production, remplacez `charge()` / `refund()` par Stripe ou CMI : le reste ne change pas.
- **Données partenaires** (ONCF, Renfe, hôtels) : pas d'API publique ; à brancher via partenariat ou agrégateur derrière une couche « fournisseur ».
- **Carte** : le fond en relief Esri nécessite Internet ; hors-ligne, un fond vectoriel local s'affiche.
- **Géolocalisation et dictée vocale** : le navigateur demande l'autorisation, qui ne fonctionne que sur `localhost` ou en HTTPS.
- Pour repartir de zéro : menu avatar → *Réinitialiser les données*, ou supprimez `data/db.json`.

## Assistant Yalla et console d'administration

- **Une seule voix** : les clients ne voient que « Yalla » (réponse unique, cartes visuelles billet / trajet / hébergement, suggestions selon le moment : avant le match, jour du match, urgence). Les modules internes restent invisibles.
- Chaque réponse a 👍 / 👎 (stockés pour l'équipe) et « Parler à un conseiller » (demande de rappel).
- **Console équipe** : `http://localhost:3000/admin.html` — commissions, avis, demandes de conseiller, supervision technique et journal. Sans `ADMIN_KEY`, accessible uniquement depuis la machine locale ; en production, définissez `ADMIN_KEY` (envoyée dans l'en-tête `x-admin-key`).
- Modèle économique actif : commissions de réservation (`COMMISSION_RATE`, 8 % par défaut), visibles dans la console.

## Comptes, PWA, mode sombre, exports (étape 2)

- **Comptes facultatifs** : on peut utiliser l'application en invité (données de démonstration) ou créer un compte (`/account.html`) : inscription, connexion, mot de passe oublié. Mots de passe hachés (scrypt), session par cookie `HttpOnly`, limitation des tentatives. Chaque compte ne voit que ses réservations, son itinéraire, ses notifications et ses dossiers d'urgence.
- **Profil de préférences** : budget (€ / €€ / €€€) et centres d'intérêt, pris en compte par Yalla.
- **E-mails simulés** : sans prestataire d'e-mail, le lien de réinitialisation est affiché en mode test (jamais en `NODE_ENV=production`) et visible dans la console admin. Pour la production : brancher un service d'e-mail à la place de `sendMail()` (`server/auth.js`) et définir `PUBLIC_URL`.
- **PWA** : application installable (`manifest.webmanifest`, icônes) ; `sw.js` met l'interface en cache et garde le dernier itinéraire / réservations consultables **hors connexion** (bandeau « hors connexion » ; les actions qui exigent internet sont suspendues). Les données personnelles en cache sont vidées à la connexion / déconnexion.
- **Mode sombre** : automatique (réglage de l'appareil) ou choix Clair / Sombre dans le profil.
- **Exports** : itinéraire en PDF (`/api/itinerary.pdf`), agenda `.ics` complet (`/api/itinerary.ics`) ou par réservation (`/api/bookings/:id.ics`), avec rappel avant chaque départ.
- Les secrets (comptes, sessions) sont dans `data/private.json`, ignoré par Git.
