const norm = s => s.trim().replace(/\s+/g, ' ').toLowerCase();

const LANG3 = {
    ar:'ara', be:'bel', bg:'bul', bn:'ben', bs:'bos', ca:'cat', cs:'cze', cy:'wel',
    da:'dan', de:'ger', el:'ell', en:'eng', eo:'epo', es:'spa', et:'est', eu:'baq',
    fa:'per', fi:'fin', fr:'fre', gl:'glg', he:'heb', hi:'hin', hr:'hrv', hu:'hun',
    id:'ind', it:'ita', ja:'jpn', ka:'geo', kk:'kaz', ko:'kor', lt:'lit', lv:'lav',
    mk:'mac', ml:'mal', ms:'may', nb:'nor', nl:'nld', pl:'pol', pt:'por', ro:'rum',
    ru:'rus', sk:'slo', sl:'slv', sq:'alb', sr:'srp', sv:'swe', ta:'tam', te:'tel',
    th:'tha', tl:'tgl', tr:'tur', uk:'ukr', ur:'urd', vi:'vie', zh:'chi', zu:'zul',
};

const settings = {
    titleMode: 'both',   // 'off' | 'both' (original + localized) | 'localized' (localized only)
    enableSynopsis: true,
    enableCastPhotos: true,
    enableStreaming: true,
    hideLetterboxdStreaming: false,
    enableSubtitles: true,
    enableTrailer: true,
    enableWatchlistStreaming: true,
    enableSearch: true,
    language: 'fr-FR',
};

// Async helper for sendMessage
const sendMsg = msg => new Promise(resolve => {
    try {
        chrome.runtime.sendMessage(msg, response => {
            if (chrome.runtime.lastError) { resolve(null); return; }
            resolve(response);
        });
    } catch (e) {
        resolve(null);
    }
});

// Interface strings: when the display language is Russian or Brazilian Portuguese, use that language's messages
// (loaded by the background script); otherwise chrome.i18n picks the browser language, falling back to English.
let uiMessages = null;
function i18n(key, subs) {
    const list = subs === undefined ? [] : [].concat(subs).map(String);
    const entry = uiMessages && uiMessages[key];
    if (!entry) return chrome.i18n.getMessage(key, list);
    return entry.message.replace(/\$(\d)/g, (m, i) => list[i - 1] ?? '');
}

chrome.storage.local.get([...Object.keys(settings), 'enableTitle'], result => {
    Object.keys(settings).forEach(k => { if (result[k] !== undefined) settings[k] = result[k]; });
    // Settings saved before the 3-way title mode existed: the old on/off toggle maps to off / both.
    if (result.titleMode === undefined && result.enableTitle === false) settings.titleMode = 'off';
    sendMsg({ action: 'getUiMessages', language: settings.language }).then(messages => {
        uiMessages = messages;
        // Trigger watchlist streaming icons once settings are loaded
        processWatchlistPage();
    });
});

// onChanged keeps settings up to date when other contexts modify storage
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
        if (key in settings) settings[key] = newValue;
    }
});

// Direct message from the popup → applied live immediately
chrome.runtime.onMessage.addListener((request) => {
    if (request.action !== 'applyLiveSetting') return;
    applyLiveSetting(request.key, request.value);
});

function applyLiveSetting(key, value) {
    settings[key] = value;

    const show = (selector, visible) =>
        document.querySelectorAll(selector).forEach(el => { el.style.display = visible ? '' : 'none'; });

    switch (key) {
        case 'titleMode':
            applyTitleModeToHeadings(); break;
        case 'enableCastPhotos':
            show('.loc-cast-grid', value);
            // Chips of actors already shown as photos are only hidden while the grid is visible
            document.querySelectorAll('.cast-list.loc-cast-merged').forEach(el => el.classList.toggle('loc-cast-merged-on', !!value));
            break;
        case 'enableStreaming':
            show('.loc-watch-body', value); break;
        case 'hideLetterboxdStreaming': {
            const wd = document.querySelector('section.watch-panel #watch');
            if (wd) wd.style.display = value ? 'none' : ''; break;
        }
        case 'enableTrailer':
            show('.loc-watch-trailer', value); break;
        case 'enableSubtitles':
            show('.loc-subtitles-btn', value); break;
        case 'enableWatchlistStreaming':
            show('.loc-watchlist-badge', value); break;
    }
}


// ── Title display mode ────────────────────────────────────────────────────────
// 'off': nothing is injected. 'both': original title + localized title. 'localized': localized title only.

// Trailing " (2020)" of a tooltip like "Original (2020)", kept when the localized title replaces the original.
const yearSuffix = text => (String(text).match(/\s*\(\d{4}\)\s*$/) || [''])[0];

// Headings (film page, reviews) remember both versions so the mode can change live, without a reload.
const titleHeadings = []; // { target, original, localized, sub }

function setHeadingMode({ target, original, localized, sub }) {
    const mode = settings.titleMode;
    const text = mode === 'localized' ? localized : original;
    // Only the title text is swapped, any other element inside the heading is left alone.
    const node = target.children.length
        ? [...target.childNodes].find(n => n.nodeType === 3 && n.textContent.trim())
        : target;
    // Keep the surrounding whitespace (e.g. between an activity verb and the title).
    if (node) node.textContent = (node.textContent.match(/^\s*/)[0]) + text + (node.textContent.match(/\s*$/)[0]);
    if (sub) sub.style.display = mode === 'both' ? '' : 'none';
}

function applyTitleModeToHeadings() {
    titleHeadings.forEach(h => { if (h.target.isConnected) setHeadingMode(h); });
}

// Element that holds the title text itself, whatever the wrapping.
const titleTextTarget = el => el.querySelector('.name') || el;

// ── Letterboxd selectors (centralized, with fallbacks) ────────────────────
// If Letterboxd changes its HTML, a clear warning appears in the console
// (once per selector): filter on "[Letterboxd Localized]".

