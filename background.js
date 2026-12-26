const storageGet = keys => new Promise(resolve => chrome.storage.local.get(keys, resolve));

// TMDB relay (Cloudflare Worker). Leave empty if no Worker is deployed:
// the extension then only uses the user's own TMDB key.
const PROXY_URL = 'https://letterboxd-localized-tmdb.lbxd-localized.workers.dev';
// Anonymous usage stats: at most one ping a day, only the language, the settings and the version (no ID, no film, no URL).
// The user can turn it off in the Support tab. The relay only increments aggregate counters.
const STATS_TOGGLES = ['enableSynopsis', 'enableCastPhotos', 'enableStreaming', 'hideLetterboxdStreaming', 'enableSubtitles', 'enableTrailer', 'enableWatchlistStreaming'];
const STATS_DEFAULTS = { enableSynopsis: true, enableCastPhotos: true, enableStreaming: true, hideLetterboxdStreaming: false, enableSubtitles: true, enableTrailer: true, enableWatchlistStreaming: true };

async function sendUsageStats() {
    try {
        if (!PROXY_URL) return;
        // Firefox: data collection is optional and granted by the user in the add-on settings; no grant, no ping.
        if (typeof browser !== 'undefined' && browser.runtime && browser.runtime.getBrowserInfo) {
            const granted = await browser.permissions.contains({ data_collection: ['technicalAndInteraction'] });
            if (!granted) return;
        }
        const s = await storageGet(['shareStats', 'statsLastSent', 'language', 'titleMode', 'enableTitle', 'tmdbApiKey', ...STATS_TOGGLES]);
        if (s.shareStats === false) return;
        // On a fresh install the first ping can run before onInstalled has stored the browser language: wait a moment and read it again.
        if (!s.language) {
            await new Promise(r => setTimeout(r, 2000));
            s.language = (await storageGet(['language'])).language;
        }
        const today = new Date().toISOString().slice(0, 10);
        if (s.statsLastSent === today) return;
        const settings = {};
        for (const k of STATS_TOGGLES) settings[k] = s[k] !== undefined ? !!s[k] : STATS_DEFAULTS[k];
        settings.titleMode = s.titleMode || (s.enableTitle === false ? 'off' : 'both');
        settings.ownKey = !!s.tmdbApiKey;
        const res = await fetch(`${PROXY_URL}/stats`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ version: chrome.runtime.getManifest().version, language: s.language || 'unknown', settings }),
        });
        if (res.ok) await chrome.storage.local.set({ statsLastSent: today });
    } catch (e) { /* stats are best effort */ }
}
sendUsageStats();
chrome.runtime.onStartup.addListener(sendUsageStats);

const TMDB_URL = 'https://api.themoviedb.org';

// TMDB v3 call: the user's own key first if set, otherwise (or if it fails) the relay.
// A 404 is a genuine answer (unknown film): no fallback.
async function tmdbFetch(path, params = {}) {
    const { tmdbApiKey } = await storageGet(['tmdbApiKey']);
    const attempts = [];
    if (tmdbApiKey) attempts.push('key');
    if (PROXY_URL) attempts.push('proxy');
    if (!attempts.length) throw new Error('No API key');

    let lastError;
    for (const mode of attempts) {
        try {
            const url = mode === 'key'
                ? `${TMDB_URL}${path}?${new URLSearchParams({ api_key: tmdbApiKey, ...params })}`
                : `${PROXY_URL}${path}?${new URLSearchParams(params)}`;
            const response = await fetch(url);
            if (response.ok) return await response.json();
            lastError = new Error(`HTTP Error: ${response.status}`);
            if (response.status === 404) throw lastError;
        } catch (error) {
            lastError = error;
            if (error.message === 'HTTP Error: 404') break;
        }
    }
    throw lastError;
}

const TTL = {
    title:   30 * 24 * 60 * 60 * 1000,
    watch:    7 * 24 * 60 * 60 * 1000,
    cast:    30 * 24 * 60 * 60 * 1000,
    trailer:  7 * 24 * 60 * 60 * 1000,
};

const isExpired = (cached, ttl) => !cached?.cachedAt || (Date.now() - cached.cachedAt) > ttl;

