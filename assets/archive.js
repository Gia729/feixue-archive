(() => {
    'use strict';

    const threadKey = document.body.dataset.thread;
    if (!threadKey) return;

    const numberFormat = new Intl.NumberFormat('zh-CN');
    const fmt = (value) => numberFormat.format(value);

    const el = {
        filters: document.querySelector('.filters'),
        filterToggle: document.getElementById('filter-toggle'),
        search: document.getElementById('search-input'),
        opFilter: document.getElementById('op-filter'),
        mediaFilter: document.getElementById('media-filter'),
        floorInput: document.getElementById('floor-input'),
        floorGo: document.getElementById('floor-go'),
        fromTrigger: document.getElementById('from-trigger'),
        fromDate: document.getElementById('from-date'),
        fromLabel: document.getElementById('from-label'),
        toTrigger: document.getElementById('to-trigger'),
        toDate: document.getElementById('to-date'),
        toLabel: document.getElementById('to-label'),
        resetFilters: document.getElementById('reset-filters'),
        filterStatus: document.getElementById('filter-status'),
        results: document.getElementById('results'),
        resultSummary: document.getElementById('result-summary'),
        pageSummary: document.getElementById('page-summary'),
        postList: document.getElementById('post-list'),
        pagination: document.getElementById('pagination'),
        prevPage: document.getElementById('prev-page'),
        nextPage: document.getElementById('next-page'),
        pageNumbers: document.getElementById('page-numbers'),
        pageIndicator: document.getElementById('page-indicator'),
        pageInput: document.getElementById('page-input'),
        pageGo: document.getElementById('page-go'),
        toTop: document.getElementById('to-top'),
        dateDialog: document.getElementById('date-dialog'),
        dateDialogTitle: document.getElementById('date-dialog-title'),
        dateDialogInput: document.getElementById('date-dialog-input'),
        dateDialogClear: document.getElementById('date-dialog-clear'),
        dateDialogCancel: document.getElementById('date-dialog-cancel'),
        dateDialogConfirm: document.getElementById('date-dialog-confirm'),
        lightbox: document.getElementById('lightbox'),
        lightboxImage: document.getElementById('lightbox-image'),
        lightboxClose: document.getElementById('lightbox-close')
    };

    const state = {
        key: threadKey,
        manifest: null,
        chunks: new Map(),
        chunkPromises: new Map(),
        searchIndex: null,
        searchPromise: null,
        page: 1,
        query: '',
        op: false,
        from: '',
        to: '',
        media: '',
        filtered: null,
        renderToken: 0,
        filterToken: 0
    };

    let searchTimer = null;
    let eventsBound = false;
    let dateTarget = null;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[char]));
    }

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }

    function textToHtml(text) {
        return String(text).split(/\n{2,}/).map((paragraph) => {
            const lines = paragraph.split('\n').map(escapeHtml).join('<br>');
            return `<p>${lines}</p>`;
        }).join('');
    }

    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    async function fetchJSON(url, cache = 'default') {
        const response = await fetch(url, { cache });
        if (!response.ok) {
            throw new Error(`${response.status} ${response.statusText} · ${url}`);
        }
        return response.json();
    }

    function getChunk(index) {
        if (state.chunks.has(index)) {
            return Promise.resolve(state.chunks.get(index));
        }

        if (!state.chunkPromises.has(index)) {
            const meta = state.manifest.chunks[index];
            if (!meta) {
                return Promise.reject(new Error('分片不存在'));
            }

            const promise = fetchJSON(`data/${state.key}/${meta.file}`)
                .then((data) => {
                    state.chunks.set(index, data);
                    state.chunkPromises.delete(index);
                    return data;
                })
                .catch((error) => {
                    state.chunkPromises.delete(index);
                    throw error;
                });

            state.chunkPromises.set(index, promise);
        }

        return state.chunkPromises.get(index);
    }

    async function getPostsForPage(page) {
        const { pageSize, chunkSize, chunks } = state.manifest;
        const start = (page - 1) * pageSize;
        const chunkIndex = Math.floor(start / chunkSize);
        const offset = start - chunkIndex * chunkSize;

        let posts = (await getChunk(chunkIndex)).slice(offset, offset + pageSize);
        let nextChunk = chunkIndex + 1;

        while (posts.length < pageSize && nextChunk < chunks.length) {
            const nextPosts = await getChunk(nextChunk);
            posts = posts.concat(nextPosts.slice(0, pageSize - posts.length));
            nextChunk += 1;
        }

        return posts;
    }

    function formatTime(value) {
        const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
        return match ? `${match[1]} ${match[2]}` : String(value ?? '');
    }

    function dateHeading(dateValue) {
        const date = String(dateValue ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { main: '未知日期', weekday: '' };
        }

        const [year, month, day] = date.split('-').map(Number);
        const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const weekday = weekdays[new Date(year, month - 1, day).getDay()];
        return { main: `${year} 年 ${month} 月 ${day} 日`, weekday };
    }

    function postHtml(post) {
        const floor = Number(post.f) || 0;
        const author = post.a || '匿名用户';
        const time = formatTime(post.t);
        const fullTime = post.t || '';
        const date = String(post.t || '').slice(0, 10);
        const sourceUrl = post.s || '';

        const timeHtml = sourceUrl
            ? `<a class="post-time" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(fullTime)} · 查看原帖">${escapeHtml(time)}<span class="external" aria-hidden="true">↗</span></a>`
            : `<span class="post-time" title="${escapeHtml(fullTime)}">${escapeHtml(time)}</span>`;

        const text = post.x || '';
        const textHtml = text
            ? `<div class="post-text">${textToHtml(text)}</div>`
            : '';

        const images = Array.isArray(post.i) ? post.i : [];
        const recovered = images.filter((image) => image[5]);
        const missing = images.filter((image) => !image[5]);

        let imagesHtml = '';

        if (recovered.length) {
            imagesHtml += `<div class="post-images">${recovered.map((image) => {
                const thumbnail = image[0] || image[3];
                const width = Number(image[1]) || 0;
                const height = Number(image[2]) || 0;
                const full = image[3] || thumbnail;
                const size = [
                    width ? `width="${width}"` : '',
                    height ? `height="${height}"` : ''
                ].filter(Boolean).join(' ');
                return `<button type="button" class="post-image" data-full="${escapeHtml(full)}" aria-label="查看第 ${floor} 楼图片大图"><img src="${escapeHtml(thumbnail)}" ${size} alt="第 ${floor} 楼图片" loading="lazy" decoding="async"></button>`;
            }).join('')}</div>`;
        }

        if (missing.length) {
            const links = missing.map((image, index) => {
                const label = missing.length > 1 ? `原链接 ${index + 1}` : '原链接';
                return `<a href="${escapeHtml(image[4])}" target="_blank" rel="noopener noreferrer">${label}</a>`;
            }).join(' · ');
            imagesHtml += `<p class="image-missing">图片未找回${missing.length > 1 ? `（${missing.length}）` : ''} · ${links}</p>`;
        }

        if (!textHtml && !imagesHtml) {
            imagesHtml = '<div class="post-text post-text--empty">（此楼没有正文）</div>';
        }

        return `<article class="post" id="floor-${floor}" data-date="${escapeHtml(date)}" tabindex="-1">
            <div class="post-grid">
                <div class="post-meta">
                    <span class="post-floor">${floor} 楼</span>
                    ${timeHtml}
                </div>
                <div class="post-main">
                    <header class="post-head">
                        <span class="post-author">${escapeHtml(author)}</span>
                        ${post.o ? '<span class="op-tag">楼主</span>' : ''}
                    </header>
                    ${textHtml}
                    ${imagesHtml}
                </div>
            </div>
        </article>`;
    }

    function renderPosts(posts) {
        if (!posts.length) {
            showEmpty();
            return;
        }

        const html = [];
        let lastDate = null;

        for (const post of posts) {
            const date = String(post.t || '').slice(0, 10);
            if (date !== lastDate) {
                const heading = dateHeading(date);
                html.push(`<div class="date-divider"><strong>${escapeHtml(heading.main)}</strong>${heading.weekday ? `<span>${heading.weekday}</span>` : ''}</div>`);
                lastDate = date;
            }
            html.push(postHtml(post));
        }

        el.postList.innerHTML = html.join('');
    }

    function showLoading(message = '正在加载存档…') {
        el.postList.innerHTML = `<div class="list-state"><span class="loader"></span><span>${escapeHtml(message)}</span></div>`;
        el.postList.setAttribute('aria-busy', 'true');
        el.pagination.hidden = true;
    }

    function showEmpty() {
        el.postList.innerHTML = `<div class="list-state">
            <strong>没有符合条件的楼层</strong>
            <p>试试更短的关键词，或清空日期与图片筛选。</p>
            <button type="button" class="text-button" data-empty-reset>清空筛选</button>
        </div>`;
        el.postList.querySelector('[data-empty-reset]')?.addEventListener('click', () => resetFilters(), { once: true });
        el.pagination.hidden = true;
    }

    function showError(title, message, retry) {
        el.postList.innerHTML = `<div class="list-state">
            <strong>${escapeHtml(title)}</strong>
            <p>${escapeHtml(message)}</p>
            ${retry ? '<button type="button" class="text-button" data-retry>重试</button>' : ''}
        </div>`;
        el.postList.setAttribute('aria-busy', 'false');
        el.pagination.hidden = true;
        if (retry) {
            el.postList.querySelector('[data-retry]')?.addEventListener('click', retry, { once: true });
        }
    }

    function pageItems(current, total) {
        if (total <= 7) {
            return Array.from({ length: total }, (_, index) => index + 1);
        }

        const candidates = new Set([1, total, current - 2, current - 1, current, current + 1, current + 2]);
        const pages = [...candidates].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
        const items = [];

        pages.forEach((page, index) => {
            if (index > 0 && page - pages[index - 1] > 1) {
                items.push('…');
            }
            items.push(page);
        });

        return items;
    }

    function totalPages() {
        if (state.filtered) {
            return Math.max(1, Math.ceil(state.filtered.length / state.manifest.pageSize));
        }
        return state.manifest.totalPages;
    }

    function renderPagination() {
        const pages = totalPages();

        if (pages <= 1) {
            el.pagination.hidden = true;
            return;
        }

        el.pagination.hidden = false;
        el.prevPage.disabled = state.page <= 1;
        el.nextPage.disabled = state.page >= pages;
        el.pageIndicator.textContent = `第 ${state.page} / ${pages} 页`;
        el.pageInput.max = String(pages);

        el.pageNumbers.innerHTML = pageItems(state.page, pages).map((item) => {
            if (item === '…') {
                return '<span class="page-ellipsis">…</span>';
            }
            const active = item === state.page;
            return `<button type="button" class="page-number${active ? ' is-active' : ''}" data-page="${item}" aria-label="第 ${item} 页"${active ? ' aria-current="page"' : ''}>${item}</button>`;
        }).join('');
    }

    function updateSummary(total) {
        const pages = totalPages();
        const page = state.page;

        if (state.filtered) {
            el.resultSummary.textContent = total
                ? `筛选出 ${fmt(total)} 条`
                : '没有符合条件的楼层';
            el.pageSummary.textContent = total
                ? `第 ${page} / ${pages} 页 · 共 ${fmt(state.manifest.stats.posts)} 楼`
                : `共 ${fmt(state.manifest.stats.posts)} 楼`;
        } else {
            el.resultSummary.textContent = `共 ${fmt(total)} 楼`;
            el.pageSummary.textContent = `第 ${page} / ${pages} 页 · 每页 ${state.manifest.pageSize} 楼`;
        }
    }

    function syncUrl() {
        const url = new URL(window.location.href);
        if (!state.filtered && state.page > 1) {
            url.searchParams.set('page', String(state.page));
        } else {
            url.searchParams.delete('page');
        }
        window.history.replaceState(null, '', url);
    }

    function setFilterExpanded(expanded) {
        if (!el.filters || !el.filterToggle) return;
        el.filters.classList.toggle('is-expanded', expanded);
        el.filterToggle.setAttribute('aria-expanded', String(expanded));
        const label = el.filterToggle.querySelector('.filter-toggle-label');
        if (label) label.textContent = expanded ? '收起' : '筛选';
    }

    function collapseFilterPanel() {
        if (window.matchMedia('(min-width: 761px)').matches) return;
        setFilterExpanded(false);
    }

    function scrollToResults() {
        collapseFilterPanel();
        el.results.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start'
        });
    }

    function highlightFloor(floor) {
        const node = document.getElementById(`floor-${floor}`);
        if (!node) return;

        node.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'center'
        });
        node.classList.add('is-highlighted');
        window.setTimeout(() => node.classList.remove('is-highlighted'), 2200);
    }

    async function renderPage({ scroll = false, anchorFloor = null } = {}) {
        const token = ++state.renderToken;
        showLoading(state.filtered ? '正在筛选楼层…' : '正在加载存档…');
        setFilterStatus('');

        try {
            let posts;
            let total;

            if (state.filtered) {
                total = state.filtered.length;
                state.page = clamp(state.page, 1, Math.max(1, Math.ceil(total / state.manifest.pageSize)));
                const start = (state.page - 1) * state.manifest.pageSize;
                posts = state.filtered.slice(start, start + state.manifest.pageSize);
            } else {
                total = state.manifest.stats.posts;
                state.page = clamp(state.page, 1, state.manifest.totalPages);
                posts = await getPostsForPage(state.page);
            }

            if (token !== state.renderToken) return;

            renderPosts(posts);
            updateSummary(total);
            renderPagination();
            syncUrl();

            if (scroll) scrollToResults();

            if (anchorFloor != null) {
                window.requestAnimationFrame(() => highlightFloor(anchorFloor));
            }
        } catch (error) {
            if (token !== state.renderToken) return;
            console.error(error);
            showError('存档读取失败', '请确认 data 目录与页面一起部署，然后重试。', () => init());
        } finally {
            if (token === state.renderToken) {
                el.postList.setAttribute('aria-busy', 'false');
            }
        }
    }

    function hasActiveFilters() {
        return Boolean(state.query.trim() || state.op || state.from || state.to || state.media);
    }

    function setFilterStatus(message) {
        el.filterStatus.textContent = message || '';
        el.filterStatus.hidden = !message;
    }

    function updateResetVisibility() {
        const active = hasActiveFilters();
        el.resetFilters.hidden = !active;
        el.filterToggle?.classList.toggle('has-active', active);
    }

    function ensureSearchIndex() {
        if (state.searchIndex) {
            return Promise.resolve(state.searchIndex);
        }

        if (!state.searchPromise) {
            state.searchPromise = fetchJSON(`data/${state.key}/search.json`)
                .then((data) => {
                    state.searchIndex = data;
                    return data;
                })
                .catch((error) => {
                    state.searchPromise = null;
                    throw error;
                });
        }

        return state.searchPromise;
    }

    function matchPost(post, terms) {
        if (state.op && !post.o) return false;

        const day = String(post.t || '').slice(0, 10);
        if (state.from && day < state.from) return false;
        if (state.to && day > state.to) return false;

        const images = Array.isArray(post.i) ? post.i : [];
        if (state.media === 'recovered' && !images.some((image) => image[5])) return false;
        if (state.media === 'missing' && !images.some((image) => !image[5])) return false;

        if (terms.length) {
            const haystack = `${post.x || ''}\n${post.a || ''}`.toLowerCase();
            if (!terms.every((term) => haystack.includes(term))) return false;
        }

        return true;
    }

    async function applyFilters({ immediate = false } = {}) {
        if (!state.manifest) return;
        window.clearTimeout(searchTimer);
        const token = ++state.filterToken;
        updateResetVisibility();

        if (!hasActiveFilters()) {
            state.filtered = null;
            state.page = 1;
            await renderPage({ scroll: immediate });
            return;
        }

        showLoading('正在筛选楼层…');
        setFilterStatus('正在准备搜索索引…');

        try {
            const index = await ensureSearchIndex();
            if (token !== state.filterToken) return;

            const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
            const filtered = index.filter((post) => matchPost(post, terms));

            state.filtered = filtered;
            state.page = 1;
            setFilterStatus('');
            await renderPage({ scroll: immediate });
        } catch (error) {
            if (token !== state.filterToken) return;
            console.error(error);
            setFilterStatus('搜索索引加载失败，请检查网络后重试。');
            showError('筛选索引加载失败', '首次筛选需要加载搜索索引，请检查网络后重试。', () => applyFilters({ immediate: true }));
        }
    }

    function setSegment(group, attribute, value) {
        group.querySelectorAll('.segment').forEach((button) => {
            const active = button.dataset[attribute] === value;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function updateDateLabels() {
        el.fromLabel.textContent = state.from || '起始日期';
        el.toLabel.textContent = state.to || '结束日期';
    }

    function resetFilters({ silent = false } = {}) {
        window.clearTimeout(searchTimer);
        state.filterToken += 1;
        state.query = '';
        state.op = false;
        state.from = '';
        state.to = '';
        state.media = '';
        state.filtered = null;

        el.search.value = '';
        el.fromDate.value = '';
        el.toDate.value = '';
        setSegment(el.opFilter, 'op', '0');
        setSegment(el.mediaFilter, 'media', '');
        updateDateLabels();
        updateResetVisibility();
        setFilterStatus('');

        if (!silent) {
            state.page = 1;
            renderPage({ scroll: false });
        }
    }

    function onSearchInput() {
        state.query = el.search.value;
        updateResetVisibility();
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => applyFilters(), 300);
    }

    function onSearchEnter(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        window.clearTimeout(searchTimer);
        state.query = el.search.value;
        applyFilters({ immediate: true });
    }

    function onDateChange() {
        let from = el.fromDate.value;
        let to = el.toDate.value;

        if (from && to && from > to) {
            [from, to] = [to, from];
            el.fromDate.value = from;
            el.toDate.value = to;
        }

        state.from = from;
        state.to = to;
        updateDateLabels();
        updateResetVisibility();
        // 只更新结果，不滚动、不收起面板：iOS 打开日期选择器时可能立刻触发 change，
        // 若此时收起面板/滚动页面，用户会来不及选日期。
        applyFilters();
    }

    function isTouchLike() {
        return window.matchMedia('(hover: none), (pointer: coarse)').matches;
    }

    function closeDateDialog() {
        if (!el.dateDialog) return;
        if (el.dateDialog.open && typeof el.dateDialog.close === 'function') {
            el.dateDialog.close();
        } else {
            el.dateDialog.removeAttribute('open');
        }
    }

    function openDateDialog(kind) {
        if (!el.dateDialog) return;
        dateTarget = kind;
        const stats = state.manifest?.stats || {};
        const min = stats.minDate || '2006-01-01';
        const max = stats.maxDate || new Date().toISOString().slice(0, 10);
        const current = kind === 'from' ? state.from : state.to;

        el.dateDialogTitle.textContent = kind === 'from' ? '选择起始日期' : '选择结束日期';
        el.dateDialogInput.min = min;
        el.dateDialogInput.max = max;
        el.dateDialogInput.value = current || (kind === 'from' ? min : max);

        if (typeof el.dateDialog.showModal === 'function') {
            el.dateDialog.showModal();
        } else {
            el.dateDialog.setAttribute('open', '');
        }

        // 不要把焦点放在日期输入上，避免打开弹窗时就选中/弹出原生日期控件。
        try {
            el.dateDialogConfirm.focus({ preventScroll: true });
        } catch {
            el.dateDialogConfirm.focus();
        }
    }

    function applyDateDialog(clear) {
        if (!dateTarget) return;
        const value = clear ? '' : el.dateDialogInput.value;
        if (dateTarget === 'from') {
            el.fromDate.value = value;
        } else {
            el.toDate.value = value;
        }
        dateTarget = null;
        closeDateDialog();
        onDateChange();
    }

    function updateToTop() {
        el.toTop?.classList.toggle('is-visible', window.scrollY > 600);
    }

    function findFloor(floors, target) {
        let low = 0;
        let high = floors.length - 1;

        while (low <= high) {
            const middle = (low + high) >> 1;
            if (floors[middle] === target) return middle;
            if (floors[middle] < target) {
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return -1;
    }

    async function jumpToFloor() {
        if (!state.manifest) return;
        const raw = el.floorInput.value.trim();
        const floor = Number(raw);

        if (!raw || !Number.isFinite(floor) || floor < 1) {
            setFilterStatus('请输入有效的楼层号。');
            return;
        }

        const index = findFloor(state.manifest.floors, floor);
        if (index < 0) {
            setFilterStatus(`未找到 ${floor} 楼，该楼层可能已被删除。`);
            return;
        }

        resetFilters({ silent: true });
        state.page = Math.floor(index / state.manifest.pageSize) + 1;
        await renderPage({ scroll: true, anchorFloor: floor });
    }

    async function goToPage(page) {
        if (!state.manifest) return;
        const pages = totalPages();
        const next = clamp(page, 1, pages);

        if (next === state.page) return;

        state.page = next;
        await renderPage({ scroll: true });
    }

    function openLightbox(button) {
        const full = button.dataset.full;
        if (!full) return;

        el.lightboxImage.src = full;
        el.lightboxImage.alt = button.querySelector('img')?.alt || '楼层图片';

        if (typeof el.lightbox.showModal === 'function') {
            el.lightbox.showModal();
        } else {
            el.lightbox.setAttribute('open', '');
        }
    }

    function closeLightbox() {
        if (el.lightbox.open && typeof el.lightbox.close === 'function') {
            el.lightbox.close();
        } else {
            el.lightbox.removeAttribute('open');
        }
    }

    function bindEvents() {
        if (eventsBound) return;
        eventsBound = true;

        el.search.addEventListener('input', onSearchInput);
        el.search.addEventListener('search', () => {
            state.query = el.search.value;
            window.clearTimeout(searchTimer);
            applyFilters();
        });
        el.search.addEventListener('keydown', onSearchEnter);
        el.search.addEventListener('focus', () => {
            ensureSearchIndex().catch(() => {});
        });

        if (el.filterToggle) {
            el.filterToggle.addEventListener('click', () => {
                setFilterExpanded(!el.filters.classList.contains('is-expanded'));
            });
        }

        el.opFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.op = button.dataset.op === '1';
            setSegment(el.opFilter, 'op', button.dataset.op);
            applyFilters({ immediate: true });
            collapseFilterPanel();
        });

        el.mediaFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.media = button.dataset.media;
            setSegment(el.mediaFilter, 'media', state.media);
            applyFilters({ immediate: true });
            collapseFilterPanel();
        });

        el.fromTrigger.addEventListener('click', () => {
            if (isTouchLike()) {
                openDateDialog('from');
                return;
            }
            try {
                el.fromDate.showPicker();
            } catch {
                el.fromDate.focus();
            }
        });

        el.toTrigger.addEventListener('click', () => {
            if (isTouchLike()) {
                openDateDialog('to');
                return;
            }
            try {
                el.toDate.showPicker();
            } catch {
                el.toDate.focus();
            }
        });

        el.fromDate.addEventListener('change', onDateChange);
        el.toDate.addEventListener('change', onDateChange);

        el.dateDialogConfirm?.addEventListener('click', () => applyDateDialog(false));
        el.dateDialogClear?.addEventListener('click', () => applyDateDialog(true));
        el.dateDialogCancel?.addEventListener('click', closeDateDialog);
        el.dateDialog?.addEventListener('click', (event) => {
            if (event.target === el.dateDialog) closeDateDialog();
        });
        el.dateDialog?.addEventListener('close', () => {
            dateTarget = null;
        });

        el.toTop?.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: prefersReducedMotion() ? 'auto' : 'smooth'
            });
        });
        window.addEventListener('scroll', updateToTop, { passive: true });
        updateToTop();

        el.resetFilters.addEventListener('click', () => {
            resetFilters();
            collapseFilterPanel();
        });

        el.floorGo.addEventListener('click', jumpToFloor);
        el.floorInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                jumpToFloor();
            }
        });

        el.prevPage.addEventListener('click', () => goToPage(state.page - 1));
        el.nextPage.addEventListener('click', () => goToPage(state.page + 1));

        el.pageNumbers.addEventListener('click', (event) => {
            const button = event.target.closest('[data-page]');
            if (button) goToPage(Number(button.dataset.page));
        });

        el.pageGo.addEventListener('click', () => {
            const value = Number(el.pageInput.value);
            if (Number.isFinite(value) && value >= 1) {
                goToPage(value);
            }
        });

        el.pageInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                el.pageGo.click();
            }
        });

        el.postList.addEventListener('click', (event) => {
            const button = event.target.closest('.post-image');
            if (button) openLightbox(button);
        });

        el.lightboxClose.addEventListener('click', closeLightbox);
        el.lightbox.addEventListener('click', (event) => {
            if (event.target === el.lightbox) closeLightbox();
        });
        el.lightbox.addEventListener('close', () => {
            el.lightboxImage.removeAttribute('src');
        });
    }

    async function init() {
        bindEvents();

        try {
            state.manifest = await fetchJSON(`data/${state.key}/manifest.json`, 'no-cache');
            const requestedPage = Number(new URL(window.location.href).searchParams.get('page'));
            state.page = Number.isFinite(requestedPage) && requestedPage >= 1
                ? Math.floor(requestedPage)
                : 1;
            state.page = clamp(state.page, 1, state.manifest.totalPages);
            await renderPage();

            if (state.manifest.stats.posts < 2000) {
                window.setTimeout(() => ensureSearchIndex().catch(() => {}), 1200);
            }
        } catch (error) {
            console.error(error);
            showError('存档读取失败', '请确认 data 目录与页面一起部署，然后重试。', () => init());
        }
    }

    init();
})();