const SEL = {
    headline:     ['.headline-1.primaryname', 'h1.headline-1 .name', 'h1.headline-1', '.production-masthead h1'],
    originalName: ['.originalname', '.originalname-text'],
    imdbLink:     ['a[data-track-action="IMDb"]', 'a[href*="imdb.com/title/tt"]'],
    tmdbLink:     ['a[data-track-action="TMDb"]', 'a[href*="themoviedb.org/movie/"]'],
    synopsis:     ['.review.body-text.-prose.-hero.prettify', '.review.body-text.-hero', '.production-synopsis .body-text', '[class*="synopsis"] .body-text'],
    castList:     ['.cast-list', '#tab-cast .cast-list', '[class*="cast-list"]'],
    watchPanel:   ['section.watch-panel', '.watch-panel', '[class*="watch-panel"]'],
    reviewHeader: ['.inline-production-masthead .primaryname a', '.inline-production-masthead .name a', '.production-masthead .name a'],
    // Film titles written as text in lists, diary rows, activity, search results... (the film page headline is handled separately)
    textTitle:    ['.primaryname a[href*="/film/"]', '.film-title-wrapper a[href*="/film/"]', '.activity-summary a.target[href*="/film/"]'],
    watchlistItem:['.griditem [data-item-slug]', '.poster-grid [data-item-slug]', '.poster-list [data-item-slug]', 'li.griditem [data-film-slug]'],
};

const warned = new Set();
function warnOnce(key, msg) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(`[Letterboxd Localized] ${msg} — Letterboxd may have changed its HTML.`);
}

// Returns the first element found among the SEL[name] alternatives.
// `expected` = true if the element MUST exist on this page (otherwise no warning).
function q(name, { root = document, expected = false, extra = '' } = {}) {
    for (const sel of SEL[name]) {
        const el = root.querySelector(sel + extra);
        if (el) return el;
    }
    if (expected) warnOnce(name, `selector "${name}" not found (tried: ${SEL[name].join(' | ')})`);
    return null;
}
function qAll(name, { root = document, expected = false } = {}) {
    for (const sel of SEL[name]) {
        const els = root.querySelectorAll(sel);
        if (els.length) return [...els];
    }
    if (expected) warnOnce(name, `selector "${name}" not found (tried: ${SEL[name].join(' | ')})`);
    return [];
}

// ── Posters ───────────────────────────────────────────────────────────────────