// Display languages offered in options.html (scripts/check.js keeps the two lists in sync).
const SUPPORTED_LANGUAGES = [
    'ar-AE', 'be-BY', 'bg-BG', 'bn-BD', 'bs-BA', 'ca-ES', 'cs-CZ', 'cy-GB', 'da-DK', 'de-DE',
    'el-GR', 'en-US', 'eo-EO', 'es-ES', 'es-MX', 'et-EE', 'eu-ES', 'fa-IR', 'fi-FI', 'fr-FR',
    'gl-ES', 'he-IL', 'hi-IN', 'hr-HR', 'hu-HU', 'id-ID', 'it-IT', 'ja-JP', 'ka-GE', 'kk-KZ',
    'ko-KR', 'lt-LT', 'lv-LV', 'mk-MK', 'ml-IN', 'ms-MY', 'nb-NO', 'nl-NL', 'pl-PL', 'pt-BR',
    'pt-PT', 'ro-RO', 'ru-RU', 'sk-SK', 'sl-SI', 'sq-AL', 'sr-RS', 'sv-SE', 'ta-IN', 'te-IN',
    'th-TH', 'tl-PH', 'tr-TR', 'uk-UA', 'ur-PK', 'vi-VN', 'zh-CN', 'zh-TW', 'zu-ZA',
];

// Aliases for browser locale codes that differ from the TMDB-style codes used above.
const LANGUAGE_ALIASES = { no: 'nb', nn: 'nb', iw: 'he', fil: 'tl', 'zh-hans': 'zh-CN', 'zh-hant': 'zh-TW', 'zh-hk': 'zh-TW', 'zh-mo': 'zh-TW', 'zh-sg': 'zh-CN' };

// Map a browser locale (e.g. "en-GB", "pt", "zh-Hant") to one of the supported display languages.
// Exact match first, then the first supported language with the same base language, then en-US.
function pickLanguage(browserLocale) {
    const raw = String(browserLocale || '').replace('_', '-').toLowerCase();
    const mapped = (LANGUAGE_ALIASES[raw] || raw).toLowerCase();
    const exact = SUPPORTED_LANGUAGES.find(c => c.toLowerCase() === mapped.toLowerCase());
    if (exact) return exact;
    const base = LANGUAGE_ALIASES[mapped.split('-')[0]] || mapped.split('-')[0];
    return SUPPORTED_LANGUAGES.find(c => c.toLowerCase().startsWith(base + '-')) || 'en-US';
}

// On a fresh install, preselect the language of the browser. The user can change it in the popup.
// On update, only users with no stored language get it; the others keep what they have.
chrome.runtime.onInstalled.addListener(async details => {
    // The old "localized title" on/off toggle became a 3-way mode: on -> both titles, off -> off.
    const old = await storageGet(['enableTitle', 'titleMode']);
    if (old.titleMode === undefined && old.enableTitle !== undefined) {
        await chrome.storage.local.set({ titleMode: old.enableTitle ? 'both' : 'off' });
    }
    if (old.enableTitle !== undefined) await chrome.storage.local.remove('enableTitle');

    // Install, or update of a version that never stored a language (installed before the browser-language preselection): detect it the same way.
    if (details.reason !== 'install' && details.reason !== 'update') return;
    const { language } = await storageGet(['language']);
    if (!language) chrome.storage.local.set({ language: pickLanguage(chrome.i18n.getUILanguage()) });
});

// Interface languages that follow the extension's display language (the rest follows the browser language).
// Portuguese (Portugal) reuses the Brazilian Portuguese texts.
function uiLocaleFor(language) {
    const [lang, region] = String(language || '').split('-');
    if (lang === 'ru') return 'ru';
    if (lang === 'pt') return region === 'PT' ? 'pt_PT' : (region === 'BR' ? 'pt_BR' : null);
    return null;
}

async function handleGetUiMessages(language) {
    const locale = uiLocaleFor(language);
    if (!locale) return null;
    const res = await fetch(chrome.runtime.getURL(`_locales/${locale}/messages.json`));
    return res.ok ? res.json() : null;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "getUiMessages") {
        handleGetUiMessages(request.language).then(sendResponse).catch(() => sendResponse(null));
        return true;
    }
    if (request.action === "fetchFrenchTitle") {
        handleFetchLocalizedData(request.slug, request.imdbId, request.tmdbId, request.forceUpdate)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "fetchCastCredits") {
        handleFetchCastCredits(request.tmdbId)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "fetchWatchProviders") {
        handleFetchWatchProviders(request.tmdbId)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "fetchPoster") {
        handleFetchPoster(request.tmdbId)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "searchFilms") {
        handleSearchFilms(request.query)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "searchEnglishTitles") {
        handleEnglishTitles(request.query)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
    if (request.action === "fetchTrailer") {
        handleFetchTrailer(request.tmdbId, request.language)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
});

