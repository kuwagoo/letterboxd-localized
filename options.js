// Translate the page: the default (English) text stays in the HTML; messages from _locales override it.
// Only Russian and Brazilian Portuguese are translated for now, every other language falls back to English.
// The display language chosen in the popup wins when it is Russian or Brazilian Portuguese
// (messages loaded by hand); otherwise chrome.i18n uses the browser language.
let uiMessages = null;
function t(key, ...subs) {
    const list = subs.map(String);
    const entry = uiMessages && uiMessages[key];
    if (!entry) return chrome.i18n.getMessage(key, list);
    return entry.message.replace(/\$(\d)/g, (m, i) => list[i - 1] ?? '');
}

async function loadUiMessages(language) {
    const [lang, region] = language.split('-');
    const locale = lang === 'ru' ? 'ru' : (lang === 'pt' ? ({ BR: 'pt_BR', PT: 'pt_PT' })[region] || null : null);
    uiMessages = null;
    if (!locale) return;
    try { uiMessages = await (await fetch(chrome.runtime.getURL(`_locales/${locale}/messages.json`))).json(); }
    catch (e) { /* fall back to chrome.i18n */ }
}

// "**bold**", "`code`" and "[link text]" (reuses the <a> already in the element) are the only markup allowed in messages.
function renderRich(el, text) {
    const link = el.querySelector('a');
    const nodes = [];
    for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\])/)) {
        if (!part) continue;
        if (part.startsWith('**')) { const n = document.createElement('strong'); n.textContent = part.slice(2, -2); nodes.push(n); }
        else if (part.startsWith('`')) { const n = document.createElement('code'); n.textContent = part.slice(1, -1); nodes.push(n); }
        else if (part.startsWith('[') && link) { const n = link.cloneNode(false); n.textContent = part.slice(1, -1); nodes.push(n); }
        else nodes.push(document.createTextNode(part));
    }
    el.replaceChildren(...nodes);
}

function localizePage() {
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n) || el.textContent;
    for (const el of document.querySelectorAll('[data-i18n-rich]')) {
        const text = t(el.dataset.i18nRich);
        if (text) renderRich(el, text);
    }
    for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle) || el.title;
    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder) || el.placeholder;
    for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria) || el.getAttribute('aria-label'));
    document.documentElement.lang = chrome.i18n.getUILanguage();
}

// Tab switching
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-target')));
});

function switchTab(targetId) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.querySelector(`[data-target="${targetId}"]`).classList.add('active');
    document.getElementById(targetId).classList.add('active');
}

// Toggle API key visibility
const apiKeyInput = document.getElementById('apiKey');
document.getElementById('toggleKey').addEventListener('click', () => {
    const isHidden = apiKeyInput.type === 'password';
    apiKeyInput.type = isHidden ? 'text' : 'password';
    document.getElementById('icon-eye').style.display = isHidden ? 'none' : 'block';
    document.getElementById('icon-eye-off').style.display = isHidden ? 'block' : 'none';
});

// Save settings
document.getElementById('save').addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    const language = document.getElementById('language').value;
    const status = document.getElementById('status');

    // The key is optional: empty = clear the personal key and use the relay.
    const saveKey = key ? chrome.storage.local.set({ tmdbApiKey: key, language }) : chrome.storage.local.remove('tmdbApiKey').then(() => chrome.storage.local.set({ language }));
    saveKey.then(() => {
        status.textContent = key ? t('savedWithKey') : t('savedRelay');
        status.className = 'status success';
        updateBadge(language);
        // If we're in the Setup tab, switch to Options after a short delay
        const activeSetup = document.getElementById('tab-setup')?.classList.contains('active');
        if (activeSetup) {
            setTimeout(() => {
                status.textContent = '';
                status.className = 'status';
                switchTab('tab-options');
            }, 1200);
        } else {
            setTimeout(() => { status.textContent = ''; status.className = 'status'; }, 3000);
        }
    });
});

// Reload reminder. Some changes only show once the Letterboxd page is reloaded: the language, the title mode, the
// synopsis and the watchlist icons always; features added to the page at load only when switched on (switching them
// off hides them straight away). Search suggestions and hiding Letterboxd's panel apply live.
const RELOAD_ALWAYS = ['language', 'titleMode', 'enableSynopsis', 'enableWatchlistStreaming'];
const RELOAD_WHEN_ON = ['enableCastPhotos', 'enableStreaming', 'enableTrailer', 'enableSubtitles'];
let loadedValues = {};      // values when the popup opened
const needsReload = new Set();

function noteChange(key, value) {
    if (value !== loadedValues[key] && (RELOAD_ALWAYS.includes(key) || (RELOAD_WHEN_ON.includes(key) && value))) needsReload.add(key);
    else needsReload.delete(key);
    withLetterboxdTab(tab => { document.getElementById('reload-banner').hidden = !(tab && needsReload.size); });
}

// The active tab if it is a Letterboxd page (its address is only visible to the extension for letterboxd.com).
function withLetterboxdTab(callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        callback(tab?.url?.startsWith('https://letterboxd.com/') ? tab : null);
    });
}

document.getElementById('reload-now').addEventListener('click', () => {
    withLetterboxdTab(tab => {
        if (tab) chrome.tabs.reload(tab.id);
        for (const key of needsReload) {
            const el = document.getElementById(key === 'language' ? 'language' : `opt-${key}`);
            loadedValues[key] = el.type === 'checkbox' ? el.checked : el.value;
        }
        needsReload.clear();
        document.getElementById('reload-banner').hidden = true;
    });
});
document.getElementById('reload-dismiss').addEventListener('click', () => { document.getElementById('reload-banner').hidden = true; });

