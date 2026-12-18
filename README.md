# MUNDIAL 2030 & TERROIR
Assistant touristique multi-agents pour préparer un séjour au Maroc, en Espagne et au Portugal.

## Démarrage
- Node.js 18 ou plus
- `npm install`
- `npm start` puis ouvrir http://localhost:3000

La persistance utilise SQLite (`data/mundial.sqlite`). Au premier démarrage après migration, un ancien `data/db.json` est importé s'il existe. Le fichier JSON n'est plus la base active.

## Fonctionnement et limites des réservations
- Les comptes restent facultatifs : la navigation et le chat fonctionnent en mode visiteur. La création de compte et la synchronisation multi-appareils sont des évolutions à connecter.
- Les réservations de transport, d'hébergement et d'activités dans cette version sont des **simulations de parcours**. Elles ne bloquent aucun stock chez un fournisseur.
- Le paiement de test est local : `POST /api/payments/simulate` avec `{ "bookingId": "...", "outcome": "success|failed|cancelled" }`. Aucun prestataire n'est appelé et aucun argent n'est débité.
- Les billets de matchs ne sont jamais vendus ou réservés par l'application. La billetterie est exclusivement celle de la FIFA : https://www.fifa.com/fr/tickets
- Les horaires, prix et disponibilités ONCF/Renfe/hôtels doivent être vérifiés auprès du fournisseur. ONCF : https://www.oncf-voyages.ma/resultats-disponibilites. Les entrées du catalogue ne constituent pas un inventaire en temps réel.
- Les connexions fournisseurs réelles et paiements réels nécessitent des API/contrats, clés et validations partenaires.

## Architecture
```
server.js             API HTTP, SSE et routes
server/db.js          SQLite + migration initiale depuis data/db.json
server/data.js        Catalogue éditorial
server/tools.js       Recherche, simulations de réservation, itinéraire, SOS
server/agents.js      Orchestrateur et agents spécialisés
server/llm.js         Connecteurs de modèles IA
public/               Interfaces web, dashboard et mobile
data/mundial.sqlite   Base SQLite créée au premier lancement
```

## Vérification
`npm run check` vérifie la syntaxe des principaux modules Node.js.