function processFilms() {
    const posters = document.querySelectorAll('.poster:not(.processed-fr), .poster-container:not(.processed-fr), .film-poster:not(.processed-fr)');

    posters.forEach(poster => {
        poster.classList.add('processed-fr');

        let slug = poster.getAttribute('data-film-slug');
        if (!slug) {
            const filmDiv = poster.querySelector('div[data-film-slug]');
            if (filmDiv) slug = filmDiv.getAttribute('data-film-slug');
        }
        if (!slug) {
            const link = poster.tagName === 'A' ? poster : poster.querySelector('a.frame, a[href*="/film/"]');
            if (link) {
                const href = link.getAttribute('href');
                if (href && href.includes('/film/')) {
                    const parts = href.split('/film/');
                    if (parts.length > 1) slug = parts[1].replace(/\//g, '');
                }
            }
        }

        if (slug && settings.titleMode !== 'off') {
            chrome.runtime.sendMessage({ action: "fetchFrenchTitle", slug }, (response) => {
                if (chrome.runtime.lastError) return;
                if (response && response.title) addTitleToPoster(poster, response.title, response.lang);
            });
        }
    });

    processHeadline();
    processReviewHeader();
    processReviewPagePanel();
    processTextTitles();
}

// Escape TMDB-provided text before it goes into an HTML string (the site's tooltip reads data-original-title as HTML).
function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Some pages (director filmographies) render the tooltip with the site's own tooltip widget, built from data we
// cannot change after the fact. For those, remember which localized title is hovered and append it to the bubble.
let hoveredLocalizedTitle = '';
let hoveredFrame = null;

// Makes the site's bubble show exactly the hovered film's localized title: replaces a stale line left over from a
// previously hovered film (the bubble element is reused) and adds the line when it is missing.
function completeTooltipBubble() {
    const inner = document.querySelector('.twipsy-inner');
    if (!inner) return;
    if (settings.titleMode === 'localized') {
        // Localized only: the bubble shows the localized title (and the year, if any) instead of the original.
        if (!hoveredLocalizedTitle || inner.textContent.includes(hoveredLocalizedTitle)) return;
        inner.textContent = hoveredLocalizedTitle + yearSuffix(inner.textContent);
        return;
    }
    const lines = inner.querySelectorAll('.fr-tooltip-sourcetext');
    let found = false;
    lines.forEach((line) => {
        if (hoveredLocalizedTitle && line.textContent === hoveredLocalizedTitle && !found) found = true;
        else line.remove();
    });
    if (found || !hoveredLocalizedTitle) return;
    if (inner.textContent.includes(hoveredLocalizedTitle)) {
        // Some pages build the bubble from the link's title attribute, which makes "original + translation" run on
        // one line. If the bubble is exactly that, rebuild it on two lines.
        const text = inner.textContent;
        const idx = text.lastIndexOf(hoveredLocalizedTitle);
        const original = text.slice(0, idx).trim();
        if (original && text.slice(idx + hoveredLocalizedTitle.length).trim() === '' && inner.children.length === 0) {
            inner.textContent = original;
        } else {
            return;
        }
    }
    const sub = document.createElement('span');
    sub.className = 'fr-tooltip-sourcetext';
    sub.style.cssText = 'display:block; font-size:0.9em; font-style:italic; opacity:0.8;';
    sub.textContent = hoveredLocalizedTitle;
    inner.appendChild(sub);
}

document.addEventListener('mouseover', (e) => {
    const box = e.target.closest && e.target.closest('.film-poster, .poster');
    const frame = box && (box.matches('a.frame') ? box : box.querySelector('a.frame'));
    if (frame === hoveredFrame) return;
    hoveredFrame = frame || null;
    hoveredLocalizedTitle = (frame && frame.getAttribute('data-fr-localized-title')) || '';
    completeTooltipBubble();
    // Hovered before its title was fetched: fetch it now so the first hover is not missed.
    const href = frame && frame.getAttribute('href');
    if (frame && !hoveredLocalizedTitle && settings.titleMode !== 'off' && href && href.includes('/film/')) {
        const slug = href.split('/film/')[1].replace(/\//g, '');
        chrome.runtime.sendMessage({ action: "fetchFrenchTitle", slug }, (response) => {
            if (chrome.runtime.lastError || !response || !response.title) return;
            frame.setAttribute('data-fr-localized-title', response.title);
            if (hoveredFrame === frame) {
                hoveredLocalizedTitle = response.title;
                completeTooltipBubble();
            }
        });
    }
});
new MutationObserver(() => completeTooltipBubble())
    .observe(document.body, { childList: true, subtree: true, characterData: true });

function addTitleToPoster(posterElement, localizedTitle) {
    const frame = posterElement.tagName === 'A' ? posterElement : posterElement.querySelector('a.frame, a.film-poster, a[href*="/film/"]');
    if (frame) {
        frame.setAttribute('data-fr-localized-title', localizedTitle);
        // On some pages (e.g. director filmographies) the link has no title attribute: the site draws its own bubble,
        // which the hover handler above completes. Setting a title there would also show the browser's native tooltip.
        const originalTitle = frame.getAttribute('data-original-title') || frame.getAttribute('title') || "";
        if (originalTitle && settings.titleMode === 'localized') {
            const replaced = localizedTitle + yearSuffix(originalTitle);
            frame.setAttribute('data-original-title', escapeHtml(replaced));
            frame.setAttribute('title', replaced);
        } else if (originalTitle && !originalTitle.includes(localizedTitle)) {
            frame.setAttribute('data-original-title', `${originalTitle} <br/><span class="fr-tooltip-sourcetext" style="font-size:0.9em; font-style:italic; opacity:0.8; letter-spacing: 0.3px;">${escapeHtml(localizedTitle)}</span>`);
            frame.setAttribute('title', `${originalTitle} \n ${localizedTitle}`);
        } else if (!originalTitle && !posterElement.closest('[data-component-class="LazyPoster"]')) {
            frame.setAttribute('data-original-title', localizedTitle);
            frame.setAttribute('title', localizedTitle);
        }
        const frameTitleSpan = frame.querySelector('.frame-title');
        if (frameTitleSpan && settings.titleMode === 'localized') {
            frameTitleSpan.textContent = localizedTitle;
        } else if (frameTitleSpan && !frameTitleSpan.textContent.includes(localizedTitle)) {
            const originalText = frameTitleSpan.textContent;
            const italic = document.createElement('i');
            italic.className = 'fr-tooltip-sourcetext';
            italic.textContent = localizedTitle;
            frameTitleSpan.replaceChildren(originalText + ' ', document.createElement('br'), italic);
        }
    } else {
        posterElement.setAttribute('title', localizedTitle);
    }
}

// ── Film page headline ────────────────────────────────────────────────────────

function processHeadline() {
    // Only the film page itself (/film/slug/); review pages (/user/film/slug/) are handled by processReviewHeader.
    if (!/^\/film\//.test(window.location.pathname)) return;
    const headline = q('headline', { expected: true });
    if (!headline || headline.classList.contains('processed-fr')) return;

    headline.classList.add('processed-fr');
    const path = window.location.pathname;
    if (!path.includes('/film/')) return;

    const slug = path.split('/film/')[1].split('/')[0];

    const imdbLink = q('imdbLink', { expected: true });
    const tmdbLink = q('tmdbLink', { expected: true });
    let imdbId = null, tmdbId = null;

    if (imdbLink) {
        const match = imdbLink.getAttribute('href').match(/\/title\/(tt\d+)/);
        if (match) imdbId = match[1];
    }
    if (tmdbLink) {
        const match = tmdbLink.getAttribute('href').match(/\/movie\/(\d+)/);
        if (match) tmdbId = match[1];
    }

    watchForPanel(tmdbId, imdbId);

    chrome.runtime.sendMessage({ action: "fetchFrenchTitle", slug, imdbId, tmdbId, forceUpdate: true }, (response) => {
        if (chrome.runtime.lastError || !response) return;

        if (settings.titleMode !== 'off' && response.title) {
            const localizedNorm = norm(response.title);
            const alreadyShown = norm(headline.innerText) === localizedNorm;
            const originalNameEl = q('originalName');
            const sameAsOriginal = originalNameEl && norm(originalNameEl.innerText) === localizedNorm;
            if (!alreadyShown && !sameAsOriginal) {
                const sub = document.createElement('div');
                sub.className = 'fr-headline-subtitle';
                sub.innerText = response.title;
                headline.parentNode.appendChild(sub);
                const target = titleTextTarget(headline);
                target.setAttribute('data-fr-original-title', target.textContent);
                const entry = { target, original: target.textContent, localized: response.title, sub };
                titleHeadings.push(entry);
                setHeadingMode(entry);
            }
        }

        if (settings.enableSynopsis && response.overview) {
            injectFrenchSynopsis(response.overview, response.lang);
        }

        if (settings.enableCastPhotos && tmdbId) processCastList(tmdbId);
    });
}

// ── Synopsis ──────────────────────────────────────────────────────────────────

function injectFrenchSynopsis(overview, langCode = 'en-US') {
    if (!overview) return;

    const langShort = langCode.split('-')[0].toUpperCase();
    const reviewContainer = q('synopsis', { expected: true });
    if (!reviewContainer) return;

    const truncateDiv = reviewContainer.querySelector('.truncate');
    const targetContainer = truncateDiv || reviewContainer;
    if (targetContainer.querySelector('.fr-synopsis-toggle')) return;

    const existingP = targetContainer.querySelector('p');
    const buildTranslated = () => {
        const badge = document.createElement('span');
        badge.style.cssText = 'display:inline-block; margin-left:5px; font-size:0.85em; color:#678; font-style:italic; opacity:0.8;';
        badge.title = i18n('autoTranslated');
        badge.textContent = `(${langShort})`;
        return [document.createTextNode(overview + ' '), badge];
    };
    const originalNodes = existingP ? Array.from(existingP.childNodes).map(n => n.cloneNode(true)) : [];
    let showingTranslated = true;

    // Letterboxd's "condense" plugin clones the synopsis into a visible, truncated
    // `.condensed` block (ending with a "…more" control) while the full text lives in
    // a hidden `.condenseable` block. Keep that visible copy translated too.
    const condensedState = new WeakMap();
    const syncCondensed = () => {
        const root = reviewContainer.closest('.review') || reviewContainer;
        root.querySelectorAll('.truncate.condensed p').forEach(p => {
            let st = condensedState.get(p);
            if (!st) {
                const control = p.querySelector('.condense_control');
                const keep = control || null; // keep the real node: the plugin's click handler is bound to it
                const origLen = (p.textContent || '').replace(control ? control.textContent : '', '').length;
                st = { nodes: Array.from(p.childNodes), keep, origLen };
                condensedState.set(p, st);
            }
            if (!showingTranslated) {
                p.replaceChildren(...st.nodes);
                return;
            }
            let text = overview;
            if (st.origLen && text.length > st.origLen) {
                text = text.slice(0, st.origLen).replace(/\s+\S*$/, '').replace(/[\s,.;:!?]+$/, '') + '\u2026 ';
            }
            const nodes = [document.createTextNode(text)];
            if (st.keep) nodes.push(st.keep);
            p.replaceChildren(...nodes);
        });
    };
    // The condensed copy may be created after we run: watch for it (once it exists, stop).
    const host = reviewContainer.closest('.review') || reviewContainer;
    if (!host.querySelector('.truncate.condensed')) {
        const obs = new MutationObserver(() => {
            if (host.querySelector('.truncate.condensed p')) { obs.disconnect(); syncCondensed(); }
        });
        obs.observe(host, { childList: true, subtree: true });
        setTimeout(() => obs.disconnect(), 10000);
    }

    if (existingP) {
        existingP.replaceChildren(...buildTranslated());
        const toggleLink = document.createElement('a');
        toggleLink.className = 'fr-synopsis-toggle';
        toggleLink.href = '#';
        toggleLink.style.cssText = 'display:block; margin-top:8px; font-size:0.75em; color:#678; text-decoration:none; opacity:0.6; cursor:pointer;';
        toggleLink.innerText = i18n('synopsisShowOriginal');
        toggleLink.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (showingTranslated) {
                existingP.replaceChildren(...originalNodes.map(n => n.cloneNode(true)));
                showingTranslated = false;
                toggleLink.innerText = i18n('synopsisShowTranslated', langShort);
                syncCondensed();
            } else {
                existingP.replaceChildren(...buildTranslated());
                showingTranslated = true;
                toggleLink.innerText = i18n('synopsisShowOriginal');
                syncCondensed();
            }
        });
        existingP.parentNode.insertBefore(toggleLink, existingP.nextSibling);
        syncCondensed();
    } else {
        const p = document.createElement('p');
        p.replaceChildren(...buildTranslated());
        targetContainer.appendChild(p);
    }
}

// ── Cast photos ───────────────────────────────────────────────────────────────

function processCastList(tmdbId) {
    const castList = q('castList', { expected: true });
    if (!castList || castList.querySelector('.loc-cast-grid')) return;

    chrome.runtime.sendMessage({ action: 'fetchCastCredits', tmdbId }, (response) => {
        if (chrome.runtime.lastError || !response || !response.cast) return;

        const castMap = new Map(response.cast.map(a => [norm(a.name), a]));
        const links = [...castList.querySelectorAll('a.text-slug[href*="/actor/"], a[href*="/actor/"]')].slice(0, 20);
        if (!links.length) warnOnce('castLinks', 'no actor link found in the cast list');
        const matched = [];

        for (const link of links) {
            if (matched.length >= 10) break;
            const actor = castMap.get(norm(link.textContent));
            if (actor) matched.push({ actor, href: link.href, link });
        }

        if (!matched.length) return;

        const grid = document.createElement('div');
        grid.className = 'loc-cast-grid';

        matched.forEach(({ actor, href, link }) => {
            link.classList.add('loc-cast-dup');
            const card = document.createElement('a');
            card.className = 'loc-cast-card';
            card.href = href;

            if (actor.profile_path) {
                const img = document.createElement('img');
                img.className = 'loc-cast-photo';
                img.src = `https://image.tmdb.org/t/p/w185${actor.profile_path}`;
                img.alt = actor.name;
                img.loading = 'lazy';
                card.appendChild(img);
            } else {
                const ph = document.createElement('div');
                ph.className = 'loc-cast-placeholder';
                ph.textContent = actor.name.split(' ').map(w => w[0]).slice(0, 2).join('');
                card.appendChild(ph);
            }

            const name = document.createElement('span');
            name.className = 'loc-cast-name';
            name.textContent = actor.name;
            card.appendChild(name);

            if (actor.character) {
                const char = document.createElement('span');
                char.className = 'loc-cast-character';
                char.textContent = actor.character;
                card.appendChild(char);
            }

            grid.appendChild(card);
        });

        // Photos go first, above the Letterboxd chips
        castList.prepend(grid);
        // Photos replace the matching chips; the remaining Letterboxd cast follows below
        castList.classList.add('loc-cast-merged', 'loc-cast-merged-on');
    });
}

// ── Streaming + Subtitles panel ───────────────────────────────────────────────

// Inline icons (simple generic shapes: play button, closed-captions badge, chevron)
const ICON_YOUTUBE = '<svg class="loc-watch-icon loc-icon-yt" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#f00"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>';
const ICON_SUBTITLES = '<svg class="loc-watch-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3.5" fill="none" stroke="#00e054" stroke-width="2"/><path d="M10.2 10.2a2.2 2.2 0 1 0 0 3.6M16.6 10.2a2.2 2.2 0 1 0 0 3.6" fill="none" stroke="#00e054" stroke-width="2" stroke-linecap="round"/></svg>';
// Builds an SVG element from one of the constant icon strings above (no innerHTML)
function svgFromString(svg) {
    // The HTML parser gives the <svg> its proper namespace (the strings have no xmlns)
    const doc = new DOMParser().parseFromString(svg, 'text/html');
    return document.importNode(doc.body.firstElementChild, true);
}

// Fills a button with: icon, label and optionally a chevron
function fillActionButton(el, iconSvg, label, withChevron) {
    const span = document.createElement('span');
    span.textContent = label;
    el.replaceChildren(svgFromString(iconSvg), span);
    if (withChevron) el.appendChild(svgFromString(ICON_CHEVRON));
}

const ICON_CHEVRON = '<svg class="loc-watch-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function watchForPanel(tmdbId, imdbId) {
    if (document.querySelector('.loc-watch-panel')) return;

    const tryBuild = () => {
        const watchPanel = q('watchPanel');
        if (!watchPanel) return false;
        buildLocWatchPanel(tmdbId, imdbId, watchPanel);
        return true;
    };

    if (!tryBuild()) {
        const obs = new MutationObserver(() => { if (tryBuild()) obs.disconnect(); });
        obs.observe(document.body, { childList: true, subtree: true });
        // The panel is sometimes legitimately absent (film with no offers): just a notice after 10 s
        setTimeout(() => {
            if (!document.querySelector('.loc-watch-panel') && !q('watchPanel')) {
                warnOnce('watchPanel', '"watch-panel" not found after 10 s (streaming/subtitles not shown)');
            }
        }, 10000);
    }
}

