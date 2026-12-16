// TMDB relay for Letterboxd Localized.
// The TMDB key lives only in the Cloudflare secret TMDB_API_KEY: it is never shipped in the extension.
// Only the read-only routes used by the extension are relayed.

const ROUTES = [
    { re: /^\/3\/movie\/\d+$/,                  params: ['language'],                                ttl: 86400 * 3 },
    { re: /^\/3\/movie\/\d+\/credits$/,         params: [],                                          ttl: 86400 * 7 },
    { re: /^\/3\/movie\/\d+\/watch\/providers$/, params: [],                                         ttl: 86400 },
    { re: /^\/3\/movie\/\d+\/videos$/,          params: ['language'],                                ttl: 86400 * 3 },
    { re: /^\/3\/find\/tt\d+$/,                 params: ['external_source', 'language'],            ttl: 86400 * 7 },
    { re: /^\/3\/search\/movie$/,               params: ['query', 'language', 'year'],               ttl: 86400 * 3 },
];

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
};

const json = (status, body, extra = {}) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...CORS, ...extra },
    });

export default {
    async fetch(request, env, ctx) {
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
        const url = new URL(request.url);
        if (url.pathname === '/stats') {
            if (request.method === 'POST') return recordStats(request, env);
            if (request.method === 'GET') return readStats(request, url, env);
        }
        if (request.method !== 'GET') return json(405, { error: 'Method not allowed' });

        const route = ROUTES.find(r => r.re.test(url.pathname));
        if (!route) return json(404, { error: 'Not found' });

        // Clean request: only the expected parameters pass, sorted for a stable cache key. An api_key from the client is never forwarded.
        const clean = new URLSearchParams();
        for (const name of [...route.params].sort()) {
            const value = url.searchParams.get(name);
            if (value !== null && value.length <= 200) clean.set(name, value);
        }
        if (url.pathname === '/3/search/movie' && !clean.get('query')) return json(400, { error: 'Missing query' });

        // Edge cache first: a cached response costs neither rate-limit budget nor a TMDB call.
        const cacheKey = new Request(`${url.origin}${url.pathname}?${clean}`, { method: 'GET' });
        const cache = caches.default;
        const cached = await cache.match(cacheKey);
        if (cached) return withCors(cached);

        // Per-IP rate limit (optional binding: see wrangler.toml).
        if (env.RATE_LIMITER) {
            const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
            const { success } = await env.RATE_LIMITER.limit({ key: ip });
            if (!success) return json(429, { error: 'Too many requests' }, { 'Retry-After': '60' });
        }

        if (!env.TMDB_API_KEY) return json(500, { error: 'Proxy not configured' });

        const upstream = new URL(`https://api.themoviedb.org${url.pathname}`);
        upstream.search = clean.toString();
        upstream.searchParams.set('api_key', env.TMDB_API_KEY);

        let response;
        try {
            response = await fetch(upstream);
        } catch {
            return json(502, { error: 'TMDB unreachable' });
        }

        const body = await response.text();
        const out = new Response(body, {
            status: response.status,
            headers: {
                'Content-Type': 'application/json',
                // Only successes and 404s (unknown film) are cached; a 429/5xx from TMDB must not be kept.
                'Cache-Control': response.ok || response.status === 404 ? `public, max-age=${route.ttl}` : 'no-store',
            },
        });
        if (response.ok || response.status === 404) ctx.waitUntil(cache.put(cacheKey, out.clone()));
        return withCors(out);
    },
};

function withCors(response) {
    const r = new Response(response.body, response);
    for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v);
    return r;
}

// --- Anonymous usage stats -------------------------------------------------------------------
// POST /stats: the extension sends its language, settings and version once a day. Only aggregate counters are kept
// (one KV entry per day); the IP address and the request itself are never stored. Values are checked against an
// allowlist, so the counters cannot be flooded with arbitrary keys.
// GET /stats?days=30: totals per counter, protected by the STATS_TOKEN secret (Authorization: Bearer <token>).
const TOGGLES = ['enableSynopsis', 'enableCastPhotos', 'enableStreaming', 'hideLetterboxdStreaming', 'enableSubtitles', 'enableTrailer', 'enableWatchlistStreaming', 'ownKey'];
const TITLE_MODES = ['off', 'both', 'localized'];

async function recordStats(request, env) {
    if (!env.STATS) return json(503, { error: 'Stats not configured' });
    if (env.RATE_LIMITER) {
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const { success } = await env.RATE_LIMITER.limit({ key: ip });
        if (!success) return json(429, { error: 'Too many requests' }, { 'Retry-After': '60' });
    }
    let data;
    try { data = JSON.parse((await request.text()).slice(0, 2000)); } catch { return json(400, { error: 'Bad JSON' }); }

    const s = data && data.settings;
    const language = data && data.language;
    const version = data && data.version;
    if (!s || typeof s !== 'object' || !/^[a-z]{2,3}(-[A-Za-z]{2})?$/.test(language) && language !== 'unknown' || !/^\d+(\.\d+){1,3}$/.test(version) || !TITLE_MODES.includes(s.titleMode)) {
        return json(400, { error: 'Invalid payload' });
    }
    const keys = ['pings', `language:${language}`, `version:${version}`, `titleMode:${s.titleMode}`];
    for (const k of TOGGLES) if (typeof s[k] === 'boolean') keys.push(`${k}:${s[k]}`);

    const day = new Date().toISOString().slice(0, 10);
    const kvKey = `stats:${day}`;
    // Read-modify-write is not atomic: a rare lost increment is acceptable for aggregate statistics.
    const counters = JSON.parse((await env.STATS.get(kvKey)) || '{}');
    for (const k of keys) counters[k] = (counters[k] || 0) + 1;
    await env.STATS.put(kvKey, JSON.stringify(counters), { expirationTtl: 86400 * 400 });
    return json(200, { ok: true });
}

async function readStats(request, url, env) {
    if (!env.STATS || !env.STATS_TOKEN) return json(503, { error: 'Stats not configured' });
    if (request.headers.get('Authorization') !== `Bearer ${env.STATS_TOKEN}`) return json(401, { error: 'Unauthorized' });
    const days = Math.min(Math.max(parseInt(url.searchParams.get('days'), 10) || 30, 1), 365);
    const total = {};
    for (let i = 0; i < days; i++) {
        const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        const counters = JSON.parse((await env.STATS.get(`stats:${day}`)) || '{}');
        for (const [k, v] of Object.entries(counters)) total[k] = (total[k] || 0) + v;
    }
    return json(200, { days, totals: Object.fromEntries(Object.entries(total).sort()) }, { 'Cache-Control': 'no-store' });
}
