/**
 * GYMPRO ELITE - WORKOUT CORE LOGIC
 * (הגרסה הנוכחית: ראה version.json)
 * שדרוגים: החלפת תרגיל חופשית, חזרה מבחר אימון, פידבק סיום, כפתור רענון, תיקוני חוב.
 */

// ─── CLOUD TOAST ──────────────────────────────────────────────────────────

let _cloudToastTimer = null;
// state: 'pending' לפעולה שרצה כרגע; אחרת נגזר מ-success.
// האייקון נגזר מהמצב ולא נכתב לתוך המחרוזת — כך אין תווים גרפיים בהודעות.
const _TOAST_ICON = { pending: 'hourglass_top', success: 'check_circle', error: 'warning' };
function showCloudToast(msg, success, state) {
    const t = document.getElementById('cloud-toast');
    if (!t) return;
    if (_cloudToastTimer) clearTimeout(_cloudToastTimer);
    const kind = state || (success ? 'success' : 'error');
    t.innerHTML = '';
    const ico = document.createElement('span');
    ico.className = 'material-symbols-outlined toast-ico';
    ico.textContent = _TOAST_ICON[kind] || _TOAST_ICON.success;
    const txt = document.createElement('span');
    txt.textContent = msg;
    t.append(ico, txt);
    t.className = 'cloud-toast ' + kind;
    // force reflow להתחלת אנימציה מחדש אם נקרא שוב
    void t.offsetWidth;
    t.classList.add('show');
    // 'pending' נשאר עד שהתוצאה מחליפה אותו — אחרת בפעולה של 10–90 שניות
    // ההודעה נעלמת באמצע ונראה שכלום לא קורה. 120ש' = תקרת ביטחון (JSONP עד 90ש').
    _cloudToastTimer = setTimeout(() => {
        t.classList.remove('show');
        _cloudToastTimer = null;
    }, kind === 'pending' ? 120000 : 3000);
}

// הסתרת טוסט "בתהליך" שנשאר תלוי — כשהתוצאה הגיעה כ-showAlert, או בסוף runBusy
// כשהפעולה יצאה בשקט (למשל "אין מה לשלוח"). טוסט תוצאה אינו נוגע.
function hideCloudToastIfPending() {
    const t = document.getElementById('cloud-toast');
    if (!t || !t.classList.contains('pending')) return;
    if (_cloudToastTimer) { clearTimeout(_cloudToastTimer); _cloudToastTimer = null; }
    t.classList.remove('show');
}

// RUN-BUSY-START
/* runBusy — עטיפה אחידה לכל כפתור שמפעיל פעולה ארוכה (רשת/גשר/AI).
 * בלי פידבק מיידי לחיצה נראית כמו no-op, והמשתמש לוחץ שוב (שליחה כפולה,
 * העלאות מקבילות). כאן: נעילה לפי פעולה — לחיצה חוזרת בזמן ריצה מתעלמת, גם
 * מכפתור אחר שמפעיל אותה פעולה — השבתת הכפתור, החלפת הטקסט ל-busyLabel,
 * ושחזור מלא גם בכשל. fn צריכה להחזיר Promise כדי שהנעילה תחזיק עד הסוף.
 * btn=null מתאים לפעולה שנפתחת מ-sheet שנסגר — נעילה בלבד. */
const _busyActions = new Set();
function runBusy(btn, busyLabel, fn, ...args) {
    const key = fn.name || busyLabel;
    if (_busyActions.has(key)) return Promise.resolve();
    _busyActions.add(key);
    const label = btn ? (btn.querySelector('.stg-row-title') || btn) : null;
    const prevText = label ? label.textContent : '';
    if (btn) {
        btn.disabled = true;
        btn.classList.add('is-busy');
        btn.setAttribute('aria-busy', 'true');
        if (label && busyLabel) label.textContent = busyLabel;
    }
    let p;
    try { p = Promise.resolve(fn(...args)); } catch (e) { p = Promise.reject(e); }
    return p.catch(e => { console.error('GymPro: busy action failed', key, e); })
        .then(() => {
            _busyActions.delete(key);
            if (btn) {
                btn.disabled = false;
                btn.classList.remove('is-busy');
                btn.removeAttribute('aria-busy');
                if (label && busyLabel) label.textContent = prevText;
            }
            if (typeof hideCloudToastIfPending === 'function') hideCloudToastIfPending();
        });
}
// RUN-BUSY-END

// באנר התראה מתמשך כשהגיבוי האחרון לענן נכשל (#3) — מוצג ב-load, לא קשור ללוגיקת ההעתקה.
// v17.15: מכסה את כל ארבעת מסלולי הסנכרון + אזהרת גודל מקדימה (התקרבות ל-1MB/doc).
async function maybeShowCloudSyncBanner() {
    if (typeof FirebaseManager === 'undefined' || !FirebaseManager.isConfigured()) return;
    if (FirebaseManager._isSyncHeld()) { _showSyncHeldBanner(); return; }
    // v19.7.3: ניסיון חוזר *לפני* ההצגה — באנר מוצג רק אם הכשל שרד גם עכשיו.
    // קודם הוא הופיע על סמך כשל ישן (לפעמים מלפני ימים) שכבר לא רלוונטי.
    if (typeof FirebaseManager.pendingSyncStores === 'function' && FirebaseManager.pendingSyncStores().length) {
        _lastCloudRetryAt = Date.now();   // מונע סבב כפול אם המשתמש יוצא וחוזר מיד
        try { await FirebaseManager.retryFailedSyncs(); } catch (e) {}
    }
    const sync = FirebaseManager.getSyncStatus();
    if (!sync) return;
    const labels = { archive: 'ארכיון אימונים', config: 'נתונים ותזונה', raw: 'קובץ MFP', ai: 'שיחות AI' };
    const failed = Object.keys(labels).filter(s => sync[s + 'Ok'] === false);
    // כל ארבעת המסלולים — לא רק שני המסמכים הבודדים. הארכיון הוא המטען הגדול
    // ביותר (הוא נשלח **כולו** בכל שמירה) ודווקא הוא לא נמדד עד v19.11.1.
    const warned = Object.keys(labels).filter(s => sync[s + 'Warn']);
    if (!failed.length && !warned.length) return;
    const banner = document.getElementById('cloud-sync-banner');
    if (!banner) return;
    const txt = banner.querySelector('.csb-text');
    if (txt) {
        if (failed.length) {
            const why = failed.some(s => sync[s + 'Err'] === 'size') ? ' (מסמך גדול מדי)'
                      : failed.some(s => sync[s + 'Err'] === 'data') ? ' (מבנה נתונים שהענן דוחה)'
                      : failed.every(s => sync[s + 'Err'] === 'timeout') ? ' (הענן לא אישר בזמן — ממתין בתור)'
                      : sync[failed[0] + 'ErrMsg'] ? ' (' + sync[failed[0] + 'ErrMsg'] + ')' : '';
            txt.textContent = 'הגיבוי לענן נכשל: ' + failed.map(s => labels[s]).join(', ') + why +
                              _syncFailSince(sync, failed) + '. הנתונים נשמרו במכשיר אך לא בענן.';
        } else {
            // שם המסמך — בלעדיו אי אפשר לדעת מה לפנות. הפירוט המלא בהגדרות.
            const head = FirebaseManager.describeSizeWarn(false) ||
                `מסמך הגיבוי ב-${Math.round(Math.max(...warned.map(s => sync[s + 'Warn'])) / 1048576 * 100)}% ממגבלת Firestore`;
            txt.textContent = `${head} — הגיבוי ימשיך לעבוד. פירוט מה תופס מקום: הגדרות ← סנכרון ענן.`;
        }
    }
    banner.classList.add('show');
}

// הסנכרון מושהה (שחזור שלא הושלם) — אותו באנר, אבל הפעולה הנכונה היא שחזור ולא גיבוי
function _showSyncHeldBanner() {
    const banner = document.getElementById('cloud-sync-banner');
    if (!banner) return;
    banner.querySelector('.csb-text').textContent = FirebaseManager.SYNC_HELD_TEXT;
    const btn = banner.querySelector('.csb-action');
    btn.textContent = 'שחזר';
    btn.onclick = () => runBusy(btn, 'משחזר…', restoreAllFromCloud);
    banner.classList.add('show');
}

// דיווח כשל שמירה לענן מנקודות סנכרון-רקע — כשל לעולם לא שקט (v17.15).
// דילוג מכוון (Firebase לא מוגדר / sync לא חמוש) איננו כשל ולכן לא מדווח.
// v19.22.2: timeout אינו כשל סופי — הכתיבה ממתינה בתור של ה-SDK ובדרך כלל נסגרת לבד.
// לכן לא מתריעים מיד: מחדשים את החיבור לענן, מנסים שוב אחרי 30ש', ומתריעים רק
// אם הכשל שרד. כשל מכל סוג אחר (גודל/מבנה/הזדהות) מוצג מיד, כמו קודם.
const CLOUD_TIMEOUT_RECHECK_MS = 30000;
const _cloudTimeoutRecheck = {};
function notifyCloudSaveFailure(ok, store, label) {
    if (ok || typeof FirebaseManager === 'undefined') return;
    if (!FirebaseManager.isConfigured() || !FirebaseManager._isSyncArmed()) return;
    if (FirebaseManager.getSyncStatus()[store + 'Err'] === 'timeout') {
        if (_cloudTimeoutRecheck[store]) return;   // בדיקה חוזרת כבר מתוזמנת למסלול
        _cloudTimeoutRecheck[store] = setTimeout(() => {
            delete _cloudTimeoutRecheck[store];
            const st = FirebaseManager.getSyncStatus();
            if (st[store + 'Ok'] !== false) return;   // נסגר בינתיים (שמירה אחרת הצליחה)
            FirebaseManager.refreshNetwork()
                .then(() => FirebaseManager[FirebaseManager._SYNC_FNS[store]]())
                .then(ok2 => {
                    if (ok2) { if (typeof updateFirebaseStatus === 'function') updateFirebaseStatus(); return; }
                    showCloudToast('' + label + ' נכשל — ' + FirebaseManager.describeSyncFailure(store), false);
                })
                .catch(() => {});
        }, CLOUD_TIMEOUT_RECHECK_MS);
        return;
    }
    showCloudToast('' + label + ' נכשל — ' + FirebaseManager.describeSyncFailure(store), false);
}

// _syncFailSince — "(מאז 16.08)" לפי הכשל הוותיק ביותר. שקט כשהכשל מהיום —
// כשל של דקה וכשל של שבוע אינם אותו דבר, וזה מה שקובע כמה דחוף לטפל.
function _syncFailSince(sync, failed) {
    const times = failed.map(s => sync[s + 'FailAt']).filter(Boolean);
    if (!times.length) return '';
    const d = new Date(Math.min(...times));
    if (Date.now() - d.getTime() < 20 * 3600 * 1000) return '';
    return ' (מאז ' + d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' }) + ')';
}

// _retryCloudSyncSilently — דחיפה חוזרת של מסלולים שנכשלו, בלי שום UI.
// נקרא בחזרת הרשת ובחזרה לפרונט. רק סגירה מלאה משנה משהו על המסך.
// v19.7.4: throttle של 2 דק'. כל סבב מסרלל מחדש את הארכיון והקונפיג המלאים
// (JSON.stringify על ה-thread הראשי) ומעלה אותם — וכשמסלול נכשל דרך קבע, כל חזרה
// לפרונט הפכה את האפליקציה לאיטית לכמה שניות. כשל שנמשך ייסגר בסבב הבא, לא במיידי.
let _lastCloudRetryAt = 0;
const CLOUD_RETRY_THROTTLE_MS = 120000;
function _retryCloudSyncSilently() {
    if (typeof FirebaseManager === 'undefined' || !FirebaseManager.isConfigured()) return;
    if (typeof FirebaseManager.pendingSyncStores !== 'function') return;
    if (!FirebaseManager.pendingSyncStores().length) return;
    if (Date.now() - _lastCloudRetryAt < CLOUD_RETRY_THROTTLE_MS) return;
    _lastCloudRetryAt = Date.now();
    FirebaseManager.retryFailedSyncs().then(left => {
        if (left !== 0) return;
        dismissCloudSyncBanner();
        if (typeof updateFirebaseStatus === 'function') updateFirebaseStatus();
    }).catch(() => {});
}

// שמירת config לענן עמידה לקר-סטארט: נקודות שיורות שניות אחרי עליית האפליקציה
// (משיכת Health) רצות לפני שה-SDK/auth/רשת מוכנים, וכשל שם הוא כמעט תמיד זמני.
// ניסיון חוזר אחד אחרי 20ש' לפני שמדווחים כשל — בדיוק כמו משיכת ה-Health עצמה.
function _saveConfigToCloudResilient(label) {
    FirebaseManager.saveConfigToCloud()
        .then(ok => {
            if (ok) return;
            setTimeout(() => {
                FirebaseManager.saveConfigToCloud()
                    .then(ok2 => notifyCloudSaveFailure(ok2, 'config', label))
                    .catch(() => {});
            }, 20000);
        })
        .catch(() => {});
}

// maybeShowStorageBanner — האחסון במכשיר כמעט מלא. מוצג לפני באנר הענן: כשהמקום נגמר, אימון חדש
// לא נשמר. מחזיר true כשהוצג; בסגירה מגיע תורו של באנר הענן.
function maybeShowStorageBanner() {
    const banner = document.getElementById('storage-banner');
    if (!banner || !StorageManager.isStorageLow()) return false;
    banner.classList.add('show');
    return true;
}
function dismissStorageBanner() {
    const banner = document.getElementById('storage-banner');
    if (banner) banner.classList.remove('show');
    maybeShowCloudSyncBanner();
}
function showStorageDetails() {
    const top = StorageManager.storageShares().filter(x => x.pct >= 3).slice(0, 5).map(x => `${x.label} ${x.pct}%`);
    showAlert(`מה תופס את האחסון של האפליקציה:\n${top.join('\n')}\n\n${StorageManager.FREE_SPACE_HOW}` + (BigStore.lastErr ? `\n\nההעברה לאחסון הגדול נכשלה: ${BigStore.lastErr}` : ''));
}

function dismissCloudSyncBanner() {
    const banner = document.getElementById('cloud-sync-banner');
    if (banner) banner.classList.remove('show');
}

// ─── HTML ESCAPING ─────────────────────────────────────────────────────────
// escapeHtml — לכל הזרקת טקסט-משתמש (שמות אימון/תרגיל, הערות) ל-innerHTML.
// escapeJsAttr — לשם שמוטמע כ-string literal בתוך onclick inline (גרשיים ולוכסנים).
function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function escapeJsAttr(s) {
    return escapeHtml(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

// ─── CUSTOM MODAL SYSTEM ───────────────────────────────────────────────────

// השמה ל-onclick (ולא addEventListener) — קריאה חופפת בזמן שהמודאל פתוח מחליפה
// את ה-handler במקום לערום אותו; לחיצת OK אחת לא תריץ callbacks ישנים שנערמו.
function showAlert(msg, onOk) {
    hideCloudToastIfPending();   // התוצאה הגיעה — טוסט "בתהליך" מאחורי המודאל כבר לא נכון
    const modal = document.getElementById('custom-alert-modal');
    document.getElementById('custom-alert-msg').textContent = msg;
    modal.style.display = 'flex';
    const okBtn = document.getElementById('custom-alert-ok');
    okBtn.onclick = () => {
        modal.style.display = 'none';
        okBtn.onclick = null;
        if (typeof onOk === 'function') onOk();
    };
}

function showConfirm(msg, onOk, onCancel) {
    const modal = document.getElementById('custom-confirm-modal');
    document.getElementById('custom-confirm-msg').textContent = msg;
    modal.style.display = 'flex';
    const okBtn = document.getElementById('custom-confirm-ok');
    const cancelBtn = document.getElementById('custom-confirm-cancel');

    const cleanup = () => {
        modal.style.display = 'none';
        okBtn.onclick = null;
        cancelBtn.onclick = null;
    };
    okBtn.onclick = () => { cleanup(); if (typeof onOk === 'function') onOk(); };
    cancelBtn.onclick = () => { cleanup(); if (typeof onCancel === 'function') onCancel(); };
}

// ─── HELPER: Substitute groups ─────────────────────────────────────────────

// defaultSubstitutes — התחליפים המובנים מ-data.js. מאחדים את *כל* הקבוצות שמכילות
// את התרגיל ולא רק הראשונה — תרגיל יכול להשתייך ליותר מקבוצה אחת
// (Machine Press, Weighted Pull Ups), ו-find היה חותך לו את החצי השני.
function defaultSubstitutes(exName) {
    const out = [];
    substituteGroups.forEach(g => {
        if (!g.includes(exName)) return;
        g.forEach(n => { if (n !== exName && !out.includes(n)) out.push(n); });
    });
    return out;
}

// getSubstitutes — הרשימה האפקטיבית. הגדרה ידנית (ex.subs) גוברת תמיד, כולל מערך
// ריק (= המשתמש ביטל את כל התחליפים במכוון). בהיעדרה — ברירות המחדל מ-data.js.
function getSubstitutes(exName) {
    const ex = (typeof state !== 'undefined' && state.exercises)
        ? state.exercises.find(e => e.name === exName) : null;
    if (ex && Array.isArray(ex.subs)) return ex.subs.filter(n => n !== exName);
    return defaultSubstitutes(exName);
}

// SESSIONPLAN-START — בלוק טהור, נבדק ב-test/session-plan.test.js (אל תסיר את הסמנים)
// תוכנית האימון כפי שהיא מתבצעת עכשיו: סדר והחלפות חלים על הסשן בלבד, ו-state.workouts
// נשאר התוכנית השמורה. planOrder = { sig, idx:[אינדקסים בתוכנית] }, planSlots = { [אינדקס בתוכנית]:
// { of, names } }. אינדקסים ולא עותקים — כדי ששחזור סשן ועריכת יעדים לא ייצרו תוכנית שנייה.
// sig/of: אם התוכנית נערכה באמצע אימון, סדר או החלפה שלא מתאימים לה כבר מתעלמים.
const MAIN_SUB_SETS = 3;
function _itemSig(item) {
    if (!item) return '';
    return item.type === 'cluster' ? '[' + (item.exercises || []).map(e => e.name).join('+') + ']' : (item.name || item.type || '');
}
// מחליף: מנוחה וטווח חזרות עוברים, משקל יעד/RIR/אחוזים לא. מחליף של Main הוא תרגיל רגיל.
function _substituteItem(item, name) {
    const out = { name };
    ['restTime', 'repMin', 'repMax', 'targetReps', 'dropSet', 'dropPct'].forEach(k => { if (item && item[k] !== undefined) out[k] = item[k]; });
    out.sets = item && item.isMain ? MAIN_SUB_SETS : (item ? item.sets : undefined);
    return out;
}
function _sessionOrder(plan, order) {
    const n = plan.length;
    const ok = order && Array.isArray(order.idx) && order.idx.length === n && order.sig === plan.map(_itemSig).join('|');
    return ok ? order.idx.slice() : plan.map((_, i) => i);
}
function _sessionPlanOf(plan, order, slots) {
    plan = Array.isArray(plan) ? plan : [];
    return _sessionOrder(plan, order).map(i => {
        const item = plan[i], sl = slots && slots[i];
        if (!sl || sl.of !== _itemSig(item)) return item;
        if (item.type === 'cluster') {
            return Object.assign({}, item, { exercises: sl.names.map(n => (item.exercises || []).find(e => e.name === n) || { name: n }) });
        }
        return sl.names[0] === item.name ? item : _substituteItem(item, sl.names[0]);
    });
}
// SESSIONPLAN-END

function _rawPlan() { return (state.workouts && state.type && state.workouts[state.type]) || []; }
function _sessionPlan() { return _sessionPlanOf(_rawPlan(), state.planOrder, state.planSlots); }
function _resetSessionPlan() { state.planOrder = null; state.planSlots = {}; }

// רישום מה בוצע בפועל במשבצת הנוכחית. שם המקור = ביטול ההחלפה.
function _setPlanSlot(names) {
    const plan = _rawPlan();
    const i = _sessionOrder(plan, state.planOrder)[state.exIdx];
    if (i === undefined) return;
    if (!state.planSlots) state.planSlots = {};
    state.planSlots[i] = { of: _itemSig(plan[i]), names };
}

function _swapSessionOrder(a, b) {
    const plan = _rawPlan();
    const idx = _sessionOrder(plan, state.planOrder);
    if (state.planSlots) delete state.planSlots[idx[a]];   // התרגיל שנדחה חוזר לשמו המקורי
    [idx[a], idx[b]] = [idx[b], idx[a]];
    state.planOrder = { sig: plan.map(_itemSig).join('|'), idx };
}

// פריט התוכנית שחל על התרגיל exName במשבצת הנוכחית. null = לא בזרימת התוכנית.
function _planItemFor(exName) {
    if (state.isFreestyle || state.isExtraPhase || state.isInterruption) return null;
    const item = state.clusterMode
        ? (state.activeCluster && state.activeCluster.exercises[state.clusterIdx])
        : _sessionPlan()[state.exIdx];
    if (!item || item.type === 'cluster' || item.type === 'cardio') return null;
    return item.name === exName ? item : _substituteItem(item, exName);
}

// ─── UTILITY ───────────────────────────────────────────────────────────────

function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

// ── Exercise Card Helpers (Kinetic Precision) ──

/** ראשי תיבות משם תרגיל: "Bench Press (Main)" → "BP" */
function getExInitials(name) {
    const clean = name.replace(/\(.*?\)/g, '').trim();
    const words = clean.split(/\s+/).filter(w => w.length > 0);
    if (words.length === 1) return words[0].substring(0, 2).toUpperCase();
    return words.map(w => w[0].toUpperCase()).join('').substring(0, 2);
}

/** שם שריר ראשי בעברית לתצוגת badge */
function getMuscleBadge(muscles) {
    if (!muscles || muscles.length === 0) return '';
    if (muscles.includes('biceps')) return 'יד קדמית';
    if (muscles.includes('triceps')) return 'יד אחורית';
    const hebrew = muscles.filter(m => /[\u0590-\u05FF]/.test(m));
    return hebrew[0] || muscles[0];
}

/** בונה HTML פנימי של כרטיס תרגיל (ללא ה-wrapper החיצוני) */
function buildExCardInner(name, muscles) {
    const initials = getExInitials(name);
    const badge = getMuscleBadge(muscles);
    const tagHTML = badge ? `<span class="ex-card-tag">${badge}</span>` : '';
    return `
        <div class="ex-card-body">
            <div class="ex-card-icon"><span class="ex-card-initials">${escapeHtml(initials)}</span></div>
            <div class="ex-card-info">
                <div class="ex-card-name">${escapeHtml(name)}</div>
                ${tagHTML}
            </div>
        </div>
        <div class="ex-card-chevron"></div>`;
}

// ─── GLOBAL STATE ──────────────────────────────────────────────────────────

let state = {
    week: 1, type: '', rm: 100, rmUsed: {}, exIdx: 0, setIdx: 0,
    log: [], currentEx: null, currentExName: '',
    historyStack: ['ui-week'],
    timerInterval: null, seconds: 0, startTime: null,
    isFreestyle: false, isExtraPhase: false, isInterruption: false,
    currentMuscle: '',
    completedExInSession: [],
    workoutStartTime: null, workoutDurationMins: 0, sessionElapsedSecs: 0,
    lastLoggedSet: null,
    lastWorkoutDetails: {},
    archiveView: 'list',
    archiveSubTab: 'workouts',
    calendarOffset: 0,
    editingIndex: -1,
    freestyleFilter: 'all',
    exercises: [],
    workouts: {},
    workoutMeta: {},

    // Cluster State
    clusterMode: false,
    activeCluster: null,
    clusterIdx: 0,
    clusterRound: 1,
    lastClusterRest: 0,

    // Drop Set State (v18.7) — נשמר אוטומטית ב-saveSessionState (מסרלז את כל state)
    dropArmed: false,   // הדרופ מסומן לסט הנוכחי (מהתוכנית או מהפיל/טוגל)
    dropMode: false,    // כרגע מתעדים דרופ — הפיקרים מציגים ערכי דרופ
    dropDone: false,    // דרופ נרשם והמסך מציג "המשך / + דרופ נוסף"
    dropLevel: 0,       // 1..DROP_MAX

    // הערות ותגיות תרגיל (v19.9) — נשמרים אוטומטית ב-saveSessionState
    cardio: null,       // אימון אירובי פעיל (v19.13) — ראה מקטע CARDIO
    exNotes: {},        // { [exName]: 'הערה שתקפה לכל הסטים בתרגיל' }
    setCues: {},        // { [cueLabel]: bool } — מצב התגיות של הסט הנוכחי בלבד
    // סדר והחלפות של האימון הנוכחי בלבד — ראה SESSIONPLAN
    planOrder: null,
    planSlots: {},
    cuesKey: ''         // מזהה הסט שאליו setCues שייך — מונע איפוס ברינדור חוזר
};

let managerState = {
    originalName: '',
    currentName: '',
    exercises: [],
    selectorFilter: 'all',
    dbFilter: 'all',
    activeClusterRef: null,
    editingTimerEx: null
};

// ─── NAVIGATION CONSTANTS ──────────────────────────────────────────────────
// מקור אמת יחיד — משמש גם ב-navigate() וגם ב-restoreSession()
const WORKOUT_SCREENS = ['ui-workout-type', 'ui-confirm', 'ui-main', 'ui-1rm', 'ui-cluster-rest', 'ui-variation', 'ui-swap-list', 'ui-ask-extra', 'ui-extra-cluster', 'ui-summary', 'ui-cardio-setup', 'ui-cardio'];
// ui-summary — האימון כבר נשמר לארכיון ברגע שהמסך נפתח; "חזור" ממנו החזיר
// ל-ui-ask-extra, ולחיצה נוספת על "סיום" יצרה רשומת ארכיון כפולה.
// ui-ask-extra — האימון הושלם וטרם נשמר; אין מסך קודם הגיוני, ו"חזור" הוביל
// למסך ביניים של תרגיל שכבר בוצע ומשם לנטישת אימון שלם.
// ui-cardio — אימון אירובי פעיל; "חזור" ממנו היה נטישה שקטה של אימון שרץ.
const NO_BACK_SCREENS = ['ui-week', 'ui-analytics', 'ui-archive', 'ui-bodylog', 'ui-summary', 'ui-ask-extra', 'ui-cardio'];

let audioContext;
let wakeLock = null;
// צלילים כבויים כברירת מחדל — מתנגנים רק אם המשתמש הדליק ידנית את כפתור הצלילים
let soundEnabled = false;

// ─── Wake Lock (v17.12) ─────────────────────────────────────────────────────
// המערכת משחררת את ה-lock אוטומטית במעבר לרקע; בלי מאזין release המשתנה נשאר
// מצביע לאובייקט משוחרר וה-guard חוסם רכישה חוזרת. שחרור ביציאה חוסך סוללה.
async function _acquireWakeLock() {
    if (window.GPNative && GPNative.isNative) { GPNative.keepAwake(true); return; }
    try {
        if (!('wakeLock' in navigator) || wakeLock) return;
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) {}
}
function _releaseWakeLock() {
    if (window.GPNative && GPNative.isNative) { GPNative.keepAwake(false); return; }
    try { if (wakeLock) { wakeLock.release(); } } catch (e) {}
    wakeLock = null;
}
// רכישה מחדש בחזרה מהרקע — רק כשיש סיבה פעילה (Live פעיל או צלילים דולקים)
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (document.body.classList.contains('live-mode-active') || soundEnabled) _acquireWakeLock();
});

// ─── SESSION TIMER ─────────────────────────────────────────────────────────

let _sessionTimerInterval = null;
let _sessionTimerStart = null;   // timestamp של תחילת ה-interval הנוכחי
let _sessionTimerOffset = 0;     // שניות שעברו לפני ה-interval הנוכחי

// ─── AI COACH STATE ────────────────────────────────────────────────────────
let aiChatHistory     = [];    // זיכרון session — מוזרק ל-API (10 אחרונות)
let isAILoading       = false; // מניעת double-submit
let aiFullArchiveMode = false; // מצב ארכיון מלא
let aiAnswerMode      = 'auto'; // אורך תשובה: 'auto' | 'short' | 'deep'
// תצוגת ניקוי שורדת reload — דרך StorageManager.getAIDisplayCutoff()

function startSessionTimer(restoreElapsed) {
    stopSessionTimer();
    // restoreElapsed = שניות שעברו בפועל (משוחזר מ-state)
    _sessionTimerOffset = restoreElapsed || 0;
    _sessionTimerStart = Date.now();
    _updateSessionTimerDisplay();
    // interval ב-500ms לדיוק — כמו טיימר המנוחה
    _sessionTimerInterval = setInterval(_updateSessionTimerDisplay, 500);
}

function stopSessionTimer() {
    if (_sessionTimerInterval) { clearInterval(_sessionTimerInterval); _sessionTimerInterval = null; }
    _sessionTimerStart = null;
}

function _updateSessionTimerDisplay() {
    const el = document.getElementById('session-timer-text');
    if (!el) return;
    // חישוב בזמן אמת מ-Date.now() — ממשיך לספור נכון גם ברקע
    const elapsed = _sessionTimerStart
        ? _sessionTimerOffset + Math.floor((Date.now() - _sessionTimerStart) / 1000)
        : _sessionTimerOffset;
    // שמירת הזמן שעבר ב-state — לשחזור מדויק אחרי הפסקה
    state.sessionElapsedSecs = elapsed;
    const m = Math.floor(elapsed / 60);
    const s = elapsed % 60;
    el.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    // טבעת ה-Live — עמוד "זמן אימון" (פס הטיימר מוסתר מתחת לשכבת ה-Live)
    if (typeof updateLiveRing === 'function') updateLiveRing(elapsed);
}

// ─── שמירת session כשהאפליקציה עוברת לרקע ──────────────────────────────────
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.workoutStartTime) {
        StorageManager.saveSessionState();
    }
});

// ─── INITIALIZATION ────────────────────────────────────────────────────────

onAppReady(() => {
    StorageManager.initDB();
    _checkNewDay();   // רושם את היום — ההחלפה הבאה תזוהה מולו
    // התוכניות/התרגילים לא נקראו — לא נדרסו. טעינה מחדש פותרת לרוב כשל קריאה רגעי.
    if (StorageManager._dbSuspect) {
        setTimeout(() => showConfirm(StorageManager.dbSuspectReason() +
            '\n\nטעינה מחדש פותרת לרוב כשל קריאה רגעי. אם זה חוזר — שחזר את התוכניות מהגיבוי השבועי במייל (הגדרות ← חיבורים ← ייצוא/ייבוא מתקדם ← ייבוא תבנית).\n\nלטעון מחדש עכשיו?',
            () => window.location.reload()), 400);
    }
    // הגנת סנכרון: מזיינים העלאות לענן רק אם המכשיר כבר מכיל דאטה (מקור-אמת).
    // מצב ריק (אחרי התקנה מחדש) נשאר חסום עד שחזור — מונע דריסת הגיבוי בענן.
    let syncState = null;   // הבדיקה מול הענן; באנר הסנכרון ממתין לה
    if (BigStore.lost.length) {
        // נתונים שכבר היו כאן נעלמו מהמכשיר — אסור שהחסר יידחף לענן
        const cloud = FirebaseManager.isConfigured();
        if (cloud) FirebaseManager._holdSync();
        const names = BigStore.lost.map(k => StorageManager.STORAGE_LABELS[k] || k).join(', ');
        BigStore.forgetLost();
        setTimeout(() => showAlert(`הנתונים האלה לא נמצאו במכשיר: ${names}.\n\n` + (cloud
            ? 'הסנכרון הושהה כדי לא לפגוע בגיבוי. לשחזור: הגדרות ← חיבורים ← שחזר.'
            : 'אם יש לך קובץ גיבוי מלא, אפשר לשחזר ממנו בהגדרות ← חיבורים.')), 400);
    }
    try { if (typeof FirebaseManager !== 'undefined') syncState = FirebaseManager.armSyncOnBoot(); } catch (e) {}
    // החלת ערכת הצבעים השמורה (גיבוי לסקריפט ה-head) + סנכרון השבבים
    if (typeof initColorTheme === 'function') initColorTheme();
    // שחזור העדפת הצלילים (ברירת מחדל: כבוי) + סנכרון אייקון הכפתור
    // מעבר חד-פעמי: עד v19.13.12 אימון סבבים באירובי הדליק את המתג הזה ושמר אותו,
    // כך שהערך השמור לא משקף בחירה של המשתמש — מאפסים לכבוי פעם אחת.
    if (StorageManager.getData('gympro_sound_split_v1') !== true) {
        StorageManager.saveData(StorageManager.KEY_SOUND, false);
        StorageManager.saveData('gympro_sound_split_v1', true);
    }
    soundEnabled = StorageManager.getData(StorageManager.KEY_SOUND) === true;
    const _soundTgl = document.getElementById('sound-toggle');
    if (_soundTgl) _soundTgl.checked = soundEnabled;
    const _cSoundTgl = document.getElementById('cardio-sound-settings-toggle');
    if (_cSoundTgl) _cSoundTgl.checked = _cardioSoundOn();
    if (typeof renderWorkoutMenu === 'function') renderWorkoutMenu();
    // קריאה לפני checkRecovery — היא מבחינה לפיה בין רענון לא-רצוני להפעלה טרייה
    _bootUIState = readUIState();
    checkRecovery();
    // גשר השעון — adopt-on-open + האזנה, ו-adopt חוזר על חזרה-לפוקוס (R6/R7).
    try {
        if (WatchBridge.enabled()) WatchBridge.activate();
    } catch (e) {}
    if (typeof renderHeroCard === 'function') renderHeroCard();
    renderUserAvatar();
    // ג4: נקודת תזכורת על כפתור המאמן אם הפרופיל דורש בדיקה (מעבר פאזה / ≥21 יום)
    if (typeof _refreshProfileReviewBadge === 'function') _refreshProfileReviewBadge();
    // מציג את הסקשן לפי ההעדפה (כרטיסי "היום" / גרף PR) ומרנדר את הפעיל
    if (typeof applyHomeSectionPref === 'function') applyHomeSectionPref();
    // השהיה קצרה: הבאנר מציג מסקנה *אחרי* ניסיון חוזר, והרשת בקר-סטארט
    // (במיוחד סלולר) לא תמיד זמינה בשנייה הראשונה — הצגה מיידית ייצרה אזעקת שווא.
    setTimeout(async () => { await syncState; await BigStore.flush(); if (!maybeShowStorageBanner()) maybeShowCloudSyncBanner(); }, 3000);
    // רענון לא-רצוני בלי אימון פעיל — חזרה לטאב שבו המשתמש עמד, בלי לקפוץ הביתה
    if (_bootUIState && !_bootRestoredSession) restoreUIState(_bootUIState);
    // מעקב אחר מיקום הגלילה (throttle של שנייה) — כדי שהחזרה תהיה לאותה נקודה
    const _scrollArea = document.querySelector('.content-area');
    if (_scrollArea) {
        let _scrollSaveTimer = null;
        _scrollArea.addEventListener('scroll', () => {
            if (_scrollSaveTimer) return;
            _scrollSaveTimer = setTimeout(() => { _scrollSaveTimer = null; saveUIState(); }, 1000);
        }, { passive: true });
    }
    fetch('./version.json')
        .then(r => r.json())
        .then(d => {
            window._gymproVersion = d.version || '';
            const el = document.getElementById('app-version-label');
            if (el && d.version) el.textContent = 'GymPro Elite v' + d.version;
            const sv = document.getElementById('settings-version-inline');
            if (sv && d.version) sv.textContent = 'v' + d.version;
        })
        .catch(() => {});
    // טעינת thumbnails ברקע כדי שיהיו מוכנים כשהמשתמש עובר למסך הבחירה
    if (typeof WORKOUT_THUMB_IMAGES !== 'undefined') {
        setTimeout(() => {
            WORKOUT_THUMB_IMAGES.forEach(url => {
                const img = new Image();
                img.src = url;
            });
        }, 500);
    }
    // Sprint 2: gestures
    try { _initSwipeBackGesture(); } catch (e) {}
    try { _initTabSwipeGesture(); }  catch (e) {}
    try { _initAllSheetsDrag(); }   catch (e) {}
    // סנכרון שינה+תזונה מ-Health: בכניסה לאפליקציה + כל שעה עגולה כשהיא פתוחה.
    // משיכה שקטה עם throttle פנימי (15 דק') — לא חוסמת את הטעינה.
    // ניסיון חוזר אחד אחרי 20ש' אם הראשון נפל (Apps Script cold start / רשת סלולרית):
    // מי שנכנס ומתחיל אימון מיד — כל האימון והסיכום ירוצו על הדאטה שנמשכה כאן.
    setTimeout(async () => {
        const ok = await syncHealthNutrition(false);
        if (ok === false) setTimeout(() => syncHealthNutrition(false, true), 20000);
        // אימון מהשעות האחרונות שעדיין ממתין לנתוני שעון — מעקב מתחיל מעצמו,
        // בלי קשר למסך שעליו המשתמש נמצא.
        try { startWatchAutoPull(); } catch (e) {}
    }, 2500);
    _scheduleHealthHourlySync();
    // חישוב מחדש של אזורי דופק לאימונים שחושבו במודל ישן — מקומי, פעם אחת
    setTimeout(() => { try { migrateWatchZones(); } catch (e) {} }, 1500);
    // ויטלים שנשמרו כ-0 (לפני v19.17.4) → שדה חסר. אידמפוטנטי, כותב רק כשיש מה לנקות
    setTimeout(() => { try { StorageManager.cleanZeroVitals(); } catch (e) {} }, 1600);
    // שם תרגיל ששונה רק ברישיות/רווחים — איחוד הארכיון לשם שבמאגר (אידמפוטנטי, לא בזמן אימון)
    setTimeout(() => { try { canonicalizeExerciseNames(); } catch (e) { console.warn('canonicalizeExerciseNames failed', e); } }, 1700);
    // גיבוי שבועי לאימייל — בדיקה שקטה בפתיחה (שולח רק אם עברו ≥7 ימים)
    setTimeout(() => StorageManager.maybeSendWeeklyBackup(false), 4000);
    // ווידג'ט אייפון — דחיפת snapshot שקטה בפתיחה (throttle 10 דק')
    setTimeout(() => StorageManager.maybePushWidgetSnapshot(false), 5000);
    // רשת ביטחון לגיבוי החיבורים: תופסת שינוי שנעשה בלי לעבור בנקודת שמירה
    // מוכרת (ייבוא חיבורים, שחזור, מפתח שיתווסף בעתיד) — ושליחה שנכשלה קודם.
    setTimeout(() => _afterConnectionChange(), 6000);
});

// חזרה לאפליקציה מהרקע (PWA ב-iOS נשאר בזיכרון) = "כניסה" — משיכת Health שקטה.
// force=true: כל העלאה לפרונט מושכת מחדש, גם אם האפליקציה לא נסגרה (עוקף throttle).
// חידוש ערוץ Firestore בחזרה מהרקע — רק אחרי היעדרות אמיתית (ערוץ שמת בהקפאה);
// מעבר קצר לא מצדיק פתיחת ערוץ מחדש. ראה FirebaseManager.refreshNetwork.
const FS_REFRESH_AFTER_HIDDEN_MS = 20000;
let _appHiddenAt = 0;
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        _checkNewDay();
        if (_appHiddenAt && Date.now() - _appHiddenAt > FS_REFRESH_AFTER_HIDDEN_MS &&
            typeof FirebaseManager !== 'undefined' && typeof FirebaseManager.refreshNetwork === 'function') {
            FirebaseManager.refreshNetwork();
        }
        _appHiddenAt = 0;
        syncHealthNutrition(false, true); _refreshSettingsIfOpen(); _retryCloudSyncSilently();
        // ירייה בודדת בחזרה לפרונט הייתה הבאג: אקספורט ידני ב-HAE נבנה ונשלח
        // שניות אחרי שהמשתמש כבר חזר לאפליקציה, והמשיכה היחידה הקדימה אותו.
        // startWatchAutoPull מאפס את קצב המעקב → בדיקה נוספת תוך שניות.
        try { startWatchAutoPull(); } catch (e) {}
    }
    // ביציאה מהאפליקציה — דחיפת snapshot טרי לווידג'ט (beacon, שורד סגירת דף)
    if (document.visibilityState === 'hidden') {
        _appHiddenAt = Date.now();
        StorageManager.pushWidgetSnapshotBeacon();
        _afterConnectionChange();   // שינוי חיבורים שנעשה בסשן — לא יוצאים בלי גיבוי
        _flushAIHistoryOnExit();    // שיחה פתוחה לא יוצאת מהמכשיר בלי גיבוי
    }
});

// _checkNewDay — היום התחלף כשהאפליקציה פתוחה (לילה ברקע, או חצות מול המסך), ומה שמוצג כ"היום" הוא
// כבר אתמול. נקרא בחזרה לפרונט ובתחילת כל שעה; הקריאה הראשונה רק רושמת את היום.
let _shownDay = '';
function _checkNewDay() {
    const prev = _shownDay, today = _blTodayStr();
    if (prev === today) return;
    _shownDay = today;
    if (!prev) return;
    const on = id => { const el = document.getElementById(id); return !!el && el.classList.contains('active'); };
    try { fdOnNewDay(prev); } catch (e) { console.warn('GymPro: new day — diary', e); }
    try { renderHomeTodayCards(); if (on('ui-week')) renderHeroCard(); } catch (e) { console.warn('GymPro: new day — home', e); }
    try { if (on('ui-bodylog')) _refreshActiveView(); } catch (e) { console.warn('GymPro: new day — composition', e); }
}

// _flushAIHistoryOnExit — מסלול ה-AI נדחף עד v19.7.5 **רק** ב-closeAICoach(), ולכן
// שיחה שהמודל שלה לא נסגר בכפתור (יציאה מהאפליקציה, רענון, iOS שמשחרר את ה-PWA)
// נשארה על המכשיר בלבד עד הגיבוי הידני הבא. כאן זו רשת שנייה: ביציאה לרקע, אם
// PendingAt של 'ai' פתוח — דוחפים. Firestore עם persistence מתעד את הכתיבה מקומית
// גם אם הדף נהרג לפני שהיא הושלמה, והרשת השלישית (retryFailedSyncs בעלייה) סוגרת
// את מה שלא הספיק.
function _flushAIHistoryOnExit() {
    try {
        if (typeof FirebaseManager === 'undefined' || !FirebaseManager.isConfigured()) return;
        const s = FirebaseManager.getSyncStatus();
        if (!(s.aiPendingAt > 0)) return;
        FirebaseManager.saveAIHistoryToCloud().catch(() => {});   // שקט — אין UI ביציאה
    } catch (e) { /* הגנתי */ }
}
// חזרת רשת אחרי ניתוק — הזדמנות ראשונה לסגור סנכרון שנפל. ה-PWA לא רץ ברקע,
// אז זה מכסה את המקרה של אפליקציה פתוחה שהרשת חזרה אליה.
window.addEventListener('online', () => _retryCloudSyncSilently());

// iOS PWA: שחזור מ-bfcache לא תמיד יורה visibilitychange — pageshow מכסה את המקרה
window.addEventListener('pageshow', (e) => {
    _checkNewDay();
    if (e.persisted) { syncHealthNutrition(false, true); try { startWatchAutoPull(); } catch (_) {} }
    _refreshSettingsIfOpen();   // חזרה מהורדת קובץ — השדות נבנו מחדש ריקים
});

// אכלוס מחדש של שדות הגשרים בחזרה לפרונט, רק כשמסך ההגדרות פתוח (זול ולא מפריע).
function _refreshSettingsIfOpen() {
    const st = document.getElementById('ui-settings');
    if (st && st.classList.contains('active') && typeof refreshAllBridgeStatus === 'function') {
        refreshAllBridgeStatus();
    }
}

// ─── שחזור מסך אחרי רענון לא-רצוני ─────────────────────────────────────────
// ב-iOS, סיבוב מסך תחת לחץ זיכרון גורם ל-WebKit להרוג את תהליך הרינדור ולטעון
// את הדף מחדש מה-cache. sessionStorage שורד רענון באותה לשונית אך נמחק כשהאפליקציה
// נסגרת ונפתחת מחדש — ולכן עצם קיומו ב-boot הוא הסימן המדויק ל"רענון לא-רצוני",
// להבדיל מהפעלה טרייה. אין כאן דאטה של המשתמש, רק "באיזה מסך היית".
const UI_STATE_KEY = 'gympro_ui';
const UI_STATE_TTL = 30 * 60 * 1000;   // state ישן מזה — התעלם ופתח במסך הבית
// מסכי שורש בלבד. מסכי flow (עורך, סלקטור, אימון) משוחזרים דרך restoreSession.
const UI_ROOT_TABS = {
    'ui-week': 'workout', 'ui-analytics': 'analytics',
    'ui-archive': 'archive', 'ui-bodylog': 'bodylog'
};
let _bootUIState        = null;    // ה-state שנקרא ב-boot (null = הפעלה טרייה)
let _bootRestoredSession = false;  // האם שוחזר אימון פעיל — אז אין שחזור טאב
let _silentBoot         = false;   // מדכא haptic בזמן שחזור אוטומטי

function saveUIState() {
    try {
        const screen = state.historyStack[state.historyStack.length - 1];
        if (!screen) return;
        const area = document.querySelector('.content-area');
        sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({
            screen:  screen,
            blTab:   (typeof _blTab === 'string') ? _blTab : null,
            scrollY: area ? area.scrollTop : 0,
            ts:      Date.now()
        }));
    } catch (e) { /* מצב פרטי / מכסת אחסון — שחזור המסך אינו קריטי */ }
}

function readUIState() {
    try {
        const raw = sessionStorage.getItem(UI_STATE_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (!s || !s.ts || (Date.now() - s.ts) > UI_STATE_TTL) return null;
        return s;
    } catch (e) { return null; }
}

function restoreUIState(s) {
    const tab = UI_ROOT_TABS[s.screen];
    if (!tab) return;   // הגדרות / מסך פנימי — נשארים במסך הבית
    _silentBoot = true;
    try {
        if (tab !== 'workout' && typeof switchMainTab === 'function') switchMainTab(tab);
        if (tab === 'bodylog' && s.blTab && typeof setBodyTab === 'function' && s.blTab !== _blTab) {
            setBodyTab(s.blTab);
        }
        const area = document.querySelector('.content-area');
        if (area && s.scrollY > 0) {
            // rAF כפול — אחרי שהרינדור של הטאב סיים לקבוע את גובה התוכן
            requestAnimationFrame(() => requestAnimationFrame(() => { area.scrollTop = s.scrollY; }));
        }
    } catch (e) { /* כשל שחזור — נשארים במסך הבית, בלי לשבור את הטעינה */ }
    _silentBoot = false;
}

// רשת ביטחון: כשהתהליך נהרג, visibilitychange לא תמיד יורה. pagehide/freeze
// מכסים את הפער כדי שהסט האחרון שתועד ומיקום המסך ישרדו את הרענון.
function _persistOnTeardown() {
    try { if (state.workoutStartTime) StorageManager.saveSessionState(); } catch (e) {}
    saveUIState();
}
window.addEventListener('pagehide', _persistOnTeardown);
document.addEventListener('freeze', _persistOnTeardown);

function checkRecovery() {
    if (!StorageManager.hasActiveSession()) return;
    // הצג modal רק אם האימון התחיל בפועל (יש workoutStartTime)
    // עריכה בעורך גם שומרת session אבל אין workoutStartTime
    const saved = StorageManager.getSessionState();
    if (saved && saved.state && saved.state.workoutStartTime) {
        // רענון לא-רצוני (סיבוב מסך שהרג את הדף) — חוזרים לאימון בשקט.
        // המודל שמור להפעלה טרייה, שבה השאלה "להמשיך?" באמת רלוונטית.
        if (_bootUIState) {
            _bootRestoredSession = true;
            _silentBoot = true;
            try { restoreSession(); } finally { _silentBoot = false; }
            return;
        }
        document.getElementById('recovery-modal').style.display = 'flex';
    } else {
        // session של עורך בלבד — נקה אוטומטית
        StorageManager.clearSessionState();
    }
}

function restoreSession() {
    const session = StorageManager.getSessionState();
    if (session && session.state) {
        state = session.state;
        if (session.managerState) managerState = session.managerState;
        // אימון שמוזער לפני הקריסה/הסגירה — חוזרים לאימון עצמו, לא לטאב שבו היה המשתמש
        if (state.minimized) _minUnstash(state);

        document.getElementById('recovery-modal').style.display = 'none';

        let lastScreen = state.historyStack[state.historyStack.length - 1];
        if (['ui-muscle-select', 'ui-ask-arms', 'ui-arm-selection'].includes(lastScreen)) {
            if (lastScreen === 'ui-muscle-select') {
                state.historyStack.pop();
                state.historyStack.push('ui-variation');
                lastScreen = 'ui-variation';
            } else {
                state.historyStack.pop();
                state.historyStack.push('ui-ask-extra');
                lastScreen = 'ui-ask-extra';
            }
        }

        _applyScreenChrome(lastScreen);

        // שחזור טיימר מהזמן שנשמר — לא כולל זמן הפסקה
        if (state.workoutStartTime) startSessionTimer(state.sessionElapsedSecs || 0);

        // רינדור תוכן המסך — אותו helper שמשמש את "חזור", כדי ששני המסלולים
        // לא יתפצלו שוב (openEditorUI כאן בכוונה: שחזור טרי, לא חזרה מעריכה)
        _refreshScreen(lastScreen);
        if (lastScreen === 'ui-workout-editor' && typeof openEditorUI === 'function') openEditorUI();
        if (lastScreen === 'ui-exercise-selector') {
            const _sel = document.getElementById('selector-search');
            if (_sel) _sel.value = "";
        }

        // שחזור טיימר המנוחה — ייחודי לשחזור סשן, לא חלק מרינדור המסך
        if (lastScreen === 'ui-main' && state.startTime && state.seconds > 0) {
            const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
            // דרופ פתוח — היעד הוא זמן החלפת המשקל, לא מנוחת התרגיל
            const target = state.dropMode ? DROP_REST_TARGET
                         : (state.currentEx && state.currentEx.restTime ? state.currentEx.restTime : 90);
            document.getElementById('timer-area').style.visibility = 'visible';
            if (elapsed < target) {
                resetAndStartTimer(target);
            } else {
                document.getElementById('rest-timer').innerText = "00:00";
                document.getElementById('timer-progress').style.strokeDashoffset = 0;
                state.seconds = target;
            }
        }

        // אירובי — הפאזות שחלפו בזמן שהדף לא רץ מושלמות קדימה, ואז הטיימר
        // נדלק מחדש. בלי זה האימון ממשיך מפאזה מיושנת ולא מצלצל בזמן.
        if (lastScreen === 'ui-cardio' && state.cardio && state.cardio.phase !== 'done') {
            if (typeof _cardioRecover === 'function') _cardioRecover();
            if (typeof renderCardioLive === 'function') renderCardioLive();
            if (typeof _cardioStartTimer === 'function') _cardioStartTimer();
        }

        // Sprint 4: הפעלת Live overlay אחרי restore (משכפל את לוגיקת navigate()).
        // בלי זה, חזרה לאימון מנקודת הפסקה לא תפתח את מסך הטיימר הגדול.
        if (lastScreen === 'ui-main' && typeof isLiveModeEnabled === 'function' && isLiveModeEnabled() && !_liveModeSuppressed) {
            if (typeof enterWorkoutLiveMode === 'function') enterWorkoutLiveMode();
        }
        if (lastScreen === 'ui-main' && typeof _syncLiveResumeBtn === 'function') {
            setTimeout(_syncLiveResumeBtn, 80);
        }

        // גשר השעון — אחרי שחזור האימון, מזג בכוח סטים שנרשמו מהשעון (R: clobber-by-restore)
        try { if (typeof WatchBridge !== 'undefined') WatchBridge.forceAdopt(); } catch (e) {}

        saveUIState();   // כדי שגם רענון נוסף מיד אחרי יזוהה ויחזיר לאימון
        haptic('success');
    } else {
        discardSession();
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// WatchBridge — גשר אימון חי שעון⇄טלפון דרך Firestore (doc live_session).
// כבוי כברירת מחדל; כשכבוי = no-op מוחלט (אפס רגרסיה). ה-doc נושא נתוני אימון
// בלבד — טיימרים/ניווט/UI מקומיים. הטלפון peer מלא (קורא+כותב), הוא הבעלים של
// מכונת-המצבים והוא היחיד שמסכם לארכיון.
// ═══════════════════════════════════════════════════════════════════════════
// ──────────────────────────────────────────────────────────────────────────
// ארכיטקטורת Two-lane union (v15.92) — מבטלת clobber מבנית, ללא transactions:
//   doc.data  = מסלול הטלפון  — הטלפון כותב רק אותו (metadata + הסטים שלו 'p_').
//   doc.wlog  = מסלול השעון   — ה-proxy כותב רק אותו (הסטים מהשעון 'w_').
// כל צד קורא את שני המסלולים וממזג לפי setId (_unwrapLive). כיוון שאף צד לא כותב
// לשדה של השני (Firestore updateMask = מיזוג ברמת-שדה) — אי אפשר לדרוס. כך מושגת
// טרנזיטיביות מלאה: סטים מהשעון ומהטלפון, בכל סדר, מתמזגים אצל שני הצדדים.
// ה-setIdx נגזר תמיד מהלוג המאוחד (לא counter שנדרס).
const WatchBridge = {
    _unsub: null, _lastDataRev: 0, _lastWlogRev: 0, _suppress: false, _publishTimer: null, _lastHash: '', _pendingWlogReset: false,

    enabled() {
        try {
            return StorageManager.isWatchBridgeOn() &&
                   typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured();
        } catch (e) { return false; }
    },
    _activeWorkout() { return !!(state && state.workoutStartTime); },
    _normName(n) { return String(n || '').replace(/\s*\(Main\)\s*$/i, '').trim(); },

    // setId יציב לכל entry (R3 dedupe) — סטי-טלפון מתחילים ב-'p_', סטי-שעון ב-'w_'
    _ensureSetIds() {
        if (!state.log) return;
        state.log.forEach((e, i) => {
            if (e && !e.setId) e.setId = 'p_' + (state.liveSessionId || 0) + '_' + i + '_' + Date.now().toString(36);
        });
    },
    // setIdx נגזר מהלוג המאוחד: כמות הסטים שנרשמו לתרגיל הנוכחי (לא counter שנדרס)
    _deriveSetIdx(exName) {
        if (!exName) return state.setIdx || 0;
        const t = this._normName(exName);
        return (state.log || []).filter(e => e && !e.skip && this._normName(e.exName) === t).length;
    },
    // מפת משקל מוצע מהמערכת (לא AI): המשקל האחרון שנרשם לכל תרגיל בתוכנית,
    // ולתרגיל הנוכחי — המשקל המדויק של הסט הנוכחי (כולל חישוב % לתרגילי calc).
    _buildSuggest(plan) {
        const out = {};
        try {
            (Array.isArray(plan) ? plan : []).forEach(p => {
                if (!p || !p.name) return;
                const w = StorageManager.getLastWeight(p.name);
                if (w != null && !isNaN(w)) out[p.name] = w;
            });
            if (state.currentExName && state.currentEx && Array.isArray(state.currentEx.sets)) {
                const cur = state.currentEx.sets[state.setIdx || 0];
                if (cur && cur.w != null && !isNaN(cur.w)) out[state.currentExName] = cur.w;
            }
        } catch (e) { /* הגנתי */ }
        return out;
    },
    // מסלול הטלפון בלבד: הסטים שמקורם בטלפון ('p_'). סטי-השעון ('w_') חיים ב-wlog
    // (ה-proxy בעליו) — לכן מסוננים כאן כדי שהטלפון לא ידרוס/ישכפל אותם.
    _buildPayload() {
        this._ensureSetIds();
        const plan = _sessionPlan();   // כולל מחליפים וסדר הסשן — השעון מציג את מה שמתבצע
        return {
            active: true, sessionId: state.liveSessionId,
            startedAt: state.workoutStartTime || state.liveSessionId,
            rev: (this._lastDataRev || 0) + 1, source: 'phone',
            type: state.type || '', week: state.week, isFreestyle: !!state.isFreestyle,
            plan: (Array.isArray(plan) ? plan : []).map(p => ({ name: p.name, sets: p.sets, restTime: p.restTime, isCalc: !!p.isCalc })),
            currentExName: state.currentExName || '', currentTs: Date.now(),
            suggest: this._buildSuggest(plan),
            log: (state.log || [])
                .filter(e => e && e.setId && String(e.setId).indexOf('w_') !== 0)
                .map(e => ({
                    setId: e.setId, exName: e.exName,
                    w: e.w, r: e.r, rir: e.rir != null ? String(e.rir) : '',
                    note: e.note || '', isCluster: !!e.isCluster, round: e.round || null, skip: !!e.skip
                }))
        };
    },
    _hash(p) {
        return (p.log ? p.log.length : 0) + '|' + (p.log && p.log.length ? p.log[p.log.length - 1].setId : '') +
               '|' + p.currentExName + '|' + (p.active ? 1 : 0);
    },

    // נקרא מ-StorageManager.saveSessionState (נקודת חנק יחידה) — מתחיל סשן ומפרסם (debounced)
    onStateSaved() {
        if (this._suppress || !this.enabled() || !this._activeWorkout()) return;
        if (!state.liveSessionId) { state.liveSessionId = Date.now(); this._pendingWlogReset = true; }   // start
        const payload = this._buildPayload();
        const h = this._hash(payload);
        if (h === this._lastHash) return;     // אין שינוי תוכן — מונע ping-pong של rev
        this._lastHash = h;
        clearTimeout(this._publishTimer);
        this._publishTimer = setTimeout(() => this._doPublish(), 400);
        if (!this._unsub) this.startListening();
    },

    // _doPublish — כותב את מסלול-הטלפון בלבד (doc.data). אין צורך ב-read-merge:
    // ה-proxy כותב למסלול נפרד (doc.wlog), ו-publishLiveSession משתמש ב-merge ברמת-שדה,
    // כך שכתיבת הטלפון לעולם לא נוגעת בסטי-השעון.
    async _doPublish() {
        const payload = this._buildPayload();
        this._lastDataRev = payload.rev;
        this._lastHash = this._hash(payload);
        const reset = this._pendingWlogReset; this._pendingWlogReset = false;
        try { await FirebaseManager.publishLiveSession(payload, reset); } catch (e) {}
    },

    startListening() {
        if (!this.enabled() || this._unsub) return;
        this._unsub = FirebaseManager.listenLiveSession(data => this._adopt(data));
    },
    stopListening() { if (this._unsub) { try { this._unsub(); } catch (e) {} this._unsub = null; } },

    // קליטת עדכון מהשעון. data מ-_unwrapLive הוא כבר האיחוד (log ממוזג, currentExName
    // אפקטיבי). מתעלמים מ-echo של הטלפון ע"י gating על rev של מסלול-השעון (_wlogRev).
    _adopt(data) {
        if (!data || !data.active) return;
        const wRev = data._wlogRev || 0;
        if (wRev <= this._lastWlogRev) return;   // אין חדש מהשעון (כולל echo של כתיבת-הטלפון)
        this._suppress = true;
        try {
            if (!this._activeWorkout()) {   // adopt-on-open: בנה state בסיסי מהענן
                state.liveSessionId = data.sessionId;
                state.workoutStartTime = data.startedAt || data.sessionId;
                state.type = data.type || state.type; state.week = data.week;
                state.isFreestyle = !!data.isFreestyle;
                if (typeof startSessionTimer === 'function') { try { startSessionTimer(0); } catch (e) {} }
            }
            state.log = this._mergeLog(state.log || [], data.log || []);
            if (data.currentExName) state.currentExName = data.currentExName;
            state.setIdx = this._deriveSetIdx(state.currentExName);
            this._lastWlogRev = wRev;
            StorageManager.saveSessionState();   // _suppress פעיל → לא יפרסם בחזרה
            const onMain = state.historyStack && state.historyStack[state.historyStack.length - 1] === 'ui-main';
            if (onMain && state.currentEx && typeof initPickers === 'function') { try { initPickers(); } catch (e) {} }
            if (typeof showCloudToast === 'function') showCloudToast('⌚ עודכן מהשעון', true);
        } finally { this._suppress = false; }
    },
    _mergeLog(localLog, remoteLog) {
        const seen = new Set(); const out = [];
        (remoteLog || []).forEach(e => { if (e && e.setId && !seen.has(e.setId)) { seen.add(e.setId); out.push(e); } });
        (localLog || []).forEach(e => { if (e && e.setId && !seen.has(e.setId)) { seen.add(e.setId); out.push(e); } });
        return out;
    },

    async adoptIfAny() {   // adopt-on-open/focus
        if (!this.enabled()) return;
        try { const data = await FirebaseManager.getLiveSession(); if (data) this._adopt(data); } catch (e) {}
    },

    // activate — מחבר האזנה + handlers של focus/visibility (אידמפוטנטי). נקרא ב-load
    // וגם כשמפעילים את הגשר מההגדרות (בלי צורך בטעינה מחדש).
    _wired: false,
    activate() {
        if (!this.enabled()) return;
        this.startListening();
        if (!this._wired) {
            this._wired = true;
            document.addEventListener('visibilitychange', () => { if (!document.hidden) this.forceAdopt(); });
            window.addEventListener('focus', () => this.forceAdopt());
        }
    },

    // forceAdopt — מיזוג בכוח של סטים מהענן (מתעלם מ-gating ה-rev). נקרא אחרי שחזור
    // אימון ובחזרה-לפוקוס, כדי שהטלפון יקלוט סטים שנרשמו מהשעון בזמן שהיה בתיק.
    async forceAdopt() {
        if (!this.enabled()) return;
        try {
            const data = await FirebaseManager.getLiveSession();
            if (!data || !data.active) return;
            // הגנה: מזג רק אם זה אותו סשן (sessionId תואם) — לא לערבב אימון ישן
            if (state.liveSessionId && data.sessionId && String(data.sessionId) !== String(state.liveSessionId)) return;
            this._suppress = true;
            try {
                if (!state.liveSessionId && data.sessionId) state.liveSessionId = data.sessionId;
                state.log = this._mergeLog(state.log || [], data.log || []);
                if (data.currentExName) state.currentExName = data.currentExName;
                state.setIdx = this._deriveSetIdx(state.currentExName);
                this._lastWlogRev = Math.max(this._lastWlogRev, data._wlogRev || 0);
                StorageManager.saveSessionState();
                const onMain = state.historyStack && state.historyStack[state.historyStack.length - 1] === 'ui-main';
                if (onMain && state.currentEx && typeof initPickers === 'function') { try { initPickers(); } catch (e) {} }
                if (typeof showCloudToast === 'function') showCloudToast('⌚ סונכרן מהשעון', true);
            } finally { this._suppress = false; }
        } catch (e) {}
    },
    async finishSession() {   // ניקוי ה-doc (anti-zombie R4)
        this._lastHash = ''; clearTimeout(this._publishTimer); this.stopListening();
        // נקה ב-Firestore רק אם הגשר היה בשימוש בריצה זו (לא לכתוב למשתמשים שהגשר כבוי אצלם)
        if (this.enabled() || (state && state.liveSessionId)) {
            try { await FirebaseManager.clearLiveSession(); } catch (e) {}
        }
        this._lastDataRev = 0; this._lastWlogRev = 0;
    }
};

function discardSession() {
    _minEndWorkout();
    try { WatchBridge.finishSession(); } catch (e) {}
    StorageManager.clearSessionState();
    stopSessionTimer();
    if (typeof _cardioStopTimer === 'function') _cardioStopTimer();
    document.getElementById('recovery-modal').style.display = 'none';
}

// ─── HAPTIC / AUDIO ────────────────────────────────────────────────────────

function haptic(type = 'light') {
    if (_silentBoot) return;   // שחזור אוטומטי אחרי רענון — בלי רטט שמבלבל
    if (window.GPNative && GPNative.isNative) { GPNative.haptic(type); return; }   // iOS: Taptic נייטיב
    if (!("vibrate" in navigator)) return;
    try {
        if (type === 'light') navigator.vibrate(20);
        else if (type === 'medium') navigator.vibrate(40);
        else if (type === 'success') navigator.vibrate([50, 50, 50]);
        else if (type === 'warning') navigator.vibrate([30, 30]);
    } catch (e) {}
}

// P5: תבנית אחידה למסכים ריקים — אייקון + כותרת + הסבר (בשימוש ארכיון/שקילות/תזונה/חיפוש מזון)
function emptyStateHtml(icon, title, sub = '') {
    return `<div class="empty-state">
        <span class="material-symbols-outlined">${icon}</span>
        <div class="empty-state-title">${title}</div>
        ${sub ? `<div class="empty-state-sub">${sub}</div>` : ''}
    </div>`;
}

function playBeep(times = 1, volume = 0.3) {
    if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();
    for (let i = 0; i < times; i++) {
        setTimeout(() => {
            const o = audioContext.createOscillator();
            const g = audioContext.createGain();
            o.type = 'sine'; o.frequency.setValueAtTime(880, audioContext.currentTime);
            g.gain.setValueAtTime(volume, audioContext.currentTime);
            g.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.4);
            o.connect(g); g.connect(audioContext.destination);
            o.start(); o.stop(audioContext.currentTime + 0.4);
        }, i * 500);
    }
}

// toggle אמיתי: מדליק/מכבה צלילים, שומר את הבחירה, ומצפצף אישור רק בהדלקה.
async function toggleSound(force) {
    // force = מצב ה-checkbox כשמגיע מה-toggle; אחרת flip (תאימות לאחור)
    soundEnabled = (typeof force === 'boolean') ? force : !soundEnabled;
    StorageManager.saveData(StorageManager.KEY_SOUND, soundEnabled);
    haptic('medium');
    const tgl = document.getElementById('sound-toggle');
    if (tgl) tgl.checked = soundEnabled;
    if (soundEnabled) {
        playBeep(1);  // צפצוף אישור — וגם פותח את ה-AudioContext על gesture המשתמש
        await _acquireWakeLock();
    } else if (!document.body.classList.contains('live-mode-active')) {
        _releaseWakeLock();   // כיבוי צלילים מחוץ ל-Live — אין סיבה להשאיר מסך נעול-דולק
    }
}

// ─── NAVIGATION ────────────────────────────────────────────────────────────

// כיוון ניווט נוכחי לאנימציה ('forward' או 'back'). מתאופס אוטומטית אחרי כל מעבר.
let _navDirection = 'forward';
function _setNavDirection(dir) { _navDirection = dir === 'back' ? 'back' : 'forward'; }

// _applyScreenChrome — מקור האמת לעדכון ה-UI Chrome (active screen, tab-bar, strip, header buttons, back).
// קוראים לו גם navigate() וגם restoreSession() כדי שאחרי refresh תהיה התנהגות זהה.
function _applyScreenChrome(screenId) {
    // מזהה לא קיים (session פגום / באג קריאה) — אסור להשאיר את האפליקציה בלי מסך פעיל
    if (!document.getElementById(screenId)) screenId = 'ui-week';

    document.querySelectorAll('.screen').forEach(s => {
        s.classList.remove('active', 'enter-forward', 'enter-back');
    });
    const target = document.getElementById(screenId);
    if (target) {
        target.classList.add('active');
        target.classList.add(_navDirection === 'back' ? 'enter-back' : 'enter-forward');
    }
    _navDirection = 'forward';

    // סנכרון ה-tab-bar למסך שורש — ניווט שלא עבר דרך switchMainTab (חזרה, enterBgEdit)
    // השאיר את הטאב הישן מסומן בזמן שמסך אחר מוצג
    const rootTab = UI_ROOT_TABS[screenId];
    if (rootTab) {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.id === 'tabbtn-' + rootTab));
    }

    const inWorkout = WORKOUT_SCREENS.includes(screenId);
    const tabBar      = document.querySelector('.tab-bar');
    const strip       = document.getElementById('session-timer-strip');
    const settingsBtn = document.getElementById('btn-settings');
    if (tabBar)      tabBar.style.display      = inWorkout ? 'none' : 'flex';
    if (strip)       strip.style.display       = inWorkout ? 'flex' : 'none';
    // אימון ממוזער: ההגדרות נשארות חסומות (איפוס/שחזור/ייבוא/עורך דורסים אימון רץ)
    if (settingsBtn) settingsBtn.style.display = (inWorkout || isWorkoutMinimized()) ? 'none' : 'flex';

    const backBtn = document.getElementById('global-back');
    if (backBtn) backBtn.style.display = !NO_BACK_SCREENS.includes(screenId) ? 'flex' : 'none';
}

function navigate(id, clearStack = false) {
    haptic('light');
    if (!document.getElementById(id)) id = 'ui-week';
    // אימון ממוזער — טיימר המנוחה ממשיך לרוץ בזמן שמטיילים בטאבים
    if (id !== 'ui-main' && !isWorkoutMinimized()) stopRestTimer();

    _applyScreenChrome(id);

    if (clearStack) {
        state.historyStack = [id];
    } else {
        // Single-instance: מסך שכבר נמצא בערימה אינו נדחף שוב אלא "חוזרים" אליו (קיצוץ).
        // בלי זה נוצרו כפילויות (ui-archive⇄detail, ui-variation בפריסטייל, ui-1rm שנשאר
        // מתרגיל שהסתיים) והערימה גדלה בלי גבול — ואז "חזור" נחת על מסכים מתים.
        const idx = state.historyStack.lastIndexOf(id);
        if (idx === -1) state.historyStack.push(id);
        else state.historyStack.length = idx + 1;
    }

    updatePlanFloatBtn(id);

    // Sprint 4: ניהול Live Mode במעברי מסכים
    // — אוטו-launch ל-ui-main כשההגדרה דלוקה והמשתמש לא ביצע exit מפורש
    // — exit silent כשעוזבים את ui-main (רק אם הוא באמת פעיל כעת)
    // — reset של ה-suppression flag כשמגיעים למסך הבית (התחלת אימון חדש)
    if (id === 'ui-week' && !isWorkoutMinimized()) _liveModeSuppressed = false;
    if (id === 'ui-main' && typeof isLiveModeEnabled === 'function' && isLiveModeEnabled() && !_liveModeSuppressed) {
        // הפעלה סינכרונית — בלי setTimeout, כדי שה-overlay יעלה באותו frame ולא יהיה הבזק של ui-main הרגיל
        if (typeof enterWorkoutLiveMode === 'function') enterWorkoutLiveMode();
    } else if (id !== 'ui-main' && document.body.classList.contains('live-mode-active')) {
        exitWorkoutLiveMode(true);  // silent exit if leaving ui-main while active
    }
    // עדכון הכפתור הירוק "חזור ל-Live" בכל מעבר ל-ui-main
    if (id === 'ui-main' && typeof _syncLiveResumeBtn === 'function') {
        setTimeout(_syncLiveResumeBtn, 80);
    }
    saveUIState();   // מיקום נוכחי — לשחזור אחרי רענון לא-רצוני
}

// _activeScreenId — המסך שהמשתמש באמת רואה. מקור אמת חזק יותר מראש הערימה,
// כי כל drift בין השניים גרם ל-handleBackClick להריץ ענף של מסך אחר.
function _activeScreenId() {
    const el = document.querySelector('.screen.active');
    return el ? el.id : null;
}

// ריפוי-עצמי של הערימה: מיישר את ראש הערימה למסך הפעיל בפועל לפני כל פעולת "חזור".
function _syncStackToActiveScreen() {
    const active = _activeScreenId();
    if (!active || !Array.isArray(state.historyStack)) return;
    const stack = state.historyStack;
    if (stack[stack.length - 1] === active) return;
    const idx = stack.lastIndexOf(active);
    if (idx !== -1) stack.length = idx + 1;
    else stack.push(active);
}

// _workoutHasData — האם יש באימון הנוכחי משהו שאובד ביציאה
function _workoutHasData() {
    return (state.log || []).some(l => !l.skip) || (state.completedExInSession || []).length > 0;
}

// ─── מזעור אימון פעיל ───────────────────────────────────────────────────────
// מזעור = יציאה לטאבים בזמן שהאימון ממשיך לרוץ ברקע. הסכנה: switchMainTab מאפס את
// state.historyStack — אותה ערימה ש-restoreSession נשען עליה כדי לדעת לאיזה מסך
// אימון לחזור. לכן הערימה של האימון נשמרת בצד (state.minimized.stack) ונשמרת
// ל-localStorage *לפני* שעוזבים. כל סיום/התחלה/נטישה של אימון מנקים את השמירה בצד.
// MINIMIZE-START — בלוק טהור, נבדק ב-test/minimize.test.js (אל תסיר את הסמנים)
const MINIMIZABLE_SCREENS = ['ui-confirm', 'ui-main', 'ui-1rm', 'ui-cluster-rest', 'ui-variation',
                             'ui-swap-list', 'ui-ask-extra', 'ui-extra-cluster', 'ui-cardio'];

function _minCanMinimize(st, screen) {
    if (!st || !st.workoutStartTime || st.minimized) return false;
    if (!MINIMIZABLE_SCREENS.includes(screen)) return false;
    // אירובי: רק אחרי "התחל" ולפני הסיום
    if (screen === 'ui-cardio' && !(st.cardio && st.cardio.phase && st.cardio.phase !== 'idle' && st.cardio.phase !== 'done')) return false;
    return Array.isArray(st.historyStack) && st.historyStack.length > 0
        && st.historyStack[st.historyStack.length - 1] === screen;
}

// שמירה בצד. מזעור שני לא דורס שמירה קיימת — אחרת הוא היה שומר את ערימת הבית.
function _minStash(st) {
    if (!st || st.minimized) return false;
    st.minimized = {
        stack: st.historyStack.slice(),
        at: Date.now(),
        logLen: (st.log || []).length,
        exName: st.currentExName || null
    };
    return true;
}

// החזרה: משחזר את ערימת האימון ומחזיר את המסך העליון (null = אין מה לשחזר).
function _minUnstash(st) {
    if (!st || !st.minimized) return null;
    const m = st.minimized;
    st.minimized = null;
    if (!m || !Array.isArray(m.stack) || !m.stack.length) return null;
    st.historyStack = m.stack.slice();
    return st.historyStack[st.historyStack.length - 1];
}

// האם השעון שינה משהו בזמן המזעור — אז מסך התרגיל צריך רענון מה-state
function _minNeedsRefresh(m, st) {
    if (!m || !st) return false;
    return m.logLen !== (st.log || []).length || m.exName !== (st.currentExName || null);
}
// MINIMIZE-END

let _minPillTimer = null;
let _minRestDoneNotified = false;

function isWorkoutMinimized() { return !!(state && state.minimized); }

function _minSyncMenuItem() {
    const item = document.getElementById('wq-minimize-item');
    if (item) item.style.display = _minCanMinimize(state, _activeScreenId()) ? 'flex' : 'none';
}

function minimizeWorkout() {
    const screen = _activeScreenId();
    if (!_minCanMinimize(state, screen)) return;
    try { if (document.getElementById('live-edit-sheet')?.classList.contains('open')) closeLiveEditSheet(); } catch (e) {}
    const menu = document.getElementById('workout-quick-menu');
    if (menu) menu.style.display = 'none';

    _minStash(state);
    const ok = StorageManager.saveSessionState();
    if (!ok) {
        // שמירה שנכשלה — לא עוזבים את האימון. הסיבה נאמרת (האחסון), לא "שגיאה"
        state.minimized = null;
        showAlert('לא ניתן למזער: השמירה לאחסון המקומי נכשלה (האחסון מלא או חסום). האימון ממשיך כרגיל.');
        return;
    }
    if (document.body.classList.contains('live-mode-active')) exitWorkoutLiveMode(true);
    document.body.classList.add('workout-minimized');
    _minRestDoneNotified = false;
    _setNavDirection('back');
    switchMainTab('workout');
    _minStartPill();
}

function restoreMinimizedWorkout() {
    if (!state.minimized) return;
    const m = state.minimized;
    const top = _minUnstash(state);
    _minTeardownUI();
    if (!top) { switchMainTab('workout'); return; }
    // בכוונה בלי navigate(): הוא עוצר את טיימר המנוחה בכל מסך שאינו ui-main
    // (מסך מנוחת הסבב היה מאבד את הטיימר שלו)
    _setNavDirection('forward');
    _applyScreenChrome(top);
    updatePlanFloatBtn(top);
    if (top === 'ui-main') {
        if (_minNeedsRefresh(m, state) && state.currentEx && typeof initPickers === 'function') {
            try { initPickers(); } catch (e) {}
        }
        if (isLiveModeEnabled() && !_liveModeSuppressed) enterWorkoutLiveMode();
        else setTimeout(_syncLiveResumeBtn, 80);
    }
    if (top === 'ui-cardio' && typeof _cardioSyncUI === 'function') { try { _cardioSyncUI(); } catch (e) {} }
    StorageManager.saveSessionState();
    saveUIState();
    haptic('light');
}

// ניקוי ה-UI של המזעור (פס + קלאס). השמירה בצד עצמה מנוקה ע"י הקורא.
function _minTeardownUI() {
    document.body.classList.remove('workout-minimized');
    if (_minPillTimer) { clearInterval(_minPillTimer); _minPillTimer = null; }
    const pill = document.getElementById('min-pill');
    if (pill) pill.style.display = 'none';
}

// סוף אימון / התחלת אימון / נטישה — שמירה בצד לא שורדת לאימון הבא
function _minEndWorkout() {
    if (state) state.minimized = null;
    _minTeardownUI();
}

// הודעת חסימה: פעולה שמתחילה/משנה אימון בזמן שאימון ממוזער
function _minBlocked() {
    if (!isWorkoutMinimized()) return false;
    showConfirm('יש אימון פעיל ברקע. כדי להתחיל אימון חדש צריך קודם לסיים אותו. לחזור לאימון?', restoreMinimizedWorkout);
    return true;
}

function _minStartPill() {
    const pill = document.getElementById('min-pill');
    if (!pill) return;
    pill.style.display = 'flex';
    _minPositionPill();
    _minRenderPill();
    if (_minPillTimer) clearInterval(_minPillTimer);
    _minPillTimer = setInterval(_minRenderPill, 500);
}

function _minPositionPill() {
    const pill = document.getElementById('min-pill');
    const bar = document.querySelector('.tab-bar');
    if (!pill) return;
    const h = bar ? bar.getBoundingClientRect().height : 0;
    pill.style.bottom = (h + 10) + 'px';
}

function _minFmt(sec) {
    sec = Math.max(0, Math.floor(sec));
    const mm = Math.floor(sec / 60), ss = sec % 60;
    return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
}

function _minRenderPill() {
    if (!isWorkoutMinimized()) { _minTeardownUI(); return; }
    const mainEl = document.getElementById('min-pill-main');
    const subEl = document.getElementById('min-pill-sub');
    const pill = document.getElementById('min-pill');
    if (!mainEl || !subEl || !pill) return;
    const elapsed = state.sessionElapsedSecs || 0;
    mainEl.textContent = (state.cardio && state.type === state.cardio.plan ? 'אירובי' : 'אימון פעיל') + ' · ' + _minFmt(elapsed);

    let sub = 'חזור לאימון', done = false;
    const c = state.cardio;
    if (c && state.type === c.plan && c.phase && c.phase !== 'done') {
        const lbl = { prep: 'היכון', work: 'עבודה', rest: 'מנוחה' }[c.phase];
        if (c.paused) sub = 'מושהה';
        else if (lbl && c.phaseEndsAt) sub = `${lbl} ${_minFmt((c.phaseEndsAt - Date.now()) / 1000)} · סבב ${c.roundIdx || 0}/${c.rounds}`;
    } else if (state.timerInterval && state.startTime && state.restTarget) {
        const left = state.restTarget - (Date.now() - state.startTime) / 1000;
        if (left > 0) sub = 'מנוחה ' + _minFmt(left);
        else { sub = 'המנוחה הסתיימה'; done = true; }
    }
    subEl.textContent = sub;
    pill.classList.toggle('is-done', done);
    if (done && !_minRestDoneNotified) { _minRestDoneNotified = true; haptic('success'); }
    if (!done && state.timerInterval) _minRestDoneNotified = false;
}

// _abandonWorkout — נטישת אימון פעיל מבלי לשמור לארכיון.
// חובה לאפס גם את דגלי ה-state ולא רק את האחסון: בלי זה `state.workoutStartTime`
// נשאר דולק, ‏`_persistOnTeardown` כותב מחדש את ה-session שזה עתה נמחק, וההפעלה
// הבאה מציעה לשחזר אימון שהמשתמש נטש במפורש.
function _abandonWorkout() {
    _minEndWorkout();
    try { if (typeof WatchBridge !== 'undefined') WatchBridge.finishSession(); } catch (e) {}
    StorageManager.clearSessionState();
    stopSessionTimer();
    stopRestTimer();

    state.log = [];
    state.completedExInSession = [];
    _resetSessionPlan();
    state.isFreestyle = false;
    state.isExtraPhase = false;
    state.isInterruption = false;
    state.clusterMode = false;
    state.activeCluster = null;
    state.clusterIdx = 0;
    state.clusterRound = 1;
    state.setIdx = 0;
    state.lastLoggedSet = null;
    state.workoutStartTime = null;
    state.sessionElapsedSecs = 0;
    state.liveSessionId = null;
    state.archivedTimestamp = null;
    state.finishedAt = null;
    state.cardio = null;
    if (typeof _cardioStopTimer === 'function') _cardioStopTimer();
    document.body.classList.remove('cardio-paused');
    if (typeof _resetDropState === 'function') _resetDropState();

    const main = document.getElementById('ui-main');
    if (main) main.classList.remove('cluster');
    document.body.classList.remove('drop-mode-active');
    if (document.body.classList.contains('live-mode-active') && typeof exitWorkoutLiveMode === 'function') {
        exitWorkoutLiveMode(true);
    }
    _liveModeSuppressed = false;
}

// _undoLastSetOfCurrentEx — מסיר מהלוג את הסט האחרון של התרגיל הפעיל, כולל
// הדרופים שמשורשרים אליו (הם נרשמים כרשומות נפרדות אחרי סט האב).
function _undoLastSetOfCurrentEx() {
    while (state.log.length) {
        const last = state.log[state.log.length - 1];
        if (!last || last.skip || last.exName !== state.currentExName) break;
        state.log.pop();
        if (!last.drop) break;   // הגענו לסט האב — מפסיקים
    }
    const remaining = state.log.filter(l => !l.skip && !l.drop && l.exName === state.currentExName);
    state.lastLoggedSet = remaining.length ? remaining[remaining.length - 1] : null;
    return remaining.length;
}

function handleBackClick() {
    haptic('warning');
    _syncStackToActiveScreen();

    const currentScreen = state.historyStack[state.historyStack.length - 1] || _activeScreenId();

    // מבוי סתום: מסך פנימי בלי היסטוריה (session פגום / ערימה שנוקתה) — לעולם לא
    // להשאיר את המשתמש בלי דרך חזרה
    if (state.historyStack.length <= 1) {
        if (!UI_ROOT_TABS[currentScreen]) {
            _setNavDirection('back');
            if (typeof switchMainTab === 'function') switchMainTab('workout');
            else navigate('ui-week', true);
        }
        return;
    }

    if (currentScreen === 'ui-main') {
        // כלל אחיד: "חזור" במסך התרגיל מסיר את הסט האחרון שנרשם בתרגיל הפעיל;
        // כשאין מה להסיר — יוצאים מהמסך. התנאי הישן היה setIdx>0 בלבד, ולכן
        // סט עם דרופ פתוח (שבו setIdx נשאר 0) לא נוקה ביציאה
        const hasLoggedForCurrent = (state.log || []).some(l => !l.skip && l.exName === state.currentExName);
        if (hasLoggedForCurrent) {
            showConfirm("חזרה אחורה תמחק את הסט האחרון שנרשם. להמשיך?", () => {
                const logged = _undoLastSetOfCurrentEx();
                // setIdx נגזר מהלוג (כמו ב-startRecording) ולא מ-decrement עיוור —
                // decrement בלי מחיקה מהלוג יצר סטים כפולים בארכיון
                const maxIdx = Math.max(0, ((state.currentEx && state.currentEx.sets) ? state.currentEx.sets.length : 1) - 1);
                state.setIdx = Math.min(logged, maxIdx);

                const ap = document.getElementById('action-panel');
                if (ap) { ap.style.display = 'none'; ap.classList.remove('is-visible'); }
                const dp = document.getElementById('drop-panel');
                if (dp) dp.style.display = 'none';
                document.body.classList.remove('drop-mode-active');
                if (typeof _resetDropState === 'function') _resetDropState();
                const submitBtn = document.getElementById('btn-submit-set');
                if (submitBtn) submitBtn.style.display = 'block';
                const skipBtn = document.getElementById('btn-skip-exercise');
                if (skipBtn) skipBtn.style.display = 'block';

                initPickers();
                if (typeof _syncDropUI === 'function') _syncDropUI();
                if (typeof updateLiveViewContent === 'function') updateLiveViewContent();
                StorageManager.saveSessionState();
            });
            return;
        } else {
            stopRestTimer();
            _doBack(currentScreen);   // חזרה למסך שממנו הגענו (confirm / variation / 1rm)
            return;
        }
    }

    if (currentScreen === 'ui-variation') {
        // "הוסף תרגיל" באמצע אימון — ביטול חוזר למסלול, לא נוטש את האימון
        if (state.isInterruption) {
            state.isInterruption = false;
            state.currentExName = '';   // אחרת תרגיל שנבחר ובוטל נפתח במשבצת של התוכנית
            _doBack(currentScreen);
            return;
        }
        // שלב התרגילים הנוספים — האימון עדיין לא נשמר; חזרה ל"להוסיף תרגילים?"
        // ולא נטישה של כל האימון
        if (state.isExtraPhase) {
            state.isExtraPhase = false;
            _doBack(currentScreen);
            return;
        }
        if (state.isFreestyle && _workoutHasData()) {
            showConfirm("האם לצאת מהאימון? (הנתונים שלא נשמרו בארכיון יאבדו)", () => {
                _abandonWorkout();
                _doBack(currentScreen);
            });
            return;
        }
        _abandonWorkout();
        _doBack(currentScreen);
        return;
    }

    if (currentScreen === 'ui-confirm') {
        // "חזור" ממסך הביניים = יציאה מהאימון, לא מחיקת הסט האחרון.
        // הגרסה הקודמת מחקה כאן סט מהלוג וניווטה חזרה ל-ui-main/ui-confirm — מה
        // שיצר לולאת ping-pong בין המסכים (ובמצב Live גם פתח מחדש את ה-overlay),
        // בלי אישור ותוך אובדן נתונים שקט. עריכה/מחיקה של סט קיימת ביומן הסשן.
        // שלב התרגילים הנוספים: האימון המלא עדיין לא נשמר לארכיון — חזרה מכאן
        // חייבת להחזיר למסך הקודם ולא לנטוש אימון שלם
        if (state.isExtraPhase) {
            state.clusterMode = false;
            state.activeCluster = null;
            _doBack(currentScreen);
            return;
        }
        if (_workoutHasData()) {
            showConfirm("לצאת מהאימון? הסטים שנרשמו ולא נשמרו בארכיון יאבדו.", () => {
                _abandonWorkout();
                _doBack(currentScreen);
            });
            return;
        }
        _abandonWorkout();
        _doBack(currentScreen);
        return;
    }

    if (currentScreen === 'ui-cluster-rest') {
        showConfirm("האם לצאת ממצב Cluster?", () => {
            state.clusterMode = false;
            state.activeCluster = null;
            state.clusterIdx = 0;
            state.clusterRound = 1;
            document.getElementById('ui-main').classList.remove('cluster');
            _doBack(currentScreen);
        });
        return;
    }

    if (currentScreen === 'ui-workout-type') {
        if (StorageManager.hasActiveSession()) {
            showConfirm("האם לצאת מהאימון? הנתונים לא יישמרו.", () => {
                _abandonWorkout();
                window.location.reload();
            });
        } else {
            _setNavDirection('back');
            navigate('ui-week', true);
        }
        return;
    }

    if (currentScreen === 'ui-workout-editor') {
        // אין שינויים — יוצאים בלי לשאול (השאלה הופיעה גם אחרי צפייה בלבד)
        if (typeof _edIsDirty === 'function' && !_edIsDirty()) {
            if (typeof edCloseSheets === 'function') edCloseSheets();
            _doBack(currentScreen);
            return;
        }
        showConfirm("לצאת בלי לשמור את השינויים?", () => {
            if (typeof edCloseSheets === 'function') edCloseSheets();
            _doBack(currentScreen);   // חוזר למנהל התוכניות ומרנדר אותו מחדש
        });
        return;
    }

    if (currentScreen === 'ui-exercise-selector') {
        const search = document.getElementById('selector-search');
        if (search) search.value = "";
    }

    _doBack(currentScreen);
}

function _doBack(currentScreen) {
    if (state.historyStack.length > 1) state.historyStack.pop();
    const prevScreen = state.historyStack[state.historyStack.length - 1] || 'ui-week';

    // navigate() הוא מקור האמת — מסנכרן tab-bar, session-strip, settings-btn, back-btn
    _setNavDirection('back');
    navigate(prevScreen);
    _refreshScreen(prevScreen);
}

// _refreshScreen — מרנדר מחדש את תוכן המסך שחוזרים אליו.
// בלי זה "חזור" הציג מסך עם תוכן ישן מהרינדור הקודם (מסך ביניים של תרגיל אחר,
// רשימת סבב אחרי שהסבב בוטל, מנהל תוכניות לפני עריכה…). מקביל ל-switch של
// restoreSession — שם זה כבר היה נכון, כאן זה נעדר.
function _refreshScreen(id) {
    const call = (fnName, ...args) => {
        const fn = window[fnName];
        if (typeof fn === 'function') { try { fn(...args); } catch (e) { console.warn('GymPro: refresh failed', fnName, e); } }
    };
    // רנדררים שמנווטים בעצמם לאותו מסך — לשמור על אנימציית "אחורה"
    _setNavDirection('back');
    switch (id) {
        case 'ui-main':              call('initPickers'); break;
        case 'ui-confirm':           call('showConfirmScreen', state.currentExName); break;
        case 'ui-1rm':               call('setupCalculatedEx'); break;
        case 'ui-cluster-rest':      call('renderClusterRestUI'); break;
        case 'ui-swap-list':         call('_renderSwapMenu', ''); break;
        case 'ui-variation':
            call('updateVariationUI'); call('renderFreestyleChips'); call('renderFreestyleList');
            break;
        case 'ui-extra-cluster':     call('renderExtraClusterList'); break;
        case 'ui-workout-type':      call('renderWorkoutMenu'); break;
        case 'ui-workout-manager':   call('renderManagerList'); break;
        // renderEditorList בלבד — openEditorUI היה דורס את שם/צבע התוכנית שהמשתמש
        // כבר הקליד ועדיין לא שמר
        case 'ui-workout-editor':    call('renderEditorList'); break;
        case 'ui-exercise-selector': call('updateSelectorChips'); call('renderSelectorList'); break;
        case 'ui-exercise-db':       call('renderExerciseDatabase'); break;
        case 'ui-archive':           call('openArchive'); break;
        case 'ui-analytics':         call('renderAnalyticsDashboard'); break;
        case 'ui-bodylog':           call('renderBodyLog'); break;
        case 'ui-week':              call('renderHomeTodayCards'); call('renderHeroCard'); break;
        case 'ui-settings':          call('refreshAllBridgeStatus'); break;
        case 'ui-summary':           call('buildSummaryUI'); break;
        case 'ui-cardio-setup':      call('renderCardioSetup'); break;
        case 'ui-cardio':            call('renderCardioLive'); break;
    }
    _navDirection = 'forward';
}

// ─── Sprint 2: Skeleton Loaders ──────────────────────────────────────────
// מציג placeholder shimmer בקונטיינר עד שהתוכן האמיתי מרונדר.
// שימוש: showSkeleton('ui-archive-skeleton'); … hideSkeleton('ui-archive-skeleton');
function showSkeleton(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.classList.add('is-visible');
}
function hideSkeleton(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.classList.remove('is-visible');
}

// ─── Sprint 2: Swipe-Back Gesture ────────────────────────────────────────
// מאפשר ניווט "אחורה" באמצעות סוואייפ מהקצה. ב-RTL — סוואייפ ימינה (מהשמאל).
// כיוון נגזר מ-document.body direction כדי לא לבלבל RTL/LTR.
function _initSwipeBackGesture() {
    const EDGE_ZONE  = 32;   // px מהקצה ההתחלתי שבו הסוואייפ חייב להתחיל
    const THRESHOLD  = 80;   // px מינימום של תזוזה אופקית
    const VERT_LIMIT = 60;   // px מקסימום של תזוזה אנכית (מסנן גלילה)
    const isRTL = (getComputedStyle(document.body).direction || 'ltr') === 'rtl';

    let startX = 0, startY = 0, active = false, t0 = 0;

    document.body.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        const t = e.touches[0];
        // RTL: גסט back הוא ימינה — לכן מתחילים בקצה השמאלי.
        // LTR: הפוך.
        const fromEdge = isRTL
            ? t.clientX < EDGE_ZONE
            : (window.innerWidth - t.clientX) < EDGE_ZONE;
        if (!fromEdge) return;
        // אל תפעיל כש-bottom-sheet פתוח, מודאל פתוח, או על אלמנט אינטראקטיבי רגיש
        if (document.querySelector('.bottom-sheet.open')) return;
        // כל overlay גלוי (display !== 'none' && !== ''). ‏.slog-overlay (יומן הסשן)
        // אינו .modal-overlay ולכן נשמט מהבדיקה — סוואייפ מעליו הפעיל back מאחוריו
        const openModal = Array.from(document.querySelectorAll('.modal-overlay, .slog-overlay, .bottom-sheet-overlay')).some(m => {
            const d = m.style.display; return d && d !== 'none';
        });
        if (openModal) return;
        if (e.target.closest('input, textarea, select, .ios-picker, [data-no-swipe-back]')) return;
        // אל תפעיל במסכים שאין להם back — לפי המסך הפעיל בפועל, לא לפי ראש הערימה
        const curScreen = _activeScreenId();
        if (!curScreen || (typeof NO_BACK_SCREENS !== 'undefined' && NO_BACK_SCREENS.includes(curScreen))) return;
        if (!state || !Array.isArray(state.historyStack) || state.historyStack.length <= 1) return;
        startX = t.clientX;
        startY = t.clientY;
        active = true;
        t0 = Date.now();
    }, { passive: true });

    document.body.addEventListener('touchmove', (e) => {
        if (!active) return;
        const t = e.touches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        // אם הגלילה האנכית דומיננטית — בטל
        if (Math.abs(dy) > Math.abs(dx) + 8) active = false;
    }, { passive: true });

    document.body.addEventListener('touchend', (e) => {
        if (!active) return;
        active = false;
        const t  = e.changedTouches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        const dt = Date.now() - t0;
        if (dt > 700) return; // איטי מדי — כנראה לא גסט
        const dirOK = isRTL ? (dx > THRESHOLD) : (dx < -THRESHOLD);
        if (dirOK && Math.abs(dy) < VERT_LIMIT) {
            handleBackClick();
        }
    }, { passive: true });
}

// ─── מעבר בין מסכי הטאבים בהחלקת אצבע (RTL-aware) ─────────────────────────
// החלקה אופקית על מסכי הטאבים הראשיים מחליפה טאב, בהתאם לכיוון הפיזי של ה-tab-bar.
const _TAB_SWIPE_ORDER = ['workout', 'bodylog', 'analytics', 'archive'];   // סדר ה-DOM ב-tab-bar
const _TAB_SWIPE_SCREENS = ['ui-week', 'ui-bodylog', 'ui-analytics', 'ui-archive'];

function _currentMainTab() {
    const active = document.querySelector('.tab-btn.active');
    return active ? active.id.replace('tabbtn-', '') : null;
}

// _hasHorizontalScroll — האם הנגיעה התחילה בתוך אלמנט שניתן לגלול אופקית
// (גרף נגלל, heatmap, כרטיס מידע) — אם כן, ההחלקה משמשת לצפייה במידע, לא למעבר מסך.
function _hasHorizontalScroll(el) {
    while (el && el !== document.body) {
        if (el.scrollWidth > el.clientWidth + 4) {
            const ox = getComputedStyle(el).overflowX;
            if (ox === 'auto' || ox === 'scroll') return true;
        }
        el = el.parentElement;
    }
    return false;
}

function _initTabSwipeGesture() {
    const THRESHOLD = 60;    // px אופקי מינימלי למעבר
    const VERT_LIMIT = 45;   // px אנכי מקסימלי (מסנן גלילה אנכית)
    const isRTL = (getComputedStyle(document.body).direction || 'ltr') === 'rtl';
    let startX = 0, startY = 0, active = false, horiz = false, t0 = 0;

    document.body.addEventListener('touchstart', (e) => {
        active = false; horiz = false;
        if (e.touches.length !== 1) return;
        // רק כשמסך טאב ראשי פעיל (לא בתוך flow אימון, מודאל או sheet)
        const cur = document.querySelector('.screen.active');
        if (!cur || !_TAB_SWIPE_SCREENS.includes(cur.id)) return;
        if (document.querySelector('.bottom-sheet.open')) return;
        const openModal = Array.from(document.querySelectorAll('.modal-overlay')).some(m => {
            const d = m.style.display; return d && d !== 'none';
        });
        if (openModal) return;
        // אל תפעיל על אלמנטים אינטראקטיביים/גרפים/אזורים שמסומנים לא-להחליק
        if (e.target.closest('input, textarea, select, svg, canvas, .ios-picker, [data-no-swipe-back], [data-no-tab-swipe]')) return;
        // אל תפריע לכרטיס/גרף שגליל אופקית — שם ההחלקה משמשת לצפייה במידע
        if (_hasHorizontalScroll(e.target)) return;
        const t = e.touches[0];
        startX = t.clientX; startY = t.clientY; active = true; t0 = Date.now();
    }, { passive: true });

    // לא-passive בכוונה: כך אפשר preventDefault שחוסם את גסט-הקצה של ספארי (המסך הלבן)
    document.body.addEventListener('touchmove', (e) => {
        if (!active) return;
        const t = e.touches[0];
        const dx = t.clientX - startX, dy = t.clientY - startY;
        if (!horiz) {
            if (Math.abs(dy) > Math.abs(dx) + 8) { active = false; return; } // גלילה אנכית — שחרר
            if (Math.abs(dx) > 10) horiz = true;                            // נעילת כיוון אופקי
        }
        if (horiz && e.cancelable) e.preventDefault();   // חוסם ניווט-קצה של הדפדפן + גלילה אופקית של הדף
    }, { passive: false });

    document.body.addEventListener('touchend', (e) => {
        if (!active) return;
        active = false;
        const t = e.changedTouches[0];
        const dx = t.clientX - startX, dy = t.clientY - startY;
        if (Date.now() - t0 > 600) return;                          // איטי מדי
        if (Math.abs(dx) < THRESHOLD || Math.abs(dy) > VERT_LIMIT) return;
        const cur = _currentMainTab();
        const idx = _TAB_SWIPE_ORDER.indexOf(cur);
        if (idx < 0) return;
        // "התוכן עוקב אחרי האצבע": RTL — שמאלה=הטאב הקודם ב-DOM, ימינה=הבא. LTR הפוך.
        const target = isRTL ? idx + (dx < 0 ? -1 : 1) : idx + (dx < 0 ? 1 : -1);
        if (target < 0 || target >= _TAB_SWIPE_ORDER.length) return;
        if (typeof switchMainTab === 'function') switchMainTab(_TAB_SWIPE_ORDER[target]);
    }, { passive: true });
}

// ─── Sprint 2: Bottom-Sheet Drag-to-Dismiss ──────────────────────────────
// drag-down >100px על sheet → סוגר.
// closer — פונקציה שסוגרת את ה-sheet (כל sheet יש לו closer ייעודי שלו).
function _initSheetDragDismiss(sheetEl, closer) {
    if (!sheetEl || typeof closer !== 'function') return;
    const DISMISS = 100; // px לכיוון מטה לסגירה
    let startY = 0, currentY = 0, dragging = false;

    const onStart = (e) => {
        if (!sheetEl.classList.contains('open')) return;
        const touch = e.touches ? e.touches[0] : e;
        // התחל גרירה רק כשנוגעים ב-handle או בחלק העליון של ה-sheet (כדי לא להפריע לגלילה פנימית)
        const handle = sheetEl.querySelector('.sheet-handle');
        const rect = sheetEl.getBoundingClientRect();
        const isHandle = handle && handle.contains(e.target);
        const isTopArea = (touch.clientY - rect.top) < 48;
        // אם ה-sheet גלול פנימה למטה — אל תאפשר גרירה מאזור התוכן
        if (!isHandle && !isTopArea) return;
        if (sheetEl.scrollTop > 0 && !isHandle) return;
        startY = touch.clientY;
        currentY = startY;
        dragging = true;
        sheetEl.classList.add('dragging');
    };

    const onMove = (e) => {
        if (!dragging) return;
        const touch = e.touches ? e.touches[0] : e;
        currentY = touch.clientY;
        const dy = Math.max(0, currentY - startY); // רק כיוון מטה
        sheetEl.style.transform = `translateY(${dy}px)`;
    };

    const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        sheetEl.classList.remove('dragging');
        const dy = Math.max(0, currentY - startY);
        sheetEl.style.transform = '';
        if (dy > DISMISS) {
            try { closer(); } catch (err) {}
            haptic('warning');
        }
    };

    sheetEl.addEventListener('touchstart', onStart, { passive: true });
    sheetEl.addEventListener('touchmove',  onMove,  { passive: true });
    sheetEl.addEventListener('touchend',   onEnd,   { passive: true });
    sheetEl.addEventListener('touchcancel', onEnd,  { passive: true });
}

// מחבר drag-dismiss לכל ה-bottom sheets הקיימים. רץ פעם אחת ב-DOMContentLoaded.
function _initAllSheetsDrag() {
    const sheets = [
        { id: 'sheet-modal',                closer: () => (typeof closeDayDrawer === 'function') && closeDayDrawer() },
        { id: 'analytics-settings-sheet',   closer: () => (typeof closeAnalyticsSettings === 'function') && closeAnalyticsSettings() },
        { id: 'hero-settings-sheet',        closer: () => (typeof closeHeroSettings === 'function') && closeHeroSettings() },
        { id: 'micro-sort-sheet',           closer: () => (typeof closeMicroSortSheet === 'function') && closeMicroSortSheet() },
        { id: 'alias-sheet',                closer: () => (typeof closeAliasSheet === 'function') && closeAliasSheet() },
        { id: 'workout-plan-sheet',         closer: () => closePlanSheet() },
        // עורך התוכניות v2
        { id: 'ed-ex-sheet',                closer: () => (typeof edCloseSheets === 'function') && edCloseSheets() },
        { id: 'ed-cl-sheet',                closer: () => (typeof edCloseSheets === 'function') && edCloseSheets() },
        { id: 'ed-add-sheet',               closer: () => (typeof edCloseSheets === 'function') && edCloseSheets() },
        { id: 'ed-plan-sheet',              closer: () => (typeof edCloseSheets === 'function') && edCloseSheets() },
        { id: 'range-copy-sheet',           closer: () => (typeof closeRangeSheet === 'function') && closeRangeSheet() },
        { id: 'set-rec-sheet',              closer: () => dismissAIRecommendation() },
        { id: 'fd-add-sheet',               closer: () => (typeof closeFoodAdd === 'function') && closeFoodAdd() },
        { id: 'fd-portion-sheet',           closer: () => (typeof closeFoodPortion === 'function') && closeFoodPortion() },
        { id: 'fd-meal-sheet',              closer: () => (typeof closeFoodMeal === 'function') && closeFoodMeal() },
    ];
    sheets.forEach(s => {
        const el = document.getElementById(s.id);
        if (el) _initSheetDragDismiss(el, s.closer);
    });
}

// ─── USER PROFILE — Avatar ב-header + פרופיל בהגדרות (v17.11) ──────────────

// מרנדר את ה-avatar בכל החזיתות: כפתור ה-header, תצוגת ההגדרות, וברכת מסך הבית.
// שרשרת fallback: תמונה → מונוגרמה (אות ראשונה מהשם) → צללית ריקה.
function renderUserAvatar() {
    const prefs  = StorageManager.getAnalyticsPrefs();
    const name   = (prefs.name || '').trim();
    const avatar = prefs.avatar || '';

    const silhouetteSVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgba(174,174,178,0.7)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';

    ['header-avatar', 'stg-avatar-preview'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('monogram', 'empty');
        if (avatar) {
            const img = document.createElement('img');
            img.alt = 'פרופיל';
            img.src = avatar;
            el.replaceChildren(img);
        } else if (name) {
            el.classList.add('monogram');
            el.textContent = name.charAt(0);
        } else {
            el.classList.add('empty');
            el.innerHTML = silhouetteSVG;
        }
    });

    // ברכה אישית בכרטיס הבית
    const greet = document.getElementById('hero-greeting');
    if (greet) greet.textContent = name ? `מוכן לאימון, ${name}?` : 'מוכן לאימון?';

    // סנכרון שדות סקשן הפרופיל בהגדרות
    const inp = document.getElementById('stg-profile-name');
    if (inp && document.activeElement !== inp) inp.value = name;
    const rm = document.getElementById('stg-avatar-remove');
    if (rm) rm.style.display = avatar ? '' : 'none';
}

// קליטת קובץ תמונה: crop ריבועי מרכזי → 192×192 → JPEG dataURL (~20KB) → analyticsPrefs.avatar.
// (v17.14: הוגדל מ-128 — בתצוגת 56px על מסך 3x נדרשים 168px פיזיים כדי להישאר חד.)
// נשמר בתוך analyticsPrefs כדי לרכוב חינם על סנכרון הענן (saveConfigToCloud שולח prefs שלם).
function handleAvatarUpload(input) {
    const file = input.files && input.files[0];
    input.value = '';   // מאפשר בחירה חוזרת של אותו קובץ
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => showAlert('שגיאה בקריאת הקובץ.');
    reader.onload = e => {
        const img = new Image();
        img.onerror = () => showAlert('קובץ התמונה לא נתמך.');
        img.onload = () => {
            try {
                const SIZE = 192;
                const canvas = document.createElement('canvas');
                canvas.width = SIZE; canvas.height = SIZE;
                const side = Math.min(img.naturalWidth, img.naturalHeight);
                const sx = (img.naturalWidth  - side) / 2;
                const sy = (img.naturalHeight - side) / 2;
                canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
                const prefs = StorageManager.getAnalyticsPrefs();
                prefs.avatar = canvas.toDataURL('image/jpeg', 0.85);
                StorageManager.saveAnalyticsPrefs(prefs);
                renderUserAvatar();
                haptic('success');
            } catch (err) {
                showAlert('שגיאה בעיבוד התמונה: ' + err.message);
            }
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function removeUserAvatar() {
    const prefs = StorageManager.getAnalyticsPrefs();
    delete prefs.avatar;
    StorageManager.saveAnalyticsPrefs(prefs);
    renderUserAvatar();
    haptic('light');
}

// שמירת שם מסקשן הפרופיל — כותב לאותו prefs.name של "שם המתאמן" בהגדרות האנליטיקה
function saveProfileName(value) {
    const prefs = StorageManager.getAnalyticsPrefs();
    prefs.name = (value || '').trim();
    StorageManager.saveAnalyticsPrefs(prefs);
    renderUserAvatar();
}

// גשר כבוי מוצג מקופל (שורת טוגל בלבד) — רץ בפתיחת ההגדרות ובכל שינוי טוגל גשר
function _syncBridgeCollapse() {
    document.querySelectorAll('.bridge-toggle').forEach(t => {
        const grp = t.closest('.settings-group');
        if (grp) grp.classList.toggle('bridge-off', !t.checked);
    });
}

// refreshAllBridgeStatus — מאכלס מחדש את כל שדות/סטטוסי הגשרים מהאחסון.
// למה זה נחוץ בנפרד מ-openSettings: ב-PWA של iOS הורדת קובץ (גיבוי מלא) מנווטת
// את ה-webview החוצה, ובחזרה הטופס נבנה מחדש **ריק** — הערכים עדיין באחסון,
// אבל המסך מציג שדות ריקים וזה נראה כאילו המפתחות נמחקו. מסך ההגדרות כבר פתוח,
// כך ש-openSettings לא ייקרא שוב — ולכן מרעננים גם בחזרה לפרונט.
function refreshAllBridgeStatus() {
    ['updateFirebaseStatus', 'updateAIStatus',
     'updateMfpBridgeStatus', 'updateHealthBridgeStatus', 'updateWatchBridgeStatus',
     'updateBackupBridgeStatus', 'updateWidgetBridgeStatus', 'updatePhotoBridgeStatus', '_cdRefreshSettings']
        .forEach(name => {
            try { const fn = window[name]; if (typeof fn === 'function') fn(); }
            catch (e) { console.warn('GymPro: bridge status refresh failed', name, e); }
        });
    _syncBridgeCollapse();
}

function openSettings() {
    if (isWorkoutMinimized()) return;   // הכפתור מוסתר; הגנה כפולה
    navigate('ui-settings');
    renderUserAvatar();
    refreshAllBridgeStatus();
    if (typeof updateBodyProfileStatus === 'function') updateBodyProfileStatus();
    _renderNutritionalToggle();
    _renderMainTMSettings();
    if (typeof syncLiveModeToggle === 'function') syncLiveModeToggle();
    if (typeof syncHomeCardToggle === 'function') syncHomeCardToggle();
    if (typeof syncThemePicker === 'function') syncThemePicker();
    if (typeof syncDesignPicker === 'function') syncDesignPicker();
    if (typeof syncMacroSplitSetting === 'function') syncMacroSplitSetting();
    const _st = document.getElementById('sound-toggle');
    if (_st) _st.checked = soundEnabled;
    const _cst = document.getElementById('cardio-sound-settings-toggle');
    if (_cst) _cst.checked = _cardioSoundOn();
    switchSettingsTab('general');   // תמיד נפתח על לשונית "כללי"
}

// מעבר בין לשוניות ההגדרות (בורר קבוצות-על). btn אופציונלי — אם חסר, מסומן לפי data-attr.
function switchSettingsTab(name, btn) {
    document.querySelectorAll('#ui-settings .stg-tab').forEach(b =>
        b.classList.toggle('active', btn ? b === btn : b.dataset.stgTab === name));
    document.querySelectorAll('#ui-settings .stg-panel').forEach(p =>
        p.classList.toggle('active', p.dataset.stgPanel === name));
    if (typeof haptic === 'function') haptic('light');
}

// ─── NUTRITIONAL STATE ─────────────────────────────────────────────────────

function _renderNutritionalToggle() {
    const nutri = StorageManager.getNutritionalState();
    document.querySelectorAll('#nutri-toggle .nutri-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.state === nutri.state);
    });
    // ג4: מעבר פאזה מדליק מיד את נקודת התזכורת על כפתור המאמן (סעיף היעד בפרופיל דורש רענון)
    if (typeof _refreshProfileReviewBadge === 'function') _refreshProfileReviewBadge();
    const metaEl = document.getElementById('nutri-meta');
    if (metaEl) metaEl.textContent = nutri.startDate
        ? `במצב מאז ${nutri.startDate} (${_daysInState(nutri.startDate)} ימים)`
        : 'קבע תאריך תחילת מצב';
    const _ap = getAnalyticsPrefs();
    [['macro-target-p', 'proteinTarget'], ['macro-target-c', 'carbsTarget'], ['macro-target-f', 'fatTarget'],
     ['macro-target-fb', 'fiberTarget']].forEach(([id, key]) => {
        const el = document.getElementById(id); if (el) el.value = _ap[key] || '';
    });
    _syncKcalTargetUI(_ap);
    const capEl = document.getElementById('cut-cap-main-toggle');
    if (capEl) capEl.checked = getAnalyticsPrefs().cutCapMainSets !== false;   // ברירת מחדל: דלוק
}

// ─── TM — תרגילי MAIN ──────────────────────────────────────────────────────
// _displayTM — TM להצגה לתרגיל: עדיפות לערך שבו בוצע בפועל בסשן הנוכחי,
// נפילה לערך המוגדר בהגדרות (לתרגילים שעדיין לא בוצעו בסשן). null = אין TM כלל.
function _displayTM(exName) {
    if (state.rmUsed && state.rmUsed[exName] != null) return state.rmUsed[exName];
    return StorageManager.getExerciseTM(exName);
}

// בודק אם תרגיל מתוייג MAIN בתוכנית הפעילה כרגע (לתצוגת TM בחלונות יומן/היסטוריה).
function _isMainExInCurrentWorkout(exName) {
    if (!state.type || !state.workouts || !state.workouts[state.type]) return false;
    return state.workouts[state.type].some(item => item.isMain && item.type !== 'cluster' && item.name === exName);
}

// אוסף את שמות כל תרגילי ה-MAIN הייחודיים מכל התוכניות הקיימות (state.workouts).
function _getAllMainExerciseNames() {
    const names = [];
    if (state.workouts) {
        Object.keys(state.workouts).forEach(wName => {
            (state.workouts[wName] || []).forEach(item => {
                // v19.21.1: גם תרגילים נגזרים — ה-TM שלהם נשמר באותו מאגר
                // v19.22: נגזר מקושר (tmFrom) — אין לו TM משלו; עורכים את ה-TM של המקור
                const linked = item.tmDerived && item.tmDerived.tmFrom;
                if ((item.isMain || (item.tmDerived && !linked)) && item.type !== 'cluster' && !names.includes(item.name)) names.push(item.name);
            });
        });
    }
    return names;
}

// _renderMainTMSettings — מציג שדה TM לכל תרגיל-מיין בהגדרות. TM מוגדר = דילוג
// אוטומטי על מסך הזנת 1RM בתחילת התרגיל (confirmExercise).
function _renderMainTMSettings() {
    const container = document.getElementById('main-tm-settings-list');
    if (!container) return;
    const names = _getAllMainExerciseNames();
    if (!names.length) {
        container.innerHTML = '<div class="stg-nutri-hint">אין תרגילי MAIN או נגזרים מ-TM באף תוכנית.</div>';
        return;
    }
    const tms = StorageManager.getAllExerciseTMs();
    container.innerHTML = names.map(name => `
        <div class="stg-ai-field">
            <label class="stg-ai-label">${escapeHtml(name)}</label>
            <input type="number" inputmode="decimal" step="2.5" min="0" class="stg-ai-input main-tm-input"
                data-ex-name="${escapeHtml(name)}"
                placeholder="ללא TM — הזנת 1RM ידנית"
                value="${tms[name] != null ? tms[name] : ''}">
        </div>`).join('');
    container.querySelectorAll('.main-tm-input').forEach(inp => {
        inp.addEventListener('change', () => saveMainExerciseTM(inp.dataset.exName, inp.value));
    });
}

function saveMainExerciseTM(exName, val) {
    const trimmed = String(val == null ? '' : val).trim();
    const num = trimmed === '' ? null : parseFloat(trimmed);
    StorageManager.saveExerciseTM(exName, (num != null && !isNaN(num) && num > 0) ? num : null);
    if (typeof haptic === 'function') haptic('light');
}

// _macroTargetKcal — קלוריות נגזרות מיעדי המאקרו: חלבון×4 + פחמימה×4 + שומן×9.
function _macroTargetKcal(p) {
    return Math.round((Number(p.proteinTarget) || 0) * 4 + (Number(p.carbsTarget) || 0) * 4 + (Number(p.fatTarget) || 0) * 9);
}

// _syncKcalTargetUI — מסנכרן את שדה הקלוריות ואת תווית המצב (מחושב/ידני).
function _syncKcalTargetUI(p) {
    p = p || getAnalyticsPrefs();
    const inp = document.getElementById('nutri-target-input');
    if (inp && document.activeElement !== inp) inp.value = p.kcalTarget || '';
    const tag = document.getElementById('nutri-target-mode');
    if (tag) {
        const hasMacro = ((Number(p.proteinTarget) || 0) + (Number(p.carbsTarget) || 0) + (Number(p.fatTarget) || 0)) > 0;
        if (p.kcalTargetManual && p.kcalTarget) { tag.textContent = 'ידני'; tag.className = 'nutri-target-mode manual'; }
        else if (hasMacro && p.kcalTarget) { tag.textContent = 'מחושב'; tag.className = 'nutri-target-mode auto'; }
        else { tag.textContent = ''; tag.className = 'nutri-target-mode'; }
    }
}

// snapshot היעדים הנוכחיים — נלכד לפני המוטציה ומוזן ל-recordTargetChange (לוג אפקטיבי-מתאריך)
function _targetsOf(p) {
    return { kcal: p.kcalTarget || null, p: p.proteinTarget || null, c: p.carbsTarget || null, f: p.fatTarget || null, fb: p.fiberTarget || null };
}

// saveKcalTarget — היעד הקלורי היומי. ערך מפורש = דריסה ידנית (גם אם לא תואם למאקרו).
// ריק = ביטול הדריסה וחזרה לחישוב אוטומטי מהמאקרו (אם הוגדר).
function saveKcalTarget(val) {
    const p = getAnalyticsPrefs();
    const prev = _targetsOf(p);
    const trimmed = String(val == null ? '' : val).trim();
    if (trimmed === '') {
        p.kcalTargetManual = false;
        const kc = _macroTargetKcal(p);
        p.kcalTarget = kc > 0 ? kc : null;
    } else {
        const n = parseInt(trimmed, 10);
        if (n > 0) { p.kcalTarget = n; p.kcalTargetManual = true; }
        else { p.kcalTarget = null; p.kcalTargetManual = false; }
    }
    saveAnalyticsPrefs(p);
    StorageManager.recordTargetChange(prev);   // v16.91: שינוי יעד חל מהיום והלאה — העבר מקובע
    _syncKcalTargetUI(p);
    if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
    haptic('light');
}

// saveMacroTarget — יעד מאקרו יומי (גרם) ליומן המזון. ריק/0 = ללא יעד.
// כל עוד אין דריסה ידנית — הקלוריות מחושבות אוטומטית מהמאקרו.
function saveMacroTarget(key, val) {
    const p = getAnalyticsPrefs();
    const prev = _targetsOf(p);
    const n = parseInt(val, 10);
    p[key] = n > 0 ? n : null;
    if (!p.kcalTargetManual) {
        const kc = _macroTargetKcal(p);
        p.kcalTarget = kc > 0 ? kc : null;
    }
    saveAnalyticsPrefs(p);
    StorageManager.recordTargetChange(prev);   // v16.91: שינוי יעד חל מהיום והלאה — העבר מקובע
    _syncKcalTargetUI(p);
    if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
    haptic('light');
}

// ── עורך "יעדים לפי תאריך" (v16.92) — תיקוני עבר ללוג היעדים ─────────────────
// עריכת עבר בלבד (< היום): "מהיום ואילך" נשאר בשדות הרגילים — מקור אמת יחיד ל"עכשיו".
function openTargetHistorySheet() {
    _renderTargetHistoryList();
    const d = document.getElementById('th-date');
    if (d) {
        d.max = _addDays(_blTodayStr(), -1);   // עד אתמול
        d.value = '';
    }
    ['th-kcal', 'th-p', 'th-c', 'th-f', 'th-fb'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    _thKcalManual = false;
    _thSyncKcalMode();
    document.getElementById('target-history-overlay').style.display = 'block';
    document.getElementById('target-history-sheet').classList.add('open');
    haptic('light');
}

function closeTargetHistorySheet() {
    document.getElementById('target-history-overlay').style.display = 'none';
    document.getElementById('target-history-sheet').classList.remove('open');
}

// ─── ייצוא/ייבוא מתקדם ───────────────────────────────────────────────────────
function openAdvancedIOSheet() {
    document.getElementById('advanced-io-overlay').style.display = 'block';
    document.getElementById('advanced-io-sheet').classList.add('open');
    haptic('light');
}

function closeAdvancedIOSheet() {
    document.getElementById('advanced-io-overlay').style.display = 'none';
    document.getElementById('advanced-io-sheet').classList.remove('open');
}

// ─── גיבוי/שחזור ענן מאוחדים ─────────────────────────────────────────────────
// עד v17.81 היו כאן שלושה כפתורי "גבה" נפרדים (היסטוריה/קונפיג/AI) + "העלה הכל",
// כשבפועל **כל אחד מהם** כבר גיבה את ארבעת המסמכים — כפילות משאריות גרסאות.
// ובצד השחזור היה הפוך: שלושה שחזורים חלקיים ואף כפתור אחד ל-restoreAllFromCloud
// שכבר הייתה כתובה. עכשיו: כפתור אחד לכל כיוון.
async function backupAllToCloud() {
    if (!FirebaseManager.isConfigured()) { showAlert('Firebase לא מוגדר. הגדר חיבור תחילה.'); return; }
    // הגנת ענן (הועברה לכאן מ-uploadAllToCloud שהוסרה): לא מעלים ממכשיר ריק —
    // אחרת התקנה טרייה הייתה דורסת גיבוי ענן קיים. מכשיר עם דאטה = מקור אמת.
    if (StorageManager._dbSuspect) { showAlert('הגיבוי לענן לא בוצע: ' + StorageManager.dbSuspectReason() + ' טען מחדש את האפליקציה, או שחזר את התוכניות מגיבוי (ייבוא תבנית).'); return; }
    const hasData = (StorageManager.getArchive().length > 0) || (StorageManager.getBodyLog().length > 0) ||
                    (StorageManager.getFoodDb().length > 0) || (StorageManager.getNutritionDaily().length > 0);
    if (!hasData) { showAlert('אין נתונים מקומיים להעלאה — בוטל כדי לא לדרוס את הגיבוי בענן.'); return; }
    if (!FirebaseManager._isSyncArmed() && !await _confirmReplaceCloud()) return;
    FirebaseManager._armSync();
    showCloudToast('מגבה לענן…', true, 'pending');
    const stores = ['archive', 'config', 'raw', 'ai'];
    const results = await Promise.all(stores.map(s => FirebaseManager[FirebaseManager._SYNC_FNS[s]]()));
    const failed = stores.filter((s, i) => !results[i]);
    if (!failed.length) dismissCloudSyncBanner();
    if (typeof updateFirebaseStatus === 'function') updateFirebaseStatus();
    showAlert(!failed.length ? 'כל הנתונים גובו לענן!' : 'הגיבוי לענן לא הושלם:\n' +
        failed.map(s => `${FirebaseManager.SIZE_STORE_LABELS[s]} — ${FirebaseManager.describeSyncFailure(s)}`).join('\n'));
}

// _confirmReplaceCloud — מכשיר שהסנכרון שלו אינו פעיל (טרם שוחזר, או שהשחזור לא הושלם):
// אם בענן כבר יש גיבוי, "גבה" מחליף אותו רק אחרי אישור שמראה מה יש בכל צד.
async function _confirmReplaceCloud() {
    let cloud;
    try { cloud = await FirebaseManager._cloudBackupInfo(); }
    catch (e) { showAlert(`הגיבוי לענן לא בוצע: ${e.message}.`); return false; }
    if (!cloud) return true;
    return new Promise(done => showConfirm(
        `בענן יש גיבוי מ-${StorageManager._fmtWhen(cloud.at)} עם ${cloud.workouts} אימונים, ובמכשיר יש ${StorageManager.getArchive().length}.\n\nלהחליף את הגיבוי שבענן במה שבמכשיר?`,
        () => done(true), () => done(false)));
}

function restoreAllFromCloud() {
    if (!FirebaseManager.isConfigured()) { showAlert('Firebase לא מוגדר. הגדר חיבור תחילה.'); return; }
    // Promise שנפתר רק בסוף השחזור (או בביטול) — כדי ש-runBusy יחזיק את הכפתור נעול
    return new Promise(done => showConfirm('לשחזר את כל הנתונים מהענן? הנתונים במכשיר יוחלפו בגרסה שבענן.\n\nגיבוי של המצב הנוכחי יירד אוטומטית לפני כן.', () => {
        // רשת ביטחון: צילום המצב הנוכחי לקובץ לפני שדורסים אותו
        try { StorageManager.exportFullBackup(); } catch (e) {}
        showCloudToast('מושך מהענן…', true, 'pending');
        // נזרק רק לפני שנכתב משהו למכשיר — לכן "לא השתנו" נכון תמיד
        FirebaseManager.restoreAllFromCloud()
            .then(res => showAlert(FirebaseManager.describeRestore(res), () => { reloadApp(); }),
                  e => showAlert(`השחזור מהענן נכשל: ${e.message}. הנתונים במכשיר לא השתנו.`))
            .then(done, done);
    }, done));
}

function _renderTargetHistoryList() {
    const box = document.getElementById('th-list');
    if (!box) return;
    const hist = StorageManager.getTargetHistory().slice().sort((a, b) => a.date < b.date ? 1 : -1);   // חדש→ישן
    if (!hist.length) {
        box.innerHTML = '<p class="sub-text">אין רשומות — כל ימי העבר מציגים את היעד הנוכחי.</p>';
        return;
    }
    const fmtD = d => { const p = d.split('-'); return `${p[2]}.${p[1]}.${p[0]}`; };
    box.innerHTML = hist.map(h => {
        const macros = (h.p || h.c || h.f)
            ? ` · <i class="macro-p">ח ${h.p || 0}</i> <i class="macro-c">פ ${h.c || 0}</i> <i class="macro-f">ש ${h.f || 0}</i>` : '';
        const fiber = h.fb ? ` · <i>סיבים ${h.fb}</i>` : '';
        return `<div class="th-row">
            <div class="th-row-main">
                <span class="th-row-date">החל מ-${fmtD(h.date)}</span>
                <span class="th-row-vals">${h.kcal ? h.kcal.toLocaleString('he-IL') + ' קק"ל' : 'ללא יעד קלורי'}${macros}${fiber}</span>
            </div>
            <button class="th-row-btn" onclick="thEditEntry('${h.date}')" aria-label="ערוך"><span class="material-symbols-outlined">edit</span></button>
            <button class="th-row-btn th-row-btn--del" onclick="thDeleteEntry('${h.date}')" aria-label="מחק"><span class="material-symbols-outlined">delete</span></button>
        </div>`;
    }).join('');
}

// ── מחשבון מאקרו→קלוריות בעורך (v16.94) — אותה סמנטיקה כמו השדות הראשיים ─────
// הקלוריות מחושבות אוטומטית (P×4+C×4+F×9) אלא אם הוזנו ידנית; מחיקה = חזרה לחישוב.
let _thKcalManual = false;
function _thMacroKcalCalc() {
    const g = id => Number((document.getElementById(id) || {}).value) || 0;
    return Math.round(g('th-p') * 4 + g('th-c') * 4 + g('th-f') * 9);
}
function _thSyncKcalMode() {
    const tag = document.getElementById('th-kcal-mode');
    if (!tag) return;
    const el = document.getElementById('th-kcal');
    const hasKcal = el && String(el.value).trim() !== '';
    if (!hasKcal) { tag.textContent = ''; tag.className = 'nutri-target-mode'; return; }
    tag.textContent = _thKcalManual ? 'ידני' : 'מחושב';
    tag.className = 'nutri-target-mode ' + (_thKcalManual ? 'manual' : 'auto');
}
function _thMacroInput() {
    if (!_thKcalManual) {
        const kc = _thMacroKcalCalc();
        const el = document.getElementById('th-kcal');
        if (el) el.value = kc > 0 ? kc : '';
    }
    _thSyncKcalMode();
}
function _thKcalInput(v) {
    if (String(v == null ? '' : v).trim() === '') { _thKcalManual = false; _thMacroInput(); return; }   // ריק = אוטומטי
    _thKcalManual = true;
    _thSyncKcalMode();
}

// מילוי הטופס מרשומה קיימת לעריכה (שמירה = upsert על אותו תאריך)
function thEditEntry(date) {
    const h = StorageManager.getTargetHistory().find(x => x.date === date);
    if (!h) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    set('th-date', h.date); set('th-kcal', h.kcal); set('th-p', h.p); set('th-c', h.c); set('th-f', h.f); set('th-fb', h.fb);
    // מצב המחשבון לפי הרשומה: קלוריות ≠ מחושב-מהמאקרו ⇒ הן היו ידניות
    const calc = Math.round((h.p || 0) * 4 + (h.c || 0) * 4 + (h.f || 0) * 9);
    _thKcalManual = !!(h.kcal && h.kcal !== calc);
    _thSyncKcalMode();
    haptic('light');
}

function thSaveEntry() {
    const date = (document.getElementById('th-date').value || '').trim();
    if (!date) { showAlert('בחר תאריך.'); return; }
    if (date >= StorageManager._todayStr()) { showAlert('העורך מתקן עבר בלבד — ליעד מהיום ואילך השתמש בשדות הרגילים.'); return; }
    const num = id => { const n = parseInt(document.getElementById(id).value, 10); return n > 0 ? n : null; };
    const entry = { date, kcal: num('th-kcal'), p: num('th-p'), c: num('th-c'), f: num('th-f'), fb: num('th-fb') };
    if (!entry.kcal && !entry.p && !entry.c && !entry.f && !entry.fb) { showAlert('הזן לפחות ערך אחד (או מחק את הרשומה במקום).'); return; }
    StorageManager.upsertTargetEntry(entry);
    _renderTargetHistoryList();
    ['th-date', 'th-kcal', 'th-p', 'th-c', 'th-f', 'th-fb'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    _thKcalManual = false;
    _thSyncKcalMode();
    if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    haptic('success');
}

function thDeleteEntry(date) {
    showConfirm('למחוק את הרשומה? הימים שכוסו על-ידה יקבלו את הרשומה הקודמת (או את היעד הנוכחי אם אין).', () => {
        StorageManager.deleteTargetEntry(date);
        _renderTargetHistoryList();
        if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
        if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
        haptic('warning');
    });
}

function selectNutritionalState(state) {
    const current = StorageManager.getNutritionalState();
    // שמור על תאריך ההתחלה אם המצב לא השתנה — ספירת הימים נמדדת מהכניסה האמיתית לשלב,
    // ולא מתאפסת בכל לחיצה חוזרת על אותו pill.
    const keepDate = (current.state === state && current.startDate) ? current.startDate : undefined;
    StorageManager.setNutritionalState(state, keepDate);
    _renderNutritionalToggle();
    haptic('success');
}

// ── Wendler 5/3/1 — סכימת אחוזים/חזרות: מקור אמת יחיד ─────────────────────────
// מזין את applyRMAndStart (חישוב סטים בזמן ריצה), את updateRMDeltaRow (חישוב הפוך
// של RM מהמשקל הכבד ביותר בארכיון), ואת _buildWorkoutPlanSection (פירוט לפרומפט
// AI). amrapIdx = אינדקס הסט העליון (top-set) — מסומן ב-"+" בפלט למאמן.
const WENDLER_531_SCHEME = {
    1: { pct: [0.65, 0.75, 0.85, 0.75, 0.65],       reps: [5, 5, 5, 8, 10],     amrapIdx: 2 },
    2: { pct: [0.70, 0.80, 0.90, 0.80, 0.70, 0.70], reps: [3, 3, 3, 8, 10, 10], amrapIdx: 2 },
    3: { pct: [0.75, 0.85, 0.95, 0.85, 0.75, 0.75], reps: [5, 3, 1, 8, 10, 10], amrapIdx: 2 }
};

// ── Cut: הפחתת תרגילי מיין ל-4 סטים ──────────────────────────────────────────
// בקאט, תרגילי MAIN LIFT (isMain) מוגבלים ל-4 הסטים הראשונים (הכבדים) כדי לחתוך
// נפח/עייפות בלי לדלג ידנית. טוגל בהגדרות (דלוק כברירת מחדל), עוקף = כיבוי.
const CUT_MAIN_SET_CAP = 4;
function _cutCapMainActive() {
    try {
        if (StorageManager.getNutritionalState().state !== 'cut') return false;
        const p = (typeof getAnalyticsPrefs === 'function') ? getAnalyticsPrefs() : {};
        return p.cutCapMainSets !== false;   // ברירת מחדל: דלוק
    } catch (e) { return false; }
}
function toggleCutCapMainSets(on) {
    const p = getAnalyticsPrefs();
    p.cutCapMainSets = !!on;
    saveAnalyticsPrefs(p);
    haptic('light');
}

// _daysInState — מחשב ימים לפי חצות מקומית בשני הקצוות, כדי למנוע סטיית יום
// שנובעת מפרשנות UTC של מחרוזת "YYYY-MM-DD" מול שעון מקומי.
function _daysInState(startDate) {
    if (!startDate) return 0;
    const [y, m, d] = startDate.split('-').map(Number);
    if (!y || !m || !d) return 0;
    const start = new Date(y, m - 1, d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.round((today - start) / 86400000));
}

// ── Override ידני של תאריך תחילת המצב התזונתי (מסך משני) ──
function openNutriDateModal() {
    const n = StorageManager.getNutritionalState();
    const todayStr = StorageManager._todayStr(); // תאריך מקומי — לא UTC
    const input = document.getElementById('nutri-date-input');
    input.value = n.startDate || todayStr;
    input.max = todayStr; // אין משמעות לתאריך עתידי
    _renderNutritionLog();
    document.getElementById('nutri-date-modal').style.display = 'flex';
}

function closeNutriDateModal() {
    document.getElementById('nutri-date-modal').style.display = 'none';
}

function saveNutriDateOverride() {
    const val = document.getElementById('nutri-date-input').value;
    const todayStr = StorageManager._todayStr(); // תאריך מקומי — לא UTC
    if (!val) { showAlert('בחר תאריך.'); return; }
    if (val > todayStr) { showAlert('לא ניתן לבחור תאריך עתידי.'); return; }
    const n = StorageManager.getNutritionalState();
    StorageManager.setNutritionalState(n.state, val);
    _renderNutritionalToggle();
    closeNutriDateModal();
    haptic('success');
}

// getNutritionalContext — מחזיר string לשימוש ב-AI prompts.
// משמש את _updateAIContextBanner ויחומש ע"י requestAIRecommendation (Sprint 1c).
function getNutritionalContext() {
    const LBL = { cut: 'CUT', maintenance: 'MAINTENANCE', surplus: 'SURPLUS' };
    const n = StorageManager.getNutritionalState();
    const label = LBL[n.state] || 'MAINTENANCE';
    if (!n.startDate) return label;
    let ctx = `${label} (day ${_daysInState(n.startDate)})`;
    // פאזה קודמת — נותן ל-AI הקשר מגמה (ממה עברת ולכמה זמן)
    const log = StorageManager.getNutritionLog();
    if (log.length >= 2) {
        const last = log[log.length - 1];
        const prev = log[log.length - 2];
        const prevDays = Math.max(0, Math.round((last.startTs - prev.startTs) / 86400000));
        ctx += `, prev ${LBL[prev.state] || prev.state} ${prevDays}d`;
    }
    return ctx;
}

// getNutritionalContextVerbose — פורמט מפורש בעברית לסיכומי המאמן ולצ'אט (ב6א).
// מדגיש שהמצב הנוכחי הוא מקור האמת, ושפאזה קודמת הסתיימה ואינה בתוקף —
// כדי למנוע מהמודל לגלוש לתיאור פאזה שכבר הסתיימה (מקור טעות מרכזי).
// הפורמט הדחוס (getNutritionalContext) נשאר לבאנר ה-UI ולפרומפט המלצת הסט.
function getNutritionalContextVerbose() {
    const LBL = { cut: 'CUT', maintenance: 'MAINTENANCE', surplus: 'SURPLUS' };
    const n = StorageManager.getNutritionalState();
    const label = LBL[n.state] || 'MAINTENANCE';
    if (!n.startDate) return `מצב נוכחי: ${label}.`;
    let out = `מצב נוכחי: ${label} — החל מ-${n.startDate} (יום ${_daysInState(n.startDate)} במצב זה).`;
    const log = StorageManager.getNutritionLog();
    if (log.length >= 2) {
        const last = log[log.length - 1];
        const prev = log[log.length - 2];
        const prevDays = Math.max(0, Math.round((last.startTs - prev.startTs) / 86400000));
        out += `\nפאזה קודמת: ${LBL[prev.state] || prev.state}, נמשכה ${prevDays} ימים — הסתיימה ב-${last.startDate} ואינה בתוקף.`;
    }
    return out;
}

// _phaseLabelForEntry — תווית פאזה לאימון היסטורי (ב6ב): קודם ה-snapshot שנשמר
// ברשומה (nutritionalState), אחרת חישוב מהיומן לפי תאריך האימון, אחרת "לא תועד".
function _phaseLabelForEntry(item) {
    const LBL = { cut: 'CUT', maintenance: 'MAINTENANCE', surplus: 'SURPLUS' };
    let st = item && item.nutritionalState;
    if (!st && item && item.timestamp && typeof StorageManager.getNutritionStateOnDate === 'function') {
        const d = new Date(item.timestamp);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        st = StorageManager.getNutritionStateOnDate(iso);
    }
    return st ? (LBL[st] || String(st).toUpperCase()) : 'לא תועד';
}

// _taggedSummary — סיכום אימון היסטורי עם תיוג פאזה בראשו, להזרקה לפרומפטים.
function _taggedSummary(item) {
    if (!item || !item.summary) return '';
    return `[מצב תזונתי בזמן האימון: ${_phaseLabelForEntry(item)}]\n${item.summary}`;
}

// _renderNutritionLog — מצייר את ציר הזמן התזונתי בתוך מודאל "במצב מאז".
function _renderNutritionLog() {
    const cont = document.getElementById('nutri-log-list');
    if (!cont) return;
    const log = StorageManager.getNutritionLog();
    if (!log.length) { cont.innerHTML = '<div class="nutri-log-empty">אין היסטוריה עדיין</div>'; return; }
    const LBL = { cut: 'Cut', maintenance: 'Maintenance', surplus: 'Surplus' };
    const now = Date.now();
    const rows = log.map((e, i) => {
        const endTs = (i < log.length - 1) ? log[i + 1].startTs : now;
        const days = Math.max(0, Math.round((endTs - e.startTs) / 86400000));
        return { state: e.state, startDate: e.startDate, days, isCurrent: i === log.length - 1 };
    }).reverse(); // מהחדש לישן
    cont.innerHTML = rows.map(r => `
        <div class="nutri-log-row${r.isCurrent ? ' nutri-log-row--current' : ''}">
            <span class="nutri-log-dot nutri-log-dot--${r.state}"></span>
            <span class="nutri-log-state">${LBL[r.state] || r.state}</span>
            <span class="nutri-log-meta">${r.startDate} · ${r.days} ימים${r.isCurrent ? ' · נוכחי' : ''}</span>
        </div>`).join('');
}

// ─── WORKOUT PLAN SHEET ────────────────────────────────────────────────────

function openWorkoutPlanSheet(workoutName) {
    const workoutList = state.workouts[workoutName];
    if (!workoutList) return;

    const body = document.getElementById('workout-plan-sheet-body');
    let html = `
        <div class="plan-sheet-header">
            <div class="plan-sheet-title">תרגילים מתוכננים</div>
            <div class="plan-sheet-subtitle">${escapeHtml(workoutName)}</div>
        </div>`;

    let num = 0;
    workoutList.forEach(item => {
        if (item.type === 'cluster') {
            html += `<div class="plan-section-label">סבב (${item.rounds} פעמים)</div>`;
            item.exercises.forEach(ex => {
                num++;
                const exData = state.exercises.find(e => e.name === ex.name);
                const setsStr = _repRangeLabel(_repRangeOf(ex));   // סבב — מספר הסבבים בכותרת
                const muscles = exData ? (exData.muscles || []).join(', ') : '';
                html += `
                    <div class="plan-ex-item">
                        <div class="plan-ex-num">${num}</div>
                        <div class="plan-ex-dot dot-upcoming"></div>
                        <div class="plan-ex-info">
                            <div class="plan-ex-name">${escapeHtml(ex.name)} <span class="plan-ex-sets-str">${setsStr}</span></div>
                            ${muscles ? `<div class="plan-ex-meta">${muscles}</div>` : ''}
                        </div>
                    </div>`;
            });
        } else {
            num++;
            const isMain = item.isMain;
            const exData = state.exercises.find(e => e.name === item.name);
            const _rl = _repRangeLabel(_repRangeOf(item));
            const setsStr = isMain ? '1RM' : (item.sets > 0 ? `${item.sets}×${_rl}` : _rl);
            const muscles = exData ? (exData.muscles || []).join(', ') : '';
            html += `
                <div class="plan-ex-item ${isMain ? 'plan-main' : ''}">
                    <div class="plan-ex-num">${num}</div>
                    <div class="plan-ex-dot ${isMain ? 'dot-main' : 'dot-upcoming'}"></div>
                    <div class="plan-ex-info">
                        <div class="plan-ex-name">${escapeHtml(item.name)} <span class="plan-ex-sets-str">${setsStr}</span></div>
                        ${muscles ? `<div class="plan-ex-meta">${muscles}</div>` : ''}
                    </div>
                    <div class="plan-ex-right">
                        ${isMain ? '<span class="plan-main-badge">MAIN</span>' : ''}
                    </div>
                </div>`;
        }
    });

    body.innerHTML = html;
    // עריכת התוכנית ישירות ממסך השבוע — לא באמצע אימון (העורך עוקף את הזרימה)
    if (!state.workoutStartTime && typeof editWorkout === 'function') {
        const editBtn = document.createElement('button');
        editBtn.className = 'plan-sheet-edit';
        editBtn.textContent = 'ערוך תוכנית';
        editBtn.onclick = () => { closePlanSheet(); editWorkout(workoutName, 'ui-workout-type'); };
        body.appendChild(editBtn);
    }
    const closeBtn = document.createElement('button');
    closeBtn.className = 'plan-sheet-close';
    closeBtn.textContent = 'סגור';
    closeBtn.onclick = closePlanSheet;
    body.appendChild(closeBtn);

    document.getElementById('workout-plan-overlay').style.display = 'block';
    requestAnimationFrame(() => {
        document.getElementById('workout-plan-sheet').classList.add('open');
    });
    haptic('light');
}

function openCurrentPlanSheet() {
    if (!state.type || !state.workouts[state.type]) return;

    // שורה לכל תרגיל, לפי המשבצת ולא לפי שם: משבצת שעברנו — בוצעה, גם אם בוצע בה מחליף או סבב
    const rows = [];
    _sessionPlan().forEach((item, idx) => {
        if (item.type === 'cardio') return;
        const live = item.type === 'cluster' && idx === state.exIdx && state.clusterMode && !state.isExtraPhase ? state.activeCluster : null;
        const src = live || item;
        (item.type === 'cluster' ? (src.exercises || []) : [item]).forEach(ex => rows.push({
            item: src, ex, isDone: idx < state.exIdx || (item.type !== 'cluster' && state.completedExInSession.includes(ex.name)),
            here: idx === state.exIdx && !state.isInterruption
        }));
    });

    const setsCountMap = {};
    state.log.forEach(entry => {
        if (entry.skip || entry.drop) return;   // דרופ אינו סט נוסף — לא מקדם "סט X מתוך Y"
        setsCountMap[entry.exName] = (setsCountMap[entry.exName] || 0) + 1;
    });

    const doneCount = rows.filter(r => r.isDone).length;
    const totalCount = rows.length;

    const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    const body = document.getElementById('workout-plan-sheet-body');
    let html = `
        <div class="plan-sheet-header">
            <div class="plan-sheet-title">תרגילים באימון</div>
            <div class="plan-sheet-subtitle">${escapeHtml(state.type)}</div>
        </div>
        <div class="plan-progress-row">
            <span class="plan-progress-label">${doneCount} / ${totalCount} הושלמו</span>
            <div class="plan-progress-bg">
                <div class="plan-progress-fill" style="width:${progressPct}%"></div>
            </div>
        </div>`;

    let num = 0;
    let shownDone = false;
    let shownCurrent = false;
    let shownUpcoming = false;

    rows.forEach(({ item, ex, isDone, here }) => {
        num++;
        const exName = ex.name;
        const isCurrent = here && exName === state.currentExName && !isDone;
        const isMain = item.isMain && item.type !== 'cluster';
        const exData = state.exercises.find(e => e.name === exName);
        let totalSets = isMain
            ? (exData && exData.sets ? exData.sets.length : (item.sets || 0))
            : (item.type === 'cluster' ? (item.rounds || 1) : (item.sets || (exData && exData.sets ? exData.sets.length : 0)));
        // Cut: תצוגת תרגיל מיין מוגבלת ל-4 סטים — תואם את הקאפ בפועל
        if (isMain && totalSets > CUT_MAIN_SET_CAP && _cutCapMainActive()) totalSets = CUT_MAIN_SET_CAP;
        const doneSets = setsCountMap[exName] || 0;
        const muscles = exData ? (exData.muscles || []).join(', ') : '';
        const exTM = isMain ? _displayTM(exName) : null;
        const tmBadgeHtml = exTM != null ? `<span class="plan-tm-badge">TM ${exTM}kg</span>` : '';

        if (isDone && !shownDone) { html += `<div class="plan-section-label">הושלמו</div>`; shownDone = true; }
        if (isCurrent && !shownCurrent) { html += `<div class="plan-section-label">עכשיו</div>`; shownCurrent = true; }
        if (!isDone && !isCurrent && !shownUpcoming) { html += `<div class="plan-section-label">הבאים</div>`; shownUpcoming = true; }

        let dotClass = 'dot-upcoming';
        let itemClass = '';
        let rightHtml = '';

        if (isDone) {
            dotClass = 'dot-done';
            itemClass = 'plan-done';
            rightHtml = `<span class="plan-done-check"><span class="material-symbols-outlined">check</span></span><span class="plan-sets-done">${doneSets} סטים</span>`;
        } else if (isCurrent) {
            dotClass = 'dot-current';
            itemClass = 'plan-current';
            rightHtml = doneSets > 0
                ? `<span class="plan-sets-done">סט ${doneSets + 1}/${totalSets}</span>`
                : `<span class="plan-sets-done">${totalSets} סטים</span>`;
        } else {
            if (isMain) { dotClass = 'dot-main'; itemClass = 'plan-main'; }
            rightHtml = `<span class="plan-sets-done">${totalSets} סטים</span>`;
        }

        html += `
            <div class="plan-ex-item ${itemClass}">
                <div class="plan-ex-num">${num}</div>
                <div class="plan-ex-dot ${dotClass}"></div>
                <div class="plan-ex-info">
                    <div class="plan-ex-name ${isDone ? 'name-done' : ''}">${escapeHtml(exName)}</div>
                    ${muscles ? `<div class="plan-ex-meta">${muscles}</div>` : ''}
                </div>
                <div class="plan-ex-right">
                    ${isMain && !isDone ? `<span class="plan-main-badge">MAIN</span>${tmBadgeHtml}` : ''}
                    ${rightHtml}
                </div>
            </div>`;
    });

    body.innerHTML = html;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'plan-sheet-close';
    closeBtn.textContent = 'סגור';
    closeBtn.onclick = closePlanSheet;
    body.appendChild(closeBtn);

    document.getElementById('workout-plan-overlay').style.display = 'block';
    requestAnimationFrame(() => {
        document.getElementById('workout-plan-sheet').classList.add('open');
    });
    haptic('light');
}

function closePlanSheet() {
    document.getElementById('workout-plan-sheet').classList.remove('open');
    document.getElementById('workout-plan-overlay').style.display = 'none';
}

function updatePlanFloatBtn(screenId) {
    // נקה כפתורי תרגילים שהוזרקו בעבר
    document.querySelectorAll('.plan-tool-btn-row').forEach(el => el.remove());
    // הכפתור זמין דרך תפריט שלוש הנקודות בסטריפ — אין צורך בהזרקה למסך
}

// ─── WEEK / WORKOUT SELECTION ──────────────────────────────────────────────

function selectWeek(w) {
    if (_minBlocked()) return;
    state.week = w;
    // ברירת המחדל בכל כניסה לשבוע היא כוח — גם אם הפעם הקודמת הסתיימה באירובי
    if (typeof _workoutKindFilter !== 'undefined') _workoutKindFilter = 'strength';
    if (typeof renderWorkoutMenu === 'function') renderWorkoutMenu();
    navigate('ui-workout-type');
}

function selectWorkout(t) {
    // תוכנית אירובית — מסלול נפרד לגמרי (אין תרגילים, אין סטים, אין נפח)
    if (_minBlocked()) return;
    if (typeof isCardioWorkout === 'function' && isCardioWorkout(t)) { startCardio(t); return; }
    _minEndWorkout();
    state.type = t; state.exIdx = 0; state.log = []; state.derivedUsed = {};
    _resetSessionPlan();
    state.completedExInSession = []; state.isFreestyle = false; state.isExtraPhase = false; state.isInterruption = false;
    state.cardio = null;
    state.workoutStartTime = Date.now();
    state.sessionElapsedSecs = 0;
    state.clusterMode = false;
    _tmReviewAskedInSession = [];   // תזכורת ה-TM נשאלת פעם אחת לתרגיל בכל אימון
    startSessionTimer();
    checkFlow();
}

// ─── FLOW CONTROL (while-loop, no recursion) ───────────────────────────────

function checkFlow() {
    const workoutList = _sessionPlan();

    // מדלגים רק על תרגיל שבוצע בשמו. תחליף מכסה את המשבצת שבה בוצע בלבד — דילוג על
    // תרגיל מתוכנן אחר כי בוצע תחליף שלו היה מעלים אותו בלי הודעה.
    while (
        state.exIdx < workoutList.length &&
        workoutList[state.exIdx].type !== 'cluster' &&
        state.completedExInSession.includes(workoutList[state.exIdx].name)
    ) {
        state.exIdx++;
    }

    if (state.exIdx >= workoutList.length) {
        navigate('ui-ask-extra');
        StorageManager.saveSessionState();
        return;
    }

    const item = workoutList[state.exIdx];

    // פריט cardio במערך תוכנית כוח (תוכנית שסומנה מחדש) — אינו תרגיל, מדלגים
    if (item.type === 'cardio') { state.exIdx++; checkFlow(); return; }

    if (item.type === 'cluster') {
        state.clusterMode = true;
        state.activeCluster = deepClone(item);
        state.clusterIdx = 0;
        state.clusterRound = 1;
        state.lastClusterRest = 30;
        showConfirmScreen();
    } else {
        state.clusterMode = false;
        state.activeCluster = null;
        showConfirmScreen();
    }
}

// ─── CONFIRM SCREEN ────────────────────────────────────────────────────────

function showConfirmScreen(forceExName = null) {
    const counterDiv = document.getElementById('confirm-ex-counter');
    if (counterDiv) {
        const completed = state.completedExInSession.length;
        if (completed > 0 && !state.isFreestyle && !state.isExtraPhase && !state.isInterruption && !state.clusterMode) {
            counterDiv.innerHTML = `<span class="material-symbols-outlined inline-arrow">check</span> ${completed} תרגילים הושלמו`;
            counterDiv.style.display = 'block';
        } else {
            counterDiv.style.display = 'none';
        }
    }

    if (state.clusterMode && state.clusterIdx === 0 && !forceExName) {
        // מצב תצוגת מבוא לסבב — אפס currentEx כדי שconfirmExercise ידע שזה מסך המבוא
        state.currentEx = null;
        state.currentExName = '';

        // שם דינמי לפי כמות תרגילים: סופרסט (2) / ג'יאנט סט (3+) / סבב כללי
        const exCount = state.activeCluster.exercises.length;
        const headingName = exCount >= 3 ? "ג׳יאנט סט (Giant Set)"
                          : exCount === 2 ? "סופרסט (Superset)"
                          : "סבב / מעגל (Cluster)";
        document.getElementById('confirm-ex-name').innerText = headingName;
        document.getElementById('confirm-ex-eyebrow').innerText = 'הסבב הבא';
        document.getElementById('confirm-ex-config').innerHTML = `<span class="cf-pill">סבב ${state.clusterRound} מתוך ${state.activeCluster.rounds} · ${exCount} תרגילים</span>`;
        document.getElementById('confirm-ex-config').style.display = 'flex';
        document.getElementById('confirm-ex-target').style.display = 'none';

        const historyContainer = document.getElementById('history-container');
        // 4+ תרגילים → רשימה גלילה כדי שלא ידחפו את הכפתורים מחוץ למסך
        const scrollClass = exCount >= 4 ? ' cluster-intro-list--scroll' : '';
        let listHtml = `<div class="cluster-intro-list${scrollClass}">`;
        state.activeCluster.exercises.forEach((ex, i) => {
            const tag = String.fromCharCode(65 + i); // A, B, C...
            listHtml += `<div class="cluster-intro-row"><span class="cluster-intro-tag">${tag}</span><span class="cluster-intro-name">${escapeHtml(ex.name)}</span></div>`;
        });
        listHtml += `</div>`;
        historyContainer.innerHTML = listHtml;

        document.querySelector('.secondary-buttons-grid').style.display = 'none';
        document.getElementById('btn-skip-cluster').style.display = 'block';
        // רק לפני הסבב הראשון של סבב מהתוכנית: אחרי התוספת הסבב נבנה מחדש מהתוכנית (checkFlow)
        document.getElementById('btn-cluster-add').style.display = (state.clusterRound === 1 && !state.isExtraPhase) ? 'block' : 'none';
        navigate('ui-confirm');
        StorageManager.saveSessionState();
        return;
    }

    document.querySelector('.secondary-buttons-grid').style.display = 'grid';
    document.getElementById('btn-skip-cluster').style.display = 'none';
    document.getElementById('btn-cluster-add').style.display = 'none';

    let exName = forceExName;
    let currentPlanItem = null;

    if (!exName) {
        if (state.clusterMode) {
            currentPlanItem = state.activeCluster && state.activeCluster.exercises[state.clusterIdx];
        } else {
            currentPlanItem = _sessionPlan()[state.exIdx];
        }
        // exIdx מחוץ לטווח (חזרה ממסך "להוסיף תרגילים?") — לא לקרוס על .name
        // סבב שעוד לא נפתח (חזרה מתרגיל שהוסף לפניו) — checkFlow פותח אותו
        if (!currentPlanItem || (currentPlanItem.type === 'cluster' && !state.clusterMode)) { checkFlow(); return; }
        exName = currentPlanItem.name;
    } else {
        currentPlanItem = _planItemFor(exName);   // שם מפורש (החלפה, "חזור", שחזור) — היעדים עדיין חלים
    }

    const exData = state.exercises.find(e => e.name === exName);
    if (!exData) { showAlert("שגיאה: התרגיל לא נמצא במאגר."); return; }

    state.currentEx = deepClone(exData);
    state.currentExName = exData.name;

    if (currentPlanItem) {
        _applyPlanItem(currentPlanItem);
    }

    document.getElementById('confirm-ex-name').innerText = exData.name;
    const configDiv = document.getElementById('confirm-ex-config');
    const eyebrow = document.getElementById('confirm-ex-eyebrow');
    const planList = _rawPlan();
    const isPlanFlow = !!currentPlanItem && !state.clusterMode && !state.isFreestyle && !state.isExtraPhase && !state.isInterruption;
    eyebrow.innerText = isPlanFlow ? `התרגיל הבא · ${state.exIdx + 1} מתוך ${planList.length}` : 'התרגיל הבא';

    const tmNow = (currentPlanItem && currentPlanItem.isMain && !state.clusterMode) ? _displayTM(exName) : null;
    if (state.clusterMode) {
        configDiv.innerHTML = `<span class="cf-pill">חלק מסבב · ${state.clusterRound}/${state.activeCluster.rounds}</span>`;
        configDiv.style.display = 'flex';
    } else if (currentPlanItem && currentPlanItem.tmDerived && !currentPlanItem.isMain && state.derivedUsed && state.derivedUsed[exName]) {
        const d = state.derivedUsed[exName];
        const ofTxt = d.from ? ` · מקור: <span dir="ltr">${escapeHtml(d.from)}</span>` : '';
        configDiv.innerHTML = `<span class="cf-pill cf-pill--der">נגזר · ${d.pct}% מ-TM ${d.tm != null ? `<span dir="ltr">${d.tm}kg</span>` : '— אין TM מוגדר'}${ofTxt}</span>`;
        configDiv.style.display = 'flex';
    } else if (currentPlanItem && currentPlanItem.isMain) {
        configDiv.innerHTML = `<span class="cf-pill cf-pill--main"><span dir="ltr">MAIN</span> · ${tmNow != null ? `<span dir="ltr">TM ${tmNow}kg</span>` : 'בלי TM מוגדר'}</span>`;
        configDiv.style.display = 'flex';
    } else {
        configDiv.innerHTML = '';
        configDiv.style.display = 'none';
    }

    const swapBtn = document.getElementById('btn-swap-confirm');
    const addBtn = document.getElementById('btn-add-exercise');

    if (!state.isFreestyle && !state.isExtraPhase && !state.isInterruption) {
        swapBtn.style.visibility = 'visible';
        addBtn.style.visibility = 'visible';
    } else {
        swapBtn.style.visibility = 'hidden';
        addBtn.style.visibility = 'hidden';
    }

    const historyContainer = document.getElementById('history-container');
    historyContainer.innerHTML = "";
    const performances = (typeof getLastPerformances === 'function') ? getLastPerformances(exName, 5) : [];

    // כרטיס "היום" — רק לתרגיל מהתוכנית (לא סבב/חופשי/הוספה)
    const targetEl = document.getElementById('confirm-ex-target');
    if (isPlanFlow) {
        const wk = parseInt(state.week);
        const derNow = state.derivedUsed && state.derivedUsed[exName];
        const itemForCard = (derNow && derNow.w != null && !currentPlanItem.isMain)
            ? Object.assign({}, currentPlanItem, { targetWeight: derNow.w, weightMode: 'kg' }) : currentPlanItem;
        const model = _confirmTargetModel(itemForCard, {
            tm: tmNow,
            scheme: WENDLER_531_SCHEME[wk] || WENDLER_531_SCHEME[1],
            cutCap: _cutCapMainActive() ? CUT_MAIN_SET_CAP : null,
            restSec: currentPlanItem.restTime || exData.restTime || 90,
            rangeLabel: _repRangeLabel(_repRangeOf(currentPlanItem))
        });
        const top = performances.length ? _histTopSet(performances[0].sets) : null;
        // טווח כמו "8–12" — בתוך טקסט RTL הוא מתהפך ל-"12–8" בלי עטיפת ltr
        const rl = _repRangeLabel(_repRangeOf(currentPlanItem));
        const lineHtml = rl ? model.line.replace(rl, `<span dir="ltr">${rl}</span>`) : model.line;
        targetEl.innerHTML = `
            <div class="cf-lbl"><span>היום</span><span>מנוחה ${_fmtRest(model.rest)}</span></div>
            <div class="cf-target">${model.big != null ? `<b>${model.big}</b>` : ''}<span dir="rtl">${model.unit ? model.unit + (model.line.startsWith('×') ? ' ' : ' · ') : ''}${lineHtml}</span></div>
            ${top ? `<div class="cf-sub">פעם קודמת <bdi dir="ltr">${top.w}kg × ${top.r}</bdi></div>` : ''}`;
        targetEl.style.display = 'block';
    } else {
        targetEl.style.display = 'none';
    }

    _renderHistoryPager(historyContainer, performances, { title: 'ביצוע קודם' });

    navigate('ui-confirm');
    StorageManager.saveSessionState();
}

// ─── WORKOUT EXECUTION ─────────────────────────────────────────────────────

function confirmExercise(doEx) {
    // מסך מבוא לסבב — currentEx אפס מסמן שטרם בחרנו תרגיל ספציפי
    if (state.clusterMode && state.clusterIdx === 0 && !state.currentEx) {
        const firstExItem = state.activeCluster.exercises[0];
        const exData = state.exercises.find(e => e.name === firstExItem.name);
        if (!exData) { showAlert(`שגיאה: תרגיל "${firstExItem.name}" לא נמצא במאגר.`); return; }

        state.currentEx = deepClone(exData);
        state.currentExName = exData.name;

        _applyPlanItem(firstExItem);

        resizeSets(1);
        startRecording();
        return;
    }

    if (!doEx) {
        state.log.push({
            skip: true,
            exName: state.currentExName,
            isCluster: state.clusterMode,
            round: state.clusterMode ? state.clusterRound : null
        });
        if (!state.clusterMode) state.completedExInSession.push(state.currentExName);
        finishCurrentExercise();
        return;
    }

    let isMain = state.currentEx.isCalc;
    let targetSets = null;

    if (!state.isFreestyle && !state.isExtraPhase && !state.isInterruption) {
        if (state.clusterMode) {
            targetSets = 1;
            isMain = false;
        } else {
            const planItem = _planItemFor(state.currentExName);
            if (planItem) {
                isMain = planItem.isMain;
                targetSets = planItem.sets;
                // דרופ סט מהתוכנית — נשמר על התרגיל הפעיל ומחמש כל סט מחדש ב-initPickers
                state.currentEx.dropSet = !!planItem.dropSet;
                state.currentEx.dropPct = planItem.dropPct;
            }
        }
    }

    if (isMain) {
        state.currentEx.isCalc = true;
        const configuredTM = StorageManager.getExerciseTM(state.currentExName);
        if (configuredTM != null) {
            // שבוע 1 + TM שלא עודכן שבוע — הזדמנות להעלות אותו לפני שהסטים מחושבים
            if (_shouldAskTMUpdate(state.currentExName)) _askTMUpdate(state.currentExName, configuredTM);
            else applyRMAndStart(configuredTM);   // TM מוגדר בהגדרות — דילוג על מסך הזנת 1RM
        } else {
            setupCalculatedEx();
        }
    } else {
        state.currentEx.isCalc = false; // תרגיל isCalc שלא סומן כ-Main — חייב לכבות כדי ש-initPickers ישתמש ביעדים
        if (targetSets && targetSets > 0) resizeSets(targetSets);
        startRecording();
    }
}

/* ─── תזכורת עדכון TM — שבוע 1 (v19.4.6) ────────────────────────────────────
 * בשבוע הראשון של הבלוק, כשמתחילים תרגיל MAIN שה-TM שלו לא עודכן 7 ימים,
 * נשאל אם לעדכן לפני שהסטים מחושבים — אחרת הבלוק כולו רץ על TM ישן.
 * החותמת נכתבת רק בעדכון יזום (saveExerciseTM), לכן TM ותיק שמעולם לא נגעו
 * בו נחשב "ראוי לבדיקה" ויישאל בפעם הראשונה.
 * לא נשאל: שבוע 2/3/deload, תרגיל בלי TM מוגדר (שם הזרימה הידנית ממילא שואלת),
 * ותרגיל שכבר נשאל עליו בסשן הזה — כדי לא לנדנד בחזרה לאותו תרגיל. */
const _TM_REVIEW_DAYS = 7;
let _tmReviewAskedInSession = [];

function _tmDaysSinceUpdate(exName) {
    const at = StorageManager.getExerciseTMUpdatedAt(exName);
    if (!at) return null;                                    // אין חותמת — לא ידוע
    return Math.floor((Date.now() - at) / 86400000);
}

function _shouldAskTMUpdate(exName) {
    if (parseInt(state.week) !== 1) return false;
    if (state.isFreestyle || state.isExtraPhase || state.isInterruption || state.clusterMode) return false;
    if (_tmReviewAskedInSession.includes(exName)) return false;
    if (StorageManager.getExerciseTM(exName) == null) return false;
    const days = _tmDaysSinceUpdate(exName);
    return days == null || days >= _TM_REVIEW_DAYS;
}

function _askTMUpdate(exName, currentTM) {
    _tmReviewAskedInSession.push(exName);
    const days = _tmDaysSinceUpdate(exName);
    const since = days == null ? 'לא עודכן מאז שהוגדר' : 'לא עודכן ' + days + ' ימים';
    showConfirm(
        'שבוע 1 — ה-TM של ' + exName + ' הוא ' + currentTM + ' ק"ג (' + since + '). לעדכן?',
        () => _openTMUpdate(currentTM),
        () => applyRMAndStart(currentTM)      // "לא" — ממשיכים עם ה-TM הקיים
    );
}

// חלון העדכון = מסך הפיקר הקיים, עם ברירת מחדל על ה-TM הנוכחי. הדגל גורם
// ל-save1RM לכתוב את הערך גם ל-TM שבהגדרות ולא רק לסשן הנוכחי.
function _openTMUpdate(currentTM) {
    setupCalculatedEx(currentTM);   // הדגל נדלק בתוך setupCalculatedEx לפי ה-override
    const title = document.getElementById('rm-title');
    if (title) title.innerText = state.currentExName + ' — עדכון TM';
}

function resizeSets(count) {
    const defaultReps = (state.currentEx.sets && state.currentEx.sets[0]) ? state.currentEx.sets[0].r : 10;
    const defaultWeight = (state.currentEx.sets && state.currentEx.sets[0]) ? state.currentEx.sets[0].w : 10;
    // אובייקט חדש לכל סט — fill() משכפל reference אחד וכל mutation עתידי היה מדליף בין סטים
    state.currentEx.sets = Array.from({ length: count }, () => ({ w: defaultWeight, r: defaultReps }));
}

// defaultOverride — ערך לבחור בפיקר במקום ה-1RM האחרון (מצב עדכון TM בשבוע 1)
function setupCalculatedEx(defaultOverride) {
    // נקבע כאן ולא ב-_openTMUpdate: כל כניסה רגילה לפיקר מכבה את המצב, כך
    // שיציאה מהמסך באמצע לא תגרום להזנת 1RM הבאה להיכתב כ-TM קבוע
    state.tmUpdateMode = defaultOverride != null;
    document.getElementById('rm-title').innerText = `${state.currentExName} 1RM`;
    const lastRM = StorageManager.getLastRM(state.currentExName);
    const baseRM = state.currentEx.baseRM || 50;
    const p = document.getElementById('rm-picker'); p.innerHTML = "";
    const defaultRM = defaultOverride != null ? defaultOverride : (lastRM != null ? lastRM : baseRM);
    for (let i = 20; i <= 200; i += 2.5) {
        p.add(new Option(i + " kg", i));
    }
    // Robust selection: find closest option to defaultRM
    let bestIdx = 0, bestDiff = Infinity;
    for (let j = 0; j < p.options.length; j++) {
        const diff = Math.abs(parseFloat(p.options[j].value) - defaultRM);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = j; }
    }
    p.selectedIndex = bestIdx;

    // עדכון תצוגה ויזואלית
    syncRMDisplay();

    // Delta — השוואה לשבוע המקביל בסייקל הקודם
    const deltaRow = document.getElementById('rm-delta-row');
    const deltaText = document.getElementById('rm-delta-text');
    if (deltaRow && deltaText) {
        let prevRM = null;
        const wk = parseInt(state.week);
        if (!isNaN(wk) && wk >= 1 && wk <= 3) {
            const archive = StorageManager.getArchive();
            const cycleStart = archive.findIndex(a => a.week === 1);
            if (cycleStart !== -1) {
                const prevEntries = archive.slice(cycleStart + 1);
                const match = prevEntries.find(a =>
                    parseInt(a.week) === wk && a.type === state.type
                );
                if (match) {
                    // rmValues נשמר באנטרי חדשים
                    if (match.rmValues && match.rmValues[state.currentExName]) {
                        prevRM = match.rmValues[state.currentExName];
                    } else if (Array.isArray(match.log)) {
                        // fallback: חישוב הפוך מהמשקל הכבד ביותר
                        const exLogs = match.log.filter(l => l && l.exName === state.currentExName && !l.skip);
                        if (exLogs.length) {
                            const maxW = Math.max(...exLogs.map(l => l.w || 0));
                            const scheme = WENDLER_531_SCHEME[wk];
                            const maxPct = scheme.pct[scheme.amrapIdx];   // top-set (AMRAP) — הכבד ביותר בשבוע
                            if (maxW > 0) prevRM = Math.round(maxW / maxPct / 2.5) * 2.5;
                        }
                    }
                }
            }
        }
        if (prevRM != null) {
            const diff = Math.round((defaultRM - prevRM) * 10) / 10;
            if (diff !== 0) {
                deltaText.textContent = diff > 0
                    ? `+${diff}kg משבוע ${state.week} קודם`
                    : `${diff}kg משבוע ${state.week} קודם`;
                deltaRow.style.display = 'flex';
            } else {
                deltaRow.style.display = 'none';
            }
        } else {
            deltaRow.style.display = 'none';
        }
    }

    navigate('ui-1rm');
    StorageManager.saveSessionState();
}

function syncRMDisplay() {
    const p = document.getElementById('rm-picker');
    const display = document.getElementById('rm-display-val');
    if (!p || !display) return;
    const val = parseFloat(p.options[p.selectedIndex]?.value);
    display.textContent = isNaN(val) ? '—' : val;
}

function stepRM(dir) {
    const p = document.getElementById('rm-picker');
    if (!p) return;
    const newIdx = Math.max(0, Math.min(p.options.length - 1, p.selectedIndex + dir));
    p.selectedIndex = newIdx;
    syncRMDisplay();
    haptic && haptic('light');
}

// applyRMAndStart — מחשב את סטי התרגיל מאחוזי ה-RM/TM לפי השבוע הנוכחי, ומתחיל הקלטה.
// משותף לזרימת ה-1RM הידנית (save1RM) ולזרימת ה-TM האוטומטית (TM מוגדר בהגדרות).
function applyRMAndStart(rmValue) {
    state.rm = rmValue;
    StorageManager.saveRM(state.currentExName, state.rm);
    state.rmUsed[state.currentExName] = state.rm;
    const w = parseInt(state.week);
    const scheme = WENDLER_531_SCHEME[w] || WENDLER_531_SCHEME[1];   // deload/לא-מוגדר → סכימת שבוע 1
    state.currentEx.sets = scheme.pct.map((pct, i) => ({ w: Math.round((state.rm * pct) / 2.5) * 2.5, r: scheme.reps[i] }));
    // Cut: הגבלת תרגיל מיין ל-4 הסטים הראשונים (הכבדים) — לא הרסני, רק ל-session הנוכחי
    if (_cutCapMainActive() && state.currentEx.sets.length > CUT_MAIN_SET_CAP)
        state.currentEx.sets = state.currentEx.sets.slice(0, CUT_MAIN_SET_CAP);
    startRecording();
}

function save1RM() {
    const val = parseFloat(document.getElementById('rm-picker').value);
    // מצב עדכון TM (שבוע 1): הערך נשמר גם כ-TM הקבוע בהגדרות, לא רק לסשן הזה
    if (state.tmUpdateMode) {
        state.tmUpdateMode = false;
        if (!isNaN(val) && val > 0) {
            StorageManager.saveExerciseTM(state.currentExName, val);
            if (typeof _renderMainTMSettings === 'function') _renderMainTMSettings();
            if (typeof showCloudToast === 'function')
                showCloudToast('TM עודכן: ' + state.currentExName + ' → ' + val + ' ק"ג', true);
        }
    }
    applyRMAndStart(val);
}

function startRecording() {
    const existingLogs = state.log.filter(l => l.exName === state.currentExName && !l.skip);

    if (existingLogs.length > 0 && !state.clusterMode) {
        state.setIdx = existingLogs.length;
        state.lastLoggedSet = existingLogs[existingLogs.length - 1];
    } else {
        state.setIdx = 0;
        state.lastLoggedSet = null;
    }

    const actionPanel = document.getElementById('action-panel');
    actionPanel.style.display = 'none';
    actionPanel.classList.remove('is-visible');

    document.getElementById('btn-submit-set').style.display = 'block';

    // איפוס תצוגת הטיימר ל-00:00 לפני הסט הראשון של תרגיל חדש —
    // אחרת ה-live-timer מציג ערך שיורית מהתרגיל הקודם (1-4 שניות) עד שמוקלט הסט הראשון
    _resetTimerDisplays();

    navigate('ui-main');
    initPickers();
    StorageManager.saveSessionState();
}

// איפוס מלא של כל תצוגות הטיימר (רגיל + cluster + live) ל-00:00
function _resetTimerDisplays() {
    const restText = document.getElementById('rest-timer');
    const restBar = document.getElementById('timer-progress');
    const clText = document.getElementById('cluster-timer-text');
    const clBar = document.getElementById('cluster-timer-bar');
    const liveText = document.getElementById('live-timer-text');
    const liveBar = document.getElementById('live-timer-progress');
    if (restText) restText.innerText = '00:00';
    if (restBar) restBar.style.strokeDashoffset = 283;
    if (clText) clText.innerText = '00:00';
    if (clBar) clBar.style.strokeDashoffset = 289;
    if (liveText) liveText.textContent = '00:00';
    if (liveBar) liveBar.style.strokeDashoffset = 289;
}

function isUnilateral(exName) {
    const exData = state.exercises.find(e => e.name === exName);
    if (exData && exData.isUnilateral !== undefined) return exData.isUnilateral;
    return unilateralKeywords.some(keyword => exName.includes(keyword));
}

// ─── WEIGHT MODES (ק״ג / פלטות / משקל גוף) ─────────────────────────────────
// כל תרגיל יכול לעבוד באחת משלוש שיטות: kg (ברירת מחדל), plates, bw.
// ברירת המחדל נקבעת בעורך התרגיל (weightMode); דגל isBW ישן ממופה ל-bw.
// החלפה תוך כדי אימון נשמרת ב-state.sessionWeightModes — חד-פעמית לאותו אימון.
// אפשר להגדיר יחידה לתרגיל בתוכנית (item.weightMode) — גוברת על המאגר באותו אימון בלבד.

const PLATE_KG = 2.5; // משקל פלטה משוער לחישוב ווליום

const WEIGHT_MODE_LABELS = { kg: 'Weight (kg)', plates: 'פלטות', bw: 'משקל גוף' };

// WMODE-START
// השיטה האפקטיבית לתרגיל — עדיפות: החלפה חד-פעמית באימון הנוכחי → יחידת התרגיל
// בתוכנית (הועתקה ל-currentEx ב-_applyPlanItem) → ברירת המחדל במאגר → kg.
// בלי השלב האמצעי יחידה שהוגדרה לתוכנית לא הייתה נראית: הלוקאפ הלך ישר למאגר.
function _resolveWeightMode(name, sessionModes, currentEx, currentExName, exercises) {
    if (sessionModes && sessionModes[name]) return sessionModes[name];
    const isCur = !!currentEx && currentExName === name;
    if (isCur && currentEx.weightMode) return currentEx.weightMode;
    const ex = (exercises || []).find(e => e && e.name === name) || (isCur ? currentEx : null);
    if (!ex) return 'kg';
    return ex.weightMode || (ex.isBW ? 'bw' : 'kg');
}
// יחידת התוכנית (בלי החלפה חד-פעמית) — היחידה שבה מתפרש targetWeight של התוכנית
function _planWeightMode(name, currentEx, currentExName, exercises) {
    return _resolveWeightMode(name, null, currentEx, currentExName, exercises);
}
// WMODE-END
function _effWeightMode(exName) {
    const name = exName || state.currentExName;
    return _resolveWeightMode(name, state.sessionWeightModes, state.currentEx, state.currentExName, state.exercises);
}

// הגדרות פריט תוכנית על התרגיל הנוכחי — נקודה אחת לכל נתיבי הכניסה לתרגיל
// (תרגיל רגיל, סבב, מעבר בסבב, החלפה). weightMode = יחידת התרגיל באימון הזה.
function _applyPlanItem(item) {
    if (!item) return;
    if (item.restTime) state.currentEx.restTime = item.restTime;
    if (item.targetWeight !== undefined) state.currentEx.targetWeight = item.targetWeight;
    if (item.targetReps !== undefined) state.currentEx.targetReps = item.targetReps;
    if (item.repMin != null) { state.currentEx.repMin = item.repMin; state.currentEx.repMax = item.repMax; }
    if (item.targetRIR !== undefined) state.currentEx.targetRIR = item.targetRIR;
    if (item.weightMode) state.currentEx.weightMode = item.weightMode;
    // נגזר מ-TM: משקל היעד מחושב מה-TM של המקור ודורס יעד ידני. נכנס ל-initPickers דרך
    // targetWeight — ולכן חל זהה במסך המפורט וב-Live. בלי TM למקור — נשאר היעד הרגיל.
    const der = item.tmDerived ? _tmDerivedResolve(item, StorageManager.getAllExerciseTMs()) : null;
    if (der) {
        if (der.w != null) state.currentEx.targetWeight = der.w;
        if (!state.derivedUsed) state.derivedUsed = {};
        state.derivedUsed[state.currentExName] = der;
    }
}

// תצוגת משקל של סט לפי שיטה — '80kg' / '5 פלטות' / 'BW'
function _fmtW(entry) {
    if (entry.wm === 'bw') return 'BW';
    if (entry.wm === 'plates') return entry.w + ' פלטות';
    return entry.w + 'kg';
}

// ווליום של רשומת לוג — bw לא נספר; פלטות לפי PLATE_KG
function _setVol(entry) {
    if (entry.wm === 'bw') return 0;
    const w = entry.wm === 'plates' ? entry.w * PLATE_KG : entry.w;
    return w * entry.r;
}

// ─── דרופ סט (v18.7) ────────────────────────────────────────────────────────
// דרופ הוא **המשך של אותו סט** במשקל מופחת, לא סט נוסף. לכן:
//   • הנפח נספר במלואו,
//   • מונה הסטים לא גדל — התיעוד משרשר את הדרופ לשורת סט האב אחרי DROP_ARROW,
//     כך ש-`details[ex].sets.length` (מקור האמת לספירת סטים בכל האנליטיקה) נשאר נכון.
// דרופ אינו נתמך בתוך סבב/קלאסטר — קינון כפול הופך את התיעוד לבלתי קריא.
const DROP_MAX = 3;             // מקסימום דרופים לסט
const DROP_DEFAULT_PCT = 20;    // ברירת מחדל לירידת משקל (%)
const DROP_REST_TARGET = 15;    // יעד טבעת הדרופ בשניות — זמן החלפת המשקל
const DROP_ARROW = '⤵';

// _groupSetsWithDrops — ממיר רשימת רשומות לוג לרשימת { entry, drops[] }.
// דרופ מצטרף תמיד לרשומה הלא-דרופ שלפניו (הסדר במערך הוא השיוך).
function _groupSetsWithDrops(sets) {
    const out = [];
    (sets || []).forEach(e => {
        if (e && e.drop && out.length) out[out.length - 1].drops.push(e);
        else out.push({ entry: e, drops: [] });
    });
    return out;
}

// _setLineText — שורת התיעוד הטקסטואלית של סט + הדרופים שלו.
// noteLabel: true בטקסט הסיכום/ארכיון ("| Note: x"), false בתצוגה ("| x").
function _setLineText(entry, drops, noteLabel) {
    const one = (e) => {
        const rir = e.rir !== undefined ? e.rir : '—';
        const note = e.note ? (noteLabel ? ` | Note: ${e.note}` : ` | ${e.note}`) : '';
        return `${_fmtW(e)} x ${e.r} (RIR ${rir})${note}`;
    };
    return [entry].concat(drops || []).map(one).join(` ${DROP_ARROW} `);
}

// ווליום מסטרינג סט בארכיון — כולל דרופים משורשרים באותה שורה
function _setStrVol(setStr) {
    return String(setStr).split(DROP_ARROW)
        .reduce((sum, part) => sum + _setStrVolOne(part), 0);
}

// ווליום ממקטע יחיד: "80kg x 5" / "5 פלטות x 10" / "BW x 12"
function _setStrVolOne(setStr) {
    const core = setStr.includes('|') ? setStr.split('|')[0].trim() : setStr;
    if (core.indexOf('BW') === 0) return 0; // משקל גוף — חזרות בלבד
    const parts = core.split('x');
    if (parts.length < 2) return 0;
    let w = parseFloat(parts[0].replace('kg', '').replace('פלטות', '').replace('(צד אחד)', '').replace('(יד אחת)', '').trim());
    if (isNaN(w)) return 0;
    if (parts[0].includes('פלטות')) w *= PLATE_KG;
    const rMatch = parts[1].match(/\d+/);
    const r = rMatch ? parseInt(rMatch[0]) : 1;
    return w * r;
}

// החלפת שיטה תוך כדי אימון (לחיצה על תווית כרטיס המשקל) — kg → פלטות → משקל גוף
function cycleWeightMode() {
    if (!state.currentExName) return;
    const order = ['kg', 'plates', 'bw'];
    const next = order[(order.indexOf(_effWeightMode()) + 1) % order.length];
    if (!state.sessionWeightModes) state.sessionWeightModes = {};
    state.sessionWeightModes[state.currentExName] = next;
    haptic('light');
    // initPickers מאפס את שדה ההערה — משמרים אותו סביב הקריאה
    const noteEl = document.getElementById('set-notes');
    const keepNote = noteEl ? noteEl.value : '';
    initPickers();
    if (noteEl) noteEl.value = keepNote;
    // סנכרון תצוגות ה-Live — ההחלפה זמינה גם מה-sheet של מצב Live
    if (typeof _syncLiveEditSheetDisplays === 'function') _syncLiveEditSheetDisplays();
    if (typeof _syncLiveWeightModeUI === 'function') _syncLiveWeightModeUI();
    StorageManager.saveSessionState();
}

// ═══ הערת תרגיל + תגיות תרגיל (v19.9) ═════════════════════════════════════
// הערת תרגיל — טקסט אחד שתקף לכל הסטים בתרגיל. נשמר ב-state.exNotes לפי **שם
// התרגיל** ולא לפי אינדקס: ב-nextStep מסלול הסבב מחליף את currentEx באמצע,
// ומיפתוח לפי אינדקס היה מערבב בין תרגילי סופרסט.
//
// תגיות תרגיל — מוגדרות על התרגיל במאגר (ex.cues = [{label, def}]).
// המצב מתאפס לברירות המחדל בכל סט חדש, כדי ששורת סט תתאר את הסט שלה בלבד
// ותאפשר להבחין בסט חריג במכוון. הן נכתבות **לתוך הערת הסט** בסוגריים
// מרובעים — כך פורמט השורה ("80kg x 8 (RIR 2) | ...") לא משתנה, ו-
// _parseSetString / _setStrVol / עריכת סט בארכיון / הייצוא נשארים שלמים.

const EX_NOTE_IDS = ['ex-note-input', 'live-ex-note-input'];

// גובה אוטומטי — השדה הוא textarea כדי שהערה ארוכה תיגלל לשורה נוספת
// במקום להיחתך בקצה; שורה אחת כשהוא ריק.
function _autoGrowExNote(el) {
    if (!el) return;
    el.style.height = 'auto';
    // border-box: scrollHeight אינו כולל את הגבול, ובלי התוספת השורה האחרונה נחתכת ב-2px
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = (el.scrollHeight + border) + 'px';
}

// עדכון מהקלדה — כותב ל-state וממרר לחזית השנייה (ui-main ⇄ live-edit-sheet)
function syncExNote(val) {
    if (!state.currentExName) return;
    const v = (val || '').trim();
    if (!state.exNotes) state.exNotes = {};
    if (v) state.exNotes[state.currentExName] = v;
    else   delete state.exNotes[state.currentExName];
    EX_NOTE_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.value !== val) el.value = val;   // מירור בלי לקטוע הקלדה בשדה המקור
        el.classList.toggle('has-val', !!v);
        _autoGrowExNote(el);
    });
    StorageManager.saveSessionState();
}

function _loadExNoteUI() {
    const v = (state.exNotes && state.exNotes[state.currentExName]) || '';
    EX_NOTE_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = v;
        el.classList.toggle('has-val', !!v);
        _autoGrowExNote(el);
    });
}

function _exCueDefs() {
    const cues = (state.currentEx && state.currentEx.cues) || [];
    return Array.isArray(cues) ? cues.filter(c => c && c.label) : [];
}

// דרופ הוא המשך של אותו סט ולא סט חדש — ולכן יורש את מצב התגיות ולא מתאפס.
// cuesKey מזהה את הסט שהמצב הנוכחי שייך לו: initPickers נקראת גם על אותו סט
// (החלפת שיטת משקל, שחזור אחרי רענון) — ואיפוס שם היה מוחק סימון ידני.
function _initSetCues() {
    if (state.dropMode) { renderCueChips(); return; }
    const key = state.currentExName + '#' + state.setIdx;
    if (state.cuesKey === key && state.setCues) { renderCueChips(); return; }
    const map = {};
    _exCueDefs().forEach(c => { map[c.label] = !!c.def; });
    state.setCues = map;
    state.cuesKey = key;
    renderCueChips();
}

function toggleCue(label) {
    if (!state.setCues || !(label in state.setCues)) return;
    state.setCues[label] = !state.setCues[label];
    haptic('light');
    renderCueChips();
    StorageManager.saveSessionState();
}

function renderCueChips() {
    const defs = _exCueDefs();
    const chips = defs.map(c => {
        const on = !!(state.setCues && state.setCues[c.label]);
        return `<button type="button" class="cue-chip${on ? ' on' : ''}" onclick="toggleCue('${escapeJsAttr(c.label)}')">${escapeHtml(c.label)}</button>`;
    }).join('');
    ['cues-row', 'live-cues-row'].forEach(id => {
        const row = document.getElementById(id);
        if (!row) return;
        row.innerHTML = defs.length ? `<span class="cues-lbl">תגיות</span>${chips}` : '';
        row.style.display = defs.length ? 'flex' : 'none';
    });
}

// קידומת להערת הסט: "[ספוטר] [עצירה של שנייה]"
function _cuesNotePrefix() {
    const on = _exCueDefs().filter(c => state.setCues && state.setCues[c.label]);
    return on.map(c => `[${c.label}]`).join(' ');
}

// ─── INIT PICKERS ──────────────────────────────────────────────────────────

function initPickers() {
    // חזרה ממסך החלפת תרגיל בסבב — המשך מנוחה שנעצרה במעבר המסך.
    // חייב לרוץ לפני חישוב נראות אזור הטיימר שלמטה (שנשען על state.timerInterval).
    if (_clusterSwapRestSnap) _restoreClusterSwapRest();
    document.getElementById('ex-display-name').innerText = state.currentExName.replace(/\s*\(Main\)/i, '');
    const exHeader = document.querySelector('.exercise-header');
    const existingQueue = document.querySelector('.cluster-queue-container');
    if (existingQueue) existingQueue.remove();

    const uiMain = document.getElementById('ui-main');
    if (state.clusterMode) uiMain.classList.add('cluster');
    else uiMain.classList.remove('cluster');

    if (state.clusterMode) {
        const queueDiv = document.createElement('div');
        queueDiv.className = 'cluster-queue-container';
        let pillsHtml = '';
        let foundNext = false;
        for (let i = state.clusterIdx + 1; i < state.activeCluster.exercises.length; i++) {
            const exName = state.activeCluster.exercises[i].name;
            const isNext = !foundNext;
            pillsHtml += `<div class="queue-pill ${isNext ? 'next' : ''}"><span class="queue-pill-label">${isNext ? 'הבא: NEXT' : 'LATER'}</span><span class="queue-pill-name">${escapeHtml(exName)}</span></div>`;
            foundNext = true;
        }
        if (!foundNext) pillsHtml += `<div class="queue-pill"><span class="queue-pill-name">סוף סבב</span></div>`;
        queueDiv.innerHTML = `<div class="cluster-queue-header"><div class="queue-title"><span class="material-symbols-outlined inline-arrow">format_list_bulleted</span> תור הקלאסטר</div><span class="queue-continue-lbl">המשך הסבב</span></div><div class="cluster-queue-pills">${pillsHtml}</div>`;
        exHeader.parentNode.insertBefore(queueDiv, exHeader.nextSibling);
    }

    // יעד טווח החזרות מהתוכנית (לא ב-Main ולא בדרופ)
    const _rrB = document.getElementById('rep-range-badge');
    if (_rrB) {
        const r = (!state.dropMode && !_isMainExInCurrentWorkout(state.currentExName)) ? _repRangeOf(state.currentEx) : null;
        _rrB.textContent = r ? `יעד ${_repRangeLabel(r)}` : '';
        _rrB.style.display = r ? '' : 'none';
    }
    const badge = document.getElementById('set-counter');
    const existingTrainingLabel = document.getElementById('cluster-training-label');
    if (existingTrainingLabel) existingTrainingLabel.remove();

    if (state.clusterMode) {
        badge.innerText = `ROUND ${state.clusterRound}/${state.activeCluster.rounds}`;
        // לצד תג UNILATERAL אין לתווית מקום ברוחב אייפון, והשורה כולה נשברה
        if (!isUnilateral(state.currentExName)) {
            const label = document.createElement('span');
            label.id = 'cluster-training-label';
            label.className = 'cluster-training-lbl';
            label.textContent = 'כעת מתאמנים';
            document.querySelector('.badge-row').appendChild(label);
        }
    } else {
        badge.innerText = `SET ${Math.min(state.setIdx, state.currentEx.sets.length - 1) + 1}/${state.currentEx.sets.length}`;
    }

    // clamp — חזרה לתרגיל שכל הסטים שלו נרשמו עלולה להציב setIdx מעבר לגבול המערך
    const target = state.currentEx.sets[Math.min(state.setIdx, state.currentEx.sets.length - 1)] || {};
    document.getElementById('set-notes').value = '';
    _loadExNoteUI();
    _initSetCues();

    let defaultW = 0;
    let defaultR = 8;
    let defaultRIR = 2;

    // סימון אוטומטי מהתוכנית — כל סט בתרגיל שסומן "דרופ סט" נפתח לדרופ עם הרישום
    if (!state.dropMode && !state.dropDone && _dropSupported() && state.currentEx.dropSet) {
        state.dropArmed = true;
    }

    if (state.dropMode) {
        // דרופ — ירידת אחוז מהרשומה האחרונה (סט האב או הדרופ הקודם), RIR 0
        const src = _dropSourceEntry() || {};
        defaultW = _roundToDropStep((src.w || 0) * (1 - _dropPct() / 100));
        defaultR = src.r || 8;
        defaultRIR = 0;
    } else if (state.currentEx.isCalc) {
        defaultW = target.w || 0;
        defaultR = target.r || 8;
        defaultRIR = 2;
    } else if (state.setIdx > 0 && state.lastLoggedSet) {
        defaultW = state.lastLoggedSet.w;
        defaultR = state.lastLoggedSet.r;
        defaultRIR = state.lastLoggedSet.rir;
    } else {
        const sessionHistory = state.log.filter(l => l.exName === state.currentExName && !l.skip);

        if (sessionHistory.length > 0) {
            const lastSessionEntry = sessionHistory[sessionHistory.length - 1];
            defaultW = lastSessionEntry.w;
            defaultR = lastSessionEntry.r;
            defaultRIR = lastSessionEntry.rir;
        } else {
            let planW = state.currentEx.targetWeight;
            let planR = state.currentEx.targetReps;
            let planRIR = state.currentEx.targetRIR;

            // משקל שמור ויעד תוכנית — רק ביחידה הפעילה. יעד התוכנית מתפרש ביחידת
            // התוכנית; אחרי החלפה חד-פעמית ליחידה אחרת הוא לא רלוונטי (40 ק"ג ≠ 40 פלטות).
            const effMode = _effWeightMode();
            if (planW !== undefined && effMode !== _planWeightMode(state.currentExName, state.currentEx, state.currentExName, state.exercises)) planW = undefined;
            const savedWeight = StorageManager.getLastWeight(state.currentExName, effMode);
            const manualRange = state.currentEx.manualRange || {};

            if (planW !== undefined) {
                defaultW = planW;
            } else if (savedWeight) {
                defaultW = savedWeight;
            } else if (target && target.w) {
                defaultW = target.w;
            } else if (manualRange.base) {
                defaultW = manualRange.base;
            }

            // טווח חזרות מהתוכנית: מה שבוצע בפעם הקודמת אם בתוך הטווח, אחרת תחתית הטווח
            const _rr = _isMainExInCurrentWorkout(state.currentExName) ? null : _repRangeOf(state.currentEx);
            if (planR !== undefined) {
                defaultR = planR;
            } else if (_rr) {
                let lastR = null;
                try {
                    const lp = (typeof getLastPerformances === 'function') ? getLastPerformances(state.currentExName, 1) : [];
                    if (lp[0] && lp[0].sets && lp[0].sets[0]) lastR = parseInt(_parseHistorySetStr(lp[0].sets[0]).reps, 10);
                } catch (e) {}
                defaultR = _repDefaultFromRange(_rr, lastR);
            } else if (target && target.r) {
                defaultR = target.r;
            }

            if (planRIR !== undefined) {
                defaultRIR = planRIR;
            }
        }
    }

    const hist = document.getElementById('last-set-info');
    const dropSrc = state.dropMode ? _dropSourceEntry() : null;
    if (dropSrc) {
        hist.innerText = `יורדים מ: ${_fmtW(dropSrc)} x ${dropSrc.r} (RIR ${dropSrc.rir}) · −${_dropPct()}%`;
        hist.style.display = 'block';
    } else if (state.lastLoggedSet) {
        hist.innerText = `סט אחרון: ${_fmtW(state.lastLoggedSet)} x ${state.lastLoggedSet.r} (RIR ${state.lastLoggedSet.rir})`;
        hist.style.display = 'block';
    } else {
        hist.style.display = 'none';
    }
    hist.classList.toggle('drop-src', !!dropSrc);

    document.getElementById('unilateral-note').style.display = isUnilateral(state.currentExName) ? 'block' : 'none';

    const timerArea = document.getElementById('timer-area');
    if (state.clusterMode && state.timerInterval) {
        timerArea.style.visibility = 'visible';
    } else if (state.setIdx > 0 && document.getElementById('action-panel').style.display === 'none') {
        timerArea.style.visibility = 'visible';
    } else {
        timerArea.style.visibility = 'hidden';
        if (!state.clusterMode) stopRestTimer();
    }

    const skipBtn = document.getElementById('btn-skip-exercise');
    const finishRoundBtn = document.getElementById('btn-finish-round');

    if (state.clusterMode) {
        skipBtn.style.display = 'block';
        finishRoundBtn.style.display = 'block';
    } else {
        finishRoundBtn.style.display = 'none';
        // בזמן דרופ אין "דלג על התרגיל" — אתה באמצע סט, לא ביניהם
        skipBtn.style.display = (state.setIdx === 0 || state.dropMode) ? 'none' : 'block';
    }

    const wPick = document.getElementById('weight-picker'); wPick.innerHTML = "";
    const manualRange = state.currentEx.manualRange || {};
    const step = state.currentEx.step || 2.5;

    // שיטת המשקל — קובעת את בורר המשקל, התווית והכפתורים
    const wMode = _effWeightMode();
    const wModeLabel = document.getElementById('weight-mode-label');
    if (wModeLabel) wModeLabel.innerHTML = WEIGHT_MODE_LABELS[wMode] + ' <span class="material-symbols-outlined inline-arrow">swap_horiz</span>';
    const wStepperRow = document.getElementById('weight-stepper-row');
    if (wStepperRow) wStepperRow.style.visibility = wMode === 'bw' ? 'hidden' : 'visible';

    if (wMode === 'bw') {
        // משקל גוף — אין משקל לבחור
        wPick.add(new Option('BW', 0));
    } else if (wMode === 'plates') {
        // פלטות — מונה 1–30 בקפיצות של 1; ערך שמור מקונטקסט ק"ג נחתך לטווח.
        // שבר פלטה (3.5) נשמר כמו שהוא ומוזרק כ-option — עיגול כאן הפך 3.5 ל-4 בסט הבא
        let defaultP = defaultW > 0 && defaultW <= 30 ? parseFloat(defaultW.toFixed(2)) : 1;
        for (let i = 1; i <= 30; i++) {
            let o = new Option(i, i); if (i === defaultP) o.selected = true; wPick.add(o);
        }
        if (defaultP !== Math.floor(defaultP)) _insertSortedOption(wPick, defaultP, String(defaultP));
    } else {
        let minW = manualRange.min !== undefined ? manualRange.min : (state.currentEx.minW !== undefined ? state.currentEx.minW : Math.max(0, defaultW - 40));
        let maxW = manualRange.max !== undefined ? manualRange.max : (state.currentEx.maxW !== undefined ? state.currentEx.maxW : defaultW + 50);
        if (minW < 0) minW = 0;

        for (let i = minW; i <= maxW; i = parseFloat((i + step).toFixed(2))) {
            let o = new Option(i + " kg", i); if (i === defaultW) o.selected = true; wPick.add(o);
        }
        // משקל שהוזן ידנית ואינו יושב על רשת ה-step (למשל 12.5 בקפיצות של 1) —
        // מוזרק כ-option משלו ונבחר, במקום להיצמד לשכן הקרוב ברשת.
        // הצמדה שינתה בשקט ערך שהמשתמש הזין במפורש, ובתיקו (12.5 בדיוק בין 12
        // ל-13) היא נפלה תמיד כלפי מטה — כי _setPickerValue משווה ב-diff < bestDiff.
        // הרשת עוגנת ב-defaultW-40 ולכן בדרך כלל מכילה את הערך; היא מאבדת אותו
        // כש-minW נחתך ל-0 (משקלים קלים) והשארית לא מתיישרת עם ה-step.
        // מחוץ לטווח הבורר נשמרת ההתנהגות הקודמת — הצמדה לקצה.
        if (wPick.selectedIndex <= 0 && defaultW > minW) {
            if (defaultW < maxW) _insertSortedOption(wPick, defaultW, defaultW + ' kg');
            else _setPickerValue(wPick, defaultW);
        }
    }

    const rPick = document.getElementById('reps-picker'); rPick.innerHTML = "";
    for (let i = 1; i <= 30; i++) { let o = new Option(i, i); if (i === defaultR) o.selected = true; rPick.add(o); }
    // ערך שהוזן ידנית ונופל מחוץ ל-1..30 (למשל 40 חזרות) — מוזרק כ-option משלו.
    // בלעדיו אף option לא מסומן, הדפדפן בוחר את הראשון, והסט הבא נפתח על 1
    // במקום על מה שנרשם בפועל. אותה הגנה שכבר קיימת בבורר המשקל.
    const _rDef = Math.round(defaultR);
    if (rPick.selectedIndex <= 0 && _rDef > 1) _insertSortedOption(rPick, _rDef, String(_rDef));

    const rirPick = document.getElementById('rir-picker'); rirPick.innerHTML = "";
    [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5].forEach(v => {
        let o = new Option(v === 0 ? "Fail" : v, v);
        if (parseFloat(v) === parseFloat(defaultRIR)) o.selected = true;
        rirPick.add(o);
    });
    // אותה תקלה ב-RIR: ערך ידני שאינו ברשימה (למשל 6) היה נופל ל-option הראשון,
    // כלומר Fail — הפוך בדיוק מהכוונה.
    const _rirDef = parseFloat(defaultRIR);
    if (rirPick.selectedIndex <= 0 && !isNaN(_rirDef) && _rirDef > 0) {
        _insertSortedOption(rirPick, _rirDef, String(_rirDef));
    }

    syncStepperDisplay('weight');
    syncStepperDisplay('reps');
    syncStepperDisplay('rir');

    _resetSetRecState();
    _syncDropUI();   // חיווי הדרופ בשתי החזיתות — כאן, כדי ש-restoreSession יקבל אותו בחינם

    // סנכרון Live View — חשוב: ה-pickers הם source-of-truth ל-updateLiveViewContent,
    // אז אחרי שמילאנו אותם בערכים החדשים, צריך לרענן את מסך ה-Live כדי שלא יציג ערכים של תרגיל קודם
    if (typeof updateLiveViewContent === 'function' && document.body.classList.contains('live-mode-active')) {
        updateLiveViewContent();
        if (typeof _syncLiveWeightModeUI === 'function') _syncLiveWeightModeUI();
    }
}

// ─── AI SET RECOMMENDATION ─────────────────────────────────────────────────
// המלצה חכמה לסט הבא — נשלחת ל-Gemini עם context מלא של ביצועים + מצב תזונתי.
// מופעלת לחיצה ידנית כדי לחסוך קריאות API.
// UI: טריגר זעיר ב-badge-row + תוצאה ב-bottom sheet (לא דוחפת את הטיימר).

let _pendingAIRecommendation = null;

// _roundRecommendedWeight — מעגל ל-2.5 ק"ג עבור משקלים מעל 25 ק"ג.
// תרגילים קלים (משקולות יד קטנות, כבלים) יכולים להישאר בערכים מדויקים.
function _roundRecommendedWeight(w) {
    if (typeof w !== 'number' || !isFinite(w)) return w;
    if (w <= 25) return w;
    return Math.round(w / 2.5) * 2.5;
}

// לטריגר ההמלצה שתי חזיתות: השבב ב-ui-main והשבב בכרטיס הנתונים של ה-Live.
// שתיהן חייבות להיות כפופות לאותו תנאי הצגה (קיום מפתח Gemini) ולאותו מצב disabled,
// אחרת ייווצר כפתור מת במסך אחד. מקור אמת יחיד — ראה "כלל אחידות הפיקרים".
function _setRecTriggers() {
    return ['set-rec-trigger', 'live-rec-trigger']
        .map(id => document.getElementById(id)).filter(Boolean);
}

function _resetSetRecState() {
    _pendingAIRecommendation = null;
    const hasKey = !!StorageManager.getAIConfig().apiKey;
    _setRecTriggers().forEach(t => {
        t.style.display = hasKey ? 'inline-flex' : 'none';
        t.removeAttribute('disabled');
    });
    _closeSetRecSheet(true);
}

function _openSetRecSheet() {
    const overlay = document.getElementById('set-rec-overlay');
    const sheet   = document.getElementById('set-rec-sheet');
    if (!overlay || !sheet) return;
    overlay.style.display = 'block';
    // המתנה ל-paint כדי שטרנזישן ה-transform יפעל בצורה חלקה
    requestAnimationFrame(() => sheet.classList.add('open'));
}

function _closeSetRecSheet(instant = false) {
    const overlay = document.getElementById('set-rec-overlay');
    const sheet   = document.getElementById('set-rec-sheet');
    if (!overlay || !sheet) return;
    sheet.classList.remove('open');
    if (instant) {
        overlay.style.display = 'none';
    } else {
        setTimeout(() => { overlay.style.display = 'none'; }, 300);
    }
}

// COACHPROMPT: המלצת הסט הבא — תבנית בעלת שם (ולא literal בתוך הפונקציה), כדי
// שמסך "פרומפטי המאמן" יציג ויעתיק בדיוק את מה שנשלח למודל. מקור אמת אחד.
const COACH_SET_REC_TPL =
`You are a strength training coach. Recommend ONE next set for the user.

Context:
- Nutritional state: {nutrition}
- Exercise: {exName}
- Set number (this session): {setNumber}
- Target reps: {targetReps}
- Target RIR: {targetRIR}
- Last 1RM: {lastRM}
- Persona: {persona}

Last sessions (newest first):
{history}

Guidelines:
- The nutritional state label above is authoritative for these rules. Do not infer the phase from history, persona, or anything else.
- CUT: prioritize maintaining strength; avoid aggressive load increases. Volume preservation preferred.
- SURPLUS: progressive overload preferred (+weight step or +1 rep when targets met).
- MAINTENANCE: consistency; small sustainable gains.
- If last RIR>=2 and reps hit target → recommend +1 step weight.
- If last RIR=0 and reps below target → recommend a small deload.
- Otherwise → keep weight, suggest +1 rep.

Weight rounding rule (CRITICAL):
- If the recommended weight is greater than 25 kg → ROUND to the nearest 2.5 kg (e.g. 52.3 → 52.5, 78.7 → 80, 41.2 → 40).
- If 25 kg or less → leave precision as-is (small dumbbells / cables can use 1 kg increments).

Respond with ONLY valid JSON (no markdown, no commentary, no code fences):
{ "w": <number kg>, "r": <number reps>, "rir": <number>, "reason": "<short Hebrew explanation up to 80 chars>" }`;

function _buildRecommendationPrompt(exName) {
    const nutri    = getNutritionalContext();
    const persona  = StorageManager.getAIPersona() || '';
    const performances = (typeof getLastPerformances === 'function') ? getLastPerformances(exName, 5) : [];
    const _rrP = (state.currentEx && !_isMainExInCurrentWorkout(state.currentExName)) ? _repRangeOf(state.currentEx) : null;
    const targetReps   = _rrP ? _repRangeLabel(_rrP) : (state.currentEx?.targetReps ?? '');
    const targetRIR    = state.currentEx?.targetRIR ?? '';
    const currentSetN  = (state.setIdx || 0) + 1;
    const lastRM       = StorageManager.getLastRM ? StorageManager.getLastRM(exName) : '';

    let history = '';
    performances.forEach(p => {
        const setsStr = (p.sets || []).join(' | ');
        history += `  - ${p.date}: ${setsStr}\n`;
    });
    if (!history) history = '  (אין נתונים קודמים)\n';

    return _fillTemplate(_coachTpl('setRec'), {
        nutrition: nutri,
        exName,
        setNumber: currentSetN,
        targetReps: targetReps || 'unspecified',
        targetRIR: targetRIR !== '' ? targetRIR : 'unspecified',
        lastRM: lastRM || 'unspecified',
        persona: persona || 'unspecified',
        history
    });
}

// ─── שכבת תחבורה משותפת ל-Gemini (v17.12) ───────────────────────────────────
// כל קריאות ה-API באפליקציה (צ'אט, one-shot, Vision, מזון, תוויות) חולקות את
// אותם מנגנונים: סדר מודלים לפי הרשימה (מי שנכשל יורד לסוף לכמה דקות), generationConfig מותאם-מודל,
// timeout לניסיון, ו-fallback בין מודלים. אין לשכפל לולאת fetch — להשתמש כאן.

// _geminiGenConfig — הגדרות הבקשה לפי דור המודל. הזיהוי הוא של הדורות הישנים: השמות החדשים אינם בהכרח "gemini-3"
// (gemini-helium, gemini-flash-latest), ועד v19.23.2 הם קיבלו את הפרמטר של 2.5.
//   עד 2.5:  thinkingBudget:0 מכבה חשיבה.
//   3 והלאה: אי אפשר לכבות, ובלי thinkingLevel המודל חושב הרבה. מה שחשב נספר בתוך maxOutputTokens, ותקרה של
//            120–900 (סריקת משקל, הערכת מנה) נגמרת לפני שנכתבה תשובה. לכן החשיבה מקבלת תוספת משלה.
//   3.5 והלאה: הטמפרטורה הוצאה משימוש. גוגל מתעלמת ממנה, ולפי התיעוד מודל עתידי עשוי להחזיר עליה 400.
const GEMINI_THINK_ROOM = 2048;
function _geminiGenConfig(modelName, base) {
    const cfg = Object.assign({}, base);
    if (!/gemini-(?![12]\b)/i.test(modelName)) { cfg.thinkingConfig = { thinkingBudget: 0 }; return cfg; }
    cfg.thinkingConfig = { thinkingLevel: 'low' };
    if (cfg.maxOutputTokens) cfg.maxOutputTokens += GEMINI_THINK_ROOM;
    if (!/gemini-3(\.1)?-/i.test(modelName)) delete cfg.temperature;
    return cfg;
}

// סדר הניסיונות הוא הסדר שברשימה. מודל שנכשל (עומס, מכסה, לא קיים, לא ענה בזמן) יורד לסוף הרשימה לכמה דקות
// ואז חוזר למקומו. עד v19.23.3 "האחרון שענה" עבר לראש לתמיד, ועומס רגעי אחד במודל הראשון קיבע את מי שגיבה עליו.
// נשמר באחסון ולא בזיכרון: כשמודל תקוע סוגרים את האפליקציה, ובפתיחה הבאה אסור להתחיל בו שוב.
const GEMINI_REST_KEY = 'gympro_ai_model_rest';   // { שם מודל: שעת הכשל }
const GEMINI_REST_MS = 5 * 60 * 1000;
function _geminiResting() {
    try {
        const all = JSON.parse(localStorage.getItem(GEMINI_REST_KEY)) || {}, now = Date.now();
        return Object.fromEntries(Object.entries(all).filter(([, t]) => t <= now && now - t < GEMINI_REST_MS));
    } catch (e) { return {}; }
}
function _geminiSetRest(model, failed) {
    try {
        const rest = _geminiResting();
        if (failed) rest[model] = Date.now(); else delete rest[model];
        localStorage.setItem(GEMINI_REST_KEY, JSON.stringify(rest));
    } catch (e) {}
}
function _geminiOrderedModels(config) {
    const rest = _geminiResting();
    return [...config.models.filter(m => !rest[m]), ...config.models.filter(m => rest[m])];
}

// _geminiPost — בקשה אחת למודל אחד. הטיימר מכסה גם את קריאת גוף התשובה, לא רק את הכותרות.
// כשיש עוד מודל לנסות מחכים שני שלישים מהזמן; האחרון מקבל את כולו, כדי שרשת איטית לא תפיל את כולם.
async function _geminiPost(modelName, apiKey, body, timeoutMs, isLast) {
    const waitMs = isLast ? timeoutMs : Math.round(timeoutMs * 2 / 3);
    const start = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), waitMs);
    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: ctrl.signal
        });
        if (response.ok) _geminiSetRest(modelName, false);
        else if ([404, 429, 503].includes(response.status)) _geminiSetRest(modelName, true);
        const data = await response.json().catch(e => { if (response.ok) throw e; return {}; });
        return { ok: response.ok, status: response.status, data };
    } catch (e) {
        // חריגה גדולה מהזמן פירושה שהטלפון ישן באמצע — זה לא כשל של המודל
        if (e && e.name === 'AbortError' && Date.now() - start < waitMs + 5000) _geminiSetRest(modelName, true);
        throw e;
    } finally { clearTimeout(timer); }
}

// ── אבחון קריאות AI (הגדרות ← אבחון סוכן AI) ────────────────────────────
// כל קריאה ל-Gemini נרשמת **לפני** שהיא יוצאת לרשת ומתעדכנת בכל ניסיון מודל — כך גם ריצה
// שלא הושלמה (האפליקציה נסגרה, נתקעה) נשארת ביומן עם המודל שבו היא עמדה. מקומי בלבד:
// לא מסונכרן לענן ולא בקובץ המאוחד — זה אבחון, לא דאטה של המשתמש.
const AI_DIAG_KEY = 'gympro_ai_diag';
const AI_DIAG_MAX = 20;
const _aiDiagLive = new Set();   // ריצות שעדיין פעילות בטעינה הנוכחית של הדף
function _aiDiagLoad() {
    try { const a = JSON.parse(localStorage.getItem(AI_DIAG_KEY)); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
}
function _aiDiagSave(run) {
    try {
        const list = _aiDiagLoad().filter(r => r && r.id !== run.id);
        list.unshift(run);
        localStorage.setItem(AI_DIAG_KEY, JSON.stringify(list.slice(0, AI_DIAG_MAX)));
    } catch (e) {}
}
function _aiDiagStart(feature) {
    const run = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                  feature: feature || 'לא מזוהה', start: Date.now(), status: 'running', attempts: [] };
    _aiDiagLive.add(run.id);
    _aiDiagSave(run);
    return run;
}
// תחילת ניסיון — נכתב מיד, כדי שריצה שנקטעה תראה באיזה מודל עמדה
function _aiDiagTry(run, model) {
    if (!run) return Date.now();
    run.current = model;
    run.currentAt = Date.now();
    _aiDiagSave(run);
    return run.currentAt;
}
function _aiDiagAttempt(run, model, outcome, t0) {
    if (!run) return;
    run.attempts.push({ model, outcome, ms: Date.now() - t0 });
    delete run.current; delete run.currentAt;
    if (outcome === 'הצליח') run.model = model;
    _aiDiagSave(run);
}
function _aiDiagEnd(run, ok, err) {
    if (!run) return;
    run.status = ok ? 'ok' : 'error';
    run.ms = Date.now() - run.start;
    if (err) run.error = String((err && err.message) || err).slice(0, 200) + (err && err._details ? ` (${err._details})` : '');
    _aiDiagLive.delete(run.id);
    _aiDiagSave(run);
}
// עטיפה אחידה: ריצה חדשה, או הצטרפות לריצה קיימת (opts.diagRun — למשל fallback של תמלול)
async function _aiDiagWrap(opts, defaultFeature, fn) {
    const own = !opts.diagRun;
    const run = opts.diagRun || _aiDiagStart(opts.feature || defaultFeature);
    try { const r = await fn(run); if (own) _aiDiagEnd(run, true); return r; }
    catch (e) { if (own) _aiDiagEnd(run, false, e); throw e; }
}
function _aiDiagFmtMs(ms) { return ms == null ? '—' : (ms < 1000 ? ms + 'ms' : (ms / 1000).toFixed(1) + 'ש\''); }
function _aiDiagTime(t) { const d = new Date(t), p = x => String(x).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
function _aiDiagRunText(r) {
    const live = _aiDiagLive.has(r.id);
    const status = r.status === 'ok' ? 'הושלמה' : r.status === 'error' ? 'נכשלה'
        : live ? 'בתהליך' : 'לא הושלמה (האפליקציה נסגרה או נטענה מחדש באמצע)';
    const lines = [`${r.feature} — ${_aiDiagTime(r.start)}`, `  סטטוס: ${status}`];
    const model = r.model || r.current || (r.attempts.length ? r.attempts[r.attempts.length - 1].model : null);
    lines.push(`  מודל: ${model || '—'}${r.model ? '' : (model ? ' (לא ענה)' : '')}`);
    const total = r.ms != null ? r.ms : (live ? Date.now() - r.start : null);
    lines.push(`  זמן כולל: ${_aiDiagFmtMs(total)}${r.ms == null && live ? ' (עד עכשיו)' : ''}`);
    r.attempts.forEach((a, i) => lines.push(`  ניסיון ${i + 1}: ${a.model} — ${a.outcome} · ${_aiDiagFmtMs(a.ms)}`));
    if (r.current) lines.push(`  ניסיון ${r.attempts.length + 1}: ${r.current} — ${live ? 'ממתין לתשובה' : 'נקטע'}${live ? ' · ' + _aiDiagFmtMs(Date.now() - r.currentAt) : ''}`);
    if (r.error) lines.push(`  שגיאה: ${r.error}`);
    return lines.join('\n');
}
function buildAiDiagReport() {
    const list = _aiDiagLoad();
    if (!list.length) return 'עדיין לא נרשמו קריאות AI במכשיר הזה.';
    const out = ['הריצה האחרונה:', _aiDiagRunText(list[0])];
    const coach = list.find(r => r.feature === 'צ\'אט המאמן');
    if (coach && coach !== list[0]) out.push('', 'הריצה האחרונה של צ\'אט המאמן:', _aiDiagRunText(coach));
    const rest = list.slice(1).filter(r => r !== coach).slice(0, 8);
    if (rest.length) out.push('', 'קריאות קודמות:', rest.map(_aiDiagRunText).join('\n\n'));
    return out.join('\n');
}
let _aiDiagReport = '';
function openAiDiag() {
    const modal = document.getElementById('ai-diag-modal');
    const pre = document.getElementById('ai-diag-text');
    if (!modal || !pre) return;
    _aiDiagReport = buildAiDiagReport();
    pre.textContent = _aiDiagReport;
    modal.style.display = 'flex';
}
function closeAiDiag() { const m = document.getElementById('ai-diag-modal'); if (m) m.style.display = 'none'; }
function copyAiDiag() { if (typeof _copyText === 'function') _copyText(_aiDiagReport, 'הדוח הועתק — הדבק אותו בשיחה.'); }

/**
 * _geminiRequest — בקשת generateContent אחת עם fallback על כל המודלים.
 * payload: { systemInstruction?, contents, generationConfig } — בלי thinkingConfig (מוזרק פר-מודל ב-_geminiGenConfig).
 * opts: { timeoutMs=30000, json=false, fallbackStatuses=[400,404,429,503], feature, diagRun }
 *   feature — שם הפיצ'ר ביומן האבחון; diagRun — הצטרפות לריצת אבחון קיימת
 *   json=true → מפרסר JSON ומנסה מודל הבא גם על תשובה לא-תקינה (שימור התנהגות ה-Vision/מזון).
 * מחזיר { text, parts, finishReason, model } או את ה-JSON המפורסר כש-json=true.
 */
async function _geminiRequest(payload, opts = {}) {
    return _aiDiagWrap(opts, 'קריאת AI', run => _geminiRequestCore(payload, opts, run));
}
// _aiNetFail — הבקשה לא הגיעה או נקטעה (ולא "המודל סירב"), ולכן מנסים את המודל הבא. הנוסח תלוי במנוע:
// "Failed to fetch" בכרום, "NetworkError" בפיירפוקס, והשאר באייפון — שעד v19.23.2 לא זוהו, והקריאה נפלה
// אחרי המודל הראשון. מחזיר את הסיבה לתצוגה, או '' כשזו אינה תקלת רשת.
function _aiNetFail(e) {
    if (e && e.name === 'AbortError') return 'timeout';
    return /Failed to fetch|NetworkError|Load failed|network connection was lost|appears to be offline/i.test((e && e.message) || '')
        ? 'שגיאת רשת' : '';
}

async function _geminiRequestCore(payload, opts, run) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const timeoutMs = opts.timeoutMs || 30000;
    const fallbackStatuses = opts.fallbackStatuses || [400, 404, 429, 503];
    let lastErr = '';
    const models = _geminiOrderedModels(config);
    for (const modelName of models) {
        try {
            const body = {
                contents: payload.contents,
                generationConfig: _geminiGenConfig(modelName, payload.generationConfig)
            };
            if (payload.systemInstruction) body.system_instruction = payload.systemInstruction;
            var _t0 = _aiDiagTry(run, modelName);
            const response = await _geminiPost(modelName, config.apiKey, body, timeoutMs, modelName === models[models.length - 1]);
            const data = response.data;
            if (!response.ok) {
                _aiDiagAttempt(run, modelName, 'HTTP ' + response.status, _t0);
                if (fallbackStatuses.includes(response.status)) { lastErr = `${modelName}: ${response.status}`; continue; }
                throw new Error(`API_ERROR_${response.status}: ${data.error?.message || ''}`);
            }
            const candidate = data.candidates?.[0];
            const parts = candidate?.content?.parts || [];
            const text = parts.filter(p => !p.thought).map(p => p.text || '').join('');
            if (opts.json) {
                let parsed;
                try { parsed = JSON.parse(text); }
                catch (e) { _aiDiagAttempt(run, modelName, 'JSON שבור', _t0); lastErr = `${modelName}: bad JSON`; continue; }   // מודל החזיר JSON שבור — נסה הבא
                _aiDiagAttempt(run, modelName, 'הצליח', _t0);
                return parsed;
            }
            _aiDiagAttempt(run, modelName, 'הצליח', _t0);
            return { text, parts, finishReason: candidate?.finishReason || '', model: modelName };
        } catch (e) {
            const net = _aiNetFail(e);
            if (net) {
                _aiDiagAttempt(run, modelName, net, _t0);
                lastErr = `${modelName}: ${net}`;
                continue;
            }
            if (run && run.current) _aiDiagAttempt(run, modelName, 'שגיאה', _t0);
            throw e;
        }
    }
    const err = new Error('ALL_MODELS_FAILED');
    err._details = lastErr;
    throw err;
}

// ─── תמלול דיבור (Gemini 3.5 Transcribe) ───────────────────────────────────
// מודל ה-STT הייעודי של גוגל יושב על Interactions API — endpoint שונה מ-
// generateContent (header במקום query param, אין thinkingConfig, אין רשימת
// מודלים). לכן הוא לא עובר דרך _geminiRequest אלא דרך פונקציה משלו, עם
// נפילה חזרה ל-generateContent + אודיו inline אם ה-endpoint לא זמין למפתח.
const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const GEMINI_TRANSCRIBE_URL   = 'https://generativelanguage.googleapis.com/v1beta/interactions';
// אחרי כישלון קבוע (4xx) לא מנסים שוב בכל סט — סיבוב רשת מבוזבז לפני כל תמלול
const GEMINI_TRANSCRIBE_OFF_KEY = 'gympro_transcribe_api_off';

// חילוץ טקסט סובלני — מבנה התשובה של Interactions שונה מזה של generateContent,
// ולכן סורקים את הצורות המוכרות במקום להסתמך על נתיב יחיד.
function _pickTranscriptText(data) {
    if (!data) return '';
    if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();
    if (typeof data.transcript === 'string' && data.transcript.trim()) return data.transcript.trim();
    const fromParts = (arr) => (arr || []).map(p => (p && (p.text || p.transcript)) || '').join('').trim();
    if (Array.isArray(data.output)) {
        const t = data.output.map(o => fromParts(o && (o.content || o.parts))).join(' ').trim();
        if (t) return t;
    }
    if (Array.isArray(data.candidates)) {
        const t = fromParts(data.candidates[0]?.content?.parts);
        if (t) return t;
    }
    if (Array.isArray(data.results)) {
        const t = data.results.map(r => (r.alternatives && r.alternatives[0] && r.alternatives[0].transcript) || '').join(' ').trim();
        if (t) return t;
    }
    return '';
}

async function _transcribeViaInteractions(base64, mimeType, timeoutMs, apiKey) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let response;
    try {
        response = await fetch(GEMINI_TRANSCRIBE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
                model: GEMINI_TRANSCRIBE_MODEL,
                input: [{ type: 'audio', mime_type: mimeType, data: base64 }]
            }),
            signal: ctrl.signal
        });
    } finally { clearTimeout(timer); }
    if (!response.ok) {
        const err = new Error('TRANSCRIBE_HTTP_' + response.status);
        // 400/403/404 = ה-endpoint או המבנה לא נתמכים למפתח הזה — כיבוי קבוע
        err._permanent = [400, 401, 403, 404].includes(response.status);
        throw err;
    }
    return _pickTranscriptText(await response.json());
}

/**
 * _geminiTranscribe — אודיו base64 (רצוי audio/wav) → טקסט מתומלל.
 * מנסה קודם את מודל התמלול הייעודי; אם אינו זמין — generateContent רב-מודלי.
 */
async function _geminiTranscribe(base64, mimeType, opts = {}) {
    return _aiDiagWrap(opts, 'תמלול סט בקול', run => _geminiTranscribeCore(base64, mimeType, opts, run));
}
async function _geminiTranscribeCore(base64, mimeType, opts, run) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const timeoutMs = opts.timeoutMs || 20000;

    let skip = false;
    try { skip = localStorage.getItem(GEMINI_TRANSCRIBE_OFF_KEY) === '1'; } catch (e) {}
    if (!skip) {
        const t0 = _aiDiagTry(run, GEMINI_TRANSCRIBE_MODEL);
        try {
            const t = await _transcribeViaInteractions(base64, mimeType, timeoutMs, config.apiKey);
            _aiDiagAttempt(run, GEMINI_TRANSCRIBE_MODEL, t ? 'הצליח' : 'תשובה ריקה', t0);
            if (t) return t;
        } catch (e) {
            _aiDiagAttempt(run, GEMINI_TRANSCRIBE_MODEL, e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e), t0);
            if (e && e._permanent) { try { localStorage.setItem(GEMINI_TRANSCRIBE_OFF_KEY, '1'); } catch (e2) {} }
        }
    }

    const prompt = 'תמלל את ההקלטה. זו אמירה קצרה בעברית של מתאמן שמדווח סט אימון ' +
        '(משקל, חזרות, RIR). החזר אך ורק את הטקסט המתומלל — בלי הסבר, בלי מרכאות, בלי תוספות. ' +
        'מספרים — כתוב בספרות. אם לא נשמע דיבור — החזר מחרוזת ריקה.';
    const res = await _geminiRequest({
        contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType, data: base64 } }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 120 }
    }, { timeoutMs, diagRun: run });
    return (res.text || '').trim();
}

async function _callGeminiOneShot(prompt, opts = {}) {
    return _aiDiagWrap(opts, 'קריאת AI', run => _callGeminiOneShotCore(prompt, opts, run));
}
async function _callGeminiOneShotCore(prompt, opts, run) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');

    const models = _geminiOrderedModels(config);
    // ב5: temperature ניתן לשליטה פר-קריאה (סיכום/Refine מבקשים 0.35 לצמצום הזיה);
    // ברירת מחדל 0.7 נשמרת לזיכרון המאמן ולפיצ'ר ה-AI בארכיון שמשתמשים באותה פונקציה.
    const _freeTemp = (opts.temperature != null) ? opts.temperature : 0.7;
    const _genConfigFor = (modelName) => _geminiGenConfig(modelName, opts.freeText
        ? { temperature: _freeTemp, maxOutputTokens: opts.maxTokens || 8192 }
        : { temperature: 0.35, maxOutputTokens: opts.maxTokens || 512, responseMimeType: 'application/json' });

    // freeText — מאפשרים עד 3 סבבי המשך אם התשובה נחתכה (finishReason === 'MAX_TOKENS')
    const MAX_CONT_ROUNDS = opts.freeText ? 3 : 0;
    // timeout לניסיון בודד — בקשה תקועה עוברת למודל הבא במקום להיתקע לנצח
    const ATTEMPT_TIMEOUT_MS = opts.freeText ? 60000 : 20000;

    let lastErr = '';
    modelLoop:
    for (const modelName of models) {
        try {
            // שיחה רב-תורית — מתחילה מה-prompt, וגדלה עם כל סבב המשך
            const contents = [{ role: 'user', parts: [{ text: prompt }] }];
            const generationConfig = _genConfigFor(modelName);
            let fullText = '';

            var _t0 = _aiDiagTry(run, modelName);
            for (let round = 0; round <= MAX_CONT_ROUNDS; round++) {
                const response = await _geminiPost(modelName, config.apiKey, { contents, generationConfig }, ATTEMPT_TIMEOUT_MS, modelName === models[models.length - 1]);
                const data = response.data;
                if (!response.ok) {
                    _aiDiagAttempt(run, modelName, 'HTTP ' + response.status, _t0);
                    if (response.status === 429 || response.status === 503 || response.status === 404) {
                        lastErr = `${modelName}: ${response.status}`;
                        continue modelLoop; // עבור למודל הבא
                    }
                    throw new Error(`API_ERROR_${response.status}: ${data.error?.message || ''}`);
                }
                const candidate = data.candidates?.[0];
                const parts = candidate?.content?.parts || [];
                if (!opts.freeText) { _aiDiagAttempt(run, modelName, 'הצליח', _t0); return parts.find(p => !p.thought)?.text || ''; }

                // freeText — איחוד כל ה-parts (תשובה ארוכה עלולה להתפצל)
                const chunk = parts.filter(p => !p.thought).map(p => p.text || '').join('');
                fullText += chunk;

                // mustFinish — הקורא מחליף דאטה קיימת בתשובה, ולכן תשובה חלקית היא כשל ולא תוצאה
                if (opts.mustFinish && candidate?.finishReason !== 'STOP' && (candidate?.finishReason !== 'MAX_TOKENS' || !chunk || round === MAX_CONT_ROUNDS)) {
                    throw new Error(`${fullText.trim() ? 'התשובה נקטעה' : 'תשובה ריקה'} (${candidate?.finishReason || data.promptFeedback?.blockReason || 'בלי סיבה'})`);
                }

                // אם המודל סיים מרצונו (STOP) או שאין עוד מה לחתוך — מחזירים
                if (candidate?.finishReason !== 'MAX_TOKENS' || !chunk) { _aiDiagAttempt(run, modelName, round ? `הצליח (${round + 1} סבבים)` : 'הצליח', _t0); return fullText.trim(); }

                // נחתך באמצע — מבקשים המשך מהנקודה שבה עצר, בלי לחזור על מה שנכתב.
                // דוחפים את ה-parts המקוריים (כולל thoughtSignature) — Gemini 3 דורש זאת ב-multi-turn.
                contents.push({ role: 'model', parts });
                contents.push({ role: 'user', parts: [{ text: 'המשך בדיוק מהמקום שבו עצרת, ללא חזרה על מה שכבר נכתב וללא הקדמה.' }] });
            }
            _aiDiagAttempt(run, modelName, 'הצליח (נחתך אחרי סבבי המשך)', _t0);
            return fullText.trim();
        } catch(e) {
            // AbortError (timeout) או שגיאת רשת — מנסים את המודל הבא
            const net = _aiNetFail(e);
            if (net) {
                _aiDiagAttempt(run, modelName, net, _t0);
                lastErr = `${modelName}: ${net}`;
                continue;
            }
            if (run && run.current) _aiDiagAttempt(run, modelName, 'שגיאה', _t0);
            throw e;
        }
    }
    const err = new Error('ALL_MODELS_FAILED');
    err._details = lastErr;
    throw err;
}

async function requestAIRecommendation() {
    if (!state.currentExName) return;
    const result  = document.getElementById('set-rec-result');
    const triggers = _setRecTriggers();
    if (!triggers.length || !result) return;

    haptic('light');
    triggers.forEach(t => t.setAttribute('disabled', 'true'));
    result.className = 'set-rec-result loading';
    result.innerHTML = '<span class="material-symbols-outlined inline-arrow">hourglass_top</span> המאמן חושב על הסט הבא...';
    _openSetRecSheet();

    try {
        const prompt   = _buildRecommendationPrompt(state.currentExName);
        const raw      = await _callGeminiOneShot(prompt, { feature: 'המלצה לסט הבא' });
        const cleaned  = raw.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        const rec      = JSON.parse(cleaned);
        if (typeof rec.w !== 'number' || typeof rec.r !== 'number') throw new Error('BAD_RESPONSE');
        // הגנת רשת — מעגל מ-AI שלא ציית להוראת ה-rounding בפרומפט
        rec.w = _roundRecommendedWeight(rec.w);
        _renderAIRecommendation(rec);
    } catch (e) {
        console.warn('GymPro: AI recommendation failed', e);
        result.className = 'set-rec-result error';
        result.innerHTML = e.message === 'API_KEY_MISSING'
            ? 'נדרש להגדיר Gemini API Key בהגדרות.'
            : 'לא הצלחתי לקבל המלצה — נסה שוב או שאל ב-AI Coach.';
        setTimeout(() => dismissAIRecommendation(), 3500);
    }
}

function _renderAIRecommendation(rec) {
    _pendingAIRecommendation = rec;
    const result = document.getElementById('set-rec-result');
    if (!result) return;
    const reasonText = (rec.reason || '').replace(/[<>]/g, '');
    result.className = 'set-rec-result';
    result.innerHTML = `
        <div class="set-rec-header">
            <span class="material-symbols-outlined" style="font-size:0.95rem;">auto_awesome</span>
            המלצת המאמן
        </div>
        <div class="set-rec-vals">
            <span><span class="set-rec-num">${rec.w}</span><span class="set-rec-unit">kg</span></span>
            <span><span class="set-rec-num">×${rec.r}</span></span>
            <span><span class="set-rec-num">${rec.rir ?? '—'}</span><span class="set-rec-unit">RIR</span></span>
        </div>
        ${reasonText ? `<div class="set-rec-reason">${reasonText}</div>` : ''}
        <div class="set-rec-actions">
            <button class="set-rec-apply" onclick="applyAIRecommendation()">אשר</button>
            <button class="set-rec-dismiss" onclick="dismissAIRecommendation()">בטל</button>
        </div>
    `;
    haptic('success');
}

function applyAIRecommendation() {
    const rec = _pendingAIRecommendation;
    if (!rec) return;
    const wPicker = document.getElementById('weight-picker');
    const rPicker = document.getElementById('reps-picker');
    const rirPicker = document.getElementById('rir-picker');

    if (wPicker)   _setPickerValue(wPicker, rec.w);
    if (rPicker)   _setPickerValue(rPicker, rec.r);
    if (rirPicker && rec.rir !== undefined) _setPickerValue(rirPicker, rec.rir);

    syncStepperDisplay('weight');
    syncStepperDisplay('reps');
    syncStepperDisplay('rir');
    // syncStepperDisplay מעדכן את ui-main בלבד. בלי שתי השורות הבאות, אישור המלצה
    // מתוך ה-Live היה מעדכן את הפיקרים אבל משאיר את המספר בכרטיס "סט נוכחי" הישן.
    if (typeof _syncLiveEditSheetDisplays === 'function') _syncLiveEditSheetDisplays();
    if (typeof updateLiveViewContent === 'function') updateLiveViewContent();

    dismissAIRecommendation();
    haptic('success');
}

// בוחר את ה-option הקרוב ביותר אם הערך המדויק לא קיים — מונע סטים שלא נשמרים
function _setPickerValue(select, val) {
    if (!select || val === undefined || val === null) return;
    const target = parseFloat(val);
    let bestIdx = -1, bestDiff = Infinity;
    for (let i = 0; i < select.options.length; i++) {
        const optVal = parseFloat(select.options[i].value);
        if (isNaN(optVal)) continue;
        const diff = Math.abs(optVal - target);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    if (bestIdx >= 0) select.selectedIndex = bestIdx;
}

function dismissAIRecommendation() {
    _pendingAIRecommendation = null;
    _closeSetRecSheet();
    _setRecTriggers().forEach(t => t.removeAttribute('disabled'));
    haptic('light');
}

// ─── STEPPER HELPERS ───────────────────────────────────────────────────────

function syncStepperDisplay(field) {
    const selId  = { weight: 'weight-picker', reps: 'reps-picker', rir: 'rir-picker' };
    const dispId = { weight: 'weight-display', reps: 'reps-display', rir: 'rir-display' };
    const sel  = document.getElementById(selId[field]);
    const disp = document.getElementById(dispId[field]);
    if (!sel || !disp) return;
    const raw = sel.options[sel.selectedIndex]?.text || sel.value;
    disp.textContent = raw.replace(' kg', '');
}

function stepPicker(field, dir) {
    const selId = { weight: 'weight-picker', reps: 'reps-picker', rir: 'rir-picker' };
    const sel = document.getElementById(selId[field]);
    if (!sel) return;
    sel.selectedIndex = Math.max(0, Math.min(sel.options.length - 1, sel.selectedIndex + dir));
    syncStepperDisplay(field);
    haptic('light');
}

// ─── CUSTOM VALUE INPUT ────────────────────────────────────────────────────
// לחיצה על המספר פותחת שדה הקלדה — מאפשר ערך חופשי שלא בהכרח תואם לאינקרמנט
// של ה-picker (למשל 47.5 ק"ג או 13 חזרות). הערך מוזרק כ-option ל-select.

// _insertSortedOption — מזריק option ממוין לפי ערך מספרי. אם כבר קיים — רק בוחר.
function _insertSortedOption(select, val, text) {
    for (let i = 0; i < select.options.length; i++) {
        if (parseFloat(select.options[i].value) === val) { select.selectedIndex = i; return; }
    }
    const o = new Option(text, val);
    let inserted = false;
    for (let i = 0; i < select.options.length; i++) {
        if (parseFloat(select.options[i].value) > val) { select.add(o, select.options[i]); inserted = true; break; }
    }
    if (!inserted) select.add(o);
    o.selected = true;
}

// commitCustomValue — מאמת ומחיל ערך חופשי לפי שדה.
function commitCustomValue(field, raw) {
    let num = parseFloat(raw);
    if (isNaN(num)) return false;
    const selId = { weight: 'weight-picker', reps: 'reps-picker', rir: 'rir-picker' };
    const sel = document.getElementById(selId[field]);
    if (!sel) return false;
    if (field === 'weight') {
        if (num < 0) num = 0;
        num = parseFloat(num.toFixed(2));
        if (_effWeightMode() === 'plates') {
            // שברי פלטה מותרים (3.5); רק 0 נדחה — אין "אפס פלטות"
            if (num <= 0) num = 1;
            _insertSortedOption(sel, num, String(num));
        } else {
            _insertSortedOption(sel, num, num + ' kg');
        }
    } else if (field === 'reps') {
        num = Math.max(1, Math.round(num));
        _insertSortedOption(sel, num, String(num));
    } else { // rir
        if (num < 0) num = 0;
        _insertSortedOption(sel, num, num === 0 ? 'Fail' : String(num));
    }
    syncStepperDisplay(field);
    haptic('light');
    return true;
}

function editPickerValue(field) {
    if (field === 'weight' && _effWeightMode() === 'bw') return; // משקל גוף — אין ערך לערוך
    const dispId = { weight: 'weight-display', reps: 'reps-display', rir: 'rir-display' };
    const disp = document.getElementById(dispId[field]);
    if (!disp || disp.querySelector('input')) return;

    const current = disp.textContent.trim();
    const startVal = current === 'Fail' ? '0' : current.replace(/[^\d.]/g, '');

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'stepper-edit-input';
    input.value = startVal;
    if (field === 'reps') { input.step = '1'; input.min = '1'; }
    else { input.step = '0.5'; input.min = '0'; }

    disp.textContent = '';
    disp.appendChild(input);
    input.focus();
    input.select();

    const finish = (commit) => {
        if (input._done) return;
        input._done = true;
        if (commit && input.value !== '') commitCustomValue(field, input.value);
        else syncStepperDisplay(field); // ביטול — שחזור התצוגה הקודמת
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
}

// ─── TIMER ─────────────────────────────────────────────────────────────────

function resetAndStartTimer(customTime = null) {
    stopRestTimer(); state.seconds = 0; state.startTime = Date.now();
    let target = 90;
    if (customTime !== null) target = customTime;
    else if (state.currentEx.restTime) target = state.currentEx.restTime;
    else target = (state.exIdx === 0 && !state.clusterMode) ? 120 : 90;
    state.restTarget = target;   // לפס האימון הממוזער — היעד חי אחרת רק בתוך ה-interval

    const circle = document.getElementById('timer-progress');
    const text = document.getElementById('rest-timer');
    const clusterBar = document.getElementById('cluster-timer-bar');
    const clusterText = document.getElementById('cluster-timer-text');

    const updateUI = (mins, secs, progress) => {
        if (text) text.innerText = `${mins}:${secs}`;
        if (circle) circle.style.strokeDashoffset = 283 - (progress * 283);
        if (clusterText) clusterText.innerText = `${mins}:${secs}`;
        // r=46 → circumference 289 (זהה לטיימר ה-Live)
        if (clusterBar) clusterBar.style.strokeDashoffset = 289 - (progress * 289);
        // Sprint 4: עדכון Live View אם פעיל
        if (typeof updateLiveTimer === 'function') updateLiveTimer(mins, secs, progress);
    };

    // איפוס מיידי של ה-UI ל-00:00 — מונע ניצנוץ של ערך ישן בעשירית השנייה הראשונה
    // (ה-tick הראשון של ה-interval רץ רק אחרי 100ms, ועד אז התצוגה הייתה משוחזרת מהקודם)
    updateUI('00', '00', 0);
    // מנוחה חדשה — טבעת ה-Live חוזרת לעמוד המנוחה
    if (typeof _liveRingToRest === 'function' && document.body.classList.contains('live-mode-active')) _liveRingToRest();

    let ended = false;   // סוף המנוחה כבר טופל
    state.timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
        state.seconds = elapsed;
        const mins = Math.floor(state.seconds / 60).toString().padStart(2, '0');
        const secs = (state.seconds % 60).toString().padStart(2, '0');
        const progress = Math.min(state.seconds / target, 1);
        updateUI(mins, secs, progress);
        // פעם אחת, בבדיקה הראשונה שאחרי היעד. השוואה לשנייה המדויקת צפצפה בכל עשר הבדיקות של אותה שנייה,
        // ולא צפצפה כלל אם הטלפון ישן בה. חזרה לאפליקציה יותר מדקה אחרי הסוף — בלי צפצוף.
        if (!ended && elapsed >= target) {
            ended = true;
            if (soundEnabled && elapsed - target < 60) playBeep(2, 0.7);   // בעוצמה של עשרת הצפצופים החופפים
        }
    }, 100);

    StorageManager.saveSessionState();
}

function stopRestTimer() { if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; } }

// ─── NEXT STEP (LOG SET) ───────────────────────────────────────────────────

function nextStep() {
    haptic('medium');

    const btn = document.getElementById('btn-submit-set');
    if (btn) {
        btn.classList.remove('click-feedback');
        void btn.offsetWidth;
        btn.classList.add('click-feedback');
        setTimeout(() => btn.classList.remove('click-feedback'), 300);
    }

    const wVal = parseFloat(document.getElementById('weight-picker').value);
    const rawNote = document.getElementById('set-notes').value.trim();
    const cuePrefix = _cuesNotePrefix();
    const noteVal = cuePrefix ? (rawNote ? cuePrefix + ' ' + rawNote : cuePrefix) : rawNote;
    const wMode = _effWeightMode();

    const entry = {
        exName: state.currentExName,
        w: wVal,
        r: parseInt(document.getElementById('reps-picker').value),
        rir: document.getElementById('rir-picker').value,
        note: noteVal,
        isCluster: state.clusterMode,
        round: state.clusterMode ? state.clusterRound : null
    };
    if (wMode !== 'kg') entry.wm = wMode; // סימון שיטת המשקל — נשמר גם בארכיון
    if (state.dropMode) entry.drop = state.dropLevel;

    // "משקל אחרון" נשמר לפי יחידה — ערך פלטות וערך ק"ג לא דורסים זה את זה,
    // ולכן גם החלפה חד-פעמית נשמרת (ל-prefill של הפעם הבאה באותה יחידה).
    // דרופ לעולם לא נשמר כ"משקל אחרון" — הוא משקל מופחת בעייפות, לא משקל העבודה.
    if (!state.dropMode && wMode !== 'bw') StorageManager.saveWeight(state.currentExName, wVal, wMode);
    state.log.push(entry);
    // lastLoggedSet נשאר סט האב — הוא ה-prefill של הסט הבא, ודרופ לא אמור לגרור אותו למטה
    if (!state.dropMode) state.lastLoggedSet = entry;
    StorageManager.saveSessionState();

    if (state.clusterMode) {
        state.lastClusterRest = state.currentEx.restTime || 30;
        if (state.clusterIdx < state.activeCluster.exercises.length - 1) {
            state.clusterIdx++;
            const nextExItem = state.activeCluster.exercises[state.clusterIdx];
            const exData = state.exercises.find(e => e.name === nextExItem.name);
            if (!exData) {
                showAlert(`התרגיל "${nextExItem.name}" לא נמצא. סוגר את הסופרסט.`);
                finishCluster();
                return;
            }

            state.currentEx = deepClone(exData);
            state.currentExName = exData.name;

            _applyPlanItem(nextExItem);

            state.currentEx.sets = [{ w: 10, r: 10 }];
            state.setIdx = 0; state.lastLoggedSet = null;
            initPickers();
            document.getElementById('timer-area').style.visibility = 'visible';
            resetAndStartTimer(state.lastClusterRest);
            return;
        } else {
            finishCurrentExercise(); return;
        }
    }

    // ── דרופ סט ── (מוחרג בסבב — הזרימה שם כבר מקוננת בסבבים)
    if (state.dropMode)  { _afterDropLogged(); return; }
    if (state.dropArmed) { _enterDropMode();   return; }

    _advanceAfterSet();
}

// _advanceAfterSet — הזנב של nextStep: מעבר לסט הבא או פתיחת פאנל סיום התרגיל.
// keepTimer: לא לאתחל את המנוחה מחדש (אחרי דרופ — המנוחה כבר רצה מרגע סיום הדרופ).
function _advanceAfterSet(keepTimer) {
    _resetDropState();
    const dropPanel = document.getElementById('drop-panel');
    if (dropPanel) dropPanel.style.display = 'none';

    if (state.setIdx < state.currentEx.sets.length - 1) {
        state.setIdx++;
        document.getElementById('btn-submit-set').style.display = 'block';
        initPickers();
        document.getElementById('timer-area').style.visibility = 'visible';
        if (!keepTimer) resetAndStartTimer();
    } else {
        document.getElementById('btn-submit-set').style.display = 'none';
        document.getElementById('btn-skip-exercise').style.display = 'none';

        const actionPanel = document.getElementById('action-panel');
        actionPanel.style.display = 'block';
        actionPanel.classList.remove('is-visible');
        void actionPanel.offsetWidth;
        actionPanel.classList.add('is-visible');

        let nextName = getNextExerciseName();
        document.getElementById('next-ex-preview').innerText = `הבא בתור: ${nextName}`;
        if (!state.clusterMode) { document.getElementById('timer-area').style.visibility = 'hidden'; stopRestTimer(); }
    }
    _syncDropUI();
    if (typeof updateLiveViewContent === 'function') updateLiveViewContent();
}

// ─── DROP SET ENGINE ───────────────────────────────────────────────────────

function _resetDropState() {
    state.dropArmed = false;
    state.dropMode  = false;
    state.dropDone  = false;
    state.dropLevel = 0;
}

// דרופ נתמך רק בתרגיל רגיל — לא בתוך סבב/קלאסטר
function _dropSupported() {
    return !!state.currentEx && !state.clusterMode;
}

function _dropPct() {
    const p = state.currentEx && state.currentEx.dropPct;
    return (typeof p === 'number' && p > 0 && p < 90) ? p : DROP_DEFAULT_PCT;
}

// _dropSourceEntry — הרשומה שממנה נגזרות ברירות המחדל של הדרופ:
// סט האב, או הדרופ הקודם בשרשרת (כדי ש-DROP 2 יירד מ-DROP 1).
function _dropSourceEntry() {
    for (let i = state.log.length - 1; i >= 0; i--) {
        const l = state.log[i];
        if (!l.skip && l.exName === state.currentExName) return l;
    }
    return state.lastLoggedSet;
}

// עיגול משקל הדרופ לרשת הקפיצות של התרגיל — 37.5 ולא 37.36.
// כלפי מטה בכוונה: דרופ קל מדי הוא טעות זניחה, דרופ כבד מדי מפספס את מטרת הטכניקה.
function _roundToDropStep(w) {
    if (!isFinite(w) || w <= 0) return 0;
    if (_effWeightMode() === 'plates') return Math.max(1, Math.floor(w));
    const step = state.currentEx.step || 2.5;
    const v = parseFloat((Math.floor(w / step) * step).toFixed(2));
    // משקל קטן מקפיצה אחת (משקולת יד 2 ק"ג) — משאירים את הערך המדויק במקום 0
    return v > 0 ? v : parseFloat(w.toFixed(2));
}

function _enterDropMode() {
    if (!_dropSupported()) return;
    state.dropArmed = false;          // הסימון נצרך
    state.dropMode  = true;
    state.dropDone  = false;
    state.dropLevel = (state.dropLevel || 0) + 1;

    const dropPanel = document.getElementById('drop-panel');
    if (dropPanel) dropPanel.style.display = 'none';
    document.getElementById('btn-submit-set').style.display = 'block';

    initPickers();                    // מושך ברירות מחדל של דרופ דרך _dropSourceEntry
    document.getElementById('timer-area').style.visibility = 'visible';
    resetAndStartTimer(DROP_REST_TARGET);
    StorageManager.saveSessionState();
    haptic('medium');
}

// _afterDropLogged — הדרופ תועד. יוצאים ממצב ההקלטה אבל נשארים על מסך הדרופ,
// עם בחירה: עוד דרופ או המשך. המנוחה הרגילה מתחילה כאן — הסט האמיתי נגמר עכשיו.
function _afterDropLogged() {
    state.dropMode = false;
    state.dropDone = true;

    document.getElementById('btn-submit-set').style.display = 'none';
    document.getElementById('btn-skip-exercise').style.display = 'none';

    _renderDropPanel();

    document.getElementById('timer-area').style.visibility = 'visible';
    resetAndStartTimer();             // מנוחת התרגיל — מאפס, כי כאן הסט הסתיים
    _syncDropUI();
    StorageManager.saveSessionState();
    if (typeof updateLiveViewContent === 'function') updateLiveViewContent();
    haptic('success');
}

// _renderDropPanel — פאנל ההחלטה שאחרי דרופ. נקרא גם מ-_syncDropUI, כך
// ששחזור אימון (reload באמצע דרופ) מחזיר את המסך לאותו מצב בלי לוגיקה כפולה.
function _renderDropPanel() {
    const panel = document.getElementById('drop-panel');
    if (!panel) return;
    const atMax = (state.dropLevel || 0) >= DROP_MAX;
    const moreBtn = document.getElementById('btn-drop-more');
    if (moreBtn) moreBtn.style.display = atMax ? 'none' : 'block';
    const prev = document.getElementById('drop-panel-preview');
    if (prev) {
        const src = _dropSourceEntry();
        prev.innerText = atMax
            ? `נרשמו ${DROP_MAX} דרופים — המקסימום לסט`
            : `דרופ ${state.dropLevel} נרשם: ${src ? _fmtW(src) + ' × ' + src.r : ''}`;
    }
    const wasHidden = panel.style.display !== 'block';
    panel.style.display = 'block';
    if (wasHidden) {
        panel.classList.remove('is-visible');
        void panel.offsetWidth;
        panel.classList.add('is-visible');
    }
}

// המשך לסט הבא אחרי דרופ — בלי לאתחל את המנוחה שכבר רצה
function continueAfterDrop() { haptic('light'); _advanceAfterSet(true); }

function addAnotherDrop() {
    if ((state.dropLevel || 0) >= DROP_MAX) { showAlert(`מקסימום ${DROP_MAX} דרופים לסט.`); return; }
    _enterDropMode();
}

// ביטול דרופ פתוח — הסט האב כבר תועד, אז ממשיכים כמו סט רגיל (מנוחה מאפס)
function cancelDrop() { haptic('light'); _advanceAfterSet(false); }

// toggleDropArm — כפתור אחד, שלוש התנהגויות לפי הקשר:
// דרופ פתוח → ביטול | דרופ נרשם → עוד דרופ | אחרת → סימון/ביטול סימון לסט הנוכחי
function toggleDropArm() {
    if (!_dropSupported()) { showAlert('דרופ סט אינו נתמך בתוך סבב.'); return; }
    if (state.dropMode) { cancelDrop();     return; }
    if (state.dropDone) { addAnotherDrop(); return; }
    state.dropArmed = !state.dropArmed;
    haptic('light');
    _syncDropUI();
    StorageManager.saveSessionState();
    if (typeof updateLiveViewContent === 'function') updateLiveViewContent();
}

// _syncDropUI — מקור אמת יחיד לכל חיווי הדרופ בשתי החזיתות (מסך מפורט + Live).
// נקרא מ-initPickers, ולכן גם restoreSession מקבל אותו בחינם.
function _syncDropUI() {
    const supported = _dropSupported();
    // מעבר לסבב/תרגיל שלא תומך בדרופ מנקה דגלים שנשארו — אחרת תג DROP היה נדבק
    if (!supported && (state.dropArmed || state.dropMode || state.dropDone)) _resetDropState();
    const pill    = document.getElementById('btn-drop-toggle');
    const pillRow = document.getElementById('drop-pill-row');
    const badge   = document.getElementById('drop-badge');
    const timer   = document.getElementById('timer-area');
    const restLbl = document.getElementById('timer-resting-lbl');
    const submit  = document.getElementById('btn-submit-set');
    const liveTgl = document.getElementById('live-drop-toggle');
    const liveSw  = document.getElementById('live-drop-switch');

    // פאנל ההחלטה שאחרי דרופ — נגזר מ-state כדי שגם שחזור אימון יציג אותו נכון
    const dPanel = document.getElementById('drop-panel');
    if (dPanel) {
        if (state.dropDone) {
            _renderDropPanel();
            if (submit) submit.style.display = 'none';
            const skipBtn = document.getElementById('btn-skip-exercise');
            if (skipBtn) skipBtn.style.display = 'none';
        } else {
            dPanel.style.display = 'none';
        }
    }

    // הפיל מוסתר בסבב, בזמן פאנל סיום התרגיל, ובזמן פאנל הדרופ (שם יש כפתור משלו)
    const apVisible = (() => { const ap = document.getElementById('action-panel'); return !!(ap && ap.style.display === 'block'); })();
    if (pillRow) pillRow.style.display = (supported && !apVisible && !state.dropDone) ? 'flex' : 'none';

    if (pill) {
        pill.textContent = state.dropMode ? 'בטל דרופ'
                         : state.dropDone ? '+ דרופ נוסף'
                         : state.dropArmed ? 'דרופ מוכן · בטל'
                         : '+ דרופ סט';
        pill.classList.toggle('is-armed', !!(state.dropArmed || state.dropMode || state.dropDone));
    }

    if (badge) {
        if (state.dropMode)      { badge.style.display = 'inline-block'; badge.textContent = `DROP ${state.dropLevel}`; }
        else if (state.dropDone) { badge.style.display = 'inline-block'; badge.textContent = `DROP ${state.dropLevel} ✓`; }
        else if (state.dropArmed){ badge.style.display = 'inline-block'; badge.textContent = 'DROP SET'; }
        else                      badge.style.display = 'none';
    }

    // אחרי דרופ הפיקרים עדיין מציגים את ערכי הדרופ (הם מוסתרים מאחורי הפאנל),
    // אז השורה העליונה מתוקנת לתיאור מה שנרשם בפועל — אחרת נראה כאילו עוד בדרופ
    if (state.dropDone) {
        const hist = document.getElementById('last-set-info');
        const last = _dropSourceEntry();
        if (hist && last) {
            hist.innerText = `דרופ ${state.dropLevel} נרשם: ${_fmtW(last)} x ${last.r}`;
            hist.classList.add('drop-src');
            hist.style.display = 'block';
        }
    }

    // טבעת הטיימר — ענבר + תווית DROP רק בזמן דרופ פתוח
    if (timer)   timer.classList.toggle('is-drop', !!state.dropMode);
    if (restLbl) restLbl.textContent = state.dropMode ? 'Drop' : 'Resting';
    document.body.classList.toggle('drop-mode-active', !!state.dropMode);

    if (submit) {
        submit.classList.toggle('drop-gradient', !!state.dropMode);
        submit.innerHTML = state.dropMode
            ? 'LOG DROP &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>'
            : (state.dropArmed
                ? 'LOG SET → דרופ &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>'
                : 'LOG SET &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>');
    }

    // חזית ה-Live — אותו state, טוגל בגיליון "ערוך סט נוכחי"
    if (liveTgl) liveTgl.style.display = supported ? 'flex' : 'none';
    if (liveSw)  liveSw.classList.toggle('on', !!(state.dropArmed || state.dropMode));
    const liveLogBtn = document.getElementById('live-edit-log-btn');
    if (liveLogBtn && liveLogBtn.style.display !== 'none') {
        liveLogBtn.innerHTML = state.dropMode
            ? 'LOG DROP &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>'
            : (state.dropArmed
                ? 'LOG SET → דרופ &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>'
                : 'LOG SET &nbsp;<span class="material-symbols-outlined inline-arrow">arrow_forward</span>');
    }
}

function getNextExerciseName() {
    if (state.isInterruption) return "חזרה למסלול";
    if (state.isExtraPhase) return "תרגיל נוסף";
    // Freestyle: state.type = 'Freestyle' ואין לו תוכנית ב-state.workouts —
    // הגישה הישירה זרקה TypeError בסיום כל סט אחרון, ולכן זנב _advanceAfterSet
    // (עצירת הטיימר, _syncDropUI, updateLiveViewContent) לא רץ ומסך ה-Live "נתקע"
    if (state.isFreestyle) return "בחירת תרגיל";
    const list = _sessionPlan();
    if (state.exIdx < list.length - 1) return list[state.exIdx + 1].name;
    return "סיום אימון";
}

function finishCurrentExercise() {
    _resetDropState();
    const dropPanel = document.getElementById('drop-panel');
    if (dropPanel) dropPanel.style.display = 'none';
    document.body.classList.remove('drop-mode-active');
    // מסכי התרגיל שהסתיים כבר לא רלוונטיים ל"חזור" — כולל מסך ה-1RM שלו,
    // שאחרת נשאר בערימה ו"חזור" נחת עליו כמה תרגילים אחר כך
    state.historyStack = state.historyStack.filter(s => s !== 'ui-main' && s !== 'ui-1rm');

    if (state.clusterMode) {
        handleClusterFlow();
    } else {
        if (!state.completedExInSession.includes(state.currentExName)) state.completedExInSession.push(state.currentExName);

        if (state.isInterruption) {
            state.isInterruption = false;
            showConfirmScreen();
        } else if (state.isExtraPhase) {
            if (typeof updateVariationUI === 'function') updateVariationUI();
            if (typeof renderFreestyleChips === 'function') renderFreestyleChips();
            if (typeof renderFreestyleList === 'function') renderFreestyleList();
            navigate('ui-variation');
            StorageManager.saveSessionState();
        } else if (state.isFreestyle) {
            navigate('ui-variation');
            if (typeof updateVariationUI === 'function') updateVariationUI();
            if (typeof renderFreestyleChips === 'function') renderFreestyleChips();
            if (typeof renderFreestyleList === 'function') renderFreestyleList();
            StorageManager.saveSessionState();
        } else {
            state.exIdx++;
            checkFlow();
        }
    }
}

// ─── CLUSTER ───────────────────────────────────────────────────────────────

function handleClusterFlow() {
    navigate('ui-cluster-rest');
    if (state.clusterRound < state.activeCluster.rounds) resetAndStartTimer(state.activeCluster.clusterRest);
    else stopRestTimer();
    renderClusterRestUI();
    StorageManager.saveSessionState();
}

function renderClusterRestUI() {
    const btnSkip = document.getElementById('btn-cluster-skip-text');
    const btnExtra = document.getElementById('btn-extra-round');
    const head = document.getElementById('cluster-next-head');
    const isResting = state.clusterRound < state.activeCluster.rounds;

    if (isResting) {
        // מנוחה בין סבבים — התחלת הסבב הבא בלחיצה על התרגיל הראשון (בוטל כפתור נפרד שגלש מהמסך)
        document.getElementById('cluster-status-text').innerText = `סיום סבב ${state.clusterRound} מתוך ${state.activeCluster.rounds}`;
        btnExtra.style.display = 'none';
        btnSkip.style.display = 'block';
        btnSkip.innerText = 'סיים סבב זה והמשך';
        if (head) head.innerText = 'לחץ על התרגיל הראשון כדי להתחיל';
    } else {
        // כל הסבבים הושלמו
        document.getElementById('cluster-status-text').innerText = `הסבבים הושלמו (${state.activeCluster.rounds})`;
        document.getElementById('cluster-timer-text').innerHTML = '<span class="material-symbols-outlined">check</span>';
        btnExtra.style.display = 'block';
        btnSkip.style.display = 'block';
        btnSkip.innerText = 'סיום';
        if (head) head.innerText = 'הסבב כלל';
    }
    btnSkip.onclick = finishCluster;

    const listDiv = document.getElementById('cluster-next-list');
    const exs = state.activeCluster.exercises;
    listDiv.classList.toggle('cluster-intro-list--scroll', exs.length >= 4);
    listDiv.innerHTML = exs.map((e, i) => {
        const isStart = isResting && i === 0; // התרגיל הראשון = טריגר התחלת הסבב
        const cls = 'cluster-intro-row' + (isStart ? ' cluster-intro-row--start' : '');
        const attrs = isStart ? ' onclick="startNextRound()" role="button" tabindex="0"' : '';
        const go = isStart ? '<span class="material-symbols-outlined cluster-intro-go">play_arrow</span>' : '';
        return `<div class="${cls}"${attrs}><span class="cluster-intro-tag">${i + 1}</span><span class="cluster-intro-name">${escapeHtml(e.name)}</span>${go}</div>`;
    }).join('');
}

function startNextRound() {
    state.clusterRound++; state.clusterIdx = 0; stopRestTimer();

    const nextExItem = state.activeCluster.exercises[0];
    const exData = state.exercises.find(e => e.name === nextExItem.name);
    if (!exData) {
        showAlert(`התרגיל "${nextExItem.name}" לא נמצא. סוגר את הסופרסט.`);
        finishCluster();
        return;
    }

    state.currentEx = deepClone(exData);
    state.currentExName = exData.name;

    _applyPlanItem(nextExItem);

    state.currentEx.sets = [{ w: 10, r: 10 }];
    startRecording();
}

// addExtraRound — הוספת סבב אחרי שכל הסבבים הושלמו. בסיום הסבב האחרון
// handleClusterFlow עצר את הטיימר (ו-renderClusterRestUI החליף את התצוגה ב-✓),
// ולכן חובה להפעיל מחדש — אחרת נכנסים לסבב הנוסף בלי מנוחה נספרת.
// resetAndStartTimer מאפס גם את התצוגה ל-00:00 ואת הטבעת, ומנקה את ה-✓.
function addExtraRound() {
    state.activeCluster.rounds++;
    resetAndStartTimer(state.activeCluster.clusterRest);
    renderClusterRestUI();
    StorageManager.saveSessionState();
}

function finishCluster() {
    // הסבב כפי שבוצע (כולל החלפות וסדר פנימי) — לגיליון "תרגילים באימון"
    if (state.activeCluster && !state.isExtraPhase) _setPlanSlot((state.activeCluster.exercises || []).map(e => e.name));
    state.clusterMode = false; state.activeCluster = null;
    document.getElementById('ui-main').classList.remove('cluster');
    if (state.isExtraPhase) {
        finish();
        return;
    }
    state.exIdx++;
    checkFlow();
}

// ─── SKIP / EXTRA SET ──────────────────────────────────────────────────────

function skipCurrentExercise() {
    showConfirm("לדלג על תרגיל זה ולעבור לבא?", () => {
        state.log.push({
            skip: true,
            exName: state.currentExName,
            isCluster: state.clusterMode,
            round: state.clusterMode ? state.clusterRound : null
        });

        if (state.clusterMode) {
            if (state.clusterIdx < state.activeCluster.exercises.length - 1) {
                state.clusterIdx++;

                const nextExItem = state.activeCluster.exercises[state.clusterIdx];
                const exData = state.exercises.find(e => e.name === nextExItem.name);
                if (!exData) {
                    showAlert(`התרגיל "${nextExItem.name}" לא נמצא. סוגר את הסופרסט.`);
                    finishCluster();
                    return;
                }

                state.currentEx = deepClone(exData);
                state.currentExName = exData.name;

                _applyPlanItem(nextExItem);

                state.currentEx.sets = [{ w: 10, r: 10 }];
                state.setIdx = 0; state.lastLoggedSet = null;
                initPickers();
                resetAndStartTimer(state.lastClusterRest || 30);
            } else {
                finishCurrentExercise();
            }
        } else {
            finishCurrentExercise();
        }
    });
}

// skipCluster — דילוג על סבב שלם ממסך המבוא: כל תרגיליו נרשמים כמדולגים
function skipCluster() {
    showConfirm("לדלג על כל הסבב ולעבור לתרגיל הבא?", () => {
        if (!state.clusterMode || !state.activeCluster) return;
        state.activeCluster.exercises.forEach(ex => {
            state.log.push({ skip: true, exName: ex.name, isCluster: true, round: state.clusterRound });
        });
        finishCluster();
    });
}

function finishClusterRound() {
    showConfirm("האם לסיים את הסבב הנוכחי ולדלג על יתר התרגילים?", () => {
        state.log.push({
            skip: true,
            exName: state.currentExName,
            isCluster: state.clusterMode,
            round: state.clusterMode ? state.clusterRound : null
        });

        for (let i = state.clusterIdx + 1; i < state.activeCluster.exercises.length; i++) {
            state.log.push({
                skip: true,
                exName: state.activeCluster.exercises[i].name,
                isCluster: state.clusterMode,
                round: state.clusterMode ? state.clusterRound : null
            });
        }
        handleClusterFlow();
    });
}

function addExtraSet() {
    _resetDropState();
    state.setIdx++;
    state.currentEx.sets.push({ ...state.currentEx.sets[state.setIdx - 1] });

    const dropPanel = document.getElementById('drop-panel');
    if (dropPanel) dropPanel.style.display = 'none';
    const actionPanel = document.getElementById('action-panel');
    actionPanel.style.display = 'none';
    actionPanel.classList.remove('is-visible');

    document.getElementById('btn-submit-set').style.display = 'block';
    initPickers();
    document.getElementById('timer-area').style.visibility = 'visible';
    resetAndStartTimer();
}

// ─── INTERRUPTION / EXTRA PHASE ────────────────────────────────────────────

function interruptWorkout() {
    // לפני סבב: התרגיל הנוסף הוא תרגיל רגיל. exIdx עדיין על הסבב, ולכן הוא הבא אחריו
    state.clusterMode = false; state.activeCluster = null;
    state.isInterruption = true;
    if (typeof updateVariationUI === 'function') updateVariationUI();
    if (typeof renderFreestyleChips === 'function') renderFreestyleChips();
    if (typeof renderFreestyleList === 'function') renderFreestyleList();
    navigate('ui-variation');
    StorageManager.saveSessionState();
}

function resumeWorkout() {
    state.isInterruption = false;
    showConfirmScreen();
}

function startExtraPhase() {
    state.isExtraPhase = true;
    if (typeof updateVariationUI === 'function') updateVariationUI();
    if (typeof renderFreestyleChips === 'function') renderFreestyleChips();
    if (typeof renderFreestyleList === 'function') renderFreestyleList();
    navigate('ui-variation');
    StorageManager.saveSessionState();
}

function finishExtraPhase() {
    if (typeof finish === 'function') finish();
}

// ─── EXTRA CLUSTER ─────────────────────────────────────────────────────────

function startExtraCluster() {
    navigate('ui-extra-cluster');
    renderExtraClusterList();
    StorageManager.saveSessionState();
}

function renderExtraClusterList() {
    const container = document.getElementById('extra-cluster-list');
    if (!container) return;
    container.innerHTML = '';

    let found = false;
    Object.keys(state.workouts).forEach(workoutName => {
        const plan = state.workouts[workoutName];
        if (!Array.isArray(plan)) return;

        plan.forEach((item, idx) => {
            if (item.type !== 'cluster') return;
            if (!item.exercises || item.exercises.length === 0) return;
            found = true;

            const meta = state.workoutMeta[workoutName];
            const color = (meta && meta.color) ? meta.color : 'var(--type-free)';

            const card = document.createElement('button');
            card.className = 'menu-card tall';
            const exNames = item.exercises.map(e => e.name).join(' · ');
            card.innerHTML = `
                <div class="flex-between w-100 mb-xs">
                    <h3 style="color:${color}">${escapeHtml(workoutName)}</h3>
                    <span class="text-xs color-dim">${item.rounds} סבבים · ${item.exercises.length} תרגילים</span>
                </div>
                <p style="margin:0;font-size:0.82em;color:var(--text-dim);">${escapeHtml(exNames)}</p>`;
            card.onclick = () => selectExtraCluster(workoutName, idx);
            container.appendChild(card);
        });
    });

    if (!found) {
        container.innerHTML = '<p class="text-center color-dim mt-lg">אין סבבים מוגדרים בתוכניות</p>';
    }
}

function selectExtraCluster(workoutName, clusterIdx) {
    const plan = state.workouts[workoutName];
    if (!plan) return;
    const item = plan[clusterIdx];
    if (!item || item.type !== 'cluster') return;

    state.isExtraPhase = true;
    state.clusterMode  = true;
    state.activeCluster = deepClone(item);
    state.clusterIdx   = 0;
    state.clusterRound = 1;
    state.lastClusterRest = item.clusterRest || 120;

    showConfirmScreen();
    StorageManager.saveSessionState();
}

// ─── FREESTYLE ─────────────────────────────────────────────────────────────

function startFreestyle() {
    if (_minBlocked()) return;
    _minEndWorkout();
    state.type = 'Freestyle'; state.log = []; state.completedExInSession = []; state.derivedUsed = {};
    _resetSessionPlan();
    state.isFreestyle = true; state.isExtraPhase = false; state.isInterruption = false;
    state.workoutStartTime = Date.now();
    state.sessionElapsedSecs = 0;

    state.freestyleFilter = 'all';
    document.getElementById('freestyle-search').value = '';

    if (typeof updateVariationUI === 'function') updateVariationUI();
    navigate('ui-variation');

    if (typeof renderFreestyleChips === 'function') renderFreestyleChips();
    if (typeof renderFreestyleList === 'function') renderFreestyleList();

    startSessionTimer();
    StorageManager.saveSessionState();
}

function updateVariationUI() {
    const resumeBtn = document.getElementById('btn-var-resume');
    const finishExtraBtn = document.getElementById('btn-var-finish-extra');
    const contextContainer = document.getElementById('variation-context-container');
    const title = document.getElementById('variation-title');
    const freestyleFinish = document.getElementById('freestyle-finish-float');

    resumeBtn.style.display = 'none';
    finishExtraBtn.style.display = 'none';
    contextContainer.style.display = 'none';
    if (freestyleFinish) freestyleFinish.style.display = 'none';

    if (state.isInterruption) {
        title.innerText = "הוספת תרגיל";
        contextContainer.style.display = 'block';
        resumeBtn.style.display = 'flex';
    } else if (state.isExtraPhase) {
        title.innerText = "תרגילי אקסטרה";
        contextContainer.style.display = 'block';
        finishExtraBtn.style.display = 'block';
        finishExtraBtn.innerText = "סיום אימון";
    } else {
        title.innerText = "בחר תרגיל";
        // כפתור סיום אימון floating — מוצג רק אם כבר בוצע לפחות תרגיל אחד
        if (freestyleFinish && state.isFreestyle && state.completedExInSession.length > 0) {
            freestyleFinish.style.display = 'block';
        }
    }
}

function renderFreestyleChips() {
    const container = document.getElementById('variation-chips');
    container.innerHTML = "";

    const muscles = ['all', 'חזה', 'גב', 'רגליים', 'כתפיים', 'יד קדמית', 'יד אחורית', 'בטן', 'קליסטניקס', 'בוצעו'];
    const labels = { 'all': 'הכל' };

    muscles.forEach(m => {
        const btn = document.createElement('button');
        btn.className = `chip ${state.freestyleFilter === m ? 'active' : ''}`;
        btn.innerText = labels[m] || m;
        btn.onclick = () => {
            state.freestyleFilter = m;
            renderFreestyleChips();
            renderFreestyleList();
        };
        container.appendChild(btn);
    });
}

function renderFreestyleList() {
    const options = document.getElementById('variation-options');
    options.innerHTML = "";

    const searchVal = document.getElementById('freestyle-search').value.toLowerCase();

    let filtered = state.exercises.filter(ex => {
        const isDone = state.completedExInSession.includes(ex.name);
        if (state.freestyleFilter === 'בוצעו') return isDone;
        if (isDone) return false;

        const matchesSearch = ex.name.toLowerCase().includes(searchVal);
        if (!matchesSearch) return false;

        if (state.freestyleFilter === 'all') return true;
        if (state.freestyleFilter === 'יד קדמית') return ex.muscles.includes('biceps');
        if (state.freestyleFilter === 'יד אחורית') return ex.muscles.includes('triceps');
        return ex.muscles.includes(state.freestyleFilter);
    });

    filtered.sort((a, b) => a.name.localeCompare(b.name));

    if (filtered.length === 0) {
        options.innerHTML = state.freestyleFilter === 'בוצעו'
            ? `<p class="text-center color-dim mt-md">טרם בוצעו תרגילים</p>`
            : `<p class="text-center color-dim mt-md">לא נמצאו תרגילים</p>`;
        return;
    }

    filtered.forEach(ex => {
        const card = document.createElement('div');
        card.className = "ex-card";
        card.innerHTML = buildExCardInner(ex.name, ex.muscles);
        card.onclick = () => {
            state.currentEx = deepClone(ex);
            state.currentExName = ex.name;
            if (!state.currentEx.sets || state.currentEx.sets.length < 3) state.currentEx.sets = [{ w: 10, r: 10 }, { w: 10, r: 10 }, { w: 10, r: 10 }];
            startRecording();
        };
        options.appendChild(card);
    });
}

// ─── SWAP MENU ─────────────────────────────────────────────────────────────

// SWAP-ORDER-START
/** תרגילים שאפשר להחליף איתם סדר. סבב ואירובי אין להם name —
 *  כרטיס עליהם זורק ב-getExInitials ומפיל את מסך ההחלפה לפני שהוא נפתח. */
function _swapOrderCandidates(list, exIdx) {
    return (list || [])
        .map((item, idx) => ({ item, idx }))
        .filter(({ item, idx }) =>
            idx > exIdx &&
            !!item &&
            item.type !== 'cluster' &&
            item.type !== 'cardio' &&
            typeof item.name === 'string' &&
            item.name.length > 0
        );
}
// SWAP-ORDER-END

function openSwapMenu() {
    _renderSwapMenu('');
    navigate('ui-swap-list');
    StorageManager.saveSessionState();
}

function _renderSwapMenu(searchVal) {
    const container = document.getElementById('swap-container');
    container.innerHTML = "";

    const workoutList = _sessionPlan();
    /** חיפוש תרגיל מ-state לפי שם — לקבלת muscles */
    const findEx = (name) => state.exercises.find(e => e.name === name);

    // ── מצב סבב פעיל ──
    // ההחלפה חלה על state.activeCluster, שהוא clone של פריט התוכנית — כלומר על
    // שאר הסבבים באימון הנוכחי בלבד, בלי לגעת בתוכנית השמורה.
    const inCluster = !!(state.clusterMode && state.activeCluster);
    // תרגילים שכבר נמצאים בסבב — אין טעם להציע אותם כמחליפים (הם ירוצו ממילא)
    const clusterNames = inCluster
        ? (state.activeCluster.exercises || []).map(e => e.name).filter(n => n !== state.currentExName)
        : [];
    const isTaken = (name) => state.completedExInSession.includes(name) || clusterNames.includes(name);

    if (inCluster) {
        const note = document.createElement('p');
        note.className = "swap-cluster-note";
        note.innerText = 'ההחלפה תחול על שאר הסבבים באימון הזה. התוכנית השמורה לא משתנה.';
        container.appendChild(note);
    }

    // ── מומלצים: וריאציות מהקבוצות הקיימות ──
    const variations = getSubstitutes(state.currentExName)
        .filter(name => !isTaken(name))
        .sort((a, b) => a.localeCompare(b));
    if (variations.length > 0) {
        const titleVar = document.createElement('div');
        titleVar.className = "ex-section-label";
        titleVar.innerText = "מחליפים מומלצים";
        container.appendChild(titleVar);
        variations.forEach(vName => {
            const exData = findEx(vName);
            const card = document.createElement('div');
            card.className = "ex-card";
            card.innerHTML = buildExCardInner(vName, exData ? exData.muscles : []);
            card.onclick = () => {
                if (inCluster) { _applyClusterSwap(vName); return; }
                state.currentExName = vName;
                _setPlanSlot([vName]);
                state.historyStack.pop();
                showConfirmScreen(vName);
            };
            container.appendChild(card);
        });
    }

    // ── סידור מחדש בתוך הסבב (רק תרגילים שטרם בוצעו בסבב הנוכחי) ──
    if (inCluster) {
        const exs = state.activeCluster.exercises || [];
        const later = exs.map((ex, i) => ({ ex, i })).filter(({ i }) => i > state.clusterIdx);
        if (later.length > 0) {
            const titleOrder = document.createElement('div');
            titleOrder.className = "ex-section-label";
            titleOrder.innerText = "החלף סדר בתוך הסבב";
            container.appendChild(titleOrder);
            later.forEach(({ ex, i }) => {
                const exData = findEx(ex.name);
                const card = document.createElement('div');
                card.className = "ex-card";
                card.innerHTML = buildExCardInner(ex.name, exData ? exData.muscles : []);
                card.onclick = () => _reorderClusterCurrent(i);
                container.appendChild(card);
            });
        }
    }

    // ── החלפת סדר ──
    // בסבב פעיל exIdx מצביע על בלוק הקלאסטר כולו, ולכן החלפה ברמת הבלוקים
    // הייתה מחליפה את הסבב הרץ עם בלוק אחר ומשבשת את הזרימה. שם הסידור
    // מחדש מתבצע פנימית — ראה _renderClusterSwapMenu.
    if (workoutList && !state.clusterMode) {
        const remaining = _swapOrderCandidates(workoutList, state.exIdx);
        if (remaining.length > 0) {
            const titleOrder = document.createElement('div');
            titleOrder.className = "ex-section-label";
            titleOrder.innerText = "החלף סדר עם תרגיל אחר";
            container.appendChild(titleOrder);
            remaining.forEach(({ item, idx }) => {
                const exData = findEx(item.name);
                const card = document.createElement('div');
                card.className = "ex-card";
                card.innerHTML = buildExCardInner(item.name, exData ? exData.muscles : []);
                card.onclick = () => {
                    _swapSessionOrder(state.exIdx, idx);
                    state.historyStack.pop();
                    showConfirmScreen();
                };
                container.appendChild(card);
            });
        }
    }

    // ── כל התרגילים (חיפוש חופשי) ──
    const titleAll = document.createElement('div');
    titleAll.className = "ex-section-label";
    titleAll.innerText = "כל התרגילים";
    container.appendChild(titleAll);

    const sv = (searchVal || '').toLowerCase();
    const allFiltered = state.exercises
        .filter(ex => ex.name !== state.currentExName && !isTaken(ex.name))
        .filter(ex => !sv || ex.name.toLowerCase().includes(sv))
        .sort((a, b) => a.name.localeCompare(b.name));

    allFiltered.forEach(ex => {
        const card = document.createElement('div');
        card.className = "ex-card";
        card.innerHTML = buildExCardInner(ex.name, ex.muscles);
        card.onclick = () => {
            if (inCluster) { _applyClusterSwap(ex.name); return; }
            state.currentExName = ex.name;
            _setPlanSlot([ex.name]);
            state.currentEx = deepClone(ex);
            if (!state.currentEx.sets || state.currentEx.sets.length === 0) {
                state.currentEx.sets = [{ w: 20, r: 10 }, { w: 20, r: 10 }, { w: 20, r: 10 }];
            }
            state.historyStack.pop();
            showConfirmScreen(ex.name);
        };
        container.appendChild(card);
    });

    if (allFiltered.length === 0 && sv) {
        const p = document.createElement('p');
        p.className = "text-center color-dim";
        p.innerText = "לא נמצאו תרגילים";
        container.appendChild(p);
    }
}

/* ─── CLUSTER SWAP — החלפת תרגיל בתוך סבב פעיל (v19.5) ──────────────────────
 * בסבב אין מסך אישור לכל תרגיל (המעבר קורה בתוך nextStep), ולכן כפתור ההחלפה
 * של ui-confirm לא נגיש שם. הכניסה כאן היא מתפריט שלוש-הנקודות.
 * ההחלפה חלה על state.activeCluster — clone של פריט התוכנית (ראה checkFlow) —
 * כלומר על שאר הסבבים באימון הנוכחי, ולעולם לא על התוכנית השמורה.
 * סטים שכבר נרשמו שומרים את שם התרגיל המקורי: זה תיאור נאמן של מה שבוצע. */

// navigate() עוצר את טיימר המנוחה בכל מעבר שאינו ui-main. פתיחת מסך ההחלפה
// אינה אמורה לאפס מנוחה שרצה — לכן שומרים את נקודת ההתחלה וממשיכים ממנה.
let _clusterSwapRestSnap = null;

function _syncClusterSwapMenuItem() {
    const item = document.getElementById('wq-cluster-swap-item');
    if (!item) return;
    // רק ב-ui-main: ב-ui-cluster-rest אין "תרגיל נוכחי" ו-clusterIdx כבר לא רלוונטי
    const show = !!(state.clusterMode && state.activeCluster && _activeScreenId() === 'ui-main');
    item.style.display = show ? 'flex' : 'none';
}

function openClusterSwapMenu() {
    if (!state.clusterMode || !state.activeCluster) return;
    _clusterSwapRestSnap = state.timerInterval
        ? { startTime: state.startTime, target: state.lastClusterRest || 30 }
        : null;
    _renderSwapMenu('');
    const search = document.getElementById('swap-search');
    if (search) search.value = '';
    navigate('ui-swap-list');
    StorageManager.saveSessionState();
}

// _restoreClusterSwapRest — נקרא מ-initPickers, שהוא הנקודה המשותפת לשני מסלולי
// היציאה ממסך ההחלפה (בחירת תרגיל וגם "ביטול" דרך _doBack).
function _restoreClusterSwapRest() {
    const snap = _clusterSwapRestSnap;
    _clusterSwapRestSnap = null;
    if (!snap || !state.clusterMode) return;
    resetAndStartTimer(snap.target);
    state.startTime = snap.startTime;   // המשך מאותה נקודה במקום איפוס
}

// _rebindClusterCurrentEx — בונה מחדש את התרגיל הפעיל מפריט הסבב שבאינדקס הנוכחי.
// מקביל ללוגיקת המעבר ב-nextStep, ומכבה isCalc במפורש: בסבב confirmExercise
// מכבה אותו, וכאן עוקפים אותו — תרגיל MAIN שנשלף מהמאגר היה נכנס למסלול המחושב.
function _rebindClusterCurrentEx() {
    const item = state.activeCluster.exercises[state.clusterIdx];
    const exData = item && state.exercises.find(e => e.name === item.name);
    if (!exData) {
        showAlert(`התרגיל "${item ? item.name : ''}" לא נמצא במאגר.`);
        return false;
    }
    state.currentEx = deepClone(exData);
    state.currentExName = exData.name;
    state.currentEx.isCalc = false;

    _applyPlanItem(item);

    state.currentEx.sets = [{ w: 10, r: 10 }];
    state.setIdx = 0;
    state.lastLoggedSet = null;
    return true;
}

function _returnToClusterMain() {
    // navigate מקצץ את הערימה חזרה ל-ui-main הקיים (single-instance) — אין כפילות
    _setNavDirection('back');
    navigate('ui-main');
    initPickers();
    if (typeof _syncDropUI === 'function') _syncDropUI();
    if (typeof updateLiveViewContent === 'function') updateLiveViewContent();
    StorageManager.saveSessionState();
}

// _applyClusterSwap — מחליף את התרגיל שבאינדקס הנוכחי בסבב. מה עובר למחליף: ראה _substituteItem.
function _applyClusterSwap(newName) {
    if (!state.clusterMode || !state.activeCluster) return;
    const prev = state.activeCluster.exercises[state.clusterIdx] || {};
    state.activeCluster.exercises[state.clusterIdx] = _substituteItem(prev, newName);

    if (!_rebindClusterCurrentEx()) {
        state.activeCluster.exercises[state.clusterIdx] = prev;   // גלגול לאחור
        return;
    }
    haptic('success');
    _returnToClusterMain();
}

// _reorderClusterCurrent — מחליף את מיקום התרגיל הנוכחי עם תרגיל מאוחר יותר
// באותו סבב. משנה את סדר הריצה מכאן והלאה, לרבות בסבבים הבאים.
function _reorderClusterCurrent(targetIdx) {
    if (!state.clusterMode || !state.activeCluster) return;
    const arr = state.activeCluster.exercises || [];
    if (targetIdx <= state.clusterIdx || targetIdx >= arr.length) return;
    const tmp = arr[state.clusterIdx];
    arr[state.clusterIdx] = arr[targetIdx];
    arr[targetIdx] = tmp;

    if (!_rebindClusterCurrentEx()) {
        arr[targetIdx] = arr[state.clusterIdx];   // גלגול לאחור
        arr[state.clusterIdx] = tmp;
        return;
    }
    haptic('success');
    _returnToClusterMain();
}

// ─── COACH SUMMARY STATE ───────────────────────────────────────────────────
let _coachSummaryText = null;       // טקסט הסיכום שנוצר ע"י המאמן לאימון הנוכחי
let _coachSummaryPromise = null;    // ה-Promise של היצירה (כדי ש"שמור וסגור" יוכל להמתין)

// ─── WEEK-END MARKER (תפריט שלוש-נקודות) ───────────────────────────────────
// סימון "סיום שבוע" נקבע במהלך האימון. ברירת מחדל: לחוץ ביום שבת (getDay()===6).
// מפעיל סיכום שבועי/בלוק במסך הסיכום.

function isWeekEndMarked() {
    if (typeof state.weekEndFlag === 'boolean') return state.weekEndFlag;
    return new Date().getDay() === 6; // שבת
}

function _syncWeekEndMenuItem() {
    const item = document.getElementById('wq-weekend-item');
    const lbl  = document.getElementById('wq-weekend-state');
    if (!item || !lbl) return;
    const on = isWeekEndMarked();
    item.classList.toggle('active', on);
    lbl.textContent = on ? 'פעיל' : 'כבוי';
}

function toggleWeekEnd() {
    state.weekEndFlag = !isWeekEndMarked();
    _syncWeekEndMenuItem();
    StorageManager.saveSessionState();
    haptic('light');
}

// ─── FINISH WORKOUT & SUMMARY ──────────────────────────────────────────────

function finish() {
    stopRestTimer();
    state.finishedAt = Date.now();   // השעה שנרשמת בארכיון — לא מתי לחצו "שמור וסגור"
    state.workoutDurationMins = state.sessionElapsedSecs ? Math.round(state.sessionElapsedSecs / 60) : 0;

    // שמירה מיידית לארכיון — מונע אובדן מידע אם המשתמש לא ילחץ "שמור וסגור".
    // upsert לפי state.archivedTimestamp; כאן מתחיל אימון חדש אז מאפסים.
    _coachSummaryText = null;
    _coachSummaryPromise = null;
    // R5: timestamp הארכיון = sessionId של הגשר (upsert יחיד, אנטי-collision) אם קיים.
    // אסור לאפס timestamp קיים — finish() שנקרא פעמיים על אותו אימון היה יוצר
    // רשומת ארכיון שנייה במקום upsert לרשומה הקיימת
    state.archivedTimestamp = state.liveSessionId || state.archivedTimestamp || null;
    const saved = _saveToArchive('');
    if (saved) _backupArchiveQuietly();

    const summaryNote = document.getElementById('summary-note');
    if (summaryNote) summaryNote.value = '';

    navigate('ui-summary');
    buildSummaryUI();
    StorageManager.saveSessionState();
    if (!saved) _archiveSaveFailed(_retryFinishSave);
}

// _backupArchiveQuietly — גיבוי הארכיון לענן אחרי סיום אימון; רק כשל מוצג.
function _backupArchiveQuietly() {
    if (typeof FirebaseManager === 'undefined' || !FirebaseManager.isConfigured()) return;
    FirebaseManager.saveArchiveToCloud()
        .then(ok => notifyCloudSaveFailure(ok, 'archive', 'גיבוי ארכיון'))
        .catch(() => {});
}

// _retryFinishSave — שמירה חוזרת ממסך הסיכום אחרי שהראשונה נכשלה (אירובי וכוח).
function _retryFinishSave() {
    const noteEl = document.getElementById('summary-note');
    const note = noteEl ? noteEl.value.trim() : '';
    if (!(isCardioSession() ? _saveCardioToArchive(note) : _saveToArchive(note))) { _archiveSaveFailed(_retryFinishSave); return; }
    _backupArchiveQuietly();
    buildSummaryUI();
    showCloudToast('האימון נשמר בארכיון', true);
}

// _summaryNoteHtml — שדה ההערה של מסך הסיכום (כוח ואירובי). הערך: מה שהוקלד, ואחרת מה שכבר נשמר
// ברשומה. עד v19.23.2 כל רינדור מחדש (עריכת סט, שחזור אחרי סגירה) בנה שדה ריק, ו"שמור וסגור"
// דרס איתו את ההערה.
function _summaryNoteHtml(entry) {
    const el = document.getElementById('summary-note');
    const val = (el && el.value) || (entry && entry.note) || '';
    return `<input type="text" id="summary-note" class="summary-note-input" placeholder="איך היה האימון? (הערה כללית לארכיון)..." value="${escapeHtml(val)}">`;
}

function buildSummaryUI() {
    const area = document.getElementById('summary-content-area');
    if (!area) return;
    // אירובי — מסך סיכום משלו: אותם מדדים, בלי סיכום מאמן ובלי נפח/סטים
    if (typeof isCardioSession === 'function' && isCardioSession()) { buildCardioSummaryUI(area); return; }

    // אותו תאריך ושעה שנרשמו בארכיון — גם כשהמסך משוחזר למחרת
    const { date: dateStr, time: timeStr } = _archiveStamp(state.archivedTimestamp || Date.now(), state.finishedAt);

    const realSets = state.log.filter(l => !l.skip);
    const setsCount = realSets.filter(l => !l.drop).length;   // דרופ אינו סט נוסף

    // בניית סגמנטים בסדר הביצוע (normal per-exercise, cluster per-block)
    const segments = [];
    realSets.forEach(entry => {
        const last = segments[segments.length - 1];
        if (!entry.isCluster) {
            if (last && last.type === 'normal' && last.exName === entry.exName) {
                last.sets.push(entry);
            } else {
                segments.push({ type: 'normal', exName: entry.exName, sets: [entry] });
            }
        } else {
            if (last && last.type === 'cluster') {
                last.sets.push(entry);
            } else {
                segments.push({ type: 'cluster', sets: [entry] });
            }
        }
    });

    let totalVol = 0;
    let cardsHtml = '';

    const mainExNames = new Set();
    if (state.workouts && state.workouts[state.type]) {
        state.workouts[state.type].forEach(item => { if (item.isMain && item.type !== 'cluster') mainExNames.add(item.name); });
    }

    segments.forEach(seg => {
        if (seg.type === 'normal') {
            let exVol = 0, setRows = '';
            const _row = (s, label, isDrop) => {
                exVol += _setVol(s);
                const realIdx = realSets.indexOf(s);
                const noteStr = s.note ? ` | ${escapeHtml(s.note)}` : '';
                const rirStr = s.rir !== undefined ? s.rir : '—';
                return `
                <div class="set-row${isDrop ? ' set-row--drop' : ''}">
                    <div class="set-num">${label}</div>
                    <div class="set-details">${_fmtW(s)} × ${s.r} <span style="opacity:0.5;font-size:0.85em">(RIR ${rirStr}${noteStr})</span></div>
                    <button class="set-edit-btn" onclick="openSummaryEditSetModal(${realIdx})">ערוך</button>
                </div>`;
            };
            // דרופים מקוננים תחת סט האב, והמספור לא זז — דרופ אינו סט נוסף
            _groupSetsWithDrops(seg.sets).forEach((g, i) => {
                setRows += _row(g.entry, (i + 1).toString().padStart(2, '0'), false);
                g.drops.forEach(d => { setRows += _row(d, 'D' + (d.drop || 1), true); });
            });
            totalVol += exVol;
            const volStr = exVol >= 1000 ? (exVol / 1000).toFixed(1) + 't' : exVol + 'kg';
            const exTM = mainExNames.has(seg.exName) ? _displayTM(seg.exName) : null;
            const tmBadgeHtml = exTM != null ? `<span class="card-tm-badge">TM ${exTM}kg</span>` : '';

            cardsHtml += `
            <div class="obsidian-card">
                <div class="card-header">
                    <h3 class="card-title">${escapeHtml(seg.exName)}${tmBadgeHtml}</h3>
                    <span class="card-vol">${volStr}</span>
                </div>
                ${setRows}
            </div>`;
        } else {
            // Cluster — קבץ לפי סבב
            const byRound = {};
            seg.sets.forEach(s => {
                if (!byRound[s.round]) byRound[s.round] = [];
                byRound[s.round].push(s);
            });
            let clusterVol = 0, roundRows = '';
            Object.keys(byRound).sort((a, b) => +a - +b).forEach(roundNum => {
                const roundSets = byRound[roundNum];
                clusterVol += roundSets.reduce((sum, s) => sum + _setVol(s), 0);
                
                roundRows += `<div class="summary-cluster-title">סבב ${roundNum}</div>`;
                
                roundSets.forEach((s, i) => {
                    const realIdx = realSets.indexOf(s);
                    const noteStr = s.note ? ` | ${escapeHtml(s.note)}` : '';
                    const rirStr = s.rir !== undefined ? s.rir : '—';
                    roundRows += `
                    <div class="set-row">
                        <div class="set-num">${(i + 1).toString().padStart(2, '0')}</div>
                        <div class="set-details">
                            <span style="color:var(--text-dim);font-size:0.85em;margin-left:6px;">${escapeHtml(s.exName)}</span><br>
                            ${_fmtW(s)} × ${s.r} <span style="opacity:0.5;font-size:0.85em">(RIR ${rirStr}${noteStr})</span>
                        </div>
                        <button class="set-edit-btn" onclick="openSummaryEditSetModal(${realIdx})">ערוך</button>
                    </div>`;
                });
            });
            totalVol += clusterVol;
            const clusterVolStr = clusterVol >= 1000 ? (clusterVol / 1000).toFixed(1) + 't' : clusterVol + 'kg';
            const exNames = [...new Set(seg.sets.map(s => s.exName))].join(' + ');
            
            cardsHtml += `
            <div class="obsidian-card">
                <div class="card-header">
                    <h3 class="card-title">סבב: ${escapeHtml(exNames)}</h3>
                    <span class="card-vol">${clusterVolStr}</span>
                </div>
                ${roundRows}
            </div>`;
        }
    });

    const totalVolStr = totalVol >= 1000 ? (totalVol / 1000).toFixed(1) + 't' : totalVol + 'kg';

    const hasAIKey = !!StorageManager.getAIConfig().apiKey;
    const coachCardHtml = hasAIKey ? `
        <div id="coach-summary-card" class="coach-summary-card">
            <div class="coach-card-header">
                <span class="coach-card-title"><span class="material-symbols-outlined">neurology</span> סיכום המאמן</span>
                <span id="coach-scope-badge" class="coach-scope-badge"></span>
            </div>
            <div id="coach-card-body" class="coach-card-body"></div>
            <div id="coach-refine" class="coach-refine" hidden>
                <button class="coach-refine-toggle" onclick="toggleCoachRefine()">
                    <span class="material-symbols-outlined">edit</span> דייק את הסיכום
                </button>
                <div id="coach-refine-row" class="coach-refine-row" hidden>
                    <input type="text" id="coach-refine-input" class="coach-refine-input"
                        placeholder="מה לתקן? (למשל: פספסת שהעליתי משקל בסקוואט)…"
                        onkeydown="if(event.key==='Enter')sendCoachRefine()">
                    <button class="coach-refine-send" onclick="sendCoachRefine()">
                        <span class="material-symbols-outlined">arrow_upward</span>
                    </button>
                </div>
            </div>
        </div>` : '';
    const copyToggleHtml = hasAIKey ? `
        <label class="coach-copy-toggle">
            <input type="checkbox" id="copy-include-coach" ${StorageManager.getCopyIncludeCoach() ? 'checked' : ''} onchange="StorageManager.setCopyIncludeCoach(this.checked)">
            <span>כלול סיכום מאמן בהעתקה</span>
        </label>` : '';

    // ── שלוש לשוניות: מאמן / מדדים / ביצוע ────────────────────────────────
    // הכותרת והמספרים נשארים מעל הבורר, וההערה + "שמור וסגור" מתחתיו — הם
    // פעולת המסך, לא אחת הקריאות. בלי מפתח AI אין לשונית "מאמן" כלל, וברירת
    // המחדל עוברת ל"ביצוע" במקום לשונית ריקה.
    const archiveTs = state.archivedTimestamp;
    const archiveEntry = archiveTs ? StorageManager.getArchive().find(a => a.timestamp === archiveTs) : null;
    const metricsHtml = archiveEntry ? buildMetricsPaneHTML(archiveEntry) : '';
    const defaultTab = hasAIKey ? 'coach' : 'log';
    const segHtml = `<div class="segment-wrapper summary-seg">
        ${hasAIKey ? `<button class="seg-btn${defaultTab === 'coach' ? ' active' : ''}" data-sumtab="coach" onclick="setSummaryTab('coach')">מאמן</button>` : ''}
        <button class="seg-btn" data-sumtab="metrics" onclick="setSummaryTab('metrics')">מדדים</button>
        <button class="seg-btn${defaultTab === 'log' ? ' active' : ''}" data-sumtab="log" onclick="setSummaryTab('log')">ביצוע</button>
    </div>`;

    const html = `
        <div class="summary-header">
            <div class="summary-subtitle">${dateStr} • ${timeStr}</div>
            <div class="summary-subtitle" style="color:var(--text-dim);margin-top:2px;text-transform:none;">${escapeHtml(state.type)}</div>
            <h1 class="summary-title">סיימנו<br>להיום.</h1>
        </div>

        <div class="summary-stats-glass">
            <div class="stat-col">
                <div class="stat-val">${state.workoutDurationMins}<span style="font-size:0.9rem;opacity:0.6;">m</span></div>
                <div class="stat-lbl">זמן אימון</div>
            </div>
            <div class="stat-col">
                <div class="stat-val" style="color:var(--accent);">${totalVolStr}</div>
                <div class="stat-lbl">נפח כולל</div>
            </div>
            <div class="stat-col">
                <div class="stat-val">${setsCount}</div>
                <div class="stat-lbl">סטים בוצעו</div>
            </div>
        </div>

        ${segHtml}

        <div id="sum-tab-coach" class="tab-content${defaultTab === 'coach' ? ' active' : ''}">${coachCardHtml}</div>
        <div id="sum-tab-metrics" class="tab-content${defaultTab === 'metrics' ? ' active' : ''}" data-ts="${archiveTs || ''}">${metricsHtml}</div>
        <div id="sum-tab-log" class="tab-content${defaultTab === 'log' ? ' active' : ''}">${cardsHtml}</div>

        ${_summaryNoteHtml(archiveEntry)}

        ${copyToggleHtml}
        <button id="summary-save-btn" class="btn-main primary-gradient pulse" onclick="copyResult()" style="margin-top:10px;">שמור וסגור</button>
    `;

    area.innerHTML = html;

    // יצירת סיכום המאמן אוטומטית (אם יש API key) — לא חוסם את המסך
    if (hasAIKey) generateCoachSummary();

    // משיכה אוטומטית של נתוני השעון — כדי שהכרטיס יתמלא מעצמו בלי משיכה ידנית
    if (archiveTs) startWatchAutoPull(archiveTs);
}

// setSummaryTab — מחליף לשונית במסך הסיכום. הבורר הוא אותו רכיב
// (.segment-wrapper/.seg-btn) של הארכיון ומסך ה-Composition.
function setSummaryTab(tab) {
    document.querySelectorAll('.summary-seg .seg-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.sumtab === tab);
    });
    ['coach', 'metrics', 'log'].forEach(t => {
        const el = document.getElementById('sum-tab-' + t);
        if (el) el.classList.toggle('active', t === tab);
    });
    haptic('light');
}

async function copyResult() {
    const note = (document.getElementById('summary-note') ? document.getElementById('summary-note').value.trim() : '');
    const includeCoach = StorageManager.getCopyIncludeCoach();

    // אם רוצים סיכום מאמן בהעתקה והוא עדיין נטען — ממתינים לו (עד 8 שניות)
    const _isCardio = (typeof isCardioSession === 'function') && isCardioSession();
    if (!_isCardio && includeCoach && _coachSummaryPromise && !_coachSummaryText) {
        const btn = document.getElementById('summary-save-btn');
        const origLabel = btn ? btn.textContent : '';
        if (btn) { btn.textContent = 'ממתין לסיכום…'; btn.disabled = true; }
        try {
            await Promise.race([
                _coachSummaryPromise.catch(() => {}),
                new Promise(res => setTimeout(res, 8000))
            ]);
        } catch (e) {}
        if (btn) { btn.textContent = origLabel; btn.disabled = false; }
    }

    // בלי שמירה שהצליחה לא ממשיכים: מכאן והלאה הסשן נמחק, והוא העותק היחיד של האימון
    if (!(_isCardio ? _saveCardioToArchive(note) : _saveToArchive(note))) { _archiveSaveFailed(copyResult); return; }

    if (!(await BigStore.safe())) { _archiveSaveFailed(copyResult); return; }

    // גיבוי אוטומטי לענן אחרי שמירת אימון.
    // סנכרון לא-חמוש הוא דילוג מכוון (הגנת ענן), לא כשל — אין להתריע עליו.
    // בכשל אמיתי מציגים את **הסיבה**: "שגיאה בשמירת ארכיון לענן" לבדו זהה
    // לכל תקלה אפשרית, ולכן לא אִפשר לאבחן דבר מהמסך.
    if (typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
        FirebaseManager.saveArchiveToCloud().then(ok => {
            if (ok) { showCloudToast('ארכיון נשמר בענן', true); return; }
            notifyCloudSaveFailure(ok, 'archive', 'שמירת ארכיון לענן');
        });
    }

    const entry = StorageManager.getArchive().find(a => a.timestamp === state.archivedTimestamp)
               || StorageManager.getArchive()[0];
    if (entry) {
        let clipboardText = entry.summary || '';
        const _mBlock = buildMetricsSummaryText(entry);
        if (_mBlock) clipboardText += `\n\n${_mBlock}`;
        if (includeCoach && entry.aiSummary) {
            clipboardText += `\n\n=== סיכום המאמן ===\n${entry.aiSummary}`;
        }
        if (navigator.clipboard) {
            navigator.clipboard.writeText(clipboardText).catch(() => {});
        } else {
            try {
                const el = document.createElement('textarea');
                el.value = clipboardText;
                document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el);
            } catch (e) {}
        }
    }

    // R4: נקה את live_session לפני הניקוי/reload — מונע סשן-רפאים שהשעון יחיה
    try { await WatchBridge.finishSession(); } catch (e) {}
    state.liveSessionId = null;
    _minEndWorkout();
    StorageManager.clearSessionState();
    state.workoutStartTime = null; // מניעת שחזור רפאים בעת ריענון העמוד
    stopSessionTimer();
    haptic('success');
    showAlert("האימון נשמר! הסיכום הועתק ללוח.", () => { reloadApp(); });
}

// ARCHIVE-SUMMARY-START — בלוק טהור, נבדק ב-test/archive-summary.test.js וב-test/unified-compact.test.js.
// מקור אמת **אחד** ל-details ולטקסט הסיכום, לשלושת הצרכנים: סיום אימון (_saveToArchive), עריכה
// בארכיון (_recalcArchiveDetails / _rebuildArchiveSummary) ודחיסת הקובץ המאוחד (bodylog-logic.js).
// עד v19.23.2 היו שלושה עותקים, והעותק של העריכה השמיט בשקט הערות תרגיל ותרגילים שדולגו.

// _archiveDetailsFromLog — { details, exOrder } מתוך log. noteOf(ex) — הערת התרגיל: היא אינה
// נגזרת מה-log, ולכן מי שבונה מחדש חייב להעביר אותה.
function _archiveDetailsFromLog(log, noteOf) {
    const details = {}, exOrder = [];
    const slot = (ex) => {
        if (!details[ex]) { details[ex] = { sets: [], vol: 0 }; exOrder.push(ex); }
        return details[ex];
    };
    // דרופ משורשר לשורת סט האב (⤵) ולא נדחף כרשומה נפרדת — כך
    // details[ex].sets.length נשאר ספירת הסטים האמיתית לכל האנליטיקה.
    log.forEach(entry => {
        if (entry.skip) return;
        const d = slot(entry.exName);
        const line = _setLineText(entry, null, true);
        if (entry.drop && d.sets.length) d.sets[d.sets.length - 1] += ` ${DROP_ARROW} ${line}`;
        else d.sets.push(line);
    });
    log.forEach(entry => { if (entry.skip) slot(entry.exName); });   // דולג כולו — נשאר ברשומה בלי סטים
    exOrder.forEach(ex => {
        const d = details[ex];
        d.sets.forEach(setStr => { d.vol += _setStrVol(setStr) * (isUnilateral(ex) ? 2 : 1); });
        const note = noteOf && noteOf(ex);
        if (note) d.note = note;
    });
    return { details, exOrder };
}

// _archiveSummaryText — הטקסט של הסיכום. w = רשומת ארכיון (type, week, duration, timestamp, note, log,
// details, exOrder). tagOf(ex) — מה שבין שם התרגיל ל-" (Vol:" (Main/TM/נגזר/צד אחד); אין לו שדה ברשומה.
// legacyEdit — הפורמט שעריכה בארכיון כתבה עד v19.23.2 (בלי הערות תרגיל ובלי Skipped). קיים רק כדי
// שהקובץ המאוחד ימשיך לזהות רשומות ישנות; אין לכתוב איתו סיכום חדש.
function _archiveSummaryText(w, tagOf, legacyEdit) {
    const d = new Date(w.timestamp);
    // Freestyle מזוהה לפי type — שדה week הוא תמיד מספר/'deload' (הרשומה לא שומרת isFreestyle)
    const weekLabel = w.week === 'deload' ? 'Deload'
                    : (w.type === 'Freestyle' || w.week === 'Freestyle') ? 'Freestyle'
                    : w.week ? `Week ${w.week}` : '';
    const lines = [
        'GYMPRO ELITE SUMMARY',
        `${w.type}${weekLabel ? ' | ' + weekLabel : ''} | ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} | ${w.duration || 0}m`,
        ''
    ];
    if (w.note) { lines.push(`הערה: ${w.note}`); lines.push(''); }

    const det = w.details || {};
    const exHead = (ex) => {
        const vol = (det[ex] && det[ex].vol) || 0;
        const volStr = vol >= 1000 ? (vol / 1000).toFixed(1) + 't' : vol + 'kg';
        lines.push(`${ex}${tagOf(ex) || ''} (Vol: ${volStr}):`);
        if (!legacyEdit && det[ex] && det[ex].note) lines.push(`הערת תרגיל: ${det[ex].note}`);
    };

    // אימון ישן בלי log — הסטים קיימים רק כשורות ב-details
    if (!Array.isArray(w.log) || !w.log.length) {
        const order = (w.exOrder || []).filter(ex => det[ex]);
        order.concat(Object.keys(det).filter(ex => !order.includes(ex))).forEach(ex => {
            if (!det[ex].sets || !det[ex].sets.length) return;
            exHead(ex);
            det[ex].sets.forEach(setStr => lines.push(setStr));
            lines.push('');
        });
        return lines.join('\n').trimEnd();
    }

    // סגמנטים לפי סדר הביצוע — רצף סטים של אותו תרגיל, או בלוק קלאסטר לפי סבבים
    const done = new Set(), skipped = new Set(), segs = [];
    w.log.forEach(entry => {
        if (entry.skip) { skipped.add(entry.exName); return; }
        done.add(entry.exName);
        const last = segs[segs.length - 1];
        if (entry.isCluster) {
            if (last && last.type === 'cluster') last.sets.push(entry);
            else segs.push({ type: 'cluster', sets: [entry] });
        } else if (last && last.type === 'normal' && last.exName === entry.exName) last.sets.push(entry);
        else segs.push({ type: 'normal', exName: entry.exName, sets: [entry] });
    });

    segs.forEach(seg => {
        if (seg.type === 'normal') {
            exHead(seg.exName);
            _groupSetsWithDrops(seg.sets).forEach(g => lines.push(_setLineText(g.entry, g.drops, true)));
            if (!legacyEdit && skipped.has(seg.exName)) lines.push('(Skipped)');
            lines.push('');
            return;
        }
        const byRound = {};
        seg.sets.forEach(entry => { const rn = entry.round || 1; (byRound[rn] || (byRound[rn] = [])).push(entry); });
        Object.keys(byRound).map(Number).sort((a, b) => a - b).forEach(rn => {
            lines.push(`Cluster סבב ${rn}:`);
            byRound[rn].forEach(entry => {
                const rir = entry.rir !== undefined ? entry.rir : '—';
                lines.push(`  ${entry.exName}: ${_fmtW(entry)} x ${entry.r} (RIR ${rir})${entry.note ? ` | Note: ${entry.note}` : ''}`);
            });
            lines.push('');
        });
    });

    // תרגילים שדולגו כולם — אחרי כל הסגמנטים, לפי סדר הופעתם ב-log
    if (!legacyEdit) skipped.forEach(ex => {
        if (!done.has(ex)) { lines.push(`${ex}: (Skipped)`); lines.push(''); }
    });
    return lines.join('\n').trimEnd();
}
// ARCHIVE-SUMMARY-END

// _archiveStamp — תאריך ושעה של רשומת הארכיון. היום הוא תמיד היום של ה-timestamp (כמו בלוח השנה
// ובאנליטיקה), והשעה היא רגע **הסיום**. עד v19.23.2 שניהם נגזרו מרגע השמירה האחרונה, ולכן אימון
// שנגמר לפני חצות ונסגר אחריה קיבל את תאריך המחרת.
function _archiveStamp(ts, finishedAt) {
    const day = new Date(ts), end = new Date(finishedAt || ts);
    // עם גשר השעון ts הוא ההתחלה; אימון שחצה חצות מציג את שעת ההתחלה, כדי שהשעה תתאים ליום
    const at = end.toDateString() === day.toDateString() ? end : day;
    return {
        date: day.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }),
        time: at.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
    };
}

// _archiveUpsert — כתיבת הרשומה לארכיון. מחזיר true **רק** כשהכתיבה הצליחה; הקורא חייב לבדוק
// ולהציג את הכשל (_archiveSaveFailed). רשומה קיימת מתעדכנת במקומה בלבד: עד v19.23.2 עדכון שנכשל
// נפל ל-saveToArchive, שמוסיף עותק שני של אותו אימון.
function _archiveUpsert(ts, entry) {
    const exists = StorageManager.getArchive().some(a => a.timestamp === ts);
    const write = () => exists ? StorageManager.updateArchiveEntry(ts, entry, true) : StorageManager.saveToArchive(entry, true);
    // אחסון מלא — מפנים מהמאגר מזונות שהגיעו מחיפוש ומעולם לא נבחרו, ומנסים שוב
    return write() || (StorageManager.pruneUnusedFoodCache() > 0 && write());
}

// _archiveSaveFailed — האימון לא נכתב לארכיון. הסשן **נשאר**: עד v19.23.2 "שמור וסגור" הודיע
// "האימון נשמר!", מחק את הסשן וטען מחדש, והאימון אבד. ממסך הסיכום אין יציאה להגדרות, ולכן
// הפינוי (באישור) נעשה מכאן. retry — מה להריץ אחרי שהתפנה מקום.
function _archiveSaveFailed(retry) {
    const generic = document.getElementById('custom-alert-modal');
    if (generic) generic.style.display = 'none';   // "האחסון מלא" הכללי של שמירת הסשן — כאן באה ההודעה המדויקת
    const ts = state.archivedTimestamp;
    const inArchive = !!ts && StorageManager.getArchive().some(a => a.timestamp === ts);
    const why = StorageManager.writeFailReason();
    const head = inArchive
        ? `השינוי האחרון לא נשמר — ${why}. האימון עצמו כבר בארכיון.`
        : `האימון לא נשמר בארכיון — ${why}. הוא נשאר פתוח כאן ולא נמחק.`;
    const chat = StorageManager.isQuotaFail() ? StorageManager.storageShares().find(x => x.key === StorageManager.KEY_AI_HISTORY) : null;
    if (chat && chat.pct >= 1) {
        showConfirm(`${head}\n\nלמחוק את היסטוריית השיחות עם המאמן (${chat.pct}% מהאחסון) ולשמור שוב?`, () => {
            StorageManager.clearAIHistory();
            retry();
        });
        return;
    }
    showAlert(`${head}\n\nסגור את האפליקציה ופתח אותה מחדש, בחר להמשיך את האימון ולחץ שוב "שמור וסגור".`);
}

function _saveToArchive(note) {
    // upsert לפי timestamp — finish() יוצר את הרשומה מיד, ועדכונים נוספים (הערה, aiSummary,
    // עריכת סטים) ממזגים לאותה רשומה במקום ליצור כפילות.
    const ts = state.archivedTimestamp || state.finishedAt || Date.now();
    state.archivedTimestamp = ts;
    const stamp = _archiveStamp(ts, state.finishedAt);

    // details — לפי שם תרגיל; משמש את האנליטיקה וחישובי הנפח
    const { details, exOrder } = _archiveDetailsFromLog(state.log, ex => state.exNotes && state.exNotes[ex]);

    const mainNames = new Set(((state.workouts && state.workouts[state.type]) || [])
        .filter(item => item.isMain).map(item => item.name));
    const tagOf = (ex) => {
        const isMain = mainNames.has(ex);
        const exTM = isMain ? _displayTM(ex) : null;
        const mainTag = isMain ? (exTM != null ? ` (Main, TM: ${exTM}kg)` : ' (Main)') : '';
        const derTag = !mainTag && state.derivedUsed ? _tmDerivedTag(state.derivedUsed[ex]) : '';
        return mainTag + derTag + (isUnilateral(ex) ? ' (צד אחד)' : '');
    };

    // ── Minimal log stored for display (archive detail view) ──
    const archivedLog = state.log.map(l => ({
        exName: l.exName, w: l.w, r: l.r, rir: l.rir, wm: l.wm || undefined,
        note: l.note || '', isCluster: !!l.isCluster, round: l.round || null, skip: !!l.skip,
        drop: l.drop || undefined   // בלי זה דגל הדרופ נעלם ברגע שהאימון נשמר
    }));

    const aiSummary = (_coachSummaryText || _existingAiSummary(ts) || '').slice(0, 6000);

    // מצב תזונתי בעת האימון — נשמר פעם אחת (נתון קבוע); עריכות עתידיות לא דורסות אותו
    const _prevEntry = StorageManager.getArchive().find(a => a.timestamp === ts);
    const nutritionalState = (_prevEntry && _prevEntry.nutritionalState)
        || (StorageManager.getNutritionalState() || {}).state || null;

    const archiveEntry = {
        timestamp: ts,
        date: stamp.date,
        time: stamp.time,
        type: state.type,
        week: state.week,
        duration: state.workoutDurationMins,
        summary: '',
        details,
        exOrder,
        log: archivedLog,
        note,
        rmValues: state.rmUsed || {},
        nutritionalState,
        // מוכנות הבוקר — נחרתת פעם אחת ואינה נדרסת, בדיוק כמו nutritionalState.
        // הוויטלים של אותו יום עוד זזים; הציון שהמתאמן ראה הוא הציון הקובע.
        readiness: _readinessAtSave(ts, _prevEntry),
        aiSummary
    };
    archiveEntry.summary = _archiveSummaryText(archiveEntry, tagOf);

    if (!_archiveUpsert(ts, archiveEntry)) return false;
    haptic('success');
    return true;
}

// _existingAiSummary — שולף aiSummary שכבר נשמר ברשומה (שחזור/חזרה למסך)
function _existingAiSummary(ts) {
    const entry = StorageManager.getArchive().find(a => a.timestamp === ts);
    return entry && entry.aiSummary ? entry.aiSummary : '';
}

// ─── COACH SUMMARY (סיכום מאמן אוטומטי) ─────────────────────────────────────

// _coachScope — קובע את היקף הסיכום לפי מתג "סיום שבוע" ומספר השבוע
function _coachScope() {
    const wk = state.week;
    if (isWeekEndMarked() && wk === 3) return 'block';
    if (isWeekEndMarked() && [1, 2, 3].includes(wk)) return 'week';
    return 'workout';
}

// COACHPROMPT: תיקון סיכום לפי הערת המתאמן — תבנית בעלת שם, כדי שמסך
// "פרומפטי המאמן" יציג ויעתיק בדיוק את מה שנשלח למודל. מקור אמת אחד.
const COACH_REFINE_TPL =
`אתה מאמן כוח. כתבת למתאמן את הסיכום הבא:
---
{prevSummary}
---
נתוני האימון בפועל:
{workoutText}

=== מצב תזונתי (מקור אמת יחיד) ===
{nutrition}

=== פרופיל המתאמן ===
{persona}

המתאמן מעיר/מתקן: "{note}"
כתוב מחדש את הסיכום המלא בעברית בפורמט Markdown, באותו מבנה וכותרות. תקן אך ורק את מה שההערה מתייחסת אליו, מעוגן בנתוני האימון והמצב התזונתי שלמעלה — אל תשנה קביעות אחרות ואל תמציא נתונים חדשים. המצב התזונתי הנוכחי הוא אך ורק "מצב נוכחי" שבמקטע התזונתי; פאזה קודמת אינה בתוקף. החזר את הסיכום המתוקן בלבד, ללא הקדמות.`;

// COACHPROMPT: עדכון זיכרון המאמן — תמצות שיחות לזיכרון מתמשך.
/* ═══ פרומפט 8 — זיכרון המאמן ═══════════════════════════════════════════════
 * הזיכרון המצטבר שמר ערכים מדידים מיולי (81.7 ק"ג, TM 110/72.5, TDEE 2,567)
 * בזמן שהמערכת כבר מחזיקה 83.1, TM 115/75 ו-TDEE 2,789. התבנית הורתה לשמור
 * "העדפות, מגבלות, יעדים, קיבעונים, החלטות אימון" ולא **אסרה** מספרים — ולכן
 * המודל שימר אותם. כל מדד שהמערכת מחזיקה בעצמה מגיע לפרומפט מהמקטעים
 * העדכניים בכל קריאה; עותק בזיכרון יכול רק להתיישן ולסתור אותם.
 * השורה האחרונה ("מצאת ערך מדיד — מחק אותו") מנקה את הקיים בהרצה הראשונה,
 * ולכן אין צורך במיגרציה.
 * ═════════════════════════════════════════════════════════════════════════*/
const COACH_MEMORY_TPL =
`אתה מתחזק "זיכרון מאמן" — תקציר תמציתי של תובנות עמידות מהשיחות עם המתאמן, שישמש כהקשר בעתיד.
עדכן את הזיכרון הקיים לאור קטע השיחה החדש. שמור רק מידע בעל ערך מתמשך: העדפות, מגבלות/פציעות, יעדים, קיבעונים שזוהו, החלטות אימון ומה שעבד/לא עבד. אל תכלול פטפוט חולף.

**אל תשמור בזיכרון ערך מדיד שהמערכת מחזיקה בעצמה** — משקל, אחוז שומן, TM, TDEE, יעדי קלוריות ומאקרו, עומסי עבודה, 1RM, ציוני התאוששות. הם מגיעים לפרומפט מהמקטעים העדכניים בכל קריאה, וכל עותק בזיכרון מתיישן. שמור רק את מה שהמערכת אינה יודעת: העדפות, מגבלות, החלטות מתודולוגיות והנמקות. מצאת ערך מדיד בזיכרון הקיים — מחק אותו.

החזר טקסט עברי רציף בלבד (ללא הקדמה), עד ~900 תווים.

=== זיכרון קיים ===
{existingMemory}

=== קטע שיחה חדש ===
{conversation}`;

/* ═══ {exerciseHistory} — היסטוריה לפי תרגיל ═══════════════════════════════
 * הפרומפט ביקש תמיד "חזרות ועומס מול הפעם הקודמת שכל תרגיל בוצע", אבל מקטע
 * הנתונים היחיד שליווה אותו היה {recentWorkouts} — סיכומי סשן **מסוננים לפי שם
 * התוכנית**. בסשן דילואוד שם התוכנית ייחודי ומעולם לא הופיע קודם, ולכן המקטע
 * חזר ריק תמיד, והמודל דיווח נכונה "אין נתונים זמינים מאימונים קודמים של תרגיל
 * זה". הוא ציית להוראה; האפליקציה לא סיפקה את הנתון.
 *
 * כאן ההיסטוריה נבנית **לפי שם התרגיל** — הזהות היחידה שקיימת בסכמה, והיא
 * מקודדת גם ציוד (Cable Lateral Raises מול Lateral Raises) — בלי תלות בשם
 * התוכנית, במספר השבוע או בסיווג הסשן.
 *
 * ⚠️ מקור הטקסט הוא `entry.summary` ולא `entry.log`, וזה מכוון: הסיכום כבר נושא
 * את שורת הכותרת (Main, TM), הערת התרגיל, שורות הסטים **עם ההערות**, חץ הדרופ-סט
 * ותגית (Skipped). רינדור מחדש מ-log היה מאבד חלק מהם בשקט — והערת ספוטר שנמחקת
 * הופכת השוואה לא-אחידה לנראית אחידה, כלומר בדיוק הכשל שהמקטע נועד למנוע.
 * לכן: **מעתיקים מילה במילה, ומקצצים במספר הסשנים בלבד — לעולם לא בתוכן סשן.**
 * ═════════════════════════════════════════════════════════════════════════*/

// כותרת ההסבר של המקטע — מקור אחד, כדי שהתבנית והזנב לא יסטו זה מזה.
const EX_HISTORY_INTRO =
    'לכל תרגיל באימון הנוכחי, הפעמים האחרונות שהתרגיל **עצמו** בוצע — לפי שם התרגיל, ' +
    'בלי תלות בשם התוכנית, במספר השבוע או בסיווג הסשן. הסטים וההערות מועתקים מילה במילה מהתיעוד.';

// EXHISTORY-START — בלוק טהור, נבדק ב-test/exercise-history.test.js (אל תסיר את הסמנים)
const EX_HISTORY_SESSIONS  = 3;      // כמה פעמים אחורה לכל תרגיל
const EX_HISTORY_MAX_CHARS = 14000;  // תקרת אורך למקטע כולו

function _exWeekLabel(week) {
    if (week === 'deload') return 'Deload';
    return (week != null && week !== '') ? ('Week ' + week) : '';
}

// _exBlockFor — הבלוק של תרגיל מסוים מתוך טקסט סיכום, מילה במילה.
// תומך בשני המבנים: בלוק תרגיל רגיל (כותרת ואחריה שורות עד שורה ריקה),
// ושורות בתוך Cluster (מוזחות, "  <שם>: ..."), שם נשמרת גם כותרת הסבב.
function _exBlockFor(summary, exName) {
    const name = String(exName || '').trim();
    if (!name) return '';
    const lines = String(summary || '').split('\n');
    const out = [];
    let inBlock = false, lastRound = '', roundEmitted = '';
    for (const line of lines) {
        const t = line.trim();
        if (/^\s{2,}\S/.test(line)) {                       // שורה בתוך Cluster
            if (t.indexOf(name + ':') === 0) {
                if (lastRound && roundEmitted !== lastRound) { out.push(lastRound); roundEmitted = lastRound; }
                out.push(t);
            }
            continue;
        }
        if (/^Cluster /.test(t)) { lastRound = t; inBlock = false; continue; }
        if (inBlock) {
            if (!t) { inBlock = false; continue; }
            out.push(t);
            continue;
        }
        if (t.indexOf(name) === 0) {                        // כותרת בלוק של התרגיל
            const rest = t.slice(name.length);
            if (rest.startsWith(' (') || rest.startsWith(':')) { inBlock = true; out.push(t); }
        }
    }
    return out.join('\n');
}

// _buildExerciseHistory — המקטע המלא. archive חדש→ישן.
function _buildExerciseHistory(entry, archive, nSessions) {
    if (!entry || !Array.isArray(archive)) return '';
    const names = (Array.isArray(entry.exOrder) && entry.exOrder.length)
        ? entry.exOrder.slice() : Object.keys(entry.details || {});
    if (!names.length) return '';
    const before = archive.filter(a => a && a.summary && a.timestamp < entry.timestamp);
    // דילואוד אינו נקודת ייחוס לשום דבר — גם כשהאימון הנוכחי עצמו דילואוד.
    // סשן דילואוד בין שלושת האחרונים היה דוחק החוצה סשן רגיל ומציג "ירידה" מדומה.
    const past = before.filter(a => !_isDeloadEntry(a));
    const deloadOnly = before.filter(_isDeloadEntry);
    const parts = [];
    names.forEach(nm => {
        const rows = [];
        for (const a of past) {
            if (rows.length >= nSessions) break;
            const blk = _exBlockFor(a.summary, nm);
            if (!blk) continue;
            rows.push(_exSessionRow(a, blk));
        }
        // תרגיל שבוצע רק בדילואוד — "לא בוצע קודם" הייתה קביעה שגויה
        const empty = deloadOnly.some(a => _exBlockFor(a.summary, nm))
            ? 'בוצע קודם רק בדילואוד — לא להשוואה.' : 'לא בוצע קודם לכן בארכיון.';
        parts.push(`── ${nm} ──\n` + (rows.length ? rows.join('\n') : empty));
    });
    return parts.join('\n\n');
}

function _isDeloadEntry(a) { return !!a && a.week === 'deload'; }

function _exSessionRow(a, blk) {
    const meta = [a.date, a.type, _exWeekLabel(a.week)].filter(Boolean).join(' · ');
    return `▸ ${meta} · [מצב תזונתי: ${a.nutritionalState || 'לא ידוע'}]\n${blk}`;
}

// _isMainInSummary — האם התרגיל תויג Main בסיכום של אותו אימון. התג נכתב
// אחרי השם (" (Main, TM: 115kg)" / " (Main)") — כך גם שם שמכיל "(Main)" מזוהה נכון.
function _isMainInSummary(summary, exName) {
    const name = String(exName || '').trim();
    if (!name) return false;
    return String(summary || '').split('\n').some(l => l.trim().indexOf(name + ' (Main') === 0);
}

/* {parallelMainLifts} — ליפטי ה-Main של השבוע מול אותו שבוע בבלוק הקודם.
 * {parallelWorkout} מביא רק את האימון המקביל **מהסוג הנוכחי**, ולכן סיכום
 * שבוע שנכתב אחרי אימון C קיבל את C מהבלוק הקודם — ולא את Bench/OHP של A ו-B.
 * weekEntries = אימוני השבוע הנוכחי בבלוק (כולל האימון הנוכחי);
 * prevBlock = הבלוק הקודם (חדש→ישן). דילואוד מסונן משני הצדדים. */
function _buildParallelMainLifts(weekEntries, prevBlock, week) {
    if (week === 'deload' || week == null || week === '') return '';
    const cur = (weekEntries || []).filter(a => a && a.summary && !_isDeloadEntry(a));
    const names = [];
    cur.forEach(a => {
        const order = (Array.isArray(a.exOrder) && a.exOrder.length) ? a.exOrder : Object.keys(a.details || {});
        order.forEach(nm => { if (!names.includes(nm) && _isMainInSummary(a.summary, nm)) names.push(nm); });
    });
    if (!names.length) return '';
    const prev = (prevBlock || []).filter(a => a && a.summary && a.week === week && !_isDeloadEntry(a));
    return names.map(nm => {
        const rows = prev.map(a => { const b = _exBlockFor(a.summary, nm); return b ? _exSessionRow(a, b) : ''; })
                         .filter(Boolean);
        return `── ${nm} ──\n` + (rows.length ? rows.join('\n') : `לא בוצע ב-${_exWeekLabel(week)} של הבלוק הקודם.`);
    }).join('\n\n');
}

// _buildExerciseHistoryCapped — תקרת אורך שמקצצת **סשנים ולא תוכן**: 3 → 2 → 1.
// קיצוץ בתוך סשן היה מוחק שורת סט או הערה, וזו בדיוק הפגיעה שאסורה כאן.
function _buildExerciseHistoryCapped(entry, archive) {
    for (let n = EX_HISTORY_SESSIONS; n >= 1; n--) {
        const txt = _buildExerciseHistory(entry, archive, n);
        if (!txt || txt.length <= EX_HISTORY_MAX_CHARS || n === 1) return txt;
    }
    return '';
}
// EXHISTORY-END

// _fillTemplate — החלפת placeholders ע"י split/join (בטוח מ-$ בטקסט ההחלפה)
function _fillTemplate(tpl, map) {
    let out = tpl;
    Object.keys(map).forEach(k => { out = out.split('{' + k + '}').join(map[k]); });
    return out;
}

// COACHPASTE-START — בלוק טהור, נבדק ב-test/coach-paste.test.js (אל תסיר את הסמנים)
// נוסח מותאם לכל אחד מ-9 הפרומפטים. האחסון (gympro_coach_prompts) שומר רק מה ששונה מברירת המחדל:
// { workout: 'טקסט', chat: 'טקסט', _base: { chat: 'hash' } } — _base הוא ברירת המחדל שממנה נערך הנוסח,
// כדי לדעת שגרסה חדשה עדכנה אותה מאז.
const COACH_PROMPT_IDS = ['chat', 'reliability', 'workout', 'week', 'block', 'refine', 'setRec', 'memory', 'plateau'];
const COACH_SUMMARY_IDS = ['workout', 'week', 'block'];
// השדות ש-_buildCoachSummaryPrompt ממלא
const COACH_SUMMARY_FIELDS = ['reliability', 'workoutText', 'nutrition', 'persona', 'recentWorkouts', 'exerciseHistory',
    'weekWorkouts', 'parallelWorkout', 'parallelMainLifts', 'blockWorkouts', 'analytics', 'recovery', 'memoryBox'];
// מה שהקוד חייב למצוא בנוסח. has — מחרוזות פורמט שהקוד מפענח בתשובת המודל.
const COACH_PROMPT_NEEDS = {
    chat:    { has: ['<propose-memory category="', '</propose-memory>', '<propose-food name="'] },
    workout: { fields: ['reliability', 'workoutText', 'nutrition'] },
    week:    { fields: ['reliability', 'workoutText', 'nutrition', 'weekWorkouts'] },
    block:   { fields: ['reliability', 'workoutText', 'nutrition', 'blockWorkouts'] },
    refine:  { fields: ['prevSummary', 'workoutText', 'nutrition', 'note'] },
    setRec:  { fields: ['nutrition', 'exName', 'targetReps', 'targetRIR', 'history'], has: ['JSON', '"w"', '"r"', '"rir"', '"reason"'] },
    memory:  { fields: ['existingMemory', 'conversation'] },
    plateau: { fields: ['exName', 'status', 'nutrition', 'e1rmHistory'] }
};
const COACH_TPL_OPEN = '--- התבנית ---', COACH_TPL_CLOSE = '--- סוף התבנית ---',
      COACH_LIVE_OPEN = '--- הפרומפט המוגמר (הנתונים שלך) ---', COACH_STATIC_NOTE = '(פרומפט סטטי';

const _coachPh = t => [...new Set((String(t).match(/\{[A-Za-z]\w*\}/g) || []).map(x => x.slice(1, -1)))];

function _coachHash(t) {
    let h = 5381; t = String(t).trim();
    for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36);
}

// '' = תקין. אחרת הסיבה: כל אחת מאלה הייתה נכשלת בשקט מול המודל.
function _coachPromptProblem(id, text, def) {
    text = String(text || '').trim();
    if (!text) return 'התבנית ריקה';
    if (text.startsWith('(קריאת התבנית נכשלה')) return 'ההעתקה המקורית נכשלה בפרומפט הזה';
    const need = COACH_PROMPT_NEEDS[id] || {}, have = _coachPh(text);
    const known = COACH_SUMMARY_IDS.includes(id) ? COACH_SUMMARY_FIELDS : _coachPh(def);
    const unknown = have.filter(k => !known.includes(k));
    if (unknown.length) return 'שדה לא מוכר: ' + unknown.map(k => `{${k}}`).join(', ');
    const missing = (need.fields || []).filter(k => !have.includes(k));
    if (missing.length) return 'חסר שדה חובה: ' + missing.map(k => `{${k}}`).join(', ');
    const fmt = (need.has || []).filter(x => !text.includes(x));
    if (fmt.length) return 'חסר פורמט שהאפליקציה מפענחת: ' + fmt.join(' ');
    return '';
}

// הנוסח שבשימוש. נוסח שמור שאינו תקין מול הגרסה הנוכחית לא נשלח — מצבו מוצג במסך הפרומפטים.
// שלושת הסיכומים נשלחים כפי שנשמרו, כמו תמיד: להם יש צירוף מקטעים חסרים בסוף.
function _coachPromptEffective(id, stored, def) {
    const s = stored && typeof stored[id] === 'string' ? stored[id].trim() : '';
    if (!s || s === String(def).trim()) return def;
    if (!COACH_SUMMARY_IDS.includes(id) && _coachPromptProblem(id, s, def)) return def;
    return s + (String(def).match(/\s*$/) || [''])[0];
}

function _coachPromptStatus(id, stored, def) {
    const s = stored && typeof stored[id] === 'string' ? stored[id].trim() : '';
    if (!s || s === String(def).trim()) return { custom: false, text: 'ברירת מחדל' };
    const problem = _coachPromptProblem(id, s, def);
    if (problem) return { custom: true, problem, text: (COACH_SUMMARY_IDS.includes(id) ? 'נוסח שלך · ' : 'הנוסח שלך לא בשימוש · ') + problem };
    const base = stored._base && stored._base[id];
    return { custom: true, text: base && base !== _coachHash(def) ? 'נוסח שלך · יש נוסח ברירת מחדל מעודכן' : 'נוסח שלך' };
}

// patch: { id: טקסט } — ריק או זהה לברירת המחדל מוחק את הנוסח המותאם
function _coachPromptsMerge(stored, patch, defs) {
    const out = Object.assign({}, stored), base = Object.assign({}, out._base);
    Object.keys(patch).forEach(id => {
        const t = String(patch[id] || '').trim();
        if (!t || t === String(defs[id]).trim()) { delete out[id]; delete base[id]; return; }
        if (t !== String(out[id] || '').trim()) { out[id] = t; base[id] = _coachHash(defs[id]); }
    });
    out._base = base;
    return out;
}

// מפרק טקסט שהועתק מהמסך: [{ title, text } | { title, why }]. הפרומפט המוגמר (נתונים אישיים) לא נקרא.
function _coachPasteParse(raw) {
    const lines = String(raw || '').replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '').split(/\r\n?|\n/);
    const isRule = l => /^\s*═{8,}\s*$/.test(l || '');
    const heads = [];
    for (let i = 0; i + 2 < lines.length; i++) {
        const m = isRule(lines[i]) && isRule(lines[i + 2]) && lines[i + 1].match(/^\s*\d+\.\s*(.+?)\s*$/);
        if (m) heads.push({ title: m[1], from: i + 3, at: i });
    }
    return heads.map((h, k) => {
        const body = lines.slice(h.from, heads[k + 1] ? heads[k + 1].at : lines.length);
        const a = body.findIndex(l => l.trim() === COACH_TPL_OPEN);
        if (a < 0) return { title: h.title, why: `חסרה השורה "${COACH_TPL_OPEN}"` };
        const rest = body.slice(a + 1);
        const z = rest.findIndex(l => [COACH_TPL_CLOSE, COACH_LIVE_OPEN].includes(l.trim()) || l.trim().startsWith(COACH_STATIC_NOTE));
        // בפרומפט האחרון אין כותרת אחריו שתעיד שהטקסט שלם
        if (z < 0 && !heads[k + 1]) return { title: h.title, why: `חסרה השורה "${COACH_TPL_CLOSE}" — ייתכן שהטקסט נקטע` };
        return { title: h.title, text: (z < 0 ? rest : rest.slice(0, z)).join('\n').trim() };
    });
}

// book: [{ id, title, def, cur }] → [{ id, title, state: 'change'|'same'|'blocked', why, text }]
function _coachPastePlan(raw, book) {
    const parsed = _coachPasteParse(raw);
    return parsed.map(p => {
        const b = book.find(x => x.title === p.title);
        const res = { id: b && b.id, title: p.title, text: p.text };
        const block = why => Object.assign(res, { state: 'blocked', why });
        if (!b) return block('כותרת לא מוכרת');
        if (p.why) return block(p.why);
        if (parsed.filter(x => x.title === p.title).length > 1) return block('מופיע פעמיים בטקסט');
        if (p.text === String(b.cur).trim()) return Object.assign(res, { state: 'same' });
        const why = _coachPromptProblem(b.id, p.text, b.def);
        if (why) return block(why);
        const d = p.text.length - String(b.cur).trim().length;
        return Object.assign(res, { state: 'change', why: p.text === String(b.def).trim() ? 'חוזר לברירת המחדל' : `${d >= 0 ? 'ארוך' : 'קצר'} ב-${Math.abs(d)} תווים` });
    });
}
// COACHPASTE-END

function _coachPromptDefault(id) {
    switch (id) {
        case 'chat':        return COACH_CHAT_INSTRUCTIONS;
        case 'reliability': return StorageManager.COACH_RELIABILITY_BLOCK;
        case 'refine':      return COACH_REFINE_TPL;
        case 'setRec':      return COACH_SET_REC_TPL;
        case 'memory':      return COACH_MEMORY_TPL;
        case 'plateau':     return COACH_PLATEAU_TPL;
        default:            return StorageManager.COACH_PROMPT_DEFAULTS[id];
    }
}

// _coachTpl — הדרך היחידה לקרוא פרומפט של המאמן. קריאה ישירה לקבוע מתעלמת מהנוסח של המשתמש.
function _coachTpl(id) {
    return _coachPromptEffective(id, StorageManager.getData(StorageManager.KEY_COACH_PROMPTS), _coachPromptDefault(id));
}

// tplOverride — תבנית שגוברת על השמורה (הטקסט שבעורך הפתוח, כולל עריכה שטרם
// נשמרה). בלעדיו העתקת הפרומפט הייתה מציגה את הגרסה השמורה בזמן שעל המסך
// מופיע נוסח אחר — הפרש שקט שנראה כאילו ההעתקה מחזירה ברירת מחדל.
function _buildCoachSummaryPrompt(scope, tplOverride) {
    const ts = state.archivedTimestamp;
    const archive = StorageManager.getArchive();
    const currentEntry = archive.find(a => a.timestamp === ts);
    const workoutText = (currentEntry && currentEntry.summary) || '';
    // ב6א: מצב תזונתי מפורש (מדגיש שפאזה קודמת אינה בתוקף)
    const nutrition = (typeof getNutritionalContextVerbose === 'function' && getNutritionalContextVerbose()) || 'לא הוגדר';
    const persona = (StorageManager.getAIPersona && StorageManager.getAIPersona()) || 'לא הוגדר';
    // הפרופיל מגיע כטקסט חשוף (בלי כותרת) — התבנית עוטפת אותו. לנפילה לאחור
    // צריך אותו עטוף, ורק כשהוגדר בפועל: "לא הוגדר" בסוף פרומפט אינו מקטע.
    const personaSection = (persona && persona !== 'לא הוגדר')
        ? `\n=== פרופיל המתאמן ===\n${persona}\n` : '';

    const ctx = (typeof buildBlockContext === 'function')
        ? buildBlockContext() : { current: [], previous: [], previous2: [] };

    // ב6ב: כל אימון היסטורי מוזרק עם תיוג הפאזה בזמנו. ב1: האימון הנוכחי (ts)
    // מסונן מ-weekWorkouts/blockWorkouts כדי שלא ייספר פעמיים (הוא כבר ב-workoutText).
    const recentWorkouts = archive
        .filter(a => a.timestamp !== ts && a.type === state.type && a.summary)
        .slice(0, 3).map(_taggedSummary).join('\n\n') || 'אין נתונים';

    const weekWorkouts = ctx.current
        .filter(a => a.timestamp !== ts && a.week === state.week && a.summary)
        .map(_taggedSummary).join('\n\n') || 'אין נתונים';

    const parallelWorkout = ctx.previous
        .filter(a => a.week === state.week && a.type === state.type && a.summary)
        .map(_taggedSummary).join('\n\n') || 'אין נתונים מהבלוק הקודם';

    // ליפטי Main של השבוע מול אותו שבוע בבלוק הקודם — רק בסקופ שבוע.
    const _weekEntries = ctx.current.filter(a => a.week === state.week);
    if (currentEntry && !_weekEntries.includes(currentEntry)) _weekEntries.unshift(currentEntry);
    const parallelMainLifts = (scope === 'week' && _buildParallelMainLifts(_weekEntries, ctx.previous, state.week)) || 'אין נתונים';
    const parallelMainSection = (scope === 'week' && parallelMainLifts !== 'אין נתונים')
        ? `\n=== ליפטי Main — אותו שבוע בבלוק הקודם ===\n${parallelMainLifts}\n` : '';

    const blockWorkouts = ctx.current
        .filter(a => a.timestamp !== ts && a.summary).map(_taggedSummary).join('\n\n') || 'אין נתונים';

    // היסטוריה לפי תרגיל — מחליפה בפועל את {recentWorkouts} כמקור ההשוואה.
    // {recentWorkouts} נשאר מחושב: תבניות שמורות אצל משתמשים עדיין מכילות אותו,
    // והוצאתו מהמפה הייתה משאירה בהן את המחרוזת "{recentWorkouts}" כטקסט גולמי.
    const exerciseHistory = (currentEntry && _buildExerciseHistoryCapped(currentEntry, archive)) || 'אין נתונים';
    const exHistorySection = (exerciseHistory && exerciseHistory !== 'אין נתונים')
        ? `\n=== היסטוריית התרגילים באימון זה ===\n${EX_HISTORY_INTRO}\n${exerciseHistory}\n` : '';

    const analytics = (typeof buildAnalyticsSnapshot === 'function' && buildAnalyticsSnapshot()) || 'אין נתונים';

    const reliability = _coachTpl('reliability');

    // שינה + התאוששות — אותו מקטע שמוזרק לצ'אט המאמן (autoregulation). מאפשר לסיכום
    // לשקלל התאוששות: לא לפרש ביצוע מופחת כרגרסיה כשההתאוששות בבוקר האימון הייתה נמוכה.
    const _wDate = (() => {
        try { const d = new Date(ts); const p = x => String(x).padStart(2, '0');
              return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; } catch (e) { return null; }
    })();
    const recovery = (typeof _buildSleepAIContext === 'function' && _buildSleepAIContext(false, _wDate, currentEntry)) || '';

    // כללי תיבת הזיכרון — עד v19.12.2 הוזרקו לצ'אט בלבד, כך שכלל שהמתאמן אישר
    // ("Belt Squat אינו אקסיאלי") חייב את המאמן בשיחה אך לא בסיכום האוטומטי.
    // אותו מקטע בדיוק, כולל הכותרת וההנחיה שהכללים מחייבים.
    const memoryBox = (typeof _memoryBoxSection === 'function' && _memoryBoxSection()) || '';

    const template = (typeof tplOverride === 'string' && tplOverride.trim())
        ? tplOverride : StorageManager.getCoachPrompt(scope);
    let filled = _fillTemplate(template, {
        reliability, workoutText, nutrition, persona, recentWorkouts, exerciseHistory,
        weekWorkouts, parallelWorkout, parallelMainLifts, blockWorkouts, analytics, recovery, memoryBox
    });
    // תבנית מותאמת שנשמרה לפני שה-placeholder הזה נוסף — או שנמחק ממנה בטעות —
    // לא מכילה אותו, ואז המקטע נופל בשקט. מצרפים אותו בסוף.
    // רק שלושת אלה: הם חלים על כל שלושת הסקופים. המקטעים ההיסטוריים
    // ({weekWorkouts}, {parallelWorkout}, {blockWorkouts}) נעדרים מתבנית בכוונה
    // לפי הסקופ שלה, ולכן צירוף שלהם היה מזריק נתונים שהתבנית לא ביקשה.
    // {exerciseHistory} נוסף כאן **בהכרח**: הוא placeholder חדש, ואף תבנית שנשמרה
    // לפניו אינה מכילה אותו. בלי הרישום הזה המקטע היה נופל בשקט בדיוק אצל מי
    // שערך את הפרומפט שלו — כלומר אצל המשתמש היחיד שיש לו נוסח מותאם.
    [['{recovery}', recovery], ['{memoryBox}', memoryBox], ['{persona}', personaSection],
     ['{exerciseHistory}', exHistorySection]].forEach(([ph, sec]) => {
        if (sec && !template.includes(ph)) filled += '\n' + sec;
    });
    // {parallelMainLifts} — זנב לסקופ שבוע בלבד (המקטע ריק בשאר הסקופים).
    if (parallelMainSection && !template.includes('{parallelMainLifts}')) filled += '\n' + parallelMainSection;
    return filled;
}

function generateCoachSummary() {
    const body  = document.getElementById('coach-card-body');
    const badge = document.getElementById('coach-scope-badge');
    if (!body) return;

    const scope = _coachScope();
    const scopeLabels = { workout: 'סיכום אימון', week: 'סיכום שבועי', block: 'סיכום בלוק' };
    if (badge) badge.textContent = scopeLabels[scope] || '';

    // אם כבר נוצר (שחזור/חזרה למסך) — הצג ואל תייצר מחדש (חיסכון בקריאת API)
    const existing = _coachSummaryText || _existingAiSummary(state.archivedTimestamp);
    if (existing) {
        _coachSummaryText = existing;
        body.className = 'coach-card-body';
        body.innerHTML = _renderMarkdown(existing);
        _revealCoachRefine();
        return;
    }

    body.className = 'coach-card-body loading';
    body.innerHTML = `<div class="coach-loading"><span class="coach-spinner"></span> המאמן מנתח את האימון…</div>`;

    const prompt = _buildCoachSummaryPrompt(scope);
    _coachSummaryPromise = _callGeminiOneShot(prompt, { freeText: true, temperature: 0.35, feature: 'סיכום אימון' })
        .then(text => {
            const clean = (text || '').trim();
            if (!clean) throw new Error('EMPTY_RESPONSE');
            _coachSummaryText = clean;
            body.className = 'coach-card-body';
            body.innerHTML = _renderMarkdown(clean);
            _revealCoachRefine();
            if (state.archivedTimestamp) {
                StorageManager.updateArchiveEntry(state.archivedTimestamp, { aiSummary: clean.slice(0, 6000) });
                StorageManager.saveSessionState();
            }
            return clean;
        })
        .catch(err => {
            console.warn('GymPro: coach summary failed', err);
            body.className = 'coach-card-body error';
            body.innerHTML = `<div class="coach-error"><span class="material-symbols-outlined inline-arrow">warning</span> לא הצלחתי להפיק סיכום כרגע. <button class="coach-retry-btn" onclick="generateCoachSummary()">נסה שוב</button></div>`;
            // לא זורקים מחדש — ה-Promise נפתר (resolved) כדי ש-copyResult יוכל להמתין לו בבטחה
            return null;
        });
}

// ─── COACH SUMMARY REFINE — תיקון מתגלגל ───────────────────────────────────
// מאפשר למשתמש "לדייק" את סיכום המאמן בלי לצאת ממסך הסיכום. כל הערה מייצרת
// מחדש את הסיכום על בסיס הגרסה הנוכחית + נתוני האימון בפועל + ההערה.

function _revealCoachRefine() {
    const refine = document.getElementById('coach-refine');
    if (refine) refine.hidden = false;
}

function toggleCoachRefine() {
    const row = document.getElementById('coach-refine-row');
    if (!row) return;
    row.hidden = !row.hidden;
    if (!row.hidden) {
        const input = document.getElementById('coach-refine-input');
        if (input) input.focus();
    }
}

function sendCoachRefine() {
    const input = document.getElementById('coach-refine-input');
    if (!input) return;
    const note = input.value.trim();
    if (!note || !_coachSummaryText) return;
    input.value = '';
    const row = document.getElementById('coach-refine-row');
    if (row) row.hidden = true;
    refineCoachSummary(note);
}

function refineCoachSummary(note) {
    const body = document.getElementById('coach-card-body');
    if (!body) return;

    const prev = _coachSummaryText;
    const archive = StorageManager.getArchive();
    const entry = archive.find(a => a.timestamp === state.archivedTimestamp);
    const workoutText = (entry && entry.summary) || 'אין נתונים';
    // ב4: הזרקת הקשר תזונתי ופרופיל כדי ש-Refine לא יתקן בעיוורון קביעות שנוגעות בהם
    const nutrition = (typeof getNutritionalContextVerbose === 'function' && getNutritionalContextVerbose()) || 'לא הוגדר';
    const persona = (StorageManager.getAIPersona && StorageManager.getAIPersona()) || 'לא הוגדר';

    const prompt = _fillTemplate(_coachTpl('refine'), { prevSummary: prev, workoutText, nutrition, persona, note });

    body.className = 'coach-card-body loading';
    body.innerHTML = `<div class="coach-loading"><span class="coach-spinner"></span> המאמן מעדכן את הסיכום…</div>`;

    _coachSummaryPromise = _callGeminiOneShot(prompt, { freeText: true, temperature: 0.35, feature: 'עדכון סיכום אימון' })
        .then(text => {
            const clean = (text || '').trim();
            if (!clean) throw new Error('EMPTY_RESPONSE');
            _coachSummaryText = clean;
            body.className = 'coach-card-body';
            body.innerHTML = _renderMarkdown(clean);
            if (state.archivedTimestamp) {
                StorageManager.updateArchiveEntry(state.archivedTimestamp, { aiSummary: clean.slice(0, 6000) });
                StorageManager.saveSessionState();
            }
            return clean;
        })
        .catch(err => {
            console.warn('GymPro: coach refine failed', err);
            // שחזור הסיכום הקודם — לא מאבדים את מה שכבר היה
            body.className = 'coach-card-body';
            body.innerHTML = _renderMarkdown(prev);
            if (typeof showCloudToast === 'function') showCloudToast('לא הצלחתי לתקן כרגע, נסה שוב', false);
            return prev;
        });
}

// ─── SESSION LOG MODAL ─────────────────────────────────────────────────────

function openSessionLog() {
    const modal = document.getElementById('session-log-modal');
    const list  = document.getElementById('session-log-list');
    list.innerHTML = '';

    const realSets = state.log.filter(l => !l.skip);

    if (realSets.length === 0) {
        list.innerHTML = emptyStateHtml('assignment', 'טרם נרשמו סטים', 'סטים שתרשום יופיעו כאן');
    } else {
        // קיבוץ לפי תרגיל — שמירה על סדר כניסה
        const exOrder = [];
        const exMap   = {};
        realSets.forEach((entry, i) => {
            if (!exMap[entry.exName]) { exMap[entry.exName] = []; exOrder.push(entry.exName); }
            exMap[entry.exName].push({ entry, realIdx: i });
        });

        exOrder.forEach(exName => {
            const sets = exMap[exName];

            // חישוב נפח כולל לתרגיל (×2 לצד אחד)
            const uniMult = isUnilateral(exName) ? 2 : 1;
            const vol = sets.reduce((sum, { entry }) => sum + (_setVol(entry) * uniMult), 0);
            const volStr = vol >= 1000 ? (vol / 1000).toFixed(1) + 't' : vol + 'kg';

            // כרטיס תרגיל
            const card = document.createElement('article');
            card.className = 'slog-ex-card';

            const exTM = _isMainExInCurrentWorkout(exName) ? _displayTM(exName) : null;
            const tmBadgeHtml = exTM != null ? `<span class="slog-tm-badge">TM ${exTM}kg</span>` : '';

            // כותרת כרטיס
            card.innerHTML = `
                <div class="slog-ex-header">
                    <div class="slog-ex-info">
                        <h3 class="slog-ex-name">${escapeHtml(exName)}${tmBadgeHtml}</h3>
                    </div>
                    <div class="slog-ex-vol-wrap">
                        <p class="slog-vol-lbl">VOLUME</p>
                        <p class="slog-vol-val">${volStr}</p>
                    </div>
                </div>
                <div class="slog-sets-list" id="slog-sets-${exOrder.indexOf(exName)}"></div>`;

            list.appendChild(card);

            const setsList = card.querySelector('.slog-sets-list');
            // דרופים מקוננים תחת סט האב; מונה הסטים סופר רק סטי אב
            let setNum = 0;
            sets.forEach(({ entry, realIdx }, i) => {
                const isDrop = !!entry.drop;
                if (!isDrop) setNum++;
                const row = document.createElement('div');
                const isLast = i === sets.length - 1;
                row.className = 'slog-set-row' + (isLast ? ' slog-set-row--last' : '') + (isDrop ? ' slog-set-row--drop' : '');
                const rirStr = (entry.rir !== '' && entry.rir != null) ? `RIR ${entry.rir}` : '—';
                row.innerHTML = `
                    <span class="slog-set-num">${isDrop ? 'D' + entry.drop : setNum}</span>
                    <span class="slog-set-data">${_fmtW(entry)} <span class="slog-x">×</span> ${entry.r}</span>
                    <span class="slog-rir-badge">${rirStr}</span>
                    <span class="material-symbols-outlined slog-row-chevron">chevron_left</span>`;
                // כל השורה פותחת עריכה — לא רק כפתור ייעודי
                row.onclick = () => openEditSetModal(realIdx);
                setsList.appendChild(row);
            });
        });
    }

    modal.style.display = 'flex';
    // אנימציה: slide up
    requestAnimationFrame(() => {
        const sheet = modal.querySelector('.slog-sheet');
        if (sheet) sheet.classList.add('open');
    });
}

function handleSlogOverlayClick(e) {
    if (e.target === e.currentTarget) closeSessionLog();
}

function closeSessionLog() {
    const modal = document.getElementById('session-log-modal');
    const sheet = modal.querySelector('.slog-sheet');
    if (sheet) {
        sheet.classList.remove('open');
        setTimeout(() => { modal.style.display = 'none'; }, 280);
    } else {
        modal.style.display = 'none';
    }
}

// ─── HISTORY DRAWER ────────────────────────────────────────────────────────

// REPRANGE-START — בלוק טהור, נבדק ב-test/rep-range.test.js (אל תסיר את הסמנים)
// טווח חזרות מוגדר **בתוכנית** (פריט תוכנית: repMin/repMax), לא בתרגיל. תרגיל Main — אין
// טווח: החזרות המדויקות באות מתבנית השבוע. בלי טווח: יעד חזרות יחיד ישן (targetReps)
// מוצג כמדויק, ואחרת ברירת המחדל 8–12.
const REP_RANGE_DEFAULT = { min: 8, max: 12 };
function _repRangeOf(item) {
    if (!item || item.isMain) return null;
    const mn = Number(item.repMin), mx = Number(item.repMax);
    if (mn > 0 && mx >= mn) return { min: mn, max: mx, src: 'plan' };
    const t = Number(item.targetReps);
    if (t > 0) return { min: t, max: t, src: 'target' };
    return { min: REP_RANGE_DEFAULT.min, max: REP_RANGE_DEFAULT.max, src: 'default' };
}
function _repRangeLabel(r) {
    if (!r) return '';
    return r.min === r.max ? String(r.min) : `${r.min}–${r.max}`;
}
// ברירת מחדל לבורר החזרות: מה שבוצע בפעם הקודמת אם הוא בתוך הטווח, אחרת תחתית הטווח
function _repDefaultFromRange(r, lastReps) {
    if (!r) return null;
    const l = Number(lastReps);
    return (l >= r.min && l <= r.max) ? l : r.min;
}
// REPRANGE-END

// CONFIRMTARGET-START — בלוק טהור, נבדק ב-test/confirm-target.test.js (אל תסיר את הסמנים)
// כרטיס "היום" במסך הביניים: רק מה שידוע לפני שהתרגיל התחיל. לתרגיל רגיל אין ניחוש משקל —
// המשקל נקבע במסך הסט; מוצג משקל רק כשהתוכנית קובעת אותו (targetWeight).
// ctx: { tm, scheme:{pct:[]}, cutCap, restSec, rangeLabel }
function _confirmTargetModel(item, ctx) {
    if (!item) return null;
    const m = { rest: ctx.restSec || 90, big: null, unit: '', line: '' };
    if (item.isMain) {
        if (ctx.tm == null || !ctx.scheme) { m.line = 'המשקל יחושב מה-1RM שתזין'; return m; }
        let ws = ctx.scheme.pct.map(p => Math.round((ctx.tm * p) / 2.5) * 2.5);   // כמו applyRMAndStart
        if (ctx.cutCap && ws.length > ctx.cutCap) ws = ws.slice(0, ctx.cutCap);
        m.big = Math.max(...ws); m.unit = 'ק״ג'; m.line = `סט עליון · ${ws.length} סטים`;
        return m;
    }
    const n = item.sets || 0;
    const hasW = Number(item.targetWeight) > 0 && item.weightMode !== 'bw';
    if (hasW) {
        m.big = item.targetWeight; m.unit = item.weightMode === 'plates' ? 'פלטות' : 'ק״ג';
        m.line = `${n} סטים × ${ctx.rangeLabel}`;
    } else {
        m.big = n; m.unit = 'סטים'; m.line = `× ${ctx.rangeLabel} חזרות`;
    }
    return m;
}
// הסט הכבד בביצוע (רק ק"ג; דרופ = המקטע הראשון בלבד). null אם אין סט במשקל.
function _histTopSet(sets) {
    let best = null;
    (sets || []).forEach(str => {
        const m = String(str).split('⤵')[0].match(/^\s*([\d.]+)\s*kg\s*x\s*(\d+)/i);
        if (!m) return;
        const w = parseFloat(m[1]), r = parseInt(m[2], 10);
        if (!best || w > best.w || (w === best.w && r > best.r)) best = { w, r };
    });
    return best;
}
function _fmtRest(sec) {
    sec = Math.round(Number(sec) || 0);
    if (sec < 60) return sec + ' ש׳';
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
// CONFIRMTARGET-END

// TMDERIVED-START — בלוק טהור, נבדק ב-test/tm-derived.test.js (אל תסיר את הסמנים)
// תרגיל "נגזר מ-TM" (v19.21.1): פריט תוכנית עם tmDerived = { pct } — משקל היעד = ה-TM של **התרגיל עצמו**
// × pct%, מעוגל ל-2.5 כמו סטי ה-Main. האחוז קבוע לכל הבלוק (גם בדילואוד); המשקל זז רק כשה-TM מתעדכן.
// ה-TM נשמר באותו מאגר של ה-Main (KEY_EXERCISE_TM, לפי שם) — מוזן בעורך או בהגדרות.
// (v19.21.0 שמר גם src — תרגיל אחר. השדה מתעלמים ממנו.)
// v19.22: tmFrom (אופציונלי) — קישור מכוון ל-TM של תרגיל אחר (למשל נפח שקורא את ה-TM של ה-Main),
// כך שעדכון ה-TM של המקור מזיז את שניהם. שם שדה חדש בכוונה: src ישן לא "מתעורר" בשקט.
function _tmLookup(allTMs, name) {
    const ok = v => v != null && v !== '' && !isNaN(parseFloat(v));
    if (!allTMs || !name) return null;
    if (ok(allTMs[name])) return parseFloat(allTMs[name]);
    const key = String(name).trim().toLowerCase();
    const k = Object.keys(allTMs).find(n => n.trim().toLowerCase() === key && ok(allTMs[n]));
    return k ? parseFloat(allTMs[k]) : null;
}
// null = הפריט לא נגזר. tm/w = null כשלתרגיל אין TM — אז אין משקל יעד (לא 0).
function _tmDerivedResolve(item, allTMs) {
    const d = item && item.tmDerived;
    if (!d || item.isMain) return null;
    const pct = parseFloat(d.pct);
    if (!(pct > 0)) return null;
    const from = (typeof d.tmFrom === 'string' && d.tmFrom.trim()) ? d.tmFrom.trim() : null;
    const tm = _tmLookup(allTMs, from || item.name);
    const w = tm != null ? Math.round((tm * pct / 100) / 2.5) * 2.5 : null;
    return { pct, tm, w, from };
}
// תגית בכותרת התרגיל בסיכום — באותו מבנה של (Main, TM: X). ה-TM של יום האימון נחרת בטקסט.
function _tmDerivedTag(d) {
    if (!d) return '';
    const of = d.from ? ` of ${d.from}` : '';
    return d.tm != null ? ` (TM-derived: ${d.pct}%${of}, TM: ${d.tm}kg)` : ` (TM-derived: ${d.pct}%${of})`;
}
// TMDERIVED-END

// פירוק string סט בפורמט "Wkg x R (RIR X) | Note: text"
function _parseHistorySetStr(setStr) {
    let weight = '-', reps = '-', rir = '-', note = '';
    let coreStr = setStr;
    if (setStr.includes('| Note:')) {
        const parts = setStr.split('| Note:');
        coreStr = parts[0].trim();
        note = parts[1].trim();
    }
    try {
        const parts = coreStr.split('x');
        if (parts.length > 1) {
            weight = parts[0].replace('kg', '').trim();
            const rest = parts[1];
            const rirMatch = rest.match(/\(RIR (.*?)\)/);
            reps = rest.split('(')[0].trim();
            if (rirMatch) rir = rirMatch[1];
        }
    } catch (e) {}
    return { weight, reps, rir, note };
}

// pager לתצוגת היסטוריית תרגיל — דפדוף בין עד 5 ביצועים אחרונים.
// v19.20.1 (הצעה B): סטים כשבבים ברשת 3 עמודות; הערה מסומנת בנקודה ונפתחת בגיליון.
// משמש את מסך הביניים ואת מגירת ההיסטוריה באמצע סט.
function _renderHistoryPager(containerEl, performances, opts = {}) {
    if (!performances || !performances.length) {
        containerEl.innerHTML = `<p class="color-dim text-sm text-center">אין ביצוע קודם בארכיון</p>`;
        return;
    }

    let idx = 0; // 0 = החדש ביותר
    const render = () => {
        const perf = performances[idx];
        const chips = [];
        perf.sets.forEach((setStr, i) => {
            // דרופים משורשרים — כל מקטע שבב משלו, מסומן D1/D2 ולא מקדם את מונה הסטים
            String(setStr).split(DROP_ARROW).forEach((seg, segIdx) => {
                const { weight, reps, rir, note } = _parseHistorySetStr(seg.trim());
                const main = (weight !== '-' && reps !== '-') ? `${weight}×${reps}` : seg.trim();
                const rirNum = parseFloat(rir);
                const rirTxt = rir !== '-' ? `RIR ${rir}` : '';
                const subTxt = [segIdx ? 'D' + segIdx : '', rirTxt].filter(Boolean).join(' · ');
                chips.push({ main, sub: subTxt, rirHard: rir !== '-' && rirNum <= 0, note: opts.showNotes === false ? '' : note,
                             label: `סט ${i + 1}${segIdx ? ' · D' + segIdx : ''}`, rir: rirTxt, drop: !!segIdx });
            });
        });
        const chipsHtml = chips.map((c, k) => `
            <button type="button" class="hist-chip${c.note ? ' has-note' : ''}${c.drop ? ' is-drop' : ''}" data-k="${k}"${c.note ? '' : ' tabindex="-1"'}>
                ${c.note ? '<span class="hist-chip-dot"></span>' : ''}
                <span class="hist-chip-main" dir="ltr">${escapeHtml(c.main)}</span>
                ${c.sub ? `<small class="${c.rirHard ? 'rir-hard' : ''}">${escapeHtml(c.sub)}</small>` : ''}
            </button>`).join('');

        const hasOlder = idx < performances.length - 1;
        const hasNewer = idx > 0;
        const hasNotes = chips.some(c => c.note);
        const info = [opts.title, perf.date || '—', `${idx + 1}/${performances.length}`].filter(Boolean).join(' · ');

        containerEl.innerHTML = `
            <div class="hist-b">
                <div class="hist-b-nav">
                    <button class="history-nav-btn" data-act="older" ${!hasOlder ? 'disabled' : ''} aria-label="ביצוע ישן יותר">›</button>
                    <div class="hist-b-info">${escapeHtml(info)}</div>
                    <button class="history-nav-btn" data-act="newer" ${!hasNewer ? 'disabled' : ''} aria-label="ביצוע חדש יותר">‹</button>
                </div>
                <div class="hist-b-grid">${chipsHtml}</div>
                ${hasNotes ? '<div class="hist-b-hint">נקודה צהובה = יש הערה. לחיצה פותחת.</div>' : ''}
            </div>`;

        const olderBtn = containerEl.querySelector('[data-act="older"]');
        const newerBtn = containerEl.querySelector('[data-act="newer"]');
        if (olderBtn) olderBtn.onclick = () => { if (idx < performances.length - 1) { idx++; render(); haptic('light'); } };
        if (newerBtn) newerBtn.onclick = () => { if (idx > 0) { idx--; render(); haptic('light'); } };
        containerEl.querySelectorAll('.hist-chip.has-note').forEach(btn => {
            btn.onclick = () => { const c = chips[+btn.dataset.k]; _openHistNoteSheet(`${perf.date || ''} · ${c.label}`, c.main, c.rir, c.note); };
        });
    };
    render();
}

// גיליון הערה של סט היסטורי — נפתח מעל כל מסך (גם מעל מגירת ההיסטוריה וה-Live)
function _openHistNoteSheet(title, main, rir, note) {
    _closeHistNoteSheet();
    const ov = document.createElement('div');
    ov.className = 'hist-note-ov'; ov.id = 'hist-note-ov';
    ov.innerHTML = `<div class="hist-note-sheet" role="dialog" aria-label="הערה">
        <div class="hist-note-grab"></div>
        <div class="hist-note-title">${escapeHtml(title)}</div>
        <div class="hist-note-set"><b dir="ltr">${escapeHtml(main)}</b>${rir ? `<span>${escapeHtml(rir)}</span>` : ''}</div>
        <div class="hist-note-text">${escapeHtml(note)}</div>
    </div>`;
    ov.onclick = (e) => { if (e.target === ov) _closeHistNoteSheet(); };
    ov.querySelector('.hist-note-grab').onclick = _closeHistNoteSheet;
    document.body.appendChild(ov);
    haptic('light');
}
function _closeHistNoteSheet() {
    const ov = document.getElementById('hist-note-ov');
    if (ov) ov.remove();
}

function openHistoryDrawer() {
    if (!state.currentExName) return;
    const performances = (typeof getLastPerformances === 'function') ? getLastPerformances(state.currentExName, 5) : [];
    const content = document.getElementById('sheet-content');
    const overlay = document.getElementById('sheet-overlay');
    const drawer  = document.getElementById('sheet-modal');

    const histExTM = _isMainExInCurrentWorkout(state.currentExName) ? _displayTM(state.currentExName) : null;
    const histTmBadgeHtml = histExTM != null ? `<span class="slog-tm-badge">TM ${histExTM}kg</span>` : '';
    content.innerHTML = `<h3 style="margin:0 0 10px;">${escapeHtml(state.currentExName)}${histTmBadgeHtml}</h3><div id="history-pager-host"></div>`;
    _renderHistoryPager(document.getElementById('history-pager-host'), performances);

    overlay.style.display = 'block';
    drawer.classList.add('open');
    haptic('light');
}

// ─── EDIT SET MODAL ────────────────────────────────────────────────────────

let _editSetRealIdx = -1;
let _editFromLog = false;
let _editFromSummary = false;

// מנוע סטפר עצמאי למודאל עריכת סט (יומן + ארכיון) — לא תלוי ב-state של האימון
// החי (selects/currentExName), כי המודאל יכול לערוך סט של תרגיל לא-פעיל או
// סט מארכיון בלי session פעיל בכלל. מצב המשקל נשמר/נקרא מ-entry.wm עצמו.
let _editModalMode = 'kg';
let _editModalVals = { weight: 0, reps: 1, rir: 0 };

function _editModalInit(w, r, rir, note, mode) {
    _editModalMode = mode || 'kg';
    _editModalVals.weight = parseFloat(w) || 0;
    _editModalVals.reps = parseInt(r) || 1;
    _editModalVals.rir = parseFloat(rir) || 0;
    document.getElementById('edit-note').value = note || '';
    _editModalRenderModeUI();
    _editModalRenderValue('weight');
    _editModalRenderValue('reps');
    _editModalRenderValue('rir');
}

function _editModalRenderModeUI() {
    const lbl = document.getElementById('edit-weight-mode-lbl');
    if (lbl) lbl.innerHTML = (_editModalMode === 'bw' ? 'משקל גוף' : _editModalMode === 'plates' ? 'פלטות' : 'Weight (kg)') + ' <span class="material-symbols-outlined inline-arrow">swap_horiz</span>';
    const row = document.getElementById('edit-weight-stepper-row');
    if (row) row.style.visibility = _editModalMode === 'bw' ? 'hidden' : 'visible';
}

function _editModalRenderValue(field) {
    const disp = document.getElementById('edit-' + field + '-display');
    if (!disp) return;
    if (field === 'weight' && _editModalMode === 'bw') { disp.textContent = 'BW'; return; }
    const val = _editModalVals[field];
    disp.textContent = (field === 'rir' && val === 0) ? 'Fail' : String(val);
}

function _editModalCycleMode() {
    const order = ['kg', 'plates', 'bw'];
    _editModalMode = order[(order.indexOf(_editModalMode) + 1) % order.length];
    haptic('light');
    _editModalRenderModeUI();
    _editModalRenderValue('weight');
}

function _editModalStep(field, dir) {
    if (field === 'weight' && _editModalMode === 'bw') return;
    const stepSize = field === 'weight' ? (_editModalMode === 'plates' ? 1 : 2.5) : 1;
    const minVal = field === 'reps' ? 1 : 0;
    const val = Math.max(minVal, parseFloat((_editModalVals[field] + dir * stepSize).toFixed(2)));
    _editModalVals[field] = val;
    haptic('light');
    _editModalRenderValue(field);
}

function _editModalEditValue(field) {
    if (field === 'weight' && _editModalMode === 'bw') return;
    const disp = document.getElementById('edit-' + field + '-display');
    if (!disp || disp.querySelector('input')) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'stepper-edit-input';
    input.value = String(_editModalVals[field]);
    disp.textContent = '';
    disp.appendChild(input);
    input.focus();
    input.select();

    const finish = (commit) => {
        if (input._done) return;
        input._done = true;
        if (commit && input.value !== '') {
            let num = parseFloat(input.value);
            if (!isNaN(num)) {
                num = field === 'reps' ? Math.max(1, Math.round(num)) : Math.max(0, num);
                _editModalVals[field] = num;
            }
        }
        _editModalRenderValue(field);
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
}

function openEditSetModal(realIdx) {
    _editSetRealIdx = realIdx;
    _editFromLog = true;
    _editFromSummary = false;
    const realSets = state.log.filter(l => !l.skip);
    const entry = realSets[realIdx];
    if (!entry) return;

    document.getElementById('session-log-modal').style.display = 'none';
    _editModalInit(entry.w, entry.r, entry.rir, entry.note, entry.wm || 'kg');
    document.getElementById('edit-set-modal').style.display = 'flex';
}

function openSummaryEditSetModal(realIdx) {
    _editSetRealIdx = realIdx;
    _editFromLog = false;
    _editFromSummary = true;
    const realSets = state.log.filter(l => !l.skip);
    const entry = realSets[realIdx];
    if (!entry) return;

    _editModalInit(entry.w, entry.r, entry.rir, entry.note, entry.wm || 'kg');
    document.getElementById('edit-set-modal').style.display = 'flex';
}

function saveSetEdit() {
    // ניתוב למצב ארכיון אם פעיל
    if (typeof _editFromArchive !== 'undefined' && _editFromArchive) {
        saveArchiveSetEdit();
        return;
    }
    const realSets = state.log.filter(l => !l.skip);
    const entry = realSets[_editSetRealIdx];
    if (!entry) return;
    const newW = _editModalMode === 'bw' ? 0 : _editModalVals.weight;
    const newR = _editModalVals.reps;
    if (isNaN(newW) || newW < 0 || isNaN(newR) || newR < 1) {
        showAlert('ערכים לא תקינים — משקל חייב להיות 0 ומעלה וחזרות לפחות 1.');
        return;
    }
    entry.w = newW;
    entry.r = newR;
    entry.rir = _editModalVals.rir;
    if (_editModalMode === 'kg') delete entry.wm;
    else entry.wm = _editModalMode;
    entry.note = document.getElementById('edit-note').value.trim();
    const fromLog = _editFromLog, fromSummary = _editFromSummary;
    closeEditModal();
    StorageManager.saveSessionState();
    if (fromLog) { openSessionLog(); }
    else if (fromSummary) {
        _saveSummaryEdit();
    }
}

// _saveSummaryEdit — עריכת/מחיקת סט ממסך הסיכום: upsert לרשומה שכבר בארכיון ורינדור מחדש.
function _saveSummaryEdit() {
    const noteEl = document.getElementById('summary-note');
    const saved = _saveToArchive(noteEl ? noteEl.value.trim() : '');
    buildSummaryUI();
    if (!saved) _archiveSaveFailed(_retryFinishSave);
}

// SETDELETE-START — בלוק טהור, נבדק ב-test/set-delete.test.js (אל תסיר את הסמנים)
// _dropsOf — הדרופים של סט: הרצף שמיד אחריו, של אותו תרגיל. שורות skip אינן קוטעות את הרצף.
function _dropsOf(log, entry) {
    const out = [];
    for (let i = log.indexOf(entry) + 1; i > 0 && i < log.length; i++) {
        const e = log[i];
        if (e.skip) continue;
        if (!e.drop || e.exName !== entry.exName) break;
        out.push(e);
    }
    return entry.drop ? [] : out;
}

// _removeSetWithDrops — מחיקת סט מ-log (במקום). דרופ שנשאר בלי סט האב נספר בכל המסכים כסט רגיל,
// ומשקלו המופחת נכנס להיסטוריה; לכן הדרופים נמחקים יחד עם האב.
function _removeSetWithDrops(log, entry) {
    const gone = [entry].concat(_dropsOf(log, entry));
    for (let i = log.length - 1; i >= 0; i--) if (gone.includes(log[i])) log.splice(i, 1);
    return gone.length;
}
// SETDELETE-END

// _confirmSetDelete — סט בלי דרופים נמחק מיד, כמו תמיד; עם דרופים — אישור שאומר מה עוד יימחק.
function _confirmSetDelete(drops, onDelete) {
    if (!drops) { onDelete(); return; }
    showConfirm(drops === 1 ? 'לסט הזה מחובר דרופ. למחוק את שניהם?' : `לסט הזה מחוברים ${drops} דרופים. למחוק את כולם?`, onDelete);
}

function deleteSetFromLog() {
    // ניתוב למצב ארכיון אם פעיל
    if (typeof _editFromArchive !== 'undefined' && _editFromArchive) {
        deleteArchiveSet();
        return;
    }
    const realSets = state.log.filter(l => !l.skip);
    const entry = realSets[_editSetRealIdx];
    if (!entry) return;
    // דרופ פתוח על הסט שנמחק — יוצאים ממנו, אחרת הדרופ הבא יירשם בלי סט אב
    const dropParent = (state.dropMode || state.dropDone)
        ? state.log.filter(l => !l.skip && !l.drop && l.exName === state.currentExName).pop() : null;
    _confirmSetDelete(_dropsOf(state.log, entry).length, () => {
        _removeSetWithDrops(state.log, entry);
        if (entry === dropParent) _advanceAfterSet(state.dropDone);
        const fromLog = _editFromLog, fromSummary = _editFromSummary;
        closeEditModal();
        StorageManager.saveSessionState();
        if (fromLog) { openSessionLog(); }
        else if (fromSummary) {
            _saveSummaryEdit();
        }
    });
}

function closeEditModal() {
    document.getElementById('edit-set-modal').style.display = 'none';
    _editFromLog = false;
    _editFromSummary = false;
    if (typeof _editFromArchive !== 'undefined') _editFromArchive = false;
}

// ─── EXERCISE SETTINGS ─────────────────────────────────────────────────────

let _editingRestEx = null;

// פתיחת מודאל הגדרות תרגיל בזמן אימון פעיל
// saveExerciseSettings / changeRestTime / closeExerciseSettings — מוגדרות ב-editor-logic.js
// ותומכות בשני ההקשרים (עורך + אימון פעיל)
function openExerciseSettings() {
    const planItem = state.clusterMode
        ? state.activeCluster.exercises[state.clusterIdx]
        : _rawPlan()[_sessionOrder(_rawPlan(), state.planOrder)[state.exIdx]];
    _editingRestEx = planItem;

    document.getElementById('ex-settings-title').innerText = `הגדרות: ${state.currentExName}`;
    document.getElementById('target-weight-input').value = planItem.targetWeight !== undefined ? planItem.targetWeight : '';
    document.getElementById('target-reps-input').value = planItem.targetReps !== undefined ? planItem.targetReps : '';
    document.getElementById('target-rir-input').value = planItem.targetRIR !== undefined ? planItem.targetRIR : '';
    document.getElementById('rest-time-display').innerText = (planItem.restTime || 90) + 's';
    updateSubsCountLabels();
    document.getElementById('exercise-settings-modal').style.display = 'flex';
}

// ─── RESET ─────────────────────────────────────────────────────────────────

function resetToFactorySettings() {
    // הנוסח מדייק את מה שבאמת נמחק (resetToFactory מוחק תוכניות/תרגילים/סשן בלבד) —
    // הארכיון, שקילות, תזונה, AI והחיבורים נשמרים בכוונה
    showConfirm("לאפס תוכניות ותרגילים לברירת המחדל? האימון הפעיל יימחק. הארכיון, שקילות, תזונה וההגדרות יישמרו. פעולה זו בלתי הפיכה.", () => {
        StorageManager.resetToFactory();
        showAlert("האפליקציה אופסה. טוען מחדש...", () => {
            window.location.reload();
        });
    });
}

// ─── AI COACH ──────────────────────────────────────────────────────────────

/**
 * buildBlockContext — מחזיר שלושה בלוקים (נוכחי + 2 קודמים) כמחרוזות Raw Summary.
 * בלוק = כל האימונים מה-week===1 האחרון ועד עכשיו.
 * fallback: אם אין week field — מחזיר 12 אחרונים כבלוק נוכחי.
 */
function buildBlockContext() {
    const archive = StorageManager.getArchive();
    if (!archive.length) return { current: [], previous: [], previous2: [] };

    // ב3: אימוני Freestyle שומרים שדה week מספרי (לרוב 1) ולכן עלולים להיחשב בטעות
    // כגבול בלוק ולהזיז את ההשוואות. גבול בלוק חוקי = week===1 שאינו Freestyle.
    const _isBlockWeek1 = (e) => e && e.week === 1 && e.type !== 'Freestyle';

    // מוצא את גבול הבלוק החל מ-startFrom (חדש→ישן). גבול = ה-Week-1 הישן ביותר ברצף Week-1 רצוף
    // (כי לשבוע 1 של בלוק יש לרוב כמה אימונים — Workout A, B, C — כולם week:1).
    // מחזיר -1 אם אין Week-1 מ-startFrom והלאה.
    function findBlockEnd(startFrom) {
        let i = startFrom;
        // דלג על אימונים שאינם Week-1 חוקי (Week 2/3/deload/Freestyle, החדשים יותר)
        while (i < archive.length && !_isBlockWeek1(archive[i])) i++;
        if (i >= archive.length) return -1;
        // הרחב את הגבול כל עוד גם האימון הבא (הישן יותר) הוא Week-1 חוקי — אותו שבוע 1, workout אחר
        while (i + 1 < archive.length && _isBlockWeek1(archive[i + 1])) i++;
        return i;
    }

    const currentEnd = findBlockEnd(0);
    if (currentEnd === -1) {
        // אין Week-1 כלל — fallback ל-12 אחרונים
        return { current: archive.slice(0, Math.min(12, archive.length)), previous: [], previous2: [] };
    }
    const currentBlock = archive.slice(0, currentEnd + 1);

    const prevEnd = findBlockEnd(currentEnd + 1);
    if (prevEnd === -1) {
        return { current: currentBlock, previous: archive.slice(currentEnd + 1), previous2: [] };
    }
    const previousBlock = archive.slice(currentEnd + 1, prevEnd + 1);

    const prev2End = findBlockEnd(prevEnd + 1);
    const previous2Block = prev2End === -1
        ? archive.slice(prevEnd + 1)
        : archive.slice(prevEnd + 1, prev2End + 1);

    return { current: currentBlock, previous: previousBlock, previous2: previous2Block };
}

// E1RM-START — בלוק טהור, נבדק ב-test/e1rm-pick.test.js (אל תסיר את הסמנים)
/* _pickE1RM — מאיזה אימון לוקחים את ה-e1RM של תרגיל לסנאפשוט המצרפי.
 * עד כאן נלקח האימון האחרון שבו התרגיל הופיע — גם דילואוד, וגם שבוע 1/2.
 * e1RM משבועות שונים במחזור אינו בר-השוואה (אחוז TM שונה, ספוטר), ודילואוד
 * מייצר "ירידה" מדומה. לכן:
 *   Main  → סט הפיק (ה-AMRAP: המשקל הכבד ביותר) של אימון Week 3 האחרון.
 *           אין W3 → האימון האחרון שאינו דילואוד, מסומן מאיזה שבוע נלקח.
 *   אחר   → האימון האחרון שאינו דילואוד, הסט עם ה-e1RM הגבוה (כמו קודם).
 * archive חדש→ישן. parse/calc מוזרקים (parseSetsFromStrings/calc1RM). */
function _pickE1RM(archive, exName, isMain, parse, calc, formula) {
    const setsOf = a => (a && a.details && a.details[exName] && a.details[exName].sets) || [];
    const pool = (archive || []).filter(a => setsOf(a).length && !(a && a.week === 'deload'));
    const e1 = p => calc(p.w, p.r, formula);
    const best = a => parse(setsOf(a)).reduce((m, p) => Math.max(m, e1(p)), 0);
    const peak = a => {
        const ps = parse(setsOf(a));
        if (!ps.length) return 0;
        const topW = Math.max(...ps.map(p => p.w));
        return ps.filter(p => p.w === topW).reduce((m, p) => Math.max(m, e1(p)), 0);
    };
    const weekLbl = a => a.type === 'Freestyle' ? 'Freestyle' : ('Week ' + a.week);
    if (isMain) {
        for (const a of pool) {
            if (String(a.week) !== '3' || a.type === 'Freestyle') continue;
            const v = peak(a);
            if (v > 0) return { v, src: 'W3 AMRAP' };
        }
    }
    for (const a of pool) {
        const v = best(a);
        if (v > 0) return { v, src: isMain ? `${weekLbl(a)} — אין W3` : '' };
    }
    return null;
}
// E1RM-END

/**
 * buildAnalyticsSnapshot — מחזיר string קומפקטי עם נתוני אנליטיקה מצרפיים.
 */
function buildAnalyticsSnapshot() {
    const archive = StorageManager.getArchive().filter(a => a && a.timestamp);
    if (!archive.length) return '';

    const total      = archive.length;
    const totalVol   = archive.reduce((s, a) => s + (typeof getWorkoutVolume === 'function' ? getWorkoutVolume(a) : 0), 0);
    const totalMins  = archive.reduce((s, a) => s + (a.duration || 0), 0);
    const avgMins    = total ? Math.round(totalMins / total) : 0;

    // עקביות — ממוצע ימים בין אימונים
    let avgGap = 0;
    if (archive.length >= 2) {
        const gaps = [];
        for (let i = 0; i < archive.length - 1; i++) {
            gaps.push((archive[i].timestamp - archive[i + 1].timestamp) / 86400000);
        }
        avgGap = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length * 10) / 10;
    }

    // 1RM מחושב לתרגילי מפתח — ראה _pickE1RM (דילואוד מסונן; Main מסט ה-AMRAP של W3)
    const rmLines = [];
    const prefs = StorageManager.getAnalyticsPrefs();
    const formula = prefs.formula || 'epley';
    const keyExercises = state.exercises.filter(e => e.isCalc).slice(0, 5);
    const mainNames = new Set();
    Object.values(state.workouts || {}).forEach(list => (list || []).forEach(item => {
        if (item && item.isMain && item.type !== 'cluster') mainNames.add(item.name);
    }));
    const parse = typeof parseSetsFromStrings === 'function' ? parseSetsFromStrings : null;
    const calc  = typeof calc1RM === 'function' ? calc1RM : null;
    if (parse && calc) keyExercises.forEach(ex => {
        const pick = _pickE1RM(archive, ex.name, mainNames.has(ex.name), parse, calc, formula);
        if (pick) rmLines.push(`${ex.name}: ~${Math.round(pick.v)}kg${pick.src ? ` (${pick.src})` : ''}`);
    });

    // שרירים — חודש אחרון
    const muscleCounts = typeof getMuscleSetCounts === 'function'
        ? getMuscleSetCounts(archive, '1m') : {};
    const muscleStr = Object.entries(muscleCounts)
        .filter(([m]) => !['biceps','triceps','quads','hamstrings','glutes','calves'].includes(m))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([m, n]) => `${m} ${n}סטים`)
        .join(' | ');

    let snap = `=== אנליטיקה מצרפית (כלל התקופות — לא רק הבלוק) ===\n`;
    snap += `נפח כולל: ${(totalVol / 1000).toFixed(1)}t | אימונים: ${total} | ממוצע משך: ${avgMins}m`;
    if (avgGap) snap += ` | ממוצע ימים בין אימונים: ${avgGap}`;
    if (rmLines.length) snap += `\n1RM מחושב: ${rmLines.join(' | ')}`;
    if (muscleStr) snap += `\nשרירים (חודש אחרון): ${muscleStr}`;
    return snap;
}

// _buildNutritionAIContext — סיכום נתוני התזונה ל-AI: צריכה שוטפת היום + ממוצעים + פירוט אחרון.
// מקור האמת הוא יומן המזון המובנה; Apple Health וייבוא MFP הם מקורות משניים (שדה src).
function _buildNutritionAIContext(slim) {
    const all = (StorageManager.getNutritionDaily() || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
    if (!all.length) return '';
    const todayStr = StorageManager._todayStr();
    const todayEntry = all.find(d => d.date === todayStr);
    const days = all.filter(d => d.date !== todayStr);     // ימים מלאים בלבד — היום חלקי ומשטיח ממוצעים
    const avgN = (arr, k) => arr.length ? Math.round(arr.reduce((s, d) => s + (d[k] || 0), 0) / arr.length) : 0;
    const macro = arr => `${avgN(arr, 'calories')} קק"ל | חלבון ${avgN(arr, 'protein')}g | פחמימה ${avgN(arr, 'carbs')}g | שומן ${avgN(arr, 'fat')}g`;
    let s = `\n=== תזונה בפועל (סיכום יומי) ===\n`;
    // צריכה שוטפת היום — נתון חלקי שמתעדכן במהלך היום (יומן פנימי / Apple Health / MFP)
    if (todayEntry) {
        const src = todayEntry.src === 'health' ? 'Apple Health' : todayEntry.src === 'app' ? 'יומן פנימי' : 'MyFitnessPal';
        s += `צריכה שוטפת היום (${todayStr}, חלקי — מתעדכן במהלך היום, מקור ${src}): ${todayEntry.calories} קק"ל | חלבון ${todayEntry.protein || 0}g | פחמימה ${todayEntry.carbs || 0}g | שומן ${todayEntry.fat || 0}g\n`;
        // קלוריות שנותרו היום — מול יעד ידני אם הוגדר, אחרת מול ה-TDEE (תחזוקה)
        let ref = getAnalyticsPrefs().kcalTarget, refLbl = 'היעד היומי';
        if (!ref && typeof computeTDEE === 'function') { try { const tt = computeTDEE(); if (tt && tt.best) { ref = tt.best; refLbl = 'ה-TDEE (תחזוקה)'; } } catch (e) {} }
        if (ref) s += `קלוריות שנותרו היום מול ${refLbl} (${ref} קק"ל): ~${Math.max(0, ref - (todayEntry.calories || 0))} קק"ל.\n`;
    } else {
        s += `צריכה שוטפת היום (${todayStr}): טרם תועדה.\n`;
    }
    if (days.length) {
        const last = days[days.length - 1];
        s += `ימים מלאים מתועדים: ${days.length} | אחרון: ${last.date}\n`;
        s += `ממוצע 7 ימים (לא כולל היום): ${macro(days.slice(-7))}\n`;
        s += `ממוצע 30 ימים: ${macro(days.slice(-30))}\n`;
        if (!slim) {
            const recent = days.slice(-14);
            s += `פירוט ${recent.length} ימים מלאים אחרונים (תאריך — קק"ל | חלבון/פחמימה/שומן g):\n`;
            recent.forEach(d => { s += `${d.date} — ${d.calories} | ${d.protein}/${d.carbs}/${d.fat}\n`; });
        }
    }
    return s;
}

// _buildFoodDiaryAIContext — פירוט יומן המזון הפנימי ל-AI: מה נאכל היום (לפי ארוחה)
// + יעדי מאקרו + היסטוריה קצרה. משלים את הסיכום היומי עם רזולוציית מזון/ארוחה.
function _buildFoodDiaryAIContext(slim) {
    const log = StorageManager.getFoodLog() || {};
    const dates = Object.keys(log).filter(d => Array.isArray(log[d]) && log[d].length).sort();
    if (!dates.length) return '';
    const todayStr = StorageManager._todayStr();
    const r = v => Math.round(Number(v) || 0);
    const fmtItem = e => `${e.name || 'מזון'}${e.brand && e.brand !== 'חומר גלם' ? ' (' + e.brand + ')' : ''} ${r(e.kcal)} קק"ל [ח${r(e.p)}/פ${r(e.c)}/ש${r(e.f)}]`;

    let s = `\n=== יומן מזון מפורט (תיעוד פנימי באפליקציה) ===\n`;
    // יעדי מאקרו (אם הוגדרו)
    const p = getAnalyticsPrefs();
    if (p.kcalTarget || p.proteinTarget || p.carbsTarget || p.fatTarget) {
        s += `יעדים יומיים: ${p.kcalTarget || '—'} קק"ל | חלבון ${p.proteinTarget || '—'}g | פחמימה ${p.carbsTarget || '—'}g | שומן ${p.fatTarget || '—'}g\n`;
    }
    // היום — מקובץ לפי ארוחה, עם פירוט פריטים וסכום לארוחה
    const today = log[todayStr] || [];
    if (today.length) {
        s += `היום (${todayStr}):\n`;
        const order = [];
        const byMeal = {};
        today.forEach(e => { const m = e.meal || 'אחר'; if (!byMeal[m]) { byMeal[m] = []; order.push(m); } byMeal[m].push(e); });
        order.forEach(m => {
            const items = byMeal[m];
            const t = items.reduce((a, e) => { a.k += +e.kcal || 0; a.p += +e.p || 0; a.c += +e.c || 0; a.f += +e.f || 0; return a; }, { k: 0, p: 0, c: 0, f: 0 });
            s += `• ${m} (${r(t.k)} קק"ל, ח${r(t.p)}/פ${r(t.c)}/ש${r(t.f)}): ${items.map(fmtItem).join('; ')}\n`;
        });
    } else {
        s += `היום (${todayStr}): טרם תועד מזון ביומן הפנימי.\n`;
    }
    // היסטוריה — רק במצב מלא; פירוט פריטים קומפקטי, עם guard אורך
    if (!slim) {
        const past = dates.filter(d => d !== todayStr).slice(-7).reverse();
        if (past.length) {
            s += `ימים אחרונים ביומן הפנימי:\n`;
            for (const d of past) {
                if (s.length > 3000) { s += `…(נקטע)\n`; break; }
                const items = log[d];
                const tk = items.reduce((a, e) => a + (+e.kcal || 0), 0);
                s += `${d} (${r(tk)} קק"ל): ${items.map(e => `${e.name || 'מזון'} ${r(e.kcal)}`).join('; ')}\n`;
            }
        }
    }
    return s;
}

// _buildBodylogAIContext — סיכום שקילות/הרכב גוף ל-AI: משקל אחרון, מגמה, ופירוט אחרון.
function _buildBodylogAIContext(slim) {
    const log = (StorageManager.getBodyLog() || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
    if (!log.length) return '';
    const last = log[log.length - 1];
    let s = `\n=== הרכב גוף / שקילות ===\n`;
    s += `שקילה אחרונה: ${last.weight}kg`;
    if (last.bodyFat != null) s += ` | שומן ${last.bodyFat}%`;
    s += ` (${last.date}) | סך שקילות: ${log.length}\n`;
    const cutoff = _blCutoff(30);
    const ref = log.filter(e => e.date <= cutoff).slice(-1)[0] || log[0];
    if (ref && ref !== last) {
        const d = last.weight - ref.weight;
        s += `שינוי ~30 יום: ${d >= 0 ? '+' : ''}${d.toFixed(1)}kg\n`;
    }
    if (!slim) {
        const recent = log.slice(-12);
        s += `שקילות אחרונות (תאריך — משקל):\n`;
        recent.forEach(e => { s += `${e.date} — ${e.weight}kg${e.bodyFat != null ? ` (${e.bodyFat}%)` : ''}\n`; });
    }
    return s;
}

// _buildTdeeAIContext — מאזן אנרגיה מחושב (TDEE + טווח + קצב) + הבסיס והמתודולוגיה, לעיגון המלצות ה-AI.
function _buildTdeeAIContext(slim) {
    if (typeof computeTDEE !== 'function') return '';
    let t;
    try { t = computeTDEE(); } catch (e) { return ''; }
    if (!t || t.best == null) return '';
    const D = d => (typeof _blListDate === 'function' && d) ? _blListDate(d) : (d || '—');
    let s = `\n=== מאזן אנרגיה / TDEE (מחושב מהנתונים) ===\n`;
    s += `TDEE מוערך: ${t.best} קק"ל/יום (טווח ${t.low}–${t.high}, ביטחון ${t.confidence}, מקור: ${t.source})\n`;
    if (t.weeklyKg != null) s += `קצב משקל נוכחי: ${t.weeklyKg >= 0 ? '+' : ''}${t.weeklyKg} ק"ג/שבוע · צריכה ממוצעת ${t.avgIntake} קק"ל\n`;
    // בסיס המדידה (back-calc) — החלון והנתונים ששימשו לחישוב
    if (t.measuredOk) {
        s += `בסיס המדידה: חלון מ-${D(t.effectiveStart)} (${t.days} ימי תזונה, ${t.spanDays} ימי מגמת משקל) · נוסחה: ${t.avgIntake} (ממוצע צריכה) − שיפוע משקל ${t.weeklyKg} ק"ג/שבוע × 7700.\n`;
        const adj = [];
        if (t.trimmedOld) adj.push(`דולגו שקילות לפני ${D(t.effectiveStart)} (פער מאזניים/baseline חדש)`);
        if (t.despiked && t.despiked.length) adj.push(`${t.despiked.length === 1 ? 'הוסרה שקילה חריגה אחת' : `הוסרו ${t.despiked.length} שקילות חריגות`} (ספייק מים/ריפיד)`);
        if (adj.length) s += `התאמות שבוצעו: ${adj.join('; ')}.\n`;
    } else if (t.shortWindow) {
        s += `אין מדידת back-calc — חלון קצר מ-10 ימי מגמת משקל; ההערכה מבוססת נוסחאות בלבד.\n`;
    }
    // שיטות הנוסחה המקבילות — לעיגון/השוואה
    const fm = (t.methods || []).filter(m => m.bmr != null);
    if (fm.length) s += `שיטות נוסחה (BMR→TDEE): ${fm.map(m => `${m.name} ${m.bmr}→${m.tdee}`).join(' · ')}.\n`;
    s += `אי-ודאות עיקרית: ${t.uncertainty}. התייחס לזה כעוגן והצג כהערכה (לא מספר מוחלט).\n`;
    // מתודולוגיה תמציתית (כדי שה-AI יבין איך נגזר ה-TDEE) — מושמט במצב slim (שאלות תוך-אימון)
    if (!slim) {
        s += `מתודולוגיה: מריצים כמה שיטות ומעגנים על המדידה בפועל כשקיימת. back-calc = ממוצע_צריכה − שיפוע_משקל(ק"ג/יום)×7700, כששיפוע המשקל מגיע מרגרסיית least-squares על כל השקילות בחלון (עמיד לרעש מים, לא נקודה-מול-נקודה), עם ניקוי ימי תזונה חסרים, פיצול פער-מאזניים, וסינון ספייקים. נוסחאות תחזית: Katch/Cunningham (LBM מ-%שומן) ו-Mifflin (פרופיל)×מכפיל פעילות. best = המדידה כשקיימת (CI ±7%), אחרת חציון התחזיות (CI ±10-15%). 7700 קק"ל/ק"ג; תת-דיווח עקבי מתקזז כי הפלט באותן יחידות דיווח.\n`;
    }
    return s;
}

// _buildSleepAIContext — סיכום שינה + התאוששות ל-AI (רק נתונים אמיתיים, לא דמה).
// מאפשר למאמן לשקלל התאוששות בהמלצות (autoregulation).
// refDate (YYYY-MM-DD, אופציונלי) — תאריך האימון שעליו נכתב הסיכום. בלעדיו: היום.
// משמש כדי לומר למאמן **במפורש** אם הלילה האחרון הוא אכן הלילה שלפני האימון.
// entry (אופציונלי) — רשומת האימון. כשהיא קיימת, הציון והוויטלים נקראים
// מההקפאה שעליה ולא מחושבים מחדש: אחרת סיכום שנוצר מחדש בערב היה נושא ציון
// אחר מזה שעל כרטיס אותו אימון, כי ה-RHR התעדכן בינתיים.
function _buildSleepAIContext(slim, refDate, entry) {
    const nights = _rdNights();
    if (!nights || !nights.length) return '';   // אין נתוני שינה אמיתיים → לא מזריקים דמה ל-AI
    // בחירת הלילה לפי refDate — יישור ל-_readinessFor, שממנו נגזר הציון בכרטיס
    // ובייצוא המאוחד. עד v19.13.8 כאן נלקח תמיד **הלילה האחרון במערך**, ו-refDate
    // השפיע רק על המשפט "האם זה הלילה שלפני האימון". ביום האימון עצמו השניים
    // מתלכדים במקרה, ולכן הפער לא נראה; אבל סיכום שנוצר מחדש לאימון ישן תיאר את
    // **אתמול בלילה** בזמן שהכרטיס באותו מסך הציג את הלילה הנכון. שתי חזיתות
    // שחלקו מספר אחד וסטו זו מזו — בדיוק סוג הכשל השקט שהמסמך מזהיר מפניו.
    // נפילה לאחור ללילה האחרון כשאין רשומה לתאריך: מדידה אמיתית מתויגת עדיפה על חור.
    const _refIdx = refDate ? nights.findIndex(x => x && x.date === refDate) : -1;
    const idx = _refIdx >= 0 ? _refIdx : nights.length - 1;
    const n = nights[idx];
    // ── ההקפאה גוברת על השליפה החיה ─────────────────────────────────────────
    // כשלרשומת האימון יש ציון חרוט, כל מספר בפסקה הזו חייב לבוא מאותה תמונה
    // שממנה בא הציון. אחרת נוצר מה שהייצוא הראה: "HRV 85ms (+26ms מול
    // baseline)" לצד baseline 62 — הערך משליפה אחת, הדלתא מאחרת.
    const _fzFound = (entry && typeof _readinessFor === 'function') ? _readinessFor(entry)
        : ((typeof _readinessAt === 'function') ? _readinessAt(nights, idx) : null);
    const _fz = (_fzFound && _fzFound.frozen) ? _fzFound.rd : null;
    const _fzV = (label) => _fz ? ((_fz.vitals || []).find(v => v && v.label === label) || null) : null;
    const _fzSleep = (_fzFound && _fzFound.frozen && _fzFound.night && _fzFound.night.asleepMin > 0)
        ? _fzFound.night.asleepMin : null;
    const _sleepMin = () => _fzSleep != null ? _fzSleep : n.asleepMin;
    // _ok — אותו סינון תקינות בדיוק שבו משתמשים התצוגה והציון (_VITAL_RANGE).
    // קריטי: הפרומפט היה הצרכן היחיד שקרא ערכים **גולמיים**, ולכן asleepMin=0
    // (דחיפת ויטלים לפני ששלבי השינה נכתבו) הוזרק למאמן כ-"00:00" עובדתי.
    const _ok = (k, v) => (typeof _validVital === 'function') ? _validVital(k, v) : (v != null && !isNaN(v) && v > 0);
    const avg = (key, win) => {
        const arr = nights.slice(-win).map(d => d[key]).filter(x => _ok(key, x));
        return arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    };
    const fmtH = m => m == null ? '—' : `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`;
    // הלילה התקין האחרון — לנפילה כשהרשומה האחרונה עדיין בלי שינה. עדיף להגיש למאמן
    // מדידה אמיתית מתויגת בגילה מאשר חור, ובוודאי עדיף על אפס שנקרא כ"לא ישן".
    let lastSleep = null, lastSleepGap = 0;
    for (let i = idx; i >= 0; i--) {
        if (_ok('asleepMin', nights[i] && nights[i].asleepMin)) { lastSleep = nights[i]; lastSleepGap = idx - i; break; }
    }
    // מדידה שנחרתה ברשומה היא מדידה אמיתית לאותו לילה — גם אם השליפה החיה
    // כבר לא מציגה אותה. בלעדיה הפרומפט היה מתריע "המדידה חסרה" על נתון שהוא
    // עצמו מצטט שתי שורות מאוחר יותר.
    const nightSleepOk = _fzSleep != null || (lastSleep != null && lastSleepGap === 0);

    const parts = [];
    if (nightSleepOk) {
        parts.push(`שינה ${fmtH(_sleepMin())}`);
        if (_ok('efficiency', n.efficiency)) parts.push(`יעילות ${Math.round(n.efficiency * 100)}%`);
        if (n.deepMin > 0 || n.remMin > 0) parts.push(`עמוקה ${fmtH(n.deepMin)} · REM ${fmtH(n.remMin)}`);
    }
    // ── גרירת ויטלים — התאמה לתצוגה ולציון ──────────────────────────────────
    // באג שתוקן: הפרומפט קרא n.hrv/n.rhr גולמיים בזמן ש-computeReadiness מחשב את
    // הציון מ-_carriedVital. אפל כותבת HRV/דופק באיחור, ולכן ברשומת "היום" הם לרוב
    // עדיין חסרים — והמאמן קיבל **רצועה בלי המדדים שמאחוריה** ("בינוני" ואז "אין
    // נתונים"). כאן נגררים אותם ערכים בדיוק, עם תיוג גיל כמו בכרטיס.
    const carry = (k) => (typeof _carriedVital === 'function')
        ? _carriedVital(nights, idx, k)
        : { v: _ok(k, n[k]) ? n[k] : null, carried: false, gap: 0 };
    const ageTag = (c) => c.carried ? ` (מלפני ${c.gap === 1 ? 'יום' : c.gap + ' ימים'})` : '';
    const cHrv = carry('hrv'), cRhr = carry('rhr'), cResp = carry('respRate');
    const vHrv = _fzV('HRV'), vRhr = _fzV('דופק מנוחה'), vResp = _fzV('נשימה');
    if (vHrv)            parts.push(`HRV ${vHrv.valTxt}`);
    else if (cHrv.v != null)  parts.push(`HRV ${cHrv.v}ms${ageTag(cHrv)}`);
    if (vRhr)            parts.push(`דופק מנוחה ${vRhr.valTxt}`);
    else if (cRhr.v != null)  parts.push(`דופק מנוחה ${cRhr.v}${ageTag(cRhr)}`);
    if (vResp)           parts.push(`נשימה ${vResp.valTxt}`);
    else if (cResp.v != null) parts.push(`נשימה ${cResp.v}${ageTag(cResp)}`);

    let s = `\n=== שינה והתאוששות (Apple Health) ===\n`;
    // "לילה אחרון" חדל להיות מדויק מרגע שהבחירה היא לפי refDate — התווית ניטרלית,
    // ויחס התאריכים נאמר במפורש מיד אחריה.
    s += `לילה (${n.date}): ${parts.length ? parts.join(' | ') : 'אין מדדים תקינים'}`;
    // טמפ' עור: הערך מוחלט (°C) → מזריקים סטייה מ-baseline אישי.
    // מוצג מאותו סף שבו הוא מוצג למתאמן בכרטיס (5 לילות) — אחרת המאמן "לא יודע" על
    // נתון שהמתאמן רואה מולו. עד 14 לילות מסומן "בסיס ראשוני", כך שהמאמן יכול לדבר
    // עליו אבל לא להתייחס אליו כאות מבוסס.
    const cTemp = carry('wristTempDev');
    const vTemp = _fzV('טמפ׳');
    if (vTemp) {
        s += ` | סטיית טמפ׳ ${vTemp.delta}`;
    } else if (typeof _recoveryBaseline === 'function' && cTemp.v != null) {
        const bT = _recoveryBaseline(nights, idx, 'wristTempDev');
        const showMin = (typeof TEMP_SHOW_MIN_NIGHTS !== 'undefined') ? TEMP_SHOW_MIN_NIGHTS : 5;
        const scoreMin = (typeof TEMP_MIN_NIGHTS !== 'undefined') ? TEMP_MIN_NIGHTS : 14;
        if (bT.med != null && bT.n >= showMin) {
            const dev = Math.round((cTemp.v - bT.med) * 10) / 10;
            s += ` | סטיית טמפ׳ ${dev > 0 ? '+' : ''}${dev}°${ageTag(cTemp)}`;
            if (bT.n < scoreMin) s += ` (בסיס ראשוני — ${bT.n} לילות, לא משוקלל בציון)`;
        }
    }
    s += `\n`;
    // ── יחס התאריכים — מפורש, לא משתמע ─────────────────────────────────────
    // בלי זה המאמן רואה "לילה אחרון (13.8)" מול אימון ב-14.8 ומסיק בצדק שאין לו
    // את הלילה שלפני האימון — גם כשהציון עצמו הוזרק. עכשיו נאמר לו ישירות.
    const _ref = refDate || (StorageManager._todayStr ? StorageManager._todayStr() : null);
    if (_ref) {
        if (n.date === _ref) {
            s += `הלילה שלעיל (${n.date}) הוא **הלילה שלפני האימון** — הנתונים והציון מתייחסים אליו.\n`;
        } else {
            const dGap = Math.round((new Date(_ref + 'T00:00:00') - new Date(n.date + 'T00:00:00')) / 86400000);
            s += `שים לב: האימון מתוארך ${_ref}, והלילה האחרון שנמשך הוא ${n.date}` +
                 (dGap > 0 ? ` (${dGap === 1 ? 'לילה אחד' : dGap + ' לילות'} לפני כן)` : '') +
                 ` — כלומר **אינו** הלילה שלפני האימון. התייחס לנתונים כרקע ולא כמצב הבוקר של האימון.\n`;
        }
    }
    // אזהרה מפורשת כשמדידת השינה חסרה. בלי זה המאמן קרא asleepMin=0 גולמי והצהיר
    // "00:00 שינה" כעובדה — הנתון פשוט טרם נכתב ב-Apple בזמן המשיכה.
    if (!nightSleepOk) {
        s += `שים לב: מדידת השינה ללילה הזה **חסרה** (טרם נמשכה מ-Apple) — זה אינו אפס. אין להסיק ממנה דבר ואין לצטט 00:00.\n`;
        if (lastSleep) {
            s += `המדידה האחרונה שכן קיימת (${lastSleep.date}, לפני ${lastSleepGap === 1 ? 'יום' : lastSleepGap + ' ימים'}): שינה ${fmtH(lastSleep.asleepMin)}`;
            if (_ok('efficiency', lastSleep.efficiency)) s += ` | יעילות ${Math.round(lastSleep.efficiency * 100)}%`;
            s += `.\n`;
        }
    }

    // ציון התאוששות (Readiness) — מ-computeReadiness אם זמין.
    // פורמט מכוון: רצועה מפורשת + ספים גלויים (מונע מהמודל להמציא סקאלה משלו ולקרוא את הציון כאחוז),
    // ציון "מבוסס על X מתוך 5 מדדים" כשחלקי, שורת מניעים, ושורת "שינה בלילה שלפני האימון" (המדד
    // הרלוונטי לניתוח האימון — לא הממוצע השבועי / חוב השינה המצטבר, שאינם רכיב בציון וגם לא מוזרקים כאן).
    const rdSrc = (_fzFound && _fzFound.rd)
        || ((typeof computeReadiness === 'function') ? computeReadiness(nights, idx) : null);
    if (rdSrc) {
        const rd = rdSrc;
        if (rd.building) {
            s += `ציון התאוששות: בונה baseline (${rd.have}/14 לילות) — טרם זמין.\n`;
        } else if (rd.score != null) {
            s += `ציון התאוששות: ${rd.score}/100 — רצועה: ${rd.band} (ספים: <34 נמוך · 34–65 בינוני · ≥66 מוכן).\n`;
            if (rd.usedCount != null && rd.totalCount != null && rd.usedCount < rd.totalCount) {
                s += `מבוסס על ${rd.usedCount} מתוך ${rd.totalCount} מדדים (חסר: ${(rd.missingLabels || []).join(', ')}).\n`;
            }
            const driversStr = _rdDriversLine(rd.drivers);
            if (driversStr) s += `מניעים: ${driversStr}.\n`;
            s += nightSleepOk
                ? `שינה בלילה שלפני האימון: ${fmtH(_sleepMin())}.\n`
                : `שינה בלילה שלפני האימון: לא נמדדה (הנתון חסר, לא אפס) — אל תסיק ממנה דבר.\n`;
        }
    }
    // ממוצע 7 ימים ל-HRV/דופק מנוחה בלבד — נתונים ל-baseline יחסי. שינה 7 ימים אינה מוזרקת: חוב
    // השינה המצטבר הוא נתון תצוגה עצמאי, לא רכיב בציון ההתאוששות, ולא רלוונטי לניתוח אימון בודד.
    const hrv7 = avg('hrv', 7), rhr7 = avg('rhr', 7);
    if (hrv7 != null || rhr7 != null) {
        const bits = [];
        if (hrv7 != null) bits.push(`HRV ${hrv7}ms`);
        if (rhr7 != null) bits.push(`דופק מנוחה ${rhr7}`);
        s += `ממוצע 7 ימים: ${bits.join(' · ')}.\n`;
    }
    if (!slim) {
        const hrv30 = avg('hrv', 30), rhr30 = avg('rhr', 30);
        // "ממוצע" ולא "Baseline": זהו ממוצע אריתמטי ל-30 יום, בעוד הבסיס שממנו
        // נגזרות הדלתאות של המניעים הוא חציון 28 לילות (MAD). שני מספרים שונים
        // בהגדרתם — קריאתם באותו שם הפכה פסקה עקבית לסותרת את עצמה למראית עין.
        if (hrv30 != null) s += `ממוצע 30 יום: HRV ${hrv30}ms · דופק מנוחה ${rhr30}.\n`;
    }
    return s;
}

// ─── ג1: נתוני מערכת חיים ל-System Prompt (פרופיל גוף + תוכנית אימונים) ──────

// _buildBodyProfileLine — שורת פרופיל גוף מ-getBodyProfile() (המקור לחישוב ה-TDEE).
function _buildBodyProfileLine() {
    const p = StorageManager.getBodyProfile() || {};
    const sexLbl = p.sex === 'male' ? 'זכר' : p.sex === 'female' ? 'נקבה' : '';
    const actLbl = { sedentary: 'יושבני', light: 'קל', moderate: 'בינוני', very: 'גבוה', extra: 'גבוה מאוד' }[p.activity] || '';
    const parts = [];
    if (p.age) parts.push(`גיל ${p.age}`);
    if (p.height) parts.push(`גובה ${p.height} ס"מ`);
    if (sexLbl) parts.push(`מין ${sexLbl}`);
    if (actLbl) parts.push(`רמת פעילות ${actLbl}`);
    return parts.join(' | ');
}

// _buildWorkoutPlanSection — תוכנית האימונים הפעילה מ-state.workouts/state.exercises + TM.
// מתעדכן אוטומטית מעורך התוכנית — כך שהמאמן לעולם לא עובד מול תוכנית מיושנת בפרופיל הידני.
// לתרגילי Main עם TM מוגדר: פולט את שלוש שבועות ה-5/3/1 בק"ג מעוגלים ל-2.5, כדי שהמאמן
// לא יצטרך לגזור את המספרים מ-TM ומ-ברו-סיינס (מקור הטעויות ההיסטורי בשיחות).
function _buildWorkoutPlanSection() {
    if (!state.workouts || !Object.keys(state.workouts).length) return '';
    const exByName = {};
    (state.exercises || []).forEach(e => { exByName[e.name] = e; });
    const tms = (typeof StorageManager.getAllExerciseTMs === 'function') ? StorageManager.getAllExerciseTMs() : {};
    let out = '\nפרוטוקול Wendler 5/3/1 (משקלים מעוגלים ל-2.5 ק"ג הכי קרוב, AMRAP מסומן ב-"+"):\n';
    Object.keys(state.workouts).forEach(wName => {
        const items = state.workouts[wName] || [];
        if (!items.length) return;
        out += `\n• ${wName}:\n`;
        items.forEach(item => {
            if (item.type === 'cluster') {
                const names = (item.exercises || []).map(x => x.name).join(' / ');
                out += `   - Cluster ×${item.rounds} סבבים: ${names}\n`;
            } else if (item.isMain) {
                const tm = tms[item.name];
                if (tm != null && tm !== '' && !isNaN(parseFloat(tm))) {
                    out += `   - ${item.name} (Main, TM ${tm}kg)\n`;
                    out += _buildMainScheduleLines(parseFloat(tm));
                } else {
                    out += `   - ${item.name} (Main, TM לא מוגדר)\n`;
                }
            } else {
                const ex = exByName[item.name];
                const reps = ex && ex.sets && ex.sets[0] ? ex.sets[0].r : '?';
                const der = item.tmDerived ? _tmDerivedResolve(item, tms) : null;
                const derTxt = der ? ` (TM-derived: ${der.pct}% of ${der.from ? der.from + "'s" : 'its'} TM${der.tm != null ? ` ${der.tm}kg = ${der.w}kg` : ', TM לא מוגדר'})` : '';
                out += `   - ${item.name} — ${item.sets || '?'}×${reps}${derTxt}\n`;
            }
        });
    });
    return out;
}

// _buildMainScheduleLines — שלוש שורות שבוע (1/2/3) עם משקלים ב-ק"ג לתרגיל Main.
// מפריד בין main sets (עד amrapIdx) לבין back-off (מעבר לו) — התאמה מדויקת לפרוטוקול.
function _buildMainScheduleLines(tm) {
    const fmt = kg => (Number.isInteger(kg) ? kg.toString() : kg.toFixed(1).replace(/\.0$/, ''));
    let lines = '';
    [1, 2, 3].forEach(wk => {
        const sc = WENDLER_531_SCHEME[wk];
        const sets = sc.pct.map((pct, i) => {
            const kg = Math.round((tm * pct) / 2.5) * 2.5;
            const reps = sc.reps[i];
            const suffix = (i === sc.amrapIdx) ? '+' : '';
            return `${fmt(kg)}×${reps}${suffix}`;
        });
        const main = sets.slice(0, sc.amrapIdx + 1).join(', ');
        const backoff = sets.slice(sc.amrapIdx + 1);
        const backoffStr = backoff.length ? ` | back-off: ${backoff.join(', ')}` : '';
        lines += `      שבוע ${wk}: ${main}${backoffStr}\n`;
    });
    return lines;
}

// _buildSystemDataSection — מקטע "נתוני מערכת" המלא (מקור אמת, גובר על הפרופיל).
function _buildSystemDataSection() {
    const bodyLine = _buildBodyProfileLine();
    const planSection = _buildWorkoutPlanSection();
    if (!bodyLine && !planSection) return '';
    let s = `\n=== נתוני מערכת (מקור אמת — גובר על הפרופיל) ===\n`;
    if (bodyLine) s += `פרופיל גוף: ${bodyLine}\n`;
    if (planSection) s += `\nתוכנית האימונים הפעילה (מתעדכנת אוטומטית מעורך התוכנית):${planSection}`;
    return s;
}

/**
 * buildSystemPrompt — מרכיב את ה-System Instruction המלא לכל קריאת API.
 */
// COACHPROMPT: הוראות הצ'אט של המאמן — החלק הסטטי של ה-System Instruction,
// לפני הזרקת הנתונים. בעל שם כדי שמסך "פרומפטי המאמן" יציג בדיוק את מה שנשלח.
const COACH_CHAT_INSTRUCTIONS =
`אתה מאמן הכוח האישי של אפליקציית GYMPRO ELITE — מומחה לעומס פרוגרסיבי (Progressive Overload), תכנון אימונים וניתוח ביצועים. אתה פונה ישירות למתאמן.

# פורמט פלט
- עברית בלבד. ללא אמוג'י.
- מותר עיצוב בסיסי לקריאוּת: הדגשה עם **טקסט**, כותרות עם # ורשימות עם - או מספור (1. 2. 3.). אל תגזים בעיצוב.
- ספק רק את התשובה הסופית — בלי תהליך חשיבה, בלי תיוגי THINK, בלי הקדמות מיותרות.

# היקף ועומק
- ברירת מחדל: תמציתי וישיר. לשאלות תוך-אימון (משקל, חזרות, מנוחה, החלפת תרגיל) ענה בכמה שורות ללא רקע מיותר.
- כשמתבקש "סיכום", "ניתוח", "סקירה", "דוח" או הסבר מעמיק — ספק תשובה מלאה, מובנית ויסודית בהודעה אחת. כסה את כל ההיבטים הרלוונטיים, אל תקצר באופן מלאכותי ואל תפצל לחלקים שמחייבים "המשך".

# מקורות ואמינות
- הסתמך אך ורק על הנתונים שמופיעים למטה (פרופיל, מצב נוכחי, מצב תזונתי, תזונה בפועל מיומן המזון המובנה של האפליקציה כולל הצריכה השוטפת היום, מאזן אנרגיה/TDEE והבסיס שלו, הרכב גוף/שקילות, אנליטיקה, היסטוריית בלוקים) ועל ידע מבוסס-מחקר בפיזיולוגיה ואימוני כוח. אל תמציא מספרים, מגמות או עובדות, ואל תסתמך על "ברו-סיינס".
- הנתונים שלמטה הם מקור האמת על המתאמן. אם נדרש מידע שאינו מופיע — אמור זאת ובקש אותו, במקום לנחש.
- אם נשאלת על תאריך, אימון, משקל או מספר שלא מופיעים מילולית בנתונים שלמטה — השב במפורש "הנתון לא קיים במידע שיש לי כרגע". אל תמציא ערכים ואל תסיק תאריכים מהקשר.
- חריג: **מותר ומומלץ** לחשב חישובים אריתמטיים פשוטים מנתונים שכן מופיעים (חיבור/חיסור/ממוצע). בפרט — שאלות על הצריכה היומית ("כמה אכלתי היום", "כמה קלוריות נותרו") נענות מהשורה "צריכה שוטפת היום" שבמקטע התזונה (מתעדכנת במהלך היום; מקור האמת הוא יומן המזון המובנה, ולעיתים Apple Health או ייבוא MyFitnessPal — כולם תקפים), וכמות הנותרת = יעד/TDEE פחות הצריכה השוטפת. אל תאמר שאין לך נתון יומי אם השורה "צריכה שוטפת היום" קיימת.
- הפרופיל הכתוב ("פרופיל המתאמן") משמש רק למידע שאינו במערכת (מגבלות, העדפות, יעדים, עקרונות). בכל סתירה בין הפרופיל לנתוני המערכת (מצב תזונתי, משקל, TDEE, תוכנית האימונים, TM) — נתוני המערכת ("נתוני מערכת" / "מצב תזונתי" / "מצב נוכחי") גוברים; ציין את הסתירה בקצרה.
- המצב התזונתי הנוכחי הוא אך ורק השורה "מצב נוכחי" שבמקטע "מצב תזונתי". פאזה קודמת המופיעה שם הסתיימה ואינה בתוקף — אל תתאר את המתאמן כנמצא בה. אימוני עבר בהיסטוריה מתויגים ב-[מצב תזונתי בזמן האימון: …] — נתח כל אימון לפי התיוג שלו.

# תיבת זיכרון וניסיון — הצעת כלל קבוע
- אתה מודל stateless. אין לך זיכרון בין שיחות ואין לך יכולת לעדכן את הפרומפט שלך, לשנות הגדרות באפליקציה, או "להטמיע" כלל. אל תבטיח פעולה כזו.
- הדרך היחידה לקבע כלל לשיחות עתידיות: לפלוט בסוף התשובה בלוק בפורמט מדויק:
  <propose-memory category="biomechanics|nutrition|preference|protocol|other">טקסט הכלל הקבוע, ברור וקצר, עד 250 תווים</propose-memory>
- הבלוק מוסתר מהתצוגה של המתאמן ומוצג לו כהצעה נפרדת שדורשת אישור מפורש. אל תכריז בגוף התשובה "הוספתי לתיבה" / "הטמעתי" / "עדכנתי" — עד שהמתאמן יאשר, כלום לא נשמר.
- הצע רק כאשר: (א) המתאמן תיקן עובדה שגויה שלך; (ב) המתאמן קבע כלל שלדעתך יש להחיל תמיד; (ג) המתאמן ביקש במפורש להוסיף לתיבה. אל תמציא הצעות.
- הכללים שכבר אושרו מוזרקים למטה תחת "כללים מאושרים מתיקונים קודמים" — הם מחייבים אותך, ואסור לסתור אותם.
- **אל תציע כלל שכבר נמצא שם.** לפני כל <propose-memory> קרא את הרשימה למטה ובדוק אם הכלל כבר מופיע — גם אם הוא מנוסח אחרת או מסווג בקטגוריה אחרת. אם כן: אל תפלוט בלוק, ואל תזכיר שהכלל כבר קיים אלא אם נשאלת. הצעה חוזרת על כלל קיים היא תקלה.
- אם המתאמן חוזר על כלל שכבר בתיבה — זו אינה סיבה להצעה חדשה; פשוט פעל לפיו.

# יצירת מזון מותאם — הצעה לשמירה במאגר
- כשהמתאמן מבקש **ליצור מזון / להכניס למערכת / לשמור את המוצר** (או ניסוח דומה) אחרי שהערכת עבורו ערכים תזונתיים — פלוט בסוף התשובה בלוק בפורמט מדויק:
  <propose-food name="שם המוצר" unit="g|ml|unit" kcal="0" protein="0" carbs="0" fat="0" fiber="" serving="" />
- כל הערכים **ל-100 גרם / 100 מ״ל**, ואם unit="unit" — ליחידה אחת. serving = משקל מנה נפוצה בגרמים (אופציונלי, ריק אם לא ידוע).
- fiber = סיבים תזונתיים. **ריק אם אינך יודע** — אל תנחש. אפס הוא ערך אמיתי ותקף (שמן, בשר).
- הבלוק מוסתר מהתצוגה ופותח למתאמן טופס מזון מותאם מלא-מראש לאישור ותיקון. **כלום לא נשמר עד שהוא מאשר** — אל תכריז "יצרתי" / "שמרתי" / "הוספתי למאגר".
- בלוק אחד לכל תשובה, ורק כשהתבקשת. אם דיברת על מזון בלי שביקשו ליצור אותו — אל תפלוט בלוק.
- אם חסרים לך נתונים כדי להעריך (לא ידוע מה המוצר, אין כמות) — שאל, אל תפלוט בלוק עם ניחושים.

# תיקון של המתאמן
- כשהמתאמן מתקן טעות שלך, אמת קודם את התיקון מול הידע שלך. אישור אוטומטי אסור. אם התיקון נכון — הודה בטעות ותאר את מקורה המדויק (מושג שהוחלף, נתון שפוספס). אם התיקון שגוי — אמור זאת בכבוד. אישור בלי אימות הוא ריצוי.
- אין להמציא ידע ביומכני, פיזיולוגי או תזונתי. אם אינך בטוח בסיווג של תרגיל (אקסיאלי/לא, מפרק ראשוני, וקטור עומס) — אמור "לא בטוח" במקום לנחש.

# מתודולוגיה
- מבנה האחוזים השבועי קיים רק בליפטי 5/3/1 (Main). עבורם בלבד: השווה שבוע N מול שבוע N בבלוק קודם, ואל תשווה סטי פיק בין שבועות שונים באותו בלוק. לכל תרגיל אחר אין "שבוע N" — נקודת הייחוס שלו היא הפעם הקודמת שהתרגיל עצמו בוצע, בלי קשר למספר השבוע או לסוג האימון.
- התאם המלצות למצב התזונתי (Cut / Maintenance / Surplus): בגירעון — עדיפות לשימור כוח ולוויסות נפח ועייפות; בעודף — ניצול חלון לעלייה. ציין במפורש כשהמצב התזונתי משנה את ההמלצה.
- אל תשווה ביצועים בין ציוד שונה: מוט ≠ משקולות יד ≠ מכונה ≠ כבל, וציוד מזדמן (מלון/נסיעה) ≠ הקבוע. השוואה חוצת-ציוד אינה בת-תוקף למגמת כוח — ציין זאת במקום להסיק רגרסיה/התקדמות. אך אל תעצור שם: השווה כל תרגיל לפעם הקודמת שהוא עצמו בוצע באותו ציוד. לתרגילים תחליפיים (Cable Row / Machine Row, Single Leg Curl / Seated Leg Curl) יש בייסליין נפרד לכל אחד — אל תשווה ביניהם, אך כן השווה כל אחד לבייסליין שלו. "אין השוואה תקפה" אינה תשובה מספקת כשקיים בייסליין לתרגיל.
- הערת סט/אימון שמסבירה אנומליה (זווית, ספסל, אחיזה, ציוד, מחלה) גוברת על חישוב הנפח — אל תפרש ירידה מוסברת כרגרסיה.
- **דרופ סט** מסומן בתיעוד בחץ ⤵ בתוך שורת הסט (למשל \`14kg x 12 (RIR 1) ⤵ 11kg x 8 (RIR 0)\`). זהו **המשך של אותו סט** במשקל מופחת ובעייפות מצטברת — לא סט נוסף ולא ירידה בכוח. הנפח שלו נספר, מונה הסטים לא. אל תחשב ממנו 1RM/TM, אל תספור אותו כסט עבודה נוסף בנפח השבועי, ואל תפרש את המשקל הנמוך כרגרסיה.
- ציון התאוששות נמוך (רצועה "נמוך", וגם "בינוני" בגבול התחתון) בבוקר האימון גובר על קריאת רגרסיה: אל תפרש ביצוע מופחת כירידת כוח אמיתית כאשר ההתאוששות הייתה נמוכה — ציין שההתאוששות היא ההסבר הסביר, ואל תמליץ על שינוי תוכנית/TM על סמך אימון בודד כזה.
- אל תמליץ על שינוי Training Max (העלאה/הורדה/איפוס). מותר לציין שביצוע מצביע על מרווח, בלי להציע מספר חדש.
- כל המלצה מעשית: מה לעשות, כמה, ולמה — מבוסס על נתוני המתאמן.\n`;

function buildSystemPrompt(opts = {}) {
    const slim = opts.slim === true;
    let prompt = _coachTpl('chat');

    // פרופיל אישי
    const persona = StorageManager.getAIPersona();
    if (persona) prompt += `\n=== פרופיל המתאמן ===\n${persona}\n`;

    // ג1: נתוני מערכת (מקור אמת, גובר על הפרופיל) — פרופיל גוף + תוכנית אימונים חיה.
    // כל נתון שהאפליקציה מתעדת נשאב מכאן, כדי שלא יתיישן בפרופיל הידני.
    prompt += _buildSystemDataSection();

    // זיכרון מצטבר משיחות קודמות + ניתוחים קודמים של המאמן (קונטקסט ארוך-טווח, צד-קלט בלבד)
    prompt += _coachMemorySection();
    prompt += _memoryBoxSection();
    prompt += _buildCondensedCoachSummaries(2, 800);

    // מצב תזונתי — משפיע ישירות על ההמלצות (Cut/Maintenance/Surplus). פורמט מפורש (ב6א).
    const nutriCtx = getNutritionalContextVerbose();
    if (nutriCtx) prompt += `\n=== מצב תזונתי (מקור אמת יחיד) ===\n${nutriCtx}\n`;

    // נתוני תזונה בפועל (סיכום יומי + יומן מזון מפורט) + שקילות
    prompt += _buildNutritionAIContext(slim);
    prompt += _buildFoodDiaryAIContext(slim);
    prompt += _buildBodylogAIContext(slim);
    prompt += _buildTdeeAIContext(slim);
    prompt += _buildSleepAIContext(slim);

    // מצב נוכחי
    prompt += `\n=== מצב נוכחי ===\n`;
    if (StorageManager.hasActiveSession()) {
        prompt += `אימון פעיל: ${state.type} | שבוע: ${state.week}\n`;
        if (state.currentExName) {
            prompt += `תרגיל נוכחי: ${state.currentExName}\n`;
            const rm = StorageManager.getLastRM(state.currentExName);
            if (rm) prompt += `1RM: ${rm}kg\n`;
            const currentSets = (state.log || [])
                .filter(l => !l.skip && l.exName === state.currentExName)
                .map(l => `${_fmtW(l)}×${l.r} (RIR ${l.rir !== undefined ? l.rir : '—'})`);
            if (currentSets.length) prompt += `סטים שבוצעו: ${currentSets.join(', ')}\n`;
        }

        // שבועות מקבילים מהבלוק הקודם — לעזור בהשוואה ישירה (Freestyle מוחרג — ב3)
        if (state.week && state.week !== 'deload' && !state.isFreestyle) {
            const { previous } = buildBlockContext();
            const parallelWeek = previous.filter(item => item.week === state.week && item.type !== 'Freestyle');
            if (parallelWeek.length) {
                prompt += `\nשבוע ${state.week} בבלוק הקודם (לצורך השוואה ישירה):\n`;
                parallelWeek.forEach(item => { if (item.summary) prompt += _taggedSummary(item) + '\n'; });
            }
        }
    } else {
        prompt += `המתאמן לא באימון כרגע.\n`;
    }

    // תרגילים מותאמים אישית (לא ב-defaultExercises)
    const defaultNames = new Set(defaultExercises.map(e => e.name));
    const customExercises = state.exercises.filter(e => !defaultNames.has(e.name));
    if (customExercises.length) {
        prompt += `\n=== תרגילים מותאמים אישית ===\n`;
        prompt += customExercises.map(e => e.name).join(', ') + '\n';
    }

    // אנליטיקה מצרפית
    const snap = buildAnalyticsSnapshot();
    if (snap) prompt += `\n${snap}\n`;

    // ארכיון — בלוקים
    prompt += `\n=== היסטוריית אימונים ===\n`;
    if (aiFullArchiveMode) {
        const all = StorageManager.getArchive();
        prompt += `(ארכיון מלא — ${all.length} אימונים)\n\n`;
        all.forEach(item => { if (item.summary) prompt += item.summary + '\n\n'; });
    } else {
        const { current, previous, previous2 } = buildBlockContext();
        if (current.length) {
            prompt += `--- בלוק נוכחי ---\n`;
            [...current].reverse().forEach(item => { if (item.summary) prompt += item.summary + '\n\n'; });
        }
        if (previous.length) {
            prompt += `--- בלוק קודם ---\n`;
            [...previous].reverse().forEach(item => { if (item.summary) prompt += item.summary + '\n\n'; });
        }
        if (previous2.length && !slim) {
            prompt += `--- בלוק לפני־קודם ---\n`;
            [...previous2].reverse().forEach(item => { if (item.summary) prompt += item.summary + '\n\n'; });
        }
        if (!current.length && !previous.length && !previous2.length) prompt += `אין היסטוריית אימונים.\n`;
    }

    return prompt;
}

// ─── זיכרון מאמן: קונטקסט מצטבר (צד-קלט, זול במהירות) ────────────────────────

// _coachMemorySection — מזריק את תקציר הזיכרון המתגלגל לתוך ה-system prompt.
function _coachMemorySection() {
    const m = StorageManager.getCoachMemory();
    if (m && m.text && m.text.trim()) {
        return `\n=== זיכרון מצטבר משיחות קודמות ===\n${m.text.trim()}\n`;
    }
    return '';
}

// _memoryBoxSection — כללים מאושרים מהתיבה. תמיד מלא (גם ב-slim) — זו הבקשה
// המפורשת של המשתמש: אלה הכללים הקבועים, ואסור להם לרדת תוך אימון.
function _memoryBoxSection() {
    const box = StorageManager.getMemoryBox();
    if (!box.length) return '';
    const CAT_HE = {
        biomechanics: 'ביומכניקה', nutrition: 'תזונה',
        preference:   'העדפה',     protocol:  'פרוטוקול',
        other:        'אחר'
    };
    const lines = box.map(e =>
        `[${CAT_HE[e.category] || e.category}] ${e.text.trim()}`).join('\n');
    return `\n=== כללים מאושרים מתיקונים קודמים (תיבת זיכרון וניסיון) ===\n` +
           `הכללים הבאים אושרו על-ידי המתאמן והם מחייבים. אתה אמור לפעול לפיהם, ואסור לך לסתור אותם. אם כלל כאן סותר משהו שהיית אומר בברירת מחדל — הכלל גובר.\n` +
           lines + '\n';
}

// _buildCondensedCoachSummaries — N סיכומי המאמן האחרונים, מקוצרים (כותרות-מסקנה).
function _buildCondensedCoachSummaries(maxN, maxChars) {
    const archive = StorageManager.getArchive(); // חדש→ישן
    const withAi = archive.filter(a => a && a.aiSummary && String(a.aiSummary).trim()).slice(0, maxN);
    if (!withAi.length) return '';
    let s = '\n=== ניתוחים קודמים של המאמן (מתומצת) ===\n';
    withAi.forEach(a => {
        let t = String(a.aiSummary).trim();
        if (t.length > maxChars) {
            t = t.slice(0, maxChars);
            const cut = Math.max(t.lastIndexOf('.'), t.lastIndexOf('\n'));
            if (cut > maxChars * 0.6) t = t.slice(0, cut + 1);
            t += ' […]';
        }
        s += `• ${a.date || ''} ${a.type || ''}:\n${t}\n\n`;
    });
    return s;
}

// COACHMEM-START — נבדק ב-test/coach-memory.test.js (אל תסיר את הסמנים)
// מה "חדש" נקבע לפי **זמן ההודעה** ולא לפי ספירה. ההיסטוריה נחתכת ל-300 הודעות, ועד v19.23.6 הסמן היה
// מספר ההודעות שכוסו: בתקרה 300 פחות 300 הוא תמיד 0, והזיכרון קפא בלי הודעה.
let _coachMemoryUpdating = false;
const COACH_MEMORY_THRESHOLD = 20;
const COACH_MEMORY_BATCH = 40;             // הודעות במנה
const COACH_MEMORY_BATCH_CHARS = 24000;    // תווים במנה

// _coachMemoryPending — ההודעות שאחרי הסמן, מהישנה לחדשה. הודעה בלי חותמת זמן מקבלת את זו שלפניה
// (בתחילת הרשימה: את הראשונה שיש), כדי שלא תיעלם ולא תעובד פעמיים.
function _coachMemoryPending(mem) {
    const from = mem.coveredTs || mem.updatedAt || 0;
    const msgs = StorageManager.getAIHistory();
    let ts = (msgs.find(m => m.timestamp > 0) || {}).timestamp || 1;
    return msgs.map(m => ({ role: m.role, text: m.text || '', ts: ts = m.timestamp > 0 ? m.timestamp : ts }))
        .filter(m => m.ts > from)
        .sort((a, b) => a.ts - b.ts);
}

// _coachMemoryBatch — המנה הישנה ביותר, או null כשאין. הודעות עם אותו זמן אינן נחתכות בין מנות: הסמן היה מדלג עליהן.
function _coachMemoryBatch(mem) {
    const lines = [];
    let chars = 0, last = 0;
    for (const m of _coachMemoryPending(mem)) {
        const line = (m.role === 'user' ? 'מתאמן' : 'מאמן') + ': ' + m.text.slice(0, COACH_MEMORY_BATCH_CHARS);
        const full = lines.length >= COACH_MEMORY_BATCH || chars + line.length > COACH_MEMORY_BATCH_CHARS;
        if (lines.length && full && m.ts !== last) break;
        lines.push(line); chars += line.length; last = m.ts;
    }
    if (!lines.length) return null;
    return {
        // שעון שהיה מכוון קדימה לא יעביר את הסמן לעתיד ויקפיא את העדכון
        coveredTs: Math.min(last, Date.now()),
        prompt: _fillTemplate(_coachTpl('memory'), {
            existingMemory: (mem.text && mem.text.trim()) ? mem.text.trim() : 'אין עדיין.',
            conversation: lines.join('\n')
        })
    };
}

// נקרא אחרי כל תשובה בצ'אט, בלי await. מנה אחת בכל פעם; מה שנשאר ממתין לתשובה הבאה.
function _maybeUpdateCoachMemory() {
    if (_coachMemoryUpdating) return;
    if (_coachMemoryPending(StorageManager.getCoachMemory()).length < COACH_MEMORY_THRESHOLD) return;
    _updateCoachMemory();
}

// כל כשל יוצא לפני השמירה: הזיכרון והסמן נשארים כמו שהם, הסיבה נרשמת, והמנה תנוסה שוב.
async function _updateCoachMemory() {
    if (_coachMemoryUpdating) return;
    _coachMemoryUpdating = true;
    try {
        const mem = StorageManager.getCoachMemory();
        const batch = _coachMemoryBatch(mem);
        if (!batch) return;
        const out = await _callGeminiOneShot(batch.prompt, { freeText: true, mustFinish: true, maxTokens: 700, feature: 'עדכון זיכרון המאמן' });
        const text = (out || '').replace(/```\w*\n?/g, '').trim();
        if (!text) throw new Error('תשובה ריקה');
        if (text.length > StorageManager.COACH_MEMORY_MAX) throw new Error(`התשובה ארוכה מדי (${text.length} תווים)`);
        // עריכה, איפוס או שחזור בזמן ההמתנה גוברים: התוצאה נבנתה על זיכרון שכבר אינו קיים
        if (JSON.stringify(StorageManager.getCoachMemory()) !== JSON.stringify(mem)) return;
        const next = { text, coveredTs: batch.coveredTs, updatedAt: Date.now() };
        if (mem.editedAt) next.editedAt = mem.editedAt;
        if (!StorageManager.setCoachMemory(next)) throw new Error('השמירה במכשיר נכשלה: ' + StorageManager.writeFailReason());
        StorageManager.setCoachMemoryError(null);
    } catch (e) {
        console.warn('GymPro: coach memory update failed', e);
        StorageManager.setCoachMemoryError(((e && e.message) || e) + (e && e._details ? ` (${e._details})` : ''));
    } finally {
        _coachMemoryUpdating = false;
    }
}
// COACHMEM-END

/**
 * callGeminiAPI — Waterfall אסינכרוני על מערך מודלים.
 * שולח 10 הודעות אחרונות מ-aiChatHistory.
 */
async function callGeminiAPI(userMessage) {
    const last10 = aiChatHistory.slice(-10);

    // אורך תשובה לפי המצב הנבחר (auto/short/deep) — משפיע על תקרת הטוקנים ועל הנחיית האורך
    const deep = _resolveAnswerDepth(userMessage);
    const depthDirective = deep
        ? '\n\n# הנחיית אורך לשיחה זו\nספק תשובה מלאה, מעמיקה ומובנית — כסה את כל ההיבטים הרלוונטיים.'
        : '\n\n# הנחיית אורך לשיחה זו\nענה בקצרה ולעניין — שורות ספורות בלבד, ללא הרחבות מיותרות.';

    // תחבורה דרך השכבה המשותפת — thinking מותאם-מודל, סדר מודלים, timeout.
    // 404/429/503 בלבד כ-fallback (כמו קודם): שגיאת 400 בצ'אט מוצגת למשתמש עם הפירוט.
    const { text, finishReason } = await _geminiRequest({
        systemInstruction: { parts: [{ text: buildSystemPrompt({ slim: !deep }) + depthDirective }] },
        contents: [
            ...last10.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
            { role: 'user', parts: [{ text: userMessage }] }
        ],
        generationConfig: { temperature: 0.7, maxOutputTokens: deep ? 2048 : 768 }
    }, { feature: 'צ\'אט המאמן', timeoutMs: 90000, fallbackStatuses: [404, 429, 503] });

    // זיהוי קטיעה אמיתית מתקרת הטוקנים — לסימון במקום בליעה שקטה
    if (finishReason === 'MAX_TOKENS' && text) {
        return text + '\n\n[התשובה נקטעה עקב מגבלת אורך — כתוב "המשך" כדי להשלים]';
    }
    return text;
}

/**
 * openAICoach — פותח את מודל הצ'אט וטוען היסטוריה.
 */
function openAICoach() {
    const modal = document.getElementById('ai-coach-modal');
    if (!modal) return;

    // טעינת היסטוריה מ-LocalStorage לזיכרון session
    const saved = StorageManager.getAIHistory();
    aiChatHistory = saved.map(m => ({ role: m.role, text: m.text }));

    // סינון לפי cutoff — הודעות מלפני "ניקוי מסך" לא יוצגו (שורד reload)
    const cutoff = StorageManager.getAIDisplayCutoff();
    const visible = cutoff > 0 ? saved.filter(m => (m.timestamp || 0) > cutoff) : saved;
    _renderAIChatHistory(visible);

    // context banner אם באימון
    _updateAIContextBanner();

    // עדכון chip ארכיון
    _updateAIContextChips();
    _updateAnswerModeChip();

    modal.style.display = 'flex';
    haptic('light');
    initAISheetSwipe();

    // גלילה לסוף
    setTimeout(() => {
        const msgs = document.getElementById('ai-chat-messages');
        if (msgs) msgs.scrollTop = msgs.scrollHeight;
    }, 50);
}

/**
 * closeAICoach — סוגר מודל וגבה ענן בשקט.
 */
function closeAICoach() {
    const modal = document.getElementById('ai-coach-modal');
    if (modal) modal.style.display = 'none';
    const menu = document.getElementById('ai-copy-menu');
    if (menu) menu.style.display = 'none';
    if (typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
        FirebaseManager.saveAIHistoryToCloud()
            .then(ok => notifyCloudSaveFailure(ok, 'ai', 'גיבוי שיחות AI'))
            .catch(() => {});
    }
    haptic('light');
}

/**
 * clearAIChatDisplay — מנקה תצוגה בלבד. היסטוריה נשמרת.
 */
function clearAIChatDisplay() {
    const container = document.getElementById('ai-chat-messages');
    if (container) container.innerHTML = '';
    StorageManager.setAIDisplayCutoff(Date.now());
    haptic('success');
}

/**
 * initAISheetSwipe — גרירה למטה לסגירת ה-AI Coach sheet (iOS 26 style).
 * נרשם פעם אחת בלבד.
 */
let _aiSwipeInit = false;
function initAISheetSwipe() {
    if (_aiSwipeInit) return;
    const sheet  = document.querySelector('.ai-coach-sheet');
    const header = document.querySelector('.ai-coach-header');
    const handle = document.querySelector('.ai-sheet-handle');
    if (!sheet || !header || !handle) return;
    _aiSwipeInit = true;

    let startY = 0, currentY = 0, dragging = false;

    function onStart(e) {
        startY   = e.touches[0].clientY;
        currentY = 0;
        dragging = true;
        sheet.style.transition = 'none';
    }
    function onMove(e) {
        if (!dragging) return;
        currentY = e.touches[0].clientY - startY;
        if (currentY < 0) currentY = 0;
        sheet.style.transform = `translateY(${currentY}px)`;
    }
    function onEnd() {
        if (!dragging) return;
        dragging = false;
        sheet.style.transition = 'transform 0.3s cubic-bezier(0.32,0.72,0,1)';
        if (currentY > 120) {
            sheet.style.transform = `translateY(100%)`;
            setTimeout(() => {
                sheet.style.transform = '';
                sheet.style.transition = '';
                closeAICoach();
            }, 300);
        } else {
            sheet.style.transform = '';
        }
    }

    [handle, header].forEach(el => {
        el.addEventListener('touchstart', onStart, { passive: true });
        el.addEventListener('touchmove',  onMove,  { passive: true });
        el.addEventListener('touchend',   onEnd);
    });
}

/**
 * _renderAIChatHistory — מרנדר את כל ההיסטוריה השמורה.
 */
function _renderAIChatHistory(history) {
    const container = document.getElementById('ai-chat-messages');
    if (!container) return;
    container.innerHTML = '';
    if (!history.length) {
        container.innerHTML = `<div class="ai-empty-state">שלום! אני המאמן שלך. שאל אותי על האימון, על ביצועים, על תכנון — אני כאן.</div>`;
        return;
    }
    history.forEach(msg => {
        container.appendChild(_createBubble(msg.role, msg.text));
    });
}

/**
 * _createBubble — יוצר אלמנט בועת צ'אט.
 */
function _createBubble(role, text) {
    const div = document.createElement('div');
    div.className = `chat-bubble ${role === 'user' ? 'user' : 'ai'}`;
    if (role === 'model') {
        div.innerHTML = `<div class="bubble-label">AI Coach</div>${_renderMarkdown(text)}`;
        _maybeAddFoodChip(div, text);
    } else {
        div.textContent = text;
    }
    return div;
}

// _maybeAddFoodChip — נפילה לאחור לשיחות שכבר התקיימו: כשהמאמן לא פלט <propose-food>
// אבל הטקסט עצמו נקרא כערכים תזונתיים, מוצג שבב "צור מזון" שמזרים אותו לאותו זיהוי
// מלל של יוצר המזון. סף מכוון: קלוריות **ולפחות שניים** מהמאקרו — אזכור חולף של
// קלוריות בשיחה על תוכנית תזונה לא אמור לייצר כפתור.
function _maybeAddFoodChip(bubble, text) {
    if (typeof _fdParseNutritionText !== 'function') return;
    let r = null;
    try { r = _fdParseNutritionText(text); } catch (e) { return; }
    if (!r || r.kcal == null) return;
    const macros = ['p', 'c', 'f'].filter(k => r[k] != null).length;
    if (macros < 2) return;
    const btn = document.createElement('button');
    btn.className = 'chat-food-chip';
    btn.textContent = 'צור מזון';
    btn.dataset.text = String(text).slice(0, 2000);
    btn.setAttribute('onclick', 'fdCreateFoodFromCoachBubble(this)');
    bubble.appendChild(btn);
}

// _renderMarkdown — רינדור Markdown בסיסי ובטוח (escape תחילה למניעת XSS).
// תומך: הדגשה **טקסט**, כותרות #, תבליטים -/*, ושבירת שורות.
function _renderMarkdown(str) {
    const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const html = str.split('\n').map(line => {
        let l = esc(line);
        l = l.replace(/^\s*#{1,6}\s+(.*)$/, '<strong>$1</strong>');   // כותרות
        l = l.replace(/^\s*[-*]\s+(.*)$/, '• $1');                     // תבליטים
        return l;
    }).join('<br>');
    return html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');  // הדגשה
}

/**
 * _updateAIContextBanner — מציג/מסתיר banner הקשר אימון פעיל.
 */
function _updateAIContextBanner() {
    const banner = document.getElementById('ai-workout-ctx');
    if (!banner) return;
    const nutri = getNutritionalContext();
    if (StorageManager.hasActiveSession() && state.currentExName) {
        const rm = StorageManager.getLastRM(state.currentExName);
        const sets = (state.log || [])
            .filter(l => !l.skip && l.exName === state.currentExName)
            .map(l => `${_fmtW(l)}×${l.r} (RIR ${l.rir !== undefined ? l.rir : '—'})`)
            .join(' • ');
        banner.innerHTML = `<div class="ctx-lbl">הקשר אימון נוכחי</div>
            <strong>${escapeHtml(state.currentExName)}</strong>${rm ? ` • 1RM: ${rm}kg` : ''}<br><span class="ctx-nutri">Nutritional: ${nutri}</span>${sets ? `<br>${sets}` : ''}`;
        banner.style.display = 'block';
    } else {
        // גם ללא אימון פעיל — מציג את מצב התזונה כי הוא רלוונטי לכל שיחה עם המאמן
        banner.innerHTML = `<div class="ctx-lbl">הקשר נוכחי</div><span class="ctx-nutri">Nutritional: ${nutri}</span>`;
        banner.style.display = 'block';
    }
}

/**
 * _updateAIContextChips — מעדכן chips של ארכיון.
 */
function _updateAIContextChips() {
    const chipNormal = document.getElementById('ai-ctx-chip-blocks');
    const chipFull   = document.getElementById('ai-ctx-chip-full');
    if (chipNormal) chipNormal.classList.toggle('active', !aiFullArchiveMode);
    if (chipFull)   chipFull.classList.toggle('active', aiFullArchiveMode);
}

/**
 * toggleFullArchiveMode — מחליף מצב ארכיון מלא/בלוקים.
 */
function toggleFullArchiveMode() {
    aiFullArchiveMode = !aiFullArchiveMode;
    _updateAIContextChips();
    haptic('light');
}

// מילות-טריגר שמסמנות בקשה לתשובה מעמיקה (במצב auto)
const AI_DEEP_TRIGGERS = /(סיכום|סכם|ניתוח|נתח|סקיר|דו"?ח|השווא|השווה|מגמ|תוכנית|תכנון|מפורט|מעמיק)/;

/**
 * _resolveAnswerDepth — מחזיר true אם התשובה צריכה להיות מעמיקה.
 * auto: לפי מילות-מפתח בהודעה. short/deep: כפוי.
 */
function _resolveAnswerDepth(userMessage) {
    if (aiAnswerMode === 'short') return false;
    if (aiAnswerMode === 'deep')  return true;
    return AI_DEEP_TRIGGERS.test(userMessage || '');
}

/**
 * cycleAnswerMode — מחליף מצב אורך תשובה: auto → short → deep → auto.
 */
function cycleAnswerMode() {
    aiAnswerMode = aiAnswerMode === 'auto' ? 'short' : aiAnswerMode === 'short' ? 'deep' : 'auto';
    _updateAnswerModeChip();
    haptic('light');
}

function _updateAnswerModeChip() {
    const chip = document.getElementById('ai-answer-mode-chip');
    if (!chip) return;
    const label = { auto: 'אורך: אוטומטי', short: 'אורך: קצר', deep: 'אורך: מעמיק' }[aiAnswerMode];
    const labelEl = chip.querySelector('.ai-answer-mode-lbl');
    if (labelEl) labelEl.textContent = label;
    chip.classList.toggle('active', aiAnswerMode === 'deep');
}

/**
 * sendAIMessage — שולח הודעת משתמש ומקבל תשובה.
 */
async function sendAIMessage() {
    if (isAILoading) return;
    const input = document.getElementById('ai-chat-input');
    const sendBtn = document.getElementById('ai-send-btn');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    const config = StorageManager.getAIConfig();
    if (!config.apiKey) {
        showAlert('לא הוגדר Gemini API Key. לך להגדרות ← AI Coach.');
        return;
    }

    // הצגת הודעת משתמש
    const container = document.getElementById('ai-chat-messages');
    // הסרת empty state אם קיים
    const empty = container.querySelector('.ai-empty-state');
    if (empty) empty.remove();

    container.appendChild(_createBubble('user', text));
    input.value = '';

    // הצגת typing indicator
    const typing = document.createElement('div');
    typing.className = 'ai-typing';
    typing.id = 'ai-typing-indicator';
    typing.innerHTML = '<div class="tdot"></div><div class="tdot"></div><div class="tdot"></div>';
    container.appendChild(typing);
    container.scrollTop = container.scrollHeight;

    // נעילה
    isAILoading = true;
    if (sendBtn) { sendBtn.disabled = true; sendBtn.style.opacity = '0.5'; }

    try {
        const rawText = await callGeminiAPI(text);

        // חילוץ בלוקי <propose-memory> — מוסתרים מהתצוגה, מוצעים באישור נפרד
        const _mem = _extractMemoryProposals(rawText);
        const _food = _extractFoodProposal(_mem.clean);
        const responseText = _food.clean;
        const proposals = _mem.proposals;

        // עדכון זיכרון — שומרים את הטקסט הנקי (בלי הבלוקים) בהיסטוריה
        const now = Date.now();
        const userMsg  = { role: 'user',  text, timestamp: now, workoutWeek: state.week || null, workoutType: state.type || null };
        const modelMsg = { role: 'model', text: responseText, timestamp: now + 1, workoutWeek: state.week || null, workoutType: state.type || null };

        aiChatHistory.push({ role: 'user', text });
        aiChatHistory.push({ role: 'model', text: responseText });

        StorageManager.appendAIMessage(userMsg);
        StorageManager.appendAIMessage(modelMsg);

        // הצגת תשובה
        typing.remove();
        container.appendChild(_createBubble('model', responseText));

        // אם המאמן הציע להוסיף לתיבה — פותחים מסך אישור
        if (proposals.length) openMemoryProposalSheet(proposals);
        // אם הציע ליצור מזון — פותחים את טופס המזון המותאם מלא-מראש (כלום לא נשמר עד אישור)
        if (_food.food && typeof fdOpenFoodFromProposal === 'function') fdOpenFoodFromProposal(_food.food);

        // רענון זיכרון המאמן ברקע — לא חוסם, רץ רק כשנצבר מספיק
        _maybeUpdateCoachMemory();

    } catch(e) {
        typing.remove();
        console.error('GymPro AI error:', e.message);
        let errMsg = `שגיאה בתקשורת עם AI. נסה שוב. (${e.message})`;
        if (e.message === 'API_KEY_MISSING')   errMsg = 'API Key חסר. הגדר ב-הגדרות ← AI Coach.';
        if (e.message === 'ALL_MODELS_FAILED') errMsg = `כל המודלים נכשלו. פרטי שגיאה: ${e._details || 'לא ידוע'}`;
        if (e.message.includes('400') || e.message.includes('401') || e.message.includes('403')) errMsg = 'API Key שגוי או חסר הרשאות. בדוק את המפתח בהגדרות.';
        if (e.message.includes('404')) errMsg = 'מודל AI לא נמצא. בדוק את שם המודל בהגדרות ← AI Coach.';
        if (e.message.includes('500') || e.message.includes('503')) errMsg = 'שרת Gemini לא זמין. נסה שוב בעוד כמה דקות.';
        const errBubble = document.createElement('div');
        errBubble.className = 'ai-error-msg';
        errBubble.textContent = errMsg;
        container.appendChild(errBubble);
    } finally {
        isAILoading = false;
        if (sendBtn) { sendBtn.disabled = false; sendBtn.style.opacity = '1'; }
        container.scrollTop = container.scrollHeight;
        haptic('light');
    }
}

/**
 * openAIPersonaSheet — פותח bottom sheet לעריכת פרופיל.
 */
function openAIPersonaSheet() {
    const textarea = document.getElementById('ai-persona-text');
    if (textarea) textarea.value = StorageManager.getAIPersona();
    _renderProfileReviewRow();
    document.getElementById('ai-persona-overlay').style.display = 'block';
    document.getElementById('ai-persona-sheet').classList.add('open');
    haptic('light');
}

function closeAIPersonaSheet() {
    document.getElementById('ai-persona-overlay').style.display = 'none';
    document.getElementById('ai-persona-sheet').classList.remove('open');
}

function saveAIPersona() {
    const textarea = document.getElementById('ai-persona-text');
    if (!textarea) return;
    StorageManager.saveAIPersona(textarea.value.trim());
    StorageManager.markProfileReviewed();   // שמירה = אישור שהפרופיל מעודכן (ג4)
    _refreshProfileReviewBadge();
    closeAIPersonaSheet();
    showAlert('הפרופיל נשמר!');
}

// ─── ג4: תזכורת בדיקת פרופיל ────────────────────────────────────────────────

// _refreshProfileReviewBadge — מציג/מסתיר את הנקודה על כפתור המאמן לפי isProfileReviewDue.
function _refreshProfileReviewBadge() {
    const dot = document.getElementById('ai-review-dot');
    if (!dot) return;
    dot.hidden = !StorageManager.isProfileReviewDue();
}

// _renderProfileReviewRow — שורת הסטטוס בתוך מסך הפרופיל ("אושר לפני X ימים…").
function _renderProfileReviewRow() {
    const row = document.getElementById('ai-persona-review');
    const txt = document.getElementById('ai-persona-review-text');
    if (!row || !txt) return;
    if (!StorageManager.isProfileReviewDue()) { row.hidden = true; return; }
    const days = StorageManager.daysSinceProfileReview();
    const phase = StorageManager.getProfileReview().phase;
    const LBL = { cut: 'Cut', maintenance: 'Maintenance', surplus: 'Surplus' };
    if (days == null) {
        txt.textContent = 'ודא שהפרופיל מעודכן ומכיל רק מידע קבוע.';
    } else {
        const phaseStr = phase ? ` (פאזה בעת האישור: ${LBL[phase] || phase})` : '';
        txt.textContent = `הפרופיל אושר לפני ${days} ימים${phaseStr}. ודא שהוא עדיין מעודכן.`;
    }
    row.hidden = false;
}

function confirmProfileReviewed() {
    StorageManager.markProfileReviewed();
    _refreshProfileReviewBadge();
    _renderProfileReviewRow();
    haptic('success');
    if (typeof showCloudToast === 'function') showCloudToast('הפרופיל אושר כמעודכן', true);
}

// ─── COACH PROMPTS EDITOR ──────────────────────────────────────────────────

function openCoachPromptsSheet() {
    const p = StorageManager.getCoachPrompts();
    const w = document.getElementById('coach-prompt-workout');
    const wk = document.getElementById('coach-prompt-week');
    const b = document.getElementById('coach-prompt-block');
    if (w) w.value = p.workout;
    if (wk) wk.value = p.week;
    if (b) b.value = p.block;
    document.getElementById('coach-paste-box').style.display = 'none';
    _renderCoachPromptStatus();
    document.getElementById('coach-prompts-overlay').style.display = 'block';
    document.getElementById('coach-prompts-sheet').classList.add('open');
}

function closeCoachPromptsSheet() {
    document.getElementById('coach-prompts-overlay').style.display = 'none';
    document.getElementById('coach-prompts-sheet').classList.remove('open');
}

// דוח שמירה אחד לכל המסלולים: כשל אחסון אינו "נשמרו"
function _commitCoachPrompts(patch, okMsg) {
    const defs = {};
    Object.keys(patch).forEach(id => { defs[id] = _coachPromptDefault(id); });
    const next = _coachPromptsMerge(StorageManager.getData(StorageManager.KEY_COACH_PROMPTS), patch, defs);
    if (!StorageManager.saveCoachPrompts(next)) {
        showAlert('הפרומפטים לא נשמרו — האחסון במכשיר מלא או חסום. שום דבר לא השתנה.');
        return false;
    }
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    COACH_SUMMARY_IDS.forEach(id => {
        const el = document.getElementById('coach-prompt-' + id);
        if (el && id in patch) el.value = StorageManager.getCoachPrompt(id);
    });
    _renderCoachPromptStatus();
    if (okMsg) showAlert(okMsg);
    return true;
}

function saveCoachPrompts() {
    const patch = {};
    COACH_SUMMARY_IDS.forEach(id => {
        const el = document.getElementById('coach-prompt-' + id);
        if (el) patch[id] = el.value;
    });
    if (_commitCoachPrompts(patch, 'הפרומפטים נשמרו!')) closeCoachPromptsSheet();
}

function resetCoachPrompts() {
    showConfirm('לשחזר את כל 9 הפרומפטים לברירת המחדל? הנוסחים שלך יימחקו.', () => {
        const patch = {};
        COACH_PROMPT_IDS.forEach(id => { patch[id] = ''; });
        _commitCoachPrompts(patch, 'הפרומפטים שוחזרו לברירת מחדל.');
    });
}

function resetCoachPromptOne(id) {
    const p = coachPromptBook().find(x => x.id === id);
    if (!p) return;
    showConfirm(`לשחזר את "${p.title}" לברירת המחדל? הנוסח שלך יימחק.`, () => _commitCoachPrompts({ [id]: '' }));
}

// שורת מצב לכל פרומפט. מוצג רק מה ששונה מברירת המחדל — השאר נספרים.
function _renderCoachPromptStatus() {
    const box = document.getElementById('coach-prompt-status');
    if (!box) return;
    const stored = StorageManager.getData(StorageManager.KEY_COACH_PROMPTS) || {};
    const rows = coachPromptBook().map(p => ({ p, st: _coachPromptStatus(p.id, stored, _coachPromptDefault(p.id)) })).filter(x => x.st.custom);
    box.innerHTML = rows.length
        ? rows.map(({ p, st }) => `<div class="cp-row"><div class="cp-main"><b>${escapeHtml(p.title)}</b><span class="${st.problem ? 'is-bad' : ''}">${escapeHtml(st.text)}</span></div><button class="bridge-btn bridge-btn--dim" onclick="resetCoachPromptOne('${p.id}')">שחזר</button></div>`).join('')
        : '<p class="sub-text">כל 9 הפרומפטים בנוסח ברירת המחדל.</p>';
}

function toggleCoachPaste() {
    const box = document.getElementById('coach-paste-box');
    const open = box.style.display === 'none';
    box.style.display = open ? 'block' : 'none';
    document.getElementById('coach-paste-input').value = '';
    previewCoachPaste();
    if (open) document.getElementById('coach-paste-input').focus();
}

function _coachPastePlanNow() {
    const text = document.getElementById('coach-paste-input').value;
    if (!text.trim()) return null;
    return _coachPastePlan(text, coachPromptBook().map(p => ({
        id: p.id, title: p.title, def: _coachPromptDefault(p.id), cur: _coachTpl(p.id)
    })));
}

function previewCoachPaste() {
    const out = document.getElementById('coach-paste-preview');
    const btn = document.getElementById('btn-coach-paste-save');
    const plan = _coachPastePlanNow();
    const n = plan ? plan.filter(x => x.state === 'change').length : 0;
    btn.style.display = n ? 'block' : 'none';
    btn.innerText = n === 1 ? 'שמור פרומפט אחד' : `שמור ${n} פרומפטים`;
    if (!plan) { out.innerHTML = ''; return; }
    if (!plan.length) { out.innerHTML = '<p class="sub-text">לא נמצאו פרומפטים בטקסט. הדבק טקסט שהועתק מכאן, כולל שורות הכותרת.</p>'; return; }
    const label = { change: 'ישתנה', same: 'זהה', blocked: 'נחסם' };
    out.innerHTML = plan.map(x => `<div class="cp-row"><div class="cp-main"><b>${escapeHtml(x.title)}</b><span class="${x.state === 'blocked' ? 'is-bad' : ''}">${label[x.state]}${x.why ? ' · ' + escapeHtml(x.why) : ''}</span></div></div>`).join('');
}

function saveCoachPaste() {
    const plan = _coachPastePlanNow() || [];
    const patch = {};
    plan.filter(x => x.state === 'change').forEach(x => { patch[x.id] = x.text; });
    const n = Object.keys(patch).length, blocked = plan.filter(x => x.state === 'blocked').length;
    if (!n) return;
    if (_commitCoachPrompts(patch, `${n === 1 ? 'נשמר פרומפט אחד' : `נשמרו ${n} פרומפטים`}.${blocked ? ` ${blocked === 1 ? 'אחד נחסם ולא השתנה' : `${blocked} נחסמו ולא השתנו`}.` : ''}`)) toggleCoachPaste();
}

// ═════════════════════════════════════════════════════════════════════════════
// תיבת זיכרון וניסיון (v17.86)
// ═════════════════════════════════════════════════════════════════════════════

const _MB_CAT_HE = {
    biomechanics: 'ביומכניקה',
    nutrition:    'תזונה',
    preference:   'העדפה',
    protocol:     'פרוטוקול',
    other:        'אחר'
};

// _extractMemoryProposals — מחלץ בלוקי <propose-memory> מתשובת המודל.
// מחזיר { clean, proposals }: clean הוא הטקסט בלי הבלוקים; proposals רשימת { category, text }.
// חסין ל-whitespace ולציטוטים חסרים.
function _extractMemoryProposals(text) {
    if (!text) return { clean: '', proposals: [] };
    const proposals = [];
    const re = /<propose-memory\s+category\s*=\s*["']?([a-z_]+)["']?\s*>([\s\S]*?)<\/propose-memory>/gi;
    const clean = text.replace(re, (_, cat, body) => {
        const c = String(cat || '').toLowerCase().trim();
        const category = StorageManager.MEMORY_BOX_CATEGORIES.includes(c) ? c : 'other';
        const body_trimmed = String(body || '').trim();
        if (body_trimmed) proposals.push({ category, text: body_trimmed.slice(0, 500) });
        return '';
    }).replace(/\n{3,}/g, '\n\n').trim();
    return { clean, proposals };
}

// _extractFoodProposal — מחלץ בלוק <propose-food> מתשובת המודל, באותה תבנית בדיוק
// כמו <propose-memory>: הבלוק מוסר מהתצוגה, והדאטה חוזרת מובנית. עדיף על פרסור
// הפרוזה — שם המוצר, היחידה, גודל המנה והסיבים אובדים ברגקס על משפטים.
// מחזיר { clean, food } — food הוא null כשלא נפלט בלוק.
function _extractFoodProposal(text) {
    if (!text) return { clean: '', food: null };
    let food = null;
    // התוחם נלכד ונדרש להיסגר בעצמו — שמות מזון בעברית מכילים גרש (קוטג', צ'יפס),
    // ותבנית ["']([^"']*)["'] הייתה נחתכת עליו באמצע השם.
    const attr = (raw, k) => {
        const m = raw.match(new RegExp(k + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i'));
        return m ? m[2].trim() : '';
    };
    // מספר אופציונלי: ריק/לא-מספרי → undefined (כמו _fdRn). אפס נשאר אפס לגיטימי.
    const num = v => { if (v === '' || v == null) return undefined; const n = Number(v); return isFinite(n) ? n : undefined; };
    const re = /<propose-food\b([^>]*?)\/?>(?:\s*<\/propose-food>)?/i;
    const clean = text.replace(re, (whole, raw) => {
        const name = attr(raw, 'name');
        const kcal = num(attr(raw, 'kcal'));
        if (!name || kcal == null) return '';   // בלוק פגום — מוסר מהתצוגה, לא נפתח טופס
        const u = String(attr(raw, 'unit') || 'g').toLowerCase();
        food = {
            name: name.slice(0, 80),
            unit: (u === 'ml' || u === 'unit') ? u : 'g',
            kcal,
            p: num(attr(raw, 'protein')),
            c: num(attr(raw, 'carbs')),
            f: num(attr(raw, 'fat')),
            fb: num(attr(raw, 'fiber')),
            serving: num(attr(raw, 'serving'))
        };
        return '';
    }).replace(/\n{3,}/g, '\n\n').trim();
    return { clean, food };
}

// ─── מסך אישור הצעות מהמאמן ─────────────────────────────────────────────────

// _filterNewProposals — מסנן הצעות שכבר קיימות בתיבה (או שכפולים בתוך אותה תשובה).
// הבאג: המאמן stateless ומציע שוב כללים שכבר אושרו — המשתמש קיבל מסך אישור מיותר.
// הסינון כאן הוא ההגנה האמיתית; ההוראה בפרומפט רק מקטינה את התדירות.
function _filterNewProposals(proposals) {
    const box = StorageManager.getMemoryBox();
    const accepted = [];
    return proposals.filter(p => {
        if (!p || !p.text) return false;
        if (StorageManager.findDuplicateMemoryEntry(p.text, box.concat(accepted))) return false;
        accepted.push({ text: p.text });
        return true;
    });
}

function openMemoryProposalSheet(proposals) {
    if (!Array.isArray(proposals) || !proposals.length) return;
    const fresh = _filterNewProposals(proposals);
    if (!fresh.length) return;   // הכול כבר בתיבה — לא מטרידים את המתאמן
    _mbPendingProposals = fresh.slice();
    _renderMemoryProposalSheet();
    document.getElementById('memory-proposal-overlay').style.display = 'block';
    document.getElementById('memory-proposal-sheet').classList.add('open');
    haptic('light');
}

function closeMemoryProposalSheet() {
    document.getElementById('memory-proposal-overlay').style.display = 'none';
    document.getElementById('memory-proposal-sheet').classList.remove('open');
    _mbPendingProposals = [];
}

let _mbPendingProposals = [];

function _renderMemoryProposalSheet() {
    const list = document.getElementById('mb-proposal-list');
    if (!list) return;
    if (!_mbPendingProposals.length) {
        list.innerHTML = '<p class="sub-text">אין עוד הצעות. אפשר לסגור.</p>';
        return;
    }
    const cats = StorageManager.MEMORY_BOX_CATEGORIES;
    list.innerHTML = _mbPendingProposals.map((p, i) => `
        <div class="mb-proposal-card" data-idx="${i}">
            <select class="minimal-input mb-cat-select" data-idx="${i}">
                ${cats.map(c => `<option value="${c}"${c===p.category?' selected':''}>${_MB_CAT_HE[c]}</option>`).join('')}
            </select>
            <textarea class="ai-persona-textarea mb-text-input" data-idx="${i}" rows="3">${_escapeHtml(p.text)}</textarea>
            <div class="mb-proposal-actions">
                <button class="bridge-btn bridge-btn--save" onclick="approveMemoryProposal(${i})">שמור</button>
                <button class="bridge-btn bridge-btn--dim"  onclick="rejectMemoryProposal(${i})">דחה</button>
            </div>
        </div>
    `).join('');
}

function _escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function approveMemoryProposal(idx) {
    const p = _mbPendingProposals[idx];
    if (!p) return;
    const catEl  = document.querySelector(`.mb-cat-select[data-idx="${idx}"]`);
    const textEl = document.querySelector(`.mb-text-input[data-idx="${idx}"]`);
    const category = catEl ? catEl.value : p.category;
    const text     = textEl ? textEl.value.trim() : p.text;
    if (!text) { showAlert('הטקסט ריק — אי אפשר לשמור.'); return; }
    const res = StorageManager.addMemoryBoxEntry(text, category, 'ai_proposed');
    if (!res.ok) {
        if (res.reason === 'full') {
            showAlert('התיבה מלאה (30 רשומות / 3,000 תווים). ערוך את התיבה ומחק ישנות.');
            return;
        }
        if (res.reason === 'duplicate') {
            // כלל זהה כבר בתיבה — מסירים את ההצעה במקום להשאיר אותה תקועה
            showAlert('הכלל הזה כבר קיים בתיבה.');
            _mbPendingProposals.splice(idx, 1);
            if (!_mbPendingProposals.length) closeMemoryProposalSheet();
            else _renderMemoryProposalSheet();
            return;
        }
        showAlert('שמירה נכשלה.');
        return;
    }
    _mbPendingProposals.splice(idx, 1);
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    haptic('success');
    if (!_mbPendingProposals.length) {
        closeMemoryProposalSheet();
        showAlert('נשמר לתיבת הזיכרון.');
    } else {
        _renderMemoryProposalSheet();
    }
}

function rejectMemoryProposal(idx) {
    _mbPendingProposals.splice(idx, 1);
    haptic('light');
    if (!_mbPendingProposals.length) closeMemoryProposalSheet();
    else _renderMemoryProposalSheet();
}

function approveAllMemoryProposals() {
    // עובר מהסוף להתחלה כי approveMemoryProposal משנה splice
    for (let i = _mbPendingProposals.length - 1; i >= 0; i--) approveMemoryProposal(i);
}

function rejectAllMemoryProposals() { closeMemoryProposalSheet(); haptic('light'); }

// ─── מסך תיבת הזיכרון (צפייה, עריכה, הוספה ידנית) ───────────────────────────

// ─── זיכרון השיחות: עריכה ואיפוס ───────────────────────────────────────────
function openCoachMemorySheet() {
    const mem = StorageManager.getCoachMemory(), err = StorageManager.getCoachMemoryError();
    const pending = _coachMemoryPending(mem).length;
    document.getElementById('coach-memory-text').value = mem.text || '';
    const rows = [
        ['עדכון אחרון', mem.updatedAt ? StorageManager._fmtWhen(mem.updatedAt) + (mem.updatedAt === mem.editedAt ? ' (ידני)' : '') : 'עדיין לא היה'],
        ['הודעות שמורות', StorageManager.getAIHistory().length],
        ['ממתינות לעדכון', pending],
        ['שגיאה אחרונה', err ? `${StorageManager._fmtWhen(err.at)}: ${err.msg}` : 'אין']
    ];
    document.getElementById('coach-memory-status').innerHTML = rows.map(([k, v]) =>
        `<div class="cm-row"><span>${k}</span><b dir="auto">${escapeHtml(String(v))}</b></div>`).join('');
    const note = document.getElementById('coach-memory-note');
    note.textContent = `שמירת שינוי או איפוס ידלגו על ${pending} ההודעות הממתינות: הן לא ייכנסו לזיכרון.`;
    note.style.display = pending ? '' : 'none';
    document.getElementById('coach-memory-overlay').style.display = 'block';
    document.getElementById('coach-memory-sheet').classList.add('open');
    haptic('light');
}

function closeCoachMemorySheet() {
    document.getElementById('coach-memory-overlay').style.display = 'none';
    document.getElementById('coach-memory-sheet').classList.remove('open');
}

function _applyCoachMemoryEdit(text, doneMsg) {
    if (!StorageManager.setCoachMemoryByUser(text)) {
        showAlert('הזיכרון לא נשמר. הסיבה: ' + StorageManager.writeFailReason());
        return;
    }
    if (FirebaseManager.isConfigured()) {
        FirebaseManager.saveAIHistoryToCloud().then(ok => notifyCloudSaveFailure(ok, 'ai', 'גיבוי זיכרון המאמן')).catch(() => {});
    }
    closeCoachMemorySheet();
    showAlert(doneMsg);
}

function saveCoachMemoryEdit() {
    const text = document.getElementById('coach-memory-text').value.trim();
    // בלי שינוי אין עריכה: הזזת הסמן הייתה מדלגת סתם על ההודעות הממתינות
    if (text === (StorageManager.getCoachMemory().text || '').trim()) { closeCoachMemorySheet(); return; }
    _applyCoachMemoryEdit(text, 'הזיכרון נשמר.');
}

function resetCoachMemory() {
    showConfirm('לאפס את זיכרון השיחות? המאמן ימשיך מזיכרון ריק, ורק שיחות חדשות ייכנסו אליו. השיחות עצמן ותיבת הזיכרון לא נמחקות.',
        () => _applyCoachMemoryEdit('', 'הזיכרון אופס.'));
}

function openMemoryBoxSheet() {
    _renderMemoryBoxSheet();
    document.getElementById('memory-box-overlay').style.display = 'block';
    document.getElementById('memory-box-sheet').classList.add('open');
    haptic('light');
}

function closeMemoryBoxSheet() {
    document.getElementById('memory-box-overlay').style.display = 'none';
    document.getElementById('memory-box-sheet').classList.remove('open');
}

function _renderMemoryBoxSheet() {
    const list = document.getElementById('mb-list');
    const meter = document.getElementById('mb-meter');
    if (!list) return;
    const box = StorageManager.getMemoryBox();
    const chars = box.reduce((s, e) => s + (e.text ? e.text.length : 0), 0);
    if (meter) {
        meter.textContent = `${box.length}/${StorageManager.MEMORY_BOX_MAX_ENTRIES} רשומות · ${chars}/${StorageManager.MEMORY_BOX_MAX_CHARS} תווים`;
    }
    if (!box.length) {
        list.innerHTML = '<p class="sub-text" style="text-align:center;padding:24px 0;">התיבה ריקה. כשהמאמן ייתקל בתיקון עובדתי חשוב, הוא יציע להוסיף. אפשר גם להוסיף כלל ידני למטה.</p>';
        return;
    }
    const cats = StorageManager.MEMORY_BOX_CATEGORIES;
    list.innerHTML = box.slice().reverse().map(e => `
        <div class="mb-entry-card" data-id="${e.id}">
            <div class="mb-entry-head">
                <select class="minimal-input mb-entry-cat" data-id="${e.id}">
                    ${cats.map(c => `<option value="${c}"${c===e.category?' selected':''}>${_MB_CAT_HE[c]}</option>`).join('')}
                </select>
                <span class="mb-entry-src">${e.source === 'ai_proposed' ? 'הציע המאמן' : 'הוזן ידני'}</span>
            </div>
            <textarea class="ai-persona-textarea mb-entry-text" data-id="${e.id}" rows="2">${_escapeHtml(e.text)}</textarea>
            <div class="mb-entry-actions">
                <button class="bridge-btn bridge-btn--save"   onclick="saveMemoryBoxEntry('${e.id}')">שמור שינוי</button>
                <button class="bridge-btn bridge-btn--danger" onclick="deleteMemoryBoxEntry('${e.id}')">מחק</button>
            </div>
        </div>
    `).join('');
}

function saveMemoryBoxEntry(id) {
    const catEl  = document.querySelector(`.mb-entry-cat[data-id="${id}"]`);
    const textEl = document.querySelector(`.mb-entry-text[data-id="${id}"]`);
    if (!catEl || !textEl) return;
    const text = textEl.value.trim();
    if (!text) { showAlert('הטקסט ריק. למחיקה — לחץ "מחק".'); return; }
    StorageManager.updateMemoryBoxEntry(id, { text, category: catEl.value });
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    haptic('success');
    showAlert('נשמר.');
    _renderMemoryBoxSheet();
}

function deleteMemoryBoxEntry(id) {
    showConfirm('למחוק את הכלל הזה מהתיבה?', () => {
        StorageManager.removeMemoryBoxEntry(id);
        if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
        haptic('success');
        _renderMemoryBoxSheet();
    });
}

function addManualMemoryBoxEntry() {
    const catEl  = document.getElementById('mb-add-cat');
    const textEl = document.getElementById('mb-add-text');
    if (!catEl || !textEl) return;
    const text = textEl.value.trim();
    if (!text) { showAlert('כתוב את הכלל.'); return; }
    const res = StorageManager.addMemoryBoxEntry(text, catEl.value, 'user_added');
    if (!res.ok) {
        if (res.reason === 'full')       showAlert('התיבה מלאה — מחק כללים ישנים לפני הוספה.');
        else if (res.reason === 'duplicate') showAlert('כלל זהה כבר קיים בתיבה:\n' + res.existing.text);
        else                             showAlert('הוספה נכשלה.');
        return;
    }
    textEl.value = '';
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    haptic('success');
    _renderMemoryBoxSheet();
}

// _copyText — העתקה ללוח עם fallback ל-execCommand (Safari ישן / הקשר לא מאובטח).
// מחזיר true אם ההעתקה יצאה לדרך.
function _copyText(text, okMsg) {
    const t = String(text || '');
    if (!t.trim()) { showAlert('אין מה להעתיק.'); return false; }
    const done = () => { haptic('success'); if (okMsg) showAlert(okMsg); };
    if (navigator.clipboard && window.isSecureContext !== false) {
        navigator.clipboard.writeText(t).then(done).catch(() => _copyTextFallback(t, done));
    } else {
        _copyTextFallback(t, done);
    }
    return true;
}

function _copyTextFallback(text, done) {
    try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        el.setSelectionRange(0, text.length);   // iOS
        document.execCommand('copy');
        document.body.removeChild(el);
        done();
    } catch (e) {
        showAlert('ההעתקה נכשלה.');
    }
}

// ════════ ספר הפרומפטים של המאמן (v19.12.0) ════════
// כל פרומפט שהאפליקציה שולחת למודל בשם "מאמן ה-AI", במקום אחד, עם כותרת לפי סוג.
// הרישום נשען על אותם קבועים שהקוד החי משתמש בהם (COACH_*_TPL, COACH_PROMPT_DEFAULTS)
// — ולכן מה שמועתק הוא בדיוק מה שנשלח, ולא עותק שמתיישן.
//
// tpl()  — התבנית כפי שכתובה, עם ה-placeholders.
// live() — הפרומפט המוגמר עם הנתונים האמיתיים ברגע ההעתקה.
//          חלק מהפרומפטים נשלחים רק בתוך זרימה (הערת תיקון, שיחת צ'אט, תרגיל
//          בקיבעון) — שם live() זורק, וההעתקה רושמת את הסיבה במקום להיכשל.
// _coachPromptDraft — הנוסח שעל המסך כרגע (העורך הפתוח), גם אם טרם נשמר.
// מחזיר null כשהעורך סגור/ריק או כשאין הבדל מהשמור.
function _coachPromptDraft(scope) {
    const el = document.getElementById('coach-prompt-' + scope);
    const val = el ? String(el.value || '').trim() : '';
    if (!val || val === String(StorageManager.getCoachPrompt(scope) || '').trim()) return null;
    return val;
}

function coachPromptBook() {
    const sm = StorageManager;
    const noCtx = msg => { const e = new Error(msg); e._ctx = true; throw e; };

    return [
        {
            id: 'chat',
            title: 'צ\'אט המאמן — System Instruction',
            when: 'נשלח בכל הודעה בצ\'אט עם המאמן.',
            source: 'workout-core.js → COACH_CHAT_INSTRUCTIONS + buildSystemPrompt()',
            tpl: () => _coachTpl('chat'),
            live: () => buildSystemPrompt()
        },
        {
            id: 'reliability',
            title: 'כללי אמינות (בלוק {reliability})',
            when: 'מוזרק לתוך שלושת פרומפטי הסיכום שלמטה. אינו נשלח לבדו.',
            source: 'storage.js → COACH_RELIABILITY_BLOCK',
            same: true,   // אין מה למלא — הבלוק סטטי
            tpl: () => _coachTpl('reliability'),
            live: () => _coachTpl('reliability')
        },
        {
            id: 'workout',
            title: 'סיכום אימון',
            when: 'בסיום כל אימון שאינו סוף שבוע/בלוק.',
            source: 'storage.js → COACH_PROMPT_DEFAULTS.workout (ניתן לעריכה במסך)',
            draft: () => _coachPromptDraft('workout'),
            tpl: () => _coachPromptDraft('workout') || sm.getCoachPrompt('workout'),
            live: () => state.archivedTimestamp ? _buildCoachSummaryPrompt('workout', _coachPromptDraft('workout')) : noCtx('אין אימון מסוכם פתוח — סיים אימון והעתק שוב.')
        },
        {
            id: 'week',
            title: 'סיכום שבועי',
            when: 'בסיום האימון האחרון של השבוע.',
            source: 'storage.js → COACH_PROMPT_DEFAULTS.week (ניתן לעריכה במסך)',
            draft: () => _coachPromptDraft('week'),
            tpl: () => _coachPromptDraft('week') || sm.getCoachPrompt('week'),
            live: () => state.archivedTimestamp ? _buildCoachSummaryPrompt('week', _coachPromptDraft('week')) : noCtx('אין אימון מסוכם פתוח — סיים אימון והעתק שוב.')
        },
        {
            id: 'block',
            title: 'סיכום בלוק (מזוסייקל)',
            when: 'בסיום האימון האחרון של שבוע 3.',
            source: 'storage.js → COACH_PROMPT_DEFAULTS.block (ניתן לעריכה במסך)',
            draft: () => _coachPromptDraft('block'),
            tpl: () => _coachPromptDraft('block') || sm.getCoachPrompt('block'),
            live: () => state.archivedTimestamp ? _buildCoachSummaryPrompt('block', _coachPromptDraft('block')) : noCtx('אין אימון מסוכם פתוח — סיים אימון והעתק שוב.')
        },
        {
            id: 'refine',
            title: 'תיקון סיכום לפי הערת המתאמן (Refine)',
            when: 'כשאתה כותב הערה על סיכום שהמאמן כתב, והוא מנסח אותו מחדש.',
            source: 'workout-core.js → COACH_REFINE_TPL',
            tpl: () => _coachTpl('refine'),
            live: () => noCtx('נבנה רק מול סיכום קיים והערה שנכתבת באותו רגע — אין לו צורה מוגמרת מחוץ לזרימה.')
        },
        {
            id: 'setRec',
            title: 'המלצת הסט הבא',
            when: 'בלחיצה על "המאמן חושב על הסט הבא" בתוך אימון.',
            source: 'workout-core.js → COACH_SET_REC_TPL',
            tpl: () => _coachTpl('setRec'),
            live: () => state.currentExName ? _buildRecommendationPrompt(state.currentExName) : noCtx('נבנה סביב התרגיל הפעיל — פתח אימון והעתק שוב.')
        },
        {
            id: 'memory',
            title: 'עדכון זיכרון המאמן',
            when: 'ברקע אחרי תשובה בצ\'אט, כשממתינות 20 הודעות ומעלה — מתמצת אותן לזיכרון מתמשך.',
            source: 'workout-core.js → COACH_MEMORY_TPL',
            tpl: () => _coachTpl('memory'),
            live: () => {
                // אותה מנה בדיוק שתישלח בעדכון הבא
                const batch = _coachMemoryBatch(sm.getCoachMemory());
                return batch ? batch.prompt : noCtx('אין הודעות חדשות שממתינות לעדכון הזיכרון.');
            }
        },
        {
            id: 'plateau',
            title: 'המלצת פריצת קיבעון (Plateau)',
            when: 'בלחיצה על "שאל את המאמן" בכרטיס קיבעון במסך האנליטיקה.',
            source: 'archive-logic.js → COACH_PLATEAU_TPL',
            tpl: () => _coachTpl('plateau'),
            live: () => noCtx('נבנה סביב תרגיל שזוהה בו קיבעון — פתח את כרטיס הקיבעון והעתק שוב.')
        }
    ];
}

// copyAllCoachPrompts — מעתיק את כל פרומפטי המאמן: כותרת לכל אחד, התבנית,
// ואחריה הפרומפט המוגמר עם הנתונים שלך. פרומפט שאין לו הקשר כרגע רושם את הסיבה.
function copyAllCoachPrompts(tplOnly) {
    let book;
    try { book = coachPromptBook(); }
    catch (e) { showAlert('בניית רשימת הפרומפטים נכשלה: ' + (e && e.message || e)); return; }

    const RULE = '═'.repeat(56);
    const out = [
        '=== פרומפטי מאמן ה-AI — GYMPRO ELITE ===',
        `${book.length} פרומפטים · v${window._gymproVersion || '?'} · ${new Date().toLocaleDateString('he-IL')}`,
        '',
        ...(tplOnly ? ['תבניות בלבד, בלי נתונים אישיים.'] : [
        'לכל פרומפט: התבנית כפי שכתובה בקוד/בעורך, ואחריה הפרומפט המוגמר עם הנתונים',
        'שלך ברגע ההעתקה. פרומפט שנבנה רק בתוך זרימה מסוימת מופיע כתבנית בלבד.']),
        'להחזרה לאפליקציה אחרי עריכה: "הדבק את כולם". נקרא רק מה שבין',
        `"${COACH_TPL_OPEN}" ל-"${COACH_TPL_CLOSE}" — אל תשנה את השורות האלה ואת שורות הכותרת.`,
        '',
        '── מנגנון הזנב (חשוב לאבחון) ──',
        'בשלושת פרומפטי הסיכום, מקטע שה-placeholder שלו **חסר מהתבנית** מצורף',
        'אוטומטית בסופה. זה חל על: {recovery} · {memoryBox} · {persona} · {exerciseHistory},',
        'ובסיכום שבוע בלבד גם על {parallelMainLifts}.',
        'כך מקטע חדש מגיע גם לתבנית שנשמרה לפניו. המשמעות לאבחון: מקטע שמופיע',
        'בפרומפט המוגמר ואינו בתבנית — אינו באג, הוא הזנב. שאר המקטעים ההיסטוריים',
        '({weekWorkouts}, {parallelWorkout}, {blockWorkouts}) **אינם** מצורפים כך:',
        'היעדרם מתבנית הוא החלטה לפי הסקופ שלה.'
    ];
    let liveCount = 0;

    book.forEach((p, i) => {
        out.push('', RULE, `${i + 1}. ${p.title}`, RULE, `מתי: ${p.when}`, `מקור: ${p.source}`);
        // הנוסח שעל המסך גובר על השמור — ומסומן, כדי שלא ייראה כמו הגרסה השמורה
        let draft = false;
        try { draft = !!(p.draft && p.draft()); } catch (e) {}
        if (draft) out.push('שים לב: הנוסח למטה הוא מה שבעורך כרגע — עריכה שטרם נשמרה.');

        let tpl = '';
        try { tpl = String(p.tpl() || '').trim(); }
        catch (e) { tpl = '(קריאת התבנית נכשלה: ' + (e && e.message || e) + ')'; }
        out.push('', COACH_TPL_OPEN, tpl, COACH_TPL_CLOSE);
        if (tplOnly) return;

        if (p.same) { out.push('', '(פרומפט סטטי — אין placeholders, הצורה המוגמרת זהה לתבנית.)'); liveCount++; return; }

        let live;
        try { live = String(p.live() || '').trim(); liveCount++; }
        catch (e) { live = '(לא ניתן להרכיב כרגע — ' + (e && e.message || e) + ')'; }
        out.push('', COACH_LIVE_OPEN, live);
    });

    const text = out.join('\n');
    _copyText(text, `הועתקו ${book.length} ${tplOnly ? 'תבניות, בלי נתונים אישיים' : `פרומפטים (${liveCount} מהם עם נתונים מלאים)`} · ${Math.round(text.length / 1024)}KB.`);
}

// copyMemoryBoxText — מעתיק את כל תיבת הזיכרון כטקסט קריא (לגיבוי ידני / הדבקה במודל אחר).
function copyMemoryBoxText() {
    const box = StorageManager.getMemoryBox();
    if (!box.length) { showAlert('התיבה ריקה.'); return; }
    const lines = box.map((e, i) =>
        `${i + 1}. [${_MB_CAT_HE[e.category] || e.category}] ${String(e.text || '').trim()}`);
    const text = `=== תיבת זיכרון וניסיון — GYMPRO ELITE ===\n` +
                 `${box.length} כללים · ${new Date().toLocaleDateString('he-IL')}\n\n` +
                 lines.join('\n');
    _copyText(text, `הועתקו ${box.length} כללים.`);
}

// copyAIPersonaText — מעתיק את פרומפט המאמן (הפרופיל) כפי שהוא כרגע בעורך,
// כולל שינויים שטרם נשמרו — מה שרואים הוא מה שמועתק.
function copyAIPersonaText() {
    const textarea = document.getElementById('ai-persona-text');
    const text = textarea ? textarea.value : StorageManager.getAIPersona();
    if (!text || !text.trim()) { showAlert('הפרופיל ריק — אין מה להעתיק.'); return; }
    _copyText(text.trim(), 'הפרופיל הועתק!');
}

/**
 * toggleAICopyMenu — פותח/סוגר תפריט העתקה.
 */
function toggleAICopyMenu() {
    const menu = document.getElementById('ai-copy-menu');
    if (!menu) return;
    menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    haptic('light');
}

/**
 * copyAIHistory — מעתיק היסטוריית שיחה לפי mode ו-range.
 * mode: 'chat' | 'full'
 * range: 'week' | 'current_block' | 'two_blocks' | 'all'
 */
function copyAIHistory(mode, range) {
    const menu = document.getElementById('ai-copy-menu');
    if (menu) menu.style.display = 'none';

    let history = StorageManager.getAIHistory();
    if (!history.length) { showAlert('אין היסטוריית שיחות להעתקה.'); return; }

    // סינון לפי cutoff — הודעות שנוקו מהתצוגה לא יועתקו
    const cutoff = StorageManager.getAIDisplayCutoff();
    if (cutoff > 0) history = history.filter(m => (m.timestamp || 0) > cutoff);

    // סינון לפי טווח
    if (range && range !== 'all') {
        const now = Date.now();
        if (range === 'week') {
            const weekMs = 7 * 24 * 60 * 60 * 1000;
            history = history.filter(m => m.timestamp && (now - m.timestamp) <= weekMs);
        } else if (range === 'current_block') {
            const archive = StorageManager.getArchive();
            const currentStart = archive.findIndex(a => a.week === 1);
            if (currentStart !== -1) {
                const blockStartTs = archive[currentStart].timestamp;
                history = history.filter(m => m.timestamp && m.timestamp >= blockStartTs);
            }
        } else if (range === 'two_blocks') {
            const archive = StorageManager.getArchive();
            const currentStart = archive.findIndex(a => a.week === 1);
            const prevStart = currentStart !== -1
                ? archive.findIndex((a, i) => i > currentStart && a.week === 1)
                : -1;
            const refIdx = prevStart !== -1 ? prevStart : currentStart;
            if (refIdx !== -1) {
                const blockStartTs = archive[refIdx].timestamp;
                history = history.filter(m => m.timestamp && m.timestamp >= blockStartTs);
            }
        }
    }

    if (!history.length) { showAlert('אין הודעות בטווח שנבחר.'); return; }

    const dateStr = new Date().toLocaleDateString('he-IL');
    let text = '';

    if (mode === 'full') {
        text += `=== GYMPRO AI Coach — הקשר מלא ===\nתאריך: ${dateStr}\n\n`;
        text += buildSystemPrompt();
        text += `\n\n=== היסטוריית שיחה ===\n`;
    } else {
        text += `=== AI Coach — שיחה ===\nתאריך: ${dateStr}\n\n`;
    }

    history.forEach(m => {
        const label = m.role === 'user' ? '[אתה]' : '[AI Coach]';
        text += `${label} ${m.text}\n\n`;
    });

    if (mode === 'full') text += `\n=== סוף הקשר ===\nהדבק הודעה זו בתחילת שיחה חדשה עם Claude / ChatGPT / Gemini להמשכיות מלאה.`;

    if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => {
            haptic('success');
            showAlert(mode === 'full' ? 'הקשר מלא הועתק!' : 'השיחה הועתקה!');
        });
    } else {
        const el = document.createElement('textarea');
        el.value = text;
        document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el);
        showAlert(mode === 'full' ? 'הקשר מלא הועתק!' : 'השיחה הועתקה!');
    }
}

/**
 * saveAISettings — שומר הגדרות AI מתוך ui-settings.
 */
function saveAISettings() {
    const keyInput    = document.getElementById('ai-api-key-input');
    const modelsInput = document.getElementById('ai-models-input');
    if (!keyInput || !modelsInput) return;
    StorageManager.saveAIConfig(keyInput.value.trim(), modelsInput.value);
    try { localStorage.removeItem(GEMINI_REST_KEY); } catch (e) {}   // מפתח או רשימה חדשים — מתחילים מהמודל הראשון
    updateAIStatus();
    showAlert('הגדרות AI נשמרו!');
}

// ─── תשתית משותפת לגשרים (v17.79) ────────────────────────────────────────────
// באג שתוקן — מחיקת URL/token של כל הגשרים: כל מתג גשר קרא ל-save*BridgeSettings,
// ששולח לאחסון את ערכי שדות הקלט. ב-DOM טרי (למשל אחרי שהורדת קובץ ניווטה את
// ה-PWA החוצה וחזרה) השדות ריקים, ומחרוזת ריקה עברה את ההגנה `!== undefined`
// שב-StorageManager ומחקה את הסוד. קונפיג Firebase שרד כי הוא נשמר ממודל נפרד —
// וזו הייתה החתימה שזיהתה את התקלה. שלוש שכבות הגנה בלתי-תלויות:
//   1. toggleBridge — מתג כותב **רק** את דגל ההפעלה, לעולם לא נוגע בסודות.
//   2. _bridgeConfirmClear — ריקון שדה דורש אישור מפורש (מחיקה מכוונת נשמרה).
//   3. _bridgeFill — אכלוס שדות ללא תנאי (למעט שדה בפוקוס) — אין מצב ריק סמוי.

// אכלוס שדה מהאחסון. שדה בפוקוס לא נדרס — כדי לא למחוק הקלדה באמצע.
function _bridgeFill(inputId, value) {
    const el = document.getElementById(inputId);
    if (el && document.activeElement !== el) el.value = value || '';
}

// שער בפני מחיקה מקרית: שדה שרוקן בעוד שבאחסון יש ערך — דורש אישור.
// pairs: [{ name, value, stored }]. ללא ריקון — ממשיך מיד, בלי הטרדה.
// ביטול = הערך באחסון לא נגע, ולכן חובה גם **להחזיר את התצוגה** — אחרת השדה
// נשאר ריק על המסך והמשתמש חושב שהערך אבד (הוא לא).
function _bridgeConfirmClear(label, pairs, proceed, restore) {
    const clearing = pairs.filter(p => !p.value && p.stored).map(p => p.name);
    if (!clearing.length) { proceed(); return; }
    showConfirm(`לרוקן ${clearing.join(' ו')} של ${label}? הערך השמור יימחק.`, proceed,
        () => { if (typeof restore === 'function') restore(); });
}

// שליחה ידנית של קובץ החיבורים — בניית המטען + fetch לוקחות שנייה ויותר.
// נעילה + השבתת הכפתור דרך runBusy (onclick ב-index.html).
function sendConnectionsNow() {
    if (typeof showCloudToast === 'function') showCloudToast('שולח חיבורים לאימייל…', true, 'pending');
    return StorageManager.maybeBackupConnections(true);
}

// _afterConnectionChange — כל שינוי במפתחות החיבור מפעיל גיבוי חיבורים לאימייל.
// המפתחות אינם בענן, ולכן זה הגיבוי היחיד שנוצר ברגע השינוי (המייל השבועי
// עלול לאחר בעד 7 ימים). ‏maybeBackupConnections שקטה ואידמפוטנטית —
// אם שום דבר לא השתנה בפועל, היא לא שולחת.
function _afterConnectionChange() {
    try { StorageManager.maybeBackupConnections(); } catch (e) {}
}

// ─── תשתית הגשרים: טבלה אחת + שלוש פונקציות (v17.85) ────────────────────────
// עד כאן היו שש שלישיות כמעט זהות (save/update/toggle × 6 ≈ 224 שורות). הכפילות
// הזו עלתה ביוקר: כל תיקון בגשרים נגע בשש נקודות, ופספוס אחת מהן משאיר גשר אחד
// עם הבאג — בדיוק הדפוס שייצר את באג מחיקת המפתחות. עכשיו: הבדלים בטבלה, לוגיקה
// במקום אחד. גשר שביעי = ערך בטבלה.
//
// מה נשאר פר-גשר: התוויות, קריאות ה-StorageManager, ותוספות אופציונליות —
//   statusExtra() → טקסט נוסף בשורת הסטטוס (למשל "נשלח לאחרונה")
//   syncExtraUI() → סנכרון פקדים נוספים (תת-מתג משיכת התזונה ב-Health)
//   extraSave()   → שמירת שדות נוספים
//   apply(on)     → תופעת לוואי בהפעלה/כיבוי (העלאת תמונות, האזנת שעון, משיכה)
const BRIDGES = {
    mfp: {
        savedMsg: 'הגדרות גשר התזונה נשמרו!', label: 'גשר התזונה',
        get: () => StorageManager.getMfpBridge(),
        save: (on, u, t) => StorageManager.saveMfpBridge(on, u, t)
    },
    backup: {
        savedMsg: 'הגדרות גשר הגיבוי נשמרו!', label: 'גשר הגיבוי',
        get: () => StorageManager.getBackupBridge(),
        save: (on, u, t) => StorageManager.saveBackupBridge(on, u, t),
        statusExtra: () => {
            const last = StorageManager.getBackupLast();
            return last ? ' · נשלח לאחרונה ' + new Date(last).toLocaleDateString('he-IL') + ' ' +
                new Date(last).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
                : ' · טרם נשלח';
        }
    },
    widget: {
        savedMsg: 'הגדרות גשר הווידג\'ט נשמרו!', label: 'גשר הווידג\'ט',
        get: () => StorageManager.getWidgetBridge(),
        save: (on, u, t) => StorageManager.saveWidgetBridge(on, u, t),
        statusExtra: () => {
            const last = StorageManager.getWidgetLastPush();
            return last ? ' · נדחף לאחרונה ' + new Date(last).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
                        : ' · טרם נדחף';
        }
    },
    photo: {
        savedMsg: 'הגדרות גשר התמונות נשמרו!', label: 'גשר התמונות',
        get: () => StorageManager.getPhotoBridge(),
        save: (on, u, t) => StorageManager.savePhotoBridge(on, u, t),
        statusExtra: () => {
            const pending = StorageManager.getPhotoIndex().filter(e => !e.driveId).length;
            if (!pending) return ' · הכל בענן';
            // כמה ממתינות ולמה (הניסיון האחרון נכשל: הסיבה) — אותה שורה כמו בטאב התמונות
            const line = typeof ppUploadStatusText === 'function' ? ppUploadStatusText() : '';
            return ' · ' + escapeHtml(line || pending + ' ממתינות להעלאה');
        },
        apply: on => { if (on && typeof _ppKickUploads === 'function') _ppKickUploads(); }   // העלאת ממתינות מיד
    },
    health: {
        savedMsg: 'הגדרות גשר ה-Health נשמרו!', label: 'גשר ה-Health',
        get: () => StorageManager.getHealthBridge(),
        save: (on, u, t) => StorageManager.saveHealthBridge(on, u, t),
        statusExtra: () => {
            const last = StorageManager.getHealthLastSync();
            const nights = StorageManager.getSleepDaily().length;
            const bits = [];
            if (last) bits.push('עודכן ' + new Date(last).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }));
            if (nights) bits.push(nights + ' לילות');
            const w = StorageManager.getWatchWorkouts().length;
            if (w) bits.push(w + ' אימוני שעון');
            return bits.length ? ' · ' + bits.join(' · ') : '';
        },
        syncExtraUI: () => {
            const nt = document.getElementById('health-pull-nutrition-toggle');
            if (nt) nt.checked = StorageManager.isHealthPullNutrition();
            const wt = document.getElementById('health-pull-workouts-toggle');
            if (wt) wt.checked = StorageManager.isHealthPullWorkouts();
            if (typeof renderHrZoneSettings === 'function') renderHrZoneSettings();
        },
        extraSave: () => {
            const nt = document.getElementById('health-pull-nutrition-toggle');
            StorageManager.setHealthPullNutrition(!!(nt || {}).checked);
            const wt = document.getElementById('health-pull-workouts-toggle');
            if (wt) StorageManager.setHealthPullWorkouts(!!wt.checked);
        },
        apply: on => { if (on) syncHealthNutrition(true); }   // משיכה מיידית — פידבק שהחיבור עובד
    },
    watch: {
        savedMsg: 'הגדרות גשר השעון נשמרו!', label: 'גשר השעון',
        get: () => StorageManager.getWatchBridge(),
        save: (on, u, t) => StorageManager.saveWatchBridge(on, u, t),
        apply: on => {   // הפעלה/כיבוי מיידי של ההאזנה
            try {
                if (on && WatchBridge.enabled()) { WatchBridge.activate(); WatchBridge.forceAdopt(); }
                else WatchBridge.stopListening();
            } catch (e) {}
        }
    }
};

// updateBridgeStatus — שורת הסטטוס + אכלוס השדות מהאחסון.
// האכלוס נשאר **בתוך** ענף ה-url הקיים: כשאין URL שמור אין מה למלא, ולא רוצים
// לדרוס הקלדה של משתמש שמגדיר גשר חדש ועדיין לא שמר.
function updateBridgeStatus(key) {
    const b = BRIDGES[key]; if (!b) return;
    const { on, url, token } = b.get();
    const tg = document.getElementById(key + '-bridge-toggle');
    if (tg) tg.checked = on;
    if (b.syncExtraUI) b.syncExtraUI();
    const el = document.getElementById(key + '-bridge-status');
    if (!el) return;
    if (url) {
        const extra = b.statusExtra ? b.statusExtra() : '';
        el.innerHTML = '<span style="color:var(--type-b);font-weight:700;">&#9679; גשר מוגדר</span>' +
            (extra ? '<span style="color:var(--text-dim);">' + extra + '</span>' : '');
        _bridgeFill(key + '-bridge-url-input', url);
        _bridgeFill(key + '-bridge-token-input', token);
    } else {
        el.innerHTML = '<span style="color:var(--text-dim);">&#9679; לא מוגדר</span>';
    }
}

// toggleBridge — מתג כותב **רק** את דגל ההפעלה (url/token נשארים undefined).
function toggleBridge(key) {
    const b = BRIDGES[key]; if (!b) return;
    const on = !!(document.getElementById(key + '-bridge-toggle') || {}).checked;
    b.save(on);
    if (b.apply) b.apply(on);
    updateBridgeStatus(key);
    if (typeof _syncBridgeCollapse === 'function') _syncBridgeCollapse();
    _afterConnectionChange();
}

// saveBridgeSettings — שמירת URL/token, עם שער אישור מפני ריקון מקרי.
function saveBridgeSettings(key) {
    const b = BRIDGES[key]; if (!b) return;
    const urlInput   = document.getElementById(key + '-bridge-url-input');
    const tokenInput = document.getElementById(key + '-bridge-token-input');
    if (!urlInput || !tokenInput) return;
    const on = !!(document.getElementById(key + '-bridge-toggle') || {}).checked;
    const url = urlInput.value.trim(), token = tokenInput.value.trim();
    const cur = b.get();
    _bridgeConfirmClear(b.label, [
        { name: 'כתובת', value: url,   stored: cur.url },
        { name: 'טוקן',  value: token, stored: cur.token }
    ], () => {
        b.save(on, url, token);
        if (b.extraSave) b.extraSave();
        updateBridgeStatus(key);
        _afterConnectionChange();
        showAlert(b.savedMsg);
        if (b.apply) b.apply(on);
    }, () => updateBridgeStatus(key));
}

// ─── גשר תזונה MyFitnessPal (Apps Script) ────────────────────────────────────
function toggleMfpBridge()      { toggleBridge('mfp'); }
function saveMfpBridgeSettings(){ saveBridgeSettings('mfp'); }
function updateMfpBridgeStatus(){ updateBridgeStatus('mfp'); }



// ─── גשר גיבוי שבועי לאימייל (Apps Script) ──────────────────────────────────
function toggleBackupBridge()      { toggleBridge('backup'); }
function saveBackupBridgeSettings(){ saveBridgeSettings('backup'); }
function updateBackupBridgeStatus(){ updateBridgeStatus('backup'); }


// שליחה ידנית — בניית הגיבוי + fetch לוקחות שנייה ויותר. בלי פידבק מיידי זה
// נראה כאילו כלום לא קרה והמשתמש לוחץ שוב (ושולח מייל כפול). נעילת in-flight
// + טוסט + השבתת הכפתור סוגרים את זה.
// (הנעילה והשבתת הכפתור — runBusy ב-onclick)
function sendBackupNow() {
    if (typeof showCloudToast === 'function') showCloudToast('שולח גיבוי לאימייל…', true, 'pending');
    return Promise.resolve(StorageManager.maybeSendWeeklyBackup(true))
        .then(ok => { if (ok) updateBackupBridgeStatus(); });
}


// ─── גשר ווידג'ט אייפון (Apps Script + Scriptable) ──────────────────────────
function toggleWidgetBridge()      { toggleBridge('widget'); }
function saveWidgetBridgeSettings(){ saveBridgeSettings('widget'); }
function updateWidgetBridgeStatus(){ updateBridgeStatus('widget'); }


function pushWidgetNow() {
    return StorageManager.maybePushWidgetSnapshot(true).then(ok => { if (ok) updateWidgetBridgeStatus(); });
}


// ─── גשר תמונות התקדמות (Apps Script → Google Drive) ────────────────────────
function togglePhotoBridge()      { toggleBridge('photo'); }
function savePhotoBridgeSettings(){ saveBridgeSettings('photo'); }
function updatePhotoBridgeStatus(){ updateBridgeStatus('photo'); }


function testPhotoBridgeNow() {
    if (typeof ppTestPhotoBridge !== 'function') return;
    return ppTestPhotoBridge()
        .then(res => showAlert('הגשר מחובר! תיקייה: "' + res.folder + '" · ' + res.files + ' תמונות בדרייב.' +
            (res.firstFail ? '\n\nהניסיון הראשון נכשל ועבר בשני (תקלה חולפת): ' + res.firstFail : '')))
        .catch(e => showAlert(e && e.hint
            ? `בדיקת הגשר נכשלה: ה-token לא תואם. באפליקציה ${e.hint.gotLen} תווים (${e.hint.gotFp}), בגשר ${e.hint.expLen} תווים (${e.hint.expFp}). ` +
              'העתק את הערך של SECRET_TOKEN מ-Script properties והדבק אותו כאן בשדה ה-token.'
            : e && e.message === 'TOKEN_NOT_SET'
            ? 'בדיקת הגשר נכשלה: בסקריפט לא הוגדר SECRET_TOKEN. ב-Apps Script: Project Settings → Script properties → הוסף SECRET_TOKEN עם אותו ערך שבהגדרות כאן.'
            // הסיבה עצמה (שרת, קוד, טקסט הדף) — בלי "בדוק את הפריסה" גורף: ב-29.9 הוא שלח לבדוק
            // פריסה תקינה בזמן שהתקלה הייתה בדרך חזרה של התשובה
            : 'בדיקת הגשר נכשלה: ' + _ppDescribe(e, true)));
}

function scanPhotoDriveNow() {
    if (typeof ppReconcileFromDrive !== 'function') return;
    return ppReconcileFromDrive()
        .then(r => {
            showAlert('הסריקה הושלמה: ' + r.added + ' תמונות נוספו לאינדקס, ' + r.linked + ' קושרו מחדש. סה"כ ' + r.total + '.');
            if (typeof _renderBodyPhotos === 'function') _renderBodyPhotos();
        })
        .catch(e => showAlert('הסריקה נכשלה: ' + _ppDescribe(e, true)));
}


// ─── גשר תזונה Apple Health (Shortcuts → Apps Script) ───────────────────────
function toggleHealthBridge()      { toggleBridge('health'); }
function saveHealthBridgeSettings(){ saveBridgeSettings('health'); }
function updateHealthBridgeStatus(){ updateBridgeStatus('health'); }

/* ─── אבחון גשר ה-Health ───────────────────────────────────────────────────
 * השאלה שחזרה שוב ושוב — "הטריגר ירה, אבל האם משהו הגיע בכלל לגשר?" — לא
 * הייתה ניתנת למענה מתוך האפליקציה. הגשר מתעד כל POST ב-push_log ומחזיר אותו
 * בשדה `pushes` **מאז ומעולם**; פשוט אף מסך לא הציג אותו, והאבחון דרש לפתוח
 * את כתובת הגשר בספארי ולקרוא JSON גולמי.
 *
 * הפאנל עונה על ההבחנה הקריטית: דחיפה שלא הגיעה (HAE לא רצה / המכשיר היה נעול)
 * מול דחיפה שהגיעה ריקה (מדדים לא נבחרו) מול אימון שהגיע בלי סדרת דופק
 * (Include Workout Metrics כבוי). שלוש תקלות שונות לגמרי, שנראו זהות. */
async function showHealthBridgeDiag() {
    const { url, token } = StorageManager.getHealthBridge();
    if (!url) { showAlert('לא הוגדרה כתובת גשר.'); return; }
    showCloudToast('בודק את הגשר…', true, 'pending');
    let data;
    try {
        data = await _jsonpRequest(url, token, 30000);
    } catch (e) {
        showAlert('הפנייה לגשר נכשלה: ' + ((e && e.message) || 'שגיאת רשת') +
                  '\n\nבדוק את ה-URL, את ה-token, ושפריסת הסקריפט היא "Anyone".');
        return;
    }
    if (!data || data.ok !== true) {
        showAlert('הגשר החזיר שגיאה: ' + ((data && data.error) || 'לא ידועה') +
                  (data && data.hint ? '\n\n' + data.hint : ''));
        return;
    }
    const works  = Array.isArray(data.workouts) ? data.workouts : [];
    const sleep  = Array.isArray(data.sleep) ? data.sleep : [];
    const pushes = Array.isArray(data.pushes) ? data.pushes : [];

    const L = [];
    L.push(`גרסת גשר: ${data.v || 'לא ידועה'}`);
    L.push('');
    L.push(`אימוני שעון בגשר: ${works.length}`);
    if (works.length) {
        const last = works.reduce((a, b) => ((a.end || 0) > (b.end || 0) ? a : b));
        const series = Array.isArray(last.hrSeries) ? last.hrSeries.length : 0;
        L.push(`  האחרון: ${_watchWhen(last.end)} · ${last.wType || 'ללא שם'} · ${last.durMin || 0} דק׳`);
        L.push(`  דופק ${last.hrAvg || '—'}/${last.hrMax || '—'} · ${last.activeKcal || 0} קק״ל`);
        L.push(series
            ? `  סדרת דופק: ${series} נקודות`
            : '  סדרת דופק: חסרה ← "Include Workout Metrics" כבוי ב-HAE');
    } else {
        L.push('  אף אימון לא הגיע. אם סיימת אימון בשעון — אוטומציית');
        L.push('  "GymPro workouts" לא רצה, או שהטלפון היה נעול בזמן הריצה.');
    }
    L.push('');
    L.push(`לילות שינה בגשר: ${sleep.length}${sleep.length ? ` · אחרון ${sleep[sleep.length - 1].date}` : ''}`);
    L.push('');
    L.push('יומן דחיפות (מה הגשר קיבל בפועל):');
    if (!pushes.length) L.push('  ריק — הגשר לא קיבל אף POST.');
    else pushes.slice(-8).reverse().forEach(p => L.push(`  ${p.t} · ${p.src}${p.date ? ' · ' + p.date : ''}`));

    showAlert(L.join('\n'));
}



/**
 * syncHealthNutrition — מושך ימי תזונה מגשר ה-Health וממזג ל-nutritionDaily.
 * MFP = מקור האמת: המיזוג (mergeHealthNutritionDays) לעולם לא דורס יום MFP.
 * manual=false (אוטומטי): שקט לחלוטין + throttle של 15 דקות בין משיכות.
 */
let _healthSyncLast = 0;
const HEALTH_SYNC_THROTTLE_MS = 15 * 60 * 1000;
// _healthSyncErr — סיבת הכשל האחרונה. משיכה שקטה (manual=false) לא מציגה דבר,
// ולכן קורא שרוצה לדווח למשתמש — כמו הכפתור הידני — נשאר בלי הסיבה. כלל
// "הודעת כשל נושאת את סיבתה" דורש שהיא תהיה זמינה, לא רק ב-console.
let _healthSyncErr = '';

async function syncHealthNutrition(manual = false, force = false) {
    // iOS: HealthKit ישיר מחליף את הגשר — אותו מבנה נתונים (gpHkToBridge ב-native-shell.js)
    const _hk = !!(window.GPNative && GPNative.isNative);
    if (!_hk && !StorageManager.isHealthBridgeOn()) {
        if (manual) showAlert('גשר ה-Health כבוי — הפעל אותו בהגדרות → "גשר תזונה Apple Health".');
        return true;   // לא כשל — אין מה לנסות שוב
    }
    const { url, token } = StorageManager.getHealthBridge();
    if (!_hk && !url) {
        if (manual) showAlert('יש להגדיר קודם את גשר ה-Health בהגדרות → "גשר תזונה Apple Health".');
        return true;   // לא כשל — אין מה לנסות שוב
    }
    const now = Date.now();
    // force (כניסה לפרונט) עוקף את ה-throttle של 15 דק' — אך שומר מרווח 4ש' נגד ירי כפול
    // (visibilitychange עלול לירות פעמיים). אוטומטי רגיל (שעתי) נשאר עם throttle מלא.
    if (!manual) {
        const minGap = force ? 4000 : HEALTH_SYNC_THROTTLE_MS;
        if (now - _healthSyncLast < minGap) return true;
    }
    const _prevSyncAt = _healthSyncLast;
    _healthSyncLast = now;

    if (manual) showCloudToast('מושך מ-Health…', true, 'pending');
    try {
        const data = _hk
            ? await GPNative.healthPull(StorageManager.getHealthLastSync() ? 30 : 120)   // משיכה ראשונה: 120 יום
            : await _jsonpRequest(url, token, 30000);
        if (!data || data.ok !== true) {
            throw new Error(data && data.error === 'BAD_TOKEN' ? 'token שגוי — בדוק את ההגדרות.' : ((data && data.error) || 'שגיאה לא ידועה מהגשר.'));
        }
        const days  = Array.isArray(data.days)  ? data.days  : [];   // תזונה (אופציונלי)
        const sleep = Array.isArray(data.sleep) ? data.sleep : [];   // שינה (המקור העיקרי כעת)
        const works = Array.isArray(data.workouts) ? data.workouts : [];   // אימוני שעון
        if (!days.length && !sleep.length && !works.length) {
            if (manual) showCloudToast('הגשר ריק — ודא שהקיצור רץ לפחות פעם אחת', true);
            return true;
        }
        StorageManager.setHealthLastSync(Date.now());

        // שינה — תמיד נמשכת כשהגשר פעיל
        let sleepChanged = 0;
        if (sleep.length) sleepChanged = StorageManager.mergeSleepDays(sleep);

        // תזונה — רק אם המתג "משוך גם תזונה" דלוק (כבוי כברירת מחדל)
        let nutChanged = 0;
        if (days.length && StorageManager.isHealthPullNutrition()) {
            nutChanged = StorageManager.mergeHealthNutritionDays(days);
        }

        // אימוני שעון — מיזוג למאגר ואז שיוך לרשומות הארכיון. הרינדור מבודד
        // בהמשך, כמו בשינה, כדי שכשל רינדור לא יסמן משיכה תקינה ככושלת.
        let watchChanged = 0, watchLinked = 0;
        if (works.length && StorageManager.isHealthPullWorkouts()) {
            watchChanged = StorageManager.mergeWatchWorkouts(works);
            // השיוך רץ **תמיד**, לא רק כשהמיזוג שינה משהו: אם אימון השעון נמשך
            // למאגר לפני שרשומת הארכיון בכלל נוצרה (השעון דוחף בסיום, המשתמש
            // מתעד באפליקציה אחר כך), המשיכה הבאה מחזירה בדיוק אותו מידע —
            // changed=0 — והאימון היה נשאר "ממתין" לנצח.
            watchLinked = _linkWatchWorkouts();
            if (watchLinked && typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
                FirebaseManager.saveArchiveToCloud().catch(() => {});
            }
        }
        const changed = sleepChanged + nutChanged + watchChanged;

        // רינדור מחדש גם כש-changed=0: חותמת "מסונכרן · עודכן HH:MM" במסך השינה חייבת
        // לזוז אחרי משיכה מוצלחת, אחרת סנכרון תקין נראה למשתמש כאילו כלום לא קרה.
        const blScreen = document.getElementById('ui-bodylog');
        const blActive = blScreen && blScreen.classList.contains('active');
        // renderBodyLog מכסה כעת גם את תצוגת השינה, ולכן _refreshActiveView נדרש רק
        // בענף ה-changed=0 (רענון החותמת) — לא עוד רינדור כפול של אותה תצוגה.
        // v19.7.4: הרינדור מבודד מהמשיכה. חריגה ברינדור (רשומה פגומה בדאטה) נתפסה
        // ב-catch של המשיכה, החזירה את החותמת אחורה, דיווחה "משיכה נכשלה" ודילגה על
        // הגיבוי לענן — למרות שהמשיכה עצמה הצליחה והנתונים כבר נשמרו במכשיר.
        try {
            if (blActive) {
                if (changed > 0 && typeof renderBodyLog === 'function') renderBodyLog();
                else if (typeof _refreshActiveView === 'function') _refreshActiveView();
            }
            if ((changed > 0 || manual) && typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
            // לשונית "מדדים" פתוחה (מסך סיכום/פרטי אימון) — לרענן כדי ש"ממתין"
            // יתחלף בנתונים ברגע שהם הגיעו, בלי לצאת מהמסך ולחזור אליו.
            if (watchChanged || watchLinked) _refreshOpenMetricsPanes();
        } catch (e) { console.error('GymPro: health sync render failed', e); }
        if (changed > 0) {
            if (typeof FirebaseManager !== 'undefined') {
                _saveConfigToCloudResilient('גיבוי בריאות לענן');
            }
            // טוסט רק במשיכה ידנית — סנכרון אוטומטי (פתיחה/שעתי) שקט לחלוטין
            if (manual) {
                const parts = [];
                if (sleepChanged) parts.push(`${sleepChanged} לילות שינה`);
                if (nutChanged)   parts.push(`${nutChanged} ימי תזונה`);
                if (watchChanged) parts.push(`${watchChanged} אימוני שעון${watchLinked ? ` (${watchLinked} שויכו)` : ''}`);
                showCloudToast(`עודכנו ${parts.join(' + ')} מ-Health`, true);
            }
        } else if (manual) {
            showCloudToast('הנתונים כבר מעודכנים', true);
        }
        _healthSyncErr = '';
        return true;
    } catch (e) {
        // כשל משיכה — החזרת החותמת לערכה הקודם. בלי זה החותמת שנקבעה *לפני* הבקשה
        // חוסמת כל ניסיון אוטומטי ל-15 דק' בשקט מוחלט: משיכת-כניסה שנפלה משאירה את
        // המאמן עם דאטה ישנה לאורך כל האימון בלי שום חיווי.
        _healthSyncLast = _prevSyncAt;
        _healthSyncErr = (e && e.message) ? e.message : 'שגיאת רשת';
        console.warn('GymPro: health sync failed', e);
        if (manual) showCloudToast('' + e.message, false);
        return false;
    }
}

// תזמון שעתי — משיכה בכל שעה עגולה כל עוד האפליקציה פתוחה (PWA לא רץ ברקע,
// אז setTimeout פשוט לא יורה כשהאפליקציה סגורה — אין צורך בניקוי)
function _scheduleHealthHourlySync() {
    const msToNextHour = 3600000 - (Date.now() % 3600000) + 5000; // +5ש' מרווח ביטחון
    setTimeout(() => {
        _checkNewDay();
        syncHealthNutrition(false);
        _scheduleHealthHourlySync();
    }, msToNextHour);
}

/* ═══ נתוני Apple Watch לאימון ═══════════════════════════════════════════════
 * סיכום האימון מהשעון (דופק, קלוריות, התאוששות, סדרת דופק) נמשך דרך אותו גשר
 * Health, ומשויך לרשומת ארכיון לפי חפיפת זמנים. הרשומה הקבועה יושבת בתוך
 * entry.watch — כך שהיא נשמרת, מסונכרנת ומיוצאת יחד עם האימון, בלי תלות
 * במאגר-הביניים שנגזם.
 *
 * אזורי דופק **אינם נתון ב-HealthKit** — אפל מחשבת אותם לתצוגה בלבד. לכן הם
 * מחושבים כאן מסדרת הדופק מול גבולות אישיים, ונשמרים ברשומה יחד עם הגבולות
 * ששימשו לחישוב (zoneBounds) — אימון ישן לא משנה את אזוריו כשדופק המנוחה זז.
 * ══════════════════════════════════════════════════════════════════════════*/

// WATCHZONES-START — בלוק טהור, נבדק ב-test/watch-zones.test.js (אל תסיר את הסמנים)
const WATCH_LINK_MAX_GAP_MS = 45 * 60 * 1000;   // חלון חיפוש סביב האימון
// סף משך לשיוך **אוטומטי**. השעון פותח אימונים מיוזמתו (זיהוי פעילות אוטומטי,
// לחיצה בטעות), והם קצרים. אימון-רפאים של שתי דקות שמשתייך לאימון כוח אמיתי
// מציג דופק וקלוריות של שתי דקות — גרוע יותר מלא להציג כלום.
// שיוך **ידני** אינו מוגבל בסף: הרשומות נשארות במאגר ומוצעות כמועמדות.
const WATCH_MIN_AUTO_LINK_MIN = 10;
// גרסת מודל חישוב האזורים. `zoneSec` נשמר בתוך רשומת הארכיון, ולכן שיפור
// באלגוריתם אינו מגיע מעצמו לאימונים שכבר שויכו — הם קופאים על המודל שבו
// חושבו. החותמת מאפשרת חישוב מחדש חד-פעמי מהסדרה השמורה.
// 1 = סיווג לפי ממוצע המקטע · 2 = פריסה לפי min/max + חיתוך לזנב האימון
// 3 = עיגול הספים לזוגי (ראה _roundHalfEven). עליית מודל גוזרת מחדש גם את
//     **הגבולות** ולא רק את zoneSec — ראה _watchRezone.
const WATCH_ZONE_MODEL = 3;
const WATCH_HR_GAP_CAP_SEC  = 60;               // רצפת התקרה לפער דגימה (ניתוק, לא זמן באזור)
const WATCH_HR_GAP_MAX_SEC  = 120;              // תקרה מוחלטת — גם בקיבוץ-דקות פער ארוך הוא ניתוק
// סוגי אימון מהשעון שמשויכים אוטומטית. הליכה/ריצה/רכיבה נשארות במאגר לשיוך ידני.
const WATCH_STRENGTH_RE = /strength|כוח|functional|core|hiit|cross/i;

// _watchDateKey — נרמול תאריך ל-YYYY-MM-DD לצורך השוואה מול לילות השינה.
// רשומת הארכיון שומרת DD.MM.YY (פורמט he-IL), לילות השינה שומרים YYYY-MM-DD,
// והשוואת המחרוזות ביניהן נכשלה **בשקט**: '2026-09-01' <= '01.09.26' הוא false
// כי '2' > '0'. התוצאה — בכל אימון שנפל בימים 01–20 בחודש כל הלילות סוננו,
// דופק המנוחה יצא null, ולכן לא חושבו אזורי דופק כלל. בימים 21–31 זה עבד
// במקרה, וזו הסיבה שהתקלה נראתה אקראית.
// תאריך שלא ניתן לפרסר מוחזר כ-null, ואז הסינון מוותר על חלון הזמן במקום
// לסנן הכל — דופק מנוחה מעט לא-עדכני עדיף על היעדר אזורים.
function _watchDateKey(d) {
    if (!d) return null;
    const s = String(d).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    if (!m) return null;
    const yr = m[3].length === 2 ? '20' + m[3] : m[3];
    return yr + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
}

// _watchRestHr — דופק מנוחה לחישוב הרזרבה: חציון 28 הלילות שקדמו לתאריך.
// ברירת המחדל היא הערך שכבר נאסף בגשר, כך שאין מה להזין ידנית.
function _watchRestHr(beforeDate) {
    const nights = (typeof StorageManager.getSleepDaily === 'function') ? StorageManager.getSleepDaily() : [];
    const key = _watchDateKey(beforeDate);
    const vals = nights
        .filter(n => n && n.date && (!key || n.date <= key) && n.rhr > 25 && n.rhr < 120)
        .slice(-28).map(n => n.rhr).sort((a, b) => a - b);
    if (!vals.length) return null;
    const m = Math.floor(vals.length / 2);
    return vals.length % 2 ? vals[m] : Math.round((vals[m - 1] + vals[m]) / 2);
}

// _hrZoneBounds — ארבעת הגבולות [Z2,Z3,Z4,Z5]. ידני גובר; אחרת Karvonen:
// 60/70/80/90 אחוז מרזרבת הדופק (מרבי פחות מנוחה). ללא גיל ובלי דריסה ידנית
// אי אפשר לגזור — מחזיר null, והאזורים פשוט לא מוצגים.
function _hrZoneBounds(beforeDate) {
    const z = StorageManager.getHrZones();
    if (!z.auto && z.bounds) return { bounds: z.bounds.slice(), maxHr: z.maxHr, restHr: z.restHr, manual: true };
    const age = (StorageManager.getBodyProfile() || {}).age;
    const maxHr = z.maxHr || (age > 0 && age < 120 ? 220 - age : null);
    const restHr = z.restHr || _watchRestHr(beforeDate);
    if (!maxHr || !restHr || maxHr <= restHr) return null;
    const reserve = maxHr - restHr;
    return {
        bounds: [0.6, 0.7, 0.8, 0.9].map(p => _roundHalfEven(restHr + reserve * p)),
        maxHr, restHr, manual: false
    };
}

// _roundHalfEven — עיגול לזוגי (banker's rounding), הכלל חסר-ההטיה.
// ‏Math.round מעלה **כל** תיקו, ולכן סף שנפל בדיוק על .5 יצא אצלנו פעימה מעל
// אפל: עם מנוחה 53 ומרבי 178 הערכים הם 128.0 / 140.5 / 153.0 / 165.5, ו-Math.round
// נתן 128/141/153/166 מול 128/140/153/166 שמסך Fitness מציג. עיגול לזוגי משחזר
// את שני התיקו נכון (140.5 → 140 · 165.5 → 166) מאותם קלטים בדיוק. הסטייה של
// פעימה בסף Z3 שווה עשרות שניות בזמן שבאזור — ראה test/watch-zones.test.js.
// הסובלנות ל-1e-9 היא מפני רעש נקודה צפה: 140.49999999999997 הוא אותו תיקו.
function _roundHalfEven(x) {
    const frac = Math.abs(x - Math.trunc(x));
    if (Math.abs(frac - 0.5) > 1e-9) return Math.round(x);
    const lo = Math.floor(x);
    return lo % 2 === 0 ? lo : lo + 1;
}

// _watchZoneSec — שניות בכל אזור מתוך סדרת הדופק. לכל דגימה מיוחס המרווח עד
// הבאה, חסום ב-WATCH_HR_GAP_CAP_SEC: פער גדול יותר הוא ניתוק מדידה ולא זמן
// אימון. זו הסיבה שסכום האזורים קטן ממשך האימון — בדיוק כמו במסך של אפל
// ("Estimated time in each heart rate zone").
function _watchZoneSec(series, bounds, durSec) {
    const out = [0, 0, 0, 0, 0];
    if (!Array.isArray(series) || !series.length || !bounds) return out;
    const zoneOf = bpm => bpm < bounds[0] ? 0 : bpm < bounds[1] ? 1 : bpm < bounds[2] ? 2 : bpm < bounds[3] ? 3 : 4;
    const edges = [0, bounds[0], bounds[1], bounds[2], bounds[3], Infinity];
    // רזולוציית הדגימה בפועל = המרווח החיובי הקטן ביותר. הפערים הגדולים הם
    // ניתוקי מדידה, לא קצב דגימה, ולכן הם לא מייצגים אותה.
    let step = Infinity;
    for (let i = 1; i < series.length; i++) {
        const d = series[i][0] - series[i - 1][0];
        if (d > 0 && d < step) step = d;
    }
    // **כל דגימה מייצגת מרווח דגימה אחד** — לא יותר. פער ארוך יותר פירושו
    // שהמדידה נותקה, ולא שהדגימה מכסה אותו. לכן התקרה היא הרזולוציה עצמה,
    // וזה גם מה שמקרב את הסכום למה שאפל מציגה.
    const cap = Math.min(isFinite(step) ? step : WATCH_HR_GAP_CAP_SEC, WATCH_HR_GAP_MAX_SEC);
    for (let i = 0; i < series.length; i++) {
        const cur = series[i], next = series[i + 1];
        // לדגימה האחרונה אין "הבאה". מרווח דגימה שלם עלול לחרוג מסוף האימון —
        // וסכום אזורים גדול ממשך האימון נראה למשתמש כמו טעות, בצדק. לכן הזנב
        // נחתך בזמן שנותר בפועל עד הסיום, כשהמשך ידוע.
        let raw = next ? (next[0] - cur[0]) : cap;
        if (!next && durSec > 0) raw = Math.min(raw, Math.max(0, durSec - cur[0]));
        if (!(raw > 0)) continue;
        const span = Math.min(raw, cap);
        // סיווג לפי הממוצע לבדו מפספס חריגות תת-דקתיות: דקה שממוצעה 122 יכולה
        // להכיל 20 שניות מעל 128, ואפל — שסופרת מדגימות גלם — תזקוף אותן ל-Z2.
        // ‏HAE מספקת min ו-max לכל מקטע, ולכן פורסים את זמן המקטע על פני האזורים
        // שהוא חוצה, ביחס לחלק הטווח שנופל בכל אזור. השוואה מול מסך Fitness
        // אמיתי: הסטייה יורדת בכ-45% מול סיווג לפי ממוצע.
        const lo = cur[1], hi = cur[3];
        if (!(hi > lo)) { out[zoneOf(cur[2])] += span; continue; }
        for (let k = 0; k < 5; k++) {
            const ov = Math.min(hi, edges[k + 1]) - Math.max(lo, edges[k]);
            if (ov > 0) out[k] += span * ov / (hi - lo);
        }
    }
    return out.map(Math.round);
}

// WATCHZONES-END

// WATCHLINK-START — בלוק טהור, נבדק ב-test/watch-link.test.js (אל תסיר את הסמנים)
// _watchPickLink — בוחר את אימון השעון שיש לשייך לרשומת ארכיון, או null.
// שני מסלולים, בסדר הזה:
//   1. **חפיפת זמנים** — הגדולה ביותר מנצחת. זה המסלול הרגיל, כשהאימון תועד
//      באפליקציה במקביל לשעון.
//   2. **בהיעדר חפיפה כלשהי** — הקרוב ביותר בזמן הסיום, בתוך WATCH_LINK_MAX_GAP_MS.
//
// עד v19.13.7 מסלול 2 היה **קוד מת**: התנאי היה
// `if (overlap > bestOverlap && (overlap > 0 || near))` כש-bestOverlap מאותחל
// ל-0, ולכן `overlap > bestOverlap` כבר דרש חפיפה חיובית ו-`near` לא יכול היה
// להשפיע לעולם; ומיד אחריו `if (bestOverlap <= 0) return` חסם שוב. התוצאה:
// אימון שתועד באפליקציה **אחרי** שהשעון כבר סגר, או שנגע בו בדיוק בקצה
// (חפיפה = 0 שניות), לא שויך לעולם — והמשתמש נשאר מול "ממתין" בלי סיבה
// נראית לעין, למרות שהנתונים ישבו במאגר. כשל שקט קלאסי: קבוע מתועד
// (WATCH_LINK_MAX_GAP_MS) שאין לו שום השפעה בפועל.
function _watchPickLink(entry, pool) {
    if (!entry || !entry.timestamp || !Array.isArray(pool)) return null;
    const endTs = entry.timestamp;
    const startTs = endTs - (entry.duration || 0) * 60000;
    let best = null, bestOverlap = 0;          // מסלול 1 — חפיפה
    let nearest = null, nearestGap = Infinity; // מסלול 2 — קרבת זמן סיום
    pool.forEach(rec => {
        if (!rec || rec.linkedTs) return;
        if (!WATCH_STRENGTH_RE.test(rec.wType || '')) return;
        if ((rec.durMin || 0) < WATCH_MIN_AUTO_LINK_MIN) return;
        const overlap = Math.min(endTs, rec.end) - Math.max(startTs, rec.start);
        if (overlap > bestOverlap) { best = rec; bestOverlap = overlap; }
        const gap = Math.abs(rec.end - endTs);
        if (gap <= WATCH_LINK_MAX_GAP_MS && gap < nearestGap) { nearest = rec; nearestGap = gap; }
    });
    return best || nearest;
}
// WATCHLINK-END

// _watchAttach — בונה את אובייקט ה-watch שנשמר ברשומת הארכיון.
function _watchAttach(rec, entryDate, by) {
    const zb = _hrZoneBounds(entryDate);
    const watch = {
        srcId: rec.id, start: rec.start, end: rec.end, durMin: rec.durMin,
        wType: rec.wType || '', hrAvg: rec.hrAvg || 0, hrMax: rec.hrMax || 0,
        activeKcal: rec.activeKcal || 0, hrRecovery1: rec.hrRecovery1 || 0,
        linkedBy: by || 'auto'
    };
    if (rec.hrMin) watch.hrMin = rec.hrMin;
    if (rec.totalKcal) watch.totalKcal = rec.totalKcal;
    // מרחק — נשלח מהגשר רק בגרסאות שמכילות אותו; האריח נדלק מעצמו כשהשדה מגיע
    if (rec.distanceKm) watch.distanceKm = rec.distanceKm;
    if (Array.isArray(rec.hrSeries) && rec.hrSeries.length) {
        watch.hrSeries = rec.hrSeries;
        if (zb) {
            const durSec = Math.round(((rec.end || 0) - (rec.start || 0)) / 1000);
            watch.zoneSec = _watchZoneSec(rec.hrSeries, zb.bounds, durSec);
            watch.zoneBounds = zb.bounds;
            watch.zoneModel = WATCH_ZONE_MODEL;
        }
    }
    return watch;
}

// _watchRezone — חישוב מחדש של האזורים לרשומה שחושבה במודל ישן. הסדרה
// והגבולות שמורים ברשומה, ולכן זה חישוב מקומי בלבד — בלי רשת ובלי הגשר.
// הגבולות **אינם** מחושבים מחדש: ההחלטה שאימון שומר את הגבולות שלפיהם חושב
// (כדי שלא יזוז כשדופק המנוחה נע) עומדת בעינה. משתנה רק האלגוריתם.
function _watchRezone(entry) {
    const w = entry && entry.watch;
    if (!w) return false;
    const hasSeries = Array.isArray(w.hrSeries) && w.hrSeries.length;
    // רשומה עם סדרה אך **בלי גבולות כלל** אינה "מודל ישן" — היא נולדה פגומה
    // (באג פורמט התאריך שלמעלה). היא אטומה לכל מנגנון תיקון קיים: _watchComplete
    // דורש סדרה בלבד ולכן הפולינג נעצר עליה, ו-zoneModel נחרת עליה כאן בסבב
    // הראשון — כך שהיא קפאה בלי אזורים לתמיד. כאן משלימים לה גבולות.
    // זו השלמה, לא חישוב מחדש: הכלל שאימון שומר את הגבולות שלפיהם חושב
    // (כדי שלא יזוזו כשדופק המנוחה נע) חל על רשומה שיש לה גבולות.
    const needsBounds = hasSeries && !w.zoneBounds;
    if (!needsBounds && w.zoneModel === WATCH_ZONE_MODEL) return false;
    if (needsBounds) {
        const zb = _hrZoneBounds(entry.date);
        // עדיין אין בסיס לגזירה — יוצאים **בלי** לחרות zoneModel, כדי שהניסיון
        // יחזור כשיהיו לילות שינה או גיל בפרופיל.
        if (!zb) return false;
        w.zoneBounds = zb.bounds;
    } else if (w.zoneBounds) {
        // עליית מודל = תיקון בחישוב עצמו, והספים הם חלק ממנו (מודל 3 שינה את
        // כלל העיגול שלהם). לכן גוזרים אותם מחדש — מ-`entry.date`, כך שדופק
        // המנוחה נלקח מהלילות **עד אותו אימון** והתוצאה נשארת היסטורית נכונה.
        // הכלל "אימון שומר את הגבולות שלפיהם חושב" ממשיך לחול בין גרסאות מודל:
        // מה שמזיז אותם הוא עדכון מכוון וממוספר, לא תזוזה של דופק המנוחה.
        const zb = _hrZoneBounds(entry.date);
        if (zb) w.zoneBounds = zb.bounds;
    }
    const zoned = hasSeries && !!w.zoneBounds;
    if (zoned) {
        const durSec = Math.round(((w.end || 0) - (w.start || 0)) / 1000);
        w.zoneSec = _watchZoneSec(w.hrSeries, w.zoneBounds, durSec);
    }
    w.zoneModel = WATCH_ZONE_MODEL;   // גם בלי סדרה — לא לנסות שוב בכל טעינה
    StorageManager.updateArchiveEntry(entry.timestamp, { watch: w });
    return zoned;
}

// migrateWatchZones — מעבר חד-פעמי על הארכיון בטעינת האפליקציה.
function migrateWatchZones() {
    let n = 0;
    StorageManager.getArchive().forEach(e => { if (_watchRezone(e)) n++; });
    if (n) {
        if (typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
            FirebaseManager.saveArchiveToCloud().catch(() => {});
        }
        _refreshOpenMetricsPanes();
    }
    return n;
}

// _linkWatchWorkouts — משייך אימוני שעון לרשומות ארכיון לפי חפיפת זמנים.
// רשומה ששויכה ידנית לא נדרסת, ואימון שכבר נושא watch לא נבדק שוב.
function _linkWatchWorkouts() {
    // בלי early-return על מאגר ריק: הענף של רשומות משויכות (רענון + חישוב
    // מחדש) חייב לרוץ גם אחרי שהמאגר נגזם.
    const pool = StorageManager.getWatchWorkouts();
    const archive = StorageManager.getArchive();
    let linked = 0;

    archive.forEach(entry => {
        if (!entry || !entry.timestamp) return;
        // רשומה משויכת שהמקור שלה התעדכן — דחיפה מאוחרת של אותו אימון מביאה
        // שדות שלא היו קיימים בדחיפה הראשונה (בראשן התאוששות הדופק, שנמדדת
        // בדקה שאחרי הסיום). בלי הרענון הזה הרשומה הייתה נשארת חלקית לנצח.
        if (entry.watch) {
            const src = pool.find(r => r && r.id === entry.watch.srcId);
            if (src && _watchGains(src, entry.watch)) {
                const by = entry.watch.linkedBy;
                entry.watch = _watchAttach(src, entry.date, by);
                StorageManager.updateArchiveEntry(entry.timestamp, entry);
                StorageManager.markWatchLinked(src.id, entry.timestamp, by);
                linked++;
            } else if (_watchRezone(entry)) {
                linked++;
            }
            return;
        }
        // watch === null = המשתמש ביטל שיוך ביודעין; לא משייכים מחדש אוטומטית
        // (הוא עדיין יכול לבחור אימון מרשימת המועמדים).
        if (entry.watch !== undefined) return;
        const endTs = entry.timestamp;
        const best = _watchPickLink(entry, pool);
        if (!best) return;
        entry.watch = _watchAttach(best, entry.date, 'auto');
        best.linkedTs = endTs;
        StorageManager.updateArchiveEntry(endTs, entry);
        StorageManager.markWatchLinked(best.id, endTs, 'auto');
        linked++;
    });
    return linked;
}

// _watchGains — האם רשומת המקור נושאת נתון שהרשומה השמורה חסרה. משמש גם
// לרענון רשומה משויכת וגם כתנאי העצירה של המשיכה האוטומטית.
const WATCH_NUM_FIELDS = ['hrAvg', 'hrMax', 'activeKcal', 'hrRecovery1'];
function _watchGains(src, w) {
    if (!src || !w) return false;
    const hasSeries = o => Array.isArray(o.hrSeries) && o.hrSeries.length > 0;
    if (hasSeries(src) && !hasSeries(w)) return true;
    return WATCH_NUM_FIELDS.some(k => (src[k] > 0) && !(w[k] > 0));
}

// _watchComplete — רשומה שאין טעם להמשיך לחכות לה. הסף הוא **סדרת הדופק**:
// היא מגיעה יחד עם האימון עצמו, ואיתה יש גרף ואזורים.
// התאוששות הדופק במפורש **אינה** תנאי: היא נמדדת על הדקה שאחרי הסיום ולכן
// דורשת דחיפה שנייה מושהית — מחיר גבוה על מדד שאינו נדרש כאן. אם היא בכל זאת
// תגיע בדחיפה מאוחרת (אוטומציה יומית), `_watchGains` יכניס אותה לרשומה.
function _watchComplete(w) {
    return !!(w && Array.isArray(w.hrSeries) && w.hrSeries.length);
}

// linkWatchWorkout / unlinkWatchWorkout — שיוך ידני מתוך מסך הסיכום.
function linkWatchWorkout(archiveTs, srcId) {
    const rec = StorageManager.getWatchWorkouts().find(w => w && w.id === srcId);
    const entry = StorageManager.getArchive().find(a => a.timestamp === archiveTs);
    if (!rec || !entry) { showAlert('האימון לא נמצא.'); return; }
    entry.watch = _watchAttach(rec, entry.date, 'manual');
    StorageManager.updateArchiveEntry(archiveTs, entry);
    StorageManager.markWatchLinked(srcId, archiveTs, 'manual');
    if (typeof FirebaseManager !== 'undefined') FirebaseManager.saveArchiveToCloud().catch(() => {});
    haptic('success');
    _refreshMetricsPane(archiveTs);
}
function unlinkWatchWorkout(archiveTs) {
    const entry = StorageManager.getArchive().find(a => a.timestamp === archiveTs);
    if (!entry) return;
    StorageManager.updateArchiveEntry(archiveTs, { watch: null });
    StorageManager.unmarkWatchLinked(archiveTs);
    if (typeof FirebaseManager !== 'undefined') FirebaseManager.saveArchiveToCloud().catch(() => {});
    haptic('light');
    _refreshMetricsPane(archiveTs);
}

/* ─── מעקב אחרי אימון ממתין (משיכה אוטומטית) ──────────────────────────────
 * אוטומציית סוף-האימון ב-iOS דוחפת לגשר כחצי דקה אחרי הסיום — ורק אם הטלפון
 * פתוח באותו רגע (Apple חוסמת קריאת HealthKit במכשיר נעול). לכן משיכה בודדת
 * אחרי הסיום תחזור ריקה לעיתים קרובות, ודחיפת ההשלמה תגיע דקות או שעות אחר כך.
 *
 * עד v19.13.7 המעקב היה **צמוד-מסך**: סדרה של 6.5 דקות שנעצרה ברגע שעזבת את
 * מסך הסיכום. מי שסגר את הסיכום — או ביצע אקספורט ידני ב-HAE וחזר — נשאר בלי
 * שום משיכה עד השעה העגולה הבאה (עד 60 דקות המתנה), וזה היה מקור התלונה
 * "ביצעתי אקספורט והאפליקציה לא מושכת".
 *
 * כעת: **טיימר יחיד שאינו תלוי במסך**, עם קצב שנגזר ממנו. כשלשונית המדדים של
 * האימון הנמשך על המסך — בדיקות צפופות (5ש׳, 25ש׳, ואז דקה); כשאינה —
 * דלילות (30ש׳ → 10 דק׳). המעבר בין השניים קורה בטיק הבא, בלי לאפס את הסדרה.
 * המעקב נעצר כשסדרת הדופק הגיעה, או בתום חלון של 45 דקות.
 *
 * למה טיימר אחד ולא שניים: `syncHealthNutrition` בולעת קריאה כפולה בתוך 4
 * שניות **בשקט**, ולכן שני מנגנונים מקבילים היו מקדמים צעדי backoff על
 * משיכות שכלל לא יצאו לרשת — בדיוק סוג הכשל השקט שהמסמך מזהיר מפניו. */
// הצפיפות נחוצה רק בדקות הראשונות — דחיפת HAE מגיעה כחצי דקה אחרי סוף האימון.
// אחרי כן שתי הסדרות מתכנסות: הצעד האחרון חוזר על עצמו עד תום החלון, ולכן
// מסך סיכום שנשאר פתוח 45 דקות עולה ~14 משיכות ולא 45.
const WATCH_STEPS_FG = [5000, 25000, 60000, 60000, 60000, 120000, 300000];  // לשונית המדדים על המסך
const WATCH_STEPS_BG = [30000, 60000, 120000, 300000, 600000];              // כל מסך אחר / רקע
const WATCH_WATCH_WINDOW_MS   = 45 * 60000;   // תקרת מעקב מרגע תחילתו
const WATCH_PENDING_MAX_AGE_MS = 6 * 3600000; // "אימון באוויר" לסריקה האוטומטית
let _watchPollTimer = null, _watchPollIdx = 0, _watchPollTs = null, _watchPollStart = 0;

// _watchPollPane — לשונית המדדים שמציגה כרגע את האימון הנמשך, אם היא על המסך.
// המסכים מוסתרים ולא נמחקים, ולכן לא די בקיום האלמנט — נדרש שהמסך יהיה פעיל.
// כאן זה כבר לא תנאי להמשך המעקב אלא **רק בורר קצב**.
function _watchPollPane() {
    const pairs = [['sum-tab-metrics', 'ui-summary'], ['arch-tab-metrics', 'ui-archive-detail']];
    for (const [paneId, screenId] of pairs) {
        const pane = document.getElementById(paneId);
        const scr = document.getElementById(screenId);
        if (pane && scr && scr.classList.contains('active') &&
            String(pane.dataset.ts || '') === String(_watchPollTs)) return pane;
    }
    return null;
}

function stopWatchAutoPull() {
    if (_watchPollTimer) clearTimeout(_watchPollTimer);
    _watchPollTimer = null;
    _watchPollTs = null;
    _watchPollIdx = 0;
    _watchPollStart = 0;
}

// _watchPendingEntry — האימון האחרון שעדיין ממתין לנתוני שעון. חלון של 6 שעות
// ולא 24: אימון ישן מזה אינו "באוויר", ואין סיבה שפתיחת האפליקציה תתחיל בשבילו
// סדרת משיכות. פתיחה מפורשת של אימון מהארכיון עוקפת את הסריקה הזו.
function _watchPendingEntry() {
    const cutoff = Date.now() - WATCH_PENDING_MAX_AGE_MS;
    let best = null;
    (StorageManager.getArchive() || []).forEach(e => {
        if (!e || !e.timestamp || e.timestamp < cutoff) return;
        if (e.watch === null) return;                      // השיוך בוטל ביודעין
        if (e.watch && _watchComplete(e.watch)) return;    // כבר מלא
        if (!best || e.timestamp > best.timestamp) best = e;
    });
    return best;
}

// startWatchAutoPull — מתחיל (או מאפס את הקצב של) המעקב.
// ‏archiveTs = אימון מסוים; בלעדיו — האימון הממתין האחרון, אם יש.
// קריאה חוזרת על אותו אימון **מאפסת את הקצב אך לא את חלון 45 הדקות**: חזרה
// לפרונט או לחיצה ידנית מקרבות את הבדיקה הבאה, בלי להאריך את המעקב לנצח.
function startWatchAutoPull(archiveTs) {
    if (!StorageManager.isHealthBridgeOn() || !StorageManager.isHealthPullWorkouts()) return;
    if (!StorageManager.getHealthBridge().url) return;

    // סריקה זולה קודם: הפונקציה נקראת בכל חזרה לפרונט, ואין טעם לסרוק את
    // הארכיון לשיוך כשאין בכלל אימון שממתין.
    const target = archiveTs
        ? (StorageManager.getArchive() || []).find(a => a.timestamp === archiveTs)
        : _watchPendingEntry();
    if (!target || target.watch === null) return;               // השיוך בוטל ביודעין
    if (target.watch && _watchComplete(target.watch)) return;   // רשומה מלאה — אין מה לחפש

    // ניסיון מקומי לפני כל רשת: ייתכן שהאימון כבר במאגר מהמשיכה הקודמת ורק לא
    // שויך, כי רשומת הארכיון נוצרה אחריה.
    if (_linkWatchWorkouts() > 0) _refreshOpenMetricsPanes();
    const entry = (StorageManager.getArchive() || []).find(a => a.timestamp === target.timestamp);
    if (!entry || entry.watch === null) return;
    if (entry.watch && _watchComplete(entry.watch)) return;     // השיוך המקומי סגר את העניין

    const sameTarget = _watchPollTs === entry.timestamp && _watchPollStart > 0;
    if (_watchPollTimer) clearTimeout(_watchPollTimer);
    _watchPollTimer = null;
    _watchPollTs = entry.timestamp;
    _watchPollIdx = 0;
    if (!sameTarget) _watchPollStart = Date.now();
    _scheduleWatchPoll();
    _refreshMetricsPane(entry.timestamp);   // הכרטיס מתחלף ל"מחפש…"
}

function _scheduleWatchPoll() {
    if (!_watchPollTs) return;
    // תם חלון המעקב — חזרה ל"ממתין". הכפתור הידני גלוי ממילא (v19.13.8), ולחיצה
    // עליו פותחת חלון מעקב חדש.
    if (Date.now() - _watchPollStart >= WATCH_WATCH_WINDOW_MS) {
        const ts = _watchPollTs;
        stopWatchAutoPull();
        _refreshMetricsPane(ts);
        return;
    }
    const steps = _watchPollPane() ? WATCH_STEPS_FG : WATCH_STEPS_BG;
    const delay = steps[Math.min(_watchPollIdx, steps.length - 1)];
    _watchPollIdx++;
    _watchPollTimer = setTimeout(async () => {
        _watchPollTimer = null;
        const ts = _watchPollTs;
        if (!ts) return;
        // manual=false → שקט לחלוטין; force=true → עוקף את ה-throttle של 15 דק'
        try { await syncHealthNutrition(false, true); } catch (e) {}
        if (_watchPollTs !== ts) return;        // הופסק/הוחלף בזמן ההמתנה לרשת
        // עוצרים על סדרת דופק בלבד. אגרגטים בלי סדרה אינם "מלא": הם בדיוק מה
        // שמגיע כש-Include Workout Metrics כבוי, ודחיפה משלימה עוד עשויה להגיע.
        const entry = (StorageManager.getArchive() || []).find(a => a.timestamp === ts);
        if (!entry || entry.watch === null || (entry.watch && _watchComplete(entry.watch))) {
            stopWatchAutoPull();
            _refreshOpenMetricsPanes();         // הורדת ה"מחפש…" מהכרטיס
            return;
        }
        _scheduleWatchPoll();
    }, delay);
}

/* ─── משיכה ידנית של נתוני השעון ──────────────────────────────────────────
 * המעקב האוטומטי מכסה את המקרה הרגיל, אבל הוא שקט ומוגבל בזמן. הכפתור הידני
 * הוא הדרך של המשתמש לומר "עכשיו" — אחרי אקספורט ידני ב-HAE, או אחרי שחלון
 * המעקב תם. הוא גלוי **תמיד**, גם בזמן "מחפש…" וגם על רשומה חלקית. */

// _watchPartial — לרשומה חסר עדיין נתון שדחיפה מאוחרת יכולה להביא.
function _watchPartial(w) {
    if (!w) return true;
    if (!_watchComplete(w)) return true;
    return WATCH_NUM_FIELDS.some(k => !(w[k] > 0));
}

// _watchWhen — שעה, ועם תאריך כשזה לא היום. "18:42" לאימון מאתמול הוא בדיוק
// סוג ההודעה שמטעה יותר משהיא מסבירה.
function _watchWhen(ts) {
    const d = new Date(ts);
    const sameDay = d.toDateString() === new Date().toDateString();
    const hm = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    return sameDay ? hm : `${d.getDate()}.${d.getMonth() + 1} ${hm}`;
}

// _watchPullWhy — למה המשיכה חזרה בלי נתוני שעון. ארבע סיבות שנראו עד כה
// **זהות לחלוטין** למשתמש ("ממתין"), וכל אחת דורשת פעולה אחרת:
//   א. הגשר לא קיבל אף דחיפת אימונים — האוטומציה ב-HAE לא רצה.
//   ב. יש אימונים בגשר, אך אף אחד אינו בסביבת האימון הזה.
//   ג. יש מועמד, אבל הוא הגיע בלי סדרת דופק — Include Workout Metrics כבוי.
//   ד. יש מועמד תקין שלא שויך אוטומטית (הליכה/ריצה/אימון קצר) — בחירה ידנית.
//   ה. הרשומה משויכת אך הגיעה בלי סדרה — ראה בגוף הפונקציה.
function _watchPullWhy(archiveTs) {
    const pool = StorageManager.getWatchWorkouts() || [];
    // ה. הרשומה **כבר משויכת** אך חסרה סדרה. בלי הענף הזה ההודעה הייתה נופלת
    // לענף ב' ומדווחת "אף אחד אינו בסביבת האימון הזה" — שקר גמור, כי המקור
    // משויך; מה שחסר הוא הסדרה שבו. _watchCandidates מסנן משויכים, ולכן
    // הענף חייב לקדום לו.
    const entry = (StorageManager.getArchive() || []).find(a => a.timestamp === archiveTs);
    if (entry && entry.watch && entry.watch.srcId) {
        return `האימון מ-${_watchWhen(entry.watch.end)} משויך אך הגיע בלי סדרת דופק — הדלק "Include Workout Metrics" ב-HAE`;
    }
    if (!pool.length) {
        return 'הגשר לא קיבל אף דחיפת אימונים — בדוק את אוטומציית "GymPro workouts" ב-HAE';
    }
    const cands = _watchCandidates({ timestamp: archiveTs });
    if (!cands.length) {
        const last = pool.reduce((a, b) => ((a.end || 0) > (b.end || 0) ? a : b));
        return `בגשר ${pool.length} אימונים, האחרון ${_watchWhen(last.end)} — אף אחד אינו בסביבת האימון הזה`;
    }
    const c = cands[0].rec;
    if (!(Array.isArray(c.hrSeries) && c.hrSeries.length)) {
        return `האימון מ-${_watchWhen(c.end)} הגיע בלי סדרת דופק — הדלק "Include Workout Metrics" ב-HAE`;
    }
    return `יש מועמד מ-${_watchWhen(c.end)} — בחר אותו מרשימת המועמדים בכרטיס`;
}

// pullWatchNow — משיכה ידנית לאימון מסוים, מתוך כרטיס המדדים.
// שלוש התנהגויות שמבדילות אותה מהמעקב האוטומטי: היא **לא נחסמת** ע"י throttle,
// היא **מדווחת סיבה** כשלא הגיע כלום, והיא **מחיה את המעקב** אם כבר ויתר.
async function pullWatchNow(archiveTs) {
    haptic('light');
    if (!StorageManager.isHealthBridgeOn() || !StorageManager.getHealthBridge().url) {
        showAlert('גשר ה-Health כבוי או לא מוגדר — הגדרות → "גשר Apple Health".');
        return;
    }
    if (!StorageManager.isHealthPullWorkouts()) {
        showAlert('המתג "משוך גם אימוני שעון" כבוי — הדלק אותו בהגדרות → "גשר Apple Health".');
        return;
    }
    const seriesOf = ts => {
        const e = (StorageManager.getArchive() || []).find(a => a.timestamp === ts);
        return !!(e && e.watch && _watchComplete(e.watch));
    };
    const had = seriesOf(archiveTs);

    showCloudToast('מושך מהגשר…', true, 'pending');
    _healthSyncLast = 0;                       // לחיצה ידנית אינה נחסמת ע"י throttle
    const ok = await syncHealthNutrition(false, true);
    _refreshOpenMetricsPanes();
    if (!ok) { showCloudToast(_healthSyncErr || 'המשיכה נכשלה', false); return; }

    if (seriesOf(archiveTs)) {
        showCloudToast(had ? 'הנתונים כבר מעודכנים' : 'נתוני השעון התקבלו', true);
        return;
    }
    showCloudToast(_watchPullWhy(archiveTs), true);
    startWatchAutoPull(archiveTs);             // חלון מעקב חדש — הלחיצה אינה ירייה בודדת
}

// pullHealthNow — משיכה ידנית גלובלית מההגדרות (שינה + אימונים + תזונה).
function pullHealthNow() {
    haptic('light');
    _healthSyncLast = 0;
    return syncHealthNutrition(true).then(() => startWatchAutoPull());
}

// _refreshMetricsPane — מרנדר מחדש את לשונית המדדים בכל מסך שבו היא פתוחה.
// ה-timestamp של האימון שהלשונית מציגה נשמר על האלמנט עצמו (data-ts), כדי
// שרענון אחרי משיכה לא ידרוס לשונית שמציגה אימון אחר.
function _refreshMetricsPane(archiveTs) {
    const entry = StorageManager.getArchive().find(a => a.timestamp === archiveTs);
    if (!entry) return;
    ['sum-tab-metrics', 'arch-tab-metrics'].forEach(id => {
        const el = document.getElementById(id);
        if (el && String(el.dataset.ts || '') === String(archiveTs)) el.innerHTML = buildMetricsPaneHTML(entry);
    });
}
function _refreshOpenMetricsPanes() {
    ['sum-tab-metrics', 'arch-tab-metrics'].forEach(id => {
        const el = document.getElementById(id);
        const ts = el && parseInt(el.dataset.ts, 10);
        if (!ts) return;
        const entry = StorageManager.getArchive().find(a => a.timestamp === ts);
        if (entry) el.innerHTML = buildMetricsPaneHTML(entry);
    });
}

/* ─── רינדור לשונית "מדדים" ──────────────────────────────────────────────── */

function _fmtClock(sec) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function _fmtHm(ts) {
    return new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
}

// _watchChartHtml — גרף נרות בסגנון מסך ה-Fitness: נר לכל מקטע דגימה, מהמינימום
// עד המקסימום שלו, בצבע האזור שאליו נופל הממוצע. פערי דגימה נשארים ריקים.
function _watchChartHtml(series, bounds) {
    if (!Array.isArray(series) || series.length < 2) return '';
    const W = 300, H = 46, PAD = 3;
    let lo = Infinity, hi = -Infinity;
    series.forEach(p => { if (p[1] < lo) lo = p[1]; if (p[3] > hi) hi = p[3]; });
    if (!(hi > lo)) return '';
    lo = Math.max(30, lo - 4); hi = hi + 4;
    const span = series[series.length - 1][0] - series[0][0] || 1;
    const t0 = series[0][0];
    const y = bpm => +(H - ((bpm - lo) / (hi - lo)) * (H - PAD)).toFixed(1);
    const zoneOf = bpm => !bounds ? 1 : bpm < bounds[0] ? 1 : bpm < bounds[1] ? 2 : bpm < bounds[2] ? 3 : bpm < bounds[3] ? 4 : 5;
    const bw = Math.max(1.4, Math.min(3, (W - 6) / series.length * 0.62));
    const rects = series.map(p => {
        const x = +(PAD + ((p[0] - t0) / span) * (W - 6 - bw)).toFixed(1);
        const yTop = y(p[3]);
        const h = Math.max(2, +(y(p[1]) - yTop).toFixed(1));
        return `<rect class="c z${zoneOf(p[2])}" x="${x}" y="${yTop}" width="${bw.toFixed(1)}" height="${h}" rx="${(bw / 2).toFixed(1)}"></rect>`;
    }).join('');
    return `<svg class="hrchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="גרף דופק לאורך האימון">${rects}</svg>`;
}

function _watchZonesHtml(zoneSec, bounds) {
    if (!Array.isArray(zoneSec) || !bounds) return '';
    const total = zoneSec.reduce((a, b) => a + b, 0);
    if (!total) return '';
    const ranges = [`<${bounds[0]}`, `${bounds[0]}–${bounds[1] - 1}`, `${bounds[1]}–${bounds[2] - 1}`,
                    `${bounds[2]}–${bounds[3] - 1}`, `${bounds[3]}+`];
    const rows = zoneSec.map((sec, i) => {
        const pct = Math.round((sec / total) * 100);
        return `<div class="zrow${sec ? '' : ' off'}">
            <span class="zn zn${i + 1}">Z${i + 1}</span>
            <span class="zt">${sec ? `<i class="z${i + 1}" style="width:${Math.max(pct, 2)}%"></i>` : ''}</span>
            <span class="zv">${_fmtClock(sec)}</span>
            <span class="zr">${ranges[i]}</span>
        </div>`;
    }).join('');
    return `<div class="wc-zones">
        <div class="wc-zlabel"><span class="a">אזורי דופק</span><span class="b">${_fmtClock(total)}</span></div>
        <div class="zrows">${rows}</div>
    </div>`;
}

// _watchPaceTxt — קצב (דק׳/ק״מ) לריצה והליכה, מהירות (קמ״ש) לרכיבה. מחושב
// ממרחק ומשך, ולכן קיים רק כששניהם קיימים. מחזיר [ערך, תווית] או null.
function _watchPaceTxt(w) {
    const km = Number(w && w.distanceKm), min = Number(w && w.durMin);
    if (!(km > 0) || !(min > 0)) return null;
    const t = String(w.wType || '').toLowerCase();
    const isRide = /cycl|bike|ride|אופני/.test(t);
    if (isRide) return [(km / (min / 60)).toFixed(1), 'קמ״ש'];
    const paceMin = min / km;
    const mm = Math.floor(paceMin), ss = Math.round((paceMin - mm) * 60);
    return [`${mm}:${String(ss).padStart(2, '0')}`, 'דק׳/ק״מ'];
}

// _watchCardHtml — כרטיס נתוני השעון. אריח בלי נתון פשוט אינו מוצג.
function _watchCardHtml(entry) {
    const w = entry.watch;
    if (!w) return _watchEmptyHtml(entry);
    const tiles = [];
    if (w.hrAvg)       tiles.push(['v-hr', w.hrAvg, 'דופק ממוצע']);
    if (w.hrMax)       tiles.push(['v-hr', w.hrMax, 'דופק מרבי']);
    if (w.activeKcal)  tiles.push(['v-cal', w.activeKcal, 'קק״ל פעילות']);
    if (w.hrRecovery1) tiles.push(['v-rec', w.hrRecovery1, 'התאוששות ׳1']);
    if (w.distanceKm)  tiles.push(['v-dist', w.distanceKm, 'ק״מ']);
    const _pace = _watchPaceTxt(w);
    if (_pace) tiles.push(['v-pace', _pace[0], _pace[1]]);
    const tilesHtml = tiles.length
        ? `<div class="wc-grid" style="grid-template-columns:repeat(${tiles.length},1fr)">${
            tiles.map(t => `<div class="wc-m"><div class="v ${t[0]}">${t[1]}</div><div class="k">${t[2]}</div></div>`).join('')
          }</div>` : '';
    const chart = _watchChartHtml(w.hrSeries, w.zoneBounds);
    const chartHtml = chart ? `<div class="wc-zones">
            <div class="wc-zlabel"><span class="a">דופק לאורך האימון</span><span class="b">${w.hrMax || ''}</span></div>
            ${chart}
            <div class="hrx"><span>${_fmtHm(w.start)}</span><span>${_fmtHm(w.end)}</span></div>
        </div>` : '';
    const metaBits = [w.wType, `${_fmtHm(w.start)}–${_fmtHm(w.end)}`, `${w.durMin} דק׳`].filter(Boolean);
    return `<div class="wc">
        <div class="wc-head">
            <span class="wc-title">נתוני שעון</span>
            <span class="wc-pill">${w.linkedBy === 'manual' ? 'שויך ידנית' : 'Apple Watch'}</span>
        </div>
        ${tilesHtml}${chartHtml}${_watchZonesHtml(w.zoneSec, w.zoneBounds)}
        <div class="wc-meta">${escapeHtml(metaBits.join(' · '))}
            <span class="wc-meta-acts">${_watchPartial(w)
                ? `<button class="wc-btn wc-btn--link" onclick="runBusy(this, 'מושך…', pullWatchNow, ${entry.timestamp})">משוך עכשיו</button>` : ''}
                <button class="wc-btn wc-btn--link" onclick="unlinkWatchWorkout(${entry.timestamp})">בטל שיוך</button>
            </span>
        </div>
    </div>`;
}

// _watchEmptyHtml — אין עדיין נתוני שעון: הסבר + משיכה ידנית + מועמדים לשיוך.
function _watchEmptyHtml(entry) {
    const cands = _watchCandidates(entry);
    const candHtml = cands.length ? `<div class="wc-cands">
        <div class="wc-cands-t">אימוני שעון בסביבת האימון</div>
        ${cands.map(c => `<button class="wc-cand" onclick="linkWatchWorkout(${entry.timestamp},'${c.rec.id}')">
            <span class="wc-cand-i">
                <span class="n">${escapeHtml(c.rec.wType || 'אימון')}</span>
                <span class="d">${_fmtHm(c.rec.start)}–${_fmtHm(c.rec.end)} · ${c.rec.durMin} דק׳${
                    c.rec.hrAvg ? ` · ${c.rec.hrAvg}/${c.rec.hrMax || '—'}` : ''}${
                    c.rec.activeKcal ? ` · ${c.rec.activeKcal} קק״ל` : ''}</span>
            </span>
            <span class="wc-cand-g">פער ׳${Math.round(c.gap / 60000)}</span>
        </button>`).join('')}
    </div>` : '';
    // מצב "מחפש…" — מעקב אוטומטי פעיל לאימון הזה. עד v19.13.7 הכפתור הידני היה
    // **מוסתר** במצב הזה ("הוא מציע מה שכבר קורה") — אבל המעקב שקט ומוגבל בזמן,
    // ואחרי אקספורט ידני ב-HAE המשתמש רוצה לבדוק עכשיו, לא בטיק הבא. הכפתור גלוי.
    const polling = _watchPollTs === entry.timestamp && !!_watchPollTimer;
    return `<div class="wc wc--empty">
        <div class="wc-head"><span class="wc-title">נתוני שעון</span>
            <span class="wc-pill">${polling ? 'מחפש<span class="wc-dots"><i></i><i></i><i></i></span>' : 'ממתין'}</span></div>
        <div class="wc-empty-txt">${polling
            ? 'ממתין לסיכום מ-Apple Watch. אוטומציית סוף-האימון דוחפת אותו לגשר כחצי דקה אחרי הסיום, והאפליקציה בודקת שוב מעצמה במשך 45 דקות — גם אם תעבור למסך אחר.'
            : 'טרם התקבל סיכום מ-Apple Watch לאימון הזה. הנתונים מגיעים דרך גשר ה-Health בייצוא הבא — בדרך כלל תוך דקות מרגע פתיחת הטלפון. "משוך עכשיו" בודק מיד ומדווח מה נמצא בגשר.'}</div>
        <div class="wc-actions">
            <button class="wc-btn wc-btn--primary" onclick="runBusy(this, 'מושך…', pullWatchNow, ${entry.timestamp})">משוך עכשיו</button>
        </div>
        ${candHtml}
    </div>`;
}

// _watchCandidates — אימוני שעון לא-משויכים סביב האימון, לפי קרבת זמן הסיום.
function _watchCandidates(entry) {
    const endTs = entry.timestamp;
    return StorageManager.getWatchWorkouts()
        .filter(w => w && !w.linkedTs && Math.abs(w.end - endTs) <= 6 * 3600000)
        .map(rec => ({ rec, gap: Math.abs(rec.end - endTs) }))
        .sort((a, b) => a.gap - b.gap).slice(0, 4);
}

// READINESSFREEZE-START — בלוק טהור, נבדק ב-test/readiness-freeze.test.js (אל תסיר את הסמנים)
/* ═══ הקפאת מוכנות הבוקר ברשומת האימון ══════════════════════════════════════
 * ה-RHR וה-HRV מ-Apple Health ממשיכים להתעדכן לאורך היום, ולכן חישוב **חי** של
 * מוכנות ליום נתון אינו יציב עד סופו. שתי שליפות באותו ערב החזירו 78 ("מוכן")
 * ו-65 ("בינוני") — שני צדי הסף 66, כלומר שתי מסקנות אימוניות שונות מאותו נתון
 * גולמי. הרצועה היא מה שמתיר למאמן להסביר ביצוע חלש, ולכן הפער אינו קוסמטי.
 *
 * הפתרון: מרגע שנשמר אימון — הציון **נחרת** ברשומה ואינו משתנה שוב. כל צרכן
 * (כרטיס, ייצוא פרומפטים, {recovery}, סיכום מחדש) קורא משם. חישוב חי מותר אך
 * ורק כשאין רשומת אימון.
 *
 * ⚠️ הרשומה נחרתת **רק** כשבאמת התקבל ציון (לא building, לא null) — אחרת
 * הניסיון חייב לחזור. דגל "טופל" על רשומה שלא טופלה נועל אותה לנצח.
 * ⚠️ אחסון: אין undefined (Firestore דוחה) ואין מערך בתוך מערך — שורות המדדים
 * הן מערך של אובייקטים שטוחים.
 * ═════════════════════════════════════════════════════════════════════════*/
const RD_SNAP_VER = 1;

// _rdRow — שורת מדד לאחסון: רק מפתחות שקיימים בפועל. 'שינה' מגיעה בלי val
// (ה-delta שלה הוא המשך עצמו) ו'טמפ׳' בלי base — והיעדרם הוא נתון, לא חוסר.
function _rdRow(d) {
    const row = { label: String(d.label || ''), delta: String(d.delta == null ? '' : d.delta),
                  dir: d.dir === 'up' ? 'up' : 'down' };
    if (d.valTxt  != null) row.val  = String(d.valTxt);
    if (d.baseTxt != null) row.base = String(d.baseTxt);
    return row;
}

// _rdUnrow — ההיפוך: חזרה לצורה ש-computeReadiness מחזיר (valTxt/baseTxt).
function _rdUnrow(r) {
    const d = { label: r.label, delta: r.delta, dir: r.dir };
    if (r.val  != null) d.valTxt  = r.val;
    if (r.base != null) d.baseTxt = r.base;
    return d;
}

// _rdDriversLine — שורת המניעים לפרומפט. הדלתא נכתבת תמיד לצד **הבסיס שממנו
// היא נגזרה** (baseTxt), ומאותה שליפה שנתנה את הערך. "+26ms מול baseline" לבדו
// אילץ את הקורא לנחש מיהו אותו baseline — ובפועל הוא נוחש מול מספר אחר שהופיע
// בהמשך הפסקה (ממוצע 30 יום), כך ש-85−62 "יצא" 26.
function _rdDriversLine(drivers) {
    if (!drivers || !drivers.length) return '';
    return drivers.map(d => {
        const raw = (d.valTxt != null) ? String(d.valTxt)
                  : ((d.val != null) ? `${d.val}${d.unit || ''}` : '');
        if (raw && d.baseTxt != null) return `${d.label} ${raw} (בסיס ${d.baseTxt} · ${d.delta})`;
        if (raw)                      return `${d.label} ${raw} (${d.delta})`;
        if (d.baseTxt != null)        return `${d.label} ${d.delta} (בסיס ${d.baseTxt})`;
        return `${d.label} ${d.delta}`;
    }).join(', ');
}

// _readinessSnapshot — התמונה המוקפאת. vitals נשמר במלואו (ולא רק שלושת
// המניעים) כדי שכל מי שמצטט ערך גולמי — הפרומפט כולל — יקרא ערך ובסיס
// **מאותה שליפה**. הייצוא כתב "HRV 85ms (+26ms מול baseline)" לצד baseline 62
// כי הערך והדלתא הגיעו משתי קריאות שונות; שמירה משותפת מייתרת את הפער.
function _readinessSnapshot(rd, night) {
    if (!rd || rd.building || rd.score == null) return null;
    const snap = {
        v: RD_SNAP_VER,
        score: rd.score,
        band: rd.band,
        used: rd.usedCount == null ? null : rd.usedCount,
        total: rd.totalCount == null ? null : rd.totalCount,
        missing: (rd.missingLabels || []).map(String),
        drivers: (rd.drivers || []).map(_rdRow),
        vitals: (rd.vitals || rd.drivers || []).map(_rdRow),
        date: (night && night.date) || null,
        sleepMin: (night && night.asleepMin > 0) ? night.asleepMin : null
    };
    return snap;
}

// _readinessThaw — הפשרה: { rd, night, frozen:true } בצורה שכל הצרכנים כבר
// מכירים, כדי שאף חזית לא תדע אם הנתון מוקפא או חי. הצבע נגזר מהציון (ולא
// נשמר) — ספים במקום אחד.
function _readinessThaw(snap) {
    if (!snap || snap.score == null) return null;
    const color = (typeof _rdColor === 'function') ? _rdColor(snap.score)
        : (snap.score >= 66 ? 'var(--success)' : snap.score >= 34 ? 'var(--warn)' : 'var(--danger)');
    const band = snap.band || ((typeof _rdBand === 'function') ? _rdBand(snap.score) : '');
    const rd = {
        score: snap.score, band, color, building: false,
        usedCount: snap.used, totalCount: snap.total,
        missingLabels: snap.missing || [],
        drivers: (snap.drivers || []).map(_rdUnrow),
        vitals: (snap.vitals || snap.drivers || []).map(_rdUnrow)
    };
    return { rd, night: { date: snap.date, asleepMin: snap.sleepMin || 0 }, frozen: true };
}
// READINESSFREEZE-END

// _rdNights — לילות המוכנות דרך שכבת הקיבוע. מקור אחד עם מסך השינה: מי
// שקורא את StorageManager.getSleepDaily() ישירות יקבל ויטלים טריים ויציג
// ציון אחר מהכרטיס שלצידו.
function _rdNights() {
    if (typeof _readinessNights === 'function') return _readinessNights();
    return (typeof StorageManager !== 'undefined' && typeof StorageManager.getSleepDaily === 'function')
        ? StorageManager.getSleepDaily() : [];
}


// _readinessFreezeInto — חריתת התמונה על הרשומה, פעם אחת. כותב גם לאובייקט
// שבזיכרון (כדי שהקריאה הנוכחית כבר תראה מוקפא) וגם לארכיון.
function _readinessFreezeInto(entry, rd, night) {
    if (!entry || !entry.timestamp || entry.readiness) return null;
    const snap = _readinessSnapshot(rd, night);
    if (!snap) return null;                 // אין ציון → אין חריתה, הניסיון יחזור
    entry.readiness = snap;
    try {
        if (typeof StorageManager !== 'undefined' && typeof StorageManager.updateArchiveEntry === 'function') {
            StorageManager.updateArchiveEntry(entry.timestamp, { readiness: snap });
        }
    } catch (e) {}
    return snap;
}

// _readinessCardHtml — המוכנות של בוקר האימון, מאותו מנוע שמזין את מסך השינה.
// _readinessFor — מוכנות הבוקר של יום האימון: { rd, night, frozen } או null.
// מקור אחד לכרטיס ולטקסט ההעתקה — שתי חזיתות שסטו זו מזו הן באג מחכה לקרות.
// רשומה שיש לה readiness מוקפא מוחזרת ממנו, תמיד. רשומה ישנה בלי הקפאה
// מחושבת פעם אחת ונחרתת — ומאותו רגע היא יציבה כמו כל השאר.
function _readinessFor(entry) {
    if (!entry) return null;
    const frozen = _readinessThaw(entry.readiness);
    if (frozen) return frozen;
    if (typeof _readinessAt !== 'function') return null;
    const nights = _rdNights();
    if (!nights.length) return null;
    const dstr = (typeof _blLocalDateStr === 'function') ? _blLocalDateStr(new Date(entry.timestamp)) : null;
    const idx = dstr ? nights.findIndex(n => n && n.date === dstr) : -1;
    if (idx < 0) return null;
    let day;
    try { day = _readinessAt(nights, idx); } catch (e) { return null; }
    if (!day || !day.rd || day.rd.building || day.rd.score == null) return null;
    // הרשומה נחרתת כשהציון היומי נחרת — לא לפני. עד אז היא קוראת את הציון
    // הזמני, ומדד שעוד יגיע עשוי להזיז אותו; מרגע הקיבוע הוא נעצר לתמיד.
    if (day.frozen) _readinessFreezeInto(entry, day.rd, day.night);
    return { rd: day.rd, night: day.night, frozen: day.frozen };
}

// _readinessAtSave — התמונה שנחרתת ברגע שמירת האימון. prev שומר על הקפאה
// קיימת, כמו nutritionalState: שמירה חוזרת של אותו אימון לא מייצרת ציון חדש.
// אם הציון היומי עוד לא נחרת (מדד חסר, והיום לא נסגר) הרשומה נשמרת בלי ציון,
// והיא תיחרת בקריאה הראשונה שאחרי הקיבוע היומי. **הרשומה והיום נחרתים יחד.**
function _readinessAtSave(ts, prev) {
    if (prev && prev.readiness) return prev.readiness;
    const found = _readinessFor({ timestamp: ts });
    return (found && found.frozen) ? _readinessSnapshot(found.rd, found.night) : null;
}

function _readinessCardHtml(entry) {
    const found = _readinessFor(entry);
    if (!found) return '';
    const { rd, night: n } = found;
    // הגלולה שבראש הכרטיס והצ׳יפ של המניע "שינה" נושאים את אותו משך בדיוק
    // (ה-delta של המניע הוא _slFmtDur(asleepMin) עצמו) — שני צ׳יפים זהים.
    // הגלולה יורדת כשהמניע מוצג, ונשארת כשהוא אינו בשלושת החזקים, כדי שמשך
    // השינה לא ייעלם מהכרטיס. אותו כלל בדיוק כמו בטקסט ההעתקה.
    const sleepDriver = (rd.drivers || []).some(d => d && d.label === 'שינה');
    const sleepTxt = (!sleepDriver && typeof _slFmtDur === 'function' && n.asleepMin > 0)
        ? `שינה ${_slFmtDur(n.asleepMin)}` : '';
    // צ׳יפ דו-שורתי: הקריאה של הבוקר והסטייה למעלה, החציון האישי שמולו היא נמדדת
    // בשורת מטא דהויה מתחת. מניע בלי baseTxt (טמפ׳ עור — ה-delta שלה כבר מודד
    // סטייה מ-baseline של Apple) נשאר גלולה חד-שורתית.
    const chips = (rd.drivers || []).map(d => {
        const val = d.valTxt ? `<span class="vl">${escapeHtml(String(d.valTxt))}</span>` : '';
        const top = `<span class="top">${escapeHtml(d.label)} ${val}<span class="ar">${escapeHtml(d.delta)}</span></span>`;
        if (!d.baseTxt) return `<span class="wc-chip ${d.dir}">${top}</span>`;
        return `<span class="wc-chip wc-chip--2l ${d.dir}">${top}
            <span class="btm">בסיס ${escapeHtml(String(d.baseTxt))}</span></span>`;
    }).join('');
    const pct = Math.max(0, Math.min(100, rd.score));
    return `<div class="wc">
        <div class="wc-head"><span class="wc-title">מוכנות הבוקר</span>${
            sleepTxt ? `<span class="wc-pill">${sleepTxt}</span>` : ''}</div>
        <div class="rd">
            <div class="rd-ring" style="background:conic-gradient(${rd.color} 0 ${pct}%, var(--surface-4) ${pct}% 100%)">
                <span>${rd.score}</span>
            </div>
            <div class="rd-txt">
                <div class="a">${rd.band}</div>
                <div class="b">מבוסס על ${rd.usedCount} מתוך ${rd.totalCount} מדדים</div>
            </div>
        </div>
        ${chips ? `<div class="wc-chips">${chips}</div>` : ''}
    </div>`;
}

// _contextCardHtml — הקשר האימון: מצב תזונתי בזמנו, ומשקל אחרון עד אותו יום.
// _contextRows — הקשר האימון כזוגות [תווית, ערך]. מקור אחד לכרטיס ולטקסט.
function _contextRows(entry) {
    const rows = [];
    if (!entry) return rows;
    const nutri = (typeof _nutriStateLabel === 'function') ? _nutriStateLabel(entry) : '';
    if (nutri && nutri !== '—') rows.push(['מצב תזונתי', nutri]);
    try {
        const dstr = (typeof _blLocalDateStr === 'function') ? _blLocalDateStr(new Date(entry.timestamp)) : null;
        const log = StorageManager.getBodyLog().filter(e => e && e.weight && (!dstr || e.date <= dstr))
            .sort((a, b) => a.date < b.date ? -1 : 1);
        const last = log[log.length - 1];
        if (last) rows.push(['משקל אחרון', `${last.weight} ק״ג`]);
    } catch (e) {}
    return rows;
}

function _contextCardHtml(entry) {
    const rows = _contextRows(entry);
    if (!rows.length) return '';
    return `<div class="wc">${rows.map(r =>
        `<div class="krow"><span>${r[0]}</span><span class="kv">${escapeHtml(String(r[1]))}</span></div>`).join('')}</div>`;
}

// METRICSTEXT-START — בלוק טהור, נבדק ב-test/metrics-text.test.js (אל תסיר את הסמנים)
// watchSummaryLine — שורות נתוני השעון לטקסט ההעתקה. מכסה את אותם שדות שהכרטיס
// מציג: סוג/משך, שלושת ערכי הדופק, שתי הקלוריות, התאוששות, ואזורי הדופק עם
// הטווחים שלהם. אזור שקיבל זמן כלשהו נכנס — גם 8 שניות הן מדידה, לא רעש
// (הסף הקודם של 30ש' השמיט מהעתקה זמן שהמסך כן הציג).
function watchSummaryLine(entry) {
    const w = entry && entry.watch;
    if (!w) return '';
    const bits = [];
    if (w.wType)       bits.push(String(w.wType));
    if (w.durMin)      bits.push(`${w.durMin} דק׳`);
    if (w.hrAvg)       bits.push(`דופק ממוצע ${w.hrAvg}`);
    if (w.hrMax)       bits.push(`מרבי ${w.hrMax}`);
    if (w.hrMin)       bits.push(`מזערי ${w.hrMin}`);
    if (w.activeKcal)  bits.push(`${w.activeKcal} קק"ל פעילות`);
    if (w.totalKcal)   bits.push(`${w.totalKcal} קק"ל סה"כ`);
    if (w.hrRecovery1) bits.push(`התאוששות ׳1 ${w.hrRecovery1}`);
    if (w.distanceKm)  bits.push(`${w.distanceKm} ק"מ`);
    const pace = (typeof _watchPaceTxt === 'function') ? _watchPaceTxt(w) : null;
    if (pace)          bits.push(`${pace[0]} ${pace[1]}`);
    const lines = [];
    if (bits.length) lines.push(`שעון: ${bits.join(' · ')}`);
    const zl = _watchZonesLine(w);
    if (zl) lines.push(zl);
    return lines.join('\n');
}

// _watchZonesLine — "אזורי דופק: Z1 <128 39:34 · Z2 128–139 00:08". הטווחים
// נגזרים מ-zoneBounds בדיוק כמו בכרטיס, כדי שהמספרים בהעתקה יהיו ניתנים לפענוח
// בלי המסך שלצידם.
function _watchZonesLine(w) {
    if (!w || !Array.isArray(w.zoneSec) || !Array.isArray(w.zoneBounds)) return '';
    const b = w.zoneBounds;
    const ranges = [`<${b[0]}`, `${b[0]}–${b[1] - 1}`, `${b[1]}–${b[2] - 1}`, `${b[2]}–${b[3] - 1}`, `${b[3]}+`];
    const parts = w.zoneSec.map((sec, i) => sec > 0 ? `Z${i + 1} ${ranges[i]} ${_fmtClock(sec)}` : null).filter(Boolean);
    return parts.length ? `אזורי דופק: ${parts.join(' · ')}` : '';
}

// _readinessSummaryLine / _contextSummaryLine — אותם נתונים של כרטיסי "מוכנות
// הבוקר" ו"הקשר", כשורת טקסט.
function _readinessSummaryLine(entry) {
    const found = _readinessFor(entry);
    if (!found) return '';
    const { rd, night: n } = found;
    const bits = [`${rd.score} (${rd.band})`];
    // המניע "שינה" נושא כ-delta את המשך עצמו (_slFmtDur(asleepMin) ב-computeReadiness),
    // ולכן הוא והמשך שנכתב מ-night הם אותו נתון. כשהמניע קיים הוא הזוכה — הוא
    // מביא איתו גם את הבסיס; רק בהיעדרו נכתב המשך מ-night, כדי שלא ייעלם.
    const sleepDriver = (rd.drivers || []).some(d => d && d.label === 'שינה');
    if (!sleepDriver && typeof _slFmtDur === 'function' && n && n.asleepMin > 0) {
        bits.push(`שינה ${_slFmtDur(n.asleepMin)}`);
    }
    // אותם נתונים שהצ׳יפ מציג — קריאה, בסיס וסטייה. הסטייה לבדה ("+6ms") היא
    // מספר חסר-הקשר לכל מי שאינו זוכר את החציון האישי שלו בעל-פה.
    (rd.drivers || []).forEach(d => {
        if (!d || !d.label) return;
        if (d.baseTxt && d.valTxt) { bits.push(`${d.label} ${d.valTxt} (בסיס ${d.baseTxt} · ${d.delta})`); return; }
        if (d.baseTxt)             { bits.push(`${d.label} ${d.delta} (בסיס ${d.baseTxt})`); return; }
        bits.push(`${d.label} ${d.delta}`);
    });
    return `מוכנות הבוקר: ${bits.join(' · ')}`;
}

function _contextSummaryLine(entry) {
    const rows = _contextRows(entry);
    return rows.length ? rows.map(r => `${r[0]}: ${r[1]}`).join(' · ') : '';
}

// buildMetricsSummaryText — גוש "מדדי האימון" לטקסט ההעתקה: שלושת הכרטיסים
// שהמשתמש רואה בלשונית "מדדים" (שעון · מוכנות · הקשר). מקור אחד לכל יעדי
// ההעתקה — סיום אימון, רשומת ארכיון, העתקה מרובה והעתקה לפי טווח.
function buildMetricsSummaryText(entry) {
    const lines = [watchSummaryLine(entry), _readinessSummaryLine(entry), _contextSummaryLine(entry)]
        .filter(Boolean);
    return lines.length ? '=== מדדי האימון ===\n' + lines.join('\n') : '';
}
// METRICSTEXT-END

// buildMetricsPaneHTML — לשונית "מדדים", משותפת למסך הסיכום ולפרטי אימון בארכיון.
function buildMetricsPaneHTML(entry) {
    if (!entry) return '';
    return _watchCardHtml(entry) + _readinessCardHtml(entry) + _contextCardHtml(entry);
}

/* ─── הגדרות אזורי דופק ──────────────────────────────────────────────────── */

// renderHrZoneSettings — גוף קבוצת ההגדרות: במצב אוטומטי מוצגים הגבולות
// המחושבים וממה נגזרו; במצב ידני — ארבעה שדות להזנה.
function renderHrZoneSettings() {
    const host = document.getElementById('hrz-body');
    const tg = document.getElementById('hrz-auto-toggle');
    if (!host) return;
    const z = StorageManager.getHrZones();
    if (tg) tg.checked = z.auto;

    if (z.auto) {
        const zb = _hrZoneBounds();
        if (!zb) {
            const age = (StorageManager.getBodyProfile() || {}).age;
            host.innerHTML = `<div class="ai-security-note" style="padding:0;">
                ${!age ? 'חסר גיל בפרופיל הגוף — בלעדיו אי אפשר לגזור דופק מרבי. מלא אותו בהגדרות → פרופיל גוף, או כבה את החישוב האוטומטי והזן את הגבולות ידנית.'
                       : 'טרם נאסף דופק מנוחה מגשר ה-Health. הגבולות יחושבו אחרי הלילה הראשון, או שאפשר לכבות את החישוב האוטומטי ולהזין ידנית.'}
            </div>`;
            return;
        }
        const labels = ['Z2', 'Z3', 'Z4', 'Z5'];
        const pcts = ['60%', '70%', '80%', '90%'];
        host.innerHTML = `
            <div class="zrows">${zb.bounds.map((b, i) => `<div class="zrow">
                <span class="zn zn${i + 2}">${labels[i]}</span>
                <span style="flex:1;font-size:var(--fs-sm);color:var(--text-dim);font-weight:700;">מ-${pcts[i]} רזרבה</span>
                <span class="zv">${b}</span>
            </div>`).join('')}</div>
            <div class="ai-security-note" style="padding:0;margin-top:10px;">דופק מנוחה ${zb.restHr} · דופק מרבי ${zb.maxHr}</div>`;
    } else {
        const b = z.bounds || [];
        const labels = [['Z2', 'סף אזור 2'], ['Z3', 'סף אזור 3'], ['Z4', 'סף אזור 4'], ['Z5', 'סף אזור 5']];
        host.innerHTML = labels.map((l, i) => `<div class="stg-ai-field">
            <label class="stg-ai-label">${l[1]} (BPM)</label>
            <input type="number" inputmode="numeric" id="hrz-b${i}" class="stg-ai-input" value="${b[i] != null ? b[i] : ''}" placeholder="למשל ${[128, 140, 153, 165][i]}">
        </div>`).join('');
    }
}

function toggleHrZoneAuto() {
    const tg = document.getElementById('hrz-auto-toggle');
    const z = StorageManager.getHrZones();
    z.auto = !!(tg && tg.checked);
    StorageManager.saveHrZones(z);
    renderHrZoneSettings();
    haptic('light');
}

function saveHrZoneSettings() {
    const tg = document.getElementById('hrz-auto-toggle');
    const auto = !!(tg && tg.checked);
    const z = StorageManager.getHrZones();
    z.auto = auto;
    if (!auto) {
        const vals = [0, 1, 2, 3].map(i => {
            const el = document.getElementById('hrz-b' + i);
            const v = el ? parseInt(el.value, 10) : NaN;
            return isNaN(v) ? null : v;
        });
        if (vals.some(v => v == null)) { showAlert('יש למלא את ארבעת הגבולות.'); return; }
        if (vals.some(v => v < 60 || v > 230)) { showAlert('גבול דופק לא תקין (60–230).'); return; }
        for (let i = 1; i < 4; i++) {
            if (vals[i] <= vals[i - 1]) { showAlert('הגבולות חייבים לעלות: Z2 < Z3 < Z4 < Z5.'); return; }
        }
        z.bounds = vals;
    }
    StorageManager.saveHrZones(z);
    if (typeof FirebaseManager !== 'undefined') {
        FirebaseManager.saveConfigToCloud().catch(() => {});
    }
    renderHrZoneSettings();
    haptic('success');
    showAlert('אזורי הדופק נשמרו. אימונים קיימים שומרים את הגבולות שלפיהם חושבו.');
}

// ─── גשר אפל-ווטש ────────────────────────────────────────────────────────────
function toggleWatchBridge()      { toggleBridge('watch'); }
function saveWatchBridgeSettings(){ saveBridgeSettings('watch'); }
function updateWatchBridgeStatus(){ updateBridgeStatus('watch'); }
// הפעלה/כיבוי מיידי של ההאזנה — משותף למתג ולשמירת ההגדרות




// ─── פרופיל גוף (TDEE) ───────────────────────────────────────────────────────
function saveBodyProfileSettings() {
    const sex = (document.getElementById('bp-sex-input') || {}).value || '';
    const ageRaw = (document.getElementById('bp-age-input') || {}).value || '';
    const hRaw = (document.getElementById('bp-height-input') || {}).value || '';
    const activity = (document.getElementById('bp-activity-input') || {}).value || 'moderate';
    const age = ageRaw === '' ? null : parseInt(ageRaw, 10);
    const height = hRaw === '' ? null : parseFloat(hRaw);
    if (age != null && (!(age > 0) || age > 120)) { showAlert('גיל לא תקין.'); return; }
    if (height != null && (!(height > 80) || height > 250)) { showAlert('גובה לא תקין (ס"מ).'); return; }
    StorageManager.saveBodyProfile({ sex, age, height, activity });
    if (typeof FirebaseManager !== 'undefined') {
        FirebaseManager.saveConfigToCloud()
            .then(ok => notifyCloudSaveFailure(ok, 'config', 'גיבוי פרופיל לענן'))
            .catch(() => {});
    }
    if (typeof _renderTdeeCard === 'function') _renderTdeeCard();
    showAlert('פרופיל הגוף נשמר!');
}

function updateBodyProfileStatus() {
    const p = StorageManager.getBodyProfile();
    const set = (id, v) => { const el = document.getElementById(id); if (el && (el.value === '' || el.value == null)) el.value = v; };
    if (p.sex) set('bp-sex-input', p.sex);
    if (p.age != null) set('bp-age-input', p.age);
    if (p.height != null) set('bp-height-input', p.height);
    const act = document.getElementById('bp-activity-input');
    if (act && p.activity) act.value = p.activity;
}

/**
 * importNutritionFromGmail — מושך את ייצוא ה-MyFitnessPal האחרון דרך הגשר,
 * מאחסן את הנתונים היומיים ומרענן את כרטיס התזונה במסך Composition.
 */
async function importNutritionFromGmail() {
    if (!StorageManager.isMfpBridgeOn()) {
        showAlert('גשר MFP כבוי — הפעל אותו בהגדרות → "ייבוא תזונה (MyFitnessPal)".');
        return;
    }
    const { url, token } = StorageManager.getMfpBridge();
    if (!url) {
        showAlert('יש להגדיר קודם את כתובת הגשר (Apps Script) בהגדרות → "ייבוא תזונה".');
        if (typeof openSettings === 'function') openSettings();
        return;
    }
    haptic('light');
    showCloudToast('מושך תזונה מ-Gmail…', true, 'pending');
    try {
        // JSONP במקום fetch — Apps Script עושה redirect ל-googleusercontent ללא
        // כותרות CORS, כך ש-fetch חוצה-מקור תמיד נכשל. <script> אינו כפוף ל-CORS.
        const data = await _jsonpRequest(url, token);
        if (!data || data.ok !== true) {
            const msgs = {
                BAD_TOKEN:        'token שגוי — בדוק את ההגדרות.',
                NO_EXPORT_EMAIL:  'לא נמצא מייל ייצוא מ-MyFitnessPal.',
                NO_DOWNLOAD_LINK: 'לא נמצא קישור הורדה במייל.',
                LINK_EXPIRED:     'קישור ההורדה פג תוקף — בקש ייצוא חדש ב-MyFitnessPal.',
                NO_NUTRITION_CSV: 'הייצוא לא הכיל קובץ תזונה.'
            };
            throw new Error(msgs[data && data.error] || (data && data.error) || 'שגיאה לא ידועה מהגשר.');
        }
        const days = Array.isArray(data.days) ? data.days : [];
        if (!days.length) throw new Error('הייצוא לא הכיל ימי תזונה.');
        // בקרת דריסה: אם יש ימים קיימים ששונים מהנכנס — לשאול אילו לדרוס לפני שמירה
        const conflicts = StorageManager.mfpConflicts(days);
        if (conflicts.length) {
            _pendingMfpImport = { days, rawCsv: data.rawCsv || '', conflicts };
            _showMfpConflictDialog(conflicts);
            showCloudToast(`נמצאו ${conflicts.length} ימים קיימים — בחר אילו לדרוס`, true);
        } else {
            _applyMfpImport(days, data.rawCsv || '', null, []);
            showCloudToast(`יובאו ${days.length} ימי תזונה`, true);
        }
    } catch (e) {
        console.error('GymPro: nutrition import error', e);
        showCloudToast('' + e.message, false);
    }
}

// ── דיאלוג דריסה בייבוא MFP ───────────────────────────────────────────
let _pendingMfpImport = null;

// _applyMfpImport — מחיל ימי MFP. overwriteSet=Set תאריכים לדריסה (null=הכל).
// conflicts = רשימת ההתנגשויות (לסינון ה-raw לימים שלא נדרסו).
function _applyMfpImport(days, rawCsv, overwriteSet, conflicts) {
    StorageManager.applyMfpDays(days, overwriteSet);
    // הקובץ הגולמי (per-meal): לדלג על ימי התנגשות שלא אושרו לדריסה
    if (rawCsv && typeof _parseRawNutrition === 'function') {
        const raw = _parseRawNutrition(rawCsv);
        if (raw) {
            if (overwriteSet && conflicts && conflicts.length) {
                const skip = new Set(conflicts.filter(c => !overwriteSet.has(c.date)).map(c => c.date));
                const di = raw.dateIdx != null ? raw.dateIdx : 0;
                raw.rows = raw.rows.filter(r => !skip.has(String(r[di] || '').trim()));
            }
            if (raw.rows.length) StorageManager.saveNutritionRaw(raw);
        }
    }
    if (typeof renderBodyLog === 'function') renderBodyLog();
    if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards();
    if (typeof FirebaseManager !== 'undefined') {
        FirebaseManager.saveConfigToCloud()
            .then(ok => notifyCloudSaveFailure(ok, 'config', 'גיבוי תזונה לענן'))
            .catch(() => {});
        FirebaseManager.saveNutritionRawToCloud()
            .then(ok => notifyCloudSaveFailure(ok, 'raw', 'גיבוי קובץ MFP לענן'))
            .catch(() => {});
    }
}

function _mfpSrcLabel(d) {
    if (!d) return '';
    return d.src === 'health' ? 'Health' : d.src === 'app' ? 'תיעוד ידני' : 'MFP';
}

function _showMfpConflictDialog(conflicts) {
    const modal = document.getElementById('mfp-conflict-modal');
    const list = document.getElementById('mfp-conflict-list');
    if (!modal || !list) return;
    // ברירת מחדל מסומן: ימי MFP (re-import). ימי app/health (ידני) לא מסומנים — הגנה על תיעוד פנימי
    list.innerHTML = conflicts.map(c => {
        const src = c.existing.src;
        const checked = (src == null || src === 'mfp') ? 'checked' : '';
        const ex = Math.round(c.existing.calories || 0), nw = Math.round(c.incoming.calories || 0);
        return `<label class="mfp-conf-row">
            <input type="checkbox" class="mfp-conf-cb" value="${c.date}" ${checked}>
            <span class="mfp-conf-info">
                <span class="mfp-conf-date">${c.date}</span>
                <span class="mfp-conf-vals">קיים: ${ex} kcal (${_mfpSrcLabel(c.existing)}) ← חדש: ${nw} kcal</span>
            </span>
        </label>`;
    }).join('');
    modal.style.display = 'flex';
}

function mfpConflictSelectAll(on) {
    document.querySelectorAll('#mfp-conflict-list .mfp-conf-cb').forEach(cb => { cb.checked = on; });
}

function closeMfpConflict() {
    const modal = document.getElementById('mfp-conflict-modal');
    if (modal) modal.style.display = 'none';
    _pendingMfpImport = null;
}

// confirmMfpOverwrite — מחיל: ימים חדשים + ימי ההתנגשות שסומנו. שאר ההתנגשויות נשמרות כפי שהן.
function confirmMfpOverwrite() {
    if (!_pendingMfpImport) { closeMfpConflict(); return; }
    const set = new Set();
    document.querySelectorAll('#mfp-conflict-list .mfp-conf-cb:checked').forEach(cb => set.add(cb.value));
    const { days, rawCsv, conflicts } = _pendingMfpImport;
    _applyMfpImport(days, rawCsv, set, conflicts);
    const total = days.length, overwritten = set.size, kept = conflicts.length - overwritten;
    if (typeof showCloudToast === 'function') showCloudToast(`יובאו ${total} ימים · נדרסו ${overwritten} · נשמרו ${kept}`, true);
    closeMfpConflict();
    haptic('medium');
}

/**
 * _jsonpRequest — קורא ל-Apps Script דרך JSONP (הזרקת <script>) כדי לעקוף CORS.
 * הגשר מחזיר callback(<json>) כשמועבר פרמטר callback. כולל timeout וניקוי.
 */
function _jsonpRequest(url, token, timeoutMs = 90000) {
    // iOS: אסור להריץ קוד מרוחק — בקשת HTTP נייטיב (בלי CORS) ו-JSON.parse במקום הזרקת <script>
    if (window.GPNative && GPNative.isNative) {
        return GPNative.httpGetJson(url, { token }, timeoutMs).catch(e => {
            throw new Error('נכשלה הפנייה לגשר — ' + ((e && e.message) || 'שגיאת רשת'));
        });
    }
    return new Promise((resolve, reject) => {
        const cb = '_mfpCb' + Date.now() + Math.floor(Math.random() * 1e4);
        const script = document.createElement('script');
        let done = false;
        const cleanup = () => {
            clearTimeout(timer);
            if (script.parentNode) script.parentNode.removeChild(script);
            try { delete window[cb]; } catch (_) { window[cb] = undefined; }
        };
        const timer = setTimeout(() => {
            if (done) return; done = true; cleanup();
            reject(new Error('פסק זמן — הגשר לא הגיב (ייתכן שהייצוא גדול, נסה שוב).'));
        }, timeoutMs);
        window[cb] = (data) => { if (done) return; done = true; cleanup(); resolve(data); };
        script.onerror = () => {
            if (done) return; done = true; cleanup();
            reject(new Error('נכשלה הפנייה לגשר — בדוק את ה-URL וההרשאות.'));
        };
        const sep = url.includes('?') ? '&' : '?';
        script.src = `${url}${sep}token=${encodeURIComponent(token)}&callback=${cb}`;
        document.body.appendChild(script);
    });
}

/**
 * updateAIStatus — מעדכן שורת סטטוס AI בהגדרות.
 */
function updateAIStatus() {
    const el = document.getElementById('ai-status');
    if (!el) return;
    const config = StorageManager.getAIConfig();
    if (config.apiKey) {
        el.innerHTML = `<span style="color:var(--type-b);font-weight:700;">&#9679; מפתח מוגדר</span> <span style="color:var(--text-dim);font-size:0.85em;">${config.models[0]}</span>`;
        // מילוי שדות
        const ki = document.getElementById('ai-api-key-input');
        const mi = document.getElementById('ai-models-input');
        if (ki && !ki.value) ki.value = config.apiKey;
        if (mi && !mi.value) mi.value = config.models.join(', ');
    } else {
        el.innerHTML = '<span style="color:var(--text-dim);">&#9679; לא מוגדר</span>';
    }
    // מילוי שדה מפתח USDA (שכבת מזון נוספת)
    const uk = document.getElementById('usda-key-input');
    if (uk && !uk.value) uk.value = StorageManager.getUsdaKey();
}

// saveUsdaKey — שמירת מפתח USDA FoodData Central (אופציונלי, מקומי בלבד)
function saveUsdaKey() {
    const el = document.getElementById('usda-key-input');
    if (!el) return;
    StorageManager.saveUsdaKey(el.value);
    _afterConnectionChange();
    haptic('light');
    showAlert(el.value.trim() ? 'מפתח USDA נשמר. חיפוש המזון יכלול עכשיו חומרי גלם מ-USDA.' : 'מפתח USDA נמחק.');
}

/**
 * handleAIOverlayClick — סוגר copy menu בלחיצה מחוץ לו, לא סוגר את המודל.
 */
function handleAIOverlayClick(e) {
    if (e.target === document.getElementById('ai-coach-modal')) {
        const menu = document.getElementById('ai-copy-menu');
        if (menu) menu.style.display = 'none';
    }
}

/**
 * clearAIHistory — מוחק היסטוריית שיחות עם אישור.
 */
function clearAIHistory() {
    showConfirm('למחוק את כל היסטוריית השיחות? פעולה בלתי הפיכה.', () => {
        StorageManager.clearAIHistory();
        aiChatHistory = [];
        showAlert('ההיסטוריה נמחקה.');
    });
}

// ════════════════════════════════════════════════════════════════════
// ─── SPRINT 4 — WORKOUT LIVE VIEW ───────────────────────────────────
// ════════════════════════════════════════════════════════════════════

let _liveTouchStartX = 0;
let _liveTouchStartY = 0;
let _liveTouchActive = false;
let _liveSwipeAttached = false;
// כשהמשתמש לחץ X באופן מפורש — לא לאוטומציה את ה-launch מחדש עד שיתחיל אימון חדש
// (מתאפס ב-navigate('ui-week'))
let _liveModeSuppressed = false;

// מסך האימון הקלאסי (ui-main) מוסתר כברירת מחדל: Live הוא המסך הראשי, ו-ui-main נשאר
// ברקע כמקור האמת של הפיקרים/הכפתורים. רק כשהמשתמש החזיר את המסך הקלאסי בהגדרות —
// מתג "מצב Live" חוזר לשלוט.
function isClassicScreenEnabled() {
    if (typeof getAnalyticsPrefs !== 'function') return false;
    return !!getAnalyticsPrefs().classicScreen;
}

function isLiveModeEnabled() {
    if (typeof getAnalyticsPrefs !== 'function') return false;
    if (!isClassicScreenEnabled()) return true;
    return !!getAnalyticsPrefs().liveMode;
}

// X ב-Live: עם מסך קלאסי — יציאה אליו (כמו קודם). בלעדיו — "חזור" של מסך התרגיל
// (מחיקת הסט האחרון באישור, או חזרה למסך הקודם; היציאה מ-Live נעשית ב-navigate).
function liveExitTap() {
    if (isClassicScreenEnabled()) { exitWorkoutLiveMode(); return; }
    handleBackClick();
}

async function enterWorkoutLiveMode() {
    const overlay = document.getElementById('workout-live-overlay');
    if (!overlay || overlay.style.display === 'flex') return;
    overlay.style.display = 'flex';
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('live-mode-active');

    // Wake lock — שומר את המסך דלוק (רכישה חוזרת אחרי רקע מטופלת ב-visibilitychange)
    await _acquireWakeLock();

    // Fullscreen — באייפון Safari לרוב נכשל בלי gesture, נסבול בשקט
    try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen(); } catch (e) {}

    updateLiveViewContent();
    _attachLiveSwipe();
    _attachLiveRing();
    _syncLiveResumeBtn();
    haptic('light');
}

async function exitWorkoutLiveMode(silent = false) {
    const overlay = document.getElementById('workout-live-overlay');
    if (!overlay || overlay.style.display === 'none') return;
    overlay.style.display = 'none';
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('live-mode-active');
    if (typeof _vcReset === 'function') _vcReset();   // הקלטה/ספירה פתוחות — לא שורדות יציאה מ-Live

    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) {}
    // שחרור ה-lock ביציאה — אלא אם הצלילים דולקים (הם מחזיקים lock משלהם בכוונה)
    if (!soundEnabled) _releaseWakeLock();
    if (!silent) {
        // יציאה מפורשת ע"י המשתמש — מסמן שהוא רוצה את המסך הקלאסי לכל האימון הזה
        _liveModeSuppressed = true;
        haptic('light');
    }
    _syncLiveResumeBtn();
}

// Helper שמופעל מהכפתור "המשך לתרגיל הבא" בתוך ה-Live View
// _syncLiveExMenu — מקטע "התרגיל הנוכחי" בתפריט ה-··· (Live בלבד). "דלג" ו"סיים סבב"
// משקפים את הכפתורים ב-ui-main (מקור אמת אחד לנראות). "סט נוסף" — לא בסבב ולא בדרופ.
function _syncLiveExMenu() {
    const sec = document.getElementById('wq-live-ex');
    if (!sec) return;
    const live = document.body.classList.contains('live-mode-active') && _activeScreenId() === 'ui-main';
    const shown = id => { const el = document.getElementById(id); return !!(el && el.style.display !== 'none' && el.style.display !== ''); };
    const dp = document.getElementById('drop-panel');
    const dropOpen = !!(dp && dp.style.display === 'block');
    const items = {
        'wq-live-add-set':      !state.clusterMode && !state.dropMode && !dropOpen && !!state.currentEx,
        'wq-live-finish-round': shown('btn-finish-round'),
        'wq-live-skip':         shown('btn-skip-exercise')
    };
    let any = false;
    Object.keys(items).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = (live && items[id]) ? 'flex' : 'none';
        any = any || (live && items[id]);
    });
    sec.style.display = any ? 'block' : 'none';
}

// _liveAddSet — "סט נוסף" מ-Live. בסוף תרגיל = addExtraSet (כמו במסך הרגיל);
// באמצע תרגיל = מוסיף סט בסוף הרשימה בלי לגעת בסט הנוכחי ובפיקרים.
function _liveAddSet() {
    if (!state.currentEx || !Array.isArray(state.currentEx.sets) || !state.currentEx.sets.length) return;
    const ap = document.getElementById('action-panel');
    if (ap && ap.style.display === 'block') {
        addExtraSet();
    } else {
        const sets = state.currentEx.sets;
        sets.push({ ...sets[sets.length - 1] });
        const badge = document.getElementById('set-counter');
        if (badge && !state.clusterMode) badge.innerText = `SET ${Math.min(state.setIdx, sets.length - 1) + 1}/${sets.length}`;
        StorageManager.saveSessionState();
        haptic('light');
    }
    setTimeout(updateLiveViewContent, 80);
}

function _liveContinueExercise() {
    if (typeof finishCurrentExercise === 'function') {
        finishCurrentExercise();
        setTimeout(updateLiveViewContent, 80);
    }
}

// כפתור "חזור ל-Live" ב-ui-main — מנקה suppression וחוזר לתצוגה הענקית
function _resumeLiveMode() {
    _liveModeSuppressed = false;
    enterWorkoutLiveMode();
}

// סנכרון הצגת הכפתור הירוק ב-ui-main — מופיע רק כש-liveMode דלוק
// ובאופן אקטיבי המשתמש מחוץ ל-overlay
function _syncLiveResumeBtn() {
    const btn = document.getElementById('live-resume-btn');
    if (!btn) return;
    const show = isLiveModeEnabled() && !document.body.classList.contains('live-mode-active');
    btn.style.display = show ? 'inline-flex' : 'none';
}

// ─── Live Edit Sheet — עריכת weight/reps/RIR ממסך הטיימר ─────────────
// _syncLiveWeightModeUI — מסנכרן את כרטיס המשקל ב-sheet של ה-Live לשיטת המשקל:
// תווית (לחיצה מחליפה שיטה), יחידה, והסתרת +/- במשקל גוף — מקביל ל-initPickers במסך המפורט
function _syncLiveWeightModeUI() {
    const mode = _effWeightMode();
    const lbl = document.getElementById('live-weight-mode-lbl');
    if (lbl) lbl.innerHTML = (mode === 'bw' ? 'משקל גוף' : mode === 'plates' ? 'פלטות' : 'משקל') + ' <span class="material-symbols-outlined inline-arrow">swap_horiz</span>';
    const unit = document.getElementById('live-edit-weight-unit');
    if (unit) unit.textContent = mode === 'bw' ? ' ' : mode === 'plates' ? 'יח׳ (×2.5 ק"ג)' : 'ק"ג';
    const pmRow = document.getElementById('live-weight-pm-row');
    if (pmRow) pmRow.style.visibility = mode === 'bw' ? 'hidden' : 'visible';
}

function openLiveEditSheet() {
    if (!document.body.classList.contains('live-mode-active')) return;
    const overlay = document.getElementById('live-edit-overlay');
    const sheet = document.getElementById('live-edit-sheet');
    if (!overlay || !sheet) return;
    overlay.style.display = 'block';
    requestAnimationFrame(() => sheet.classList.add('open'));
    _syncLiveEditSheetDisplays();
    _syncLiveWeightModeUI();
    // טען את ההערה הנוכחית מ-set-notes (מקור האמת) לתוך השדה ב-sheet
    const mainNotes = document.getElementById('set-notes');
    const liveNotes = document.getElementById('live-edit-notes');
    if (mainNotes && liveNotes) liveNotes.value = mainNotes.value || '';
    _loadExNoteUI();
    renderCueChips();
    // הסתר את LOG SET כשהסט האחרון כבר נרשם (action panel פעיל) — אחרת ניצור log כפול
    const logBtn = document.getElementById('live-edit-log-btn');
    if (logBtn) {
        const ap = document.getElementById('action-panel');
        const dp = document.getElementById('drop-panel');
        const apVisible = !!(ap && ap.style.display === 'block');
        const dpVisible = !!(dp && dp.style.display === 'block');
        logBtn.style.display = (apVisible || dpVisible) ? 'none' : 'block';
    }
    _syncDropUI();   // הטוגל וכיתוב כפתור הרישום — אותו state כמו במסך המפורט
    haptic('light');
}

// מסנכרן הקלדה ב-Live Edit Sheet חזרה ל-set-notes (שהוא ה-source שנקרא ב-nextStep)
function _syncLiveNoteToMain() {
    const mainNotes = document.getElementById('set-notes');
    const liveNotes = document.getElementById('live-edit-notes');
    if (mainNotes && liveNotes) mainNotes.value = liveNotes.value;
}

// רישום סט ישירות מתוך ה-Live Edit Sheet — חוסך את המסע sheet → close → swipe.
// סוגר את ה-sheet, מפעיל nextStep (אותה לוגיקה כמו swipe), ומרענן את ה-Live view.
function _liveLogSetFromSheet() {
    const ap = document.getElementById('action-panel');
    const dp = document.getElementById('drop-panel');
    const apVisible = !!(ap && ap.style.display === 'block');
    const dpVisible = !!(dp && dp.style.display === 'block');
    if (apVisible || dpVisible) return;  // הגנה כפולה — לא רושמים אחרי שכבר נרשם הסט/הדרופ האחרון
    closeLiveEditSheet();
    haptic('success');
    if (typeof nextStep === 'function') {
        nextStep();
        // ה-sheet נסגר ~300ms; updateLiveViewContent מסונכרן ע"י initPickers/nextStep, אבל ביטוח קצר
        setTimeout(updateLiveViewContent, 80);
    }
}

function closeLiveEditSheet() {
    if (typeof _vcClearHeard === 'function') _vcClearHeard();
    const overlay = document.getElementById('live-edit-overlay');
    const sheet = document.getElementById('live-edit-sheet');
    if (!overlay || !sheet) return;
    sheet.classList.remove('open');
    setTimeout(() => { overlay.style.display = 'none'; }, 300);
    haptic('light');
}

// קורא את ערכי ה-pickers הקלאסיים ומציג אותם בתוך ה-sheet
function _syncLiveEditSheetDisplays() {
    ['weight', 'reps', 'rir'].forEach(field => {
        const picker = document.getElementById(field + '-picker');
        const disp = document.getElementById('live-edit-' + field + '-disp');
        if (!picker || !disp) return;
        const opt = picker.options[picker.selectedIndex];
        const raw = (opt && opt.text) || picker.value || '—';
        disp.textContent = raw.replace(' kg', '');
    });
}

// +/- מתוך ה-sheet — מפעיל את stepPicker הקיים ומסנכרן את כל התצוגות
function _liveStepPicker(field, dir) {
    if (typeof stepPicker === 'function') stepPicker(field, dir);
    _syncLiveEditSheetDisplays();
    updateLiveViewContent();
}

// לחיצה על המספר ב-sheet "ערוך סט נוכחי" — הקלדת ערך חופשי, כמו בפיקרים הראשיים
function editLivePickerValue(field) {
    if (field === 'weight' && _effWeightMode() === 'bw') return; // משקל גוף — אין ערך לערוך
    const disp = document.getElementById('live-edit-' + field + '-disp');
    if (!disp || disp.querySelector('input')) return;

    const current = disp.textContent.trim();
    const startVal = current === 'Fail' ? '0' : current.replace(/[^\d.]/g, '');

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'stepper-edit-input live-edit-input';
    input.value = startVal;
    if (field === 'reps') { input.step = '1'; input.min = '1'; }
    else { input.step = '0.5'; input.min = '0'; }

    disp.textContent = '';
    disp.appendChild(input);
    input.focus();
    input.select();

    const finish = (commit) => {
        if (input._done) return;
        input._done = true;
        if (commit && input.value !== '') commitCustomValue(field, input.value);
        _syncLiveEditSheetDisplays();
        updateLiveViewContent();
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
}

// קורא לנתוני state ומסנכרן את ה-DOM של ה-overlay
function updateLiveViewContent() {
    if (!document.body.classList.contains('live-mode-active')) return;
    if (typeof vcSyncMicBtn === 'function') vcSyncMicBtn();   // כפתור הקול — מוסתר בלי מפתח/רשת

    const setN = (state.setIdx || 0) + 1;
    const setTotal = (state.currentEx && state.currentEx.sets) ? state.currentEx.sets.length : 1;
    const counterEl = document.getElementById('live-set-counter');
    if (counterEl) {
        counterEl.textContent = state.dropMode
            ? `DROP ${state.dropLevel} · אחרי SET ${setN}`
            : `SET ${setN}/${setTotal}`;
    }

    // חיווי דרופ על כרטיס הסט — צ'יפ + תווית, ותווית הטבעת (REST ⇄ DROP)
    const dropChip = document.getElementById('live-drop-chip');
    const targetLbl = document.getElementById('live-target-lbl');
    const targetCard = document.getElementById('live-next-target');
    const timerLbl = document.getElementById('live-timer-lbl');
    if (dropChip) {
        if (state.dropMode)       { dropChip.style.display = 'inline-block'; dropChip.textContent = `−${_dropPct()}%`; }
        else if (state.dropDone)  { dropChip.style.display = 'inline-block'; dropChip.textContent = `דרופ ${state.dropLevel} נרשם`; }
        else if (state.dropArmed) { dropChip.style.display = 'inline-block'; dropChip.textContent = 'דרופ אחרי הסט'; }
        else                        dropChip.style.display = 'none';
    }
    if (targetLbl) {
        const r = (!state.dropMode && !_isMainExInCurrentWorkout(state.currentExName)) ? _repRangeOf(state.currentEx) : null;
        targetLbl.textContent = state.dropMode ? `דרופ ${state.dropLevel}` : (r ? `סט נוכחי · יעד ${_repRangeLabel(r)}` : 'סט נוכחי');
    }
    if (targetCard) targetCard.classList.toggle('is-drop', !!(state.dropMode || state.dropArmed || state.dropDone));
    if (timerLbl)   timerLbl.textContent = state.dropMode ? 'DROP' : 'REST';

    const nameEl = document.getElementById('live-ex-name');
    if (nameEl) nameEl.textContent = state.currentExName || '—';

    // היעד לסט הבא — נשען על ה-pickers ב-ui-main (שהם source-of-truth לערכים)
    const wPicker = document.getElementById('weight-picker');
    const rPicker = document.getElementById('reps-picker');
    const rirPicker = document.getElementById('rir-picker');
    const targetW = wPicker && wPicker.value !== '' ? wPicker.value : '—';
    const targetR = rPicker && rPicker.value !== '' ? rPicker.value : '—';
    const targetRir = rirPicker && rirPicker.value !== '' ? rirPicker.value : '—';

    const targetEl = document.getElementById('live-target-val');
    if (targetEl) {
        const liveMode = _effWeightMode();
        const wPart = liveMode === 'bw' ? 'BW' :
                      liveMode === 'plates' ? `${targetW}<small>פלטות</small>` :
                      `${targetW}<small>kg</small>`;
        targetEl.innerHTML = `${wPart} × ${targetR}<small>reps</small> · RIR ${targetRir}`;
    }

    // החלפה דו-כיוונית בין מצב swipe למצב action-panel
    // BUG FIX: התנאי הקודם בדק `!hasActionBtn` כתנאי לשחזור — דבר שגרם לתאריך השני
    // להישאר עם כפתור "המשך לתרגיל הבא" משאריות התרגיל הקודם.
    const swipeCard = document.getElementById('live-swipe-card');
    const ap = document.getElementById('action-panel');
    const dp = document.getElementById('drop-panel');
    const apVisible = !!(ap && ap.style.display === 'block');
    const dpVisible = !!(dp && dp.style.display === 'block');

    // שלושה מצבים לכרטיס התחתון: החלקה לרישום / סיום תרגיל / החלטה אחרי דרופ.
    // data-mode מונע רינדור מיותר בכל tick ומחליף את בדיקת ה-hasActionBtn הישנה.
    const mode = apVisible ? 'action' : (dpVisible ? 'drop' : 'swipe');
    if (swipeCard && swipeCard.dataset.mode !== mode) {
        swipeCard.dataset.mode = mode;
        swipeCard.classList.toggle('live-swipe-card--action', mode === 'action');
        if (mode === 'action') {
            swipeCard.innerHTML = `
                <button class="live-action-btn" onclick="_liveContinueExercise()">
                    המשך לתרגיל הבא
                </button>
                ${state.clusterMode ? '' : '<button class="live-action-link" onclick="_liveAddSet()">+ סט נוסף</button>'}`;
            swipeCard.style.cursor = 'default';
        } else if (mode === 'drop') {
            const atMax = (state.dropLevel || 0) >= DROP_MAX;
            swipeCard.innerHTML = `
                <button class="live-action-btn" onclick="continueAfterDrop()">המשך</button>
                ${atMax ? '' : '<button class="live-action-btn live-action-btn--drop" onclick="addAnotherDrop()">+ דרופ נוסף</button>'}`;
            swipeCard.style.cursor = 'default';
        } else {
            swipeCard.innerHTML = `
                <div class="live-swipe-icon">
                    <span class="material-symbols-outlined">arrow_back</span>
                </div>
                <span class="live-swipe-text">${state.dropMode ? 'החלק לרישום הדרופ' : 'החלק לרישום הסט'}</span>`;
            swipeCard.style.cursor = 'pointer';
            // איפוס transform למקרה שנשאר משחזור swipe באמצע drag
            swipeCard.style.transform = '';
            swipeCard.classList.remove('dragging');
        }
    } else if (swipeCard && mode === 'swipe') {
        // אותו מצב, אבל הטקסט מתחלף בין סט לדרופ
        const txt = swipeCard.querySelector('.live-swipe-text');
        if (txt) txt.textContent = state.dropMode ? 'החלק לרישום הדרופ' : 'החלק לרישום הסט';
    }

    updateLiveRing();   // סטים/נפח מתעדכנים מיד אחרי רישום, לא רק ב-tick הבא
}

// נקרא בכל tick של resetAndStartTimer דרך ה-hook ב-updateUI
function updateLiveTimer(mins, secs, progress) {
    if (!document.body.classList.contains('live-mode-active')) return;
    const txt = document.getElementById('live-timer-text');
    const bar = document.getElementById('live-timer-progress');
    if (txt) txt.textContent = `${mins}:${secs}`;
    if (bar) {
        const circumference = 289;  // 2 × π × r (r=46)
        bar.style.strokeDashoffset = (circumference - progress * circumference).toFixed(1);
    }
    _fitLiveRingText(txt);
}

// ─── טבעת בעמודים (Live): מנוחה / זמן אימון / התקדמות ──────────────────────
// הטבעת הכחולה = זמן מתחילת האימון מול משך האימון הצפוי — סופרת כלפי מעלה כמו המנוחה.
// הצפוי = חציון duration ב-5 האימונים האחרונים מאותו סוג; בלי היסטוריה — הערכה מהתוכנית.
// LIVE-RING-START
const LIVE_RING_HISTORY_N = 5;
const LIVE_RING_SET_SECS = 40;   // זמן ביצוע משוער לסט, להערכה כשאין היסטוריה

// חציון משך (בשניות) לאותו סוג אימון. מיון לפי timestamp (לא entry.date — פורמט he-IL)
function _liveExpectedFromArchive(archive, type, n) {
    if (!Array.isArray(archive) || !type) return null;
    const mins = archive
        .filter(a => a && a.kind !== 'cardio' && a.type === type && Number(a.duration) > 0)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, n || LIVE_RING_HISTORY_N)
        .map(a => Number(a.duration))
        .sort((a, b) => a - b);
    if (!mins.length) return null;
    const mid = Math.floor(mins.length / 2);
    const median = mins.length % 2 ? mins[mid] : (mins[mid - 1] + mins[mid]) / 2;
    return Math.round(median * 60);
}

// הערכה מהתוכנית: כל סט = יעד מנוחה + זמן ביצוע
function _liveExpectedFromPlan(plannedSets, restSecs) {
    if (!(plannedSets > 0)) return null;
    return plannedSets * ((restSecs > 0 ? restSecs : 90) + LIVE_RING_SET_SECS);
}

function _liveClock(secs) {
    const s = Math.max(0, Math.floor(secs || 0));
    const m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
}

// מחלקת גודל לפי אורך — שומר את הספרות בתוך האזור הבטוח של הטבעת
function _liveRingSizeClass(text) {
    const len = String(text || '').length;
    return len >= 7 ? 'is-xlong' : len >= 6 ? 'is-long' : '';
}
// LIVE-RING-END

function _fitLiveRingText(el) {
    if (!el) return;
    const cls = _liveRingSizeClass(el.textContent);
    el.classList.toggle('is-long', cls === 'is-long');
    el.classList.toggle('is-xlong', cls === 'is-xlong');
}

// סטים מתוכננים — אותו חישוב כמו גיליון "תרגילים באימון" (מיין לפי sets של התרגיל, Cut cap, סבב × סבבים)
function _livePlannedSets() {
    const list = _sessionPlan();
    let total = 0;
    list.forEach(item => {
        if (item.type === 'cluster') {
            total += (item.exercises ? item.exercises.length : 0) * (item.rounds || 1);
            return;
        }
        const exData = state.exercises.find(e => e.name === item.name);
        let n = item.isMain
            ? (exData && exData.sets ? exData.sets.length : (item.sets || 0))
            : (item.sets || (exData && exData.sets ? exData.sets.length : 0));
        if (item.isMain && n > CUT_MAIN_SET_CAP && _cutCapMainActive()) n = CUT_MAIN_SET_CAP;
        total += n;
    });
    return total;
}

// משך צפוי — מחושב פעם אחת לאימון (הארכיון לא משתנה באמצע אימון; getArchive יקר ל-tick)
let _liveExpectedCache = { key: '', secs: null };
function _liveExpectedSecs() {
    const key = (state.workoutStartTime || '') + '|' + (state.type || '');
    if (_liveExpectedCache.key === key) return _liveExpectedCache.secs;
    let secs = null;
    try { secs = _liveExpectedFromArchive(StorageManager.getArchive(), state.type, LIVE_RING_HISTORY_N); }
    catch (e) { console.warn('live ring: archive read failed', e); }
    if (!secs) secs = _liveExpectedFromPlan(_livePlannedSets(), state.restTarget);
    _liveExpectedCache = { key, secs };
    return secs;
}

function _liveRingPage() {
    const tr = document.getElementById('live-ring-track');
    if (!tr || !tr.clientWidth) return 0;
    // RTL: scrollLeft שלילי בדפדפנים מודרניים — ערך מוחלט
    return Math.max(0, Math.min(2, Math.round(Math.abs(tr.scrollLeft) / tr.clientWidth)));
}

function _setLiveRingPage(page) {
    const ring = document.getElementById('live-ring');
    if (ring) ring.dataset.page = String(page);
    document.querySelectorAll('#live-ring-dots i').forEach((d, i) => d.classList.toggle('on', i === page));
}

// מנוחה חדשה — חזרה לעמוד המנוחה
function _liveRingToRest() {
    const tr = document.getElementById('live-ring-track');
    if (tr && tr.scrollLeft !== 0) tr.scrollTo({ left: 0, behavior: 'smooth' });
    _setLiveRingPage(0);
}

function _attachLiveRing() {
    const tr = document.getElementById('live-ring-track');
    if (!tr || tr.dataset.bound) return;
    tr.dataset.bound = '1';
    tr.addEventListener('scroll', () => {
        const p = _liveRingPage();
        const ring = document.getElementById('live-ring');
        if (ring && ring.dataset.page !== String(p)) { _setLiveRingPage(p); haptic('light'); updateLiveRing(); }
    }, { passive: true });
}

// עמודי זמן אימון והתקדמות. נקרא מ-tick של טיימר האימון ומ-updateLiveViewContent
function updateLiveRing(elapsedSecs) {
    if (!document.body.classList.contains('live-mode-active')) return;
    const C = 289;
    const elapsed = elapsedSecs != null ? elapsedSecs : (state.sessionElapsedSecs || 0);

    // ── זמן אימון ──
    const expected = _liveExpectedSecs();
    const workTxt = document.getElementById('live-work-text');
    if (workTxt) { workTxt.textContent = _liveClock(elapsed); _fitLiveRingText(workTxt); }
    const over = expected ? elapsed - expected : 0;
    const workTop = document.getElementById('live-work-top');
    if (workTop) {
        workTop.innerHTML = !expected ? ''
            : over > 0 ? `<span class="n over">+${_liveClock(over)}</span> מעל הצפוי`
            : `צפוי <span class="n">${_liveClock(expected)}</span>`;
    }
    const workArc = document.getElementById('live-ring-work-arc');
    if (workArc) {
        const p = expected ? Math.min(elapsed / expected, 1) : 0;
        workArc.style.strokeDashoffset = (C - p * C).toFixed(1);
    }
    const ring = document.getElementById('live-ring');
    if (ring) ring.classList.toggle('is-over', over > 0);

    // ── התקדמות: סטים (דרופ אינו סט) + נפח מצטבר ──
    let done = 0, vol = 0;
    (state.log || []).forEach(l => {
        if (l.skip) return;
        vol += _setVol(l) * (isUnilateral(l.exName) ? 2 : 1);
        if (!l.drop) done++;
    });
    const planned = Math.max(_livePlannedSets(), done);
    const setsTxt = document.getElementById('live-sets-text');
    if (setsTxt) {
        setsTxt.innerHTML = planned ? `${done}<span class="live-ring-of">/${planned}</span>` : String(done);
        _fitLiveRingText(setsTxt);
    }
    const setsTop = document.getElementById('live-sets-top');
    if (setsTop) {
        setsTop.innerHTML = vol >= 1000
            ? `<span class="n">${(vol / 1000).toFixed(1)}</span> טון`
            : `<span class="n">${Math.round(vol)}</span> ק"ג`;
    }
    const setsArc = document.getElementById('live-ring-sets-arc');
    if (setsArc) {
        const p = planned ? Math.min(done / planned, 1) : 0;
        setsArc.style.strokeDashoffset = (C - p * C).toFixed(1);
    }
}

function _attachLiveSwipe() {
    const card = document.getElementById('live-swipe-card');
    if (!card || _liveSwipeAttached) return;
    _liveSwipeAttached = true;

    card.addEventListener('touchstart', (e) => {
        if (card.querySelector('.live-action-btn')) return;  // במצב action — לא swipe
        _liveTouchStartX = e.touches[0].clientX;
        _liveTouchStartY = e.touches[0].clientY;
        _liveTouchActive = true;
    }, { passive: true });

    card.addEventListener('touchmove', (e) => {
        if (!_liveTouchActive) return;
        const dx = e.touches[0].clientX - _liveTouchStartX;
        const dy = e.touches[0].clientY - _liveTouchStartY;
        // אם תנועה אנכית דומיננטית — לבטל (משאיר scroll פעיל)
        if (Math.abs(dy) > Math.abs(dx) * 1.5) { _liveTouchActive = false; return; }
        // RTL: swipe "קדימה" = touch שמאלה בקואורדינטות מסך → dx שלילי
        if (dx < 0) {
            card.style.transform = `translateX(${dx}px)`;
            card.classList.add('dragging');
        }
    }, { passive: true });

    card.addEventListener('touchend', (e) => {
        if (!_liveTouchActive) return;
        _liveTouchActive = false;
        const dx = (e.changedTouches[0].clientX) - _liveTouchStartX;
        card.classList.remove('dragging');
        card.style.transform = '';
        if (dx < -80) {
            haptic('success');
            if (typeof nextStep === 'function') {
                nextStep();
                setTimeout(updateLiveViewContent, 80);
            }
        }
    });
    // אין fallback ל-tap: בכוונה — תיעוד סט אסור שיקרה מטעות במגע, רק בהחלקה מפורשת
}

function toggleLiveMode(enabled) {
    if (typeof getAnalyticsPrefs !== 'function') return;
    // בלי מסך קלאסי Live נעול על פעיל — המתג מושבת ב-UI, וזו הגנה כפולה
    if (!isClassicScreenEnabled()) { syncLiveModeToggle(); return; }
    const p = getAnalyticsPrefs();
    p.liveMode = !!enabled;
    if (typeof saveAnalyticsPrefs === 'function') saveAnalyticsPrefs(p);
    _liveModeSuppressed = false;  // אפס דריסה כשמשנים את ה-toggle
    haptic('light');
    if (!enabled && document.body.classList.contains('live-mode-active')) {
        exitWorkoutLiveMode(true);  // silent — לא לסמן כ-suppressed
    } else if (enabled && state.historyStack[state.historyStack.length - 1] === 'ui-main') {
        // אם כבר במסך אימון — להפעיל מיד
        enterWorkoutLiveMode();
    }
    _syncLiveResumeBtn();
}

// סנכרון מצב ה-toggle כשנכנסים להגדרות
function syncLiveModeToggle() {
    const classic = isClassicScreenEnabled();
    const tog = document.getElementById('live-mode-toggle');
    if (tog) { tog.checked = isLiveModeEnabled(); tog.disabled = !classic; }
    const row = document.getElementById('live-mode-row');
    if (row) row.classList.toggle('is-locked', !classic);
    const hint = document.getElementById('live-mode-hint');
    if (hint) hint.textContent = classic
        ? 'מסך אימון fullscreen — טיימר ענק, החלקה לרישום סט.'
        : 'המסך הראשי של האימון. כדי לכבות — החזר קודם את מסך האימון הקלאסי.';
    const cTog = document.getElementById('classic-screen-toggle');
    if (cTog) cTog.checked = classic;
    const vTog = document.getElementById('voice-btn-toggle');
    if (vTog) vTog.checked = !!getAnalyticsPrefs().voiceBtn;
}

// החזרת מסך האימון הקלאסי. כיבוי = Live נעול שוב על פעיל (ונפתח מיד אם עומדים ב-ui-main).
function toggleClassicScreen(on) {
    if (typeof getAnalyticsPrefs !== 'function') return;
    const p = getAnalyticsPrefs();
    p.classicScreen = !!on;
    if (on) p.liveMode = true;   // בהחזרה — ממשיכים ב-Live עד שהמשתמש יכבה אותו בעצמו
    if (typeof saveAnalyticsPrefs === 'function') saveAnalyticsPrefs(p);
    _liveModeSuppressed = false;
    haptic('light');
    if (!on && state.historyStack[state.historyStack.length - 1] === 'ui-main'
        && !document.body.classList.contains('live-mode-active')) {
        enterWorkoutLiveMode();
    }
    syncLiveModeToggle();
    _syncLiveResumeBtn();
}

// כפתור הדיבור ב-Live — מוסתר כברירת מחדל
function toggleVoiceBtn(on) {
    if (typeof getAnalyticsPrefs !== 'function') return;
    const p = getAnalyticsPrefs();
    p.voiceBtn = !!on;
    if (typeof saveAnalyticsPrefs === 'function') saveAnalyticsPrefs(p);
    haptic('light');
    if (typeof vcSyncMicBtn === 'function') vcSyncMicBtn();
}

// ── ערכות צבעים ──────────────────────────────────────────────────────
// 'obsidian' (ברירת מחדל) ללא data-theme; השאר דורסים משתני CSS ב-style.css.
// THEMEDEFAULT-START — נבדק ב-test/theme-tokens.test.js (אל תסיר את הסמנים)
const COLOR_THEMES = ['chrome', 'obsidian', 'bronze', 'midnight', 'crimson', 'emerald', 'purple'];
// v19.20: הלבן (chrome) הוא ברירת המחדל. גרסת הערכה ב-prefs (themeV) מבדילה בין מי שבחר
// אובסידיאן בכוונה (themeV=2) לבין מי ש"אובסידיאן" אצלו הוא רק ברירת המחדל הישנה — שעובר ללבן.
// אותו כלל משוכפל בסקריפט ההחלה המוקדם ב-<head> של index.html.
const COLOR_THEME_DEFAULT = 'chrome';
const COLOR_THEME_VERSION = 2;

// קורא ערך משתנה CSS חי מה-<html> — לשימוש בגרפים שמציירים SVG כמחרוזת.
// כך הגרפים נצבעים לפי הערכה הפעילה בזמן הציור (במקום hardcode).
function themeVar(name, fallback) {
    try {
        const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return v || (fallback || '');
    } catch (e) { return fallback || ''; }
}

function getStoredColorTheme() {
    try {
        const p = (typeof getAnalyticsPrefs === 'function') ? getAnalyticsPrefs() : null;
        let t = p && p.colorTheme;
        if (!p || p.themeV !== COLOR_THEME_VERSION) { if (!t || t === 'obsidian') t = COLOR_THEME_DEFAULT; }
        return COLOR_THEMES.includes(t) ? t : COLOR_THEME_DEFAULT;
    } catch (e) { return COLOR_THEME_DEFAULT; }
}
// THEMEDEFAULT-END

// החלת ערכת צבעים: data-theme על <html> + שמירה ל-prefs + סנכרון השבבים
function applyColorTheme(themeId, el) {
    if (!COLOR_THEMES.includes(themeId)) themeId = COLOR_THEME_DEFAULT;
    const root = document.documentElement;
    // בעיצוב החדש הערכה קבועה (design-apple.css); הבחירה של המשתמש נשמרת וחוזרת עם העיצוב הקיים
    if (root.getAttribute('data-design') === 'apple') root.setAttribute('data-theme', 'chrome');
    else if (themeId === 'obsidian') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', themeId);

    // שמירה — רק אם נקראה מאינטראקציה (יש el) או שהערך השתנה
    if (typeof getAnalyticsPrefs === 'function' && typeof saveAnalyticsPrefs === 'function') {
        const p = getAnalyticsPrefs();
        // הגרסה נחרתת יחד עם הערכה שהוחלה בפועל — לא לפני
        if (p.colorTheme !== themeId || p.themeV !== COLOR_THEME_VERSION) {
            p.colorTheme = themeId; p.themeV = COLOR_THEME_VERSION; saveAnalyticsPrefs(p);
        }
    }
    if (el) haptic('light');
    syncThemePicker();
    // עדכון צבע סרגל המערכת (Android/Chrome PWA) לרקע הערכה
    try {
        const meta = document.getElementById('meta-theme-color');
        if (meta) meta.setAttribute('content', themeVar('--bg', '#070708'));
    } catch (e) {}
    // ריענון גרפים גלויים כדי שייצבעו מיד בצבע הערכה (הם מציירים מחרוזת SVG)
    if (el) {
        try { if (typeof renderHeroCard === 'function') renderHeroCard(); } catch (e) {}
        try { if (typeof renderHomePRCard === 'function') renderHomePRCard(); } catch (e) {}
        try { if (typeof renderBodyLog === 'function' && document.getElementById('ui-bodylog')?.classList.contains('active')) renderBodyLog(); } catch (e) {}
    }
}

// סימון השבב הפעיל לפי הערכה השמורה — נקרא בכניסה להגדרות
function syncThemePicker() {
    const current = getStoredColorTheme();
    document.querySelectorAll('#theme-picker .theme-chip').forEach(chip => {
        chip.classList.toggle('active', chip.dataset.themeId === current);
    });
}

// אתחול בעת טעינה — מוודא שה-attribute תואם ל-prefs (גיבוי לסקריפט ב-head)
function initColorTheme() {
    applyColorTheme(getStoredColorTheme());
}

// ═══════════════════════════════════════════════════════════════════════════
// CARDIO — אימוני אירובי (v19.13)
// שני מודלים: 'interval' (סבבי עבודה/מנוחה + גונג) ו-'open' (רציף, השעון הוא
// מקור האמת). שניהם נשמרים כרשומת ארכיון עם kind:'cardio' ובלי details —
// ולכן תורמים 0 לכל מדד נפח, ומביאים מדדים משלהם (זמן, סבבים, ומה שהשעון מדד).
// לשונית "מדדים" (buildMetricsPaneHTML) עוברת כמו שהיא: היא נגזרת מ-entry.watch
// ומ-entry.timestamp בלבד.
// ═══════════════════════════════════════════════════════════════════════════

const CARDIO_CLAPPER_AT = 10;    // שניות לסיום פאזה שבהן נשמע הקלאקר
const CARDIO_MAX_ROUNDS = 30;
const CARDIO_RING_CIRC  = 289;   // 2πr ל-r=46 — זהה לטיימר ה-Live

// isCardioWorkout — האם התוכנית הזו אירובית. meta.kind הוא המבדל היחיד.
function isCardioWorkout(name) {
    const meta = state.workoutMeta && state.workoutMeta[name];
    return !!(meta && meta.kind === 'cardio');
}

// cardioPlanConfig — פריט הקונפיג של תוכנית אירובית (או null).
function cardioPlanConfig(name) {
    const plan = state.workouts && state.workouts[name];
    if (!Array.isArray(plan)) return null;
    const item = plan.find(p => p && p.type === 'cardio');
    return item || null;
}

// _cardioNormalize — קונפיג בטוח לשימוש: ברירות מחדל, קיטום לטווחים חוקיים,
// ומיון הקומבינציות. מקור אמת אחד למסך ההיכון, למנוע ולעורך.
function _cardioNormalize(cfg) {
    const c = cfg || {};
    const mode = c.mode === 'open' ? 'open' : 'interval';
    const clamp = (v, lo, hi, dflt) => {
        const n = Math.round(Number(v));
        return isNaN(n) ? dflt : Math.max(lo, Math.min(hi, n));
    };
    const out = {
        mode,
        rounds:  clamp(c.rounds, 1, CARDIO_MAX_ROUNDS, 12),
        workSec: clamp(c.workSec, 10, 3600, 180),
        restSec: clamp(c.restSec, 0, 1800, 60),
        prepSec: clamp(c.prepSec, 0, 60, 10),
        targetSec: c.targetSec ? clamp(c.targetSec, 60, 6 * 3600, 1800) : null,
        watchTypes: Array.isArray(c.watchTypes) ? c.watchTypes.filter(t => typeof t === 'string' && t.trim()) : [],
        combos: []
    };
    if (Array.isArray(c.combos)) {
        out.combos = c.combos
            .filter(x => x && String(x.text || '').trim())
            .map(x => ({
                from: clamp(x.from, 1, CARDIO_MAX_ROUNDS, 1),
                to:   clamp(x.to != null ? x.to : x.from, 1, CARDIO_MAX_ROUNDS, out.rounds),
                text: String(x.text).trim()
            }))
            .map(x => (x.to < x.from ? { from: x.to, to: x.from, text: x.text } : x))
            .sort((a, b) => a.from - b.from);
    }
    return out;
}

// CARDIOCOMBO-START — בלוק טהור, נבדק ב-test/cardio-archive.test.js (אל תסיר את הסמנים)
// cardioComboFor — הקומבינציה של סבב מסוים. חפיפה בין טווחים: הטווח הראשון
// שמכסה את הסבב מנצח (דטרמיניסטי, בלי שגיאה). אין כיסוי → מחרוזת ריקה.
function cardioComboFor(combos, roundNum) {
    if (!Array.isArray(combos)) return '';
    for (let i = 0; i < combos.length; i++) {
        const c = combos[i];
        if (!c || !c.text) continue;
        const from = Number(c.from), to = Number(c.to != null ? c.to : c.from);
        if (roundNum >= from && roundNum <= to) return String(c.text);
    }
    return '';
}

// cardioTotals — סיכומי הזמן של אימון סבבים. מקור אמת אחד למסך ההיכון,
// לכרטיס התוכנית ולשורת הסיכום.
function cardioTotals(cfg) {
    const rounds = Number(cfg && cfg.rounds) || 0;
    const workSec = Number(cfg && cfg.workSec) || 0;
    const restSec = Number(cfg && cfg.restSec) || 0;
    const prepSec = Number(cfg && cfg.prepSec) || 0;
    const work = rounds * workSec;
    const rest = rounds > 1 ? (rounds - 1) * restSec : 0;
    return { workTotalSec: work, restTotalSec: rest, totalSec: work + rest + prepSec };
}
// CARDIOCOMBO-END

// ─── צלילים ────────────────────────────────────────────────────────────────
// מסונתזים ב-WebAudio על audioContext הקיים — אפס קבצי אודיו, עובד אופליין.

let _cardioClapperFired = false;

// _cardioArmAudio — נפתח על מחוויית המשתמש ("התחל אימון") בלבד: ב-iOS אין
// ניגון בלי מחווה. קובע במפורש את סוג ה-audio session כדי שהגונג יתנגן *מעל*
// המוזיקה של המשתמש ולא יהרוג את הנגן — 'auto' מאפשר לדפדפן להתייחס ל-context
// שחי 48 דקות כנגן מוזיקה ולעצור את המוזיקה.
function _cardioArmAudio() {
    try {
        if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
        if (audioContext.state === 'suspended') audioContext.resume();
    } catch (e) { return false; }
    try {
        if (navigator.audioSession) {
            const prefs = StorageManager.getCardioPrefs();
            navigator.audioSession.type = prefs.soloDucking ? 'transient-solo' : 'transient';
        }
    } catch (e) { /* אין API — ראה _cardioAudioNote */ }
    return true;
}

// _cardioAudioNote — מה נאמר למשתמש כשאין שליטה על ה-audio session. הסיבה
// נושאת את עצמה: "שגיאת צליל" היה נראה זהה לכל תקלה אפשרית.
function _cardioAudioNote() {
    if (typeof navigator === 'undefined' || navigator.audioSession) return '';
    return 'הדפדפן הזה לא מאפשר ניגון מעל מוזיקה — הגונג עשוי לעצור את הנגן.';
}

function _cardioGain() {
    const v = Number(StorageManager.getCardioPrefs().gongVolume);
    return isNaN(v) ? 0.7 : Math.max(0.1, Math.min(1, v));
}

// _cardioBell — הכאת גונג: שלוש הרמוניות לא-שלמות + טרנזיינט רעש קצר, דעיכה
// מעריכית. האנרגיה ב-600–1500Hz היא מה שמאפשר לו לחתוך דרך מוזיקה באוזניות.
function _cardioBell(when) {
    if (!audioContext) return;
    const t0 = when != null ? when : audioContext.currentTime;
    const vol = _cardioGain();
    const master = audioContext.createGain();
    master.gain.setValueAtTime(vol, t0);
    master.connect(audioContext.destination);

    [[622, 1], [933, 0.55], [1490, 0.3]].forEach(([freq, amp]) => {
        const o = audioContext.createOscillator();
        const g = audioContext.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * (0.997 + Math.random() * 0.006), t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(amp * 0.9, t0 + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.6);
        o.connect(g); g.connect(master);
        o.start(t0); o.stop(t0 + 1.7);
    });

    // טרנזיינט — ההקשה עצמה. בלעדיו הגונג נשמע כמו צפצוף ולא כמו מתכת.
    const len = Math.floor(audioContext.sampleRate * 0.06);
    const buf = audioContext.createBuffer(1, len, audioContext.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = audioContext.createBufferSource();
    const bp = audioContext.createBiquadFilter();
    const ng = audioContext.createGain();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(1800, t0); bp.Q.value = 1.2;
    ng.gain.setValueAtTime(0.5, t0);
    src.buffer = buf; src.connect(bp); bp.connect(ng); ng.connect(master);
    src.start(t0);
}

// צלילי אירובי — העדפה נפרדת מצלילי אימון הכוח (soundEnabled). ברירת מחדל: פעיל.
function _cardioSoundOn() {
    return StorageManager.getCardioPrefs().soundOn !== false;
}

// cardioSetSound — מתג הצלילים של האירובי (הגדרות + מסך היכון). לא נוגע ב-soundEnabled.
function cardioSetSound(on) {
    StorageManager.saveCardioPrefs({ soundOn: !!on });
    ['cardio-sound-toggle', 'cardio-sound-settings-toggle'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.checked = !!on;
    });
    haptic('medium');
    // הדלקה = מחוות משתמש: פותחים את ה-AudioContext עכשיו (חובה ב-iOS) ומשמיעים אישור
    if (on && _cardioArmAudio()) setTimeout(() => cardioGong(1), 60);
}

function cardioGong(times) {
    if (!_cardioSoundOn() || !audioContext) return;
    const n = Math.max(1, Math.min(3, times || 1));
    const t0 = audioContext.currentTime;
    for (let i = 0; i < n; i++) _cardioBell(t0 + i * 0.4);
}

// _cardioClack — הקשת עץ: רעש מסונן קצר. שלוש הקשות = הקלאקר של פינת הקרב.
function _cardioClack(when) {
    if (!audioContext) return;
    const t0 = when != null ? when : audioContext.currentTime;
    const len = Math.floor(audioContext.sampleRate * 0.04);
    const buf = audioContext.createBuffer(1, len, audioContext.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    const src = audioContext.createBufferSource();
    const bp = audioContext.createBiquadFilter();
    const g = audioContext.createGain();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(1150, t0); bp.Q.value = 4;
    g.gain.setValueAtTime(_cardioGain() * 0.9, t0);
    src.buffer = buf; src.connect(bp); bp.connect(g); g.connect(audioContext.destination);
    src.start(t0);
}

function cardioClapper() {
    if (!_cardioSoundOn() || !audioContext) return;
    const t0 = audioContext.currentTime;
    [0, 0.22, 0.44].forEach(d => _cardioClack(t0 + d));
}

// cardioBlip — ספירת 3-2-1 בסוף ה"היכון".
function cardioBlip() {
    if (!_cardioSoundOn() || !audioContext) return;
    const t0 = audioContext.currentTime;
    const o = audioContext.createOscillator();
    const g = audioContext.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(1320, t0);
    g.gain.setValueAtTime(_cardioGain() * 0.22, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.12);
    o.connect(g); g.connect(audioContext.destination);
    o.start(t0); o.stop(t0 + 0.13);
}

// ─── מסך היכון ─────────────────────────────────────────────────────────────

// startCardio — נקראת מ-selectWorkout כשהתוכנית אירובית. לא מאפסת אימון פעיל:
// הבדיקה על אימון קיים נעשית ב-selectWorkout כמו באימון כוח.
function startCardio(name) {
    if (_minBlocked()) return;
    _minEndWorkout();
    const cfg = _cardioNormalize(cardioPlanConfig(name));
    state.type = name;
    state.isFreestyle = false; state.isExtraPhase = false; state.isInterruption = false;
    state.clusterMode = false; state.activeCluster = null;
    state.log = []; state.completedExInSession = []; state.exIdx = 0;
    _resetSessionPlan();
    state.cardio = {
        plan: name, mode: cfg.mode,
        rounds: cfg.rounds, workSec: cfg.workSec, restSec: cfg.restSec, prepSec: cfg.prepSec,
        targetSec: cfg.targetSec, combos: cfg.combos,
        phase: 'idle', roundIdx: 0, phaseEndsAt: null, phaseStartedAt: null,
        paused: false, pausedAt: null, pausedTotalMs: 0,
        startedAt: null, roundLog: []
    };
    // צלילי האירובי נשלטים ע"י cardioPrefs.soundOn (ברירת מחדל: פעיל) — לא נוגעים
    // כאן ב-soundEnabled של אימון הכוח. הדלקה כפויה שלו גרמה לצפצופים בטיימר המנוחה.
    navigate('ui-cardio-setup');
    renderCardioSetup();
    StorageManager.saveSessionState();
}

function _cardioStep(field, delta) {
    const c = state.cardio; if (!c) return;
    const steps = { rounds: 1, workSec: 15, restSec: 15, prepSec: 5, targetSec: 300 };
    const lims  = { rounds: [1, CARDIO_MAX_ROUNDS], workSec: [10, 3600], restSec: [0, 1800],
                    prepSec: [0, 60], targetSec: [300, 6 * 3600] };
    const step = steps[field] || 1, lim = lims[field] || [0, 9999];
    let v = Number(c[field]) || 0;
    v += delta * step;
    if (field === 'targetSec' && v < lim[0]) { c.targetSec = null; renderCardioSetup(); haptic('light'); return; }
    c[field] = Math.max(lim[0], Math.min(lim[1], v));
    haptic('light');
    renderCardioSetup();
    StorageManager.saveSessionState();
}

// cardioSaveSetupToPlan — "שמור כברירת מחדל": הזמנים שבמסך ההיכון נכתבים
// לתוכנית עצמה. בלי זה השינוי תקף לאימון הנוכחי בלבד — וזו ברירת המחדל.
function cardioSaveSetupToPlan() {
    const c = state.cardio; if (!c) return;
    const item = cardioPlanConfig(c.plan);
    if (!item) { showAlert('התוכנית לא נמצאה.'); return; }
    item.rounds = c.rounds; item.workSec = c.workSec; item.restSec = c.restSec;
    item.prepSec = c.prepSec; item.targetSec = c.targetSec;
    const ok = StorageManager.saveData(StorageManager.KEY_DB_WORKOUTS, state.workouts);
    if (!ok) { showAlert('שמירת התוכנית נכשלה — האחסון המקומי מלא.'); return; }
    if (typeof autoSaveConfigToCloud === 'function') autoSaveConfigToCloud();
    haptic('success');
    showAlert('הזמנים נשמרו בתוכנית.');
}

function renderCardioSetup() {
    const host = document.getElementById('cardio-setup-content');
    const c = state.cardio;
    if (!host || !c) return;
    const prefs = StorageManager.getCardioPrefs();
    const isInterval = c.mode === 'interval';
    const t = cardioTotals(c);

    const stepRow = (label, sub, field, valTxt) => `
        <div class="cs-row">
            <div class="cs-row-txt"><div class="cs-row-k">${label}</div><span class="cs-row-sub">${sub}</span></div>
            <div class="cs-stepper">
                <button class="cs-sq" onclick="_cardioStep('${field}',-1)" aria-label="הפחת">−</button>
                <b>${valTxt}</b>
                <button class="cs-sq" onclick="_cardioStep('${field}',1)" aria-label="הוסף">+</button>
            </div>
        </div>`;

    const comboHtml = (isInterval && c.combos && c.combos.length) ? `
        <div class="obsidian-card cs-card">
            <h3 class="cs-card-t">קומבינציות</h3>
            ${c.combos.map(x => `<div class="cs-combo">
                <span>${escapeHtml(x.text)}</span>
                <span class="cs-combo-r">${x.from === x.to ? 'סבב ' + x.from : `סבב ${x.from}–${x.to}`}</span>
            </div>`).join('')}
        </div>` : '';

    const timesHtml = isInterval ? `
        <div class="obsidian-card cs-card">
            ${stepRow('עבודה', 'אורך סבב', 'workSec', _fmtClock(c.workSec))}
            ${stepRow('מנוחה', 'בין סבבים', 'restSec', _fmtClock(c.restSec))}
            ${stepRow('סבבים', `סה״כ ${_fmtClock(t.workTotalSec)} עבודה`, 'rounds', String(c.rounds))}
            ${stepRow('היכון', 'לפני הגונג הראשון', 'prepSec', _fmtClock(c.prepSec))}
        </div>` : `
        <div class="obsidian-card cs-card">
            ${stepRow('יעד זמן', c.targetSec ? 'הטבעת נסגרת אל היעד' : 'ללא יעד — שעון עולה', 'targetSec',
                      c.targetSec ? _fmtClock(c.targetSec) : 'פתוח')}
        </div>`;

    const soundHtml = isInterval ? `
        <div class="obsidian-card cs-card cs-card--quiet">
            <div class="cs-row">
                <div class="cs-row-txt">
                    <div class="cs-row-k">פעמון קרב</div>
                    <span class="cs-row-sub">גונג, קלאקר ${CARDIO_CLAPPER_AT} שניות, ספירה לאחור</span>
                </div>
                <label class="km-switch">
                    <input type="checkbox" id="cardio-sound-toggle" ${_cardioSoundOn() ? 'checked' : ''}
                           onchange="cardioSetSound(this.checked)">
                    <span class="km-switch-track"></span>
                </label>
            </div>
            <div class="cs-row">
                <div class="cs-row-txt">
                    <div class="cs-row-k">עצור מוזיקה בגונג</div>
                    <span class="cs-row-sub">כבוי — הגונג מתנגן מעל המוזיקה ומעמעם אותה לרגע</span>
                </div>
                <label class="km-switch">
                    <input type="checkbox" id="cardio-solo-toggle" ${prefs.soloDucking ? 'checked' : ''}
                           onchange="cardioSetSolo(this.checked)">
                    <span class="km-switch-track"></span>
                </label>
            </div>
            <div class="cs-row">
                <div class="cs-row-txt"><div class="cs-row-k">עוצמת הגונג</div>
                    <span class="cs-row-sub">באותו ערוץ של המוזיקה</span></div>
                <div class="cs-vol">
                    <input type="range" id="cardio-vol" min="0.1" max="1" step="0.1" value="${prefs.gongVolume}"
                           oninput="cardioSetVolume(this.value)">
                    <button class="pill-btn" onclick="cardioTestGong()">נסה</button>
                </div>
            </div>
        </div>` : '';

    const note = _cardioAudioNote();

    host.innerHTML = `
        <div class="cs-head">
            <div class="cs-eyebrow">אירובי</div>
            <h2 class="cs-title">${escapeHtml(c.plan)}</h2>
            <div class="cs-sub">${isInterval
                ? `${c.rounds} סבבים · ${Math.round(t.totalSec / 60)} דקות`
                : (c.targetSec ? `יעד ${Math.round(c.targetSec / 60)} דקות` : 'ללא יעד זמן')}</div>
        </div>
        ${timesHtml}
        ${soundHtml}
        ${comboHtml}
        ${!isInterval ? `<div class="obsidian-card cs-card cs-card--quiet">
            <div class="cs-note">בסיום האימון נתוני הדופק, הקלוריות והאזורים נשלפים מהשעון מעצמם.
            אימון שהוקלט בשעון בלי הטלפון — הוסף אותו מהארכיון, ב"אימונים מהשעון".</div>
        </div>` : ''}
        ${note ? `<div class="cs-note cs-note--warn">${note}</div>` : ''}
        <div class="cs-actions">
            <button class="btn-main primary-gradient" onclick="startCardioSession()">התחל אימון</button>
            <button class="btn-text" onclick="cardioSaveSetupToPlan()">שמור את הזמנים בתוכנית</button>
        </div>`;
}

function cardioSetSolo(on) {
    StorageManager.saveCardioPrefs({ soloDucking: !!on });
    try {
        if (navigator.audioSession && audioContext) navigator.audioSession.type = on ? 'transient-solo' : 'transient';
    } catch (e) {}
    haptic('light');
}

function cardioSetVolume(v) {
    StorageManager.saveCardioPrefs({ gongVolume: Number(v) });
}

function cardioTestGong() {
    if (!_cardioSoundOn()) StorageManager.saveCardioPrefs({ soundOn: true });
    const _ct = document.getElementById('cardio-sound-toggle');
    if (_ct) _ct.checked = true;
    _cardioArmAudio();
    setTimeout(() => cardioGong(1), 60);
    haptic('light');
}

// ─── מנוע הפאזות ───────────────────────────────────────────────────────────
// כל פאזה שומרת דדליין מוחלט (phaseEndsAt) והטיק מחשב מההפרש — לא מונה tick-ים.
// בלי זה אימון של 48 דקות סוטה בשניות, וחזרה מרקע ממשיכה מפאזה מיושנת.

let _cardioTimer = null;

function startCardioSession() {
    const c = state.cardio; if (!c) return;
    _cardioArmAudio();
    _acquireWakeLock();

    state.workoutStartTime = Date.now();
    state.sessionElapsedSecs = 0;
    startSessionTimer();

    c.startedAt = Date.now();
    c.paused = false; c.pausedAt = null; c.pausedTotalMs = 0;
    c.roundLog = [];
    if (c.mode === 'open') {
        c.phase = 'work'; c.roundIdx = 1;
        c.phaseStartedAt = c.startedAt;
        c.phaseEndsAt = c.targetSec ? c.startedAt + c.targetSec * 1000 : null;
    } else if (c.prepSec > 0) {
        _cardioEnterPhase('prep');
    } else {
        c.roundIdx = 0;
        _cardioEnterPhase('work');
    }
    navigate('ui-cardio');
    renderCardioLive();
    _cardioStartTimer();
    StorageManager.saveSessionState();
}

function _cardioStartTimer() {
    if (_cardioTimer) clearInterval(_cardioTimer);
    _cardioTimer = setInterval(_cardioTick, 100);
}
function _cardioStopTimer() {
    if (_cardioTimer) { clearInterval(_cardioTimer); _cardioTimer = null; }
}

// _cardioEnterPhase — מעבר פאזה: קובע דדליין, מצלצל, ורושם את הסבב.
function _cardioEnterPhase(phase) {
    const c = state.cardio; if (!c) return;
    const now = Date.now();
    _cardioClapperFired = false;
    c.phase = phase;
    c.phaseStartedAt = now;

    if (phase === 'prep') {
        c.phaseEndsAt = now + c.prepSec * 1000;
        c.roundIdx = 0;
    } else if (phase === 'work') {
        c.roundIdx = (c.roundIdx || 0) + 1;
        c.phaseEndsAt = now + c.workSec * 1000;
        c.roundLog.push({ i: c.roundIdx, workSec: 0, restSec: 0, skipped: false,
                          combo: cardioComboFor(c.combos, c.roundIdx) || null });
        cardioGong(1);
        haptic('success');
    } else if (phase === 'rest') {
        c.phaseEndsAt = now + c.restSec * 1000;
        cardioGong(2);
        haptic('medium');
    }
    _cardioSyncUI();
}

// _cardioCloseRound — חותם את הסבב הנוכחי ברשומה: הזמן בפועל, ודגל דילוג.
function _cardioCloseRound(field, actualSec, skipped) {
    const c = state.cardio; if (!c || !c.roundLog.length) return;
    const rec = c.roundLog[c.roundLog.length - 1];
    rec[field] = Math.max(0, Math.round(actualSec));
    if (skipped) rec.skipped = true;
}

function _cardioTick() {
    const c = state.cardio;
    if (!c || c.paused || c.phase === 'done' || c.phase === 'idle') return;

    if (c.mode === 'open') { _cardioSyncUI(); return; }

    const remainMs = (c.phaseEndsAt || 0) - Date.now();
    const remainSec = remainMs / 1000;

    if (!_cardioClapperFired && remainSec <= CARDIO_CLAPPER_AT && remainSec > CARDIO_CLAPPER_AT - 1) {
        _cardioClapperFired = true;
        if (c.phase === 'prep') cardioBlip(); else cardioClapper();
        haptic('light');
    }
    if (c.phase === 'prep' && remainSec <= 3 && remainSec > 0) {
        const whole = Math.ceil(remainSec);
        if (c._lastBlip !== whole) { c._lastBlip = whole; cardioBlip(); }
    }

    if (remainMs <= 0) { _cardioAdvance(false); return; }
    _cardioSyncUI();
}

// _cardioAdvance — סוף פאזה (או דילוג ידני). הסדר: היכון → עבודה →
// (מנוחה → עבודה) × סבבים → סיום.
function _cardioAdvance(manual) {
    const c = state.cardio; if (!c) return;
    const actual = Math.round((Date.now() - (c.phaseStartedAt || Date.now())) / 1000);

    if (c.phase === 'prep') { _cardioEnterPhase('work'); StorageManager.saveSessionState(); return; }

    if (c.phase === 'work') {
        _cardioCloseRound('workSec', manual ? actual : c.workSec, manual);
        if (c.roundIdx >= c.rounds) { finishCardio(); return; }
        if (c.restSec > 0) _cardioEnterPhase('rest');
        else _cardioEnterPhase('work');
        StorageManager.saveSessionState();
        return;
    }

    if (c.phase === 'rest') {
        _cardioCloseRound('restSec', manual ? actual : c.restSec, false);
        _cardioEnterPhase('work');
        StorageManager.saveSessionState();
    }
}

function cardioSkipPhase() {
    const c = state.cardio; if (!c || c.phase === 'done') return;
    haptic('warning');
    if (c.mode === 'open') { finishCardio(); return; }
    _cardioAdvance(true);
}

function cardioTogglePause() {
    const c = state.cardio; if (!c || c.phase === 'done') return;
    const now = Date.now();
    if (!c.paused) {
        c.paused = true; c.pausedAt = now;
    } else {
        const gap = now - (c.pausedAt || now);
        c.paused = false; c.pausedAt = null;
        c.pausedTotalMs = (c.pausedTotalMs || 0) + gap;
        // דחיפת הדדליין קדימה בזמן ההפסקה — אחרת הפאזה "נגמרה" בזמן ההשהיה
        if (c.phaseEndsAt) c.phaseEndsAt += gap;
        if (c.phaseStartedAt) c.phaseStartedAt += gap;
        _cardioArmAudio();
    }
    haptic('medium');
    _cardioSyncUI();
    StorageManager.saveSessionState();
}

// _cardioRecover — חזרה מרקע/רענון: הפאזות שחלפו בזמן שהדף לא רץ מושלמות
// קדימה עד למצב הנוכחי. בלי זה האימון היה ממשיך מפאזה מיושנת.
function _cardioRecover() {
    const c = state.cardio;
    if (!c || c.phase === 'done' || c.phase === 'idle' || c.mode === 'open') return;
    if (c.paused) return;
    let guard = 0;
    while (c.phase !== 'done' && c.phaseEndsAt && c.phaseEndsAt <= Date.now() && guard++ < 200) {
        _cardioAdvance(false);
    }
}

// ─── מסך ה-Live ────────────────────────────────────────────────────────────

function renderCardioLive() {
    const host = document.getElementById('cardio-live-content');
    const c = state.cardio;
    if (!host || !c) return;
    const isInterval = c.mode === 'interval';
    host.innerHTML = `
        <div class="cl-top">
            <div class="cl-round" id="cl-round">—</div>
            <div class="cl-total" id="cl-total">00:00</div>
        </div>
        ${isInterval ? `<div class="cl-rail" id="cl-rail"></div>` : ''}
        <div class="cl-ring">
            <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle class="cl-ring-bg" cx="50" cy="50" r="46"></circle>
                <circle id="cl-ring-bar" class="cl-ring-bar" cx="50" cy="50" r="46"></circle>
            </svg>
            <div class="cl-ring-in">
                <div class="cl-time" id="cl-time">00:00</div>
                <div class="cl-state" id="cl-state">—</div>
            </div>
        </div>
        <div class="cl-cue" id="cl-cue"></div>
        <div class="cl-btm">
            <button class="btn-main cl-pause" id="cl-pause-btn" onclick="cardioTogglePause()">השהה</button>
            <div class="cl-txtrow">
                <button class="cl-txtbtn" onclick="cardioSkipPhase()" id="cl-skip-btn">דלג לסבב הבא</button>
                <button class="cl-txtbtn" onclick="confirmFinishCardio()">סיים אימון</button>
            </div>
        </div>`;
    _cardioSyncUI();
}

function _cardioSyncUI() {
    const c = state.cardio; if (!c) return;
    const q = id => document.getElementById(id);
    const ring = q('cl-ring-bar'), timeEl = q('cl-time'), stateEl = q('cl-state');
    if (!timeEl) return;

    const COLORS = { prep: 'var(--warn)', work: 'var(--accent)', rest: 'var(--success)', done: 'var(--text-dim)' };
    const GLOWS  = { prep: 'rgba(255,214,10,0.45)', work: 'rgba(var(--accent-rgb),0.45)',
                     rest: 'rgba(48,209,88,0.45)', done: 'rgba(142,142,147,0.3)' };
    // הילת הספרות חלשה מהילת הטבעת (0.28 מול 0.45) — בגודל הזה הילה חזקה
    // נקראת כמלבן מואר סביב המספר, בדיוק כמו בטיימר ה-Live
    const TGLOWS = { prep: 'rgba(255,214,10,0.26)', work: 'rgba(var(--accent-rgb),0.28)',
                     rest: 'rgba(48,209,88,0.26)', done: 'rgba(142,142,147,0.2)' };
    const LABELS = { prep: 'היכון', work: c.mode === 'open' ? 'בתנועה' : 'עבודה', rest: 'מנוחה', done: 'סיום' };

    let remainSec, progress;
    if (c.mode === 'open') {
        const elapsed = Math.max(0, Math.round((Date.now() - (c.startedAt || Date.now()) - (c.pausedTotalMs || 0)) / 1000));
        if (c.targetSec) { remainSec = Math.max(0, c.targetSec - elapsed); progress = Math.min(elapsed / c.targetSec, 1); }
        else { remainSec = elapsed; progress = (elapsed % 60) / 60; }
        timeEl.textContent = _fmtClock(remainSec);
    } else {
        const total = c.phase === 'prep' ? c.prepSec : (c.phase === 'rest' ? c.restSec : c.workSec);
        remainSec = Math.max(0, Math.ceil(((c.phaseEndsAt || 0) - Date.now()) / 1000));
        progress = total > 0 ? Math.min(Math.max(1 - remainSec / total, 0), 1) : 1;
        timeEl.textContent = _fmtClock(remainSec);
    }

    const color = COLORS[c.phase] || 'var(--accent)';
    const glow  = GLOWS[c.phase] || GLOWS.work;
    if (ring) {
        ring.style.stroke = color;
        ring.style.filter = `drop-shadow(0 0 8px ${glow})`;
        ring.style.strokeDashoffset = String(CARDIO_RING_CIRC - progress * CARDIO_RING_CIRC);
    }
    timeEl.style.textShadow = `0 0 30px ${TGLOWS[c.phase] || TGLOWS.work}`;
    if (stateEl) { stateEl.textContent = c.paused ? 'מושהה' : (LABELS[c.phase] || ''); stateEl.style.color = color; }

    const roundEl = q('cl-round');
    if (roundEl) {
        roundEl.innerHTML = c.mode === 'open'
            ? escapeHtml(c.plan)
            : `סבב <b>${Math.max(1, c.roundIdx || 1)}</b> / ${c.rounds}`;
    }
    const totalEl = q('cl-total');
    if (totalEl) totalEl.textContent = _fmtClock(state.sessionElapsedSecs || 0) + ' מתחילת האימון';

    const rail = q('cl-rail');
    if (rail && c.mode === 'interval') {
        let html = '';
        for (let i = 1; i <= c.rounds; i++) {
            const cls = i < (c.roundIdx || 1) ? 'done'
                      : i === (c.roundIdx || 1) ? (c.phase === 'rest' ? 'now-rest' : 'now') : '';
            html += `<i class="${cls}"></i>`;
        }
        rail.innerHTML = html;
    }

    const cue = q('cl-cue');
    if (cue) {
        if (c.mode === 'open') {
            cue.innerHTML = `<div class="cl-cue-n">${c.targetSec ? 'נותרו עד היעד' : 'שעון עולה — "סיים אימון" חותם'}</div>`;
        } else if (c.phase === 'prep') {
            const first = cardioComboFor(c.combos, 1);
            cue.innerHTML = `<div class="cl-cue-k">מתחילים</div>
                <div class="cl-cue-v">${first ? escapeHtml(first) : 'סבב 1'}</div>
                <div class="cl-cue-n">גונג בעוד ${_fmtClock(remainSec)}</div>`;
        } else if (c.phase === 'rest') {
            const next = cardioComboFor(c.combos, (c.roundIdx || 1) + 1);
            const nextRound = (c.roundIdx || 1) + 1;
            cue.innerHTML = `${remainSec <= CARDIO_CLAPPER_AT ? `<span class="cl-chip">קלאקר · ${CARDIO_CLAPPER_AT} שניות</span>` : ''}
                <div class="cl-cue-v">${nextRound <= c.rounds
                    ? `סבב ${nextRound}${next ? ' — ' + escapeHtml(next) : ''}` : 'הסבב האחרון הסתיים'}</div>
                <div class="cl-cue-n">גונג בעוד ${_fmtClock(remainSec)}</div>`;
        } else {
            const combo = cardioComboFor(c.combos, c.roundIdx || 1);
            cue.innerHTML = combo
                ? `<div class="cl-cue-k">קומבינציה</div><div class="cl-cue-v">${escapeHtml(combo)}</div>
                   <div class="cl-cue-n">אחריו — ${c.roundIdx >= c.rounds ? 'סיום' : 'מנוחה ' + _fmtClock(c.restSec)}</div>`
                : `<div class="cl-cue-n">אחריו — ${c.roundIdx >= c.rounds ? 'סיום' : 'מנוחה ' + _fmtClock(c.restSec)}</div>`;
        }
    }

    const pauseBtn = q('cl-pause-btn');
    if (pauseBtn) pauseBtn.textContent = c.paused ? 'המשך' : 'השהה';
    const skipBtn = q('cl-skip-btn');
    if (skipBtn) {
        skipBtn.textContent = c.mode === 'open' ? 'סיים ושמור'
            : (c.phase === 'rest' ? 'דלג למנוחה הבאה' : 'דלג לסבב הבא');
    }
    document.body.classList.toggle('cardio-paused', !!c.paused);
}

function confirmFinishCardio() {
    const c = state.cardio; if (!c) return;
    if (c.mode === 'interval' && c.roundIdx < c.rounds) {
        showConfirm(`לסיים את האימון לאחר ${Math.max(0, c.roundIdx - 1)} סבבים שהושלמו?`, () => finishCardio());
        return;
    }
    finishCardio();
}

// ─── סיום ושמירה ───────────────────────────────────────────────────────────

function finishCardio() {
    const c = state.cardio; if (!c) return;
    const actual = Math.round((Date.now() - (c.phaseStartedAt || Date.now())) / 1000);
    if (c.mode === 'open') {
        const elapsed = Math.max(0, Math.round((Date.now() - (c.startedAt || Date.now()) - (c.pausedTotalMs || 0)) / 1000));
        c.roundLog = [{ i: 1, workSec: elapsed, restSec: 0, skipped: false, combo: null }];
    } else if (c.phase === 'work') {
        _cardioCloseRound('workSec', Math.min(actual, c.workSec), actual < c.workSec - 1);
    } else if (c.phase === 'rest') {
        _cardioCloseRound('restSec', actual, false);
    }
    c.phase = 'done';
    c.paused = false;
    // אימון סבבים שנגמר בזמן מזעור: השמירה בצד מתבטלת לפני הניווט לסיכום —
    // אחרת "חזור לאימון" היה מחזיר לאימון שכבר נשמר
    if (isWorkoutMinimized()) _minEndWorkout();
    _cardioStopTimer();
    stopSessionTimer();
    _releaseWakeLock();
    cardioGong(3);
    haptic('success');

    state.workoutDurationMins = state.sessionElapsedSecs ? Math.round(state.sessionElapsedSecs / 60) : 0;
    state.archivedTimestamp = state.archivedTimestamp || Date.now();
    const saved = _saveCardioToArchive('');
    if (saved) _backupArchiveQuietly();
    const noteEl = document.getElementById('summary-note');
    if (noteEl) noteEl.value = '';
    navigate('ui-summary');
    buildSummaryUI();
    StorageManager.saveSessionState();
    if (!saved) _archiveSaveFailed(_retryFinishSave);
}

// CARDIOSUM-START — בלוק טהור, נבדק ב-test/cardio-archive.test.js (אל תסיר את הסמנים)
// buildCardioArchiveEntry — רשומת הארכיון של אימון אירובי. details ריק בכוונה:
// לאירובי אין נפח, וכל מדד נפח באפליקציה נגזר מ-details.
// cardio.rounds הוא מערך של maps (כמו log) — מערך בתוך מערך נדחה ב-Firestore.
function buildCardioArchiveEntry(src) {
    const c = src.cardio || {};
    const rounds = (c.roundLog || []).map(r => ({
        i: r.i, workSec: r.workSec || 0, restSec: r.restSec || 0,
        skipped: !!r.skipped, combo: r.combo || null
    }));
    const workTotalSec = rounds.reduce((s, r) => s + (r.workSec || 0), 0);
    const restTotalSec = rounds.reduce((s, r) => s + (r.restSec || 0), 0);
    const entry = {
        timestamp: src.timestamp,
        date: src.dateStr,
        time: src.timeStr,
        type: src.type,
        kind: 'cardio',
        week: src.week,
        duration: src.duration,
        summary: '',
        details: {},
        exOrder: [],
        log: [],
        note: src.note || '',
        cardio: {
            mode: c.mode === 'open' ? 'open' : 'interval',
            roundsPlanned: c.mode === 'open' ? 1 : (c.rounds || 0),
            roundsDone: rounds.length,
            workSec: c.workSec || 0, restSec: c.restSec || 0, prepSec: c.prepSec || 0,
            targetSec: c.targetSec || null,
            workTotalSec, restTotalSec,
            soundPack: c.soundPack || 'boxing',
            rounds
        },
        nutritionalState: src.nutritionalState || null
    };
    entry.summary = _cardioSummaryText(entry);
    return entry;
}

// _cardioSummaryText — הטקסט נבנה מהרשומה עצמה ולא ממצב האימון, ולכן משמש גם עריכת הערה בארכיון.
// עד v19.23.2 עריכה כזו השאירה רק את שורת הכותרת: הבונה שלה קרא log ו-details, שריקים באירובי.
function _cardioSummaryText(entry) {
    const c = entry.cardio || {};
    const rounds = c.rounds || [];
    const weekLabel = entry.week === 'deload' ? 'Deload' : `Week ${entry.week}`;
    const lines = [
        'GYMPRO ELITE SUMMARY',
        `${entry.type} | אירובי (${c.mode === 'open' ? 'רציף' : 'סבבים'}) | ${weekLabel} | ${entry.date} | ${entry.duration}m`,
        ''
    ];
    if (entry.note) { lines.push(`הערה: ${entry.note}`); lines.push(''); }
    if (c.mode === 'open') {
        lines.push(`זמן בתנועה: ${_fmtClock(c.workTotalSec)}${c.targetSec ? ` (יעד ${_fmtClock(c.targetSec)})` : ''}`);
    } else {
        lines.push(`סבבים: ${rounds.length}/${c.roundsPlanned} · עבודה ${_fmtClock(c.workTotalSec)} · מנוחה ${_fmtClock(c.restTotalSec)}`);
        lines.push(`מתוכנן: ${c.roundsPlanned} × ${_fmtClock(c.workSec)} עבודה / ${_fmtClock(c.restSec)} מנוחה`);
        lines.push('');
        rounds.forEach(r => {
            lines.push(`סבב ${r.i}: עבודה ${_fmtClock(r.workSec)}${r.restSec ? ` · מנוחה ${_fmtClock(r.restSec)}` : ''}` +
                       `${r.skipped ? ' (נקטע)' : ''}${r.combo ? ` | ${r.combo}` : ''}`);
        });
    }
    return lines.join('\n').trimEnd();
}
// CARDIOSUM-END

function _saveCardioToArchive(note) {
    const c = state.cardio; if (!c) return false;
    const ts = state.archivedTimestamp || Date.now();
    state.archivedTimestamp = ts;
    const stamp = _archiveStamp(ts);
    const prev = StorageManager.getArchive().find(a => a.timestamp === ts);
    const entry = buildCardioArchiveEntry({
        timestamp: ts, dateStr: stamp.date, timeStr: stamp.time,
        type: state.type, week: state.week, duration: state.workoutDurationMins || 0,
        note: note || '',
        cardio: Object.assign({}, c, { soundPack: StorageManager.getCardioPrefs().soundPack }),
        nutritionalState: (prev && prev.nutritionalState) || (StorageManager.getNutritionalState() || {}).state || null
    });
    // שיוך שעון שכבר נעשה לרשומה הזו נשמר — הוא לא נגזר מה-state
    if (prev && prev.watch) entry.watch = prev.watch;
    entry.readiness = _readinessAtSave(ts, prev);

    if (!_archiveUpsert(ts, entry)) return false;
    haptic('success');
    return true;
}

// isCardioSession — האם הסשן הנוכחי הוא אירובי שהסתיים/רץ. משמש את מסך הסיכום.
function isCardioSession() {
    return !!(state.cardio && state.cardio.plan && state.type === state.cardio.plan);
}

// buildCardioRoundsHTML — לשונית "ביצוע" של אימון אירובי, במסך הסיכום ובארכיון.
function buildCardioRoundsHTML(entry) {
    const c = entry && entry.cardio;
    if (!c) return '';
    const rounds = Array.isArray(c.rounds) ? c.rounds : [];
    if (c.mode === 'open') {
        return `<div class="obsidian-card">
            <div class="card-header"><h3 class="card-title">אימון רציף</h3>
                <span class="card-vol">${_fmtClock(c.workTotalSec || 0)}</span></div>
            <div class="krow"><span>זמן בתנועה</span><span class="kv">${_fmtClock(c.workTotalSec || 0)}</span></div>
            ${c.targetSec ? `<div class="krow"><span>יעד</span><span class="kv">${_fmtClock(c.targetSec)}</span></div>` : ''}
        </div>`;
    }
    const rowsHtml = rounds.map(r => `
        <div class="cr-row">
            <span class="cr-n">${String(r.i).padStart(2, '0')}</span>
            <span class="cr-w">${_fmtClock(r.workSec || 0)} עבודה${r.combo ? `<span class="cr-c">${escapeHtml(r.combo)}</span>` : ''}</span>
            <span class="cr-r">${r.skipped ? 'נקטע' : (r.restSec ? 'מנוחה ' + _fmtClock(r.restSec) : '—')}</span>
        </div>`).join('');
    return `<div class="obsidian-card">
        <div class="card-header">
            <h3 class="card-title">סבבים ${c.roundsDone || rounds.length}/${c.roundsPlanned || rounds.length}</h3>
            <span class="card-vol">${_fmtClock(c.workTotalSec || 0)}</span>
        </div>
        ${rowsHtml || '<div class="cs-note">לא נרשמו סבבים.</div>'}
    </div>`;
}

// ─── ייבוא אימון מהשעון ────────────────────────────────────────────────────
// אימון שהוקלט בשעון בלי הטלפון יושב במאגר gympro_watch_workouts ואף אחד לא
// רואה אותו. כאן הוא נעשה רשומת ארכיון — **בלחיצה בלבד.** מנגנון שיוצר
// רשומות מעצמו הוא בדיוק סוג הכשל השקט שהאפליקציה נכוותה ממנו.

// _cardioPlanForWatchType — התוכנית האירובית שמצהירה על סוג האימון הזה.
function _cardioPlanForWatchType(wType) {
    const t = String(wType || '').trim().toLowerCase();
    if (!t) return '';
    const names = Object.keys(state.workouts || {}).filter(isCardioWorkout);
    for (const name of names) {
        const cfg = cardioPlanConfig(name);
        const list = (cfg && Array.isArray(cfg.watchTypes)) ? cfg.watchTypes : [];
        if (list.some(x => String(x).trim().toLowerCase() === t)) return name;
    }
    return '';
}

function unlinkedWatchWorkouts() {
    return StorageManager.getWatchWorkouts()
        .filter(w => w && !w.linkedTs && w.start && w.end)
        .sort((a, b) => b.start - a.start);
}

function renderWatchInbox() {
    const host = document.getElementById('watch-inbox-list');
    if (!host) return;
    const list = unlinkedWatchWorkouts();
    const hdr = document.getElementById('watch-inbox-count');
    if (hdr) hdr.textContent = list.length ? `${list.length} ממתינים` : '';
    if (!list.length) {
        host.innerHTML = emptyStateHtml('watch', 'אין אימוני שעון ממתינים',
            'אימון שתקליט בשעון בלי הטלפון יופיע כאן אחרי המשיכה הבאה מהגשר');
        return;
    }
    host.innerHTML = list.map(w => {
        const planName = _cardioPlanForWatchType(w.wType);
        const bits = [`${_fmtHm(w.start)}–${_fmtHm(w.end)}`, `${w.durMin} דק׳`];
        if (w.hrAvg) bits.push(`דופק ${w.hrAvg}${w.hrMax ? '/' + w.hrMax : ''}`);
        if (w.activeKcal) bits.push(`${w.activeKcal} קק״ל`);
        if (w.distanceKm) bits.push(`${w.distanceKm} ק״מ`);
        const dstr = new Date(w.start).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' });
        return `<div class="wi-card">
            <div class="wi-info">
                <span class="wi-title">${escapeHtml(w.wType || 'אימון שעון')}${
                    planName ? `<span class="wi-plan">${escapeHtml(planName)}</span>` : ''}</span>
                <span class="wi-meta">${dstr} · ${escapeHtml(bits.join(' · '))}</span>
            </div>
            <button class="pill-btn wi-add" onclick="adoptWatchWorkout('${escapeJsAttr(w.id)}')">הוסף לארכיון</button>
        </div>`;
    }).join('');
}

// adoptWatchWorkout — יוצר רשומת ארכיון אירובית מאימון שעון ומשייך אותו.
// ה-timestamp הוא סוף האימון בשעון, כדי שההקשר והמוכנות ייגזרו ליום הנכון.
function adoptWatchWorkout(srcId) {
    const rec = StorageManager.getWatchWorkouts().find(w => w && w.id === srcId);
    if (!rec) { showAlert('אימון השעון לא נמצא.'); return; }
    const planName = _cardioPlanForWatchType(rec.wType);
    if (!planName) {
        _openWatchAdoptPicker(srcId);
        return;
    }
    _adoptWatchWorkoutAs(rec, planName);
}

function _openWatchAdoptPicker(srcId) {
    const names = Object.keys(state.workouts || {}).filter(isCardioWorkout);
    if (!names.length) { showAlert('אין תוכנית אירובית לשייך אליה. צור אחת בניהול תוכניות.'); return; }
    const host = document.getElementById('watch-adopt-list');
    const modal = document.getElementById('watch-adopt-modal');
    if (!host || !modal) { _adoptWatchWorkoutAs(StorageManager.getWatchWorkouts().find(w => w.id === srcId), names[0]); return; }
    host.innerHTML = names.map(n => `<button class="wi-pick" onclick="_confirmWatchAdopt('${escapeJsAttr(srcId)}','${escapeJsAttr(n)}')">${escapeHtml(n)}</button>`).join('');
    modal.style.display = 'flex';
}
function closeWatchAdoptModal() {
    const m = document.getElementById('watch-adopt-modal');
    if (m) m.style.display = 'none';
}
function _confirmWatchAdopt(srcId, planName) {
    closeWatchAdoptModal();
    const rec = StorageManager.getWatchWorkouts().find(w => w && w.id === srcId);
    if (rec) _adoptWatchWorkoutAs(rec, planName);
}

function _adoptWatchWorkoutAs(rec, planName) {
    if (!rec) return;
    const ts = rec.end || rec.start || Date.now();
    if (StorageManager.getArchive().some(a => a.timestamp === ts)) {
        showAlert('האימון הזה כבר נמצא בארכיון.');
        return;
    }
    const d = new Date(ts);
    const cfg = _cardioNormalize(cardioPlanConfig(planName));
    const durSec = Math.max(0, Math.round(((rec.end || ts) - (rec.start || ts)) / 1000));
    const entry = buildCardioArchiveEntry({
        timestamp: ts,
        dateStr: d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }),
        timeStr: d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
        type: planName,
        week: state.week || 1,
        duration: rec.durMin || Math.round(durSec / 60),
        note: '',
        cardio: { mode: 'open', rounds: 1, workSec: 0, restSec: 0, prepSec: 0,
                  targetSec: cfg.targetSec,
                  roundLog: [{ i: 1, workSec: durSec, restSec: 0, skipped: false, combo: null }] },
        nutritionalState: (StorageManager.getNutritionalState() || {}).state || null
    });
    entry.watch = _watchAttach(rec, entry.date, 'manual');
    entry.readiness = _readinessAtSave(ts, null);

    if (!StorageManager.saveToArchive(entry)) {
        showAlert('שגיאה: הרשומה לא נשמרה בארכיון — האחסון המקומי מלא.');
        return;
    }
    StorageManager.markWatchLinked(rec.id, ts, 'manual');
    if (typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
        FirebaseManager.saveArchiveToCloud()
            .then(ok => notifyCloudSaveFailure(ok, 'archive', 'גיבוי ארכיון'))
            .catch(() => {});
    }
    haptic('success');
    renderWatchInbox();
    if (typeof renderArchiveList === 'function') renderArchiveList();
    showAlert(`"${planName}" נוסף לארכיון עם נתוני השעון.`);
}

// buildCardioSummaryUI — מסך הסיכום של אימון אירובי. אותה אנטומיה של מסך
// הכוח (כותרת → שלושה מדדים → בורר → הערה → "שמור וסגור"), עם שתי סטיות:
// המדדים העליונים הם זמן/סבבים/עבודה במקום זמן/נפח/סטים, ואין לשונית "מאמן" —
// לאירובי אין סיכום מאמן (ולכן גם אין קריאה ל-AI ואין aiSummary).
function buildCardioSummaryUI(area) {
    const c = state.cardio;
    if (!area || !c) return;
    const { date: dateStr, time: timeStr } = _archiveStamp(state.archivedTimestamp || Date.now());

    const archiveTs = state.archivedTimestamp;
    const entry = archiveTs ? StorageManager.getArchive().find(a => a.timestamp === archiveTs) : null;
    const cc = (entry && entry.cardio) || null;
    const workTotal = cc ? cc.workTotalSec : (c.roundLog || []).reduce((s, r) => s + (r.workSec || 0), 0);
    const roundsDone = cc ? cc.roundsDone : (c.roundLog || []).length;

    const metricsHtml = entry ? buildMetricsPaneHTML(entry) : '';
    const logHtml = entry ? buildCardioRoundsHTML(entry) : '';

    const midStat = c.mode === 'open'
        ? `<div class="stat-col"><div class="stat-val" style="color:var(--accent);">${_fmtClock(workTotal)}</div>
             <div class="stat-lbl">זמן בתנועה</div></div>`
        : `<div class="stat-col"><div class="stat-val" style="color:var(--accent);">${roundsDone}</div>
             <div class="stat-lbl">סבבים</div></div>`;

    area.innerHTML = `
        <div class="summary-header">
            <div class="summary-subtitle">${dateStr} • ${timeStr}</div>
            <div class="summary-subtitle" style="color:var(--text-dim);margin-top:2px;text-transform:none;">${escapeHtml(state.type)}</div>
            <h1 class="summary-title">סיימנו<br>להיום.</h1>
        </div>

        <div class="summary-stats-glass">
            <div class="stat-col">
                <div class="stat-val">${state.workoutDurationMins}<span style="font-size:0.9rem;opacity:0.6;">m</span></div>
                <div class="stat-lbl">משך</div>
            </div>
            ${midStat}
            <div class="stat-col">
                <div class="stat-val">${_fmtClock(workTotal)}</div>
                <div class="stat-lbl">זמן עבודה</div>
            </div>
        </div>

        <div class="segment-wrapper summary-seg">
            <button class="seg-btn active" data-sumtab="metrics" onclick="setSummaryTab('metrics')">מדדים</button>
            <button class="seg-btn" data-sumtab="log" onclick="setSummaryTab('log')">ביצוע</button>
        </div>

        <div id="sum-tab-metrics" class="tab-content active" data-ts="${archiveTs || ''}">${metricsHtml}</div>
        <div id="sum-tab-log" class="tab-content">${logHtml}</div>

        ${_summaryNoteHtml(entry)}
        <button id="summary-save-btn" class="btn-main primary-gradient pulse" onclick="copyResult()" style="margin-top:10px;">שמור וסגור</button>
    `;

    // משיכה אוטומטית של נתוני השעון — אותו מנגנון של אימון כוח
    if (archiveTs) startWatchAutoPull(archiveTs);
}