function buildLocWatchPanel(tmdbId, imdbId, watchPanel) {
    if (document.querySelector('.loc-watch-panel')) return;

    if (settings.hideLetterboxdStreaming) {
        const hideWatch = () => {
            const wd = watchPanel.querySelector('#watch');
            if (wd) { wd.style.display = 'none'; return true; }
            return false;
        };
        if (!hideWatch()) {
            const obs = new MutationObserver(() => { if (hideWatch()) obs.disconnect(); });
            obs.observe(watchPanel, { childList: true, subtree: true });
        }
    }

    if (!settings.enableStreaming && !settings.enableSubtitles) return;

    const country = settings.language.split('-')[1] || 'FR';
    const section = document.createElement('section');
    section.className = 'loc-watch-panel';
    // Review pages have a much narrower side column than the film page: use the compact layout there.
    if (/^\/[^/]+\/film\//.test(location.pathname)) section.classList.add('-compact');
    const actions = document.createElement('div');
    actions.className = 'loc-watch-actions';

    if (settings.enableStreaming && tmdbId) {
        chrome.runtime.sendMessage({ action: 'fetchWatchProviders', tmdbId }, (response) => {
            // Only claim "not available" when TMDB really answered (not on a network/API error)
            if (!chrome.runtime.lastError && response?.results) {
                const cd = response.results[country] || {};
                const streaming = cd.flatrate || [];
                const vodMap = new Map();
                (cd.rent || []).forEach(p => vodMap.set(p.provider_id, { ...p }));
                (cd.buy  || []).forEach(p => {
                    if (!vodMap.has(p.provider_id)) vodMap.set(p.provider_id, { ...p });
                });
                const vod = [...vodMap.values()];

                const header = document.createElement('div');
                header.className = 'loc-watch-header';
                const h3 = document.createElement('h3');
                h3.className = 'loc-watch-title';
                const countrySpan = document.createElement('span');
                countrySpan.className = 'loc-watch-country';
                countrySpan.textContent = country;
                h3.append(i18n('watchStreaming') + ' ', countrySpan);
                header.appendChild(h3);
                section.appendChild(header);

                const body = document.createElement('div');
                body.className = 'loc-watch-body';
                if (streaming.length) body.appendChild(buildProviderGroup(streaming, i18n('watchStream'), cd.link));
                if (vod.length)       body.appendChild(buildProviderGroup(vod, i18n('watchRentBuy'), cd.link));
                if (!streaming.length && !vod.length) {
                    const empty = document.createElement('p');
                    empty.className = 'loc-watch-empty';
                    empty.textContent = i18n('watchNotAvailable', country);
                    body.appendChild(empty);
                }
                section.appendChild(body);
            }

            if (settings.enableTrailer) {
                chrome.runtime.sendMessage({ action: 'fetchTrailer', tmdbId, language: settings.language }, (res) => {
                    // An API error shows nothing; only a real "no trailer" answer shows the disabled state
                    if (chrome.runtime.lastError || !res || res.error) return;
                    let el;
                    if (res.key) {
                        el = document.createElement('a');
                        el.href = `https://www.youtube.com/watch?v=${res.key}`;
                        el.target = '_blank';
                        el.rel = 'noopener noreferrer';
                        el.title = res.name || i18n('trailerDefault');
                        fillActionButton(el, ICON_YOUTUBE, i18n('trailerWatch'), true);
                    } else {
                        el = document.createElement('span');
                        el.className = 'is-disabled';
                        fillActionButton(el, ICON_YOUTUBE, i18n('trailerNone'), false);
                    }
                    el.classList.add('loc-watch-action', 'loc-watch-trailer');
                    actions.prepend(el);
                });
            }
            if (settings.enableSubtitles) actions.appendChild(buildSubtitlesButton(imdbId));
            if (section.children.length || actions.children.length || settings.enableTrailer) {
                section.appendChild(actions);
                watchPanel.after(section);
            }
        });
    } else {
        if (settings.enableSubtitles) {
            actions.appendChild(buildSubtitlesButton(imdbId));
            section.appendChild(actions);
            watchPanel.after(section);
        }
    }
}

function buildProviderGroup(providers, label, jwLink) {
    const group = document.createElement('div');
    group.className = 'loc-watch-group';

    const typeLabel = document.createElement('span');
    typeLabel.className = 'loc-watch-type';
    typeLabel.textContent = label;
    group.appendChild(typeLabel);

    const list = document.createElement('div');
    list.className = 'loc-watch-list';

    mergeProviderVariants(providers).forEach(provider => {
        const a = document.createElement('a');
        a.className = 'loc-watch-service tooltip';
        a.href = jwLink || 'https://www.justwatch.com';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        // The site's tooltip reads this attribute as HTML.
        a.setAttribute('data-original-title', escapeHtml(provider.label));

        if (provider.logo_path) {
            const img = document.createElement('img');
            img.src = `https://image.tmdb.org/t/p/w45${provider.logo_path}`;
            img.alt = provider.provider_name;
            img.className = 'loc-watch-logo';
            img.loading = 'lazy';
            a.appendChild(img);
        } else {
            const span = document.createElement('span');
            span.className = 'loc-watch-service-name';
            span.textContent = provider.provider_name;
            a.appendChild(span);
        }

        list.appendChild(a);
    });

    group.appendChild(list);
    return group;
}

function buildSubtitlesButton(imdbId) {
    const lang2 = settings.language.split('-')[0].toLowerCase();
    const lang3 = LANG3[lang2] || lang2;

    let url;
    if (imdbId) {
        url = `https://www.opensubtitles.org/${lang2}/search/imdbid-${imdbId}/sublanguageid-${lang3}`;
    } else {
        const headingEl = q('headline') || q('reviewHeader');
        const title = (headingEl && titleTextTarget(headingEl).getAttribute('data-fr-original-title') || headingEl?.innerText || '').trim();
        url = `https://www.opensubtitles.org/${lang2}/search/moviename-${title.replace(/\s+/g, '+')}/sublanguageid-${lang3}`;
    }

    const btn = document.createElement('a');
    btn.className = 'loc-watch-action loc-subtitles-btn';
    btn.href = url;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';
    fillActionButton(btn, ICON_SUBTITLES, i18n('subtitlesFind'), true);
    btn.title = i18n('subtitlesTitle');
    return btn;
}

function processReviewHeader() {
    const header = q('reviewHeader');
    if (!header || header.classList.contains('processed-fr')) return;

    // Outside a masthead (diary rows, lists...) the generic text-title pass takes over.
    if (!header.closest('.inline-production-masthead')) return;
    header.classList.add('processed-fr');
    const href = header.getAttribute('href');
    if (!href?.includes('/film/')) return;

    const parts = href.split('/film/');
    if (parts.length < 2) return;

    const slug = parts[1].replace(/\//g, '');
    chrome.runtime.sendMessage({ action: "fetchFrenchTitle", slug }, (response) => {
        if (!response?.title || settings.titleMode === 'off') return;
        const masthead = header.closest('.inline-production-masthead');
        if (masthead && masthead.nextElementSibling?.className !== 'review-fr-subtitle') {
            if (header.innerText.trim() !== response.title) {
                const sub = document.createElement('div');
                sub.className = 'review-fr-subtitle';
                sub.innerText = response.title;
                masthead.parentNode.insertBefore(sub, masthead.nextSibling);
                const entry = { target: header, original: header.innerText.trim(), localized: response.title, sub };
                titleHeadings.push(entry);
                setHeadingMode(entry);
            }
        }
    });
}

// Review pages (/user/film/slug/) show Letterboxd's own "Where to watch" panel: add ours next to it.
// These pages carry no TMDB/IMDb link, so the ids come from the film page itself (same origin).
async function processReviewPagePanel() {
    const m = location.pathname.match(/^\/[^/]+\/film\/([^/]+)\//);
    if (!m || document.querySelector('.loc-watch-panel') || document.body.dataset.frReviewPanel) return;
    document.body.dataset.frReviewPanel = '1';
    let tmdbId = null, imdbId = null;
    try {
        const html = await (await fetch(`/film/${m[1]}/`, { credentials: 'same-origin' })).text();
        tmdbId = html.match(/themoviedb\.org\/movie\/(\d+)/)?.[1] || null;
        imdbId = html.match(/imdb\.com\/title\/(tt\d+)/)?.[1] || null;
    } catch (e) { /* fall back to the title lookup below */ }
    if (!tmdbId) tmdbId = (await sendMsg({ action: 'fetchFrenchTitle', slug: m[1] }))?.tmdbId || null;
    if (!tmdbId && !imdbId) return;
    watchForPanel(tmdbId, imdbId);
}

// Generic pass: any film title written as text (lists, diary, activity, search results...) gets its localized title.
function processTextTitles() {
    if (settings.titleMode === 'off') return;
    for (const sel of SEL.textTitle) {
        document.querySelectorAll(sel + ':not(.processed-fr)').forEach(link => {
            link.classList.add('processed-fr');
            if (link.closest('.fr-headline-subtitle, .review-fr-subtitle')) return;
            const href = link.getAttribute('href') || '';
            const slug = (href.split('/film/')[1] || '').split('/')[0];
            // Activity links hold a verb in a child span ("watched"): only the title's own text node counts.
            const titleNode = link.children.length ? [...link.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()) : link;
            const original = (titleNode ? titleNode.textContent : '').trim();
            if (!slug || !original) return;
            chrome.runtime.sendMessage({ action: "fetchFrenchTitle", slug }, (response) => {
                if (chrome.runtime.lastError || !response?.title || !link.isConnected) return;
                if (norm(response.title) === norm(original) || settings.titleMode === 'off') return;
                const sub = document.createElement('span');
                sub.className = 'fr-text-subtitle';
                sub.textContent = response.title;
                link.after(sub);
                const entry = { target: link, original, localized: response.title, sub };
                titleHeadings.push(entry);
                setHeadingMode(entry);
            });
        });
    }
}

// ── Watchlist streaming icons ─────────────────────────────────────────────────

function isOwnWatchlist() {
    // Letterboxd no longer sets "my-own-page"; "my-watchlist" only exists on one's own watchlist.
    return document.body.classList.contains('my-watchlist');
}

// A list page (/user/list/slug/) belonging to the logged-in user:
// Letterboxd puts "my-own-page" on <body> and the list owner in data-owner.
function isOwnList() {
    return /^\/[^/]+\/list\/[^/]+/.test(location.pathname) && document.body.classList.contains('my-own-page');
}

const MAX_BADGE_ICONS = 5;
const BATCH = 5;            // simultaneous provider lookups
const BATCH_DELAY = 400;    // ms between two batches
const PAGE_DELAY = 1200;    // ms between two page requests to Letterboxd
const wait = ms => new Promise(r => setTimeout(r, ms));

// Idempotent: called on load AND on every DOM mutation (scroll,
// page/filter change). Letterboxd may redraw a poster afterwards:
// we rely on the badge's presence, and responses are kept in memory.
const watchlistProviders = new Map(); // slug -> providers (flatrate)
const watchlistTmdb = new Map();      // slug -> TMDB id
const watchlistTries = new Map();     // slug -> failure count
let watchlistRunning = false;
let watchlistRerun = false;
async function processWatchlistPage() {
    if (!settings.enableWatchlistStreaming || !(isOwnWatchlist() || isOwnList())) return;
    if (watchlistRunning) { watchlistRerun = true; return; }
    watchlistRunning = true;
    try {
        do {
            watchlistRerun = false;
            const toFetch = [];
            for (const el of qAll('watchlistItem', { expected: true })) {
                const slug = watchlistSlug(el);
                if (!slug) continue;
                if (watchlistProviders.has(slug)) attachWatchlistBadge(el, watchlistProviders.get(slug));
                else if ((watchlistTries.get(slug) || 0) < 3) toFetch.push(el);
            }
            renderStreamFilter();
            for (let i = 0; i < toFetch.length; i += BATCH) {
                await Promise.all(toFetch.slice(i, i + BATCH).map(async el => {
                    await processWatchlistItem(el);
                    renderStreamFilter();
                }));
                if (i + BATCH < toFetch.length) await wait(BATCH_DELAY);
            }
        } while (watchlistRerun);
    } finally {
        watchlistRunning = false;
    }
}

function watchlistSlug(el) {
    const slug = el.dataset.itemSlug || el.dataset.filmSlug;
    if (!slug) warnOnce('watchlistSlug', 'item de watchlist sans data-item-slug / data-film-slug');
    return slug;
}

// The poster is looked up when the badge is placed (it may have been replaced in the meantime).
function attachWatchlistBadge(el, providers) {
    if (!providers.length) return;
    const poster = el.querySelector('.poster') || el.closest('.griditem')?.querySelector('.poster');
    if (!poster) { warnOnce('watchlistPoster', 'item de watchlist sans ".poster"'); return; }
    buildWatchlistBadge(poster, providers);
}

// Streaming providers of a film (flatrate, user's country). Cached in memory here, on disk by the background.
async function loadProviders(slug) {
    if (watchlistProviders.has(slug)) return watchlistProviders.get(slug);
    const fail = () => { watchlistTries.set(slug, (watchlistTries.get(slug) || 0) + 1); return null; };

    const titleData = await sendMsg({ action: 'fetchFrenchTitle', slug });
    if (!titleData?.tmdbId) return fail();

    const watchData = await sendMsg({ action: 'fetchWatchProviders', tmdbId: titleData.tmdbId });
    if (!watchData?.results) return fail();

    const country = settings.language.split('-')[1] || 'FR';
    const providers = watchData.results[country]?.flatrate || [];
    watchlistProviders.set(slug, providers);
    watchlistTmdb.set(slug, titleData.tmdbId);
    return providers;
}

async function processWatchlistItem(el) {
    const slug = watchlistSlug(el);
    const providers = await loadProviders(slug);
    if (providers) attachWatchlistBadge(el, providers);
}

// ── Streaming filter (watchlist + own lists) ──────────────────────────────────
// A bar of provider chips above the grid. It filters the films of the current page right away;
// "Load all pages" fetches the other pages (slowly, one request at a time) so the whole list
// can be filtered. Films from other pages are added to the grid as simple poster cards.

const streamFilter = new Set();   // selected provider ids
const extraFilms = new Map();     // slug -> { slug, name, href, li }
const scan = { running: false, done: false, loaded: 0, total: 0 };
let filterBarSig = '';

function filterGrid() {
    const first = qAll('watchlistItem')[0];
    return first ? first.closest('ul') : null;
}

// TMDB lists the same service several times ("Netflix", "Netflix Standard with Ads", "... Amazon Channel").
// Variants are merged into one logo or chip, keyed by the base name.
function providerKey(p) {
    return String(p.provider_name)
        .replace(/\s+(amazon|apple tv|roku|youtube|prime video) channel\s*$/i, '')
        .replace(/\s+(standard )?with ads\s*$/i, '')
        .replace(/\s+premium\s*$/i, '')
        .replace(/\s+plus\b/i, '+')
        .trim().toLowerCase();
}

// The service itself ("Netflix"), as opposed to one of its offers ("Netflix Standard with Ads").
function isPlainVariant(p) {
    return p.provider_name.trim().toLowerCase().replace(/\s+plus\b/, '+') === providerKey(p);
}

// One entry per service, in TMDB order. It takes the plain variant's logo and name when there is one,
// and `label` lists every variant for the tooltip.
function mergeProviderVariants(providers) {
    const services = new Map();
    for (const p of providers) {
        const key = providerKey(p);
        const service = services.get(key) || { ...p, names: [] };
        if (isPlainVariant(p)) Object.assign(service, p);
        service.names.push(p.provider_name.trim());
        services.set(key, service);
    }
    return [...services.values()].map(s => ({ ...s, label: [...new Set(s.names)].join(' · ') }));
}

function filmMatches(slug) {
    if (!streamFilter.size) return true;
    const providers = watchlistProviders.get(slug);
    return !!providers && providers.some(p => streamFilter.has(providerKey(p)));
}

// Page navigation info from the pagination block (null if the list fits on one page).
function paginationInfo() {
    const pager = document.querySelector('.pagination');
    if (!pager) return null;
    const nums = [...pager.querySelectorAll('a')]
        .map(a => /\/page\/(\d+)\/?$/.exec(a.getAttribute('href') || '')?.[1])
        .filter(Boolean).map(Number);
    const current = Number(/\/page\/(\d+)\/?$/.exec(location.pathname)?.[1] || 1);
    const last = Math.max(current, ...nums);
    if (last <= 1) return null;
    return { current, last, base: location.pathname.replace(/page\/\d+\/?$/, '').replace(/\/?$/, '/') };
}

function applyStreamFilter() {
    const grid = filterGrid();
    if (!grid) return;
    const active = streamFilter.size > 0;
    for (const el of qAll('watchlistItem')) {
        const li = el.closest('li') || el;
        const slug = el.dataset.itemSlug || el.dataset.filmSlug;
        li.classList.toggle('loc-filter-hidden', active && !filmMatches(slug));
    }
    for (const f of extraFilms.values()) {
        const show = active && filmMatches(f.slug);
        f.li.classList.toggle('loc-filter-hidden', !show);
        if (show) fillExtraPoster(f);
    }
    // Once everything is loaded, hide the page links while filtering: all matches are on this page.
    const pager = document.querySelector('.pagination');
    if (pager) pager.classList.toggle('loc-filter-hidden', active && scan.done);
}

function renderStreamFilter() {
    if (!settings.enableWatchlistStreaming || !(isOwnWatchlist() || isOwnList())) return;
    const grid = filterGrid();
    if (!grid) return;

    // Providers known so far, with the number of films for each
    const counts = new Map();
    const seen = new Set([...qAll('watchlistItem').map(el => el.dataset.itemSlug || el.dataset.filmSlug), ...extraFilms.keys()]);
    for (const slug of seen) {
        const keys = new Set();
        for (const p of watchlistProviders.get(slug) || []) {
            const key = providerKey(p);
            if (keys.has(key)) continue; // one film counts once per service, whatever the variant
            keys.add(key);
            const c = counts.get(key) || { key, p, n: 0 };
            // The chip shows the plain variant (e.g. "Netflix") when there is one
            if (isPlainVariant(p)) c.p = p;
            c.n++;
            counts.set(key, c);
        }
    }
    const info = paginationInfo();
    const sorted = [...counts.values()].sort((a, b) => b.n - a.n || a.p.provider_name.localeCompare(b.p.provider_name));

    const sig = JSON.stringify([sorted.map(c => [c.key, c.n]), [...streamFilter], scan, !!info]);
    const existing = document.querySelector('.loc-stream-filter');
    if (existing && sig === filterBarSig) { applyStreamFilter(); return; }
    filterBarSig = sig;
    if (!sorted.length && !existing) return;

    const bar = existing || document.createElement('div');
    bar.className = 'loc-stream-filter';
    bar.replaceChildren();

    const label = document.createElement('span');
    label.className = 'loc-stream-filter-label';
    label.textContent = i18n('watchStreaming');
    bar.appendChild(label);

    sorted.forEach(({ key, p, n }) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'loc-stream-chip' + (streamFilter.has(key) ? ' -on' : '');
        chip.title = `${p.provider_name} (${n})`;
        chip.setAttribute('aria-pressed', streamFilter.has(key));
        if (p.logo_path) {
            const img = document.createElement('img');
            img.src = `https://image.tmdb.org/t/p/w45${p.logo_path}`;
            img.alt = p.provider_name;
            chip.appendChild(img);
        } else {
            chip.appendChild(document.createTextNode(p.provider_name));
        }
        const count = document.createElement('span');
        count.textContent = n;
        chip.appendChild(count);
        chip.addEventListener('click', () => {
            if (streamFilter.has(key)) streamFilter.delete(key); else streamFilter.add(key);
            filterBarSig = '';
            renderStreamFilter();
        });
        bar.appendChild(chip);
    });

    if (streamFilter.size) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'loc-stream-action';
        clear.textContent = i18n('filterClear');
        clear.addEventListener('click', () => { streamFilter.clear(); filterBarSig = ''; renderStreamFilter(); });
        bar.appendChild(clear);
    }

    if (info && !scan.done) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'loc-stream-action';
        btn.disabled = scan.running;
        btn.textContent = scan.running
            ? i18n('filterLoading', [String(scan.loaded), String(scan.total)])
            : i18n('filterLoadAll', String(info.last));
        btn.title = i18n('filterLoadAllTip');
        btn.addEventListener('click', () => scanAllPages(info));
        bar.appendChild(btn);
    }

    if (!existing) grid.parentElement.insertBefore(bar, grid);
    applyStreamFilter();
}

