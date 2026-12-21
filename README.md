# Partie avec le prof

Échiquier jouable contre un adversaire de niveau réglable (≈800 à 1800), avec un prof qui commente chaque coup en français : pièces en prise, menaces, tactiques ratées, analyse de fin de partie et entraînement sur ses propres erreurs.

Application web installable (fonctionne hors ligne) : ouvrir la page, puis « Ajouter à l'écran d'accueil ».

- `chess.js` : règles du jeu, bibliothèque [chess.js](https://github.com/jhlywa/chess.js) 0.10.3 (licence BSD-2, © Jeff Hlywa).
- `engine.js` : moteur de recherche de l'adversaire.
- `coach.js` : le prof (analyse et explications).
- `app.js` : interface.
- `sw.js`, `manifest.webmanifest` : installation et mode hors ligne.