// Exact TMDB id of a film from its Letterboxd page (the title search below can pick a lookalike, e.g. a series or a stage show).
// Kept in storage so each film costs one page fetch.
async function resolveTmdbId(slug) {
    if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return null;
    const key = `tmdbid_v1_${slug}`;
    const { [key]: cached } = await storageGet([key]);
    if (cached) return cached;
    try {
        const res = await fetch(`https://letterboxd.com/film/${slug}/`, { credentials: 'omit' });
        if (!res.ok) return null;
        // No TMDB movie link on the page (series, unlisted entry): remember it rather than guess with a title search.
        const id = (await res.text()).match(/themoviedb\.org\/movie\/(\d+)/)?.[1] || 'none';
        await new Promise(resolve => chrome.storage.local.set({ [key]: id }, resolve));
        return id;
    } catch (e) {
        return null;
    }
}

async function handleFetchLocalizedData(slug, imdbId = null, tmdbId = null, forceUpdate = false) {
    try {
        const { language = 'fr-FR' } = await storageGet(['language']);
        const cacheKey = `${language}_cache_v7_${slug}`;

        const { [cacheKey]: cachedData } = await storageGet([cacheKey]);
        if (cachedData && !forceUpdate && !isExpired(cachedData, TTL.title)) return cachedData;

        if (!tmdbId && !imdbId) {
            tmdbId = await resolveTmdbId(slug);
            if (tmdbId === 'none') return { title: null };
        }

        const slugParts = slug ? slug.split('-') : [];
        let queryYear = null;
        if (slugParts.length > 1 && /^\d{4}$/.test(slugParts[slugParts.length - 1])) {
            queryYear = slugParts.pop();
        }
        const queryTitle = slugParts.join(' ');

        let path, params;
        let method = 'SEARCH';

        if (tmdbId) {
            method = 'GET';
            path = `/3/movie/${tmdbId}`;
            params = { language };
        } else if (imdbId) {
            method = 'FIND';
            path = `/3/find/${imdbId}`;
            params = { external_source: 'imdb_id', language };
        } else {
            if (!slug) throw new Error("Empty slug");
            path = '/3/search/movie';
            params = { query: queryTitle, language };
            if (queryYear) params.year = queryYear;
        }

        const json = await tmdbFetch(path, params);

        let foundMovie = null;
        if (method === 'GET') {
            foundMovie = json;
        } else if (method === 'FIND') {
            foundMovie = json.movie_results?.[0] ?? null;
        } else if (json.results?.length > 0) {
            if (queryYear) {
                const targetYear = parseInt(queryYear);
                foundMovie = json.results.find(m => {
                    if (!m.release_date) return false;
                    return Math.abs(parseInt(m.release_date.split('-')[0]) - targetYear) <= 1;
                });
            }
            if (!foundMovie) foundMovie = json.results[0];
        }

        if (foundMovie) {
            const resultData = {
                tmdbId: foundMovie.id,
                // TMDB falls back to the film's original title when it has no translation: showing that as a
                // "localized" title would be wrong (e.g. a Russian title for a film we browse in French).
                title: (foundMovie.title === foundMovie.original_title && foundMovie.original_language
                        && foundMovie.original_language !== language.split('-')[0])
                    ? null
                    : (foundMovie.title || foundMovie.name),
                overview: foundMovie.overview || "",
                lang: language,
                cachedAt: Date.now()
            };
            await new Promise(resolve => chrome.storage.local.set({ [cacheKey]: resultData }, resolve));
            return resultData;
        }

        return { title: null };

    } catch (error) {
        return { error: error.message };
    }
}

async function handleFetchWatchProviders(tmdbId) {
    if (!tmdbId) return { error: 'No TMDB ID' };

    const cacheKey = `watch_v1_${tmdbId}`;
    const { [cacheKey]: cached } = await storageGet([cacheKey]);
    if (cached && !isExpired(cached, TTL.watch)) return cached;

    const json = await tmdbFetch(`/3/movie/${tmdbId}/watch/providers`);
    const result = { results: json.results || {}, cachedAt: Date.now() };
    await new Promise(resolve => chrome.storage.local.set({ [cacheKey]: result }, resolve));
    return result;
}

