# Publier une nouvelle version (automatique)

Principe : tu mets à jour `manifest.json` sur master, tu crées un tag `vX.Y.Z`, GitHub fait le reste (vérifie la version, fabrique le zip, l'envoie au Chrome Web Store et le soumet à l'examen).

## Publier une version (une fois la config faite)

1. Dans `manifest.json` sur master, passe `version` à la nouvelle valeur (ex. `1.2.1`).
2. Crée le tag : `git tag v1.2.1 && git push origin v1.2.1`.
3. Onglet **Actions** du dépôt → « Publier sur les stores » : tout doit être vert.
4. Si le tag ne correspond pas à `manifest.json`, le workflow s'arrête avant d'envoyer quoi que ce soit.

Pour envoyer en brouillon sans soumettre : lance le workflow à la main (Actions → Run workflow) sans cocher « publier », ou crée la variable de dépôt `CWS_AUTO_PUBLISH` = `false`.

## Config unique : Chrome Web Store (une étape à la fois)

**Étape 1 : projet Google Cloud.** Va sur https://console.cloud.google.com, crée un projet (ex. « letterboxd-localized-publish »).

**Étape 2 : activer l'API.** Menu « API et services » → « Bibliothèque » → cherche **Chrome Web Store API** → Activer.

**Étape 3 : écran de consentement.** « API et services » → « Écran de consentement OAuth » → type **Externe** → nom d'appli au choix, ton e-mail partout. À la fin, clique **Publier l'application** (statut « En production »). Important : en mode « Test », le refresh token expire au bout de 7 jours.

**Étape 4 : identifiants OAuth.** « Identifiants » → Créer des identifiants → **ID client OAuth** → type **Application de bureau**. Note l'**ID client** et le **code secret du client**.

**Étape 5 : obtenir le refresh token.**
1. Ouvre cette URL dans ton navigateur (remplace `TON_CLIENT_ID`), avec le compte développeur du Chrome Web Store :
   `https://accounts.google.com/o/oauth2/auth?response_type=code&scope=https://www.googleapis.com/auth/chromewebstore&client_id=TON_CLIENT_ID&redirect_uri=http://localhost`
2. Accepte. La page finale « localhost » ne chargera pas, c'est normal : copie dans la barre d'adresse la valeur après `code=` (jusqu'au `&scope` exclu).
3. Dans un terminal (le code ne vaut que quelques minutes) :
   `curl -s https://oauth2.googleapis.com/token -d client_id=TON_CLIENT_ID -d client_secret=TON_SECRET -d code=LE_CODE -d grant_type=authorization_code -d redirect_uri=http://localhost`
4. Dans la réponse, copie la valeur de `refresh_token`.

**Étape 6 : ajouter les secrets GitHub.** Dépôt → Settings → Secrets and variables → Actions → New repository secret, trois fois :
- `CWS_CLIENT_ID` = l'ID client
- `CWS_CLIENT_SECRET` = le code secret
- `CWS_REFRESH_TOKEN` = le refresh token

**Étape 7 : test.** Actions → « Publier sur les stores » → Run workflow, version = celle de `manifest.json`, **sans** cocher « publier ». Le job `chrome` doit être vert : le zip est dans ton brouillon du store.

Le compte développeur doit être celui qui possède l'extension (id `aecmklmcnonbjfahcgelmgimoagmfnab`). Ne partage jamais ces trois valeurs ailleurs que dans les secrets GitHub.

## Plus tard : Edge (désactivé par défaut)

1. Partner Center → Microsoft Edge → Publish API : active l'API, crée une clé. Note l'**ID client** et la **clé API**.
2. L'ID produit est dans l'URL de la fiche de l'extension dans Partner Center.
3. Secrets GitHub : `EDGE_PRODUCT_ID`, `EDGE_CLIENT_ID`, `EDGE_API_KEY`.
4. Variable de dépôt (Settings → Variables) : `ENABLE_EDGE` = `true`.

## Plus tard : Firefox (désactivé par défaut)

1. Crée un compte sur addons.mozilla.org, puis https://addons.mozilla.org/developers/addon/api/key/ → génère des identifiants.
2. Secrets GitHub : `AMO_JWT_ISSUER` (clé JWT) et `AMO_JWT_SECRET`.
3. Variable de dépôt : `ENABLE_FIREFOX` = `true`.
4. Prérequis : le manifest doit être compatible Firefox (id `browser_specific_settings.gecko`). Le job est à ajuster quand la version Firefox existera.