function readPageItems(doc) {
    const items = [];
    for (const el of qAll('watchlistItem', { root: doc })) {
        const slug = el.dataset.itemSlug || el.dataset.filmSlug;
        if (!slug) continue;
        items.push({
            slug,
            name: el.dataset.itemName || el.dataset.itemFullDisplayName || slug,
            href: el.dataset.itemLink || `/film/${slug}/`,
        });
    }
    return items;
}

// One page of the list, kept 10 minutes in sessionStorage so a second click costs nothing.
async function fetchListPage(base, n) {
    const key = `loc-page:${base}${n}`;
    try {
        const hit = JSON.parse(sessionStorage.getItem(key) || 'null');
        if (hit && Date.now() - hit.t < 10 * 60 * 1000) return { items: hit.items, cached: true };
    } catch (e) { /* ignore */ }
    const res = await fetch(`${base}page/${n}/`, { credentials: 'same-origin' });
    if (!res.ok) return { items: [], cached: false };
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const items = readPageItems(doc);
    try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), items })); } catch (e) { /* quota */ }
    return { items, cached: false };
}

function buildExtraFilm(film, template) {
    const li = document.createElement('li');
    li.className = (template?.className || 'griditem').replace(/\bloc-filter-hidden\b/g, '').trim() + ' loc-extra loc-filter-hidden';
    const wrap = document.createElement('div');
    wrap.className = 'react-component';
    const poster = document.createElement('div');
    poster.className = 'poster film-poster';
    poster.dataset.filmSlug = film.slug; // lets processFilms() add the translated title tooltip
    const img = document.createElement('img');
    img.className = 'image';
    img.width = 125; img.height = 187;
    img.alt = film.name;
    const frame = document.createElement('a');
    frame.className = 'frame';
    frame.href = film.href;
    const frameTitle = document.createElement('span');
    frameTitle.className = 'frame-title';
    frameTitle.textContent = film.name;
    const frameOverlay = document.createElement('span');
    frameOverlay.className = 'overlay';
    frame.append(frameTitle, frameOverlay);
    poster.append(img, frame);
    wrap.appendChild(poster);
    li.appendChild(wrap);
    film.li = li;
    film.img = img;
    return li;
}

