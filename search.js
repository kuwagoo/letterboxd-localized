// Search-bar suggestions: while typing in the Letterboxd search box, show matching films by translated or original
// title (TMDB, through the background script). Choosing one opens the film via Letterboxd's /tmdb/<id>/ redirect;
// pressing Enter without choosing keeps Letterboxd's own search. Uses sendMsg() and settings from content.js.

(function () {
    const MIN_CHARS = 3;
    const DEBOUNCE_MS = 350;

    let box = null;
    let items = [];
    let active = -1;
    let timer = null;
    let requestId = 0;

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
            title.textContent = film.year ? `${film.title} (${film.year})` : film.title;
            text.appendChild(title);
            if (film.originalTitle && film.originalTitle !== film.title) {
                const orig = document.createElement('span');
                orig.className = 'loc-search-original';
                orig.textContent = film.originalTitle;
                text.appendChild(orig);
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
        if (query.length < MIN_CHARS) { closeBox(); return; }
        const id = ++requestId;
        const res = await sendMsg({ action: 'searchFilms', query });
        // Drop answers that arrive after the text changed or the field lost focus.
        if (id !== requestId || document.activeElement !== input) return;
        if (!res || !res.results) { closeBox(); return; }
        render(input, res.results);
    }

    function attach(input) {
        if (input.dataset.locSearch) return;
        input.dataset.locSearch = '1';
        input.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => search(input), DEBOUNCE_MS);
        });
        input.addEventListener('keydown', e => {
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
        input.addEventListener('focus', () => { if (input.value.trim().length >= MIN_CHARS) search(input); });
    }

    function init() {
        const input = document.getElementById('search-q');
        if (input) attach(input);
    }

    init();
    new MutationObserver(init).observe(document.body, { childList: true, subtree: true });
})();