const isFirefox = typeof browser !== 'undefined' && !!browser.runtime?.getBrowserInfo;

// Load saved settings
const toggleDefaults = {
    enableSynopsis: true,
    enableCastPhotos: true,
    enableStreaming: true,
    hideLetterboxdStreaming: false,
    enableSubtitles: true,
    enableTrailer: true,
    enableWatchlistStreaming: true,
    enableSearch: true,
};

chrome.storage.local.get(['tmdbApiKey', 'language', 'titleMode', 'enableTitle', 'shareStats', ...Object.keys(toggleDefaults)], (result) => {
    // Title mode (off / both / localized); falls back on the old on/off toggle for settings saved before it existed.
    document.getElementById('opt-titleMode').value = result.titleMode || (result.enableTitle === false ? 'off' : 'both');
    if (result.tmdbApiKey) apiKeyInput.value = result.tmdbApiKey;
    const lang = result.language || 'fr-FR';
    document.getElementById('language').value = lang;
    updateBadge(lang);
    loadUiMessages(lang).then(localizePage);

    document.getElementById('opt-shareStats').checked = result.shareStats !== false;

    for (const [key, def] of Object.entries(toggleDefaults)) {
        const el = document.getElementById(`opt-${key}`);
        // On Firefox the search toggle also depends on the permission: it is set further down.
        if (el && !(isFirefox && key === 'enableSearch')) el.checked = result[key] !== undefined ? result[key] : def;
        loadedValues[key] = result[key] !== undefined ? result[key] : def;
    }
    loadedValues.language = lang;
    loadedValues.titleMode = document.getElementById('opt-titleMode').value;
});

// Auto-save language selector
document.getElementById('language').addEventListener('change', () => {
    const lang = document.getElementById('language').value;
    chrome.storage.local.set({ language: lang });
    noteChange('language', lang);
    updateBadge(lang);
    loadUiMessages(lang).then(localizePage);
    // Flash "✓ Saved"
    const savedEl = document.getElementById('lang-saved');
    if (savedEl) {
        savedEl.style.opacity = '1';
        setTimeout(() => { savedEl.style.opacity = '0'; }, 1000);
    }
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) chrome.tabs.sendMessage(tab.id, { action: 'applyLiveSetting', key: 'language', value: lang }).catch(() => {});
    });
});

// Auto-save the title mode
document.getElementById('opt-titleMode').addEventListener('change', (e) => {
    const value = e.target.value;
    chrome.storage.local.set({ titleMode: value });
    noteChange('titleMode', value);
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) chrome.tabs.sendMessage(tab.id, { action: 'applyLiveSetting', key: 'titleMode', value }).catch(() => {});
    });
});

// Firefox only: search suggestions send the typed text, an optional data collection the user has to grant. They are
// therefore off until switched on here and accepted.
const searchTerms = { data_collection: ['searchTerms'] };

if (isFirefox) {
    const searchToggle = document.getElementById('opt-enableSearch');
    // Unchecked until both reads below are done, whichever finishes first.
    Promise.all([
        browser.permissions.contains(searchTerms),
        browser.storage.local.get('enableSearch'),
    ]).then(([granted, stored]) => { searchToggle.checked = granted && stored.enableSearch !== false; });
    searchToggle.addEventListener('change', () => {
        if (!searchToggle.checked) return;
        // Must be called straight from the click. Firefox may close the popup while it asks: the choice is already
        // saved, and nothing is sent without the permission.
        browser.permissions.request(searchTerms).then(granted => {
            if (granted) return;
            searchToggle.checked = false;
            chrome.storage.local.set({ enableSearch: false });
        });
    });
}

// Auto-save toggles + notify the content script live
for (const key of Object.keys(toggleDefaults)) {
    const el = document.getElementById(`opt-${key}`);
    if (el) el.addEventListener('change', () => {
        const value = el.checked;
        chrome.storage.local.set({ [key]: value });
        noteChange(key, value);
        chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
            if (tab?.id) chrome.tabs.sendMessage(tab.id, { action: 'applyLiveSetting', key, value }).catch(() => {});
        });
    });
}

// Anonymous usage stats (Support tab): on by default, off as soon as the toggle is unchecked
document.getElementById('opt-shareStats').addEventListener('change', e => chrome.storage.local.set({ shareStats: e.target.checked }));

// Clear cache
document.getElementById('clear-cache').addEventListener('click', () => {
    const statusEl = document.getElementById('cache-status');
    chrome.storage.local.get(null, items => {
        const cacheKeys = Object.keys(items).filter(k =>
            k.includes('_cache_v3_') ||
            k.includes('_cache_v4_') ||
            k.includes('_cache_v5_') ||
            k.includes('_cache_v6_') ||
            k.includes('_cache_v7_') ||
            k.startsWith('tmdbid_v1_') ||
            k.startsWith('watch_v1_') ||
            k.startsWith('poster_v1_') ||
            k.startsWith('credits_v1_') ||
            k.startsWith('trailer_v1_')
        );
        if (!cacheKeys.length) {
            statusEl.textContent = t('cacheEmpty');
            statusEl.className = 'cache-status';
            setTimeout(() => { statusEl.textContent = ''; }, 3000);
            return;
        }
        chrome.storage.local.remove(cacheKeys, () => {
            statusEl.textContent = t('cacheCleared', cacheKeys.length);
            statusEl.className = 'cache-status';
            setTimeout(() => { statusEl.textContent = ''; }, 3000);
        });
    });
});

function updateBadge(langCode) {
    const badge = document.getElementById('header-badge');
    if (!badge) return;
    const parts = langCode.split('-');
    badge.textContent = (parts[1] || parts[0]).toUpperCase();
}
