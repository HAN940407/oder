(function () {
    'use strict';

    const form = document.getElementById('myForm');
    const dateInput = document.getElementById('Booking_Date');
    if (!form || !dateInput) return;
    if (document.getElementById('ms-edit-fab')) return;

    const STORAGE_KEY = 'mosun_tablet_mode_enabled';
    const NAV_QUEUE_KEY = 'mosun_tablet_nav_queue_v1';
    let isDirty = false;
    let dirtyReady = false;
    setTimeout(() => { dirtyReady = true; }, 600);

    function markDirty() {
        if (!dirtyReady) return;
        isDirty = true;
        const dot = document.getElementById('me-dirty-dot');
        if (dot) dot.classList.add('show');
    }

    function clearDirty() {
        isDirty = false;
        const dot = document.getElementById('me-dirty-dot');
        if (dot) dot.classList.remove('show');
    }

    function confirmLeaveIfDirty() {
        if (!isDirty) return true;
        return window.confirm('您有尚未儲存的變更，確定要離開此頁嗎？');
    }

    window.addEventListener('beforeunload', (e) => {
        if (isDirty) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    function getAdjacentBookings() {
        try {
            const raw = JSON.parse(localStorage.getItem(NAV_QUEUE_KEY) || 'null');
            if (!raw || !Array.isArray(raw.items) || raw.items.length < 2) return null;
            if (raw.ts && (Date.now() - raw.ts) > 2 * 60 * 60 * 1000) return null;
            const curSn = getBookingSn();
            const curIdMatch = (window.location.search || '').match(/[?&]id=([^&]+)/i);
            const curId = curIdMatch ? decodeURIComponent(curIdMatch[1]) : '';
            const idx = raw.items.findIndex(item =>
                (curSn && item.sn === curSn) ||
                (curId && (String(item.id) === curId || (item.href || '').includes('id=' + curId)))
            );
            if (idx < 0) return null;
            return {
                index: idx,
                total: raw.items.length,
                prev: idx > 0 ? raw.items[idx - 1] : null,
                next: idx < raw.items.length - 1 ? raw.items[idx + 1] : null
            };
        } catch (e) { return null; }
    }
    const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

    // 記錄移動過的原生節點以便切回原版時完整還原
    const movedNodes = new Map();

    function moveNode(el, target) {
        if (!el || !target) return false;
        if (!movedNodes.has(el)) {
            movedNodes.set(el, { parent: el.parentNode, next: el.nextSibling });
        }
        target.appendChild(el);
        return true;
    }

    function restoreAllNodes() {
        movedNodes.forEach((loc, el) => {
            if (!loc.parent) return;
            if (loc.next && loc.next.parentNode === loc.parent) {
                loc.parent.insertBefore(el, loc.next);
            } else {
                loc.parent.appendChild(el);
            }
        });
        movedNodes.clear();
    }

    function isRowVisible(inputEl) {
        if (!inputEl) return false;
        const row = inputEl.closest('.flex.items-center');
        if (!row) return inputEl.style.display !== 'none';
        return row.style.display !== 'none';
    }

    function getSelectText(id) {
        const sel = document.getElementById(id);
        if (!sel || !sel.options || sel.selectedIndex < 0) return '';
        return (sel.options[sel.selectedIndex].text || '').trim();
    }

    function getVal(id) {
        const el = document.getElementById(id);
        return el ? (el.value || '').trim() : '';
    }

    function formatDateShort(iso) {
        const m = (iso || '').match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
        if (!m) return iso || '未設定日期';
        const y = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        const d = parseInt(m[3], 10);
        const dt = new Date(y, mo - 1, d);
        const wd = WEEKDAYS[dt.getDay()] || '';
        return `${mo}/${d} (${wd})`;
    }

    function formatTime(raw) {
        const clean = (raw || '').replace(/[^\d]/g, '');
        if (clean.length === 4) {
            return `${clean.slice(0, 2)}:${clean.slice(2)}`;
        }
        return raw || '--:--';
    }

    function formatPhone(raw) {
        const d = (raw || '').replace(/\D/g, '');
        if (d.length === 10 && d.startsWith('09')) {
            return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
        }
        return raw || '';
    }

    function formatPrice(raw) {
        const n = parseInt((raw || '').replace(/[^\d-]/g, ''), 10);
        if (isNaN(n)) return raw || '0';
        return `$${n.toLocaleString('zh-TW')}`;
    }

    function shortStoreName(full) {
        if (!full) return '';
        const m = full.match(/([^\s(]+店)/);
        if (m) return m[1];
        return full.replace(/^T\d+\(/, '').replace(/\)$/, '').trim();
    }

    function showToast(msg) {
        let t = document.getElementById('ms-edit-toast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'ms-edit-toast';
            document.body.appendChild(t);
        }
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(t._timer);
        t._timer = setTimeout(() => t.classList.remove('show'), 1800);
    }

    function copyText(text) {
        if (!text) return;
        if (window.AndroidBridge && window.AndroidBridge.copyText) {
            try {
                window.AndroidBridge.copyText(text);
                showToast(`已複製：${text}`);
                return;
            } catch (e) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => showToast(`已複製：${text}`)).catch(() => fallbackCopy(text));
        } else {
            fallbackCopy(text);
        }
    }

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

    function fallbackCopy(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            showToast(`已複製：${text}`);
        } catch (e) {}
        ta.remove();
    }

    // 找出原版操作按鈕
    function findOriginalButtons() {
        const allBtns = Array.from(form.querySelectorAll('button'));
        const backBtn = allBtns.find(b => /返回/.test(b.textContent || '') && (b.getAttribute('onclick') || '').includes('Booking_list'));
        const saveBtn = document.getElementById('btn_Save');
        const cancelBtn = document.getElementById('btn_CancelOrder');
        const creditBtn = allBtns.find(b => (b.getAttribute('onclick') || '').includes('chk_PayCredit'));
        const noteBtn = document.getElementById('btn_Note');
        return { backBtn, saveBtn, cancelBtn, creditBtn, noteBtn };
    }

    // 取得預約編號
    function getBookingSn() {
        const hiddenSn = getVal('old_Booking_SN');
        if (hiddenSn) return hiddenSn;
        const spans = Array.from(form.querySelectorAll('span'));
        const hit = spans.find(s => /預約編號/.test(s.textContent || ''));
        return hit ? hit.textContent.replace(/.*預約編號\s*-\s*/, '').trim() : '';
    }

    // 建立欄位外框並移入原生元件（人數欄位自動加上 - / + 觸控按鈕）
    const STEPPER_CFG = {
        Booking_Person: { min: 1, max: 30 },
        Booking_BoxTotal: { min: 0, max: 30 },
        Booking_EatNoBeef: { min: 0, max: 30 }
    };

    function makeField(labelText, controlId) {
        const ctrl = document.getElementById(controlId);
        if (!ctrl) return null;
        const wrap = document.createElement('div');
        wrap.className = 'me-field';
        const lb = document.createElement('label');
        lb.className = 'me-field-label';
        lb.setAttribute('for', controlId);
        lb.textContent = labelText;
        wrap.appendChild(lb);

        const cfg = STEPPER_CFG[controlId];
        if (cfg && !ctrl.disabled && !ctrl.readOnly) {
            const box = document.createElement('div');
            box.className = 'me-stepper';
            const btnMinus = document.createElement('button');
            btnMinus.type = 'button';
            btnMinus.className = 'me-step-btn';
            btnMinus.textContent = '−';
            btnMinus.setAttribute('aria-label', labelText + '減 1');

            const btnPlus = document.createElement('button');
            btnPlus.type = 'button';
            btnPlus.className = 'me-step-btn';
            btnPlus.textContent = '+';
            btnPlus.setAttribute('aria-label', labelText + '加 1');

            const adjust = (delta) => {
                const cur = parseInt(ctrl.value, 10) || 0;
                let maxVal = cfg.max;
                if (controlId === 'Booking_EatNoBeef') {
                    const p = parseInt(getVal('Booking_Person'), 10) || 0;
                    const b = isRowVisible(document.getElementById('Booking_BoxTotal')) ? (parseInt(getVal('Booking_BoxTotal'), 10) || 0) : 0;
                    maxVal = Math.max(0, p + b);
                }
                const next = Math.max(cfg.min, Math.min(maxVal, cur + delta));
                if (String(next) !== String(ctrl.value)) {
                    ctrl.value = String(next);
                    markDirty();
                    ctrl.dispatchEvent(new Event('input', { bubbles: true }));
                    ctrl.dispatchEvent(new Event('change', { bubbles: true }));
                }
            };
            btnMinus.addEventListener('click', () => adjust(-1));
            btnPlus.addEventListener('click', () => adjust(1));

            box.appendChild(btnMinus);
            moveNode(ctrl, box);
            box.appendChild(btnPlus);
            wrap.appendChild(box);
        } else {
            moveNode(ctrl, wrap);
        }
        return wrap;
    }

    // 建立精簡外殼
    const shell = document.createElement('div');
    shell.id = 'ms-edit-shell';
    form.appendChild(shell);

    let heroRefs = {};
    let readonlyRefs = {};

    function mountCompactUi() {
        shell.innerHTML = '';
        const btns = findOriginalButtons();
        const sn = getBookingSn();
        const storeShort = shortStoreName(getSelectText('Booking_Mid'));

        // 1. 頂部工具列
        const topbar = document.createElement('div');
        topbar.className = 'me-topbar';

        const topLeft = document.createElement('div');
        topLeft.className = 'me-topbar-left';

        if (btns.backBtn) {
            const bBack = document.createElement('button');
            bBack.type = 'button';
            bBack.className = 'me-btn me-btn-back';
            bBack.textContent = '← 返回列表';
            bBack.addEventListener('click', () => {
                if (!confirmLeaveIfDirty()) return;
                clearDirty();
                btns.backBtn.click();
            });
            topLeft.appendChild(bBack);
        }

        const adj = getAdjacentBookings();
        if (adj) {
            const navGrp = document.createElement('div');
            navGrp.className = 'me-nav-group';

            const bPrev = document.createElement('button');
            bPrev.type = 'button';
            bPrev.className = 'me-nav-btn';
            bPrev.textContent = '‹ 上一筆';
            bPrev.disabled = !adj.prev;
            if (adj.prev) {
                bPrev.title = `${adj.prev.timeLabel} ${adj.prev.name} (${adj.prev.pax}位)`;
                bPrev.addEventListener('click', () => {
                    if (!confirmLeaveIfDirty()) return;
                    clearDirty();
                    window.location.href = adj.prev.href;
                });
            }

            const posEl = document.createElement('span');
            posEl.className = 'me-nav-pos';
            posEl.textContent = `${adj.index + 1}/${adj.total}`;

            const bNext = document.createElement('button');
            bNext.type = 'button';
            bNext.className = 'me-nav-btn';
            bNext.textContent = '下一筆 ›';
            bNext.disabled = !adj.next;
            if (adj.next) {
                bNext.title = `${adj.next.timeLabel} ${adj.next.name} (${adj.next.pax}位)`;
                bNext.addEventListener('click', () => {
                    if (!confirmLeaveIfDirty()) return;
                    clearDirty();
                    window.location.href = adj.next.href;
                });
            }

            navGrp.appendChild(bPrev);
            navGrp.appendChild(posEl);
            navGrp.appendChild(bNext);
            topLeft.appendChild(navGrp);
        }

        if (sn) {
            const snEl = document.createElement('span');
            snEl.className = 'me-sn';
            snEl.textContent = sn;
            topLeft.appendChild(snEl);
        }

        if (storeShort) {
            const stEl = document.createElement('span');
            stEl.className = 'me-store-pill';
            stEl.textContent = storeShort;
            topLeft.appendChild(stEl);
        }

        const topRight = document.createElement('div');
        topRight.className = 'me-topbar-right';

        if (btns.creditBtn) {
            const bCredit = document.createElement('button');
            bCredit.type = 'button';
            bCredit.className = 'me-btn me-btn-credit';
            bCredit.textContent = (btns.creditBtn.textContent || '刷卡').trim();
            bCredit.addEventListener('click', () => btns.creditBtn.click());
            topRight.appendChild(bCredit);
        }

        if (btns.cancelBtn) {
            const bCancel = document.createElement('button');
            bCancel.type = 'button';
            bCancel.className = 'me-btn me-btn-cancel';
            bCancel.textContent = '取消訂單';
            bCancel.addEventListener('click', () => openCancelModal(btns.cancelBtn));
            topRight.appendChild(bCancel);
        }

        if (btns.saveBtn) {
            const bSave = document.createElement('button');
            bSave.type = 'button';
            bSave.className = 'me-btn me-btn-save';
            bSave.innerHTML = '確認儲存<span class="me-dirty-dot" id="me-dirty-dot"></span>';
            bSave.addEventListener('click', () => {
                clearDirty();
                btns.saveBtn.click();
            });
            topRight.appendChild(bSave);
        }

        topbar.appendChild(topLeft);
        topbar.appendChild(topRight);
        shell.appendChild(topbar);

        // 主容器
        const container = document.createElement('div');
        container.className = 'me-container';
        shell.appendChild(container);

        // 2. 一眼總覽英雄卡
        const hero = document.createElement('div');
        hero.className = 'me-hero';
        hero.innerHTML = `
            <div class="me-hero-main">
                <div class="me-hero-guest">
                    <div class="me-guest-row">
                        <span class="me-guest-name" id="me-hero-name"></span>
                        <span class="me-guest-phone" id="me-hero-phone" title="點擊複製手機號碼"></span>
                    </div>
                    <div class="me-badges" id="me-hero-badges"></div>
                </div>
                <div class="me-hero-stats">
                    <div class="me-stat-box">
                        <span class="me-stat-label">預約日期與時段</span>
                        <span class="me-stat-val" id="me-hero-datetime"></span>
                    </div>
                    <div class="me-stat-box is-pax">
                        <span class="me-stat-label">訂位人數</span>
                        <span class="me-stat-val" id="me-hero-pax"></span>
                    </div>
                    <div class="me-stat-box" id="me-hero-paybox">
                        <span class="me-stat-label" id="me-hero-paylabel">付款狀態</span>
                        <span class="me-stat-val" id="me-hero-payval"></span>
                    </div>
                </div>
            </div>
            <div class="me-hero-note" id="me-hero-note" style="display:none;">
                <span class="me-hero-note-tag">客戶備註</span>
                <span id="me-hero-note-text"></span>
            </div>
        `;
        container.appendChild(hero);

        heroRefs = {
            name: hero.querySelector('#me-hero-name'),
            phone: hero.querySelector('#me-hero-phone'),
            badges: hero.querySelector('#me-hero-badges'),
            datetime: hero.querySelector('#me-hero-datetime'),
            pax: hero.querySelector('#me-hero-pax'),
            paybox: hero.querySelector('#me-hero-paybox'),
            paylabel: hero.querySelector('#me-hero-paylabel'),
            payval: hero.querySelector('#me-hero-payval'),
            noteWrap: hero.querySelector('#me-hero-note'),
            noteText: hero.querySelector('#me-hero-note-text')
        };

        heroRefs.phone.addEventListener('click', () => {
            copyText(getVal('Booking_Phone'));
        });

        // 3. 雙欄緊湊編輯區
        const grid2 = document.createElement('div');
        grid2.className = 'me-grid-2';
        container.appendChild(grid2);

        // 左卡：預約與座位
        const leftCard = document.createElement('div');
        leftCard.className = 'me-card';
        leftCard.innerHTML = `<div class="me-card-head"><span class="me-card-title">預約與座位</span></div>`;
        const leftBody = document.createElement('div');
        leftBody.className = 'me-card-body';

        const rDate = document.createElement('div');
        rDate.className = 'me-row-2';
        const fDate = makeField('預約日期', 'Booking_Date');
        const fTime = makeField('預約時段', 'Booking_ClassTime');
        if (fDate) rDate.appendChild(fDate);
        if (fTime) rDate.appendChild(fTime);
        leftBody.appendChild(rDate);

        const rSeats = document.createElement('div');
        rSeats.className = 'me-row-3';
        const isVipVisible = isRowVisible(document.getElementById('Booking_BoxTotal'));
        const fPerson = makeField(isVipVisible ? '一般人數' : '佔位人數', 'Booking_Person');
        const fChair = makeField('兒童餐椅', 'Booking_chdTotal');
        const fStroller = makeField('推車空間', 'Booking_StrollerTotal');
        if (fPerson) rSeats.appendChild(fPerson);
        if (fChair) rSeats.appendChild(fChair);
        if (fStroller) rSeats.appendChild(fStroller);
        leftBody.appendChild(rSeats);

        // 若原頁有顯示包廂人數、信用卡後四碼、統編、載具、退款等非隱藏欄位，自動收入
        const extraIds = [
            ['Booking_BoxTotal', '包廂人數'],
            ['Booking_CreditSN', '卡號後四碼'],
            ['Booking_VAT', '統一編號'],
            ['Booking_Veh', '載具'],
            ['Booking_TranSN', '虛擬帳號'],
            ['Booking_IsRefund', '逾期特殊退款'],
            ['Booking_RefundLimitDate', '退款期限']
        ].filter(([id]) => isRowVisible(document.getElementById(id)));

        if (extraIds.length > 0) {
            const rExtra = document.createElement('div');
            rExtra.className = extraIds.length >= 3 ? 'me-row-3' : 'me-row-2';
            extraIds.forEach(([id, lb]) => {
                const f = makeField(lb, id);
                if (f) rExtra.appendChild(f);
            });
            leftBody.appendChild(rExtra);
        }

        // 精簡唯讀付款資訊條（不佔 4 行大輸入框）
        const payStrip = document.createElement('div');
        payStrip.className = 'me-readonly-strip';
        payStrip.innerHTML = `
            <span>付款：<b id="me-ro-paycate"></b></span>
            <span>狀態：<b id="me-ro-paystatus"></b></span>
            <span>繳費人數：<b id="me-ro-paytotal"></b></span>
            <span>總金額：<b id="me-ro-price"></b></span>
        `;
        leftBody.appendChild(payStrip);
        readonlyRefs = {
            paycate: payStrip.querySelector('#me-ro-paycate'),
            paystatus: payStrip.querySelector('#me-ro-paystatus'),
            paytotal: payStrip.querySelector('#me-ro-paytotal'),
            price: payStrip.querySelector('#me-ro-price')
        };

        leftCard.appendChild(leftBody);
        grid2.appendChild(leftCard);

        // 右卡：聯絡人與飲食
        const rightCard = document.createElement('div');
        rightCard.className = 'me-card';
        rightCard.innerHTML = `<div class="me-card-head"><span class="me-card-title">聯絡人與飲食</span></div>`;
        const rightBody = document.createElement('div');
        rightBody.className = 'me-card-body';

        const rGuest = document.createElement('div');
        rGuest.className = 'me-row-2';
        const fName = makeField('姓名', 'Booking_name');
        const fSex = makeField('性別', 'Booking_Sex');
        if (fName) rGuest.appendChild(fName);
        if (fSex) rGuest.appendChild(fSex);
        rightBody.appendChild(rGuest);

        const rContact = document.createElement('div');
        rContact.className = 'me-row-2';
        const fPhone = makeField('手機號碼', 'Booking_Phone');
        const fReason = makeField('用餐目的', 'Booking_MealReason');
        if (fPhone) rContact.appendChild(fPhone);
        if (fReason) rContact.appendChild(fReason);
        rightBody.appendChild(rContact);

        const rDiet = document.createElement('div');
        rDiet.className = 'me-row-2';
        const fVegCount = makeField('素食人數', 'Booking_EatNoBeef');
        const fVegType = makeField('素食種類', 'Booking_VeganCate');
        if (fVegCount) rDiet.appendChild(fVegCount);
        if (fVegType) rDiet.appendChild(fVegType);
        rightBody.appendChild(rDiet);

        rightCard.appendChild(rightBody);
        grid2.appendChild(rightCard);

        // 4. 底部備註區（客戶備註 + 管理員備註左右並排，一眼看完）
        const notesGrid = document.createElement('div');
        notesGrid.className = 'me-grid-2';
        container.appendChild(notesGrid);

        const custNoteCard = document.createElement('div');
        custNoteCard.className = 'me-card';
        custNoteCard.innerHTML = `<div class="me-card-head"><span class="me-card-title">客戶備註</span></div>`;
        const custNoteBody = document.createElement('div');
        custNoteBody.className = 'me-card-body';
        const custTextarea = document.getElementById('Booking_Note');
        if (custTextarea) moveNode(custTextarea, custNoteBody);
        custNoteCard.appendChild(custNoteBody);
        notesGrid.appendChild(custNoteCard);

        const adminNoteCard = document.createElement('div');
        adminNoteCard.className = 'me-card';
        const adminHead = document.createElement('div');
        adminHead.className = 'me-card-head';
        adminHead.innerHTML = `<span class="me-card-title">管理員備註</span>`;
        if (btns.noteBtn) {
            const bNote = document.createElement('button');
            bNote.type = 'button';
            bNote.className = 'me-btn me-btn-note';
            bNote.textContent = '儲存備註';
            bNote.addEventListener('click', () => { clearDirty(); btns.noteBtn.click(); });
            adminHead.appendChild(bNote);
        }
        adminNoteCard.appendChild(adminHead);
        const adminNoteBody = document.createElement('div');
        adminNoteBody.className = 'me-card-body';
        const adminTextarea = document.getElementById('Booking_AdNote');
        if (adminTextarea) {
            adminTextarea.placeholder = '輸入櫃檯 / 內部交接備註...';
            moveNode(adminTextarea, adminNoteBody);
        }
        adminNoteCard.appendChild(adminNoteBody);
        notesGrid.appendChild(adminNoteCard);

        // 5. 若「異動原因」或「加購明細」在該筆訂單是非隱藏，自動保留顯示
        const changeReasonEl = document.getElementById('Booking_ChangeReason');
        const changeCardOrig = changeReasonEl ? changeReasonEl.closest('.flex-1.border.rounded') : null;
        if (changeCardOrig && changeCardOrig.style.display !== 'none') {
            const cCard = document.createElement('div');
            cCard.className = 'me-card';
            cCard.innerHTML = `<div class="me-card-head"><span class="me-card-title">異動原因</span></div>`;
            const cBody = document.createElement('div');
            cBody.className = 'me-card-body';
            const rChg = document.createElement('div');
            rChg.className = 'me-row-2';
            const fCr = makeField('異動原因', 'Booking_ChangeReason');
            const fCd = makeField('異動日期', 'Booking_ChangeDate');
            if (fCr) rChg.appendChild(fCr);
            if (fCd) rChg.appendChild(fCd);
            cBody.appendChild(rChg);
            cCard.appendChild(cBody);
            container.appendChild(cCard);
        }

        const addonTable = form.querySelector('table');
        const addonWrap = addonTable ? addonTable.closest('.rounded.mt-4.border') : null;
        if (addonWrap && addonWrap.style.display !== 'none') {
            const aCard = document.createElement('div');
            aCard.className = 'me-card';
            aCard.innerHTML = `<div class="me-card-head"><span class="me-card-title">加購明細</span></div>`;
            const aBody = document.createElement('div');
            aBody.className = 'me-card-body';
            moveNode(addonTable, aBody);
            aCard.appendChild(aBody);
            container.appendChild(aCard);
        }

        syncHero();
    }

    function syncHero() {
        if (!heroRefs.name) return;

        const name = getVal('Booking_name') || '未填姓名';
        const sex = getVal('Booking_Sex');
        heroRefs.name.textContent = sex ? `${name} ${sex}` : name;

        const phoneRaw = getVal('Booking_Phone');
        heroRefs.phone.textContent = phoneRaw ? `📞 ${formatPhone(phoneRaw)}` : '';
        heroRefs.phone.style.display = phoneRaw ? 'inline-flex' : 'none';

        const dateStr = formatDateShort(getVal('Booking_Date'));
        const timeVal = getVal('Booking_ClassTime') || getVal('ol_Booking_ClassTime');
        heroRefs.datetime.textContent = `${dateStr} ${formatTime(timeVal)}`;

        const personNum = parseInt(getVal('Booking_Person'), 10) || 0;
        const boxNum = isRowVisible(document.getElementById('Booking_BoxTotal')) ? (parseInt(getVal('Booking_BoxTotal'), 10) || 0) : 0;
        const totalPax = personNum + boxNum;
        heroRefs.pax.textContent = `${totalPax} 位`;

        // 付款狀態與金額
        const payStatusTitle = getVal('PayStstua_Title') || getSelectText('Booking_PayStatus') || '狀態未知';
        const payCode = getVal('Booking_PayStatus');
        const priceStr = formatPrice(getVal('Booking_Price'));
        heroRefs.paylabel.textContent = payStatusTitle;
        heroRefs.payval.textContent = priceStr;

        heroRefs.paybox.classList.remove('is-pay-ok', 'is-pay-wait', 'is-pay-bad');
        if (payCode === '4' || payCode === '3' || payCode === '5' || /取消|逾期|異常/.test(payStatusTitle)) {
            heroRefs.paybox.classList.add('is-pay-bad');
        } else if (payCode === '1' || /待繳/.test(payStatusTitle)) {
            heroRefs.paybox.classList.add('is-pay-wait');
        } else {
            heroRefs.paybox.classList.add('is-pay-ok');
        }

        // 唯讀付款條
        if (readonlyRefs.paycate) {
            readonlyRefs.paycate.textContent = getSelectText('Booking_PayCate') || '-';
            readonlyRefs.paystatus.textContent = payStatusTitle;
            readonlyRefs.paytotal.textContent = `${getVal('Booking_PayTotal') || '0'} 人`;
            readonlyRefs.price.textContent = priceStr;
        }

        // 醒目標籤列
        const badges = [];
        const reason = getVal('Booking_MealReason');
        const custNote = getVal('Booking_Note');
        const isBirthday = /慶生|生日|壽星/.test(reason) || /慶生|生日|壽星/.test(custNote);

        if (isBirthday) {
            badges.push({ cls: 'me-badge-cake', text: '🎂 慶生 / 壽星' });
        } else if (reason) {
            badges.push({ cls: 'me-badge-info', text: reason });
        }

        if (boxNum > 0) {
            badges.push({ cls: 'me-badge-info', text: `🚪 包廂 ${boxNum} 人` });
        }

        const chairs = parseInt(getVal('Booking_chdTotal'), 10) || 0;
        if (chairs > 0) {
            badges.push({ cls: 'me-badge-warn', text: `🪑 嬰兒餐椅 ${chairs}` });
        }

        const strollers = parseInt(getVal('Booking_StrollerTotal'), 10) || 0;
        if (strollers > 0) {
            badges.push({ cls: 'me-badge-warn', text: `🛒 推車 ${strollers}` });
        }

        const vegCount = parseInt(getVal('Booking_EatNoBeef'), 10) || 0;
        if (vegCount > 0) {
            const vegType = getVal('Booking_VeganCate') || '素食';
            badges.push({ cls: 'me-badge-warn', text: `🥬 素食 ${vegCount} (${vegType})` });
        }

        const dietaryHits = extractDietaryAlerts(`${custNote} ${getVal('Booking_AdNote')}`);
        dietaryHits.forEach(tag => {
            badges.push({ cls: 'me-badge-warn', text: `⚠️ ${tag}` });
        });

        // 欄位本身：素食、嬰兒餐椅、推車只要 > 0 即標紅色
        [
            ['Booking_chdTotal', chairs > 0],
            ['Booking_StrollerTotal', strollers > 0],
            ['Booking_EatNoBeef', vegCount > 0],
            ['Booking_VeganCate', vegCount > 0]
        ].forEach(([fid, isOn]) => {
            const el = document.getElementById(fid);
            const wrap = el ? el.closest('.me-field') : null;
            if (wrap) wrap.classList.toggle('is-alert', isOn);
        });

        heroRefs.badges.innerHTML = '';
        badges.forEach(b => {
            const sp = document.createElement('span');
            sp.className = `me-badge ${b.cls}`;
            sp.textContent = b.text;
            heroRefs.badges.appendChild(sp);
        });

        // 客戶備註置頂橫幅
        if (custNote) {
            heroRefs.noteText.textContent = custNote;
            heroRefs.noteWrap.style.display = 'flex';
        } else {
            heroRefs.noteWrap.style.display = 'none';
        }
    }

    // 監聽欄位變動以即時更新頂部總覽
    const watchIds = [
        'Booking_Date', 'Booking_ClassTime', 'Booking_Person', 'Booking_BoxTotal',
        'Booking_chdTotal', 'Booking_StrollerTotal', 'Booking_name', 'Booking_Sex',
        'Booking_MealReason', 'Booking_EatNoBeef', 'Booking_VeganCate'
    ];
    watchIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', () => { markDirty(); syncHero(); });
        el.addEventListener('change', () => { markDirty(); syncHero(); });
    });
    const adNoteEl = document.getElementById('Booking_AdNote');
    if (adNoteEl) {
        adNoteEl.addEventListener('input', () => { markDirty(); syncHero(); });
        adNoteEl.addEventListener('change', () => { markDirty(); syncHero(); });
    }

    // 時段選單會由原頁 AJAX 動態重填，用 MutationObserver 同步顯示
    const classTimeEl = document.getElementById('Booking_ClassTime');
    if (classTimeEl && window.MutationObserver) {
        const obs = new MutationObserver(() => syncHero());
        obs.observe(classTimeEl, { childList: true });
    }


    // 取消訂單確認跳窗（防止平板誤觸）
    function ensureCancelModal() {
        let backdrop = document.getElementById('me-cancel-modal-backdrop');
        if (backdrop) return backdrop;

        backdrop = document.createElement('div');
        backdrop.id = 'me-cancel-modal-backdrop';
        backdrop.className = 'me-modal-backdrop';
        backdrop.innerHTML = `
            <div class="me-modal" role="dialog" aria-modal="true" aria-labelledby="me-cancel-title">
                <div class="me-modal-icon">!</div>
                <h3 class="me-modal-title" id="me-cancel-title">確定要取消這筆訂單嗎？</h3>
                <p class="me-modal-desc">取消後無法直接復原，請確認下方訂位資訊：</p>
                <div class="me-modal-summary" id="me-cancel-summary"></div>
                <div class="me-modal-actions">
                    <button type="button" class="me-modal-btn-keep" id="me-cancel-keep">先不要取消</button>
                    <button type="button" class="me-modal-btn-confirm" id="me-cancel-confirm">確定取消訂單</button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        const close = () => backdrop.classList.remove('show');
        backdrop.querySelector('#me-cancel-keep').addEventListener('click', close);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && backdrop.classList.contains('show')) close();
        });
        backdrop.querySelector('#me-cancel-confirm').addEventListener('click', () => {
            close();
            const targetBtn = backdrop._targetBtn;
            if (window.msPreviewCancelConfirmed) {
                window.msPreviewCancelConfirmed();
                return;
            }
            const actionEl = document.getElementById('action');
            if (actionEl && form) {
                clearDirty();
                actionEl.value = 'CancelOrder';
                form.submit();
            } else if (targetBtn) {
                const origConfirm = window.confirm;
                window.confirm = () => true;
                try { targetBtn.click(); } finally { window.confirm = origConfirm; }
            }
        });
        return backdrop;
    }

    function openCancelModal(targetBtn) {
        const backdrop = ensureCancelModal();
        backdrop._targetBtn = targetBtn || null;
        const sn = getBookingSn() || '-';
        const name = getVal('Booking_name') || '未填姓名';
        const sex = getVal('Booking_Sex');
        const dateStr = formatDateShort(getVal('Booking_Date'));
        const timeStr = formatTime(getVal('Booking_ClassTime') || getVal('ol_Booking_ClassTime'));
        const personNum = parseInt(getVal('Booking_Person'), 10) || 0;
        const boxNum = isRowVisible(document.getElementById('Booking_BoxTotal')) ? (parseInt(getVal('Booking_BoxTotal'), 10) || 0) : 0;
        const totalPax = personNum + boxNum;

        const summary = backdrop.querySelector('#me-cancel-summary');
        summary.innerHTML = '';
        [
            `預約編號：${sn}`,
            `訂位人：${sex ? name + ' ' + sex : name}`,
            `時間人數：${dateStr} ${timeStr}｜${totalPax} 位`
        ].forEach(line => {
            const div = document.createElement('div');
            div.textContent = line;
            summary.appendChild(div);
        });
        backdrop.classList.add('show');
    }

    // 右下角切換鈕
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'ms-edit-fab';
    document.body.appendChild(fab);

    function applyMode(enable) {
        if (enable) {
            mountCompactUi();
            document.body.classList.add('ms-edit-mode');
            fab.textContent = '切換原版';
        } else {
            document.body.classList.remove('ms-edit-mode');
            restoreAllNodes();
            fab.textContent = '精簡訂位卡';
        }
        try {
            localStorage.setItem(STORAGE_KEY, enable ? '1' : '0');
        } catch (e) {}
    }

    fab.addEventListener('click', () => {
        applyMode(!document.body.classList.contains('ms-edit-mode'));
    });

    // 預設啟用（與訂位列表頁共用偏好）
    let defaultOn = true;
    try {
        if (localStorage.getItem(STORAGE_KEY) === '0') defaultOn = false;
    } catch (e) {}
    applyMode(defaultOn);

    // ================= 後台 Session 自動保活（每 4 分鐘靜默 ping） =================
    (function setupEditKeepAlive() {
        if (!/(^|\.)mosuntop\.tw$/i.test(window.location.hostname)) return;
        let expiredShown = false;
        function showSessionExpired() {
            if (expiredShown) return;
            expiredShown = true;
            const bar = document.createElement('div');
            bar.className = 'me-session-banner show';
            bar.innerHTML = `
                <span>⚠️ 後台登入已逾時，請先重新登入以免儲存失敗</span>
                <button type="button" class="me-session-relogin">重新登入</button>
            `;
            bar.querySelector('.me-session-relogin').addEventListener('click', () => {
                window.location.href = '../login.php';
            });
            document.body.prepend(bar);
        }
        async function ping() {
            try {
                const res = await fetch(`Booking_list.php?Page=1&_ka=${Date.now()}`, { credentials: 'include' });
                if (res.url && /login\.php/i.test(res.url)) {
                    showSessionExpired();
                    return;
                }
                const txt = await res.text();
                if (/login\.php/i.test(txt) && !txt.includes('table-container')) {
                    showSessionExpired();
                }
            } catch (e) {}
        }
        setInterval(ping, 4 * 60 * 1000);
    })();

})();
