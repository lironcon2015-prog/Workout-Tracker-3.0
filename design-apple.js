// ═══════════════════════════════════════════════════════════════════════════
// עיצוב חדש (Apple Fitness) — מתג "עיצוב" בהגדרות ← כללי.
// בעיצוב הקיים (ברירת המחדל) הקובץ הזה לא נוגע בדבר: init() יוצא מיד, ושום
// פונקציה אינה נעטפת. בעיצוב החדש הוא רק מסדר מחדש את מה שהאפליקציה כבר ציירה —
// כל פעולה עוברת דרך הפונקציות הקיימות, ושום חישוב או דאטה לא משתנים.
// הצבעים והצורות: design-apple.css.
// ═══════════════════════════════════════════════════════════════════════════

// DESIGNPREF-START — נבדק ב-test/design-switch.test.js (אל תסיר את הסמנים)
const DESIGNS = ['classic', 'apple'];
const DESIGN_DEFAULT = 'classic';
// מפתח נפרד ומקומי למכשיר, ולא שדה ב-analytics_prefs: ההעדפות נמשכות מהענן, ומשיכה
// של עותק ישן הייתה מחליפה את העיצוב בלי שהמשתמש ביקש.
const DESIGN_KEY = 'gympro_design';
// ערך חסר, ישן או פגום = העיצוב הקיים. אותו כלל משוכפל בסקריפט המוקדם ב-<head>.
function designFromStored(v) { return DESIGNS.includes(v) ? v : DESIGN_DEFAULT; }
// DESIGNPREF-END

function isAppleDesign() { return document.documentElement.getAttribute('data-design') === 'apple'; }

// מעבר בין העיצובים: שמירה וטעינה מחדש. טעינה ולא החלפה חיה — כך אף עיצוב לא
// יורש שאריות DOM מהשני, והחזרה לקיים תמיד נקייה.
function setAppDesign(name) {
    const next = DESIGNS.includes(name) ? name : DESIGN_DEFAULT;
    if (next === (isAppleDesign() ? 'apple' : 'classic')) return;
    try { localStorage.setItem(DESIGN_KEY, next); }
    catch (e) {
        showAlert(`העיצוב לא הוחלף: השמירה לאחסון המקומי נכשלה (${(e && e.name) || 'שגיאה'}).`);
        return;
    }
    haptic('medium');
    reloadApp();
}

