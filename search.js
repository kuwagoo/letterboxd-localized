// Search-bar suggestions: while typing in the Letterboxd search box, show matching films by translated or original
// title (TMDB, through the background script). Choosing one opens the film via Letterboxd's /tmdb/<id>/ redirect;
// pressing Enter without choosing keeps Letterboxd's own search. Uses sendMsg() and settings from content.js.

(function () {
    const MIN_CHARS = 3;
    // Chinese, Japanese and Korean titles are often one or two characters long.
    const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
    const longEnough = text => text.length >= (CJK.test(text) ? 1 : MIN_CHARS);
    const DEBOUNCE_MS = 350;
    // Extra pause before asking for English titles, so that they cost one request per search and not one per keystroke.
    const ENGLISH_DELAY_MS = 600;

    let box = null;
    let items = [];
    let order = [];
    let active = -1;
    let timer = null;
    let requestId = 0;
    // Films seen while the current text was typed. TMDB ranks half-typed words erratically (a film can drop out of the
    // list when one more letter is typed), so earlier results that still match the text stay candidates.
    let pool = new Map();
    let lastQuery = '';
    // TMDB id -> English title, kept for the page's lifetime.
    const englishTitles = new Map();
    let englishTimer = null;
    const MAX_SHOWN = 7;

    // Accents are optional (são = sao, ё = е, İ/ı = i). Marks outside that range belong to their letter and are kept.
    const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g, 'i');
    const wordsOf = s => fold(s).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    // TMDB original-language codes that differ from the display language codes.
    const ORIGINAL_LANGUAGE_ALIASES = { cn: 'zh', no: 'nb' };
    const uiLanguage = () => String(settings.language || 'en-US').split('-')[0];
    const englishOf = film => film.originalLanguage === 'en' ? film.originalTitle : englishTitles.get(film.id);

    // Like Letterboxd: the translated title, with the English title under it. A film without a translation shows its
    // English title only. With English as display language, the second line is the original title.
    function titleLines(film) {
        if (uiLanguage() === 'en') return [film.title, film.originalTitle];
        const english = englishOf(film);
        const original = ORIGINAL_LANGUAGE_ALIASES[film.originalLanguage] || film.originalLanguage;
        const untranslated = film.title === film.originalTitle && original !== uiLanguage();
        return untranslated && english ? [english] : [film.title, english];
    }
    // The typed words must start consecutive words of a title, in order: "spirited h" does not match "High-Spirited Ghost".
    function matchesQuery(film, queryWords) {
        return [film.title, film.originalTitle, englishOf(film)].some(title => {
            const words = wordsOf(title);
            // No spaces between words in Chinese or Japanese: the typed text may sit anywhere in the title.
            const hit = (word, typed) => word !== undefined && (CJK.test(typed) ? word.includes(typed) : word.startsWith(typed));
            return words.some((_, start) => queryWords.every((w, k) => hit(words[start + k], w)));
        });
    }
    // Films whose title matches the text come first (most popular first), then the rest in TMDB's order.
    function rank(query, fresh) {
        const queryWords = wordsOf(query);
        for (const film of fresh) pool.set(film.id, film);
        const candidates = new Map(fresh.map(f => [f.id, f]));
        for (const film of pool.values()) if (matchesQuery(film, queryWords)) candidates.set(film.id, film);
        const all = [...candidates.values()];
        const matching = all.filter(f => matchesQuery(f, queryWords)).sort((a, b) => b.popularity - a.popularity);
        const others = all.filter(f => !matchesQuery(f, queryWords));
        return [...matching, ...others].slice(0, MAX_SHOWN);
    }

    function closeBox() {
        if (box) box.hidden = true;
        active = -1;
    }

    function setActive(index) {
        active = index;
        items.forEach((el, i) => el.classList.toggle('loc-search-active', i === index));
    }

    function render(input, results) {
        if (!box) {
            box = document.createElement('div');
            box.className = 'loc-search-suggest';
            box.setAttribute('role', 'listbox');
            // mousedown (not click) so the choice is made before the input loses focus and the box closes.
            box.addEventListener('mousedown', e => e.preventDefault());
            document.body.appendChild(box);
        }
        box.replaceChildren();
        order = results.map(f => f.id);
        items = results.map(film => {
            const a = document.createElement('a');
            a.className = 'loc-search-item';
            a.href = `/tmdb/${film.id}/`;
            a.setAttribute('role', 'option');
            if (film.posterPath) {
                const img = document.createElement('img');
                img.src = `https://image.tmdb.org/t/p/w92${film.posterPath}`;
                img.alt = '';
                img.loading = 'lazy';
                a.appendChild(img);
            } else {
                a.appendChild(document.createElement('span')).className = 'loc-search-noposter';
            }
            const text = document.createElement('span');
            text.className = 'loc-search-text';
            const title = document.createElement('span');
            title.className = 'loc-search-title';
            const [main, second] = titleLines(film);
            title.textContent = film.year ? `${main} (${film.year})` : main;
            text.appendChild(title);
            if (second && second.toLowerCase() !== main.toLowerCase()) {
                const line = document.createElement('span');
                line.className = 'loc-search-original';
                line.textContent = second;
                text.appendChild(line);
            }
            a.appendChild(text);
            box.appendChild(a);
            return a;
        });
        active = -1;
        if (!items.length) { box.hidden = true; return; }
        const r = input.getBoundingClientRect();
        box.style.top = `${r.bottom + window.scrollY + 4}px`;
        box.style.left = `${Math.max(8, r.left + window.scrollX)}px`;
        box.style.minWidth = `${Math.max(r.width, 280)}px`;
        box.hidden = false;
    }

    async function search(input) {
        const query = input.value.trim();
        if (!longEnough(query)) { pool = new Map(); lastQuery = ''; closeBox(); return; }
        const id = ++requestId;
        clearTimeout(englishTimer);
        const res = await sendMsg({ action: 'searchFilms', query });
        // Drop answers that arrive after the text changed or the field lost focus.
        if (id !== requestId || document.activeElement !== input) return;
        if (!res || !res.results) { closeBox(); return; }
        if (!fold(query).startsWith(fold(lastQuery))) pool = new Map();
        lastQuery = query;
        const shown = rank(query, res.results);
        render(input, shown);
        const missing = uiLanguage() !== 'en' && shown.some(f => englishOf(f) === undefined);
        if (missing) englishTimer = setTimeout(() => addEnglishTitles(input, query, res.results, id), ENGLISH_DELAY_MS);
    }

    async function addEnglishTitles(input, query, results, id) {
        if (id !== requestId || document.activeElement !== input) return;
        const res = await sendMsg({ action: 'searchEnglishTitles', query });
        if (!res || !res.titles) return;
        for (const [filmId, title] of Object.entries(res.titles)) englishTitles.set(Number(filmId), title);
        if (id !== requestId || document.activeElement !== input || box.hidden) return;
        // Do not reorder the list under someone who is moving through it with the arrow keys.
        const selected = active >= 0 ? items[active].getAttribute('href') : null;
        const shown = selected ? order.map(filmId => pool.get(filmId)) : rank(query, results);
        render(input, shown);
        if (selected) setActive(items.findIndex(el => el.getAttribute('href') === selected));
    }

    function attach(input) {
        if (input.dataset.locSearch) return;
        input.dataset.locSearch = '1';
        input.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => search(input), DEBOUNCE_MS);
        });
        input.addEventListener('keydown', e => {
            // While an input method is composing (Japanese, Chinese...), arrows and Enter belong to it.
            if (e.isComposing || e.keyCode === 229) return;
            if (!box || box.hidden) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const n = items.length;
                setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
            } else if (e.key === 'Enter' && active >= 0) {
                e.preventDefault();
                location.href = items[active].href;
            } else if (e.key === 'Escape') {
                closeBox();
            }
        });
        input.addEventListener('blur', () => setTimeout(closeBox, 150));
        input.addEventListener('focus', () => { if (longEnough(input.value.trim())) search(input); });
    }

    function init() {
        const input = document.getElementById('search-q');
        if (input) attach(input);
    }

    init();
    new MutationObserver(init).observe(document.body, { childList: true, subtree: true });
})();