// Poster path only (used by the watchlist streaming filter for films loaded from other pages).
async function handleFetchPoster(tmdbId) {
    if (!tmdbId) return { error: 'No TMDB ID' };

    const cacheKey = `poster_v1_${tmdbId}`;
    const { [cacheKey]: cached } = await storageGet([cacheKey]);
    if (cached && !isExpired(cached, TTL.title)) return cached;

    const json = await tmdbFetch(`/3/movie/${tmdbId}`);
    const result = { posterPath: json.poster_path || null, cachedAt: Date.now() };
    await new Promise(resolve => chrome.storage.local.set({ [cacheKey]: result }, resolve));
    return result;
}

async function handleFetchCastCredits(tmdbId) {
    if (!tmdbId) return { error: 'No TMDB ID' };

    const cacheKey = `credits_v1_${tmdbId}`;
    const { [cacheKey]: cached } = await storageGet([cacheKey]);
    if (cached && !isExpired(cached, TTL.cast)) return cached;

    const json = await tmdbFetch(`/3/movie/${tmdbId}/credits`);
    const cast = (json.cast || []).slice(0, 10).map(a => ({
        name: a.name,
        character: a.character,
        profile_path: a.profile_path || null
    }));

    const result = { cast, cachedAt: Date.now() };
    await new Promise(resolve => chrome.storage.local.set({ [cacheKey]: result }, resolve));
    return result;
}

async function handleFetchTrailer(tmdbId, language) {
    if (!tmdbId) return { error: 'No TMDB ID' };

    const lang = language || 'fr-FR';
    const cacheKey = `trailer_v1_${tmdbId}_${lang}`;
    const { [cacheKey]: cached } = await storageGet([cacheKey]);
    if (cached && !isExpired(cached, TTL.trailer)) return cached;

    const json = await tmdbFetch(`/3/movie/${tmdbId}/videos`, { language: lang });
    const trailer = (json.results || []).find(v => v.type === 'Trailer' && v.site === 'YouTube');

    const result = { key: trailer?.key || null, name: trailer?.name || null, cachedAt: Date.now() };
    await new Promise(resolve => chrome.storage.local.set({ [cacheKey]: result }, resolve));
    return result;
}

// Search-bar suggestions: TMDB matches the query against the original, translated and alternative titles of a film,
// whatever the language of the query. Results are kept in memory only (the relay caches them as well).
const searchCache = new Map();

// Firefox: sending the typed text is optional data collection. Nothing is sent until the user grants it, which the
// popup asks for when search suggestions are switched on.
async function searchAllowed() {
    if (typeof browser === 'undefined' || !browser.runtime?.getBrowserInfo) return true;
    return browser.permissions.contains({ data_collection: ['searchTerms'] });
}
async function handleSearchFilms(query) {
    const text = String(query || '').trim().slice(0, 100);
    if (!text || !(await searchAllowed())) return { results: [] };
    const { language = 'fr-FR' } = await storageGet(['language']);
    const key = `${language}|${text.toLowerCase()}`;
    if (searchCache.has(key)) return searchCache.get(key);

    const json = await tmdbFetch('/3/search/movie', { query: text, language });
    const results = (json.results || []).slice(0, 20).map(m => ({
        id: m.id,
        title: m.title || m.original_title,
        originalTitle: m.original_title,
        originalLanguage: m.original_language,
        year: (m.release_date || '').slice(0, 4),
        posterPath: m.poster_path || null,
        popularity: m.popularity || 0,
    }));
    const result = { results };
    if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
    searchCache.set(key, result);
    return result;
}

// English titles (the ones Letterboxd displays) for the same search, asked only when a suggestion needs one.
async function handleEnglishTitles(query) {
    const text = String(query || '').trim().slice(0, 100);
    if (!text || !(await searchAllowed())) return { titles: {} };
    const key = `en|${text.toLowerCase()}`;
    if (searchCache.has(key)) return searchCache.get(key);

    const json = await tmdbFetch('/3/search/movie', { query: text, language: 'en-US' });
    const result = { titles: Object.fromEntries((json.results || []).map(m => [m.id, m.title])) };
    if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
    searchCache.set(key, result);
    return result;
}