function syncDesignPicker() {
    const cur = isAppleDesign() ? 'apple' : 'classic';
    document.querySelectorAll('#design-seg .seg-btn').forEach(b => {
        const on = b.dataset.design === cur;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

const AP = (() => {
    const $ = id => document.getElementById(id);
    const esc = s => escapeHtml(String(s == null ? '' : s));
    const ltr = s => `<bdi dir="ltr">${s}</bdi>`;
    const num = v => Number(v).toLocaleString('en-US');
    const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
    const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
    const C = { pink: ['#FF6A85', '#FF2D55'], lime: ['#7BE000', '#B5FF2B'], cyan: ['#0FB5BF', '#22E0E8'] };

    // ── טקסט שהאפליקציה כותבת: מפרידי נקודה ומקף הופכים לפסיק, יחידות לעברית, גרשיים תקניים.
    //    רץ רק על מכלים שנבחרו אחד אחד, ולעולם לא על מה שהמשתמש או המאמן כתבו. ──
    // APTEXT-START (נבדק ב-test/design-polish.test.js)
    const TIDY = [[/\s+[·•—]\s+/g, ', '], [/([א-ת])"([א-ת])(?![א-ת])/g, '$1״$2'], [/(^|[^א-ת])(דק|שנ|חוד|טמפ|שב|מס)'/g, '$1$2׳'], [/\bkcal\b/gi, 'קק״ל'], [/(\d)\s*kg\b/g, '$1 ק״ג']];
    function tidy(root, skip) {
        if (!root) return;
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
            if (skip && n.parentElement.closest(skip)) continue;
            let t = n.data;
            if (/^\s*[·•—]\s*$/.test(t)) { if (n.previousSibling && n.nextSibling) t = ', '; }   // "—" לבדו = אין ערך, ונשאר
            else if (!n.previousSibling) t = t.replace(/^\s*[·•—]\s+/, '');
            TIDY.forEach(([re, to]) => { t = t.replace(re, to); });
            if (t !== n.data) n.data = t;
        }
    }
    // בתוך שורה עברית הדפדפן הופך טווחים וסימנים: "3×8–12" נראה "12–8×3". כאן כל ביטוי
    // כזה מבודד משמאל לימין. הסימן נבדק רק אחרי רווח, כדי ש-"ב-30" לא ייחשב מספר שלילי.
    const NUM = '\\d+(?:[.,:]\\d+)*', EXPR = new RegExp(`(^|[\\s(:])([+−-]${NUM}|${NUM}(?:[–×-]${NUM})+)`, 'g');
    const bidi = s => esc(s).replace(EXPR, (_, a, n) => a + ltr(n.replace(/^-/, '−')));
    // היחידה נפרדת מכל המספר: "52.5ms" הוא "52.5 ms"
    const msVal = s => esc(s).replace(/([\d.]+)ms\b/, (_, n) => ltr(n + ' ms'));
    // APTEXT-END
    // שורות משנה וכותרות קטנות (לא שמות של תוכניות ותרגילים): פסיקים, וביטויים שנקראים נכון
    function subText(root, sel) {
        if (!root) return;
        root.querySelectorAll(sel).forEach(e => {
            tidy(e, '.ed-n');
            if (!e.children.length) { const t = e.textContent.replace('ב-1 תוכנית', 'בתוכנית אחת'), h = bidi(t); if (t !== e.textContent || h !== esc(t)) e.innerHTML = h; }
        });
    }

    const fill = d => `<svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${d}</svg>`;
    const ICON = {
        workout: '<path d="M10.9 3.3a1.7 1.7 0 0 1 2.2 0l7.9 6.6c.8.7.3 1.9-.7 1.9h-.8v6.9a2 2 0 0 1-2 2h-3v-4.9a1.3 1.3 0 0 0-1.300-1.300h-2.400a1.300 1.300 0 0 0-1.300 1.300v4.900h-3a2 2 0 0 1-2-2v-6.900h-.8c-1 0-1.500-1.200-.7-1.900z"/>',
        bodylog: '<path d="M12 20.6c-.4 0-.8-.2-1.100-.4C6.200 16.400 2.900 13.200 2.900 9.300c0-2.900 2.200-5.100 4.900-5.100 1.700 0 3.200.8 4.200 2.200 1-1.400 2.500-2.200 4.200-2.200 2.700 0 4.900 2.200 4.900 5.100 0 3.900-3.300 7.100-8 10.900-.3.200-.7.400-1.100.4z"/>',
        analytics: '<rect x="3.2" y="12.5" width="4.6" height="8" rx="1.5"/><rect x="9.7" y="8" width="4.6" height="12.5" rx="1.5"/><rect x="16.2" y="3.5" width="4.6" height="17" rx="1.5"/>',
        archive: '<rect x="2.5" y="3.8" width="19" height="4.9" rx="1.6"/><path d="M4.1 10.3h15.800v7.200a3 3 0 0 1-3 3H7.100a3 3 0 0 1-3-3zm5.600 2.500a.95.95 0 0 0 0 1.900h4.600a.95.95 0 0 0 0-1.900z"/>',
        coach: '<path d="M12 2a2 2 0 0 1 1 3.700V7h1a7 7 0 0 1 7 7h.8a1.200 1.200 0 0 1 1.200 1.200v2.600a1.200 1.200 0 0 1-1.200 1.200H21v1a2.200 2.200 0 0 1-2.200 2.200H5.200A2.200 2.200 0 0 1 3 20v-1h-.8A1.200 1.200 0 0 1 1 17.800v-2.600A1.200 1.200 0 0 1 2.200 14H3a7 7 0 0 1 7-7h1V5.700A2 2 0 0 1 12 2zM8.800 12.600a1.600 1.600 0 1 0 0 3.200 1.600 1.600 0 0 0 0-3.200zm6.400 0a1.600 1.600 0 1 0 0 3.200 1.600 1.600 0 0 0 0-3.200z"/>'
    };
    const chev = '<span class="ap-chev" aria-hidden="true"></span>';

    // ── טבעות: גרדיאנט לאורך הקשת וקצוות עגולים ──
    function ring(d, w, p, col, inner) {
        p = Math.max(0, Number(p) || 0);
        const deg = (Math.min(p, 0.9999) * 360).toFixed(1);
        return `<div class="ap-rg${p <= 0 ? ' is-empty' : p > 0.9 ? ' is-full' : ''}" style="--d:${d}px;--w:${w}px;--p:${deg}deg;--a:${col[0]};--b:${col[1]};--sh:${p > 0.9 ? .45 : 0}"><i class="k"></i><i class="a"></i>${inner ? `<div>${inner}</div>` : ''}</div>`;
    }
    const rings3 = (d, w, list) =>
        `<div class="ap-r3">${list.map(([p, c], i) => ring(d - i * 2 * (w + 2), w, p, c)).join('')}</div>`;

    // ── כותרת המסך ──
    const TITLES = {
        'ui-week': 'היום', 'ui-bodylog': 'בריאות', 'ui-analytics': 'אנליטיקה', 'ui-archive': 'ארכיון',
        'ui-settings': 'הגדרות', 'ui-workout-type': 'בחירת אימון', 'ui-exercise-db': 'תרגילים',
        'ui-workout-manager': 'תוכניות', 'ui-workout-editor': 'עריכת תוכנית', 'ui-exercise-selector': 'הוספת תרגילים',
        'ui-cardio-setup': 'אירובי', 'ui-cardio': 'אירובי', 'ui-variation': 'בחירת תרגיל', 'ui-swap-list': 'החלפת תרגיל',
        'ui-1rm': 'משקל עבודה', 'ui-cluster-rest': 'סבב', 'ui-ask-extra': 'סיום אימון', 'ui-extra-cluster': 'הוספת סבב',
        'ui-summary': 'סיכום אימון', 'ui-archive-detail': 'פרטי אימון'
    };
    const txt = id => { const e = $(id); return e ? e.textContent.trim() : ''; };

    // לפני תחילת אימון סרגל האימון מוסתר, ואיתו הכפתור של התפריט (היסטוריה, יומן, סיום שבוע)
    const MORE = ['עוד', 'toggleWorkoutQuickMenu()', 'data-workout-menu-trigger id="ap-more"'];
    function headFor(id) {
        const t = TITLES[id] || '';
        if (id === 'ui-week') {
            const d = new Date();
            return { t, s: `${DAYS[d.getDay()]}, ${d.getDate()} ב${MONTHS[d.getMonth()]}` };
        }
        if (id === 'ui-workout-type') {
            const wk = state.week === 'deload' ? 'דילואוד' : `שבוע ${state.week}`;
            const p = txt('workout-week-progress');
            return { t, s: p ? `${wk}, ${p.replace(' השבוע', '')}` : wk, act: !state.workoutStartTime && MORE };
        }
        if (id === 'ui-confirm') return { mid: txt('confirm-ex-eyebrow').replace(' · ', ', '), dash: true };
        if (id === 'ui-main') return { mid: state.type || 'אימון', dash: true };
        if (id === 'ui-summary' && api.sumHead) return api.sumHead;
        if (id === 'ui-swap-list') return { t, s: state.currentExName ? 'במקום ' + state.currentExName : '' };
        if (id === 'ui-archive') {
            const tab = [...document.querySelectorAll('#archive-seg .seg-btn')].findIndex(b => b.classList.contains('active'));
            return { t, act: [[typeof archiveSelectMode !== 'undefined' && archiveSelectMode ? 'סיום' : 'בחר', 'AP.select()'], ['ייבוא וייצוא', 'openWeightIOSheet()'], ['ייבוא וייצוא', 'openNutriIOSheet()']][tab] };
        }
        if (id === 'ui-archive-detail' && typeof _archiveEditItem !== 'undefined' && _archiveEditItem) {
            const x = _archiveEditItem, d = new Date(x.timestamp);
            return { t: x.type, s: [`${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`, x.time, x.week === 'deload' ? 'דילואוד' : x.week ? 'שבוע ' + x.week : ''].filter(Boolean).join(', ') };
        }
        if (id === 'ui-exercise-db') return { t, s: txt('db-sub').replace(' · ', ', '), act: ['חדש', 'AP.edHead(\'ui-exercise-db\')'] };
        if (id === 'ui-workout-manager') return { t, act: ['חדשה', 'AP.edHead(\'ui-workout-manager\')'] };
        if (id === 'ui-workout-editor') { const b = $('ed-reorder-btn'); return { t, act: b && b.style.display !== 'none' && [b.textContent, 'AP.edHead(\'ui-workout-editor\')'] }; }
        if (id === 'ui-exercise-selector') return { t: txt('sel-title') || t, act: ['חדש', 'AP.edHead(\'ui-exercise-selector\')'] };
        if (id === 'ui-cardio-setup') { const r = $('cardio-setup-content'); return { t: q(r, '.cs-title') || t, s: q(r, '.cs-sub').replace(' · ', ', '), act: !state.workoutStartTime && MORE }; }
        if (id === 'ui-cardio') return { t: state.type || t, s: cardioRound() };
        if (id === 'ui-cluster-rest' && state.activeCluster) {
            const r = state.clusterRound, n = state.activeCluster.rounds;
            return r < n ? { t: 'מנוחה', s: `סבב ${r} מתוך ${n} הושלם` } : { t: 'הסבבים הושלמו', s: `${n} מתוך ${n}` };
        }
        if (id === 'ui-ask-extra') return { t, s: state.type || '' };
        if (id === 'ui-variation') return { t: state.isInterruption ? 'הוספת תרגיל' : state.isExtraPhase ? 'תרגילים נוספים' : t };
        return { t };
    }

    function dashes() {
        try {
            const plan = _sessionPlan();
            if (!plan || plan.length < 2 || plan.length > 12 || state.isFreestyle || state.isExtraPhase) return '';
            return `<span class="ap-dash">${plan.map((_, i) =>
                `<i class="${i < state.exIdx ? 'dn' : i === state.exIdx ? 'on' : ''}"></i>`).join('')}</span>`;
        } catch (e) { return ''; }
    }

    function syncHead(id) {
        const h = $('ap-head'); if (!h) return;
        id = id || _activeScreenId();
        const d = headFor(id);
        h.className = d.mid != null ? 'ap-head is-mid' : d.act ? 'ap-head has-act' : 'ap-head';
        h.innerHTML = d.mid != null
            ? `<p>${esc(d.mid)}</p>${d.dash ? dashes() : ''}`
            : `<h1>${esc(d.t || '')}</h1>${d.s ? `<p>${esc(d.s)}</p>` : ''}${d.act ? `<button type="button" class="ap-act" ${d.act[2] || ''} onclick="${d.act[1]}">${d.act[0]}</button>` : ''}`;
        document.documentElement.setAttribute('data-screen', id || '');
        const root = !!UI_ROOT_TABS[id];
        document.body.classList.toggle('ap-root', root);
        // במסכי הבחירה, לפני שהתחיל אימון, אין מה למדוד — נשאר הסרגל הרגיל
        document.body.classList.toggle('ap-idle', ['ui-workout-type', 'ui-cardio-setup'].includes(id) && !state.workoutStartTime);
        const tb = document.querySelector('.tab-bar');
        if (tb) {
            const i = [...tb.querySelectorAll('.tab-btn')].findIndex(b => b.classList.contains('active'));
            tb.style.setProperty('--i', Math.max(0, i));
        }
    }

    // ── עטיפת פונקציה קיימת: המקור רץ כרגיל, ואחריו הסידור. כשל בסידור נרשם
    //    ולא נוגע בפעולה עצמה. ──
    function after(name, fn) {
        const org = window[name];
        if (typeof org !== 'function') { console.warn('design-apple: אין פונקציה', name); return; }
        window[name] = function () {
            const r = org.apply(this, arguments);
            const run = () => { try { fn.apply(null, arguments); } catch (e) { console.error('design-apple:', name, e); } };
            if (r && typeof r.then === 'function') r.then(run, run); else run();
            return r;
        };
    }

    // ── בית ──
    let homeWeek = null;
    function lastWeek() {
        const a = StorageManager.getArchive().find(x => x && x.timestamp && x.kind !== 'cardio' && (x.week || x.week === 0));
        if (!a) return 1;
        const w = a.week === 'deload' ? 'deload' : Number(a.week);
        if (w !== 'deload' && ![1, 2, 3].includes(w)) return 1;
        // אימון מהשבוע הנוכחי — אותו שבוע; משבוע קודם — הבא בתור
        if (a.timestamp >= _wtWeekStart(Date.now())) return w;
        return w === 'deload' || w === 3 ? 1 : w + 1;
    }

    function nextPlan(week) {
        const items = [];
        Object.keys(state.workouts || {}).forEach(k => {
            const m = (state.workoutMeta || {})[k] || {};
            if (isCardioWorkout(k)) return;
            if (week === 'deload' ? m.availableInDeload !== true : (m.isDeloadOnly || m.isHidden)) return;
            items.push({ key: k, bonus: !!m.isBonus });
        });
        const core = _wtCore(items), ws = _wtWeekStart(Date.now()), last = {};
        items.forEach(i => { last[i.key] = _edLastDone(i.key); });
        const skips = StorageManager.getData(StorageManager.KEY_WT_SKIPS) || {};
        const key = _wtPickNext(core.map(i => i.key), last, ws, skips);
        const done = core.filter(i => (last[i.key] || 0) >= ws).length;
        return { key, done, total: core.length, idx: Object.keys(state.workouts || {}).indexOf(key) };
    }

    function planInfo(key) {
        let n = 0;
        (Array.isArray(state.workouts[key]) ? state.workouts[key] : []).forEach(x => { n += x.type === 'cluster' ? x.exercises.length : 1; });
        const exp = _liveExpectedFromArchive(_edArchive(), key, 5);
        return `${ltr(n)} תרגילים${exp ? `, כ-${ltr(Math.round(exp / 60))} דק׳` : ''}`;
    }

    function thumb(key, idx) {
        const m = (state.workoutMeta || {})[key];
        const i = m && typeof m._thumbIdx === 'number' ? m._thumbIdx : Math.max(0, idx || 0);
        return WORKOUT_THUMB_IMAGES[i % WORKOUT_THUMB_IMAGES.length];
    }

    function homeRings() {
        const box = $('ap-rings'); if (!box) return;
        const daily = StorageManager.getNutritionDaily(), today = _blTodayStr();
        const rec = daily.find(d => d.date === today);
        const kcal = rec ? Math.round(rec.calories || 0) : 0;
        const target = Math.round(Number(StorageManager.getTargetsForDate(today).kcal) || 0);
        const w = nextPlan(homeWeek);
        let rd = null;
        try { const ns = _readinessNights(); if (ns.length) { const l = ns[ns.length - 1]; if (l.date === today) rd = _readinessAt(ns, ns.length - 1, false).rd; } } catch (e) { console.warn('design-apple: מוכנות', e); }
        const score = rd && rd.score != null ? rd.score : null;
        const row = (l, v, c, act, sub) => `<button type="button" onclick="${act}"><span>${l}</span><b style="color:${c}">${v === '' ? '' : ltr(v)}${sub ? `<small>${sub}</small>` : ''}</b></button>`;
        box.innerHTML = rings3(130, 16, [[target ? kcal / target : 0, C.pink], [w.total ? w.done / w.total : 0, C.lime], [score != null ? score / 100 : 0, C.cyan]])
            + `<div class="ap-kv">`
            + row('קלוריות', num(kcal), 'var(--ap-pink)', 'openFoodDiary()', target ? `מתוך ${ltr(num(target))}` : 'קק״ל')
            + row('אימונים השבוע', w.done, 'var(--ap-lime)', "switchMainTab('archive')", w.total ? `מתוך ${ltr(w.total)}` : '')
            + row('התאוששות', score != null ? Math.round(score) : '', 'var(--ap-cyan)', "switchMainTab('bodylog');setBodyTab('sleep')", score != null ? _rdBand(score) : 'אין נתוני לילה')
            + `</div>`;
    }

    function homeNext() {
        const box = $('ap-next'); if (!box) return;
        const p = nextPlan(homeWeek);
        document.querySelectorAll('#ap-week .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.w === String(homeWeek)));
        const other = `<button type="button" class="ap-bt g" onclick="AP.pick()">אימון אחר</button>`;
        if (!p.key) {
            box.innerHTML = `<h2>${p.total ? 'כל אימוני השבוע בוצעו' : 'אין תוכנית לשבוע הזה'}</h2><div class="ap-row">${other.replace('אימון אחר', 'בחירת אימון')}</div>`;
            return;
        }
        box.innerHTML = `<div class="ap-nx"><span class="ap-im" style="background-image:url('${thumb(p.key, p.idx)}')"></span><div><p class="ap-tag">הבא בתור</p><h2>${esc(p.key)}</h2><p class="ap-s">${planInfo(p.key)}</p></div></div>`
            + `<div class="ap-row"><button type="button" class="ap-bt p" onclick="AP.start()">התחל אימון</button>${other}</div>`;
    }

    const volume = a => getWorkoutVolume(a);
    function homeRecent() {
        const box = $('ap-recent'); if (!box) return;
        const all = StorageManager.getArchive().filter(a => a && a.timestamp);
        const hd = $('ap-recent-hd');
        if (hd) hd.style.display = all.length ? '' : 'none';
        box.style.display = all.length ? '' : 'none';
        const cnt = $('ap-recent-all'); if (cnt) cnt.innerHTML = `כל ה-${ltr(num(all.length))}`;
        box.innerHTML = all.slice(0, 3).map(a => {
            const card = a.kind === 'cardio', days = _calDaysAgo(a.timestamp);
            const when = days === 0 ? 'היום' : days === 1 ? 'אתמול' : `לפני ${ltr(days)} ימים`;
            const val = card ? `<b style="color:var(--ap-cyan)">${ltr(a.duration || 0)} <small>דק׳</small></b>` : `<b style="color:var(--ap-lime)">${ltr(num(Math.round(volume(a))))} <small>ק״ג</small></b>`;
            return `<button type="button" onclick="AP.openWorkout(${Number(a.timestamp)})"><span class="ap-im c" style="background-image:url('${thumb(a.type, Object.keys(state.workouts || {}).indexOf(a.type))}')"></span><span class="gr"><strong>${esc(a.type)}</strong>${val}</span><em>${when}</em></button>`;
        }).join('');
    }

    function renderHome() {
        if (homeWeek == null) homeWeek = lastWeek();
        homeRings(); homeNext(); homeRecent(); homeTiles();
    }

    // כרטיסי תזונה והרכב גוף: אותם ערכים שהאפליקציה כבר כתבה, בסידור אחר
    function homeTiles() {
        const u = document.querySelectorAll('.home-today-unit');
        if (u[0]) u[0].textContent = 'קק״ל';
        if (u[1]) u[1].textContent = 'ק״ג';
        const mac = $('home-today-macros'), all = StorageManager.getNutritionDaily();
        if (mac && all.length && !mac.querySelector('.home-today-empty')) {
            const d = all[all.length - 1], t = StorageManager.getTargetsForDate(d.date) || {};
            mac.innerHTML = [['חלבון', d.protein, t.p, '--macro-p'], ['פחמימה', d.carbs, t.c, '--macro-c'], ['שומן', d.fat, t.f, '--macro-f']]
                .map(([l, v, g, c]) => `<div class="ap-mm"><span>${l}</span><i class="ap-br"><i style="--c:var(${c});width:${g > 0 ? Math.min(100, Math.round((v || 0) / g * 100)) : 0}%"></i></i><b>${Math.round(v || 0)}</b></div>`).join('');
        }
        const rows = $('home-body-rows');
        const vals = rows ? [...rows.querySelectorAll('.home-today-kv-val')] : [];
        if (vals.length === 3) {
            const t = vals.map(v => v.textContent.replace(/arrow_\w+/, '').replace(/ק"ג/, '').trim());
            const dir = vals[2].classList.contains('delta-down') ? 'ירידה של ' : vals[2].classList.contains('delta-up') ? 'עלייה של ' : '';
            rows.innerHTML = `<div class="ap-f">שומן ${ltr(esc(t[0]))}, רזה ${ltr(esc(t[1]))}</div><div id="ap-spark-slot"></div><div class="ap-f">${dir ? dir + ltr(esc(t[2])) + ' בחודש' : 'ללא שינוי בחודש'}</div>`;
        }
        bodySpark();
    }

    // קו מגמה קטן. מצויר באחוזים, כך שהוא נמתח בדיוק בין קצות התוכן בכל רוחב; הנקודה
    // האחרונה היא רכיב נפרד, כי המתיחה הייתה מעוותת אותה.
    const spark = (P, c) => `<div class="ap-spk" style="--c:${c}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${P.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')}"/></svg><i style="top:${P[P.length - 1][1].toFixed(1)}%"></i></div>`;

    // קו המשקל בכרטיס הרכב גוף — אותן שקילות שמזינות את הכרטיס
    function bodySpark() {
        const slot = $('ap-spark-slot'); if (!slot) return;
        const log = StorageManager.getBodyLog().slice().sort((a, b) => a.date < b.date ? -1 : 1);
        const cut = _blCutoff(30), pts = log.filter(e => e.date >= cut && e.weight);
        if (pts.length < 2) return;
        const t = e => new Date(e.date + 'T12:00').getTime(), x0 = t(pts[0]), x1 = t(pts[pts.length - 1]) || x0 + 1;
        const ws = pts.map(p => p.weight), lo = Math.min(...ws), hi = Math.max(...ws);
        const P = pts.map(p => [(t(p) - x0) / (x1 - x0 || 1) * 100, hi > lo ? (hi - p.weight) / (hi - lo) * 100 : 50]);
        slot.innerHTML = spark(P, 'var(--ap-blue)');
    }

    // שלושת המדדים שבתחתית הבית: מספר עם פסיק, ויחידה בעברית
    function heroStats() {
        document.querySelectorAll('#hero-stats-row .hero-stat-val').forEach(e => {
            const m = e.textContent.trim().match(/^([\d.]+)\s*(kg|m)?$/);
            if (m) e.innerHTML = ltr(num(m[1])) + (m[2] ? ` <small>${m[2] === 'kg' ? 'ק״ג' : 'דק׳'}</small>` : '');
        });
    }

    function buildHome() {
        const wk = $('ui-week'); if (!wk) return;
        const hero = $('hero-card'), today = $('home-today-hdr'), pr = $('home-pr-hdr');
        const top = document.createElement('div');
        top.id = 'ap-home-top';
        top.innerHTML = `<section id="ap-rings" class="ap-cd ap-rings"></section>
            <div id="ap-week" class="segment-wrapper">${[[1, 'שבוע 1'], [2, 'שבוע 2'], [3, 'שבוע 3'], ['deload', 'דילואוד']].map(([w, l]) =>
                `<button type="button" class="seg-btn" data-w="${w}" onclick="AP.week('${w}')">${l}</button>`).join('')}</div>
            <section id="ap-next" class="ap-cd"></section>`;
        wk.insertBefore(top, hero);
        const rec = document.createElement('div');
        rec.id = 'ap-home-recent';
        rec.innerHTML = `<div class="ap-sub" id="ap-recent-hd"><h2>אימונים אחרונים</h2><button type="button" class="ap-lk" id="ap-recent-all" onclick="switchMainTab('archive')"></button></div><section id="ap-recent" class="ap-cd ap-li"></section>`;
        wk.appendChild(rec);
        // נתוני הכרטיס העליון (שלושה מדדים לבחירת המשתמש) בתחתית, ומתחתיהם "ערוך תצוגה"
        const edit = hero.querySelector('.hero-edit-btn');
        wk.appendChild(hero);
        if (edit) wk.appendChild(edit);
    }

    // ── גלילה ──
    // כל המסכים נגללים באותו מכל, ולכן מסך שנפתח מתוך מסך גלול נפתח באמצע. כאן מסך חדש
    // נפתח מראשו, וחזרה אחורה מחזירה למקום שבו היינו.
    const spot = {};
    function toSpot(id, prev) {
        const sc = document.querySelector('.content-area'), e = $(id); if (!sc || !e || id === prev) return;
        const y = e.classList.contains('enter-back') ? spot[id] || 0 : 0;
        // כשכבר למעלה אין מה להזיז, והכתיבה עולה חישוב פריסה נוסף בכל מעבר
        if (y || spot[prev]) sc.scrollTop = y;
        if (y) requestAnimationFrame(() => { if (_activeScreenId() === id) sc.scrollTop = y; });
    }

    // ── סרגל תחתון וכותרת ──
    function buildShell() {
        const header = document.querySelector('.app-header');
        if (header && !$('ap-head')) {
            const h = document.createElement('div'); h.id = 'ap-head'; h.className = 'ap-head';
            header.insertBefore(h, header.firstChild);
        }
        // הפס שמבטל את הטשטוש של iOS על ראש המסך, והדעיכה מתחת לכותרת (הסבר ב-design-apple.css)
        const guard = document.createElement('div');
        guard.id = 'ap-top-guard'; guard.setAttribute('aria-hidden', 'true');
        document.body.appendChild(guard);
        const sc = document.querySelector('.content-area');
        if (sc) sc.addEventListener('scroll', () => {
            document.body.classList.toggle('ap-scrolled', sc.scrollTop > 0);
            spot[document.documentElement.getAttribute('data-screen')] = sc.scrollTop;
        }, { passive: true });
        ['workout', 'bodylog', 'analytics', 'archive'].forEach(k => {
            const b = $('tabbtn-' + k), svg = b && b.querySelector('svg');
            if (svg) svg.outerHTML = fill(ICON[k]).replace('<svg ', '<svg class="tab-icon" ');
        });
        const ai = $('btn-ai'), s = ai && ai.querySelector('svg');
        if (s) s.outerHTML = fill(ICON.coach);
        if (ai) ai.setAttribute('aria-label', 'המאמן');
        $('global-back')?.setAttribute('aria-label', 'חזרה');
    }

    // ── אימון: מסך ביניים ──
    function confirmCard() {
        const t = $('confirm-ex-target');
        if (t && t.style.display !== 'none' && !t.querySelector('.ap-g3')) {
            const big = t.querySelector('.cf-target b'), span = t.querySelector('.cf-target span');
            const rest = (t.querySelector('.cf-lbl span:last-child')?.textContent || '').replace('מנוחה', '').trim();
            const cells = [], unit = big && big.nextSibling && big.nextSibling.nodeType === 3 ? big.nextSibling.textContent : '';
            const cell = (l, v, c) => cells.push(`<div><p class="ap-f">${l}</p><span class="ap-v" style="color:var(--ap-${c})">${v}</span></div>`);
            const reps = span && span.querySelector('[dir="ltr"]');
            const line = span ? span.textContent.trim() : '';
            const plain = !!big && /^סטים/.test(line);
            if (plain) {
                cell('סטים', ltr(esc(big.textContent)), 'purple');
                const r = reps ? reps.textContent : (line.match(/×\s*([\d–-]+)/) || [])[1];
                if (r) cell('חזרות', ltr(esc(r)), 'cyan');
            }
            else if (big && /סטים/.test(line)) {
                const n = line.match(/(\d+)\s*סטים/), top = /סט עליון/.test(line), r2 = line.match(/×\s*([\d–-]+)/);
                if (n) cell('סטים', ltr(n[1]), 'purple');
                cell(top ? 'סט עליון' : 'משקל', `${ltr(esc(big.textContent))} <small>${/פלטות/.test(line) ? 'פלטות' : 'ק״ג'}</small>`, 'lime');
                if (r2) cell('חזרות', ltr(r2[1]), 'cyan');
            }
            if (rest) cell('מנוחה', ltr(esc(rest)), 'yellow');
            // מה שלא נכנס לשלושת המספרים (משקל יעד, סכימת 5/3/1) נשאר כתוב במלואו
            const extra = !plain && big && /סטים/.test(line) ? '' : plain && reps && /^סטים\s*×\s*[\d–-]+\s*חזרות$/.test(line) ? '' : `<p class="ap-s" style="display:block;margin-top:8px">${big ? esc(big.textContent) + ' ' : ''}${span ? span.innerHTML : ''}</p>`;
            t.insertAdjacentHTML('afterbegin', `<h3>היום</h3><div class="ap-g3">${cells.join('')}</div>${extra}`);
        }
        const sk = $('btn-skip-cluster'), ad = $('btn-cluster-add');
        if (sk && !sk.closest('.ap-cl')) {
            const d = document.createElement('div'); d.className = 'ap-cl'; sk.before(d); d.append(sk, ad); ad.textContent = 'הוסף תרגיל';
        }
        const nm0 = $('confirm-ex-name');
        if (state.clusterMode) nm0.textContent = { 'סופרסט (Superset)': 'סופרסט', 'ג׳יאנט סט (Giant Set)': 'ג׳יאנט סט', 'סבב / מעגל (Cluster)': 'סבב' }[nm0.textContent] || nm0.textContent;
        document.querySelectorAll('#confirm-ex-config .cf-pill').forEach(e => {
            e.textContent = e.textContent.replace(/ [·—] /g, ', ').replace('MAIN', 'תרגיל ראשי').replace(/(\d)kg/g, '$1 ק״ג').replace(/^חלק מסבב, (\d+)\/(\d+)$/, 'סבב $1 מתוך $2');
        });
        let later = $('ap-later');
        if (!later) {
            later = document.createElement('section'); later.id = 'ap-later'; later.className = 'ap-cd';
            $('ui-confirm').appendChild(later);
        }
        let rest = [];
        if (!state.isFreestyle && !state.isExtraPhase && !state.isInterruption && !state.clusterMode) {
            const done = state.completedExInSession || [];
            rest = (_sessionPlan() || []).slice((state.exIdx || 0) + 1).filter(x => x.type === 'cluster' || !done.includes(x.name));
        }
        const nm = x => x.type === 'cluster' ? x.exercises.map(e => e.name).join(' + ') : x.name;
        const st = x => x.type === 'cluster' ? `${ltr(x.rounds || 1)} סבבים` : x.sets ? `${ltr(Array.isArray(x.sets) ? x.sets.length : x.sets)} סטים` : '';
        later.innerHTML = rest.length ? `<div class="ap-later-row"><h3 class="ap-h3">בהמשך</h3><span class="ap-f">${rest.length === 1 ? 'תרגיל אחד' : ltr(rest.length) + ' תרגילים'}</span></div>`
            + rest.map(x => `<div class="ap-later-row"><span>${x.type === 'cluster' ? 'סבב: ' : ''}${ltr(esc(nm(x)))}</span><span class="ap-f">${st(x)}</span></div>`).join('') : '';
    }

    // כותרת כרטיס ההיסטוריה: "ביצוע קודם" ומתחתיה התאריך. ה-pager מצייר את עצמו מחדש
    // בכל דפדוף, ולכן הסידור נעשה דרך MutationObserver ולא פעם אחת.
    function histHead(root) {
        root.querySelectorAll('.hist-b-info').forEach(e => {
            const p = e.textContent.split(' · ');
            if (p.length < 2 || e.textContent.includes('\n')) return;
            const pos = p.pop().split('/'), date = p.pop();
            e.textContent = `${p[0] || 'ביצוע קודם'}\n${date}, ${pos[0]} מתוך ${pos[1]}`;
        });
    }

    // ביצוע כתוב אותו דבר בכל המסכים: 70 × 9, BW × 10, 3 פלטות × 10
    const setTxt = (w, r) => {
        const m = String(w).trim().match(/^([\d.]+)\s*(kg|פלטות)?$/), n = esc(String(r).trim());
        return m && m[2] === 'פלטות' ? `${ltr(m[1])} פלטות × ${ltr(n)}` : ltr(`${m ? m[1] : esc(String(w).trim())} × ${n}`);
    };
    // "סט אחרון: 70kg x 9 (RIR 2)" → "הסט הקודם: 70 × 9, RIR 2"
    function lastSet() {
        const h = $('last-set-info'), m = h && h.textContent.match(/^(.+?): (\S+(?: פלטות)?) x (\d+)(?: \(RIR (.*?)\))?(.*)$/);
        if (m) h.innerHTML = `${m[1].replace('סט אחרון', 'הסט הקודם')}: ${setTxt(m[2], m[3])}${m[4] ? ', RIR ' + esc(m[4]) : ''}${bidi(m[5].replace(' · ', ', '))}`;
        return h;
    }

    // ── אימון: Live ──
    const TXT = [[/^SET (\d+)\/(\d+)$/, 'סט $1 מתוך $2'], [/^ROUND (\d+)\/(\d+)$/, 'סבב $1 מתוך $2'], [/^DROP (\d+) · אחרי SET (\d+)$/, 'דרופ $1 אחרי סט $2'], [/^SET (\d+)$/, 'סט $1']];
    function heb(el) {
        if (!el) return;
        const t = el.textContent.trim();
        for (const [re, to] of TXT) if (re.test(t)) { el.textContent = t.replace(re, to); return; }
    }
    const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

    function liveCard() {
        if (!document.body.classList.contains('live-mode-active')) return;
        const cl = state.clusterMode && state.activeCluster, cnt = $('live-set-counter');
        if (cl && cnt && !state.dropMode) cnt.textContent = `סבב ${state.clusterRound} מתוך ${cl.rounds}`;
        heb(cnt);
        const hd = document.querySelector('#workout-live-overlay .live-header');
        let sub = $('ap-live-sub');
        if (hd && !sub) { sub = document.createElement('p'); sub.id = 'ap-live-sub'; sub.className = 'ap-s'; hd.appendChild(sub); }
        if (sub) {
            const plan = state.isFreestyle || state.isExtraPhase || state.isInterruption ? null : _sessionPlan();
            sub.textContent = cl ? `תרגיל ${state.clusterIdx + 1} מתוך ${cl.exercises.length} בסבב, ${state.type || ''}` : plan && plan.length ? `תרגיל ${Math.min((state.exIdx || 0) + 1, plan.length)} מתוך ${plan.length}, ${state.type}` : (state.type || '');
        }
        const lbl = $('live-timer-lbl');
        if (lbl) lbl.textContent = state.dropMode ? 'דרופ' : state.timerInterval && state.restTarget ? `מנוחה מתוך ${mmss(state.restTarget)}` : 'מנוחה';
        const card = $('live-next-target'); if (!card) return;
        let box = $('ap-live-set');
        if (!box) {
            box = document.createElement('div'); box.id = 'ap-live-set'; card.appendChild(box);
            const pv = document.createElement('div'); pv.id = 'ap-live-prev'; pv.className = 'ap-f'; card.appendChild(pv);
        }
        const val = id => { const e = $(id); return e && e.value !== '' ? e.value : '—'; };
        const mode = _effWeightMode();
        const w = mode === 'bw' ? 'BW' : `${ltr(esc(val('weight-picker')))} <small>${mode === 'plates' ? 'פלטות' : 'ק״ג'}</small>`;
        const c = (l, v, k) => `<span><span class="ap-f">${l}</span><span class="ap-v" style="color:var(--ap-${k})">${v}</span></span>`;
        box.innerHTML = c('משקל', w, 'lime') + c('חזרות', ltr(esc(val('reps-picker'))), 'cyan') + c('RIR', ltr(esc(val('rir-picker'))), 'orange');
        const h = lastSet(), pv = $('ap-live-prev');
        pv.innerHTML = h && h.style.display !== 'none' ? h.innerHTML : '';
        const tl = $('live-target-lbl');
        if (tl && tl.textContent.includes(' · ')) tl.innerHTML = bidi(tl.textContent.replace(' · ', ', '));
        pv.style.display = pv.textContent ? '' : 'none';
    }

    const kgLbl = id => { const n = $(id) && $(id).firstChild; if (n && n.nodeType === 3) n.data = n.data.replace('Weight (kg)', 'משקל, ק״ג'); };
    function logBtns() {
        heb($('set-counter')); lastSet(); kgLbl('weight-mode-label');
        document.querySelectorAll('.queue-pill').forEach(e => {
            const l = e.querySelector('.queue-pill-label'), n = e.querySelector('.queue-pill-name');
            if (l) l.textContent = e.classList.contains('next') ? 'הבא בסבב' : 'אחריו'; else n.textContent = 'תרגיל אחרון בסבב';
        });
        const rr = $('rep-range-badge'); if (rr && !rr.children.length) rr.innerHTML = bidi(rr.textContent);
        ['btn-submit-set', 'live-edit-log-btn'].forEach(id => {
            const b = $(id); if (!b) return;
            const t = b.textContent;
            if (/LOG DROP/.test(t)) b.textContent = 'רשום דרופ';
            else if (/LOG SET → דרופ/.test(t)) b.textContent = 'רשום סט והמשך לדרופ';
            else if (/LOG SET/.test(t)) b.textContent = 'רשום סט';
        });
        const r = $('timer-resting-lbl'); if (r) r.textContent = state.dropMode ? 'דרופ' : 'מנוחה';
    }

    function workoutStage() {
        // תוויות סטטיות באנגלית → עברית
        const lab = (sel, t) => document.querySelectorAll(sel).forEach(e => { e.textContent = t; });
        lab('.live-ring-lbl--work', 'זמן אימון'); lab('.live-ring-lbl--sets', 'סטים');
        lab('#ui-cluster-rest .live-timer-lbl', 'מנוחה'); lab('#unilateral-note', 'חד-צדדי');
        document.querySelectorAll('#live-edit-sheet .live-edit-card-unit').forEach((e, i) => { if (i === 1) e.textContent = 'לסט'; if (i === 2) e.textContent = 'נשארו'; });
        const nt = $('live-edit-notes'); if (nt) nt.placeholder = 'הערה לסט הזה';
        const sl = document.querySelectorAll('#ui-main .input-grid .stepper-card label');
        if (sl[1]) sl[1].textContent = 'חזרות';
        logBtns();
        after('showConfirmScreen', () => { confirmCard(); syncHead(); });
        after('updateLiveViewContent', liveCard);
        after('enterWorkoutLiveMode', liveCard);
        after('_syncLiveEditSheetDisplays', liveCard);
        after('startRestTimer', liveCard);
        after('_syncDropUI', logBtns);
        after('initPickers', logBtns);
        after('_editModalRenderModeUI', () => kgLbl('edit-weight-mode-lbl')); kgLbl('edit-weight-mode-lbl');
        after('renderClusterRestUI', clusterRest);
        after('renderCardioSetup', cardioSetup); after('_cardioSyncUI', cardioLive);
        after('_renderAIRecommendation', recCard);
        const hist = new MutationObserver(ms => ms.forEach(m => m.target.nodeType === 1 && histHead(m.target)));
        ['history-container', 'sheet-content'].forEach(id => { const e = $(id); if (e) hist.observe(e, { childList: true, subtree: true }); });
        // רשימת ההחלפה: הכפתור אומר מה יקרה
        const sw = $('swap-container');
        if (sw) new MutationObserver(() => {
            let kind = 'swap';
            [...sw.children].forEach(e => {
                if (e.classList.contains('ex-section-label')) kind = /סדר/.test(e.textContent) ? 'order' : 'swap';
                else if (e.classList.contains('ex-card')) e.dataset.ap = kind;
            });
        }).observe(sw, { childList: true });
        after('_minRenderPill', pill);
        after('buildSummaryUI', summary);
        after('_refreshMetricsPane', metrics); after('_refreshOpenMetricsPanes', metrics);
        after('setupCalculatedEx', rmScreen); after('_openTMUpdate', rmScreen);
        after('openSessionLog', sessionLog); after('openWorkoutPlanSheet', planSheet);
    }

    // מנוחה בין סבבים. לחיצה על התרגיל הראשון עדיין פותחת את הסבב, ולצידה כפתור שאומר את זה
    function clusterRest() {
        const cl = state.activeCluster, ex = $('btn-extra-round'); if (!cl || !ex) return;
        const go = state.clusterRound < cl.rounds;
        let b = $('ap-next-round');
        if (!b) {
            b = document.createElement('button'); b.type = 'button'; b.id = 'ap-next-round'; b.className = 'cf-start';
            b.onclick = () => (state.clusterRound < state.activeCluster.rounds ? startNextRound() : finishCluster());
            ex.before(b);
        }
        $('cluster-next-head').textContent = go ? `סבב ${state.clusterRound + 1}` : 'תרגילי הסבב';
        b.textContent = go ? 'התחל סבב ' + (state.clusterRound + 1) : 'המשך';
        ex.textContent = 'סבב נוסף';
        const end = $('btn-cluster-skip-text'); end.textContent = 'סיים את הסבבים'; if (!go) end.style.display = 'none';
        $('ui-cluster-rest').classList.toggle('is-done', !go);
        syncHead();
    }

    // ── אירובי ──
    const cardioRound = () => { const c = state.cardio, e = $('cl-round'); return !c || !e ? '' : c.mode === 'open' ? 'אירובי' : e.textContent.replace(' / ', ' מתוך '); };
    function cardioSetup() {
        const r = $('cardio-setup-content'); if (!r) return;
        r.querySelectorAll('.cs-row-sub').forEach(e => { e.textContent = e.textContent.replace('כבוי — ', 'כשכבוי, '); });
        subText(r, '.cs-row-sub, .cs-note, .cs-combo-r');
        if (_activeScreenId() === 'ui-cardio-setup') syncHead('ui-cardio-setup');
    }
    // רץ עשר פעמים בשנייה, ולכן נוגע רק במה שהשתנה
    function cardioLive() {
        const c = state.cardio, host = $('cardio-live-content'); if (!c || !host || !$('cl-round')) return;
        const p = document.querySelector('#ap-head p'), s = cardioRound();
        if (_activeScreenId() === 'ui-cardio' && (!p || p.textContent !== s)) syncHead('ui-cardio');
        if (host.dataset.phase !== c.phase) host.dataset.phase = c.phase;
        $('cl-cue').querySelectorAll('div').forEach(e => {
            const t = e.textContent, n = t.replace('אחריו — ', 'אחר כך ').replace(/^(סבב \d+) — /, '$1: ').replace(' — ', ', ');
            if (n !== t) e.textContent = n;
        });
        // הכפתור אומר לאן הדילוג מוביל: מעבודה למנוחה, וממנוחה לסבב הבא
        const k = $('cl-skip-btn');
        k.style.display = c.mode === 'open' ? 'none' : '';
        k.textContent = c.phase === 'prep' ? 'התחל עכשיו' : c.phase === 'rest' || !c.restSec ? 'דלג לסבב הבא' : c.roundIdx >= c.rounds ? 'סיים סבב' : 'דלג למנוחה';
    }
    function rounds(root) {
        root.querySelectorAll('.cr-n').forEach(e => { e.textContent = e.textContent.replace(/^0(?=\d)/, ''); });
        root.querySelectorAll('.card-title').forEach(e => { e.textContent = e.textContent.replace(/^סבבים (\d+)\/(\d+)$/, 'סבבים, $1 מתוך $2'); });
    }
    function recCard() {
        const v = document.querySelector('#set-rec-result .set-rec-vals'); if (!v) return;
        const n = [...v.querySelectorAll('.set-rec-num')].map(e => esc(e.textContent.replace('×', '')));
        const c = (l, x, k) => `<span><span class="ap-f">${l}</span><span class="ap-v" style="color:var(--ap-${k})">${x}</span></span>`;
        v.innerHTML = c('משקל', `${ltr(n[0])} <small>ק״ג</small>`, 'lime') + c('חזרות', ltr(n[1]), 'cyan') + c('RIR', ltr(n[2]), 'orange');
    }

    // פס האימון הממוזער: שם התרגיל והסט, ומתחת משך האימון; הזמן בצד
    function pill() {
        const m = $('min-pill-main'), s = $('min-pill-sub'), p = $('min-pill');
        if (!m || !s || !isWorkoutMinimized()) return;
        if (!p.querySelector('.ap-back')) p.insertAdjacentHTML('beforeend', '<span class="ap-back">חזור</span>');
        const time = m.textContent.split(' · ').pop();
        const sets = state.currentEx && state.currentEx.sets ? state.currentEx.sets.length : 0;
        if (!state.cardio && state.currentExName)
            m.innerHTML = `${ltr(esc(state.currentExName))}<small>${sets ? `סט ${Math.min((state.setIdx || 0) + 1, sets)} מתוך ${sets}` : 'אימון פעיל'}, ${ltr(time)}</small>`;
        if (s.textContent === 'חזור לאימון') s.textContent = '';
        else s.textContent = s.textContent.replace(/^מנוחה /, '');
    }

    function summary() {
        const sub = document.querySelectorAll('#summary-content-area .summary-subtitle');
        api.sumHead = { t: (sub[1] && sub[1].textContent.trim()) || state.type || 'סיכום אימון', s: sub[0] ? 'הושלם, ' + sub[0].textContent.trim().replace(' • ', ', ') : '' };
        document.querySelectorAll('#summary-content-area .stat-val').forEach(e => unitHeb(e));
        document.querySelectorAll('#summary-content-area .card-vol').forEach(e => unitHeb(e));
        document.querySelectorAll('#summary-content-area .set-num').forEach(e => { e.textContent = e.textContent.replace(/^0(?=\d)/, ''); });
        document.querySelectorAll('#summary-content-area .set-details').forEach(e => {
            const r = e.lastElementChild, n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.includes(' × '));
            if (!r || !n) return;
            const [w, c] = n.data.split(' × '), t = document.createElement('span'), s = document.createElement('small');
            t.innerHTML = setTxt(w, c); n.replaceWith(t);
            s.textContent = r.textContent.replace(/^\(|\)$/g, '').replace(' | ', ', '); r.replaceWith(s);
        });
        document.querySelectorAll('#summary-content-area .card-tm-badge').forEach(e => tidy(e));
        rounds($('summary-content-area'));
        metrics(); syncHead();
    }
    // כרטיסי המדדים בסיכום ובפרטי האימון: אותם נתונים, עם הטבעת והכתיב של שאר המסכים
    function metrics() {
        ['sum-tab-metrics', 'arch-tab-metrics'].forEach(id => {
            const r = $(id); if (!r) return;
            r.querySelectorAll('.wc-title').forEach(e => { if (e.textContent === 'מוכנות הבוקר') e.textContent = 'התאוששות הבוקר'; });
            r.querySelectorAll('.wc-empty-txt, .wc-cand-i .d').forEach(e => tidy(e));
            r.querySelectorAll('.wc-meta').forEach(e => { const n = e.firstChild; if (n && n.nodeType === 3) { const s = document.createElement('span'); s.innerHTML = bidi(n.data.trim().replace(/ · /g, ', ')); n.replaceWith(s); } });
            r.querySelectorAll('.wc-chip .ar').forEach(e => { if (!e.children.length) e.innerHTML = ltr(esc(e.textContent.replace(/^-/, '−').replace(/(\d)ms$/, '$1 ms'))); });
            r.querySelectorAll('.wc-chip .vl, .wc-chip .btm').forEach(e => { if (!e.children.length) e.innerHTML = msVal(e.textContent); });
            r.querySelectorAll('.krow .kv').forEach(e => { e.textContent = STATE[e.textContent.trim()] || e.textContent; });
            r.querySelectorAll('.rd-ring').forEach(e => { if (!e.querySelector('.ap-rg')) { const v = Number(e.textContent); e.removeAttribute('style'); e.innerHTML = ring(56, 7, v / 100, C.cyan, `<b>${v}</b>`); } });
        });
    }
    // בחירת אימון: כל שורה היא שם, היקף, ומתי בוצע. "בוצע השבוע" מצטרף לשורה האחרונה במקום שורה משלו
    function picker() {
        document.querySelectorAll('#workout-menu-container .wt-meta').forEach(m => {
            m.querySelectorAll('span').forEach(s => {
                if (s.firstChild && s.firstChild.data === '~') s.firstChild.data = 'כ-';
                if (!s.children.length && s.textContent.includes(' · ')) s.textContent = s.textContent.replace(/(\d+:\d+) \/ (\d+:\d+)/, '$1 עבודה, $2 מנוחה').replace(' · ', ', ');
            });
            const d = m.parentElement.querySelector('.wt-done'), l = m.lastElementChild; if (!d || !l || l.classList.contains('ap-on')) return;
            const skip = d.classList.contains('wt-done--skip'), t = l.textContent, never = t === 'טרם בוצע';
            l.textContent = skip ? 'דולג השבוע' + (never ? '' : ', בוצע ' + t) : /^(היום|אתמול)$/.test(t) ? 'בוצע ' + t : 'בוצע השבוע, ' + t;
            if (!skip) l.className = 'ap-on';
        });
        syncHead();
    }
    function rmScreen() {
        const u = document.querySelector('.rm-unit-lbl'), d = $('rm-delta-text'), t = $('rm-title'); if (u) u.textContent = 'ק״ג';
        if (t) t.textContent = t.textContent.replace(' — ', ', ');
        const m = d && d.textContent.match(/^([+-])([\d.]+)kg משבוע (\d) קודם$/);
        if (!m) return;
        d.textContent = `${m[1] === '+' ? 'עלייה' : 'ירידה'} של ${m[2]} ק״ג משבוע ${m[3]} בבלוק הקודם`;
        d.parentElement.classList.toggle('up', m[1] === '+');
    }
    function sessionLog() {
        document.querySelectorAll('#session-log-list .slog-set-data').forEach(e => { const [w, r] = e.textContent.split('×'); if (r) e.innerHTML = setTxt(w, r); });
        document.querySelectorAll('#session-log-list .slog-vol-val').forEach(e => unitHeb(e));
        document.querySelectorAll('#session-log-list .slog-tm-badge').forEach(e => tidy(e));
    }
    const MUSCLE = { biceps: 'יד קדמית', triceps: 'יד אחורית', quads: 'ארבע ראשי', hamstrings: 'ירך אחורית', glutes: 'ישבן', calves: 'תאומים' };
    function planSheet() {
        const b = $('workout-plan-sheet-body'); if (!b) return;
        b.querySelectorAll('.plan-ex-name').forEach(e => { const n = e.firstChild, w = document.createElement('bdi'); w.className = 'n'; w.textContent = n.data.trim(); n.replaceWith(w); });
        b.querySelectorAll('.plan-ex-sets-str').forEach(e => { e.innerHTML = bidi(e.textContent); });
        b.querySelectorAll('.plan-ex-meta').forEach(e => { e.textContent = e.textContent.split(', ').map(x => MUSCLE[x] || x).join(', '); });
        b.querySelectorAll('.plan-section-label').forEach(e => { const m = e.textContent.match(/^סבב \((\d+) פעמים\)$/); if (m) e.textContent = m[1] === '1' ? 'סבב אחד' : `סבב, ${m[1]} פעמים`; });
    }
    // "5.2t" / "462kg" / "43m" → יחידה בעברית, קטנה
    function unitHeb(e) {
        const m = e.textContent.trim().match(/^([\d.,]+)\s*(t|kg|m)$/);
        if (m) e.innerHTML = `${ltr(m[1])} <span>${{ t: 'טון', kg: 'ק״ג', m: 'דק׳' }[m[2]]}</span>`;
    }

    // ── בריאות ──
    // הגרפים נצבעים ב-accent של הערכה; כאן כל מדד מקבל את הצבע שלו אחרי הציור
    const CHART = { weight: ['#409CFF', '64,156,255'], fat: ['#409CFF', '64,156,255'], cal: ['#FF2D55', '255,45,85'], protein: ['#6FB3E0', '111,179,224'] };
    // הגרף נמתח לרוחב הכרטיס, ועיגול נמתח איתו לאליפסה. נקודה = קו באורך אפס עם קצה עגול, שעוביו לא נמתח
    function dot(c, d, color) {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        Object.entries({ d: `M${c.getAttribute('cx')} ${c.getAttribute('cy')}h.01`, stroke: color, 'stroke-width': d, 'stroke-linecap': 'round' }).forEach(([k, v]) => p.setAttribute(k, v));
        return p;
    }
    function tintChart(svgId, datesId, yId, points) {
        axisDates($(datesId), points || []);
        const y = $(yId); if (y) [...y.children].forEach(e => { const n = Number(e.textContent); if (n >= 1000) e.textContent = num(n); });
        const svg = $(svgId), c = CHART[String(svgId).split('-')[1]];
        if (!svg || !c) return;
        svg.querySelectorAll('*').forEach(e => ['stroke', 'fill', 'stop-color'].forEach(a => {
            const v = e.getAttribute(a); if (!v) return;
            if (v.toUpperCase() === '#B5FF2B') e.setAttribute(a, c[0]);
            else if (/^rgba\(181, ?255, ?43,/.test(v)) e.setAttribute(a, v.replace(/181, ?255, ?43/, c[1]));
        }));
        svg.querySelectorAll('circle').forEach(e => { const r = Number(e.getAttribute('r')), s = e.getAttribute('stroke'); e.replaceWith(...(s ? [dot(e, r * 2 + 2, s)] : []), dot(e, r * 2 - (s ? 2 : 0), e.getAttribute('fill'))); });
    }
    // כל תאריך מתחת לנקודה שלו (המקור מפזר אותם במרווחים שווים), ולא יותר מארבעה–חמישה:
    // כשיש יותר נשאר כל שני, ומי שצמוד מדי לתאריך האחרון יורד.
    function axisDates(el, points) {
        const n = points.length, sp = el ? [...el.children] : [];
        if (!el || n < 2) return;
        el.classList.add('ap-x');
        const step = Math.ceil(n / 6);
        sp.forEach((s, k) => {
            const i = k === sp.length - 1 ? n - 1 : k * step;
            s.style.setProperty('--x', (i / (n - 1) * 100).toFixed(2) + '%');
            if (i < n - 1 && ((sp.length > 5 && k % 2) || (n - 1 - i) / (n - 1) < .2)) s.remove();
        });
    }
    const hebUnit = c => { if (c) c.querySelectorAll('.bl-nutri-unit').forEach(u => { u.textContent = { kcal: 'קק״ל', g: 'ג׳' }[u.textContent.trim()] || u.textContent; }); };
    // שורת הסנכרון שבתחתית כרטיס: מתי עודכן, ורענון. הלחיצה עצמה היא של המכל (כמו במקור)
    const syncRow = t => `<span>${t}</span><button type="button" class="ap-lk">רענן</button>`;
    const syncAt = ts => { const [d, t] = _slSyncTime(ts).split(' '); return `${d === 'היום' ? d : ltr(d.replace('/', '.'))} ב-${ltr(t)}`; };

    function bodyKpis(log) {
        const el = $('bodylog-kpis'), hero = $('ap-w-hero');
        if (!el || !hero) return;
        const k = [...el.querySelectorAll('.bl-kpi')];
        hero.style.display = k.length ? '' : 'none';
        if (!k.length) return;
        const val = i => k[i].querySelector('.bl-kpi-val');
        const d = parseFloat(val(1).textContent);
        const w = val(0).textContent.replace(/\s*ק"ג/, '');
        hero.innerHTML = `<b>${ltr(esc(w))} <small>ק״ג</small></b><span class="${d < 0 ? 'dn' : d > 0 ? 'up' : ''}">${d ? (d < 0 ? 'ירידה של ' : 'עלייה של ') + ltr(Math.abs(d).toFixed(1)) + ' ק״ג ב-30 יום' : 'ללא שינוי ב-30 יום'}</span>`;
        k[0].classList.add('ap-hide'); k[1].classList.add('ap-hide');
        val(2).innerHTML = `${ltr(esc(val(2).textContent.replace('-', '−')))} <small>ק״ג</small>`;
        if (k[3]) {
            const lean = (k[3].querySelector('.bl-kpi-sub')?.textContent.match(/[\d.]+/) || [])[0];
            el.insertBefore(k[3], k[2]);
            if (lean) k[3].insertAdjacentHTML('afterend', `<div class="bl-kpi"><div class="bl-kpi-label">מסה רזה</div><div class="bl-kpi-val">${ltr(lean)} <small>ק״ג</small></div></div>`);
        }
    }

    function nutriCards() {
        const all = StorageManager.getNutritionDaily();
        const card = $('bl-daily-card');
        hebUnit(card);
        if (!card || !all.length) return;
        tidy(card.querySelector('.bl-chart-title'));
        const d = all[all.length - 1], t = StorageManager.getTargetsForDate(d.date) || {};
        const ks = card.querySelectorAll('.bl-nutri-kpi');
        if (ks.length !== 4) return;
        const bar = (v, g, c, big) => g > 0 ? `<i class="ap-br${big ? ' big' : ''}"><i style="--c:${c};width:${Math.min(100, Math.round((v || 0) / g * 100))}%"></i></i>` : '';
        const left = t.kcal ? t.kcal - Math.round(d.calories || 0) : null;
        ks[0].querySelector('.bl-nutri-val').firstChild.textContent = Math.round(d.calories || 0).toLocaleString('en-US');
        ks[0].querySelector('.bl-nutri-lbl').textContent = left == null ? 'קלוריות' : left >= 0 ? `נשארו ${left.toLocaleString('en-US')} מתוך ${t.kcal.toLocaleString('en-US')}` : `חריגה של ${(-left).toLocaleString('en-US')}`;
        ks[0].insertAdjacentHTML('afterend', bar(d.calories, t.kcal, 'var(--ap-pink)', true));
        [[1, 'protein', 'p'], [2, 'carbs', 'c'], [3, 'fat', 'f']].forEach(([i, k, g]) => ks[i].insertAdjacentHTML('afterbegin', bar(d[k], t[g], 'var(--c)').replace('--c:var(--c);', '')));
        const f = card.querySelector('.bl-nutri-foot');
        if (f) {
            const src = ((f.textContent.match(/מקור: ([^·]+)/) || [])[1] || '').trim(), ts = StorageManager.getHealthLastSync();
            f.classList.add('ap-sync');
            f.innerHTML = syncRow(esc(src) + (ts ? `, סונכרן ${src === 'Apple Health' ? '' : 'עם Health '}${syncAt(ts)}` : ''));
        }
    }

    function nutriAvg() {
        const c = $('bl-nutrition-card'); if (!c) return;
        hebUnit(c); tidy(c);
        const v = c.querySelector('.bl-nutri-val');
        if (v && v.firstChild) v.firstChild.data = num(v.firstChild.data);
    }

    // מאזן אנרגיה: אותם טקסטים, בלי שרשור נקודות ובלי סימן שמתהפך
    function tdeeCard() {
        const c = $('bl-tdee-card'), t = c && c.querySelector('.bl-chart-title'); if (!t) return;
        const sm = t.querySelector('small');
        t.innerHTML = `מאזן אנרגיה <small>TDEE${sm ? ', ' + esc(sm.textContent.replace(/^—\s*/, '').replace(/ · /g, ', ')) : ''}</small>`;
        tidy(c);
        const u = c.querySelector('.bl-tdee-unit'); if (u) u.textContent = ' קק״ל ביום';
        c.querySelectorAll('.bl-tdee-targets span').forEach(e => { e.textContent = e.textContent.replace(/^(ירידה|עלייה) ~([\d.]+)\/שב['׳]$/, '$1 של $2 ק״ג בשבוע'); });
        ['.bl-tdee-range', '.bl-tdee-balance'].forEach(s => { const e = c.querySelector(s); if (e) e.innerHTML = bidi(e.textContent.replace('ק״ג/שבוע', 'ק״ג בשבוע')); });
    }

    function sleepView() {
        const v = $('bl-view-sleep'), hero = v && v.querySelector('.sl-hero'); if (!hero) return;
        const ring = v.querySelector('.sl-ring'), coach = v.querySelector('.sl-coach .ct');
        // "התאוששות בינונית — שמור על התוכנית…": כותרת ומשפט, במקום אותה מילה פעמיים
        if (coach && ring && !ring.classList.contains('dashed')) {
            const p = coach.textContent.replace('המאמן:', '').trim().split(' — ');
            v.querySelector('.sl-hero-title').textContent = p.length > 1 ? p.shift() : 'התאוששות';
            v.querySelector('.sl-hero-sub').textContent = p.join(', ');
        } else tidy(v.querySelector('.sl-hero-side'));
        v.querySelectorAll('.sl-metric .d').forEach(e => {
            const s = e.textContent.trim(), m = s.match(/^([+-]?)([\d.]+) מול baseline$/);
            e.textContent = m ? `${m[2]} ${m[1] === '-' ? 'מתחת לרגיל' : 'מעל הרגיל'}`
                : s === 'מול baseline' ? 'לעומת הרגיל' : s.replace('≈ baseline', 'כמו הרגיל').replace(' · ', ', ').replace(/baseline/g, 'הרגיל');
        });
        v.querySelectorAll('.sl-metric .v--ltr').forEach(e => { if (e.firstChild) e.firstChild.data = e.firstChild.data.replace('-', '−'); });
        // שורת הסנכרון בתחתית הכרטיס הראשון, כמו בכרטיס התזונה
        const sync = v.querySelector('.sl-sync');
        if (sync) { sync.innerHTML = syncRow(`סונכרן ${syncAt(StorageManager.getHealthLastSync())}`); hero.appendChild(sync); }
        tidy(v.querySelector('.sl-demo-banner'));
        v.querySelectorAll('.sl-card-title').forEach(e => { const p = e.textContent.split(/ [—·] /); if (p.length === 2) e.innerHTML = `${esc(p[0])} <small>${esc(p[1]).replace('יעד אישי', 'יעד')}</small>`; });
        ['שינה, 7 ימים', 'יעילות', 'HRV רגיל', 'דופק רגיל'].forEach((t, i) => { const k = v.querySelectorAll('.sl-avg .k')[i]; if (k) k.textContent = t; });
        sleepCharts(v);
    }

    // משך השינה כעמודות מקצה לקצה, עם יום או תאריך מתחת לכל אחת וקו היעד מלפנים; HRV ודופק
    // כל אחד בשורה ובסקאלה שלו (במקור שני קווים על גרף אחד, והחיתוך ביניהם חסר משמעות).
    function sleepCharts(v) {
        const { nights } = _sleepData(), data = nights.slice(-_slRange), n = data.length, svg = v.querySelectorAll('svg.sl-chart');
        if (svg.length !== 2 || !n) return;
        const need = _sleepNeed(nights, nights.length), max = Math.max(need, ...data.map(d => d.asleepMin || 0)) * 1.05;
        const day = d => iso2d(d.date), few = n <= 7, step = Math.ceil(n / 3);
        const labels = data.map((d, i) => few ? ['אבגדהוש'[day(d).getDay()], (i + .5) / n]
            : i === n - 1 || i % step === 0 ? [_blShortDate(d.date), i / (n - 1)] : null).filter(Boolean);
        const bars = document.createElement('div');
        bars.innerHTML = `<div class="ap-bars${few ? '' : ' many'}">${data.map(d => `<i style="height:${((d.asleepMin || 0) / max * 100).toFixed(1)}%"></i>`).join('')}<b style="bottom:${(need / max * 100).toFixed(1)}%"></b></div>`
            + `<div class="bl-x-axis ap-x${few ? ' mid' : ''}">${labels.map(([t, x]) => `<span style="--x:${(x * 100).toFixed(2)}%">${t}</span>`).join('')}</div>`;
        svg[0].replaceWith(...bars.children);
        const debt = v.querySelector('.ap-bars').parentElement.lastElementChild, m = debt.textContent.match(/^חוב שינה \((\d+) ימים\): ([\d:]+) מתחת ליעד ([\d.]+)ש׳\/לילה$/);
        debt.removeAttribute('style'); debt.className = 'ap-note';
        if (m) debt.innerHTML = `חוב שינה ב-${m[1]} ימים: <b>${ltr(m[2])}</b>, לפי ${ltr(_slFmtDur(m[3] * 60))} שעות ללילה`;

        const row = (key, label, unit, c, lo0, hi0) => {
            const ok = d => _validVital(key, d[key]), [lo, hi] = _slAutoScale(data, key, lo0, hi0);
            const P = data.map((d, i) => ok(d) ? [i / Math.max(1, n - 1) * 100, (hi - d[key]) / (hi - lo) * 100] : null).filter(Boolean);
            const last = data.filter(ok).pop();
            return `<div class="ap-vit" style="--c:${c}"><div><p class="ap-f">${label}</p><p class="ap-v">${last ? `${ltr(last[key])} <small>${unit}</small>` : '—'}</p></div><div>${P.length > 1 ? spark(P, c) : ''}</div></div>`;
        };
        const box = svg[1].parentElement;
        svg[1].remove(); box.querySelector('.sl-legend').remove();
        box.insertAdjacentHTML('beforeend', row('hrv', 'HRV', 'ms', 'var(--ap-cyan)', 40, 90) + row('rhr', 'דופק מנוחה', 'bpm', 'var(--ap-pink)', 42, 60));
    }

    function photosView() {
        const e = document.querySelector('#pp-gallery .pp-empty');
        if (!e || e.querySelector('.ap-num-list')) return;
        const parts = e.innerHTML.split(/<br\s*\/?>/).map(x => x.trim()).filter(Boolean);
        const li = parts.filter(x => x.startsWith('•'));
        if (!li.length) return;
        e.innerHTML = parts[0].replace(/ — [^<]*/, '') + '<ol class="ap-num-list">' + li.map((x, i) => `<li><b>${i + 1}</b><span>${x.slice(1).trim()}</span></li>`).join('') + '</ol>' + parts.slice(1).filter(x => !x.startsWith('•')).join('<br>');
        tidy(e);
    }

    function healthStage() {
        const wv = $('bl-view-weight'), chips = $('bl-range-chips'), custom = $('bl-custom-range');
        if (wv) {
            const card = wv.querySelector('.bl-chart-card');
            wv.insertBefore(card, wv.firstChild);
            const h = document.createElement('div'); h.id = 'ap-w-hero'; h.className = 'ap-w';
            card.querySelector('.bl-chart-title').replaceWith(h);
        }
        // בורר הטווח נכנס לתוך כרטיס הגרף של הלשונית הפעילה. זה אותו אלמנט, עובר מקום.
        const place = () => {
            const host = $('bl-view-nutrition').style.display !== 'none' ? $('bl-cal-card') : document.querySelector('#bl-view-weight .bl-chart-card');
            if (host && chips.parentElement !== host) { host.prepend(custom); host.prepend(chips); }
        };
        if (chips && custom) { after('_applyTabVisibility', place); place(); }
        const cal = $('bl-cal-card'), nv = $('bl-view-nutrition');
        if (cal) {
            nv.insertBefore(cal, $('bl-nutrition-card'));
            cal.querySelector('.bl-chart-title').innerHTML = 'קלוריות <small>קו מקווקו: ממוצע נע</small>';
            $('bl-protein-card').querySelector('.bl-chart-title').innerHTML = 'חלבון <small>בגרמים, קו מקווקו: ממוצע נע</small>';
        }
        after('_drawBlChart', tintChart);
        after('_renderBodyKpis', bodyKpis);
        after('_renderNutritionDaily', nutriCards);
        after('_renderNutritionCard', nutriAvg);
        after('_renderTdeeCard', tdeeCard);
        after('_ppUpdateAnalyzeHint', () => tidy($('pp-analyze-hint')));
        const sep = document.querySelector('.bl-custom-sep'); if (sep) sep.textContent = 'עד';
        after('renderSleepView', sleepView);
        after('_renderBodyPhotos', () => { photosView(); setTimeout(photosView, 400); });

        // גיליון השקילה: − / + סביב המספר. שדה ריק מתחיל מהשקילה האחרונה, ושום דבר לא נשמר בלי "שמור"
        const inp = $('bl-entry-weight');
        if (inp) {
            const last = () => { const l = StorageManager.getBodyLog().slice().sort((a, b) => a.date < b.date ? -1 : 1).pop(); return l ? l.weight : null; };
            const mk = (cls, txt, d, lbl) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'ap-step ' + cls; b.textContent = txt; b.setAttribute('aria-label', lbl);
                b.onclick = () => {
                    const base = parseFloat(inp.value);
                    const v = isNaN(base) ? last() : base + d;
                    if (v != null) { inp.value = (Math.round(v * 100) / 100).toString(); inp.dispatchEvent(new Event('input', { bubbles: true })); haptic('light'); }
                };
                return b;
            };
            inp.parentElement.prepend(mk('minus', '−', -0.1, 'הפחת 100 גרם'));
            inp.parentElement.append(mk('plus', '+', 0.1, 'הוסף 100 גרם'));
            after('openBodyEntryModal', () => { const l = last(); inp.placeholder = l != null ? String(l) : '0.0'; });
            const names = { cut: 'חיטוב', maintenance: 'שמירה', surplus: 'מסה' };
            document.querySelectorAll('#bl-entry-nutri-chips .bl-chip').forEach(b => { if (names[b.dataset.v]) b.textContent = names[b.dataset.v]; });
        }
    }

    // ── יומן תזונה ──
    // kcal → קק״ל בצמתי הטקסט שהיומן כותב (תצוגה בלבד)
    function hebKcal(root) {
        if (!root) return;
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) if (/kcal/i.test(n.data)) n.data = n.data.replace(/kcal/gi, 'קק״ל');
        root.querySelectorAll('.fd-ms-pct i').forEach(u => { if (u.textContent === 'g') u.textContent = 'ג׳'; });
        root.querySelectorAll('.fd-ms-g').forEach(u => { if (/\dg$/.test(u.textContent)) u.textContent = u.textContent.replace(/g$/, ' ג׳'); });
    }
    function weekRow() {
        const hdr = document.querySelector('#fd-overlay .fd-header, .fd-header'); if (!hdr) return;
        let row = $('ap-fdweek');
        if (!row) { row = document.createElement('div'); row.id = 'ap-fdweek'; hdr.after(row); }
        const today = _blTodayStr(), d0 = new Date(_blDTs(_fdDate)), all = {};
        d0.setDate(d0.getDate() - d0.getDay());
        (StorageManager.getNutritionDaily() || []).forEach(x => { all[x.date] = x; });
        let h = '';
        for (let i = 0; i < 7; i++) {
            const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i), iso = _blLocalDateStr(d);
            const k = all[iso] ? all[iso].calories || 0 : 0, t = (StorageManager.getTargetsForDate(iso) || {}).kcal || 0;
            const p = t > 0 ? k / t : k ? 1 : 0, C = 2 * Math.PI * 13;
            h += `<button type="button" data-d="${iso}" class="${iso === _fdDate ? 'on' : ''}"${iso > today ? ' disabled' : ''} aria-label="${d.getDate()}.${d.getMonth() + 1}">${'אבגדהוש'[i]}<svg class="r" viewBox="0 0 34 34"><circle cx="17" cy="17" r="13" stroke="rgba(255,45,85,.22)"/>${p > 0 ? `<circle cx="17" cy="17" r="13" stroke="${p > 1.02 ? '#FF9F0A' : '#FF2D55'}" stroke-linecap="round" stroke-dasharray="${(C * Math.min(1, p)).toFixed(1)} 99" transform="rotate(-90 17 17)"/>` : ''}</svg></button>`;
        }
        row.innerHTML = h;
        row.onclick = e => { const b = e.target.closest('button[data-d]'); if (b && !b.disabled) { fdSetDate(b.dataset.d); haptic('light'); } };
    }
    function diary() {
        weekRow();
        const s = $('fd-scroll'); if (!s) return;
        const cap = s.querySelector('.fd-kcal-caption');
        if (cap) {
            const v = [...cap.querySelectorAll('.fd-kcap-val')].map(x => x.textContent), wk = s.querySelector('.fd-wkbal-ring');
            cap.innerHTML = `<span>${v[1] ? `${esc(v[0])}/${esc(v[1])}` : `${ltr(v[0])} קק״ל`}</span>`;
            if (wk) cap.appendChild(wk);
        }
        const l = s.querySelector('.fd-ring-lbl'); if (l && l.textContent === 'נותרו') l.textContent = 'נשארו';
        const fb = s.querySelector('.fd-fiber-sub');
        if (fb) {
            fb.firstChild.textContent = 'סיבים'; s.querySelector('.fd-macros').appendChild(fb);
            const b = fb.querySelector('b'); if (b) b.innerHTML = b.innerHTML.replace(/(\/\d+)$/, '<small>$1</small>');
        }
        s.querySelectorAll('.fd-entry-sub').forEach(e => { e.textContent = e.textContent.replace(/ · (\d\d?:\d\d)$/, ', $1').replace(/ ג'/, ' ג׳'); });
        tidy($('fd-date-dow'));
        s.querySelectorAll('.fd-meal-kcal').forEach(e => { if (e.firstChild && e.firstChild.nodeType === 3) e.firstChild.data = e.firstChild.data.replace('קלוריות', 'קק״ל'); });
        hebKcal(s);
    }
    // תצוגת המנה נבנית מחדש בכל הקשה, ולכן הניקוי רץ אחרי כל בנייה
    function portion(e) {
        e.querySelectorAll('.fd-preview-miss').forEach(m => { if (m.textContent.includes('—')) m.textContent = 'לסיבים: עריכת ערכי המוצר'; });
        e.querySelectorAll('.fd-preview-after, .fd-preview-pcf').forEach(m => tidy(m));
        e.querySelectorAll('.fd-preview-pcf, .fd-preview-g, .fd-preview-after bdi').forEach(m => m.childNodes.forEach(n => { if (n.nodeType === 3 && /\d\s*g|ג'/.test(n.data)) n.data = n.data.replace(/(\d)\s*g(?![a-z])/gi, '$1 ג׳').replace(/ג'/g, 'ג׳'); }));
    }
    function foodStage() {
        after('fdRender', diary);
        after('fdToggleSplitPrimary', () => hebKcal($('fd-overlay')));
        after('syncMacroSplitSetting', () => hebKcal($('macro-split-preview')));
        // גיליון החיפוש מקבל גובה מרבי מהאפליקציה בכל תזוזה של המקלדת; כאן הוא רק נשאר מתחת לכותרת
        const vv = window.visualViewport, fit = () => {
            const s = $('fd-add-sheet'), top = parseFloat(getComputedStyle($('ap-top-guard') || document.body).height) || 0, max = Math.round(vv.height - top - 34);
            if (s.style.maxHeight && parseFloat(s.style.maxHeight) > max) s.style.maxHeight = Math.max(220, max) + 'px';
        };
        if (vv) after('_fdBindKeyboardLift', () => { ['resize', 'scroll'].forEach(t => { vv.removeEventListener(t, fit); vv.addEventListener(t, fit); }); fit(); });
        const back = document.querySelector('.fd-close .material-symbols-outlined'); if (back) back.textContent = 'chevron_right';
        const srch = $('fd-search'); if (srch) srch.placeholder = 'חיפוש מזון';
        ['fd-results', 'fd-portion-body', 'fd-add-status'].forEach(id => {
            const e = $(id); if (!e) return;
            new MutationObserver(() => {
                hebKcal(e); portion(e);
                const d = e.querySelector('.fd-del-btn'); if (d && d.querySelector('.material-symbols-outlined')) d.textContent = 'מחק';
            }).observe(e, { childList: true, subtree: true });
        });
    }

    // ── ארכיון, אנליטיקה, הגדרות, מאמן ──
    const iso2d = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

    // שורות שקילה/תזונה: אותם אלמנטים (והלחיצה שלהם), מקובצים לפי חודש
    function monthRows(el, build) {
        if (!el || !el.querySelector('.bl-row')) return;
        const toggle = el.querySelector('.bl-list-toggle');
        let key = '', box = null;
        [...el.querySelectorAll('.bl-row')].forEach(r => {
            const p = r.querySelector('.bl-row-date').textContent.trim().split('.');   // DD.MM.YYYY
            const iso = `${p[2]}-${p[1]}-${p[0]}`, d = iso2d(iso), k = iso.slice(0, 7);
            if (k !== key) {
                key = k;
                const g = document.createElement('section'); g.className = 'ap-mg';
                g.innerHTML = `<h2>${MONTHS[d.getMonth()]} ${d.getFullYear()}</h2><div></div>`;
                el.insertBefore(g, toggle); box = g.lastChild;
            }
            r.innerHTML = build(r, `${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`);
            box.appendChild(r);
        });
    }
    const q = (r, s) => { const e = r.querySelector(s); return e ? e.textContent.trim() : ''; };
    const STATE = { Cut: 'חיטוב', Maint: 'שמירה', Maintenance: 'שמירה', Surplus: 'מסה' };
    function weightRows() {
        monthRows($('bodylog-list'), (r, date) => {
            const dl = r.querySelector('.bl-delta'), n = dl ? (dl.textContent.match(/[\d.]+/) || [''])[0] : '';
            const st = q(r, '.bl-state-chip');
            const sub = [q(r, '.bl-row-fat') && 'שומן ' + ltr(esc(q(r, '.bl-row-fat'))), esc(STATE[st] || st)].filter(Boolean).join(', ');
            return `<span class="ap-row-t">${date}<small>${sub}</small></span><span class="ap-row-d">${n ? ltr((dl.classList.contains('down') ? '−' : '+') + n) : ''}</span><span class="ap-row-v" style="--c:var(--ap-blue)">${ltr(esc(r.querySelector('.bl-row-weight').firstChild.textContent.trim()))} <small>ק״ג</small></span>`;
        });
    }
    function nutriRows() {
        monthRows($('bl-nutrition-list'), (r, date) => {
            const m = ['p', 'c', 'f'].map(k => q(r, '.bl-macro--' + k).replace(/^\D+/, ''));
            return `<span class="ap-row-t">${date}<small>חלבון ${esc(m[0])}, פחמימה ${esc(m[1])}, שומן ${esc(m[2])}</small></span><span class="ap-row-v" style="--c:var(--ap-pink)">${ltr(Number(r.querySelector('.bl-row-weight').firstChild.textContent).toLocaleString('en-US'))} <small>קק״ל</small></span>`;
        });
    }

    function volHeb(t) { const m = t.trim().match(/^([\d.,]+)\s*(t|kg|m)$/); return m ? `${ltr(m[1])} <small>${{ t: 'טון', kg: 'ק״ג', m: 'דק׳' }[m[2]]}</small>` : null; }
    function archiveList() {
        const list = $('archive-list'); if (!list) return;
        const first = list.querySelector('.archive-month-items.collapsed');
        if (first) { first.classList.remove('collapsed'); }
        list.querySelectorAll('.archive-month-hd-count').forEach(e => { e.textContent = e.textContent.replace(' הושלמו', '').replace(/^1 אימונים/, 'אימון אחד'); });
        list.querySelectorAll('.archive-month-hd-volnum').forEach(e => { const h = volHeb(e.textContent); if (h) e.innerHTML = h.replace(/<\/?small>/g, ''); });
        const arc = StorageManager.getArchive();
        list.querySelectorAll('.archive-list-card').forEach(c => {
            const idx = Number((c.getAttribute('onclick') || '').split(',')[1]), it = arc[idx]; if (!it) return;
            const d = new Date(it.timestamp), v = c.querySelectorAll('.archive-stat-value');
            c.querySelector('.archive-card-date').textContent = [`${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`, it.week === 'deload' ? 'דילואוד' : it.week ? 'שבוע ' + it.week : ''].filter(Boolean).join(', ');
            const min = `${Math.round(it.duration || 0)} <small>דק׳</small>`;
            if (isCardioEntry(it)) { c.classList.add('ap-cardio'); v[1].innerHTML = min; v[2].textContent = 'אירובי'; }
            else { const h = volHeb(v[1].textContent); if (h) v[1].innerHTML = h; v[2].textContent = `${Math.round(it.duration || 0)} דק׳`; }
        });
    }

    function calendar() {
        const b = new Date(), m = new Date(b.getFullYear(), b.getMonth() + (state.calendarOffset || 0), 1);
        const arc = StorageManager.getArchive().filter(x => { const d = new Date(x.timestamp); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); });
        const strength = new Set(arc.filter(x => !isCardioEntry(x)).map(x => new Date(x.timestamp).getDate()));
        document.querySelectorAll('#calendar-days .cal-day-active').forEach(c => c.classList.toggle('ap-cardio', !strength.has(Number(q(c, '.cal-day-num')))));
        const today = (state.calendarOffset || 0) > 0 ? 0 : state.calendarOffset ? 99 : b.getDate();
        document.querySelectorAll('#calendar-days .cal-day-num').forEach(e => e.parentElement.classList.toggle('ap-later', Number(e.textContent) > today));
        const has = s => document.querySelector('#calendar-days ' + s), lg = $('cal-legend');
        const L = [[strength.size, 'כוח', 'lime'], [has('.ap-cardio'), 'אירובי', 'cyan'], [has('.cal-micro-weigh'), 'שקילה', 'blue'], [has('.cal-micro-nutri'), 'תזונה', 'pink']];
        if (lg) lg.innerHTML = L.filter(x => x[0]).map(x => `<div class="cal-legend-item"><div class="cal-legend-dot" style="background:var(--ap-${x[2]})"></div><span class="cal-legend-label">${x[1]}</span></div>`).join('');
    }

    function detail() {
        const root = $('archive-detail-content'), it = _archiveEditItem; if (!root || !it) return;
        const card = root.querySelector('.summary-overview-card');
        if (card && !card.querySelector('.ap-dt-g')) {
            const cols = card.querySelectorAll('.summary-overview-val'), vol = getWorkoutVolume(it);
            const s = (l, v, c) => `<div><p class="ap-f">${l}</p><span class="ap-v" style="color:var(--ap-${c})">${v}</span></div>`;
            const st = cols[3] ? cols[3].textContent.trim() : '';
            const cells = [s('זמן', `${Math.round(it.duration || 0)} <small>דק׳</small>`, 'yellow')];
            if (!isCardioEntry(it)) cells.push(s('נפח', vol >= 1000 ? `${ltr((vol / 1000).toFixed(1))} <small>טון</small>` : `${ltr(Math.round(vol))} <small>ק״ג</small>`, 'lime'), s('סטים', ltr(getWorkoutTotalSets(it) || 0), 'purple'));
            if (st && st !== '—') cells.push(s('מצב תזונתי', esc(STATE[st] || st), 'pink'));
            card.innerHTML = `<div class="ap-dt-img"></div><div class="ap-dt-g">${cells.join('')}</div>`;
            card.firstChild.style.backgroundImage = `url("${getWorkoutThumbUrl(it.type)}")`;
        }
        root.querySelectorAll('.summary-ex-vol').forEach(e => { const h = volHeb(e.textContent); if (h) e.innerHTML = h.replace(/<\/?small>/g, ''); });
        // סט רגיל → "משקל × חזרות" ומתחתיו RIR. סט עם הערה, דרופ או בעריכה נשאר כשורה מלאה
        root.querySelectorAll('.summary-set-row:not(.archive-edit-set) .summary-set-details').forEach(e => {
            const m = e.textContent.trim().match(/^([\d.]+)kg x (\d+) \(RIR ([^)]+)\)$/);
            if (!m) return;
            e.parentElement.classList.add('ap-st');
            e.innerHTML = `<b>${ltr(`${m[1]} × ${m[2]}`)}</b><small>RIR ${esc(m[3])}</small>`;
        });
        rounds(root); metrics(); syncHead('ui-archive-detail');
    }

    // ── אנליטיקה ──
    // הבורר מסמן את הערך השמור. בלי זה "4" נשאר מסומן גם כשהגרף מציג 6
    const picked = (id, fn, v) => document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('active', new RegExp(`${fn}\\('?${v}'?,`).test(b.getAttribute('onclick') || '')));
    const WORDS = { 'E1RM נוכחי': 'הערכת 1RM', 'E1RM': 'הערכת 1RM', 'שיפוע / שבוע': 'שינוי בשבוע', 'טווח סבירות (CI)': 'טווח סבירות', 'איכות מגמה (R²)': 'איכות המגמה', 'רווח': 'תוספת' };
    function micro() {
        const p = getAnalyticsPrefs(), box = $('analytics-micro'), ex = txt('micro-ex-display');
        picked('micro-pts-chips', 'setMicroPoints', p.microPoints); picked('micro-axis-chips', 'setMicroAxis', p.microAxis || 'e1rm');
        box.querySelectorAll('.inline-unit').forEach(e => { e.textContent = { kg: 'ק״ג', t: 'טון' }[e.textContent.trim()] || e.textContent; });
        box.querySelectorAll('.plateau-stat-lbl, .pr-pred-hero-lbl, .pr-pred-meta > span, .pr-e1rm-lbl').forEach(e => { e.textContent = WORDS[e.textContent.trim()] || e.textContent; });
        box.querySelectorAll('.plateau-stat-val, .pr-pred-meta strong').forEach(e => { if (!e.children.length) e.innerHTML = bidi(e.textContent.replace(/kg/g, 'ק״ג')); });
        box.querySelectorAll('.pr-pred-hero-val').forEach(e => { const n = e.firstChild; if (n && n.nodeType === 3) { const w = document.createElement('bdi'); w.dir = 'ltr'; w.textContent = n.data; n.replaceWith(w); } });
        // שם התרגיל כבר כתוב בבורר שמעל
        const a = $('plateau-sub'), b = $('pr-pred-sub');
        if (a) a.textContent = a.textContent.replace(ex + ' · ', '');
        if (b && b.textContent === ex) b.textContent = '';
    }
    function analytics() {
        const p = getAnalyticsPrefs();
        picked('vol-chips', 'setVolRange', p.volumeRange); picked('cons-chips', 'setConsRange', p.consistencyRange);
        document.querySelectorAll('#hero-metrics-grid .bento-lbl').forEach((e, i) => { e.textContent = ['נפח, טון', 'שעות', 'אימונים', 'שיא, טון'][i] || e.textContent; });
        document.querySelectorAll('#hero-metrics-grid .inline-unit').forEach(e => { if (['טון', 'שעות'].includes(e.textContent.trim())) e.remove(); });
        document.querySelectorAll('#hero-metrics-grid .bento-val').forEach(e => { const v = Number(e.textContent); if (!e.children.length && v >= 1000) e.textContent = num(Math.round(v)); });
    }
    const sub = (id, t) => { const e = document.querySelector(`#${id}`), p = e && e.closest('.card-header').querySelector('p'); if (p) p.textContent = t; };
    // עד 8 עמודות: ערך ותאריך לכל אחת. מעל זה הכול נכנס לרוחב הכרטיס, עם תאריך לכל עמודה שנייה
    function volBars() {
        const el = $('vol-bar-chart'), cols = el ? [...el.querySelectorAll('.bar-col-wrap')] : [], n = cols.length; if (!n) return;
        el.classList.toggle('many', n > 8);
        cols.forEach((c, i) => {
            const [v, d] = ['.bar-lbl-top', '.bar-lbl-btm'].map(s => c.querySelector(s));
            if (n > 12) v.textContent = Math.round(Number(v.textContent)) || 0;
            if (n > 8 && i % 2) d.style.visibility = 'hidden';
            if (n > 8 && !i) d.style.alignSelf = 'flex-start';
        });
        const u = $('vol-chart-unit'), m = $('ap-vol-n'); if (u) tidy(u); if (m) m.textContent = `, ${n} אימונים אחרונים`;
    }
    // שריר שומר על צבעו: אותם צבעים בדונאט ובמפת החום, ורווח דק בין הפלחים
    function donut() {
        const rows = document.querySelectorAll('#donut-legend-el .legend-row'), arcs = [...document.querySelectorAll('#donut-svg-el circle')].slice(1);
        rows.forEach((r, i) => {
            const c = HEATMAP_MUSCLE_COLORS[r.querySelector('.legend-left span').textContent.trim()] || HEATMAP_MUSCLE_COLORS._mixed, v = r.lastElementChild;
            r.querySelector('.legend-dot').style.background = c;
            v.textContent = parseInt(v.textContent, 10);
            if (!arcs[i]) return;
            const [on, off] = arcs[i].getAttribute('stroke-dasharray').split(' ').map(Number), g = rows.length > 1 ? 2 : 0;
            arcs[i].setAttribute('stroke', c); arcs[i].setAttribute('stroke-linecap', 'butt');
            arcs[i].setAttribute('stroke-dasharray', `${Math.max(on - g, .5)} ${off + g}`);
        });
    }
    function types() {
        const own = getAnalyticsPrefs().workoutAliasColors || {};
        document.querySelectorAll('#workout-type-chart .hbar-row').forEach(r => {
            const f = r.querySelector('.hbar-fill'), v = f.textContent.trim(), h = r.querySelector('.hbar-name-row'), b = document.createElement('b');
            f.style.background = own[r.querySelector('.hbar-label').textContent.trim()] || 'var(--ap-lime)';
            b.textContent = /t$/.test(v) ? parseFloat(v).toFixed(1) : (parseFloat(v) / 1000).toFixed(1);
            h.appendChild(b);
        });
    }
    function heat(archive, weeks) {
        const t = $('heatmap-grid'); if (!t) return;
        const h = t.querySelector('.hm-total-head'); if (h) h.textContent = 'טון';
        t.querySelectorAll('.hm-total-val').forEach(e => { const s = e.textContent.trim(); if (/t$/.test(s)) e.textContent = s.slice(0, -1); else if (Number(s)) e.textContent = (s / 1000).toFixed(1); });
        t.querySelectorAll('.hm-trend').forEach(e => { if (e.classList.contains('flat')) e.remove(); else e.textContent = (e.classList.contains('up') ? '+' : '−') + e.textContent.match(/\d+%/)[0]; });
        sub('heatmap-range-chips', `צבע לפי שריר, ${weeks} שבועות`);
        const f = $('heatmap-footer'), v = f && f.querySelector('.hm-foot-val');
        if (v) { f.querySelector('.hm-foot-lbl').innerHTML = `ממוצע שבועי<small>${esc(f.querySelector('.hm-foot-sub').textContent)}</small>`; v.innerHTML = volHeb(v.textContent) || v.innerHTML; }
    }
    function consTrack() {
        const el = $('cons-track'), days = el ? [...el.querySelectorAll('.cons-day')] : [], n = days.length, L = $('cons-legend'); if (!n) return;
        el.classList.toggle('many', n > 8);
        if (n > 8) days.forEach((d, i) => { if (i % 2) d.style.visibility = 'hidden'; });
        if (L) L.innerHTML = [...L.children].map((s, i) => {
            const t = s.textContent.trim().replace(/^≤(\d+)/, 'עד $1').replace(/^(\d+)–\1 /, '$1 ').replace(/^(\d+)\+ ימים/, '$1 ימים ומעלה');
            return `<span style="--c:var(--ap-${['green', 'orange', 'red'][i]})"><i></i><span>${bidi(t)}</span></span>`;
        }).join('');
    }

    // ── תוכניות ומאגר ──
    const plans = (id, sel = '.ed-m, .ed-sub, .ed-glbl, .km-seg-btn, .ed-clh span') => () => subText($(id), sel);
    function exSheet() {
        const b = $('ed-ex-body'); if (!b) return;
        subText(b, '.ed-m, .ed-glbl, .ed-hist span, .fv-chip, .ed-der-calc span');
        b.querySelectorAll('.ed-hist span').forEach(e => { const n = e.firstChild; if (n.nodeType === 3) { const w = document.createElement('bdi'); w.dir = 'ltr'; n.replaceWith(w); w.appendChild(n); } });
    }

    // ── המאמן ──
    const PHASE = { CUT: 'חיטוב', MAINTENANCE: 'שמירה', SURPLUS: 'מסה' };
    function coachCtx() {
        const b = $('ai-workout-ctx'), n = b && b.querySelector('.ctx-nutri'); if (!n) return;
        const m = n.textContent.match(/(CUT|MAINTENANCE|SURPLUS)(?: \(day (\d+)\))?/);
        if (m) n.textContent = `מצב תזונתי: ${PHASE[m[1]]}${m[2] ? `, יום ${m[2]}` : ''}`;
        tidy(b, 'strong');
    }

    // ── הגדרות ──
    // תוויות באנגלית → עברית, ויעדי המאקרו כשורה לכל אחד. אלה אותם שדות, עם אותה שמירה.
    function settings() {
        const L = { 'Nutritional State': 'מצב תזונתי', 'AI Coach': 'המאמן', 'TM — תרגילי Main ונגזרים': 'TM לתרגילי Main ונגזרים', 'GEMINI API KEY': 'מפתח Gemini', 'MODELS': 'מודלים', 'USDA FoodData Central API KEY': 'מפתח USDA FoodData Central' };
        document.querySelectorAll('#ui-settings .settings-group-label, #ui-settings .stg-ai-label').forEach(e => { e.textContent = L[e.textContent.trim()] || e.textContent; });
        document.querySelectorAll('#nutri-toggle .nutri-pill').forEach(b => { b.textContent = PHASE[b.dataset.state.toUpperCase()] || b.textContent; });
        const hint = document.querySelector('.stg-nutri-bento > .stg-nutri-hint'); if (hint) hint.textContent = 'משפיע על ההמלצות של המאמן';
        const unit = document.querySelector('.nutri-target-unit'); if (unit) unit.textContent = 'קק״ל';
        const old = [...document.querySelectorAll('.nutri-macro-targets')].map(e => e.parentElement);
        [['p', 'חלבון'], ['c', 'פחמימה'], ['f', 'שומן'], ['fb', 'סיבים']].forEach(([k, l]) => {
            const i = $('macro-target-' + k); if (!i || !old[0]) return;
            const r = document.createElement('label'); r.className = 'nutri-target-row';
            r.innerHTML = `<span class="nutri-target-lbl">${l}</span><span class="nutri-target-input"><span class="nutri-target-unit">ג׳</span></span>`;
            i.placeholder = '—'; r.lastChild.prepend(i); old[0].before(r);
        });
        old.forEach(e => e.remove());
        document.querySelectorAll('.stg-cloud-btn').forEach(b => { b.textContent += ' הכול'; });
        after('_renderMainTMSettings', () => document.querySelectorAll('.main-tm-input').forEach(i => { i.placeholder = 'ללא'; }));
    }

    // ── גיליונות: אותן שורות ואותן פעולות, בכתיב של שאר המסכים ──
    const unitsHeb = s => s.replace(/(\d)(t|kg)(?![a-z])/g, (_, n, u) => n + (u === 't' ? ' טון' : ' ק״ג'));
    function dayDrawer() {
        const c = $('sheet-content'), rows = c ? [...c.querySelectorAll('.mini-workout-item')] : []; if (!rows.length) return;
        const box = document.createElement('div'); box.className = 'ap-list';
        c.querySelectorAll(':scope > p').forEach(p => p.remove());      // "נמצאו N אימונים": הרשימה עצמה מתחתיו
        rows.forEach(r => {
            const t = r.querySelector('.font-semi'), m = t.textContent.match(/^(שקילה|תזונה) — (.+)$/);
            let s = r.querySelector('.text-xs');
            if (!s) { s = document.createElement('div'); s.className = 'text-xs color-dim'; t.after(s); }
            if (m) {
                t.textContent = m[1];
                const sub = s.textContent.replace(/^P (\S+) • C (\S+) • F (\S+)$/, 'חלבון $1, פחמימה $2, שומן $3');
                s.textContent = m[2].replace(/^(\d+) kcal$/, (_, n) => num(n) + ' קק״ל') + (sub ? ', ' + sub : '');
            }
            tidy(s); box.appendChild(r);
        });
        c.appendChild(box);
    }
    function aliasSheet() {
        const b = $('alias-sheet-body'); if (!b) return;
        b.querySelectorAll(':scope > .sheet-content, :scope > div[style*="uppercase"], .alias-eg-members').forEach(e => tidy(e));
        b.querySelectorAll('.alias-meta, .alias-confirm-name + div').forEach(e => { tidy(e); e.textContent = unitsHeb(e.textContent); });
    }
    function targetRows() {
        document.querySelectorAll('#th-list .th-row').forEach(r => {
            const v = r.querySelector('.th-row-vals');
            v.textContent = v.textContent.replace(/ח (\d+) פ (\d+) ש (\d+)/, 'חלבון $1, פחמימה $2, שומן $3'); tidy(v);
            r.querySelectorAll('.th-row-btn').forEach(b => { b.textContent = b.classList.contains('th-row-btn--del') ? 'מחק' : 'ערוך'; });
        });
        tidy(document.querySelector('#th-list .sub-text'));
    }
    // ── מצב בחירה בארכיון: הכפתור בכותרת נכנס ויוצא, והפעולות אומרות מה הן מעתיקות ──
    function selecting() {
        const bar = document.querySelector('#archive-sub-workouts > .archive-action-pills'); if (!bar) return;
        const b = bar.querySelectorAll('.archive-pill-btn'); b[0].textContent = 'העתק טווח'; b[2].textContent = 'העתק הכול';
        bar.querySelector('.archive-coach-toggle span').textContent = 'כלול סיכומי מאמן';
        const count = () => { const n = selectedArchiveIds.size; b[1].textContent = n === 1 ? 'העתק אימון אחד' : n ? `העתק ${n} אימונים` : 'העתק נבחרים'; };
        count(); after('updateCopySelectedBtn', count);
        ['enterArchiveSelectMode', '_exitArchiveSelectMode'].forEach(f => after(f, () => syncHead()));
    }
    function clusterList() {
        document.querySelectorAll('#extra-cluster-list .menu-card').forEach(c => {
            const s = c.querySelector('span'); tidy(c);
            ['h3', 'p'].forEach(t => c.querySelector(t).removeAttribute('style'));
            s.textContent = s.textContent.replace(/^1 סבבים/, 'סבב אחד').replace(/(^|\D)1 תרגילים$/, '$1תרגיל אחד');
        });
    }
    function nutriLog() {
        document.querySelectorAll('#nutri-log-list .nutri-log-row').forEach(r => {
            const s = r.querySelector('.nutri-log-state'), m = r.querySelector('.nutri-log-meta');
            s.textContent = PHASE[s.textContent.toUpperCase()] || s.textContent;
            m.textContent = m.textContent.replace(/^(\d{4}-\d\d-\d\d)/, (_, d) => 'מ-' + _blListDate(d)).replace(/(^|\D)1 ימים/, '$1יום אחד').replace(/ · /g, ', ');
        });
    }
    function importPreview() {
        const s = $('bl-import-summary'), m = $('bl-import-mapping'), p = $('bl-import-preview'), t = m.querySelector('.bl-map-title');
        s.textContent = s.textContent.replace(/^זוהו 1 שקילות/, 'זוהתה שקילה אחת').replace(' · ', ', ');
        if (t) t.textContent = 'מצב תזונתי לכל שלב בקובץ';
        m.querySelectorAll('option').forEach(o => { o.textContent = PHASE[o.textContent.toUpperCase()] || 'בלי שיוך'; });
        p.querySelectorAll('.bl-prev-row:not(.bl-prev-head) > span:first-child').forEach(d => { d.textContent = _blListDate(d.textContent); });
        const h = p.querySelectorAll('.bl-prev-head > span')[1], x = p.querySelector('.bl-prev-more'), n = x && +x.textContent.replace(/\D/g, '');
        if (h) h.textContent = 'ק״ג';
        if (x) x.textContent = n === 1 ? 'ועוד שקילה אחת' : `ועוד ${n} שקילות`;
    }
    function dialogs() {
        const nd = $('nutri-date-modal'), h = document.querySelector('#ui-ask-extra h2');
        const fb = document.querySelector('#firebase-config-modal .fb-field label'), im = document.querySelector('#bl-import-modal h3');
        if (fb) fb.textContent = 'קוד החיבור'; if (im) im.textContent = 'ייבוא שקילות';
        if (nd) { nd.querySelector('h3').textContent = 'המצב התזונתי לאורך זמן'; const p = nd.querySelector('.sub-text'); p.textContent = p.textContent.replace('ה-AI Coach', 'המאמן'); }
        if (h) h.textContent = 'להוסיף תרגילים נוספים?';
        document.querySelectorAll('#ui-ask-extra button').forEach(b => { b.textContent = b.textContent.replace(/^(כן|לא), /, ''); });
        ['freestyle-search', 'swap-search'].forEach(id => { const i = $(id); if (i) i.placeholder = 'חיפוש תרגיל'; });
        $('edit-note').placeholder = 'הערה';
        document.querySelectorAll('#edit-set-modal label').forEach(l => { if (l.textContent.trim() === 'Reps') l.textContent = 'חזרות'; });
        after('renderExtraClusterList', clusterList); after('_renderNutritionLog', nutriLog);
        after('openExerciseSubs', () => {
            $('ex-subs-title').textContent = 'תחליפים';
            $('ex-subs-hint').innerHTML = `יוצעו במקום ${ltr(esc(_subsEditName))} במסך ההחלפה`;
        });
        after('_renderImportPreview', importPreview);
        after('_showMfpConflictDialog', () => document.querySelectorAll('#mfp-conflict-list .mfp-conf-row').forEach(r => {
            const d = r.querySelector('.mfp-conf-date'), v = r.querySelector('.mfp-conf-vals');
            const m = v.textContent.match(/^קיים: (\d+) kcal \((.*)\) ← חדש: (\d+) kcal$/);
            d.textContent = _blListDate(d.textContent);
            if (m) v.textContent = `קיים ${num(m[1])} (${m[2]}), חדש ${num(m[3])} קק״ל`;
        }));
        after('openTdeeWindowInfo', () => { const b = $('tdee-info-body'); tidy(b); if (b) b.innerHTML = b.innerHTML.replace(/ק״ג\/שבוע/g, 'ק״ג בשבוע'); });
    }
    function sheets() {
        selecting(); dialogs();
        ['weight-io-sheet', 'nutri-io-sheet', 'advanced-io-sheet', 'target-history-sheet', 'analytics-settings-sheet', 'coach-prompts-sheet', 'memory-box-sheet',
            'ai-persona-sheet', 'range-copy-sheet', 'unified-export-modal', 'watch-adopt-modal'].forEach(id => tidy($(id), 'textarea, code, pre'));
        document.querySelectorAll('#ui-settings .ai-security-note, #ui-settings .stg-toggle-hint, #ui-settings .nutri-target-hint, #muscle-chips, .bl-entry-hero').forEach(e => tidy(e));
        after('syncLiveModeToggle', () => { const h = $('live-mode-hint'); if (h) h.textContent = h.textContent.replace('אימון fullscreen — טיימר ענק, החלקה', 'אימון מלא, עם טיימר גדול והחלקה').replace(' — ', ', '); });
        after('renderHrZoneSettings', () => tidy($('hrz-body')));
        after('_renderConfCues', () => tidy(document.querySelector('.conf-cue-empty')));
        document.querySelectorAll('.bl-custom-sep').forEach(e => { e.textContent = 'עד'; });
        document.querySelectorAll('#analytics-settings-sheet .input-label').forEach(e => { const n = e.lastChild; n.data = n.data.replace(', עד', ' עד').replace('ימים, עקביות', 'ימים לעקביות'); });
        document.querySelectorAll('#pref-units option').forEach(o => { o.textContent = { kg: 'ק״ג', lbs: 'ליברות' }[o.value] || o.textContent; });
        const pc = $('th-c'); if (pc) pc.previousElementSibling.textContent = 'פחמימה';
        const ex = document.querySelectorAll('#nutri-io-sheet .nutri-io-group-label')[1]; if (ex) ex.textContent = 'ייצוא לפי טווח';
        after('openDayDrawer', dayDrawer);
        ['_renderAliasStep1', '_renderAliasStep2', '_renderAliasStep3'].forEach(f => after(f, aliasSheet));
        after('_renderTargetHistoryList', targetRows);
        after('openSleepManual', () => tidy($('slm-sub')));
        after('openRangeExportSheet', () => tidy($('rex-sub')));
        after('_renderMemoryBoxSheet', () => tidy($('mb-meter')));
    }

    function restStage() {
        settings(); sheets();
        after('_updateAIContextBanner', coachCtx);
        after('_renderAIChatHistory', () => tidy(document.querySelector('.ai-empty-state')));
        after('renderManagerList', () => { document.querySelectorAll('#manager-list .km-seg-btn').forEach(b => { b.textContent = b.textContent.replace(' · ', ' '); }); plans('manager-list')(); });
        after('renderEditorList', plans('editor-list'));
        after('_edRenderHero', () => { plans('ui-workout-editor')(); syncHead(); });
        after('edToggleReorder', () => syncHead());
        after('renderSelectorList', () => { plans('selector-list')(); syncHead(); });
        after('renderExerciseDatabase', plans('db-list'));
        after('updateSubsCountLabels', plans('ex-config-modal'));
        after('_edRenderExSheet', exSheet);
        after('_edRenderClSheet', plans('ed-cl-body'));
        after('setArchiveTab', () => syncHead('ui-archive'));
        after('_renderBodyList', weightRows); after('_renderNutritionList', nutriRows);
        after('renderArchiveList', archiveList);
        after('renderCalendar', calendar);
        after('openArchiveDetail', detail); after('exitArchiveEditMode', detail);
        after('renderHeroMetricsGrid', analytics); after('loadMicroData', micro); after('selectMicroPoint', micro);
        after('renderVolumeBarChart', volBars); after('renderDonutChart', donut); after('renderWorkoutTypeChart', types);
        after('renderVolumeHeatmap', heat); after('renderConsistencyTrack', consTrack);
        after('_onHeatmapCellClick', () => {
            const t = $('heatmap-tooltip'), m = t && t.querySelector('.hm-tip-main'); if (!m) return;
            const p = [...m.children].filter(e => !e.classList.contains('hm-tip-dot')).map(e => e.textContent);
            m.innerHTML = `<strong>${ltr(esc(p[0]))}</strong><span>${bidi(p.slice(1).join(', '))}</span>`; tidy(t);
        });
        after('showWTToast', () => tidy($('wt-toast')));
        const vu = $('vol-chart-unit'); if (vu) { const s = document.createElement('span'); s.id = 'ap-vol-n'; vu.parentElement.replaceChildren(vu, s); }
        const note = (id, t) => { const h = document.querySelector(`#${id}`).closest('.card-header').querySelector('.card-title'), d = document.createElement('div'), p = document.createElement('p'); p.textContent = t; h.before(d); d.append(h, p); };
        note('cons-chips', 'ימים בין אימון לאימון'); note('muscle-chips', 'לפי מספר סטים');
        const wt = $('workout-type-chart'); if (wt) { const h = wt.parentElement.querySelector('.card-title'), d = document.createElement('div'), p = document.createElement('p'); p.textContent = 'נפח ממוצע לאימון, בטון'; h.before(d); d.append(h, p); }
        const cw = document.querySelector('#calendar-view .calendar-wrapper');
        if (cw) {
            const bx = document.createElement('div'); bx.className = 'ap-calbox';
            cw.prepend(bx);
            [...cw.querySelectorAll(':scope > .calendar-header, :scope > .calendar-grid'), $('cal-legend')].forEach(e => bx.appendChild(e));
        }
        const ax = document.querySelectorAll('#micro-axis-chips button');
        ['1RM', 'מרבי', 'נפח'].forEach((t, i) => { if (ax[i]) ax[i].textContent = t; });
        const ct = document.querySelector('.ai-coach-title'); if (ct) ct.textContent = 'המאמן';
        const sb = $('ai-send-btn'); if (sb) sb.textContent = 'שלח';
        if ($('db-sub')) new MutationObserver(() => { if (_activeScreenId() === 'ui-exercise-db') syncHead('ui-exercise-db'); }).observe($('db-sub'), { childList: true });
        const hint = $('design-hint'); if (hint) hint.textContent = 'בעיצוב החדש הצבעים קבועים. ערכות הצבע חוזרות עם העיצוב הקיים.';
    }

    function init() {
        if (!isAppleDesign()) return;
        buildShell();
        buildHome();
        after('_applyScreenChrome', id => {
            const prev = document.documentElement.getAttribute('data-screen');
            syncHead(id); if (id === 'ui-week') renderHome();
            toSpot(id, prev);
        });
        after('renderHomeTodayCards', renderHome);
        after('renderHeroCard', heroStats);
        after('renderWorkoutMenu', picker);
        workoutStage(); healthStage(); foodStage(); restStage();
        (api.stages || []).forEach(fn => { try { fn(); } catch (e) { console.error('design-apple: stage', e); } });
        syncHead();
    }

    const api = { edHead(id) { const b = document.querySelector('#' + id + ' .ed-head .ed-link'); if (b) b.click(); },
        select() { archiveSelectMode ? _exitArchiveSelectMode() : enterArchiveSelectMode(); haptic('light'); },
        init, $, esc, ltr, num, ring, rings3, after, syncHead, chev, C, thumb, MONTHS, DAYS, stages: [],
        week(w) { homeWeek = w === 'deload' ? 'deload' : Number(w); homeRings(); homeNext(); haptic('light'); },
        pick() { selectWeek(homeWeek); },
        start() {
            if (_minBlocked()) return;
            const p = nextPlan(homeWeek); if (!p.key) return;
            selectWeek(homeWeek);      // אותו מסלול בדיוק: שבוע ← בחירת אימון ← האימון
            selectWorkout(p.key);
        },
        openWorkout(ts) {
            const i = StorageManager.getArchive().findIndex(a => a && a.timestamp === ts);
            if (i < 0) return;
            switchMainTab('archive');
            openArchiveDetail(i);
        }
    };
    return api;
})();

AP.init();
