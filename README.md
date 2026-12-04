# Letterboxd Localized

> Letterboxd in your language — localized titles, synopsis, streaming availability & cast photos, powered by TMDB.

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab)

**[→ Install on Chrome Web Store](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab?utm_source=item-share-cb)**

![Marquee](screen/01-marquee-1400x560.png)

**Letterboxd Localized** transforms your Letterboxd experience if English isn't your first language.

Letterboxd is an incredible platform — but all titles, synopses and metadata are displayed in English by default. This extension connects to The Movie Database (TMDB) to automatically fetch localized data in your language and inject it directly into Letterboxd, without any extra clicks.

---

## 🌍 Core features — Localization

- **Localized titles** — The localized title of each film appears on posters (on hover) and on film pages, so you always know what you're looking at in your own language.
- **Localized synopsis** — The film's overview is replaced by the version in your language, with a toggle to switch back to the original English at any time.
- **59 content languages** — French, German, Spanish, Italian, Portuguese, Japanese, Korean, Arabic, Russian, Chinese, Turkish, Polish, and many more — pick any of them in the options. The extension's own interface is translated into 47 languages.

![Localized titles](screen/03-screenshot-localized-titles.png)

## ✨ Bonus features

- **Cast photo grid** — A visual grid of the top 10 cast members (photos + character names) is added directly to each film page, so you can put faces to names instantly.
- **Streaming availability** — Know where to watch before you commit. The extension adds a panel showing where each film is available to stream, rent or buy in your country (Netflix, Prime Video, Disney+, Apple TV+, and more; the country is the region of the language you picked, e.g. `fr-FR` → FR), sourced from JustWatch via TMDB.
- **Localized trailer** — A direct link to the trailer in your language (when available on YouTube via TMDB).
- **Watchlist streaming icons** — Small streaming service badges appear directly on your watchlist posters, so you can see at a glance which films are available right now (also on your own watchlist as it loads more films).
- **Subtitles shortcut** — A direct link to OpenSubtitles is added to each film page, pre-filtered by language and IMDb ID.

![Cast grid](screen/04-screenshot-cast-grid.png)
![Streaming availability](screen/07-screenshot-streaming.png)
![Watchlist icons](screen/05-screenshot-watchlist.png)
![Options panel](screen/06-screenshot-options.png)

---

## ⚙️ Setup

1. Install the extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab?utm_source=item-share-cb)
2. That's it — no account or API key needed. Every feature can be switched on or off individually in the popup.

**Optional: your own TMDB key.** If you use the extension heavily (or if the shared relay is ever unavailable), you can add your own free key: create an account on [TMDB](https://www.themoviedb.org/signup), go to **Settings → API**, request a Developer key, and paste the **API Key (v3 auth)** in the popup's *Setup* tab. Your key is used first; the shared relay is only the backup.

> Requests go through a small relay ([`proxy/`](proxy/), a Cloudflare Worker) that adds the extension's TMDB key and forwards only read-only movie lookups to TMDB. Results are cached locally in your browser. Nothing else is sent anywhere, and optional links (YouTube trailer, OpenSubtitles) only open when you click them.

---

---

## 🛠️ Development

No build step, no dependencies: plain JavaScript (Manifest V3). To test locally, open `chrome://extensions`, enable Developer mode and use **Load unpacked** on this folder.


```
letterboxd-localized/
├── manifest.json       # MV3 manifest
├── background.js       # Service worker — TMDB API calls (own key first, relay as backup) & caching
├── content.js          # Content script — DOM injection
├── style.css           # Injected styles
├── options.html        # Extension popup
├── tmdb-logo.svg       # Official TMDB logo (attribution)
├── options.js          # Popup logic
├── proxy/              # Cloudflare Worker relaying TMDB (deployment guide inside)
└── _locales/           # Interface translations — 47 languages
```

### Paquets Chrome / Edge / Firefox

Le même code sert les trois navigateurs. Seul le `manifest.json` change pour Firefox (background en `scripts` au lieu de `service_worker`, plus `browser_specific_settings.gecko`). Un script sans dépendance génère les zips :

```
node scripts/build.js          # chrome + edge + firefox
node scripts/build.js firefox  # une seule cible
```

Résultat dans `dist/` (ignoré par git) : `letterboxd-localized-<cible>-<version>.zip`. Pour contrôler le paquet Firefox : dézipper dans un dossier puis `npx web-ext lint -s <dossier>`.

## 🚀 Publication Firefox / Edge (pas à pas)

Prérequis : `manifest.json` de `master` à la bonne version, puis `node scripts/build.js`.

### Firefox (addons.mozilla.org)
1. Créer un compte sur https://addons.mozilla.org/developers/ .
2. **Submit a New Add-on** → choisir **On this site** (listé publiquement).
3. Envoyer `dist/letterboxd-localized-firefox-<version>.zip`.
4. AMO demande le code source seulement si le code est généré/minifié : ici il n'y a pas de build, donc non.
5. Remplir la fiche (description, captures dans `screen/`, catégorie, licence MIT) puis soumettre. L'examen est en général rapide.
6. L'ID de l'add-on (`letterboxd-localized@kuwagoo.github.io`) est dans le manifest : ne jamais le changer après la première publication.
7. Mises à jour : **Upload New Version** avec le nouveau zip.

### Edge (Microsoft Edge Add-ons)
1. Compte gratuit sur https://partner.microsoft.com/dashboard/microsoftedge/ (Partner Center).
2. **Create new extension**, envoyer `dist/letterboxd-localized-edge-<version>.zip`.
3. Remplir fiche, catégorie, captures, lien de politique de confidentialité si demandé, puis **Publish**.
4. Mises à jour : **Update** sur l'extension avec le nouveau zip.

### Test en local
- Firefox : `about:debugging#/runtime/this-firefox` → **Charger un module complémentaire temporaire** → choisir le `manifest.json` du dossier dézippé (zip Firefox).
- Edge : `edge://extensions` → mode développeur → **Charger l'extension non empaquetée** (le dossier du dépôt convient).

### Cache TTL
| Data | Duration |
|------|----------|
| Titles & synopsis | 30 days |
| Streaming providers | 7 days |
| Cast credits | 30 days |
| Trailers | 7 days |

---

## 📄 License

MIT — This is an independent fan project, not affiliated with Letterboxd or TMDB.

This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
