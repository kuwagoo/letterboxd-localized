# Relais TMDB (Cloudflare Worker)

Ce Worker permet aux utilisateurs d'utiliser l'extension **sans créer leur propre clé TMDB**. L'extension appelle le Worker, qui ajoute la clé TMDB (stockée en secret Cloudflare, jamais dans l'extension) et relaie vers l'API TMDB v3.

- Routes relayées (lecture seule) : `movie/{id}`, `movie/{id}/credits`, `movie/{id}/watch/providers`, `movie/{id}/videos`, `find/{imdb_id}`, `search/movie`. Tout le reste → 404.
- Seuls les paramètres prévus passent (`language`, `query`, `year`, `external_source`) ; une `api_key` envoyée par un client est ignorée.
- Cache edge de 1 à 7 jours (les CGU TMDB autorisent 6 mois max).
- Limitation de débit par IP : 120 requêtes / 60 s, au-delà → 429 (l'extension bascule alors sur la clé perso si l'utilisateur en a une).
- Plan gratuit Cloudflare : 100 000 requêtes/jour. Les réponses servies depuis le cache comptent aussi, mais pas d'appel TMDB.

## Déploiement pas à pas

Prérequis : un compte Cloudflare gratuit, Node.js installé, et ta clé TMDB v3.

1. Ouvre un terminal dans ce dossier : `cd proxy`
2. Connecte-toi : `npx wrangler login` (ouvre le navigateur, accepte).
3. Enregistre la clé comme secret : `npx wrangler secret put TMDB_API_KEY` puis colle la clé quand c'est demandé. (Si Wrangler propose de créer le Worker, accepte.)
4. Déploie : `npx wrangler deploy`
5. Wrangler affiche l'URL, du type `https://letterboxd-localized-tmdb.<ton-compte>.workers.dev`. Note-la.
6. Teste : `curl "https://letterboxd-localized-tmdb.<ton-compte>.workers.dev/3/movie/603?language=fr-FR"` doit renvoyer le JSON de Matrix, et `curl ".../3/configuration"` doit renvoyer 404.
7. L'URL est déjà renseignée dans `PROXY_URL` (`background.js`) ; si tu redéploies sous un autre nom, mets-la à jour (sans `/` final), puis recharge l'extension et teste sur Letterboxd.

Si `npx wrangler deploy` se plaint du bloc `ratelimits` (ancienne version de Wrangler), mets à jour : `npm i -g wrangler@latest`. Le Worker fonctionne aussi sans ce bloc, mais sans limitation de débit.

## Surveillance

Tableau de bord Cloudflare → Workers → `letterboxd-localized-tmdb` → Metrics. Si on approche 100 000 requêtes/jour, le plan payant (5 $/mois) lève la limite.

## Si TMDB coupe la clé

Les utilisateurs ayant saisi leur clé perso (facultative, dans l'onglet Setup du popup) continuent de fonctionner : elle est utilisée en priorité, le relais ne sert que de repli.
