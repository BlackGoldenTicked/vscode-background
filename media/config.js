// @ts-check
/**
 * background 配置面板（webview 端）
 *
 * 外壳只构建一次；之后 header / quick / tabs / content / floatbar 各自只重绘自己的容器。
 * 输入类事件只改 state、不触发重渲染，避免输入框失焦、滑块拖动被打断。
 */
(function () {
    'use strict';

    const vscode = acquireVsCodeApi();
    const app = document.getElementById('app');
    const ICONS = window.KUBAI_ICONS || {};

    /** 区域图标 */
    const SECTION_ICONS = {
        editor: 'Code',
        fullscreen: 'Maximize',
        sidebar: 'Sidebar',
        auxiliarybar: 'Columns',
        panel: 'PanelBottom'
    };

    /** 透明度范围，与 package.json 的 schema 保持一致 */
    const OPACITY = { min: 0, max: 0.6, step: 0.05, fallback: 0.1 };

    const state = {
        /** 插件版本 */
        version: '',
        /** 完整配置 */
        config: null,
        /** 区域定义 */
        schema: [],
        /** 文案 */
        strings: {},
        /** 配置作用域 */
        scope: 'user',
        /** 预设列表 */
        presets: [],
        /** 当前选中的预设 id */
        selectedPreset: '',
        /** 当前区域 */
        active: '',
        /** 是否有未保存的修改 */
        dirty: false,
        /** 每张图片的样式面板是否展开 */
        expanded: {},
        /** 缩略图缓存：key -> src（空串表示失败） */
        thumbs: new Map(),
        /** 缩略图节点缓存：key -> img */
        thumbEls: new Map(),
        /** 等待请求的缩略图 */
        thumbPending: new Set(),
        /** 正在拖拽的行下标 */
        dragFrom: -1
    };

    // #region utils

    function t(key) {
        return state.strings[key] || key;
    }

    function esc(value) {
        return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (char) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
        });
    }

    /** 拼接 html 片段 */
    function h() {
        return Array.prototype.join.call(arguments, '');
    }

    function icon(name, cls) {
        const svg = ICONS[name];
        if (!svg) {
            return '';
        }
        return h('<span class="ic', cls ? ' ' + cls : '', '" aria-hidden="true">', svg, '</span>');
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function round(value, digits) {
        const factor = Math.pow(10, digits);
        return Math.round(value * factor) / factor;
    }

    function fmt(value) {
        const num = Number(value);
        return Number.isFinite(num) ? String(round(num, 2)) : '';
    }

    function toPairs(obj) {
        return Object.keys(obj || {}).map(function (key) {
            return { key: key, value: obj[key] };
        });
    }

    function post(message) {
        vscode.postMessage(message);
    }

    function metaOf(key) {
        return state.schema.find(function (n) {
            return n.key === key;
        });
    }

    function activeMeta() {
        return metaOf(state.active) || state.schema[0] || null;
    }

    function fieldOf(el) {
        const meta = metaOf(el.dataset.section);
        if (!meta) {
            return null;
        }
        return (
            meta.fields.find(function (f) {
                return f.key === el.dataset.key;
            }) || null
        );
    }

    // #endregion

    // #region dirty

    function markDirty() {
        if (state.dirty) {
            return;
        }
        state.dirty = true;
        post({ type: 'dirty', dirty: true });
        renderFloatbar();
        syncMenuState();
    }

    function clearDirty() {
        state.dirty = false;
        post({ type: 'dirty', dirty: false });
        renderFloatbar();
        syncMenuState();
    }

    // #endregion

    // #region toast

    function toast(message, level, action) {
        const box = app.querySelector('[data-role="toasts"]');
        if (!box || !message) {
            return;
        }

        const el = document.createElement('div');
        el.className = 'toast' + (level === 'warn' ? ' toast--warn' : level === 'error' ? ' toast--error' : '');
        el.innerHTML = h(icon(level ? 'CircleAlert' : 'CircleCheck'), '<span>', esc(message), '</span>');

        let closed = false;
        function close() {
            if (closed) {
                return;
            }
            closed = true;
            el.dataset.leaving = 'true';
            setTimeout(function () {
                el.remove();
            }, 220);
        }

        if (action) {
            const btn = document.createElement('button');
            btn.className = 'toast-action';
            btn.textContent = action.label;
            btn.addEventListener('click', function () {
                close();
                action.run();
            });
            el.appendChild(btn);
        }

        box.appendChild(el);
        while (box.children.length > 4) {
            box.firstElementChild.remove();
        }
        setTimeout(close, action ? 9000 : 3600);
    }

    // #endregion

    // #region thumbs

    let thumbTimer = null;

    /**
     * 请求单张缩略图，80ms 内的请求合并成一条消息
     */
    function requestThumb(key) {
        if (!key || state.thumbs.has(key) || state.thumbPending.has(key)) {
            return;
        }
        state.thumbPending.add(key);
        if (thumbTimer) {
            return;
        }
        thumbTimer = setTimeout(function () {
            thumbTimer = null;
            const images = Array.from(state.thumbPending);
            state.thumbPending.clear();
            if (images.length) {
                post({ type: 'thumbs', images: images });
            }
        }, 80);
    }

    function thumbImg(key) {
        const cached = state.thumbEls.get(key);
        if (cached && cached.isConnected) {
            // 同一个 key 出现在多行时，节点只能挂在一处，复制一份（浏览器仍有解码缓存）
            const clone = new Image();
            clone.alt = '';
            clone.decoding = 'async';
            clone.src = cached.src;
            return clone;
        }
        return cached;
    }

    function fillThumb(box) {
        const key = box.dataset.key || '';
        const src = state.thumbs.get(key);
        box.textContent = '';

        if (src) {
            const img = thumbImg(key);
            if (img) {
                box.appendChild(img);
                return;
            }
        }

        box.innerHTML = icon(src === '' ? 'CircleAlert' : 'Image', 'ic--lg');
    }

    function refreshThumbs(key) {
        app.querySelectorAll('[data-role="thumb"]').forEach(function (box) {
            if (box.dataset.key === key) {
                fillThumb(box);
            }
        });
    }

    function applyThumb(key, src) {
        if (!key) {
            return;
        }
        state.thumbs.set(key, src || '');

        if (src) {
            let img = state.thumbEls.get(key);
            if (!img) {
                img = new Image();
                img.alt = '';
                img.decoding = 'async';
                img.addEventListener('error', function () {
                    state.thumbs.set(key, '');
                    state.thumbEls.delete(key);
                    refreshThumbs(key);
                });
                state.thumbEls.set(key, img);
            }
            img.src = src;
        }

        refreshThumbs(key);
    }

    function requestThumbsOf(section) {
        const images = state.config[section].images || [];
        images.forEach(function (raw) {
            requestThumb((raw || '').trim());
        });
    }

    // #endregion

    // #region images

    /** styles 必须与 images 下标对齐 */
    function ensureStyles(sec) {
        if (!Array.isArray(sec.styles)) {
            sec.styles = [];
        }
        while (sec.styles.length < sec.images.length) {
            sec.styles.push({});
        }
        if (sec.styles.length > sec.images.length) {
            sec.styles.length = sec.images.length;
        }
    }

    function styleHolder(section, target, index) {
        const sec = state.config[section];
        if (target === 'section') {
            if (!sec.style || typeof sec.style !== 'object') {
                sec.style = {};
            }
            return sec.style;
        }
        ensureStyles(sec);
        if (!sec.styles[index] || typeof sec.styles[index] !== 'object') {
            sec.styles[index] = {};
        }
        return sec.styles[index];
    }

    function expandedKey(section, index) {
        return section + ':' + index;
    }

    function moveExpanded(section, from, to) {
        const total = (state.config[section].images || []).length;
        const flags = [];
        for (let i = 0; i < total; i++) {
            flags.push(state.expanded[expandedKey(section, i)] === true);
        }
        const moved = flags.splice(from, 1)[0];
        flags.splice(to, 0, moved);
        for (let i = 0; i < total; i++) {
            state.expanded[expandedKey(section, i)] = flags[i];
        }
    }

    function dropExpanded(section, index) {
        const total = (state.config[section].images || []).length;
        for (let i = index; i < total; i++) {
            state.expanded[expandedKey(section, i)] = state.expanded[expandedKey(section, i + 1)] === true;
        }
        delete state.expanded[expandedKey(section, total)];
    }

    function resetExpanded(section) {
        Object.keys(state.expanded).forEach(function (key) {
            if (key.indexOf(section + ':') === 0) {
                delete state.expanded[key];
            }
        });
    }

    function addImages(section, paths) {
        const sec = state.config[section];
        const before = sec.images.length;
        (paths || []).forEach(function (raw) {
            const value = String(raw || '').trim();
            if (value && sec.images.indexOf(value) < 0) {
                sec.images.push(value);
            }
        });
        ensureStyles(sec);
        if (sec.images.length === before) {
            return;
        }
        markDirty();
        renderImagesList(section);
        renderTabs();
        syncTiles();
    }

    function addEmptyImage(section) {
        const sec = state.config[section];
        sec.images.push('');
        ensureStyles(sec);
        markDirty();
        renderImagesList(section);
        renderTabs();
        syncTiles();

        const box = app.querySelector('[data-role="images"]');
        const inputs = box ? box.querySelectorAll('[data-role="image-path"]') : [];
        const last = inputs[inputs.length - 1];
        if (last) {
            last.focus();
        }
    }

    function removeImage(section, index) {
        const box = app.querySelector('[data-role="images"]');
        const row = box ? box.querySelector('[data-role="image"][data-index="' + index + '"]') : null;

        const done = function () {
            const sec = state.config[section];
            if (index >= sec.images.length) {
                return;
            }
            sec.images.splice(index, 1);
            ensureStyles(sec);
            dropExpanded(section, index);
            markDirty();
            renderImagesList(section);
            renderTabs();
            syncTiles();
        };

        if (!row || row.dataset.leaving === 'true') {
            if (!row) {
                done();
            }
            return;
        }
        row.dataset.leaving = 'true';
        setTimeout(done, 200);
    }

    function moveImage(section, from, to) {
        const sec = state.config[section];
        if (from === to || from < 0 || to < 0 || from >= sec.images.length || to >= sec.images.length) {
            return;
        }
        ensureStyles(sec);
        sec.images.splice(to, 0, sec.images.splice(from, 1)[0]);
        sec.styles.splice(to, 0, sec.styles.splice(from, 1)[0] || {});
        moveExpanded(section, from, to);
        markDirty();
        renderImagesList(section);
    }

    // #endregion

    // #region style block

    function styleBlockHtml(section, target, index, pairs) {
        const rows = pairs.length
            ? pairs
                  .map(function (pair) {
                      return h(
                          '<div class="style-row" data-role="style-row">',
                          '<input class="input input--mono" data-role="style-key" value="',
                          esc(pair.key),
                          '" placeholder="',
                          esc(t('property')),
                          '" spellcheck="false" />',
                          '<input class="input input--mono" data-role="style-value" value="',
                          esc(pair.value),
                          '" placeholder="',
                          esc(t('value')),
                          '" spellcheck="false" />',
                          '<button class="icon-btn icon-btn--danger" data-action="remove-style" title="',
                          esc(t('remove')),
                          '" aria-label="',
                          esc(t('remove')),
                          '">',
                          icon('X'),
                          '</button>',
                          '</div>'
                      );
                  })
                  .join('')
            : h('<p class="field-desc">', esc(t('noProperties')), '</p>');

        return h(
            '<div class="style-block" data-role="style-block" data-section="',
            esc(section),
            '" data-target="',
            esc(target),
            '" data-index="',
            index,
            '">',
            '<div class="style-rows">',
            rows,
            '</div>',
            '<button class="btn btn--ghost btn--sm" data-action="add-style">',
            icon('Plus'),
            esc(t('addProperty')),
            '</button>',
            '</div>'
        );
    }

    function readPairs(block) {
        const pairs = [];
        block.querySelectorAll('[data-role="style-row"]').forEach(function (row) {
            pairs.push({
                key: row.querySelector('[data-role="style-key"]').value,
                value: row.querySelector('[data-role="style-value"]').value
            });
        });
        return pairs;
    }

    function writeHolder(holder, pairs) {
        const next = {};
        pairs.forEach(function (pair) {
            const key = (pair.key || '').trim();
            if (key) {
                next[key] = pair.value === undefined || pair.value === null ? '' : String(pair.value);
            }
        });
        Object.keys(holder).forEach(function (key) {
            delete holder[key];
        });
        Object.assign(holder, next);
        return next;
    }

    function syncStyleBlock(block) {
        const next = writeHolder(
            styleHolder(block.dataset.section, block.dataset.target, Number(block.dataset.index)),
            readPairs(block)
        );

        if (block.dataset.target === 'image') {
            const row = block.closest('[data-role="image"]');
            const toggle = row ? row.querySelector('.img-style-toggle') : null;
            if (toggle) {
                toggle.dataset.has = Object.keys(next).length ? 'true' : 'false';
            }
        }

        markDirty();
    }

    function rerenderBlock(block, pairs) {
        const section = block.dataset.section;
        const target = block.dataset.target;
        const index = Number(block.dataset.index);

        writeHolder(styleHolder(section, target, index), pairs);
        markDirty();

        const wrap = document.createElement('div');
        wrap.innerHTML = styleBlockHtml(section, target, index, pairs);
        const el = wrap.firstElementChild;
        block.replaceWith(el);
        return el;
    }

    function addStyle(block) {
        const pairs = readPairs(block);
        pairs.push({ key: '', value: '' });
        const el = rerenderBlock(block, pairs);
        const keys = el.querySelectorAll('[data-role="style-key"]');
        const last = keys[keys.length - 1];
        if (last) {
            last.focus();
        }
    }

    function removeStyle(row) {
        const block = row.closest('[data-role="style-block"]');
        if (!block) {
            return;
        }
        const rows = Array.prototype.slice.call(block.querySelectorAll('[data-role="style-row"]'));
        const index = rows.indexOf(row);
        if (index < 0) {
            return;
        }
        const pairs = readPairs(block);
        pairs.splice(index, 1);
        rerenderBlock(block, pairs);
    }

    // #endregion

    // #region render

    function skeleton(count, height) {
        let out = '';
        for (let i = 0; i < count; i++) {
            out += h('<div class="skeleton" style="height:', height, 'px"></div>');
        }
        return out;
    }

    function buildShell() {
        app.innerHTML = h(
            '<header class="header" data-role="header">',
            '<div class="brand"><span class="ic-box">',
            icon('Palette', 'ic--lg'),
            '</span><div class="brand-text">',
            '<div class="skeleton" style="width:120px;height:14px"></div>',
            '<div class="skeleton" style="width:84px;height:10px;margin-top:6px"></div>',
            '</div></div>',
            '</header>',
            '<div data-role="notice"></div>',
            '<section class="quick" data-role="quick"><div class="tiles">',
            skeleton(5, 78),
            '</div></section>',
            '<nav class="tabs" data-role="tabs" role="tablist"></nav>',
            '<main class="content" data-role="content"><div class="fields">',
            skeleton(4, 64),
            '</div></main>',
            '<div class="floatbar" data-role="floatbar" data-show="false"></div>',
            '<div class="toasts" data-role="toasts"></div>'
        );
    }

    function menuItem(action, ic, label, disabled, danger) {
        return h(
            '<button class="menu-item',
            danger ? ' menu-item--danger' : '',
            '" role="menuitem" data-action="',
            action,
            '"',
            disabled ? ' disabled' : '',
            '>',
            icon(ic),
            '<span>',
            esc(label),
            '</span></button>'
        );
    }

    function renderHeader() {
        const box = app.querySelector('[data-role="header"]');
        if (!box) {
            return;
        }
        const enabled = state.config.enabled !== false;
        const hasPreset = !!state.selectedPreset;

        box.innerHTML = h(
            '<div class="brand">',
            '<span class="ic-box">',
            icon('Palette', 'ic--lg'),
            '</span>',
            '<div class="brand-text">',
            '<h1 class="brand-title">',
            esc(t('title')),
            '</h1>',
            '<div class="brand-sub">',
            '<span class="status-dot" data-on="',
            enabled ? 'true' : 'false',
            '"></span>',
            '<span data-role="status-text">',
            esc(enabled ? t('statusOn') : t('statusOff')),
            '</span>',
            state.version ? h('<span>·</span><span class="num">v', esc(state.version), '</span>') : '',
            '</div></div></div>',
            '<div class="header-actions">',
            '<label class="switch" title="',
            esc(t('enabledHint')),
            '">',
            '<input type="checkbox" data-role="enabled"',
            enabled ? ' checked' : '',
            ' aria-label="',
            esc(t('enabled')),
            '" />',
            '<span class="switch-track"></span>',
            '<span class="switch-label">',
            esc(t('enabled')),
            '</span></label>',
            '<select class="select select--auto" data-role="scope" aria-label="',
            esc(t('scope')),
            '">',
            '<option value="user"',
            state.scope === 'user' ? ' selected' : '',
            '>',
            esc(t('scopeUser')),
            '</option>',
            '<option value="workspace"',
            state.scope === 'workspace' ? ' selected' : '',
            '>',
            esc(t('scopeWorkspace')),
            '</option></select>',
            '<select class="select select--auto" data-role="preset" aria-label="',
            esc(t('presets')),
            '"',
            state.presets.length ? '' : ' disabled',
            '>',
            '<option value="">',
            esc(t('presetSelect')),
            '</option>',
            state.presets
                .map(function (item) {
                    return h(
                        '<option value="',
                        esc(item.id),
                        '"',
                        item.id === state.selectedPreset ? ' selected' : '',
                        '>',
                        esc(item.name),
                        '</option>'
                    );
                })
                .join(''),
            '</select>',
            '<div class="menu-wrap">',
            '<button class="icon-btn" data-action="menu" aria-haspopup="true" title="',
            esc(t('moreActions')),
            '" aria-label="',
            esc(t('moreActions')),
            '">',
            icon('MoreHorizontal'),
            '</button>',
            '<div class="menu" data-role="menu" role="menu">',
            menuItem('preset-save', 'BookmarkPlus', t('presetSave')),
            menuItem('preset-rename', 'Pencil', t('presetRename'), !hasPreset),
            menuItem('preset-delete', 'Trash', t('presetDelete'), !hasPreset, true),
            '<div class="menu-sep"></div>',
            menuItem('reset', 'RotateCcw', t('reset')),
            menuItem('discard', 'Undo', t('discard'), !state.dirty),
            '<div class="menu-sep"></div>',
            menuItem('open-settings', 'Settings', t('openSettings')),
            '</div></div>',
            '</div>'
        );
    }

    function renderNotice() {
        const box = app.querySelector('[data-role="notice"]');
        if (!box) {
            return;
        }
        const enabled = state.config.enabled !== false;
        box.innerHTML = enabled
            ? ''
            : h('<div class="notice">', icon('EyeOff'), '<span>', esc(t('disabledHint')), '</span></div>');
    }

    function syncEnabledUI() {
        const enabled = state.config.enabled !== false;
        const dot = app.querySelector('.status-dot');
        const text = app.querySelector('[data-role="status-text"]');
        if (dot) {
            dot.dataset.on = enabled ? 'true' : 'false';
        }
        if (text) {
            text.textContent = enabled ? t('statusOn') : t('statusOff');
        }
        renderNotice();
    }

    function readOpacity(section) {
        const sec = state.config[section];
        if (typeof sec.opacity === 'number') {
            return clamp(sec.opacity, OPACITY.min, OPACITY.max);
        }
        const raw = Number(sec.style && sec.style.opacity);
        return Number.isFinite(raw) ? clamp(raw, OPACITY.min, OPACITY.max) : OPACITY.fallback;
    }

    function writeOpacity(section, value) {
        const sec = state.config[section];
        const next = round(clamp(Number(value) || 0, OPACITY.min, OPACITY.max), 2);
        if (typeof sec.opacity === 'number') {
            sec.opacity = next;
            return;
        }
        if (!sec.style || typeof sec.style !== 'object') {
            sec.style = {};
        }
        sec.style.opacity = String(next);
    }

    function tileHtml(meta) {
        const count = (state.config[meta.key].images || []).length;
        const opacity = readOpacity(meta.key);

        return h(
            '<div class="tile" role="button" tabindex="0" data-action="tile" data-section="',
            esc(meta.key),
            '" data-active="',
            meta.key === state.active ? 'true' : 'false',
            '">',
            '<div class="tile-head">',
            icon(SECTION_ICONS[meta.key] || 'Sliders'),
            '<span class="tile-name">',
            esc(meta.label),
            '</span></div>',
            '<div class="tile-meta">',
            '<span><b class="num" data-role="tile-count">',
            count,
            '</b> ',
            esc(t('imagesUnit')),
            '</span>',
            '<b class="num" data-role="tile-opacity">',
            esc(fmt(opacity)),
            '</b></div>',
            '<input type="range" class="slider tile-slider" data-role="tile-slider" data-section="',
            esc(meta.key),
            '" min="',
            OPACITY.min,
            '" max="',
            OPACITY.max,
            '" step="',
            OPACITY.step,
            '" value="',
            opacity,
            '" aria-label="',
            esc(meta.label),
            '" />',
            '</div>'
        );
    }

    function renderQuick() {
        const box = app.querySelector('[data-role="quick"]');
        if (!box) {
            return;
        }
        box.innerHTML = h(
            '<h2 class="section-title">',
            icon('LayoutDashboard'),
            esc(t('quickTitle')),
            '</h2>',
            '<div class="tiles">',
            state.schema.map(tileHtml).join(''),
            '</div>'
        );
    }

    function syncTiles() {
        state.schema.forEach(function (meta) {
            const tile = app.querySelector('.tile[data-section="' + meta.key + '"]');
            if (!tile) {
                return;
            }
            tile.dataset.active = meta.key === state.active ? 'true' : 'false';

            const count = tile.querySelector('[data-role="tile-count"]');
            if (count) {
                count.textContent = String((state.config[meta.key].images || []).length);
            }

            const opacity = readOpacity(meta.key);
            const label = tile.querySelector('[data-role="tile-opacity"]');
            if (label) {
                label.textContent = fmt(opacity);
            }
            const slider = tile.querySelector('[data-role="tile-slider"]');
            if (slider && document.activeElement !== slider) {
                slider.value = String(opacity);
            }
        });
    }

    function renderTabs() {
        const box = app.querySelector('[data-role="tabs"]');
        if (!box) {
            return;
        }
        box.innerHTML = state.schema
            .map(function (meta) {
                const count = (state.config[meta.key].images || []).length;
                const active = meta.key === state.active;
                return h(
                    '<button class="tab" role="tab" aria-selected="',
                    active ? 'true' : 'false',
                    '" data-action="tab" data-section="',
                    esc(meta.key),
                    '" data-active="',
                    active ? 'true' : 'false',
                    '">',
                    icon(SECTION_ICONS[meta.key] || 'Sliders'),
                    esc(meta.label),
                    count ? h('<span class="tab-count num">', count, '</span>') : '',
                    '</button>'
                );
            })
            .join('');
    }

    function descHtml(field) {
        return field.desc ? h('<p class="field-desc">', esc(field.desc), '</p>') : '';
    }

    function booleanFieldHtml(section, field, checked) {
        return h(
            '<div class="field field--switch" data-role="field" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '">',
            '<div class="field-head">',
            '<span class="field-label">',
            esc(field.label),
            '</span>',
            '<label class="switch ml-auto">',
            '<input type="checkbox" data-role="field-boolean" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '"',
            checked ? ' checked' : '',
            ' aria-label="',
            esc(field.label),
            '" />',
            '<span class="switch-track"></span>',
            '</label></div>',
            descHtml(field),
            '</div>'
        );
    }

    function numberFieldHtml(section, field, value) {
        const num = Number.isFinite(Number(value)) ? Number(value) : 0;
        const attrs = h(
            ' data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '"',
            field.min !== undefined ? ' min="' + field.min + '"' : '',
            field.max !== undefined ? ' max="' + field.max + '"' : '',
            field.step !== undefined ? ' step="' + field.step + '"' : ''
        );

        return h(
            '<div class="field" data-role="field" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '">',
            '<div class="field-head">',
            '<span class="field-label">',
            esc(field.label),
            '</span>',
            '<span class="field-value num" data-role="field-value">',
            esc(fmt(num)),
            '</span></div>',
            '<div class="field-row">',
            field.slider
                ? h(
                      '<input type="range" class="slider" data-role="field-slider"',
                      attrs,
                      ' value="',
                      num,
                      '" aria-label="',
                      esc(field.label),
                      '" />'
                  )
                : '',
            '<input type="number" class="input input--num" data-role="field-number"',
            attrs,
            ' value="',
            num,
            '" aria-label="',
            esc(field.label),
            '" />',
            '</div>',
            descHtml(field),
            '</div>'
        );
    }

    function textFieldHtml(section, field, value) {
        const listId = 'dl-' + section + '-' + field.key;
        const options = (field.suggestions || [])
            .map(function (item) {
                return h('<option value="', esc(item), '"></option>');
            })
            .join('');

        return h(
            '<div class="field" data-role="field" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '">',
            '<div class="field-head"><span class="field-label">',
            esc(field.label),
            '</span></div>',
            '<input class="input" data-role="field-text" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '" value="',
            esc(value),
            '" list="',
            esc(listId),
            '" spellcheck="false" aria-label="',
            esc(field.label),
            '" />',
            options ? h('<datalist id="', esc(listId), '">', options, '</datalist>') : '',
            descHtml(field),
            '</div>'
        );
    }

    function styleMapFieldHtml(section, field, value) {
        return h(
            '<div class="field field--wide" data-role="field" data-section="',
            esc(section),
            '" data-key="',
            esc(field.key),
            '">',
            '<div class="field-head"><span class="field-label">',
            esc(field.label),
            '</span></div>',
            styleBlockHtml(section, 'section', -1, toPairs(value)),
            descHtml(field),
            '</div>'
        );
    }

    function fieldHtml(section, field) {
        const value = state.config[section][field.key];
        switch (field.type) {
            case 'boolean':
                return booleanFieldHtml(section, field, value === true);
            case 'number':
                return numberFieldHtml(section, field, value);
            case 'text':
                return textFieldHtml(section, field, value);
            case 'styleMap':
                return styleMapFieldHtml(section, field, value);
            default:
                return '';
        }
    }

    function imageRowHtml(section, raw, index, total) {
        const styles = (state.config[section].styles || [])[index] || {};
        const pairs = toPairs(styles);
        const open = state.expanded[expandedKey(section, index)] === true;
        const path = raw || '';

        return h(
            '<div class="img-row" data-role="image" data-section="',
            esc(section),
            '" data-index="',
            index,
            '" draggable="true">',
            '<div class="img-thumb" data-role="thumb" data-key="',
            esc(path.trim()),
            '" title="',
            esc(t('dragHint')),
            '"></div>',
            '<div class="img-body">',
            '<input class="input input--mono img-path" data-role="image-path" data-section="',
            esc(section),
            '" data-index="',
            index,
            '" value="',
            esc(path),
            '" placeholder="',
            esc(t('addUrl')),
            '" spellcheck="false" aria-label="',
            esc(t('images')),
            '" />',
            open ? styleBlockHtml(section, 'image', index, pairs) : '',
            '</div>',
            '<div class="img-actions">',
            '<button class="icon-btn img-style-toggle" data-action="toggle-style" data-has="',
            pairs.length ? 'true' : 'false',
            '" title="',
            esc(t('perImageStyle')),
            '" aria-label="',
            esc(t('perImageStyle')),
            '">',
            icon('Palette'),
            '</button>',
            '<button class="icon-btn" data-action="move-up"',
            index === 0 ? ' disabled' : '',
            ' title="',
            esc(t('moveUp')),
            '" aria-label="',
            esc(t('moveUp')),
            '">',
            icon('ArrowUp'),
            '</button>',
            '<button class="icon-btn" data-action="move-down"',
            index === total - 1 ? ' disabled' : '',
            ' title="',
            esc(t('moveDown')),
            '" aria-label="',
            esc(t('moveDown')),
            '">',
            icon('ArrowDown'),
            '</button>',
            '<button class="icon-btn icon-btn--danger" data-action="remove-image" title="',
            esc(t('remove')),
            '" aria-label="',
            esc(t('remove')),
            '">',
            icon('Trash'),
            '</button>',
            '</div></div>'
        );
    }

    function imagesHtml(section) {
        const images = state.config[section].images || [];
        if (!images.length) {
            return h(
                '<div class="empty">',
                '<span class="ic-box">',
                icon('Images', 'ic--lg'),
                '</span>',
                '<span>',
                esc(t('noImages')),
                '</span></div>'
            );
        }
        return images
            .map(function (raw, index) {
                return imageRowHtml(section, raw, index, images.length);
            })
            .join('');
    }

    function renderImagesList(section) {
        const box = app.querySelector('[data-role="images"]');
        if (!box || box.dataset.section !== section) {
            return;
        }
        box.innerHTML = imagesHtml(section);
        box.querySelectorAll('[data-role="thumb"]').forEach(fillThumb);
        requestThumbsOf(section);
    }

    function renderContent() {
        const box = app.querySelector('[data-role="content"]');
        const meta = activeMeta();
        if (!box || !meta) {
            return;
        }

        const imagesField = meta.fields.find(function (f) {
            return f.type === 'images';
        });
        const rest = meta.fields.filter(function (f) {
            return f.type !== 'images';
        });

        box.innerHTML = h(
            '<div class="panel-head">',
            '<h2 class="panel-title"><span class="ic-box">',
            icon(SECTION_ICONS[meta.key] || 'Sliders'),
            '</span>',
            esc(meta.label),
            '</h2>',
            '<p class="panel-desc">',
            esc(meta.desc),
            '</p></div>',
            '<div class="group">',
            '<div class="group-head">',
            '<h3 class="group-title">',
            esc(imagesField ? imagesField.label : t('images')),
            '</h3>',
            '<div class="group-actions">',
            '<button class="btn btn--sm" data-action="pick-file" data-section="',
            esc(meta.key),
            '">',
            icon('ImagePlus'),
            esc(t('addImages')),
            '</button>',
            '<button class="btn btn--sm" data-action="pick-folder" data-section="',
            esc(meta.key),
            '">',
            icon('FolderPlus'),
            esc(t('addFolder')),
            '</button>',
            '<button class="btn btn--sm btn--ghost" data-action="add-url" data-section="',
            esc(meta.key),
            '">',
            icon('Link'),
            esc(t('addUrl')),
            '</button></div></div>',
            imagesField && imagesField.desc
                ? h('<p class="field-desc group-desc">', esc(imagesField.desc), '</p>')
                : '',
            '<div class="images" data-role="images" data-section="',
            esc(meta.key),
            '">',
            imagesHtml(meta.key),
            '</div>',
            '<div class="dropzone" role="button" tabindex="0" data-action="pick-file" data-section="',
            esc(meta.key),
            '">',
            icon('Upload', 'ic--lg'),
            '<div class="dropzone-hint"><span>',
            esc(t('dropHint')),
            '</span><small>',
            esc(t('dropSub')),
            '</small></div></div>',
            '</div>',
            '<div class="group">',
            '<div class="group-head"><h3 class="group-title">',
            esc(t('paramsTitle')),
            '</h3></div>',
            '<div class="fields">',
            rest
                .map(function (field) {
                    return fieldHtml(meta.key, field);
                })
                .join(''),
            '</div></div>'
        );

        box.querySelectorAll('[data-role="thumb"]').forEach(fillThumb);
        requestThumbsOf(meta.key);
    }

    function renderFloatbar() {
        const box = app.querySelector('[data-role="floatbar"]');
        if (!box) {
            return;
        }
        box.dataset.show = state.dirty ? 'true' : 'false';
        box.innerHTML = h(
            '<div class="floatbar-text">',
            icon('CircleAlert'),
            '<span>',
            esc(t('unsaved')),
            '</span></div>',
            '<div class="floatbar-actions">',
            '<button class="btn btn--ghost btn--sm" data-action="discard">',
            esc(t('discard')),
            '</button>',
            '<button class="btn btn--secondary btn--sm" data-action="save">',
            icon('Save'),
            esc(t('save')),
            '</button>',
            '<button class="btn btn--primary btn--sm" data-action="apply">',
            icon('RotateCw'),
            esc(t('saveAndApply')),
            '</button></div>'
        );
    }

    function renderAll() {
        if (!state.config) {
            return;
        }
        renderHeader();
        renderNotice();
        renderQuick();
        renderTabs();
        renderContent();
        renderFloatbar();
    }

    function syncMenuState() {
        const menu = app.querySelector('[data-role="menu"]');
        if (!menu) {
            return;
        }
        const has = !!state.selectedPreset;
        const rename = menu.querySelector('[data-action="preset-rename"]');
        const remove = menu.querySelector('[data-action="preset-delete"]');
        const discard = menu.querySelector('[data-action="discard"]');
        if (rename) {
            rename.disabled = !has;
        }
        if (remove) {
            remove.disabled = !has;
        }
        if (discard) {
            discard.disabled = !state.dirty;
        }
    }

    function setMenu(open) {
        const menu = app.querySelector('[data-role="menu"]');
        if (menu) {
            menu.dataset.open = open ? 'true' : 'false';
        }
    }

    function setActive(key) {
        if (!key || key === state.active || !metaOf(key)) {
            return;
        }
        state.active = key;
        renderTabs();
        renderContent();
        syncTiles();
    }

    // #endregion

    // #region actions

    function setLoading(action) {
        app.querySelectorAll('.floatbar [data-action]').forEach(function (btn) {
            if (btn.dataset.action !== 'save' && btn.dataset.action !== 'apply') {
                return;
            }
            if (action && btn.dataset.action === action) {
                btn.dataset.loading = 'true';
            } else {
                delete btn.dataset.loading;
            }
        });
    }

    function submit(apply) {
        if (!state.config) {
            return;
        }
        setLoading(apply ? 'apply' : 'save');
        post({ type: apply ? 'apply' : 'save', scope: state.scope, config: state.config });
    }

    function syncNumberUI(section, key, value, source) {
        const box = app.querySelector('[data-role="field"][data-section="' + section + '"][data-key="' + key + '"]');
        if (!box) {
            return;
        }
        const slider = box.querySelector('[data-role="field-slider"]');
        const number = box.querySelector('[data-role="field-number"]');
        const label = box.querySelector('[data-role="field-value"]');
        if (slider && slider !== source) {
            slider.value = String(value);
        }
        if (number && number !== source) {
            number.value = String(value);
        }
        if (label) {
            label.textContent = fmt(value);
        }
    }

    function syncOpacityInputs(section, value) {
        syncNumberUI(section, 'opacity', value, null);

        app.querySelectorAll(
            '[data-role="style-block"][data-section="' + section + '"][data-target="section"]'
        ).forEach(function (block) {
            block.querySelectorAll('[data-role="style-row"]').forEach(function (row) {
                const key = row.querySelector('[data-role="style-key"]');
                if (key && key.value.trim() === 'opacity') {
                    row.querySelector('[data-role="style-value"]').value = String(value);
                }
            });
        });
    }

    function onNumberInput(el) {
        const value = Number(el.value);
        if (!Number.isFinite(value)) {
            return;
        }
        state.config[el.dataset.section][el.dataset.key] = value;
        markDirty();
        syncNumberUI(el.dataset.section, el.dataset.key, value, el);
        if (el.dataset.key === 'opacity') {
            syncTiles();
        }
    }

    function onNumberCommit(el) {
        const field = fieldOf(el);
        if (!field) {
            return;
        }
        const section = el.dataset.section;
        const key = el.dataset.key;

        let value = Number(el.value);
        if (!Number.isFinite(value)) {
            value = Number(state.config[section][key]);
        }
        if (!Number.isFinite(value)) {
            value = field.min !== undefined ? field.min : 0;
        }

        const min = field.min !== undefined ? field.min : -Infinity;
        const max = field.max !== undefined ? field.max : Infinity;
        const clamped = clamp(value, min, max);

        if (clamped !== value && Number.isFinite(min) && Number.isFinite(max)) {
            toast(t('rangeClamped').replace('{0}', String(min)).replace('{1}', String(max)), 'warn');
        }

        state.config[section][key] = clamped;
        el.value = String(clamped);
        markDirty();
        syncNumberUI(section, key, clamped, el);
        if (key === 'opacity') {
            syncTiles();
        }
    }

    function onTileSlider(el) {
        const section = el.dataset.section;
        const value = round(clamp(Number(el.value) || 0, OPACITY.min, OPACITY.max), 2);
        writeOpacity(section, value);
        markDirty();

        const tile = el.closest('.tile');
        const label = tile ? tile.querySelector('[data-role="tile-opacity"]') : null;
        if (label) {
            label.textContent = fmt(value);
        }
        syncOpacityInputs(section, value);
    }

    function onImagePath(el) {
        const section = el.dataset.section;
        const index = Number(el.dataset.index);
        const sec = state.config[section];
        if (!sec || index >= sec.images.length) {
            return;
        }

        const value = el.value;
        sec.images[index] = value;
        markDirty();

        const row = el.closest('[data-role="image"]');
        const thumb = row ? row.querySelector('[data-role="thumb"]') : null;
        if (thumb) {
            thumb.dataset.key = value.trim();
            fillThumb(thumb);
            requestThumb(value.trim());
        }
    }

    function onPresetChange(el) {
        state.selectedPreset = el.value;
        if (el.value) {
            post({ type: 'preset:apply', id: el.value, scope: state.scope });
        }
        syncMenuState();
    }

    // #endregion

    // #region events

    app.addEventListener('click', function (event) {
        const target = event.target;
        if (!target.closest) {
            return;
        }

        // 卡片式开关：点整张卡片都能切换
        const card = target.closest('.field--switch');
        if (card) {
            if (!target.closest('.switch')) {
                const input = card.querySelector('input[type="checkbox"]');
                if (input) {
                    input.checked = !input.checked;
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
            return;
        }

        const el = target.closest('[data-action]');
        if (!el || el.disabled) {
            return;
        }

        const action = el.dataset.action;
        const section = el.dataset.section || state.active;
        const row = el.closest('[data-role="image"]');
        const index = row ? Number(row.dataset.index) : -1;

        switch (action) {
            case 'menu':
                setMenu(el.parentElement.querySelector('[data-role="menu"]').dataset.open !== 'true');
                break;

            case 'tab':
            case 'tile':
                if (target.closest('.tile-slider')) {
                    return;
                }
                setActive(el.dataset.section);
                break;

            case 'toggle-style':
                state.expanded[expandedKey(row.dataset.section, index)] =
                    !state.expanded[expandedKey(row.dataset.section, index)];
                renderImagesList(row.dataset.section);
                break;

            case 'move-up':
                moveImage(row.dataset.section, index, index - 1);
                break;

            case 'move-down':
                moveImage(row.dataset.section, index, index + 1);
                break;

            case 'remove-image':
                removeImage(row.dataset.section, index);
                break;

            case 'add-style':
                addStyle(el.closest('[data-role="style-block"]'));
                break;

            case 'remove-style':
                removeStyle(el.closest('[data-role="style-row"]'));
                break;

            case 'pick-file':
                post({ type: 'pick', section: section, kind: 'file' });
                break;

            case 'pick-folder':
                post({ type: 'pick', section: section, kind: 'folder' });
                break;

            case 'add-url':
                addEmptyImage(section);
                break;

            case 'reset':
                setMenu(false);
                post({ type: 'reset', section: state.active });
                break;

            case 'discard':
                setMenu(false);
                post({ type: 'reload' });
                break;

            case 'save':
                submit(false);
                break;

            case 'apply':
                submit(true);
                break;

            case 'open-settings':
                setMenu(false);
                post({ type: 'openSettings' });
                break;

            case 'preset-save':
                setMenu(false);
                post({ type: 'preset:save', config: state.config });
                break;

            case 'preset-rename':
                setMenu(false);
                post({ type: 'preset:rename', id: state.selectedPreset });
                break;

            case 'preset-delete':
                setMenu(false);
                post({ type: 'preset:delete', id: state.selectedPreset });
                break;

            default:
                break;
        }
    });

    app.addEventListener('input', function (event) {
        const el = event.target;
        const role = el.dataset ? el.dataset.role : '';

        switch (role) {
            case 'field-text':
                state.config[el.dataset.section][el.dataset.key] = el.value;
                markDirty();
                break;

            case 'field-number':
            case 'field-slider':
                onNumberInput(el);
                break;

            case 'tile-slider':
                onTileSlider(el);
                break;

            case 'image-path':
                onImagePath(el);
                break;

            case 'style-key':
            case 'style-value': {
                const block = el.closest('[data-role="style-block"]');
                if (block) {
                    syncStyleBlock(block);
                }
                break;
            }

            default:
                break;
        }
    });

    app.addEventListener('change', function (event) {
        const el = event.target;
        const role = el.dataset ? el.dataset.role : '';

        switch (role) {
            case 'enabled':
                state.config.enabled = el.checked;
                syncEnabledUI();
                markDirty();
                break;

            case 'scope':
                state.scope = el.value === 'workspace' ? 'workspace' : 'user';
                break;

            case 'preset':
                onPresetChange(el);
                break;

            case 'field-boolean':
                state.config[el.dataset.section][el.dataset.key] = el.checked;
                markDirty();
                break;

            case 'field-number':
                onNumberCommit(el);
                break;

            default:
                break;
        }
    });

    document.addEventListener('click', function (event) {
        if (!event.target.closest || !event.target.closest('.menu-wrap')) {
            setMenu(false);
        }
    });

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            setMenu(false);
            return;
        }

        if ((event.metaKey || event.ctrlKey) && (event.key === 's' || event.key === 'S')) {
            event.preventDefault();
            submit(false);
            return;
        }

        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }
        const target = event.target;
        if (!target.closest || target.closest('input, select, textarea, button')) {
            return;
        }
        const el = target.closest('[role="button"]');
        if (el) {
            event.preventDefault();
            el.click();
        }
    });

    // 拖拽排序：按住输入框时不要启动拖拽，否则会抢走文字选择
    app.addEventListener('mousedown', function (event) {
        const row = event.target.closest ? event.target.closest('[data-role="image"]') : null;
        if (row) {
            row.draggable = !event.target.closest('input, textarea, button');
        }
    });

    app.addEventListener('dragstart', function (event) {
        const row = event.target.closest ? event.target.closest('[data-role="image"]') : null;
        if (!row) {
            return;
        }
        state.dragFrom = Number(row.dataset.index);
        row.dataset.dragging = 'true';
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(state.dragFrom));
        }
    });

    app.addEventListener('dragover', function (event) {
        if (state.dragFrom < 0) {
            return;
        }
        const row = event.target.closest ? event.target.closest('[data-role="image"]') : null;
        if (!row) {
            return;
        }
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move';
        }
        app.querySelectorAll('[data-role="image"][data-drop="true"]').forEach(function (el) {
            if (el !== row) {
                delete el.dataset.drop;
            }
        });
        row.dataset.drop = 'true';
    });

    app.addEventListener('dragleave', function (event) {
        const row = event.target.closest ? event.target.closest('[data-role="image"]') : null;
        if (row && (!event.relatedTarget || !row.contains(event.relatedTarget))) {
            delete row.dataset.drop;
        }
    });

    function endDrag() {
        state.dragFrom = -1;
        app.querySelectorAll('[data-role="image"]').forEach(function (el) {
            delete el.dataset.dragging;
            delete el.dataset.drop;
        });
    }

    app.addEventListener('drop', function (event) {
        if (state.dragFrom < 0) {
            return;
        }
        const row = event.target.closest ? event.target.closest('[data-role="image"]') : null;
        if (!row) {
            return;
        }
        event.preventDefault();
        const from = state.dragFrom;
        const to = Number(row.dataset.index);
        endDrag();
        if (from !== to) {
            moveImage(state.active, from, to);
        }
    });

    app.addEventListener('dragend', endDrag);

    // 阻止把系统文件拖进 webview 导致整页跳转
    window.addEventListener('dragover', function (event) {
        event.preventDefault();
    });
    window.addEventListener('drop', function (event) {
        event.preventDefault();
    });

    window.addEventListener(
        'scroll',
        function () {
            const header = app.querySelector('[data-role="header"]');
            if (header) {
                header.dataset.scrolled = window.scrollY > 4 ? 'true' : 'false';
            }
        },
        { passive: true }
    );

    // #endregion

    // #region messages

    window.addEventListener('message', function (event) {
        const msg = event.data || {};

        switch (msg.type) {
            case 'init':
                state.version = msg.version || '';
                state.config = msg.config;
                state.schema = msg.schema || [];
                state.strings = msg.strings || {};
                state.scope = msg.scope === 'workspace' ? 'workspace' : 'user';
                state.presets = msg.presets || [];
                state.active = state.schema.length ? state.schema[0].key : '';
                state.dirty = false;
                renderAll();
                break;

            case 'sync':
                state.config = msg.config;
                resetExpanded(state.active);
                clearDirty();
                setLoading(null);
                renderAll();
                break;

            case 'resetSection':
                if (!state.config || !msg.value) {
                    break;
                }
                state.config[msg.section] = msg.value;
                resetExpanded(msg.section);
                markDirty();
                renderTabs();
                if (msg.section === state.active) {
                    renderContent();
                }
                syncTiles();
                break;

            case 'picked':
                if (state.config && metaOf(msg.section)) {
                    addImages(msg.section, msg.paths || []);
                }
                break;

            case 'thumb':
                applyThumb(msg.key, msg.src);
                break;

            case 'presets':
                state.presets = msg.presets || [];
                if (
                    !state.presets.some(function (item) {
                        return item.id === state.selectedPreset;
                    })
                ) {
                    state.selectedPreset = '';
                }
                renderHeader();
                break;

            case 'saved':
                clearDirty();
                setLoading(null);
                break;

            case 'notify':
                toast(msg.message, msg.level);
                if (msg.level === 'error') {
                    setLoading(null);
                }
                break;

            case 'externalChange':
                toast(t('externalChange'), 'warn', {
                    label: t('reload'),
                    run: function () {
                        post({ type: 'reload' });
                    }
                });
                break;

            default:
                break;
        }
    });

    // #endregion

    buildShell();
    post({ type: 'ready' });
})();
