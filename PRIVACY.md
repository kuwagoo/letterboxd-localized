# Privacy

Letterboxd Localized does not collect personal data, has no accounts, and has no trackers.

## What the extension does

- Looks up film data (titles, synopses, cast, streaming availability) on TMDB, either directly with your own API key or through a small relay (a Cloudflare Worker) that adds the extension's key.
- With search suggestions on (the default in Chrome and Edge, can be turned off in the popup; off in Firefox until you switch it on in the popup and accept the optional `searchTerms` data collection), the text typed in Letterboxd's search box is sent the same way to TMDB to list matching films. It is not stored by the relay with any identifier.
- Caches results locally in your browser (`chrome.storage.local`). Nothing else is stored, and nothing leaves your browser except the requests above.
- YouTube and OpenSubtitles links only open when you click them.

## Anonymous usage stats (optional, on by default in Chrome and Edge)

Once a day at most, the extension sends one small message to the same relay containing only:

- the display language you picked (for example `pt-BR`),
- the state of the extension's settings (title mode, which features are on, whether you use your own TMDB key),
- the extension version.

There is no identifier, no random install ID, no film, no URL, no browsing history. The relay only increments aggregate counters per day (for example "pt-BR: 12 installs today") and does not store the IP address or the message itself. The purpose is to understand which languages and options people actually use, to pick better defaults.

You can turn it off at any time in the popup, under **Support → Share anonymous usage stats**. In Firefox, this is declared as optional data collection (`technicalAndInteraction`) and nothing is sent unless you allow it in the add-on's settings.

The relay code is in [`proxy/worker.js`](proxy/worker.js).
