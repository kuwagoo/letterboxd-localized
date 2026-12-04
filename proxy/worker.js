// Relais TMDB pour Letterboxd Localized.
// La clé TMDB vit uniquement dans le secret Cloudflare TMDB_API_KEY : elle n'est jamais dans l'extension.
// Seules les routes lecture seule utilisées par l'extension sont relayées.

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
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
        if (request.method !== 'GET') return json(405, { error: 'Method not allowed' });

        const url = new URL(request.url);
        const route = ROUTES.find(r => r.re.test(url.pathname));
        if (!route) return json(404, { error: 'Not found' });

        // Requête propre : seuls les paramètres prévus passent, triés pour un cache stable. Jamais d'api_key venant du client.
        const clean = new URLSearchParams();
        for (const name of [...route.params].sort()) {
            const value = url.searchParams.get(name);
            if (value !== null && value.length <= 200) clean.set(name, value);
        }
        if (url.pathname === '/3/search/movie' && !clean.get('query')) return json(400, { error: 'Missing query' });

        // Cache edge d'abord : une réponse en cache ne coûte ni limite de débit ni appel TMDB.
        const cacheKey = new Request(`${url.origin}${url.pathname}?${clean}`, { method: 'GET' });
        const cache = caches.default;
        const cached = await cache.match(cacheKey);
        if (cached) return withCors(cached);

        // Limitation de débit par IP (binding optionnel : voir wrangler.toml).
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
                // On ne met en cache que les succès et les 404 (film inconnu) ; une 429/5xx de TMDB ne doit pas être gardée.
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