async function fillExtraPoster(film) {
    const tmdbId = watchlistTmdb.get(film.slug);
    if (!tmdbId || film.img.dataset.done) return;
    film.img.dataset.done = '1';
    const data = await sendMsg({ action: 'fetchPoster', tmdbId });
    if (data?.posterPath) film.img.src = `https://image.tmdb.org/t/p/w185${data.posterPath}`;
}

async function scanAllPages(info) {
    if (scan.running || scan.done) return;
    scan.running = true;
    scan.loaded = 0;
    scan.total = info.last - 1;
    renderStreamFilter();
    const grid = filterGrid();
    const template = grid?.querySelector('li');
    try {
        for (let n = 1; n <= info.last; n++) {
            if (n === info.current) continue;
            const { items, cached } = await fetchListPage(info.base, n);
            const fresh = items.filter(f => !extraFilms.has(f.slug));
            const onPage = new Set(qAll('watchlistItem').map(el => el.dataset.itemSlug || el.dataset.filmSlug));
            for (const f of fresh) {
                if (onPage.has(f.slug)) continue;
                extraFilms.set(f.slug, f);
                grid.appendChild(buildExtraFilm(f, template));
            }
            for (let i = 0; i < fresh.length; i += BATCH) {
                await Promise.all(fresh.slice(i, i + BATCH).map(async f => {
                    if (!f.li) return;
                    const providers = await loadProviders(f.slug);
                    if (providers) attachWatchlistBadge(f.li, providers);
                }));
                if (i + BATCH < fresh.length) await wait(BATCH_DELAY);
            }
            scan.loaded++;
            filterBarSig = '';
            renderStreamFilter();
            if (!cached && n < info.last) await wait(PAGE_DELAY);
        }
        scan.done = true;
    } catch (e) {
        warnOnce('scan', 'could not load all pages: ' + e.message);
    } finally {
        scan.running = false;
        filterBarSig = '';
        renderStreamFilter();
    }
}

