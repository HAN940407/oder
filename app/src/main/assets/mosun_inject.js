(function () {
    'use strict';

    const table = document.querySelector('.table-container table');
    if (!table) return;

    const STORAGE_KEY = 'mosun_tablet_mode_enabled';
    const ZONE_STORAGE_KEY = 'mosun_tablet_table_zones_v1';
    const WAKE_STORAGE_KEY = 'mosun_tablet_keep_awake';
    const AUTO_SEAT_KEY = 'mosun_tablet_auto_seat_enabled';
    const STAFF_NOTE_KEY = 'mosun_tablet_staff_notes_v1';
    const HIDE_CANCEL_KEY = 'mosun_tablet_hide_cancelled';
    const SOUND_ALERT_KEY = 'mosun_tablet_sound_alert';
    const GUEST_HIST_KEY = 'mosun_tablet_guest_history_v1';
    const SEAT_START_KEY = 'mosun_tablet_seat_start_mode';
    const VIEW_STATE_KEY = 'mosun_tablet_view_state_v1';
    const NAV_QUEUE_KEY = 'mosun_tablet_nav_queue_v1';
    const TOOLS_COLLAPSE_KEY = 'mosun_tablet_tools_collapsed';
    let autoSeatEnabled = true;
    let hideCancelled = true;
    let soundAlertEnabled = true;
    let toolsCollapsed = false;
    let seatStartMode = 'AUTO'; // 'AUTO' | 'A' | 'C'
    let bookViewMode = 'LIST';  // 'LIST' | 'FLOOR'
    let selectedUnassignedId = '';
    let quickFilterKey = ''; // '', 'veg', 'chair', 'stroller', 'diet', 'unseated', 'large'
    try {
        if (localStorage.getItem(AUTO_SEAT_KEY) === '0') autoSeatEnabled = false;
        if (localStorage.getItem(HIDE_CANCEL_KEY) === '0') hideCancelled = false;
        if (localStorage.getItem(SOUND_ALERT_KEY) === '0') soundAlertEnabled = false;
        if (localStorage.getItem(TOOLS_COLLAPSE_KEY) === '1') toolsCollapsed = true;
        const savedStart = localStorage.getItem(SEAT_START_KEY);
        if (savedStart === 'A' || savedStart === 'C' || savedStart === 'AUTO') seatStartMode = savedStart;
    } catch (e) {}

    function loadSavedViewState() {
        try {
            const st = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || 'null');
            if (!st || !st.ts || (Date.now() - st.ts) > 30 * 60 * 1000) return null;
            return st;
        } catch (e) { return null; }
    }
    function saveViewState() {
        try {
            localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({
                date: selectedDate,
                meal: selectedMeal,
                view: bookViewMode,
                ts: Date.now()
            }));
        } catch (e) {}
    }
    function saveNavQueue(list) {
        try {
            const items = (list || [])
                .filter(r => r && r.snHref && r.snHref !== '#')
                .map(r => ({
                    id: r.id,
                    sn: r.sn || '',
                    name: r.name || '',
                    timeLabel: r.timeLabel || '',
                    pax: r.pax || 0,
                    href: r.snHref
                }));
            localStorage.setItem(NAV_QUEUE_KEY, JSON.stringify({ ts: Date.now(), items }));
        } catch (e) {}
    }

    function showBookToast(msg) {
        let t = document.getElementById('ms-book-toast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'ms-book-toast';
            document.body.appendChild(t);
        }
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(t._timer);
        t._timer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    function copyBookText(text, successMsg) {
        if (!text) return;
        if (window.AndroidBridge && window.AndroidBridge.copyText) {
            try {
                window.AndroidBridge.copyText(text);
                showBookToast(successMsg || '已複製到剪貼簿');
                return;
            } catch (e) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(() => showBookToast(successMsg || '已複製到剪貼簿'))
                .catch(() => fallbackBookCopy(text, successMsg));
        } else {
            fallbackBookCopy(text, successMsg);
        }
    }

    function fallbackBookCopy(text, successMsg) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            showBookToast(successMsg || '已複製到剪貼簿');
        } catch (e) {}
        ta.remove();
    }

    // 過敏與忌口關鍵字偵測
    function extractDietaryAlerts(text) {
        if (!text) return [];
        const rules = [
            [/不吃牛|不牛|忌牛|無牛|牛肉過敏/, '不吃牛'],
            [/不吃豬|不豬|忌豬|無豬/, '不吃豬'],
            [/不吃羊|不羊|忌羊/, '不吃羊'],
            [/蝦蟹|甲殼|不吃蝦|不蝦|蝦過敏|不吃蟹|蟹過敏/, '蝦蟹忌口'],
            [/不吃海鮮|海鮮過敏|貝類|魚過敏|不吃魚/, '海鮮忌口'],
            [/堅果|花生/, '堅果/花生'],
            [/不吃生|不生食|全熟|生食過敏/, '不吃生食'],
            [/不辣|不吃辣|忌辣/, '不辣'],
            [/無酒|不含酒|酒精|不吃酒|不喝酒/, '無酒'],
            [/孕婦|懷孕/, '孕婦']
        ];
        const found = [];
        rules.forEach(([re, label]) => {
            if (re.test(text) && !found.includes(label)) found.push(label);
        });
        if (found.length === 0 && /過敏|忌口/.test(text)) {
            found.push('過敏注意');
        }
        return found;
    }

    // 熟客本機紀錄（依手機號碼追蹤不同用餐日期）
    const guestHistory = (function () {
        try {
            return JSON.parse(localStorage.getItem(GUEST_HIST_KEY) || '{}') || {};
        } catch (e) { return {}; }
    })();

    function normalizePhoneKey(raw) {
        const d = (raw || '').replace(/\D/g, '');
        return d.length >= 8 ? d : '';
    }

    function recordGuestHistory(recs) {
        if (!Array.isArray(recs) || recs.length === 0) return;
        let changed = false;
        recs.forEach(r => {
            if (!r || r.isCancelled || !r.dateIso) return;
            const phoneKey = normalizePhoneKey(r.phoneText);
            if (!phoneKey) return;
            if (!guestHistory[phoneKey]) {
                guestHistory[phoneKey] = { visits: {}, lastTs: Date.now() };
            }
            const entry = guestHistory[phoneKey];
            const note = (r.remark || '').trim().slice(0, 60);
            const prev = entry.visits[r.dateIso];
            if (prev === undefined || (note && prev !== note)) {
                entry.visits[r.dateIso] = note;
                entry.lastTs = Date.now();
                changed = true;
            }
        });
        if (!changed) return;
        const keys = Object.keys(guestHistory);
        if (keys.length > 500) {
            keys.sort((a, b) => (guestHistory[a].lastTs || 0) - (guestHistory[b].lastTs || 0));
            keys.slice(0, keys.length - 450).forEach(k => delete guestHistory[k]);
        }
        try { localStorage.setItem(GUEST_HIST_KEY, JSON.stringify(guestHistory)); } catch (e) {}
    }

    function getRepeatGuestInfo(rec) {
        const phoneKey = normalizePhoneKey(rec && rec.phoneText);
        if (!phoneKey || !guestHistory[phoneKey]) return null;
        const visits = guestHistory[phoneKey].visits || {};
        const dates = Object.keys(visits).sort();
        if (dates.length < 2) return null;
        const prevDates = dates.filter(d => d !== rec.dateIso);
        const lastDate = prevDates.length > 0 ? prevDates[prevDates.length - 1] : dates[dates.length - 1];
        return {
            count: dates.length,
            lastDate,
            lastNote: visits[lastDate] || ''
        };
    }

    // 新訂位「叮咚」提示音 + 原生震動
    function playNewBookingChime() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const now = ctx.currentTime;
            [[659.25, 0, 0.22], [880.0, 0.16, 0.36]].forEach(([freq, offset, dur]) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now + offset);
                gain.gain.setValueAtTime(0.001, now + offset);
                gain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + offset);
                osc.stop(now + offset + dur + 0.02);
            });
            setTimeout(() => { try { ctx.close(); } catch (e) {} }, 800);
        } catch (e) {}
    }

    function triggerNewBookingAlert() {
        if (!soundAlertEnabled) return;
        playNewBookingChime();
        if (window.AndroidBridge && window.AndroidBridge.vibrateNewBooking) {
            try { window.AndroidBridge.vibrateNewBooking(); } catch (e) {}
        }
    }

    function loadStaffNotes() {
        try {
            const m = JSON.parse(localStorage.getItem(STAFF_NOTE_KEY) || '{}') || {};
            if (pruneOldEntries(m)) localStorage.setItem(STAFF_NOTE_KEY, JSON.stringify(m));
            return m;
        } catch (e) { return {}; }
    }
    function saveStaffNotes(map) {
        try { localStorage.setItem(STAFF_NOTE_KEY, JSON.stringify(map)); }
        catch (e) {}
    }
    function getStaffNoteText(id) {
        const v = staffNoteMap[id];
        if (!v) return '';
        return typeof v === 'string' ? v : (v.text || '');
    }
    function setStaffNote(id, textVal, dateIso) {
        if (textVal) {
            staffNoteMap[id] = { text: textVal, d: dateIso || '', ts: Date.now() };
        } else {
            delete staffNoteMap[id];
        }
        saveStaffNotes(staffNoteMap);
    }
    const staffNoteMap = loadStaffNotes();

    // 桌區代碼與對應容量設定
    const ZONES = ['', 'A', 'B', 'C', 'D', 'E', 'F'];
    const ZONE_SPECS = [
        { code: 'A', label: 'A包', cap: 10 },
        { code: 'B', label: 'B包', cap: 10 },
        { code: 'C', label: 'C台', cap: 9 },
        { code: 'D', label: 'D台', cap: 10 },
        { code: 'E', label: 'E台', cap: 9 },
        { code: 'F', label: 'F台', cap: 9 }
    ];
    const ZONE_CAP_MAP = Object.fromEntries(ZONE_SPECS.map(z => [z.code, z.cap]));
    const ZONE_LABEL_MAP = Object.fromEntries(ZONE_SPECS.map(z => [z.code, z.label]));

    const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
    const IS_LIVE_SITE = /(^|\.)mosuntop\.tw$/i.test(window.location.hostname);

    function pad2(n) { return String(n).padStart(2, '0'); }
    function toIsoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

    function normalizeDateKey(dateStr) {
        const clean = (dateStr || '').trim();
        const m = clean.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
        if (!m) return '';
        return `${m[1]}-${pad2(parseInt(m[2], 10))}-${pad2(parseInt(m[3], 10))}`;
    }

    function extractCreatedDateIso(createdAt) {
        const m = (createdAt || '').match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
        if (!m) return '';
        return `${m[1]}-${pad2(parseInt(m[2], 10))}-${pad2(parseInt(m[3], 10))}`;
    }

    const DETAIL_CACHE_KEY = 'mosun_tablet_detail_cache_v1';
    const detailCache = (function () {
        try {
            const m = JSON.parse(localStorage.getItem(DETAIL_CACHE_KEY) || '{}') || {};
            if (pruneOldEntries(m)) localStorage.setItem(DETAIL_CACHE_KEY, JSON.stringify(m));
            return m;
        } catch (e) { return {}; }
    })();
    function saveDetailCache() {
        try { localStorage.setItem(DETAIL_CACHE_KEY, JSON.stringify(detailCache)); } catch (e) {}
    }
    const detailInFlight = new Set();
    let detailSyncTimer = null;
    let detailSyncingCount = 0;

    function getDetailInfo(rec) {
        if (!rec || !rec.id) return null;
        const c = detailCache[rec.id];
        if (!c) return null;
        if (rec.updatedAt && c.u && c.u !== rec.updatedAt) return null;
        return c;
    }

    function scheduleDetailSync(recs) {
        if (!IS_LIVE_SITE || !Array.isArray(recs)) return;
        const need = recs.filter(r => {
            if (!r || r.isCancelled || !r.snHref || r.snHref === '#') return false;
            if (detailInFlight.has(r.id)) return false;
            return !getDetailInfo(r);
        });
        if (need.length === 0) return;

        need.forEach(r => detailInFlight.add(r.id));
        detailSyncingCount += need.length;

        const queue = need.slice();
        let changed = false;

        async function fetchOne(r) {
            try {
                const res = await fetch(r.snHref, { credentials: 'include' });
                if (!res.ok) return;
                const html = await res.text();
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const mealEl = doc.getElementById('Booking_MealReason');
                const vegEl = doc.getElementById('Booking_EatNoBeef');
                const vegTypeEl = doc.getElementById('Booking_VeganCate');
                const chairEl = doc.getElementById('Booking_chdTotal');
                const strollerEl = doc.getElementById('Booking_StrollerTotal');
                const noteEl = doc.getElementById('Booking_Note');

                detailCache[r.id] = {
                    d: r.dateIso || '',
                    u: r.updatedAt || '',
                    ts: Date.now(),
                    mealReason: mealEl ? (mealEl.value || '').trim() : '',
                    vegCount: vegEl ? (parseInt(vegEl.value, 10) || 0) : 0,
                    vegType: vegTypeEl ? (vegTypeEl.value || '').trim() : '',
                    chairCount: chairEl ? (parseInt(chairEl.value, 10) || 0) : 0,
                    strollerCount: strollerEl ? (parseInt(strollerEl.value, 10) || 0) : 0,
                    note: noteEl ? (noteEl.value || '').trim() : ''
                };
                changed = true;
            } catch (e) {
            } finally {
                detailInFlight.delete(r.id);
                detailSyncingCount = Math.max(0, detailSyncingCount - 1);
            }
        }

        const workers = [];
        const concurrency = Math.min(4, queue.length);
        for (let i = 0; i < concurrency; i++) {
            workers.push((async () => {
                while (queue.length > 0) {
                    const item = queue.shift();
                    if (item) await fetchOne(item);
                }
            })());
        }

        Promise.all(workers).then(() => {
            if (changed) saveDetailCache();
            clearTimeout(detailSyncTimer);
            detailSyncTimer = setTimeout(() => {
                if (typeof renderBookSheet === 'function') renderBookSheet();
            }, 60);
        });
    }

    function getCakeMatch(rec) {
        const remark = rec.remark || '';
        const detail = getDetailInfo(rec);
        const mealReason = detail ? (detail.mealReason || '') : '';
        const detailNote = detail ? (detail.note || '') : '';
        const hasInRemark = /(壽星|慶生|生日)/.test(remark);
        const hasInNote = /(壽星|慶生|生日)/.test(detailNote);
        const hasInReason = /(壽星|慶生|生日)/.test(mealReason);
        if (!hasInRemark && !hasInNote && !hasInReason) {
            return { status: 'NONE', fromReasonOnly: false };
        }
        const createdIso = extractCreatedDateIso(rec.createdAt);
        if (!createdIso || !rec.dateIso) return { status: 'NONE', fromReasonOnly: false };
        return {
            status: createdIso < rec.dateIso ? 'CAKE' : 'SAME_DAY',
            fromReasonOnly: hasInReason && !hasInRemark && !hasInNote
        };
    }

    function getCakeStatus(remark, dateIso, createdAt, rec) {
        if (rec) return getCakeMatch(rec).status;
        if (!remark || !/(壽星|慶生|生日)/.test(remark)) return 'NONE';
        const createdIso = extractCreatedDateIso(createdAt);
        if (!createdIso || !dateIso) return 'NONE';
        return createdIso < dateIso ? 'CAKE' : 'SAME_DAY';
    }

    function parseExplicitCakeCount(str) {
        if (!str) return 0;
        const m1 = str.match(/(?:cake|蛋糕)\s*[xX×*]\s*(\d+)/i) || str.match(/(?:cake|蛋糕)\s*(\d+)/i);
        if (m1) return parseInt(m1[1], 10) || 1;
        const m2 = str.match(/(\d+)\s*(?:顆|個|份)\s*蛋糕/);
        if (m2) return parseInt(m2[1], 10) || 1;
        return 0;
    }

    function getCakeCount(rec) {
        if (rec.isCancelled) return 0;
        const note = getStaffNoteText(rec.id);
        // 店員手寫註記明確寫 cake×N 或 蛋糕N 時以手寫為準
        const noteCnt = parseExplicitCakeCount(note);
        if (noteCnt > 0) return noteCnt;
        // 否則符合「慶生＋前日訂位」每組固定給 1 顆（不論幾位壽星）
        if (getCakeStatus(rec.remark, rec.dateIso, rec.createdAt, rec) === 'CAKE') {
            return 1;
        }
        return 0;
    }

    function parseIsoParts(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
        const [y, mo, d] = iso.split('-').map(Number);
        const dt = new Date(y, mo - 1, d);
        return { y, mo, d, wd: isNaN(dt.getTime()) ? '' : WEEKDAYS[dt.getDay()] };
    }

    function formatDateWithWeekday(dateStr) {
        const iso = normalizeDateKey(dateStr);
        const p = parseIsoParts(iso);
        if (!p) return (dateStr || '').trim();
        return `${pad2(p.mo)}/${pad2(p.d)} (${p.wd})`;
    }

    function parseTimeNum(timeStr) {
        const digits = (timeStr || '').replace(/\D/g, '');
        if (!digits) return 0;
        if (digits.length <= 2) return parseInt(digits, 10) * 100;
        return parseInt(digits.slice(0, 4), 10);
    }

    function formatTime(timeStr) {
        const digits = (timeStr || '').replace(/\D/g, '');
        if (digits.length === 4) return digits.slice(0, 2) + ':' + digits.slice(2);
        return (timeStr || '').trim();
    }

    function formatShortMonthDay(ts) {
        const m = (ts || '').match(/\d{4}[\/-](\d{1,2})[\/-](\d{1,2})/);
        if (!m) return '';
        return `${parseInt(m[1], 10)}/${parseInt(m[2], 10)}`;
    }

    const KEEP_DAYS = 14;

    function getCutoffIso() {
        const d = new Date();
        d.setDate(d.getDate() - KEEP_DAYS);
        return toIsoDate(d);
    }

    function pruneOldEntries(map) {
        const cutoffIso = getCutoffIso();
        const cutoffMs = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
        let changed = false;
        Object.keys(map).forEach(k => {
            const v = map[k];
            if (!v) { delete map[k]; changed = true; return; }
            // 若有記錄訂位日期 d（YYYY-MM-DD），只清掉「用餐日已過去超過 14 天」的紀錄，未來訂位永遠保留
            if (typeof v === 'object') {
                if (v.d && v.d < cutoffIso) { delete map[k]; changed = true; return; }
                if (!v.d && v.ts && v.ts < cutoffMs) { delete map[k]; changed = true; return; }
            }
        });
        return changed;
    }

    function loadZones() {
        try {
            const m = JSON.parse(localStorage.getItem(ZONE_STORAGE_KEY) || '{}') || {};
            if (pruneOldEntries(m)) localStorage.setItem(ZONE_STORAGE_KEY, JSON.stringify(m));
            return m;
        } catch (e) { return {}; }
    }
    function saveZones(map) {
        try { localStorage.setItem(ZONE_STORAGE_KEY, JSON.stringify(map)); }
        catch (e) {}
    }
    const zoneMap = loadZones();

    // 標記原版區塊
    const mainCol = document.querySelector('#myForm > .flex.min-h-screen > .flex-1.flex.flex-col');
    if (!mainCol) return;

    const origTopbar = mainCol.children[0];
    const origHeader = mainCol.children[1];
    if (origTopbar) origTopbar.classList.add('ms-orig-topbar');
    if (origHeader) origHeader.classList.add('ms-orig-header');

    const cardWrapper = mainCol.querySelector('.bg-white.rounded-xl.shadow-sm.mb-6');
    const filterBox = cardWrapper ? cardWrapper.children[0] : null;
    if (filterBox) filterBox.classList.add('ms-filter-box');

    const paginationBox = cardWrapper ? cardWrapper.querySelector('.border-t') : null;
    if (paginationBox) paginationBox.classList.add('ms-pagination-box');

    // 抽屜遮罩
    const backdrop = document.createElement('div');
    backdrop.id = 'ms-drawer-backdrop';
    backdrop.addEventListener('click', () => document.body.classList.remove('ms-drawer-open'));
    document.body.appendChild(backdrop);

    const storeName = (origTopbar && origTopbar.querySelector('p.font-medium')?.textContent.trim()) || '墨賞訂位本';
    const userCode = (origTopbar && origTopbar.querySelector('p.text-xs')?.textContent.trim()) || '';
    const onsiteHref = origHeader?.querySelector('a')?.getAttribute('href') || 'https://mosuntop.tw/manasystem/OnSiteBooking/booking.php';

    // ================= 防休眠 =================
    let wakeLockSentinel = null;
    let keepAwakeEnabled = true;
    try {
        const savedWake = localStorage.getItem(WAKE_STORAGE_KEY);
        if (savedWake === '0') keepAwakeEnabled = false;
    } catch (e) {}

    async function applyKeepAwake(enabled) {
        keepAwakeEnabled = enabled;
        try { localStorage.setItem(WAKE_STORAGE_KEY, enabled ? '1' : '0'); } catch (e) {}

        if (window.AndroidBridge && typeof window.AndroidBridge.setKeepScreenOn === 'function') {
            window.AndroidBridge.setKeepScreenOn(enabled);
        } else if ('wakeLock' in navigator) {
            try {
                if (enabled) {
                    if (!wakeLockSentinel) {
                        wakeLockSentinel = await navigator.wakeLock.request('screen');
                    }
                } else if (wakeLockSentinel) {
                    await wakeLockSentinel.release();
                    wakeLockSentinel = null;
                }
            } catch (e) {}
        }

        const wakeBtn = document.getElementById('ms-wake-btn');
        if (wakeBtn) {
            wakeBtn.classList.toggle('active-wake', enabled);
            wakeBtn.textContent = enabled ? '☀️ 防休眠中' : '🌙 防休眠關';
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && keepAwakeEnabled) {
            wakeLockSentinel = null;
            applyKeepAwake(true);
        }
    });

    // 精簡頂部列
    const tabletHeader = document.createElement('div');
    tabletHeader.id = 'ms-tablet-header';
    tabletHeader.innerHTML = `
        <div class="ms-header-left">
            <button type="button" class="ms-menu-btn" id="ms-drawer-toggle" aria-label="開啟選單">☰</button>
            <div class="ms-title-wrap">
                <div class="ms-title-main">訂位本</div>
                <div class="ms-title-sub">${storeName}${userCode ? ' · ' + userCode : ''}</div>
            </div>
        </div>
        <div class="ms-header-right">
            <button type="button" class="ms-btn-ghost" id="ms-wake-btn">☀️ 防休眠中</button>
            <button type="button" class="ms-btn-ghost" id="ms-top-reload-btn">↻ 重整</button>
            <button type="button" class="ms-btn-ghost" id="ms-top-print-btn">🖨️ 列印</button>
            <button type="button" class="ms-btn-ghost" id="ms-filter-toggle">條件篩選 ▾</button>
            <a class="ms-btn-primary" href="${onsiteHref}" target="_blank">＋現場訂位</a>
            <button type="button" class="ms-btn-ghost" id="ms-logout-proxy">登出</button>
        </div>
    `;
    mainCol.insertBefore(tabletHeader, mainCol.firstChild);

    tabletHeader.querySelector('#ms-drawer-toggle').addEventListener('click', () => {
        document.body.classList.toggle('ms-drawer-open');
    });
    tabletHeader.querySelector('#ms-wake-btn').addEventListener('click', () => {
        applyKeepAwake(!keepAwakeEnabled);
    });
    tabletHeader.querySelector('#ms-top-reload-btn').addEventListener('click', () => {
        if (window.AndroidBridge && typeof window.AndroidBridge.reloadPage === 'function') {
            window.AndroidBridge.reloadPage();
        } else {
            window.location.reload();
        }
    });
    tabletHeader.querySelector('#ms-top-print-btn').addEventListener('click', () => {
        (window.AndroidBridge && window.AndroidBridge.printPage) ? window.AndroidBridge.printPage() : window.print();
    });
    const filterToggleBtn = tabletHeader.querySelector('#ms-filter-toggle');
    filterToggleBtn.addEventListener('click', () => {
        if (!filterBox) return;
        const isOpen = filterBox.classList.toggle('ms-filter-open');
        filterToggleBtn.classList.toggle('open', isOpen);
        filterToggleBtn.textContent = isOpen ? '收合篩選 ▴' : '條件篩選 ▾';
    });
    tabletHeader.querySelector('#ms-logout-proxy').addEventListener('click', () => {
        const origLogout = Array.from(origTopbar?.querySelectorAll('button') || []).find(b => b.textContent.includes('登出'));
        if (origLogout) origLogout.click();
    });

    // 新單提醒橫幅（持久化於 localStorage，點進訂單再返回不會遺失剩餘新單）
    const PENDING_NEW_KEY = 'mosun_tablet_pending_new_v1';
    const newOrderBanner = document.createElement('div');
    newOrderBanner.id = 'ms-new-order-banner';

    function loadPendingNewOrders() {
        try {
            const arr = JSON.parse(localStorage.getItem(PENDING_NEW_KEY) || '[]');
            if (!Array.isArray(arr)) return [];
            const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
            return arr.filter(o => o && o.sn && (!o.ts || o.ts >= cutoff));
        } catch (e) { return []; }
    }

    function savePendingNewOrders() {
        try { localStorage.setItem(PENDING_NEW_KEY, JSON.stringify(pendingNewOrders)); } catch (e) {}
    }

    function prunePendingByRecords(recs) {
        if (!Array.isArray(recs) || pendingNewOrders.length === 0) return;
        const doneSnSet = new Set();
        recs.forEach(r => {
            if (!r || !r.sn) return;
            const checked = r.cb ? r.cb.checked : r.isChecked;
            if (checked || r.isCancelled) doneSnSet.add(r.sn);
        });
        if (doneSnSet.size === 0) return;
        const before = pendingNewOrders.length;
        pendingNewOrders = pendingNewOrders.filter(o => !doneSnSet.has(o.sn));
        if (pendingNewOrders.length !== before) {
            savePendingNewOrders();
            renderNewOrderBanner();
        }
    }

    let pendingNewOrders = loadPendingNewOrders();

    function renderNewOrderBanner() {
        if (pendingNewOrders.length === 0) {
            newOrderBanner.classList.remove('show');
            return;
        }
        const uniqueNewDates = Array.from(new Set(pendingNewOrders.map(x => x.dateIso).filter(Boolean))).sort();
        let summaryHtml = '';
        if (pendingNewOrders.length === 1) {
            const o = pendingNewOrders[0];
            const dateTag = o.dateIso === todayIso ? '今天' : (o.dateIso === tomorrowIso ? '明天' : formatDateWithWeekday(o.dateIso));
            summaryHtml = `🔔 新訂位：${dateTag} ${o.timeLabel} · ${o.name || '新客'} ${o.pax}位`;
        } else {
            const dateLabels = uniqueNewDates.map(d => d === todayIso ? '今天' : (d === tomorrowIso ? '明天' : formatDateWithWeekday(d))).join('、');
            summaryHtml = `🔔 發現 ${pendingNewOrders.length} 筆新未處理訂位（${dateLabels}）`;
        }

        const jumpBtnsHtml = uniqueNewDates.map(d => {
            const lbl = d === todayIso ? '看今天' : (d === tomorrowIso ? '看明天' : `跳到 ${d.slice(5).replace('-', '/')}`);
            return `<button type="button" class="ms-banner-cta" data-banner-date="${d}">${lbl} →</button>`;
        }).join('');

        newOrderBanner.innerHTML = `
            <span>${summaryHtml}</span>
            <span class="ms-banner-actions">
                ${jumpBtnsHtml}
                <button type="button" class="ms-banner-dismiss" id="ms-banner-close">✕</button>
            </span>
        `;
        newOrderBanner.classList.add('show');

        newOrderBanner.querySelectorAll('[data-banner-date]').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetDate = btn.getAttribute('data-banner-date');
                // 僅跳轉至該日，不直接清空，待實際勾選處理或手動按 ✕ 才移除
                rangeCache.clear();
                selectedDate = targetDate;
                selectedMeal = 'ALL';
                seatHintText = '';
                loadMergedDate(targetDate, true);
            });
        });
        newOrderBanner.querySelector('#ms-banner-close').addEventListener('click', () => {
            pendingNewOrders = [];
            savePendingNewOrders();
            newOrderBanner.classList.remove('show');
        });
    }

    // 共用列解析器
    const checkboxHomeMap = new Map();

    function extractRecordsFromDoc(doc, isCurrentDom) {
        const out = [];
        const rows = Array.from(doc.querySelectorAll('.table-container table tbody tr.border-b'));
        rows.forEach((tr, idx) => {
            const tds = tr.querySelectorAll('td');
            if (tds.length < 14) return;

            const cb = tds[0].querySelector('input.CB_IsProc');
            const isChecked = cb ? cb.checked : false;

            const snLink = tds[1].querySelector('a');
            const snText = (snLink ? snLink.textContent : tds[1].textContent).trim();
            const snHref = snLink ? snLink.getAttribute('href') : '#';

            const name = tds[3].textContent.trim();
            const phoneLink = tds[4].querySelector('a');
            const phoneText = (phoneLink ? phoneLink.textContent : tds[4].textContent).trim();
            const phoneHref = phoneLink ? phoneLink.getAttribute('href') : '';

            const emailLink = tds[5].querySelector('a');
            const emailText = (emailLink ? emailLink.textContent : tds[5].textContent).trim();
            const emailHref = emailLink ? emailLink.getAttribute('href') : '';

            const rawDate = tds[6].textContent.trim();
            const rawTime = tds[7].textContent.trim();
            const pax = parseInt(tds[8].textContent.trim(), 10) || 0;
            const stroller = parseInt(tds[9].textContent.trim(), 10) || 0;
            const amount = tds[10].textContent.trim();
            const payMethod = tds[11].textContent.trim();
            const statusBadge = tds[12].querySelector('.status-badge');
            const statusText = (statusBadge ? statusBadge.textContent : tds[12].textContent).trim();
            const bkType = tds[13].textContent.trim();

            const detailBtn = tds[14]?.querySelector('.toggle-details');
            let rowId = detailBtn ? detailBtn.getAttribute('data-id') : '';
            if (!rowId && cb && cb.getAttribute('data-param')) {
                try { rowId = JSON.parse(cb.getAttribute('data-param')).id || ''; } catch (e) {}
            }
            if (!rowId) rowId = snText;

            const expandedRow = (rowId && doc.getElementById(`details-${rowId}`)) || tr.nextElementSibling;
            let createdAt = '', updatedAt = '', updater = '', remark = '';
            if (expandedRow && expandedRow.classList.contains('expanded-row')) {
                const detailDivs = expandedRow.querySelectorAll('.grid > div');
                if (detailDivs[0]) createdAt = detailDivs[0].querySelectorAll('p')[1]?.textContent.trim() || '';
                if (detailDivs[1]) updatedAt = detailDivs[1].querySelectorAll('p')[1]?.textContent.trim() || '';
                if (detailDivs[2]) updater = detailDivs[2].querySelectorAll('p')[1]?.textContent.trim() || '';
                if (detailDivs[3]) remark = detailDivs[3].querySelectorAll('p')[1]?.textContent.trim() || '';
            }

            if (isCurrentDom && cb) {
                checkboxHomeMap.set(cb, { td: tds[0], cell: null });
            }

            out.push({
                id: String(rowId),
                cb: isCurrentDom ? cb : null,
                isChecked,
                sn: snText,
                snHref,
                name,
                phoneText,
                phoneHref,
                emailText,
                emailHref,
                dateIso: normalizeDateKey(rawDate),
                timeNum: parseTimeNum(rawTime),
                timeLabel: formatTime(rawTime),
                pax,
                stroller,
                amount,
                payMethod,
                statusText,
                bkType,
                createdAt,
                updatedAt,
                updater,
                remark,
                isCancelled: statusText.includes('取消'),
                origIndex: idx
            });
        });
        return out;
    }

    const baseRecords = extractRecordsFromDoc(document, true);
    const baseRecordBySn = new Map(baseRecords.map(r => [r.sn, r]));
    const knownSnSet = new Set(baseRecords.map(r => r.sn).filter(Boolean));

    const paxSummary = document.createElement('div');
    paxSummary.id = 'ms-pax-summary';

    const bookSheet = document.createElement('div');
    bookSheet.id = 'ms-book-sheet';

    const tableContainer = document.querySelector('.table-container');
    tableContainer.parentNode.insertBefore(newOrderBanner, tableContainer);
    tableContainer.parentNode.insertBefore(paxSummary, tableContainer);
    tableContainer.parentNode.insertBefore(bookSheet, tableContainer);

    function getTargetDates() {
        const now = new Date();
        let base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const todayIso = toIsoDate(base);
        const tmr = new Date(base);
        tmr.setDate(tmr.getDate() + 1);
        const tomorrowIso = toIsoDate(tmr);

        if (!IS_LIVE_SITE) {
            const hasMatch = baseRecords.some(r => r.dateIso === todayIso || r.dateIso === tomorrowIso);
            if (!hasMatch && baseRecords.length > 0) {
                const sorted = baseRecords.map(r => r.dateIso).filter(Boolean).sort();
                if (sorted.length > 0) {
                    const [y, mo, d] = sorted[0].split('-').map(Number);
                    base = new Date(y, mo - 1, d);
                }
            }
        }
        const baseTodayIso = toIsoDate(base);
        const dTmr = new Date(base);
        dTmr.setDate(dTmr.getDate() + 1);
        return { todayIso: baseTodayIso, tomorrowIso: toIsoDate(dTmr) };
    }

    const { todayIso, tomorrowIso } = getTargetDates();

    function buildRangeUrl(sDate, eDate) {
        const midVal = document.getElementById('ddl_Mid')?.value || '';
        const midParam = midVal ? `&Mid=${encodeURIComponent(midVal)}` : '';
        return `Booking_list.php?Sdate=${sDate}&Edate=${eDate}&SortField=Date&SortOrd=A${midParam}`;
    }

    const rangeCache = new Map();

    async function fetchAllPagesInRange(sDate, eDate, bypassCache) {
        const cacheKey = `${sDate}_${eDate}`;
        if (!bypassCache && rangeCache.has(cacheKey)) return rangeCache.get(cacheKey);

        const baseUrl = buildRangeUrl(sDate, eDate);
        const res1 = await fetch(`${baseUrl}&Page=1&_t=${Date.now()}`, { credentials: 'include' });
        if (!res1.ok) throw new Error('HTTP ' + res1.status);
        const html1 = await res1.text();
        const parser = new DOMParser();
        const doc1 = parser.parseFromString(html1, 'text/html');

        let all = extractRecordsFromDoc(doc1, false);
        const mPages = (doc1.body?.textContent || '').match(/共\s*(\d+)\s*頁/);
        const totalPages = mPages ? Math.min(parseInt(mPages[1], 10), 15) : 1;

        if (totalPages > 1) {
            const fetches = [];
            for (let p = 2; p <= totalPages; p++) {
                fetches.push(
                    fetch(`${baseUrl}&Page=${p}&_t=${Date.now()}`, { credentials: 'include' })
                        .then(r => r.ok ? r.text() : '')
                        .then(t => t ? extractRecordsFromDoc(parser.parseFromString(t, 'text/html'), false) : [])
                        .catch(() => [])
                );
            }
            (await Promise.all(fetches)).forEach(list => { all = all.concat(list); });
        }

        const deduped = [];
        const seen = new Set();
        all.forEach((r, i) => {
            const key = r.sn || r.id || `row_${i}`;
            if (seen.has(key)) return;
            seen.add(key);
            const localMatch = baseRecordBySn.get(r.sn);
            if (localMatch && localMatch.cb) {
                r.cb = localMatch.cb;
                r.isChecked = localMatch.cb.checked;
            }
            deduped.push(r);
        });

        const result = { records: deduped, totalPages };
        rangeCache.set(cacheKey, result);
        return result;
    }

    // ================= 今明兩日客量統計 =================
    const openSlotState = {};
    let latestTwoDayStats = null;

    function aggregateTwoDays(list) {
        const initDay = () => ({ lunchPax: 0, lunchCnt: 0, lunchSlots: {}, dinnerPax: 0, dinnerCnt: 0, dinnerSlots: {}, otherPax: 0 });
        const stats = { [todayIso]: initDay(), [tomorrowIso]: initDay() };
        const seenSn = new Set();

        list.forEach(r => {
            if (r.isCancelled || !stats[r.dateIso]) return;
            if (r.sn) {
                if (seenSn.has(r.sn)) return;
                seenSn.add(r.sn);
            }
            const b = stats[r.dateIso];
            const tLabel = r.timeLabel || formatTime(String(r.timeNum));
            if (r.timeNum >= 1130 && r.timeNum <= 1400) {
                b.lunchPax += r.pax; b.lunchCnt += 1;
                if (!b.lunchSlots[tLabel]) b.lunchSlots[tLabel] = { pax: 0, cnt: 0, num: r.timeNum };
                b.lunchSlots[tLabel].pax += r.pax; b.lunchSlots[tLabel].cnt += 1;
            } else if (r.timeNum >= 1730 && r.timeNum <= 2100) {
                b.dinnerPax += r.pax; b.dinnerCnt += 1;
                if (!b.dinnerSlots[tLabel]) b.dinnerSlots[tLabel] = { pax: 0, cnt: 0, num: r.timeNum };
                b.dinnerSlots[tLabel].pax += r.pax; b.dinnerSlots[tLabel].cnt += 1;
            } else {
                b.otherPax += r.pax;
            }
        });
        return stats;
    }

    function renderBreakdownHtml(slotsObj) {
        const entries = Object.entries(slotsObj).sort((a, b) => a[1].num - b[1].num);
        if (entries.length === 0) return '<span style="font-size:13px;color:#706a60;">此時段尚無訂位</span>';
        return entries.map(([tLabel, info]) => `
            <span class="ms-wave-pill">
                <span class="ms-wave-time">${tLabel}</span>
                <span class="ms-wave-pax">${info.pax}位</span>
                <span class="ms-wave-cnt">(${info.cnt}組)</span>
            </span>
        `).join('');
    }

    function renderDayCard(label, badgeClass, dateIso, stat) {
        const total = stat.lunchPax + stat.dinnerPax + stat.otherPax;
        const opened = openSlotState[dateIso] || '';
        const bd = opened === 'lunch' ? renderBreakdownHtml(stat.lunchSlots) : (opened === 'dinner' ? renderBreakdownHtml(stat.dinnerSlots) : '');
        return `
            <div class="ms-day-card">
                <div class="ms-day-head">
                    <div class="ms-day-title">
                        <span class="ms-day-badge ${badgeClass}">${label}</span>
                        <span>${formatDateWithWeekday(dateIso)}</span>
                    </div>
                    <span class="ms-day-total">共 ${total} 位</span>
                </div>
                <div class="ms-slot-grid">
                    <div class="ms-slot-box lunch ${opened === 'lunch' ? 'is-open' : ''}" data-day="${dateIso}" data-slot="lunch">
                        <div><span class="ms-slot-name">午 ${opened === 'lunch' ? '▴' : '▾'}</span><span class="ms-slot-range">11:30–14:00</span></div>
                        <div class="ms-slot-val"><span class="ms-slot-num">${stat.lunchPax}</span> 位<span class="ms-slot-groups">${stat.lunchCnt} 組</span></div>
                    </div>
                    <div class="ms-slot-box dinner ${opened === 'dinner' ? 'is-open' : ''}" data-day="${dateIso}" data-slot="dinner">
                        <div><span class="ms-slot-name">晚 ${opened === 'dinner' ? '▴' : '▾'}</span><span class="ms-slot-range">17:30–21:00</span></div>
                        <div class="ms-slot-val"><span class="ms-slot-num">${stat.dinnerPax}</span> 位<span class="ms-slot-groups">${stat.dinnerCnt} 組</span></div>
                    </div>
                </div>
                <div class="ms-slot-breakdown ${opened ? 'open' : ''}">${bd}</div>
            </div>
        `;
    }

    function renderPaxSummary(stats) {
        latestTwoDayStats = stats;
        paxSummary.innerHTML =
            renderDayCard('今天', 'today', todayIso, stats[todayIso]) +
            renderDayCard('明天', 'tomorrow', tomorrowIso, stats[tomorrowIso]);

        paxSummary.querySelectorAll('.ms-slot-box').forEach(box => {
            box.addEventListener('click', () => {
                const day = box.getAttribute('data-day');
                const slot = box.getAttribute('data-slot');
                openSlotState[day] = (openSlotState[day] === slot) ? '' : slot;
                renderPaxSummary(latestTwoDayStats);
            });
        });
    }

    renderPaxSummary(aggregateTwoDays(baseRecords));

    // ================= 智慧自動排位演算法 v2.9 (時間配合＋CDEFAB/ABCDEF＋90分翻桌第二輪) =================
    const SAME_WAVE_MIN = 30;   // 同輪併桌最大時差（30分鐘內可併桌）
    const TURNOVER_MIN = 90;    // 鐵板桌翻桌間隔（1~1.5小時換甜點區，抓90分鐘翻桌）
    const TURN_CIRCLES = ['', '', '②', '③', '④'];

    function toMinutes(timeNum) {
        const h = Math.floor(timeNum / 100);
        const m = timeNum % 100;
        return h * 60 + m;
    }

    function getZoneEntry(id) {
        const val = zoneMap[id];
        if (!val) return null;
        if (typeof val === 'string') return { z: val, t: 1 };
        if (val && val.z) return { z: val.z, t: val.t || 1 };
        return null;
    }

    function getZoneCode(id) {
        const e = getZoneEntry(id);
        return e ? e.z : '';
    }

    function formatZoneBadge(id) {
        const e = getZoneEntry(id);
        if (!e) return '';
        const lbl = ZONE_LABEL_MAP[e.z] || e.z;
        return e.t > 1 ? `${lbl}${TURN_CIRCLES[e.t] || ('#' + e.t)}` : lbl;
    }

    function getMealKey(timeNum) {
        if (timeNum >= 1130 && timeNum <= 1400) return 'LUNCH';
        if (timeNum >= 1730 && timeNum <= 2100) return 'DINNER';
        return 'OTHER';
    }

    // 判斷最早梯次是否屬於「特殊人數情況」需要從 ABCDEF 開桌：
    // 最早同一梯次（間隔 <= 15分）內有單組 10 位，或累計人數剛好湊成 10 位（例如 5+2+3=10）→ AB 先開；
    // 若湊成 9 位或一般情況 → 維持 CDEFAB（C台先開）。
    function shouldOpenABFirst(sortedList) {
        if (!sortedList || sortedList.length === 0) return false;
        const firstMin = toMinutes(sortedList[0].timeNum);
        const firstWave = sortedList.filter(r => (toMinutes(r.timeNum) - firstMin) <= SAME_WAVE_MIN);

        if (firstWave.some(r => r.pax >= 10)) return true;

        // 檢查最早梯次是否剛好能湊成 10 位（且不先湊成 9 位）
        let sum = 0;
        for (let i = 0; i < firstWave.length; i++) {
            sum += firstWave[i].pax;
            if (sum === 9) return false;
            if (sum === 10) return true;
            if (sum > 10) break;
        }
        return false;
    }

    function autoAssignZones(targetRecords) {
        const buckets = new Map();
        targetRecords.forEach(r => {
            if (r.isCancelled) return;
            const key = `${r.dateIso}_${getMealKey(r.timeNum)}`;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(r);
        });

        let assignedCount = 0;
        let usedABFirst = false;

        buckets.forEach(list => {
            // 依時間早到晚；同時段大組優先，避免先排小組卡住大桌
            list.sort((a, b) => (a.timeNum - b.timeNum) || (b.pax - a.pax) || (a.origIndex - b.origIndex));

            // 每張桌記錄各輪次狀態：[{ turn: 1, startMin: 1050, used: 4 }]
            const tableTurns = { A: [], B: [], C: [], D: [], E: [], F: [] };

            // 先載入人員手動已排好的位子
            list.forEach(r => {
                const entry = getZoneEntry(r.id);
                if (!entry || !tableTurns[entry.z]) return;
                const tMin = toMinutes(r.timeNum);
                const turns = tableTurns[entry.z];
                let slot = turns.find(s => s.turn === entry.t);
                if (!slot) {
                    slot = { turn: entry.t, startMin: tMin, used: 0 };
                    turns.push(slot);
                }
                slot.used += r.pax;
                slot.startMin = Math.min(slot.startMin, tMin);
            });

            const unassigned = list.filter(r => !getZoneEntry(r.id));
            if (unassigned.length === 0) return;

            const abFirst = seatStartMode === 'A'
                ? true
                : (seatStartMode === 'C' ? false : shouldOpenABFirst(unassigned));
            if (abFirst) usedABFirst = true;
            const baseOrder = abFirst
                ? ['A', 'B', 'C', 'D', 'E', 'F']
                : ['C', 'D', 'E', 'F', 'A', 'B'];

            unassigned.forEach(r => {
                const tMin = toMinutes(r.timeNum);
                const needTenTable = (r.pax === 10);
                // 3 桌 10 位：D台 / A包 / B包；單組 10 位優先排進 10 人桌
                const order = needTenTable
                    ? (abFirst ? ['A', 'B', 'D'] : ['D', 'A', 'B'])
                    : baseOrder;

                let chosenZone = null;
                let chosenTurn = 1;

                // 第 1 順位：併入「目前已開且同梯次（時差 <= 15分）」且剩餘座位夠的桌（不亂多開新桌）
                for (const z of order) {
                    const cap = ZONE_CAP_MAP[z];
                    const matchTurn = tableTurns[z].find(s =>
                        Math.abs(tMin - s.startMin) <= SAME_WAVE_MIN && (cap - s.used) >= r.pax
                    );
                    if (matchTurn) {
                        chosenZone = z;
                        chosenTurn = matchTurn.turn;
                        matchTurn.used += r.pax;
                        break;
                    }
                }

                // 第 2 順位：照開桌順序（CDEFAB 或 ABCDEF）找還沒開的空桌（第一輪）
                if (!chosenZone) {
                    for (const z of order) {
                        if (tableTurns[z].length === 0 && ZONE_CAP_MAP[z] >= r.pax) {
                            chosenZone = z;
                            chosenTurn = 1;
                            tableTurns[z].push({ turn: 1, startMin: tMin, used: r.pax });
                            break;
                        }
                    }
                }

                // 第 3 順位：如果第一輪空桌都已滿（或 3 桌 10 人桌都已開），進入第二輪翻桌排序（距離上一輪 >= 90 分鐘，優先翻最早開的桌）
                if (!chosenZone) {
                    const candidates = [];
                    for (const z of order) {
                        const cap = ZONE_CAP_MAP[z];
                        if (cap < r.pax) continue;
                        const turns = tableTurns[z];
                        if (turns.length === 0) continue;
                        const last = turns[turns.length - 1];
                        if ((tMin - last.startMin) >= TURNOVER_MIN) {
                            candidates.push({ z, lastStart: last.startMin, nextTurn: last.turn + 1, orderIdx: order.indexOf(z) });
                        }
                    }
                    if (candidates.length > 0) {
                        candidates.sort((a, b) => (a.lastStart - b.lastStart) || (a.orderIdx - b.orderIdx));
                        const best = candidates[0];
                        chosenZone = best.z;
                        chosenTurn = best.nextTurn;
                        tableTurns[best.z].push({ turn: chosenTurn, startMin: tMin, used: r.pax });
                    }
                }

                // 第 4 順位（防呆）：若所有桌都已開且都未滿 90 分鐘，仍挑最早開且容量足夠的桌排入下一輪
                if (!chosenZone && r.pax <= 10) {
                    const fallback = [];
                    for (const z of order) {
                        if (ZONE_CAP_MAP[z] < r.pax) continue;
                        const turns = tableTurns[z];
                        const last = turns[turns.length - 1];
                        if (last) fallback.push({ z, lastStart: last.startMin, nextTurn: last.turn + 1 });
                    }
                    if (fallback.length > 0) {
                        fallback.sort((a, b) => a.lastStart - b.lastStart);
                        const best = fallback[0];
                        chosenZone = best.z;
                        chosenTurn = best.nextTurn;
                        tableTurns[best.z].push({ turn: chosenTurn, startMin: tMin, used: r.pax });
                    }
                }

                if (chosenZone) {
                    zoneMap[r.id] = { z: chosenZone, t: chosenTurn, d: r.dateIso || '', ts: Date.now() };
                    assignedCount++;
                }
            });
        });

        saveZones(zoneMap);
        return { assignedCount, usedABFirst };
    }

    // ================= 紙本訂位本狀態與跨頁整合 =================
    const uniqueDates = Array.from(new Set(baseRecords.map(r => r.dateIso).filter(Boolean))).sort();
    const urlParams = new URLSearchParams(window.location.search);
    const urlSdate = urlParams.get('Sdate') || '';
    const urlEdate = urlParams.get('Edate') || '';

    let selectedDate = 'ALL';
    if (urlSdate && urlSdate === urlEdate) {
        selectedDate = urlSdate;
    } else if (uniqueDates.includes(tomorrowIso)) {
        selectedDate = tomorrowIso;
    } else if (uniqueDates.includes(todayIso)) {
        selectedDate = todayIso;
    } else if (uniqueDates.length > 0) {
        selectedDate = uniqueDates[0];
    }

    let selectedMeal = 'ALL';
    const restoredViewState = !urlSdate ? loadSavedViewState() : null;
    if (restoredViewState) {
        if (restoredViewState.date) selectedDate = restoredViewState.date;
        if (restoredViewState.meal === 'LUNCH' || restoredViewState.meal === 'DINNER' || restoredViewState.meal === 'ALL') {
            selectedMeal = restoredViewState.meal;
        }
        if (restoredViewState.view === 'FLOOR' || restoredViewState.view === 'LIST') {
            bookViewMode = restoredViewState.view;
        }
    }
    let onlyUnproc = false;
    let onlyCake = false;
    let quickSearchQuery = '';

    function shiftIsoDate(iso, deltaDays) {
        const baseIso = (iso && iso !== 'ALL') ? iso : todayIso;
        const p = parseIsoParts(baseIso);
        if (!p) return todayIso;
        const dt = new Date(p.y, p.mo - 1, p.d + deltaDays);
        return toIsoDate(dt);
    }

    // 桌區 6 格快選彈窗（掛在 body，避免被表格 overflow 裁切）
    const zoneModalBackdrop = document.createElement('div');
    zoneModalBackdrop.id = 'ms-zone-modal-backdrop';
    zoneModalBackdrop.addEventListener('click', (e) => {
        if (e.target === zoneModalBackdrop) zoneModalBackdrop.classList.remove('open');
    });
    document.body.appendChild(zoneModalBackdrop);

    function openZonePicker(rec, mealRecords) {
        const curEntry = getZoneEntry(rec.id);
        let pickedTurn = curEntry ? curEntry.t : 1;
        const recMin = toMinutes(rec.timeNum);

        function renderModal() {
            // 計算各桌在同梯次（±30分鐘）或同輪次下已佔用的座位（扣除本筆自己）
            const usedMap = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
            mealRecords.forEach(other => {
                if (other.id === rec.id || other.isCancelled) return;
                const oe = getZoneEntry(other.id);
                if (!oe || oe.t !== pickedTurn) return;
                if (Math.abs(toMinutes(other.timeNum) - recMin) <= SAME_WAVE_MIN || pickedTurn > 1) {
                    if (Object.prototype.hasOwnProperty.call(usedMap, oe.z)) {
                        usedMap[oe.z] += other.pax;
                    }
                }
            });

            const gridHtml = ZONE_SPECS.map(spec => {
                const used = usedMap[spec.code] || 0;
                const remAfter = spec.cap - used - rec.pax;
                const remNow = spec.cap - used;
                const isSel = curEntry && curEntry.z === spec.code && curEntry.t === pickedTurn;
                const isOver = remAfter < 0;
                const remText = isOver ? `會超${Math.abs(remAfter)}位` : `剩 ${remNow} 位`;
                return `
                    <button type="button" class="ms-zone-opt ${isSel ? 'selected' : ''} ${isOver ? 'over' : ''}" data-pick-zone="${spec.code}">
                        <span class="ms-zone-opt-name">${spec.label}</span>
                        <span class="ms-zone-opt-rem">${remText}</span>
                    </button>
                `;
            }).join('');

            zoneModalBackdrop.innerHTML = `
                <div class="ms-zone-modal">
                    <div class="ms-zone-modal-head">
                        <div>
                            <div class="ms-zone-modal-title">選擇桌區</div>
                            <div class="ms-zone-modal-sub">${rec.name || '未填姓名'} · ${rec.pax}位 · ${rec.timeLabel}</div>
                        </div>
                        <button type="button" class="ms-zone-modal-close" id="ms-zm-close">✕</button>
                    </div>
                    <div class="ms-zone-turn-row">
                        <button type="button" class="ms-zone-turn-btn ${pickedTurn === 1 ? 'active' : ''}" data-turn="1">第 1 輪</button>
                        <button type="button" class="ms-zone-turn-btn ${pickedTurn === 2 ? 'active' : ''}" data-turn="2">第 2 輪翻桌 ②</button>
                        <button type="button" class="ms-zone-turn-btn ${pickedTurn === 3 ? 'active' : ''}" data-turn="3">第 3 輪 ③</button>
                    </div>
                    <div class="ms-zone-grid">${gridHtml}</div>
                    <button type="button" class="ms-zone-clear-opt" id="ms-zm-clear">清除此筆排位</button>
                </div>
            `;

            zoneModalBackdrop.querySelector('#ms-zm-close').addEventListener('click', () => {
                zoneModalBackdrop.classList.remove('open');
            });
            zoneModalBackdrop.querySelectorAll('[data-turn]').forEach(btn => {
                btn.addEventListener('click', () => {
                    pickedTurn = parseInt(btn.getAttribute('data-turn'), 10) || 1;
                    renderModal();
                });
            });
            zoneModalBackdrop.querySelectorAll('[data-pick-zone]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const code = btn.getAttribute('data-pick-zone');
                    zoneMap[rec.id] = { z: code, t: pickedTurn, d: rec.dateIso || '', ts: Date.now() };
                    saveZones(zoneMap);
                    zoneModalBackdrop.classList.remove('open');
                    renderBookSheet();
                });
            });
            zoneModalBackdrop.querySelector('#ms-zm-clear').addEventListener('click', () => {
                delete zoneMap[rec.id];
                saveZones(zoneMap);
                zoneModalBackdrop.classList.remove('open');
                renderBookSheet();
            });
        }

        renderModal();
        zoneModalBackdrop.classList.add('open');
    }
    let activeRecords = baseRecords;
    let mergeStatusText = '';
    let seatHintText = '';
    let isMerging = false;

    function isTabletActive() {
        return document.body.classList.contains('ms-tablet-mode');
    }

    function returnAllCheckboxesToTable() {
        checkboxHomeMap.forEach((info, cb) => {
            info.td.appendChild(cb);
            info.cell = null;
        });
    }

    async function loadMergedDate(dateIso, bypassCache) {
        if (!IS_LIVE_SITE || !dateIso || dateIso === 'ALL') {
            activeRecords = baseRecords;
            mergeStatusText = '';
            isMerging = false;
            renderBookSheet();
            return;
        }
        isMerging = true;
        mergeStatusText = '正在跨頁整合當日全部訂位...';
        renderBookSheet();
        try {
            const res = await fetchAllPagesInRange(dateIso, dateIso, Boolean(bypassCache));
            if (selectedDate !== dateIso) return;
            activeRecords = res.records;
            activeRecords.forEach(r => { if (r.sn) knownSnSet.add(r.sn); });
            isMerging = false;
            mergeStatusText = res.totalPages > 1
                ? `已自動合併 ${res.totalPages} 頁全部訂位`
                : `已載入當日完整訂位`;
            renderBookSheet();
        } catch (e) {
            isMerging = false;
            activeRecords = baseRecords;
            mergeStatusText = '';
            renderBookSheet();
        }
    }

    async function updateRemoteProcStatus(rec, checked, cellEl) {
        try {
            const body = `id=${encodeURIComponent(rec.id)}&type=${checked ? 1 : 2}`;
            const res = await fetch('API_CHProc.php', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body
            });
            const txt = (await res.text()).trim();
            if (txt === 'errorParam' || txt === 'Error') {
                alert('參數傳遞錯誤，請重新整理後再試');
                rec.isChecked = !checked;
            } else {
                rec.isChecked = checked;
                if (checked && rec.sn) {
                    const before = pendingNewOrders.length;
                    pendingNewOrders = pendingNewOrders.filter(o => o.sn !== rec.sn);
                    if (pendingNewOrders.length !== before) {
                        savePendingNewOrders();
                        renderNewOrderBanner();
                    }
                }
            }
        } catch (e) {
            alert('更新確認狀態失敗，請檢查網路連線');
            rec.isChecked = !checked;
        }
        if (cellEl) {
            cellEl.classList.toggle('is-checked', rec.isChecked);
            const m = cellEl.querySelector('.ms-proc-mark');
            if (m) m.textContent = rec.isChecked ? '✓' : '';
            const inp = cellEl.querySelector('input');
            if (inp) inp.checked = rec.isChecked;
            cellEl.closest('tr')?.classList.toggle('ms-row-unproc', !rec.isChecked);
        }
    }

    function buildZoneBarHtml(activeRecs) {
        const zoneTurns = { A: {}, B: {}, C: {}, D: {}, E: {}, F: {} };
        activeRecs.forEach(r => {
            const e = getZoneEntry(r.id);
            if (e && zoneTurns[e.z]) {
                const tKey = e.t || 1;
                zoneTurns[e.z][tKey] = (zoneTurns[e.z][tKey] || 0) + r.pax;
            }
        });
        return ZONE_SPECS.map(spec => {
            const turnsObj = zoneTurns[spec.code];
            const turnKeys = Object.keys(turnsObj).map(Number).sort((a, b) => a - b);
            const maxSingleTurn = turnKeys.length > 0 ? Math.max(...turnKeys.map(k => turnsObj[k])) : 0;

            let cls = 'ms-zone-chip';
            if (maxSingleTurn > spec.cap) cls += ' is-over';
            else if (maxSingleTurn === spec.cap) cls += ' is-full';
            else if (maxSingleTurn > 0) cls += ' has-used';

            let valText = `0/${spec.cap}`;
            if (turnKeys.length === 1 && turnKeys[0] === 1) {
                valText = `${turnsObj[1]}/${spec.cap}`;
            } else if (turnKeys.length > 0) {
                valText = turnKeys.map(k => `${k > 1 ? (TURN_CIRCLES[k] || ('#' + k)) : '①'}${turnsObj[k]}`).join(' ') + `/${spec.cap}`;
            }
            return `
                <div class="${cls}" data-zone-chip="${spec.code}">
                    <span class="ms-zone-chip-name">${spec.label}</span>
                    <span class="ms-zone-chip-val">${valText}</span>
                </div>
            `;
        }).join('');
    }

    function updateZoneBarOnly(filteredList) {
        const bar = bookSheet.querySelector('#ms-zone-bar');
        if (!bar) return;
        const activeRecs = filteredList.filter(r => !r.isCancelled);
        bar.innerHTML = buildZoneBarHtml(activeRecs);
    }

    function getRecNeeds(r) {
        const detail = getDetailInfo(r);
        const vegCnt = detail ? (detail.vegCount || 0) : 0;
        const vegType = detail && detail.vegType ? detail.vegType : '';
        const chairCnt = detail ? (detail.chairCount || 0) : 0;
        const strollerCnt = Math.max(r.stroller || 0, detail ? (detail.strollerCount || 0) : 0);
        const combinedText = [r.remark || '', detail ? (detail.note || '') : '', getStaffNoteText(r.id) || ''].join(' ');
        const dietAlerts = extractDietaryAlerts(combinedText);
        const isUnseated = !r.isCancelled && !getZoneEntry(r.id);
        const isLarge = !r.isCancelled && (r.pax || 0) >= 6;
        return { detail, vegCnt, vegType, chairCnt, strollerCnt, dietAlerts, isUnseated, isLarge };
    }

    function buildShiftSummaryText(recs) {
        const active = recs.filter(r => !r.isCancelled);
        const mealLabel = selectedMeal === 'LUNCH' ? '午餐' : (selectedMeal === 'DINNER' ? '晚餐' : '全日');
        let dateTitle = '全部日期';
        if (selectedDate !== 'ALL') {
            const parts = parseIsoParts(selectedDate);
            dateTitle = parts ? `${parts.mo}/${parts.d} (${parts.wd})` : selectedDate;
        }
        const totalGroups = active.length;
        const totalPax = active.reduce((s, r) => s + (r.pax || 0), 0);

        let totalCakes = 0;
        const cakeList = [];
        let vegTotal = 0, vegFull = 0, vegLacto = 0;
        const vegList = [];
        let chairTotal = 0, strollerTotal = 0;
        const dietList = [];
        const largeList = [];
        const zoneCounts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };

        active.forEach(r => {
            const n = getRecNeeds(r);
            const c = getCakeCount(r);
            if (c > 0) {
                totalCakes += c;
                cakeList.push(`${r.timeLabel} ${r.name}(${r.pax}位${c > 1 ? '·蛋糕×' + c : ''})`);
            }
            if (n.vegCnt > 0) {
                vegTotal += n.vegCnt;
                if (/蛋奶/.test(n.vegType)) vegLacto += n.vegCnt;
                else vegFull += n.vegCnt;
                vegList.push(`${r.timeLabel} ${r.name} 素×${n.vegCnt}${n.vegType ? '(' + n.vegType + ')' : ''}`);
            }
            chairTotal += n.chairCnt;
            strollerTotal += n.strollerCnt;
            if (n.dietAlerts.length > 0) {
                dietList.push(`${r.timeLabel} ${r.name}：${n.dietAlerts.join('、')}`);
            }
            if (n.isLarge) {
                const z = getZoneEntry(r.id);
                const zLbl = z && ZONE_LABEL_MAP[z.z] ? ` [${ZONE_LABEL_MAP[z.z]}]` : '';
                largeList.push(`${r.timeLabel} ${r.name} ${r.pax}位${zLbl}`);
            }
            const ze = getZoneEntry(r.id);
            if (ze && zoneCounts[ze.z] !== undefined) {
                zoneCounts[ze.z] += (r.pax || 0);
            }
        });

        const lines = [
            `【墨賞訂位交接】${dateTitle} ${mealLabel}`,
            `總計：${totalGroups} 組 / ${totalPax} 位`,
            `🎂 蛋糕：${totalCakes} 顆${cakeList.length ? '（' + cakeList.join('、') + '）' : ''}`
        ];
        if (vegTotal > 0) {
            const sub = [vegFull > 0 ? `全素${vegFull}` : '', vegLacto > 0 ? `蛋奶素${vegLacto}` : ''].filter(Boolean).join('/');
            lines.push(`🥬 素食：${vegTotal} 位${sub ? '（' + sub + '）' : ''} → ${vegList.join('、')}`);
        } else {
            lines.push(`🥬 素食：0 位`);
        }
        lines.push(`🪑 嬰兒椅：${chairTotal} 張｜🛒 推車：${strollerTotal} 台`);
        if (dietList.length > 0) {
            lines.push(`⚠️ 忌口/過敏：\n  - ${dietList.join('\n  - ')}`);
        }
        if (largeList.length > 0) {
            lines.push(`👥 大桌(≥6人)：${largeList.join('、')}`);
        }
        const zParts = ZONE_SPECS.map(s => `${s.label} ${zoneCounts[s.code]}/${s.cap}`);
        lines.push(`📍 桌區人數：${zParts.join('｜')}`);
        return lines.join('\n');
    }

    function buildFloorplanHtml(activeRecs) {
        const unassigned = activeRecs.filter(r => !getZoneEntry(r.id));
        if (selectedUnassignedId && !unassigned.some(r => r.id === selectedUnassignedId)) {
            selectedUnassignedId = '';
        }

        const unassignedHtml = unassigned.length > 0
            ? `
                <div class="ms-fp-unassigned">
                    <div class="ms-fp-section-title">
                        <span>待排位訂位（${unassigned.length} 組）${selectedUnassignedId ? ' — 請點擊下方任一桌區指派' : ' — 點擊訂位後再點下方桌區即可排位'}</span>
                    </div>
                    <div class="ms-fp-unassigned-list">
                        ${unassigned.map(r => `
                            <button type="button" class="ms-fp-pick-chip ${selectedUnassignedId === r.id ? 'selected' : ''}" data-fp-pick="${r.id}">
                                <span>${r.timeLabel}</span>
                                <span>${(r.name || '未填').replace(/</g, '&lt;')}</span>
                                <span class="ms-fp-pick-pax">${r.pax}位</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `
            : '';

        const renderZoneCard = (spec) => {
            const items = activeRecs
                .filter(r => {
                    const e = getZoneEntry(r.id);
                    return e && e.z === spec.code;
                })
                .sort((a, b) => (a.timeNum - b.timeNum) || (a.origIndex - b.origIndex));

            const turnSums = {};
            items.forEach(r => {
                const t = (getZoneEntry(r.id)?.t) || 1;
                turnSums[t] = (turnSums[t] || 0) + (r.pax || 0);
            });
            const turnKeys = Object.keys(turnSums).map(Number).sort((a, b) => a - b);
            const primaryUsed = turnSums[1] || (turnKeys.length ? turnSums[turnKeys[0]] : 0);
            const maxTurnUsed = turnKeys.length ? Math.max(...turnKeys.map(k => turnSums[k])) : 0;
            const remain = Math.max(0, spec.cap - primaryUsed);

            let cardCls = 'ms-fp-zone-card';
            if (maxTurnUsed > spec.cap) cardCls += ' is-over';
            else if (maxTurnUsed === spec.cap) cardCls += ' is-full';
            if (selectedUnassignedId) cardCls += ' is-drop-ready';

            // 視覺座位格子條（依第一輪主容量顯示）
            const dots = [];
            for (let i = 0; i < spec.cap; i++) {
                const isFilled = i < primaryUsed;
                const isOverDot = primaryUsed > spec.cap && i >= spec.cap - (primaryUsed - spec.cap);
                dots.push(`<span class="ms-fp-seat-dot ${isOverDot ? 'over' : (isFilled ? 'filled' : '')}"></span>`);
            }

            const capText = maxTurnUsed > spec.cap
                ? `${primaryUsed}/${spec.cap} 位 (超額!)`
                : (turnKeys.length > 1
                    ? turnKeys.map(k => `${k > 1 ? (TURN_CIRCLES[k] || ('#' + k)) : '①'}${turnSums[k]}`).join(' ') + ` / ${spec.cap}`
                    : `${primaryUsed}/${spec.cap} 位 · 剩 ${remain}`);

            const itemsHtml = items.length === 0
                ? `<div class="ms-fp-empty">${selectedUnassignedId ? '點擊此處指派到此桌' : '尚無排位'}</div>`
                : items.map(r => {
                    const entry = getZoneEntry(r.id);
                    const tMark = (entry && entry.t > 1) ? `<span class="ms-turn-tag">${TURN_CIRCLES[entry.t] || ('#' + entry.t)}</span>` : '';
                    const n = getRecNeeds(r);
                    const cakeCnt = getCakeCount(r);
                    const miniTags = [];
                    if (cakeCnt > 0) miniTags.push(`<span class="ms-cake-badge">🎂${cakeCnt > 1 ? '×' + cakeCnt : ''}</span>`);
                    if (n.vegCnt > 0) miniTags.push(`<span class="ms-alert-meta">素×${n.vegCnt}</span>`);
                    if (n.chairCnt > 0) miniTags.push(`<span class="ms-alert-meta">椅×${n.chairCnt}</span>`);
                    if (n.strollerCnt > 0) miniTags.push(`<span class="ms-alert-meta">推×${n.strollerCnt}</span>`);
                    if (n.dietAlerts.length > 0) miniTags.push(`<span class="ms-alert-meta">⚠️${n.dietAlerts[0]}</span>`);

                    const opts = ZONE_SPECS.map(z => `<option value="${z.code}" ${z.code === spec.code ? 'selected' : ''}>${z.label}</option>`).join('');
                    return `
                        <div class="ms-fp-item" data-fp-item-row="${r.id}">
                            <div class="ms-fp-item-left">
                                ${tMark}
                                <span class="ms-fp-item-time">${r.timeLabel}</span>
                                <a class="ms-fp-item-name" href="${r.snHref}">${(r.name || '未填').replace(/</g, '&lt;')}</a>
                                <span class="ms-fp-item-pax">${r.pax}位</span>
                                ${miniTags.join('')}
                            </div>
                            <div class="ms-fp-item-actions">
                                <select class="ms-fp-move-sel" data-fp-move="${r.id}" title="切換桌區">${opts}</select>
                                <button type="button" class="ms-fp-unseat-btn" data-fp-unseat="${r.id}" title="移出排位">✕</button>
                            </div>
                        </div>
                    `;
                }).join('');

            return `
                <div class="${cardCls}" data-fp-zone="${spec.code}">
                    <div class="ms-fp-zone-head">
                        <span class="ms-fp-zone-name">${spec.label}</span>
                        <span class="ms-fp-zone-cap">${capText}</span>
                    </div>
                    <div class="ms-fp-seats">${dots.join('')}</div>
                    <div class="ms-fp-zone-list">${itemsHtml}</div>
                </div>
            `;
        };

        const roomSpecs = ZONE_SPECS.filter(z => z.code === 'A' || z.code === 'B');
        const tableSpecs = ZONE_SPECS.filter(z => z.code !== 'A' && z.code !== 'B');
        const showRoomsFirst = seatStartMode === 'A';

        const roomsBlock = `
            <div class="ms-fp-group-label">包廂區（A包 10位 / B包 10位）</div>
            <div class="ms-fp-grid-rooms">${roomSpecs.map(renderZoneCard).join('')}</div>
        `;
        const tablesBlock = `
            <div class="ms-fp-group-label">鐵板台（C台 9位 / D台 10位 / E台 9位 / F台 9位）</div>
            <div class="ms-fp-grid-tables">${tableSpecs.map(renderZoneCard).join('')}</div>
        `;

        return `
            <div class="ms-floorplan-wrap" id="ms-floorplan-view">
                ${unassignedHtml}
                ${showRoomsFirst ? (roomsBlock + tablesBlock) : (tablesBlock + roomsBlock)}
            </div>
        `;
    }

    function renderBookSheet() {
        returnAllCheckboxesToTable();

        const baseFiltered = activeRecords.filter(r => {
            if (hideCancelled && r.isCancelled) return false;
            if (selectedDate !== 'ALL' && r.dateIso !== selectedDate) return false;
            if (selectedMeal === 'LUNCH' && !(r.timeNum >= 1130 && r.timeNum <= 1400)) return false;
            if (selectedMeal === 'DINNER' && !(r.timeNum >= 1730 && r.timeNum <= 2100)) return false;
            const checked = r.cb ? r.cb.checked : r.isChecked;
            if (onlyUnproc && checked) return false;
            return true;
        });
        saveViewState();
        bookSheet.classList.toggle('ms-tools-collapsed', toolsCollapsed);
        recordGuestHistory(activeRecords);
        prunePendingByRecords(activeRecords);
        renderNewOrderBanner();
        scheduleDetailSync(baseFiltered);
        const totalCakes = baseFiltered.reduce((acc, r) => acc + getCakeCount(r), 0);

        // 計算特殊需求快篩筆數
        const qfCounts = { veg: 0, chair: 0, stroller: 0, diet: 0, unseated: 0, large: 0 };
        baseFiltered.forEach(r => {
            if (r.isCancelled) return;
            const n = getRecNeeds(r);
            if (n.vegCnt > 0) qfCounts.veg++;
            if (n.chairCnt > 0) qfCounts.chair++;
            if (n.strollerCnt > 0) qfCounts.stroller++;
            if (n.dietAlerts.length > 0) qfCounts.diet++;
            if (n.isUnseated) qfCounts.unseated++;
            if (n.isLarge) qfCounts.large++;
        });

        let filtered = onlyCake ? baseFiltered.filter(r => getCakeCount(r) > 0) : baseFiltered;
        if (quickFilterKey) {
            filtered = filtered.filter(r => {
                if (r.isCancelled) return false;
                const n = getRecNeeds(r);
                if (quickFilterKey === 'veg') return n.vegCnt > 0;
                if (quickFilterKey === 'chair') return n.chairCnt > 0;
                if (quickFilterKey === 'stroller') return n.strollerCnt > 0;
                if (quickFilterKey === 'diet') return n.dietAlerts.length > 0;
                if (quickFilterKey === 'unseated') return n.isUnseated;
                if (quickFilterKey === 'large') return n.isLarge;
                return true;
            });
        }

        saveNavQueue(filtered);

        // 登入／切換日期後若開啟自動切位，自動幫未排位訂位切位
        if (autoSeatEnabled && !isMerging && filtered.length > 0) {
            const hasUnassigned = filtered.some(r => !r.isCancelled && r.pax <= 10 && !getZoneEntry(r.id));
            if (hasUnassigned) {
                const autoRes = autoAssignZones(filtered);
                if (autoRes.assignedCount > 0) {
                    seatHintText = seatStartMode === 'A' ? '自動切位 (A包起)' : (seatStartMode === 'C' ? '自動切位 (C台起)' : (autoRes.usedABFirst ? '自動切位 (智慧·AB優先)' : '自動切位 (智慧·C台起)'));
                }
            }
        }

        filtered.sort((a, b) => {
            if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
            if (a.timeNum !== b.timeNum) return a.timeNum - b.timeNum;
            const za = getZoneCode(a.id) || 'ZZ';
            const zb = getZoneCode(b.id) || 'ZZ';
            if (za !== zb) return za.localeCompare(zb);
            return a.origIndex - b.origIndex;
        });

        const activeRecs = filtered.filter(r => !r.isCancelled);
        const totalPax = activeRecs.reduce((acc, r) => acc + r.pax, 0);
        const totalGroups = activeRecs.length;

        const slotPaxMap = {};
        activeRecs.forEach(r => {
            const key = `${r.dateIso}_${r.timeLabel}`;
            slotPaxMap[key] = (slotPaxMap[key] || 0) + r.pax;
        });

        const p = selectedDate !== 'ALL' ? parseIsoParts(selectedDate) : null;
        const dateHeadingHtml = p
            ? `<span class="ms-hand-val">${p.mo}</span> 月 <span class="ms-hand-val">${p.d}</span> 日 / 星期 <span class="ms-hand-val ms-hand-wd">${p.wd}</span>`
            : `<span class="ms-hand-val" style="min-width:110px;font-size:22px;">本頁全部日期</span>`;

        const allOptionDates = Array.from(new Set([...uniqueDates, todayIso, tomorrowIso, ...(selectedDate !== 'ALL' ? [selectedDate] : [])])).filter(Boolean).sort();
        const dateOptionsHtml =
            `<option value="ALL" ${selectedDate === 'ALL' ? 'selected' : ''}>本頁全部日期 (${baseRecords.length}筆)</option>` +
            allOptionDates.map(d => {
                const tag = d === todayIso ? ' [今天]' : (d === tomorrowIso ? ' [明天]' : '');
                return `<option value="${d}" ${selectedDate === d ? 'selected' : ''}>${formatDateWithWeekday(d)}${tag}</option>`;
            }).join('');

        const mealPrintLabel = selectedMeal === 'LUNCH' ? '午' : (selectedMeal === 'DINNER' ? '晚' : '全天');

        bookSheet.innerHTML = `
            <div class="ms-book-topbar">
                <div class="ms-ledger-date-heading">
                    <button type="button" class="ms-date-nav-btn" id="ms-prev-day-btn" title="前一天">◀ 前一天</button>
                    ${dateHeadingHtml}
                    <button type="button" class="ms-date-nav-btn" id="ms-next-day-btn" title="後一天">後一天 ▶</button>
                    <span class="ms-date-controls">
                        <select class="ms-date-picker-select" id="ms-date-select" aria-label="切換日期">
                            ${dateOptionsHtml}
                        </select>
                        <input type="date" class="ms-date-picker-input" id="ms-date-native" value="${selectedDate !== 'ALL' ? selectedDate : todayIso}" aria-label="選擇任意日期">
                    </span>
                </div>
                <div class="ms-meal-heading">
                    <span class="ms-meal-label">餐期：</span>
                    <span class="ms-meal-print-val">${mealPrintLabel}</span>
                    ${totalCakes > 0 ? `<span class="ms-cake-print-val">🎂 蛋糕：${totalCakes} 顆</span>` : ''}
                    <div class="ms-meal-tabs" role="group">
                        <button type="button" class="ms-meal-btn ${selectedMeal === 'LUNCH' ? 'active' : ''}" data-meal="LUNCH">午</button>
                        <button type="button" class="ms-meal-btn ${selectedMeal === 'DINNER' ? 'active' : ''}" data-meal="DINNER">晚</button>
                        <button type="button" class="ms-meal-btn ${selectedMeal === 'ALL' ? 'active' : ''}" data-meal="ALL">全天</button>
                    </div>
                    <button type="button" class="ms-collapse-tools-btn ${toolsCollapsed ? 'is-collapsed' : ''}" id="ms-collapse-tools-btn" title="收合或展開上方工具列與快篩">${toolsCollapsed ? '▾ 展開工具' : '▴ 收合工具'}</button>
                </div>
            </div>

            <div class="ms-book-toolbar">
                <div class="ms-book-tools-left">
                    <button type="button" class="ms-mini-btn ${selectedDate === todayIso ? 'active' : ''}" data-jump="today">今天</button>
                    <button type="button" class="ms-mini-btn ${selectedDate === tomorrowIso ? 'active' : ''}" data-jump="tomorrow">明天</button>
                    <button type="button" class="ms-mini-btn ${selectedDate === 'ALL' ? 'active' : ''}" data-jump="all">本頁全部</button>
                    <button type="button" class="ms-mini-btn ${onlyUnproc ? 'active' : ''}" id="ms-only-unproc-btn">只看未確認</button>
                    <button type="button" class="ms-mini-btn ${hideCancelled ? 'active' : ''}" id="ms-hide-cancel-btn">${hideCancelled ? '已隱藏取消' : '顯示取消中'}</button>
                    <div class="ms-view-switch" title="切換訂位列表或鐵板桌位圖">
                        <button type="button" class="ms-view-btn ${bookViewMode === 'LIST' ? 'active' : ''}" data-view-mode="LIST">📋 訂位列表</button>
                        <button type="button" class="ms-view-btn ${bookViewMode === 'FLOOR' ? 'active' : ''}" data-view-mode="FLOOR">🗺️ 鐵板桌位圖</button>
                    </div>
                    <div class="ms-seg-group" title="選擇自動切位的開桌起手順序">
                        <button type="button" class="ms-seg-btn ${seatStartMode === 'C' ? 'active' : ''}" data-seat-start="C">C台起</button>
                        <button type="button" class="ms-seg-btn ${seatStartMode === 'A' ? 'active' : ''}" data-seat-start="A">A包起</button>
                        <button type="button" class="ms-seg-btn ${seatStartMode === 'AUTO' ? 'active' : ''}" data-seat-start="AUTO">智慧</button>
                    </div>
                    <button type="button" class="${autoSeatEnabled ? 'ms-clear-seat-btn' : 'ms-auto-seat-btn'}" id="ms-toggle-seat-btn">${autoSeatEnabled ? '✕ 取消切位' : '🤖 自動切位'}</button>
                    <button type="button" class="ms-print-btn" id="ms-sheet-print-btn">🖨️ 列印 (A4)</button>
                    <button type="button" class="ms-copy-summary-btn" id="ms-copy-summary-btn" title="複製當日午/晚餐交接摘要貼到 LINE">📋 複製交接摘要</button>
                    <button type="button" class="ms-sound-toggle-btn ${soundAlertEnabled ? '' : 'is-muted'}" id="ms-sound-toggle-btn" title="新進未處理訂位提示音與震動">${soundAlertEnabled ? '🔔 提醒音' : '🔕 靜音'}</button>
                    <span class="ms-quick-search-wrap">
                        <input type="text" class="ms-quick-search-input" id="ms-quick-search" placeholder="快搜姓名/電話後3碼" value="${quickSearchQuery.replace(/"/g, '&quot;')}">
                        <button type="button" class="ms-quick-search-clear ${quickSearchQuery ? 'show' : ''}" id="ms-quick-search-clear" title="清除搜尋">✕</button>
                    </span>
                </div>
                <div class="ms-book-tools-right">
                    ${seatHintText ? `<span class="ms-seat-hint">${seatHintText}</span>` : ''}
                    ${mergeStatusText ? `<span class="ms-merge-badge ${isMerging ? 'loading' : ''}">${mergeStatusText}</span>` : ''}
                    <button type="button" class="ms-cake-summary-btn ${onlyCake ? 'active' : ''}" id="ms-cake-filter-btn" title="點擊只看需要蛋糕的訂位">🎂 蛋糕 ${totalCakes} 顆${detailSyncingCount > 0 ? ' · 同步中' : ''}</button>
                    <span class="ms-book-stat-text">${totalGroups} 組 · 共 ${totalPax} 位</span>
                </div>
            </div>

            <div class="ms-quick-filter-bar" id="ms-quick-filter-bar">
                <span class="ms-qf-label">快篩：</span>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'veg' ? 'active' : (qfCounts.veg > 0 ? 'has-alert-hit' : '')}" data-qf="veg">🥬 素食 <span class="ms-qf-cnt">${qfCounts.veg}</span></button>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'chair' ? 'active' : (qfCounts.chair > 0 ? 'has-alert-hit' : '')}" data-qf="chair">🪑 嬰兒椅 <span class="ms-qf-cnt">${qfCounts.chair}</span></button>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'stroller' ? 'active' : (qfCounts.stroller > 0 ? 'has-alert-hit' : '')}" data-qf="stroller">🛒 推車 <span class="ms-qf-cnt">${qfCounts.stroller}</span></button>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'diet' ? 'active' : (qfCounts.diet > 0 ? 'has-alert-hit' : '')}" data-qf="diet">⚠️ 忌口/過敏 <span class="ms-qf-cnt">${qfCounts.diet}</span></button>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'unseated' ? 'active' : (qfCounts.unseated > 0 ? 'has-hit' : '')}" data-qf="unseated">📍 未排位 <span class="ms-qf-cnt">${qfCounts.unseated}</span></button>
                <button type="button" class="ms-qf-btn ${quickFilterKey === 'large' ? 'active' : (qfCounts.large > 0 ? 'has-hit' : '')}" data-qf="large">👥 大桌≥6人 <span class="ms-qf-cnt">${qfCounts.large}</span></button>
            </div>

            <div class="ms-zone-bar" id="ms-zone-bar">
                ${buildZoneBarHtml(activeRecs)}
            </div>

            ${bookViewMode === 'FLOOR' ? buildFloorplanHtml(activeRecs) : ''}
            <div class="ms-ledger-wrap" style="${bookViewMode === 'FLOOR' ? 'display:none;' : ''}">
                <table class="ms-ledger-table">
                    <thead>
                        <tr>
                            <th class="col-zone">桌區</th>
                            <th class="col-time">時間</th>
                            <th class="col-proc">確認</th>
                            <th class="col-name">姓名</th>
                            <th class="col-pax">人數</th>
                            <th class="col-phone">電話</th>
                            <th class="col-remark">備註</th>
                            <th class="col-recorder">記錄人<br>填寫日</th>
                        </tr>
                    </thead>
                    <tbody id="ms-ledger-tbody"></tbody>
                </table>
            </div>
        `;

        const ledgerTbody = bookSheet.querySelector('#ms-ledger-tbody');
        let lastDate = null;
        let lastSlotKey = null;

        filtered.forEach(r => {
            if (selectedDate === 'ALL' && r.dateIso !== lastDate) {
                lastDate = r.dateIso;
                lastSlotKey = null;
                const dayRecs = filtered.filter(x => x.dateIso === r.dateIso && !x.isCancelled);
                const dayPax = dayRecs.reduce((acc, x) => acc + x.pax, 0);
                const sepTr = document.createElement('tr');
                sepTr.className = 'ms-date-sep-row';
                sepTr.innerHTML = `<td colspan="8">${formatDateWithWeekday(r.dateIso)}　—　${dayRecs.length} 組 · ${dayPax} 位</td>`;
                ledgerTbody.appendChild(sepTr);
            }

            const slotKey = `${r.dateIso}_${r.timeLabel}`;
            const isSlotStart = (slotKey !== lastSlotKey);
            lastSlotKey = slotKey;

            const checked = r.cb ? r.cb.checked : r.isChecked;
            const tr = document.createElement('tr');
            tr.className = 'ms-booking-row';
            const haystack = `${r.name} ${r.phoneText} ${r.emailText} ${r.remark} ${getStaffNoteText(r.id)} ${r.sn}`.toLowerCase();
            tr.dataset.search = haystack;
            if (quickSearchQuery && !haystack.includes(quickSearchQuery.toLowerCase())) {
                tr.style.display = 'none';
            }
            if (isSlotStart) tr.classList.add('ms-slot-start');
            if (!checked) tr.classList.add('ms-row-unproc');
            if (r.isCancelled) tr.classList.add('ms-row-cancelled');

            const curZone = getZoneCode(r.id);
            const curZoneLabel = formatZoneBadge(r.id);
            const slotTotal = slotPaxMap[slotKey] || 0;
            const timeCellHtml = isSlotStart
                ? `<span class="ms-time-main">${r.timeLabel}</span><span class="ms-time-sub">${slotTotal}位</span>`
                : `<span class="ms-time-cont" title="${r.timeLabel}"></span>`;

            const contactHtml = r.phoneText
                ? `<a class="ms-phone-link" href="${r.phoneHref}">${r.phoneText}</a>`
                : (r.emailText ? `<a class="ms-phone-link" href="${r.emailHref}">${r.emailText}</a>` : '—');

            const remarkParts = [];
            const detail = getDetailInfo(r);
            const cakeMatch = getCakeMatch(r);
            const cakeStatus = cakeMatch.status;
            const rowCakeCnt = getCakeCount(r);
            if (rowCakeCnt > 0) {
                const srcTag = cakeMatch.fromReasonOnly ? '<span class="ms-cake-src">(慶生目的)</span>' : '';
                remarkParts.push(`<span class="ms-cake-badge">🎂 蛋糕${rowCakeCnt > 1 ? '×' + rowCakeCnt : ''}${srcTag}</span>`);
            } else if (cakeStatus === 'SAME_DAY') {
                remarkParts.push(`<span class="ms-nocake-badge">當日訂(無蛋糕)</span>`);
            }
            const needs = getRecNeeds(r);
            const vegType = needs.vegType ? `(${needs.vegType})` : '';
            if (needs.vegCnt > 0) remarkParts.push(`<span class="ms-alert-meta">素食×${needs.vegCnt}${vegType}</span>`);
            if (needs.chairCnt > 0) remarkParts.push(`<span class="ms-alert-meta">嬰兒椅×${needs.chairCnt}</span>`);
            if (needs.strollerCnt > 0) remarkParts.push(`<span class="ms-alert-meta">推車×${needs.strollerCnt}</span>`);
            needs.dietAlerts.forEach(tag => {
                remarkParts.push(`<span class="ms-alert-meta">⚠️ ${tag}</span>`);
            });
            const vipInfo = getRepeatGuestInfo(r);
            const vipBadgeHtml = vipInfo
                ? `<button type="button" class="ms-vip-badge" data-vip-date="${vipInfo.lastDate}" data-vip-note="${(vipInfo.lastNote || '').replace(/"/g, '&quot;')}" title="上次來訪：${vipInfo.lastDate}${vipInfo.lastNote ? '｜' + vipInfo.lastNote : ''}">⭐熟客×${vipInfo.count}</button>`
                : '';
            if (r.amount) remarkParts.push(`<span class="ms-remark-pay">$${r.amount}</span>`);
            if (r.isCancelled) remarkParts.push(`<span class="ms-remark-meta" style="background:#fdecef;color:#d40023;">已取消</span>`);
            if (r.remark) remarkParts.push(`<span class="ms-remark-text">${r.remark}</span>`);

            const shortDate = formatShortMonthDay(r.createdAt);
            const recorderText = [r.updater || (r.bkType.includes('網路') ? '網路' : ''), shortDate].filter(Boolean).join('<br>');
            const typeDot = r.bkType.includes('網路')
                ? '<span class="ms-type-dot online">網</span>'
                : '<span class="ms-type-dot onsite">現</span>';

            tr.innerHTML = `
                <td class="col-zone">
                    <button type="button" class="ms-zone-btn ${curZone ? 'has-zone' : ''}" title="點擊切換桌區">${curZoneLabel || '·'}</button>
                </td>
                <td class="col-time">${timeCellHtml}</td>
                <td class="col-proc">
                    <label class="ms-proc-cell ${checked ? 'is-checked' : ''}">
                        <span class="ms-proc-mark">${checked ? '✓' : ''}</span>
                    </label>
                </td>
                <td class="col-name">
                    <a class="ms-name-link" href="${r.snHref}">${r.name || '（未填）'}</a>${typeDot}${vipBadgeHtml}
                </td>
                <td class="col-pax">${r.pax >= 6 ? `<span class="ms-pax-big">${r.pax}</span>` : r.pax}</td>
                <td class="col-phone" title="${r.sn}">
                    ${contactHtml}
                </td>
                <td class="col-remark">
                    <div class="ms-remark-cell-wrap">
                        ${remarkParts.join(' ')}
                        <button type="button" class="ms-staff-note-btn ${getStaffNoteText(r.id) ? 'has-note' : ''}" data-note-id="${r.id}">${getStaffNoteText(r.id) ? getStaffNoteText(r.id).replace(/</g, '&lt;') : '＋註記'}</button>
                    </div>
                </td>
                <td class="col-recorder">${recorderText || '—'}</td>
            `;

            const zoneBtn = tr.querySelector('.ms-zone-btn');
            zoneBtn.addEventListener('click', () => {
                openZonePicker(r, filtered);
            });

            // 點擊備註區本機手寫小註記（內嵌輸入框，Enter 或失焦自動存於平板）
            const noteBtn = tr.querySelector('.ms-staff-note-btn');
            if (noteBtn) {
                noteBtn.addEventListener('click', () => {
                    const wrap = noteBtn.parentElement;
                    const inp = document.createElement('input');
                    inp.type = 'text';
                    inp.className = 'ms-staff-note-input';
                    inp.placeholder = '例如：#4 $5000 餐券×2';
                    inp.value = getStaffNoteText(r.id);
                    wrap.replaceChild(inp, noteBtn);
                    inp.focus();
                    inp.select();

                    let committed = false;
                    const commitNote = () => {
                        if (committed) return;
                        committed = true;
                        const val = inp.value.trim();
                        setStaffNote(r.id, val, r.dateIso);
                        renderBookSheet();
                    };
                    inp.addEventListener('blur', commitNote);
                    inp.addEventListener('keydown', (ev) => {
                        if (ev.key === 'Enter') { ev.preventDefault(); commitNote(); }
                        else if (ev.key === 'Escape') {
                            committed = true;
                            if (inp.parentElement === wrap) wrap.replaceChild(noteBtn, inp);
                        }
                    });
                });
            }

            const cell = tr.querySelector('.ms-proc-cell');
            if (r.cb && isTabletActive()) {
                cell.appendChild(r.cb);
                checkboxHomeMap.get(r.cb).cell = cell;
                if (!r.cb.dataset.msBound) {
                    r.cb.dataset.msBound = '1';
                    r.cb.addEventListener('change', () => {
                        const c = r.cb.checked;
                        r.isChecked = c;
                        const activeCell = checkboxHomeMap.get(r.cb)?.cell;
                        if (activeCell) {
                            activeCell.classList.toggle('is-checked', c);
                            const m = activeCell.querySelector('.ms-proc-mark');
                            if (m) m.textContent = c ? '✓' : '';
                            activeCell.closest('tr')?.classList.toggle('ms-row-unproc', !c);
                        }
                    });
                }
            } else if (isTabletActive()) {
                const remoteCb = document.createElement('input');
                remoteCb.type = 'checkbox';
                remoteCb.className = 'ms-remote-cb';
                remoteCb.checked = r.isChecked;
                remoteCb.addEventListener('change', () => {
                    if (IS_LIVE_SITE) {
                        updateRemoteProcStatus(r, remoteCb.checked, cell);
                    } else {
                        r.isChecked = remoteCb.checked;
                        cell.classList.toggle('is-checked', r.isChecked);
                        cell.querySelector('.ms-proc-mark').textContent = r.isChecked ? '✓' : '';
                        tr.classList.toggle('ms-row-unproc', !r.isChecked);
                    }
                });
                cell.appendChild(remoteCb);
            }

            ledgerTbody.appendChild(tr);
        });

        const blankNeed = filtered.length >= 16 ? 2 : Math.max(2, 6 - filtered.length);
        if (filtered.length === 0) {
            const emptyTr = document.createElement('tr');
            emptyTr.innerHTML = `<td colspan="8" style="text-align:center;padding:24px 12px;color:#706a60;font-weight:600;">目前日期與餐期條件下沒有訂位資料</td>`;
            ledgerTbody.appendChild(emptyTr);
        }
        for (let i = 0; i < blankNeed; i++) {
            const bTr = document.createElement('tr');
            bTr.className = 'ms-blank-row';
            bTr.innerHTML = '<td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>';
            ledgerTbody.appendChild(bTr);
        }

        bookSheet.querySelector('#ms-prev-day-btn').addEventListener('click', () => {
            seatHintText = '';
            selectedDate = shiftIsoDate(selectedDate, -1);
            loadMergedDate(selectedDate);
        });
        bookSheet.querySelector('#ms-next-day-btn').addEventListener('click', () => {
            seatHintText = '';
            selectedDate = shiftIsoDate(selectedDate, 1);
            loadMergedDate(selectedDate);
        });

        const qsInput = bookSheet.querySelector('#ms-quick-search');
        const qsClear = bookSheet.querySelector('#ms-quick-search-clear');
        const applyQuickSearch = () => {
            quickSearchQuery = qsInput.value.trim();
            qsClear.classList.toggle('show', Boolean(quickSearchQuery));
            const q = quickSearchQuery.toLowerCase();
            ledgerTbody.querySelectorAll('tr.ms-booking-row').forEach(rowEl => {
                const hay = rowEl.dataset.search || '';
                rowEl.style.display = (!q || hay.includes(q)) ? '' : 'none';
            });
            ledgerTbody.querySelectorAll('tr.ms-blank-row').forEach(rowEl => {
                rowEl.style.display = q ? 'none' : '';
            });
        };
        qsInput.addEventListener('input', applyQuickSearch);
        qsClear.addEventListener('click', () => {
            qsInput.value = '';
            applyQuickSearch();
            qsInput.focus();
        });

        bookSheet.querySelector('#ms-date-select').addEventListener('change', (e) => {
            seatHintText = '';
            selectedDate = e.target.value;
            loadMergedDate(selectedDate);
        });
        bookSheet.querySelector('#ms-date-native').addEventListener('change', (e) => {
            if (!e.target.value) return;
            seatHintText = '';
            selectedDate = e.target.value;
            loadMergedDate(selectedDate);
        });
        const collapseBtn = bookSheet.querySelector('#ms-collapse-tools-btn');
        if (collapseBtn) {
            collapseBtn.addEventListener('click', () => {
                toolsCollapsed = !toolsCollapsed;
                try { localStorage.setItem(TOOLS_COLLAPSE_KEY, toolsCollapsed ? '1' : '0'); } catch (e) {}
                renderBookSheet();
            });
        }
        bookSheet.querySelectorAll('.ms-meal-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                seatHintText = '';
                selectedMeal = btn.getAttribute('data-meal');
                renderBookSheet();
            });
        });
        bookSheet.querySelector('#ms-only-unproc-btn').addEventListener('click', () => {
            onlyUnproc = !onlyUnproc;
            renderBookSheet();
        });
        bookSheet.querySelector('#ms-hide-cancel-btn').addEventListener('click', () => {
            hideCancelled = !hideCancelled;
            try { localStorage.setItem(HIDE_CANCEL_KEY, hideCancelled ? '1' : '0'); } catch (e) {}
            renderBookSheet();
        });
        bookSheet.querySelector('#ms-cake-filter-btn').addEventListener('click', () => {
            onlyCake = !onlyCake;
            renderBookSheet();
        });
        bookSheet.querySelectorAll('[data-view-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                bookViewMode = btn.getAttribute('data-view-mode') || 'LIST';
                selectedUnassignedId = '';
                renderBookSheet();
            });
        });
        bookSheet.querySelectorAll('[data-seat-start]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-seat-start') || 'AUTO';
                seatStartMode = mode;
                try { localStorage.setItem(SEAT_START_KEY, mode); } catch (e) {}
                // 切換起手桌區時立即以新順序重排目前畫面訂位
                autoSeatEnabled = true;
                try { localStorage.setItem(AUTO_SEAT_KEY, '1'); } catch (e) {}
                filtered.forEach(r => { delete zoneMap[r.id]; });
                const res = autoAssignZones(filtered);
                seatHintText = mode === 'A' ? '自動切位 (A包起)' : (mode === 'C' ? '自動切位 (C台起)' : (res.usedABFirst ? '自動切位 (智慧·AB優先)' : '自動切位 (智慧·C台起)'));
                showBookToast(mode === 'A' ? '已切換為「A包開始」排位' : (mode === 'C' ? '已切換為「C台開始」排位' : '已切換為「智慧判斷」排位'));
                renderBookSheet();
            });
        });
        if (bookViewMode === 'FLOOR') {
            bookSheet.querySelectorAll('[data-fp-pick]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const rid = btn.getAttribute('data-fp-pick') || '';
                    selectedUnassignedId = (selectedUnassignedId === rid) ? '' : rid;
                    renderBookSheet();
                });
            });
            bookSheet.querySelectorAll('[data-fp-zone]').forEach(card => {
                card.addEventListener('click', (e) => {
                    if (!selectedUnassignedId) return;
                    if (e.target.closest('a, select, button')) return;
                    const z = card.getAttribute('data-fp-zone');
                    const rec = activeRecs.find(r => r.id === selectedUnassignedId);
                    if (rec && z) {
                        setZoneEntry(rec.id, z, 1, rec.dateIso);
                        selectedUnassignedId = '';
                        showBookToast(`已將 ${rec.name || '訂位'} 指派至 ${ZONE_LABEL_MAP[z] || z}`);
                        renderBookSheet();
                    }
                });
            });
            bookSheet.querySelectorAll('[data-fp-move]').forEach(sel => {
                sel.addEventListener('click', (e) => e.stopPropagation());
                sel.addEventListener('change', (e) => {
                    const rid = sel.getAttribute('data-fp-move');
                    const newZ = sel.value;
                    const rec = activeRecs.find(r => r.id === rid);
                    if (rec && newZ) {
                        const oldEntry = getZoneEntry(rid);
                        setZoneEntry(rid, newZ, oldEntry ? oldEntry.t : 1, rec.dateIso);
                        renderBookSheet();
                    }
                });
            });
            bookSheet.querySelectorAll('[data-fp-unseat]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const rid = btn.getAttribute('data-fp-unseat');
                    if (rid) {
                        delete zoneMap[rid];
                        saveZones(zoneMap);
                        renderBookSheet();
                    }
                });
            });
        }
        bookSheet.querySelector('#ms-toggle-seat-btn').addEventListener('click', () => {
            if (autoSeatEnabled) {
                // 取消切位：關閉自動切位並清除目前畫面排位
                autoSeatEnabled = false;
                try { localStorage.setItem(AUTO_SEAT_KEY, '0'); } catch (e) {}
                filtered.forEach(r => { delete zoneMap[r.id]; });
                saveZones(zoneMap);
                seatHintText = '已取消切位';
            } else {
                // 重新開啟自動切位並立即切位
                autoSeatEnabled = true;
                try { localStorage.setItem(AUTO_SEAT_KEY, '1'); } catch (e) {}
                const res = autoAssignZones(filtered);
                seatHintText = seatStartMode === 'A' ? '自動切位 (A包起)' : (seatStartMode === 'C' ? '自動切位 (C台起)' : (res.usedABFirst ? '自動切位 (智慧·AB優先)' : '自動切位 (智慧·C台起)'));
            }
            renderBookSheet();
        });
        bookSheet.querySelector('#ms-sheet-print-btn').addEventListener('click', () => {
            (window.AndroidBridge && window.AndroidBridge.printPage) ? window.AndroidBridge.printPage() : window.print();
        });
        bookSheet.querySelector('#ms-copy-summary-btn').addEventListener('click', () => {
            const txt = buildShiftSummaryText(baseFiltered);
            copyBookText(txt, '已複製交接摘要，可直接貼上 LINE');
        });
        bookSheet.querySelector('#ms-sound-toggle-btn').addEventListener('click', () => {
            soundAlertEnabled = !soundAlertEnabled;
            try { localStorage.setItem(SOUND_ALERT_KEY, soundAlertEnabled ? '1' : '0'); } catch (e) {}
            if (soundAlertEnabled) {
                playNewBookingChime();
                showBookToast('已開啟新訂位提示音與震動');
            } else {
                showBookToast('已切換為靜音');
            }
            renderBookSheet();
        });
        bookSheet.querySelectorAll('.ms-qf-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-qf') || '';
                quickFilterKey = (quickFilterKey === key) ? '' : key;
                renderBookSheet();
            });
        });
        bookSheet.querySelectorAll('.ms-vip-badge').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const d = btn.getAttribute('data-vip-date') || '';
                const n = btn.getAttribute('data-vip-note') || '';
                showBookToast(`⭐ 熟客紀錄｜上次來訪：${d}${n ? '｜備註：' + n : ''}`);
            });
        });
        bookSheet.querySelectorAll('[data-jump]').forEach(btn => {
            btn.addEventListener('click', () => {
                seatHintText = '';
                const target = btn.getAttribute('data-jump');
                if (target === 'today') selectedDate = todayIso;
                else if (target === 'tomorrow') selectedDate = tomorrowIso;
                else if (target === 'all') selectedDate = 'ALL';
                loadMergedDate(selectedDate);
            });
        });
    }

    // ================= 每 5 分鐘背景檢查未處理新單 =================
    async function checkNewBookingsSilently() {
        if (!IS_LIVE_SITE || !isTabletActive()) return;
        try {
            const res = await fetch(`Booking_list.php?Page=1&_chk=${Date.now()}`, { credentials: 'include' });
            if (!res.ok) return;
            const htmlTxt = await res.text();
            const doc = new DOMParser().parseFromString(htmlTxt, 'text/html');
            const latestRows = extractRecordsFromDoc(doc, false);

            let foundAny = false;
            latestRows.forEach(r => {
                if (r.sn && !knownSnSet.has(r.sn)) {
                    knownSnSet.add(r.sn);
                    if (!r.isChecked && !r.isCancelled) {
                        if (!pendingNewOrders.some(o => o.sn === r.sn)) {
                            pendingNewOrders.push({
                                sn: r.sn,
                                dateIso: r.dateIso,
                                timeLabel: r.timeLabel,
                                name: r.name,
                                pax: r.pax,
                                ts: Date.now()
                            });
                            savePendingNewOrders();
                            foundAny = true;
                        }
                    }
                }
            });

            if (foundAny) {
                renderNewOrderBanner();
                triggerNewBookingAlert();
            }

            const twoDay = await fetchAllPagesInRange(todayIso, tomorrowIso, true);
            renderPaxSummary(aggregateTwoDays(twoDay.records));
        } catch (e) {}
    }

    if (IS_LIVE_SITE) {
        fetchAllPagesInRange(todayIso, tomorrowIso, false)
            .then(res => renderPaxSummary(aggregateTwoDays(res.records)))
            .catch(() => {});

        setInterval(checkNewBookingsSilently, 5 * 60 * 1000);

        // 後台 Session 自動保活（每 4 分鐘靜默 ping，逾時即頂部提醒防掉資料）
        let sessionExpiredBannerShown = false;
        function showListSessionExpired() {
            if (sessionExpiredBannerShown) return;
            sessionExpiredBannerShown = true;
            const bar = document.createElement('div');
            bar.className = 'ms-session-banner show';
            bar.innerHTML = `
                <span>⚠️ 後台登入已逾時，請先重新登入以免操作失效</span>
                <button type="button" class="ms-session-relogin">重新登入</button>
            `;
            bar.querySelector('.ms-session-relogin').addEventListener('click', () => {
                window.location.href = '../login.php';
            });
            document.body.prepend(bar);
        }
        async function keepSessionAlive() {
            try {
                const res = await fetch(`Booking_list.php?Page=1&_ka=${Date.now()}`, { credentials: 'include' });
                if (res.url && /login\.php/i.test(res.url)) {
                    showListSessionExpired();
                    return;
                }
                const txt = await res.text();
                if (/login\.php/i.test(txt) && !txt.includes('table-container')) {
                    showListSessionExpired();
                }
            } catch (e) {}
        }
        setInterval(keepSessionAlive, 4 * 60 * 1000);
    }

    // 右下角切換鈕
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'ms-mode-fab';
    document.body.appendChild(fab);

    function setTabletMode(enabled) {
        document.body.classList.toggle('ms-tablet-mode', enabled);
        document.body.classList.remove('ms-drawer-open');
        fab.textContent = enabled ? '切換原版' : '訂位本模式';
        try { localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch (e) {}

        if (enabled) {
            applyKeepAwake(keepAwakeEnabled);
            if (IS_LIVE_SITE && selectedDate !== 'ALL') {
                loadMergedDate(selectedDate);
            } else {
                renderBookSheet();
            }
        } else {
            returnAllCheckboxesToTable();
        }
    }

    fab.addEventListener('click', () => {
        setTabletMode(!document.body.classList.contains('ms-tablet-mode'));
    });

    let initialEnabled = true;
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === '0') initialEnabled = false;
    } catch (e) {}
    setTabletMode(initialEnabled);
})();
