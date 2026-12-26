# Letterboxd Localized

> Letterboxd in your language — localized titles, synopsis, streaming availability & cast photos, powered by TMDB.

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox%20Add--ons-Install-FF7139?logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/en-US/firefox/addon/letterboxd-localized/)

**[→ Install on Chrome Web Store](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab)** · **[→ Install on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/letterboxd-localized/)**

![Marquee](screen/01-marquee-1400x560.png)

**Letterboxd Localized** transforms your Letterboxd experience if English isn't your first language.

Letterboxd is an incredible platform — but all titles, synopses and metadata are displayed in English by default. This extension connects to The Movie Database (TMDB) to automatically fetch localized data in your language and inject it directly into Letterboxd, without any extra clicks.

---

## 🌍 Core features — Localization

- **Localized titles everywhere** — Titles are localized on film pages, posters (on hover), reviews, diary, lists, search results and activity, so you always know what you're looking at in your own language.
- **Title display mode** — Choose how titles are shown: **Off**, **Both** (original and localized) or **Localized only**.
- **Localized synopsis** — The film's overview is replaced by the version in your language, with a toggle to switch back to the original English at any time.
- **59 content languages** — French, German, Spanish, Italian, Portuguese, Japanese, Korean, Arabic, Russian, Chinese, Turkish, Polish, and many more — pick any of them in the options. The extension's own interface is available in English, Russian and Brazilian Portuguese.

![Localized titles](screen/03-screenshot-localized-titles.png)

## ✨ Bonus features

- **Search suggestions** — While you type in Letterboxd's search box, matching films are listed by translated or original title. The typed text is sent to TMDB (directly or through the relay). Can be turned off in the popup; in Firefox it is off until you turn it on there and accept that the search text is sent.
- **Cast photo grid** — A visual grid of the top 10 cast members (photos + character names) is added above the cast list on each film page. Those actors are not repeated in the list below, which continues with the rest of the cast.
- **Streaming panel** — Know where to watch before you commit. Each film page shows where it is available to stream, rent or buy in your country (the region of the language you picked, e.g. `fr-FR` → FR), sourced from JustWatch via TMDB. The panel includes **Trailer** (in your language, when available on YouTube via TMDB) and **Subtitles** (OpenSubtitles, pre-filtered by language and IMDb ID) buttons.
- **Streaming badges** — One logo per service appears directly on posters in your watchlist and your own lists, so you can see at a glance what is available right now.
- **Streaming filter** — Filter your watchlist and lists by streaming service.

![Cast grid](screen/04-screenshot-cast-grid.png)
![Streaming availability](screen/07-screenshot-streaming.png)
![Translated titles on hover, streaming filter on lists](screen/05-screenshot-tooltips.png)
![Options panel](screen/06-screenshot-options.png)

---

## ⚙️ Setup

1. Install the extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/aecmklmcnonbjfahcgelmgimoagmfnab) or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/letterboxd-localized/).
2. That's it — no account or API key needed. Every feature can be switched on or off individually in the popup.

**Optional: your own TMDB key.** If you use the extension heavily (or if the built-in relay is ever unavailable), you can add your own free key: create an account on [TMDB](https://www.themoviedb.org/signup), go to **Settings → API**, request a Developer key, and paste the **API Key (v3 auth)** in the popup's *Setup* tab. Your key is used first; the built-in relay is only the backup.

> Requests go through a small relay (a Cloudflare Worker) that adds the extension's TMDB key and forwards only read-only movie lookups to TMDB. Results are cached locally in your browser. Nothing else is sent anywhere, and optional links (YouTube trailer, OpenSubtitles) only open when you click them.

---

## 🗄️ Local cache

Results are cached in your browser to keep things fast and limit requests:

| Data | Duration |
|------|----------|
| Titles & synopsis | 30 days |
| Streaming providers | 7 days |
| Cast credits | 30 days |
| Trailers | 7 days |

---

## 📄 License

MIT — see [LICENSE](LICENSE). This is an independent fan project, not affiliated with Letterboxd or TMDB.

This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