function buildWatchlistBadge(posterEl, providers) {
    if (posterEl.querySelector('.loc-watchlist-badge')) return;

    const badge = document.createElement('div');
    badge.className = 'loc-watchlist-badge';

    const services = mergeProviderVariants(providers);
    services.slice(0, MAX_BADGE_ICONS).forEach(p => {
        if (!p.logo_path) return;
        const img = document.createElement('img');
        img.src = `https://image.tmdb.org/t/p/w45${p.logo_path}`;
        img.alt = p.provider_name;
        img.title = p.label;
        img.loading = 'lazy';
        badge.appendChild(img);
    });

    if (services.length > MAX_BADGE_ICONS) {
        const more = document.createElement('span');
        more.className = 'loc-watchlist-more';
        more.textContent = `+${services.length - MAX_BADGE_ICONS}`;
        badge.appendChild(more);
    }

    if (badge.children.length) posterEl.appendChild(badge);
}

// ── Observer ──────────────────────────────────────────────────────────────────

let debounceTimer = null;
const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => { processFilms(); processWatchlistPage(); }, 200);
});

observer.observe(document.body, { childList: true, subtree: true });
setTimeout(processFilms, 1000);
setTimeout(() => {
    if (!document.querySelector('.processed-fr') && /^\/(film|films|watchlist|[^/]+\/(films|watchlist))\//.test(location.pathname)) {
        warnOnce('posters', 'no poster (.poster / .poster-container / .film-poster) detected on this page');
    }
}, 6000);
