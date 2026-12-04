const storageGet = keys => new Promise(resolve => chrome.storage.local.get(keys, resolve));

// Relais TMDB (Cloudflare Worker, voir proxy/README.md). Laisser vide tant que le Worker n'est pas déployé :
// l'extension n'utilise alors que la clé TMDB perso de l'utilisateur.
const PROXY_URL = 'https://letterboxd-localized-tmdb.lbxd-localized.workers.dev';
const TMDB_URL = 'https://api.themoviedb.org';

// Appel TMDB v3 : clé perso en priorité si elle existe, sinon (ou si elle échoue) le relais.
// Une 404 est une vraie réponse (film inconnu) : pas de repli.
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

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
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
    if (request.action === "fetchTrailer") {
        handleFetchTrailer(request.tmdbId, request.language)
            .then(sendResponse)
            .catch(error => sendResponse({ error: error.message }));
        return true;
    }
});

async function handleFetchLocalizedData(slug, imdbId = null, tmdbId = null, forceUpdate = false) {
    try {
        const { language = 'fr-FR' } = await storageGet(['language']);
        const cacheKey = `${language}_cache_v4_${slug}`;

        const { [cacheKey]: cachedData } = await storageGet([cacheKey]);
        if (cachedData && !forceUpdate && !isExpired(cachedData, TTL.title)) return cachedData;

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
                title: foundMovie.title || foundMovie.name,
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
