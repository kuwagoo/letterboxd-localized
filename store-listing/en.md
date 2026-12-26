# English (en) — default listing

Source of truth for the English store text. Keep it in sync with the features on `master`.

## Name
Letterboxd Localized

## Short summary (Chrome, ≤132 characters)
Letterboxd in your language: localized titles and synopses, where to watch, cast photos. Powered by TMDB.

## Summary (Firefox, ≤250 characters)
Letterboxd in your language: localized titles and synopses right on the page, cast photos, where to watch (streaming, rent, buy), trailers and subtitles. Data from TMDB.

## Full description
Letterboxd Localized shows Letterboxd in your own language.

Letterboxd is a great platform, but titles, synopses and other details are displayed in English. This extension fetches localized data from The Movie Database (TMDB) and adds it directly to the pages, with no extra clicks.

🌍 LOCALIZATION
• Localized titles everywhere: film pages, posters (on hover), reviews, diary, lists, search results and activity.
• Title display mode: Off, Both (original and localized) or Localized only.
• Search suggestions: type a title in your language or the original one in Letterboxd's search box and pick the film from the list.
• Localized synopsis, with a toggle to switch back to the original English at any time.
• 59 content languages: French, German, Spanish, Italian, Portuguese, Japanese, Korean, Arabic, Russian, Chinese, Turkish, Polish and many more.
• The extension's own interface is available in English, Russian and Brazilian Portuguese.

✨ BONUS FEATURES
• Cast photo grid: photos and character names for the top 10 cast members, right on the film page.
• Where to watch: see where each film is available to stream, rent or buy in your country (JustWatch data via TMDB), with a Trailer button in your language (when available) and a Subtitles button (OpenSubtitles).
• Streaming badges: one logo per service on the posters of your watchlist and your own lists.
• Streaming filter: filter your watchlist and your lists by streaming service.

⚙️ SETUP
Install it and you're done: no account or API key needed. Every feature can be switched on or off in the popup. Optionally, you can use your own free TMDB API key.

🔒 PRIVACY
Requests for read-only movie lookups go through a small relay (a Cloudflare Worker) that adds the extension's TMDB key. Results are cached locally in your browser. With search suggestions on (on by default, off in Firefox until you switch it on; can be changed in the popup), the text typed in the search box is sent to TMDB the same way. No personal data is collected. Once a day the extension can send anonymous usage stats (your chosen language, your settings and the extension version, with no identifier, IP address or browsing data stored) to help choose better defaults; you can turn it off in the Support tab. YouTube and OpenSubtitles links only open when you click them.

Open source (MIT): https://github.com/kuwagoo/letterboxd-localized

An independent fan project, not affiliated with Letterboxd or TMDB. This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
