/* ============================================================================
 * native-shell.js — שכבת הנייטיב של גרסת iOS (Capacitor). ב-PWA: no-op מלא.
 *
 * נטען ראשון (לפני data.js). Capacitor מזריק את window.Capacitor לפני כל סקריפט,
 * ולכן GPNative.isNative אמין כבר כאן. כל קריאה לפלאגין עטופה — פלאגין חסר
 * (למשל build ישן) לא מפיל את האפליקציה, רק מבטל את היכולת.
 *
 * פלאגינים: GymProNative (Swift שלנו: Keychain, App Group לווידג'ט, HealthKit),
 * CapacitorHttp (מובנה), Haptics, KeepAwake, LocalNotifications, Filesystem.
 * ==========================================================================*/

// ─── GPMIRROR-START — בלוק טהור, נבדק ב-test/native-shell.test.js (אל תסיר את הסמנים)
// מראה עמידה ל-localStorage: WKWebView עלול למחוק אותו בלחץ אחסון.
// מפתחות חיבור (tokens/URLs/API keys) → Keychain; כל השאר → קובץ JSON ב-Library.
function gpMirrorSplit(entries, secretKeys) {
    const secret = new Set(secretKeys || []);
    const secrets = {}, rest = {};
    Object.keys(entries || {}).forEach(k => {
        if (!/^gympro_/.test(k)) return;              // רק מפתחות האפליקציה
        const v = entries[k];
        if (typeof v !== 'string') return;
        if (secret.has(k)) secrets[k] = v; else rest[k] = v;
    });
    return { secrets, rest };
}
// gpMirrorRestorePlan — מה לכתוב חזרה ל-localStorage. לעולם לא דורס ערך קיים:
// המראה היא רשת ביטחון לאחסון שנמחק, לא מקור אמת שגובר על המכשיר.
function gpMirrorRestorePlan(currentKeys, fileData, keychainData) {
    const have = new Set(currentKeys || []);
    const out = {};
    [fileData || {}, keychainData || {}].forEach(src => {
        Object.keys(src).forEach(k => {
            if (!/^gympro_/.test(k) || have.has(k) || typeof src[k] !== 'string') return;
            out[k] = src[k];
        });
    });
    return out;
}
// ─── GPMIRROR-END

// ─── GPHK-START — בלוק טהור, נבדק ב-test/native-shell.test.js (אל תסיר את הסמנים)
// gpHkToBridge — ממיר את הפלט הגולמי של HealthKit (מהפלאגין) **בדיוק** למבנה
// שגשר ה-Health מחזיר ב-doGet: { ok, days, sleep, workouts }. כך syncHealthNutrition
// והמיזוגים (mergeSleepDays/mergeHealthNutritionDays/mergeWatchWorkouts) לא משתנים.
// כל תאריך = YYYY-MM-DD לפי שעון המכשיר (כלל 1 בגבולות הדאטה). זמנים = ms.
const GPHK_SERIES_MIN_STEP = 30;   // זהה לגשר
const GPHK_MAX_POINTS = 200;       // זהה לגשר
const GPHK_NIGHT_GAP_MS = 3 * 3600000;
// HKWorkoutActivityType (rawValue) → שם בסגנון Health Auto Export, כי watchTypes
// בתוכניות הקרדיו ו-WATCH_STRENGTH_RE משווים לשמות האלה.
const GPHK_TYPES = {
    8: 'Boxing', 13: 'Cycling', 16: 'Elliptical', 20: 'Functional Strength Training',
    24: 'Hiking', 35: 'Rowing', 37: 'Running', 44: 'Stair Climbing', 46: 'Swimming',
    50: 'Traditional Strength Training', 52: 'Walking', 57: 'Yoga', 59: 'Core Training',
    63: 'High Intensity Interval Training', 66: 'Pilates', 73: 'Mixed Cardio',
    77: 'Cardio Dance', 80: 'Cooldown', 3000: 'Other'
};
function gpLocalDate(ms) {
    const d = new Date(ms), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function _gpUnionMin(intervals) {
    const iv = intervals.slice().sort((a, b) => a[0] - b[0]);
    let total = 0, cs = null, ce = null;
    iv.forEach(([s, e]) => {
        if (cs === null) { cs = s; ce = e; return; }
        if (s <= ce) { if (e > ce) ce = e; return; }
        total += ce - cs; cs = s; ce = e;
    });
    if (cs !== null) total += ce - cs;
    return Math.round(total / 60000);
}
function _gpAvgIn(samples, from, to) {
    const v = (samples || []).filter(x => x && x.t >= from && x.t <= to && x.v > 0).map(x => x.v);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
function _gpNights(samples) {
    const list = (samples || []).filter(x => x && x.e > x.s).sort((a, b) => a.s - b.s);
    const nights = [];
    let cur = null;
    list.forEach(x => {
        if (!cur || x.s > cur.end + GPHK_NIGHT_GAP_MS) { cur = { start: x.s, end: x.e, items: [] }; nights.push(cur); }
        cur.items.push(x);
        if (x.e > cur.end) cur.end = x.e;
    });
    return nights;
}
function _gpHrSeries(hr, start, end) {
    const durSec = Math.round((end - start) / 1000);
    const step = Math.max(GPHK_SERIES_MIN_STEP, Math.ceil(durSec / GPHK_MAX_POINTS));
    const buckets = new Map();
    (hr || []).forEach(p => {
        if (!Array.isArray(p) || !(p[1] > 0)) return;
        const sec = Math.round((p[0] - start) / 1000);
        if (sec < 0 || sec > durSec) return;
        const b = Math.floor(sec / step) * step;
        if (!buckets.has(b)) buckets.set(b, []);
        buckets.get(b).push(p[1]);
    });
    return [...buckets.keys()].sort((a, b) => a - b).map(b => {
        const v = buckets.get(b);
        const avg = v.reduce((x, y) => x + y, 0) / v.length;
        return [b, Math.round(Math.min(...v)), Math.round(avg), Math.round(Math.max(...v))];
    });
}
function gpHkToBridge(raw) {
    raw = raw || {};
    const r1 = n => Math.round(n * 10) / 10;

    const days = (raw.nutrition || [])
        .filter(d => d && (d.kcal > 0 || d.protein > 0 || d.carbs > 0 || d.fat > 0))
        .map(d => ({ date: gpLocalDate(d.t), calories: Math.round(d.kcal || 0),
                     protein: Math.round(d.protein || 0), carbs: Math.round(d.carbs || 0),
                     fat: Math.round(d.fat || 0) }));

    // שינה: ערכי HKCategoryValueSleepAnalysis — 0 inBed, 1 asleepUnspecified,
    // 2 awake, 3 core, 4 deep, 5 REM. לילה מיוחס ל**תאריך היקיצה** (כמו בגשר).
    const byDate = {};
    _gpNights(raw.sleep).forEach(n => {
        const staged = new Set(n.items.filter(x => x.v >= 3 && x.v <= 5).map(x => x.src));
        // טלפון+שעון כותבים במקביל — כשיש שלבים, רק מקורות השלבים נספרים (בלי כפילות)
        const items = staged.size ? n.items.filter(x => staged.has(x.src)) : n.items;
        const sum = v => Math.round(items.filter(x => x.v === v).reduce((a, x) => a + (x.e - x.s), 0) / 60000);
        const core = sum(3), deep = sum(4), rem = sum(5), unspec = sum(1), awake = sum(2);
        const asleep = core + deep + rem + unspec;
        const inBedIv = n.items.filter(x => x.v === 0).map(x => [x.s, x.e]);
        const inBed = inBedIv.length ? _gpUnionMin(inBedIv) : asleep + awake;
        const date = gpLocalDate(n.end);
        const rec = { date, asleepMin: asleep, inBedMin: inBed, deepMin: deep, remMin: rem,
                      coreMin: core, awakeMin: awake };
        const hrv = _gpAvgIn(raw.hrv, n.start, n.end);
        const resp = _gpAvgIn(raw.resp, n.start, n.end);
        const temp = _gpAvgIn(raw.wristTemp, n.start - 3600000, n.end + 3600000);
        if (hrv)  rec.hrv = Math.round(hrv);
        if (resp) rec.respRate = r1(resp);
        if (temp) rec.wristTempDev = r1(temp);   // °C מוחלט — כמו בגשר (ראה bodylog-logic)
        if (!byDate[date] || asleep > (byDate[date].asleepMin || 0)) byDate[date] = Object.assign(byDate[date] || {}, rec);
    });
    // RHR הוא מדד יומי של אפל — משויך ליום שלו, גם בלי לילה (vitals בלבד)
    (raw.rhr || []).forEach(x => {
        if (!x || !(x.v > 0)) return;
        const date = gpLocalDate(x.t);
        byDate[date] = byDate[date] || { date };
        byDate[date].rhr = Math.round(x.v);
    });
    const sleep = Object.keys(byDate).sort().map(k => byDate[k]);

    const workouts = (raw.workouts || []).filter(w => w && w.s && w.e > w.s).map(w => {
        const series = _gpHrSeries(w.hr, w.s, w.e);
        const bpm = (w.hr || []).filter(p => Array.isArray(p) && p[0] >= w.s && p[0] <= w.e).map(p => p[1]).filter(v => v > 0);
        let name = GPHK_TYPES[w.type] || 'Other';
        if (/^(Running|Walking|Cycling)$/.test(name) && (w.indoor === true || w.indoor === false)) {
            name = (w.indoor ? 'Indoor ' : 'Outdoor ') + (name === 'Running' ? 'Run' : name === 'Walking' ? 'Walk' : 'Cycle');
        }
        const rec = {
            id: new Date(w.s).toISOString(),
            start: w.s, end: w.e, durMin: Math.round((w.e - w.s) / 60000),
            wType: name, isIndoor: w.indoor === true ? 1 : 0,
            hrAvg: bpm.length ? Math.round(bpm.reduce((a, b) => a + b, 0) / bpm.length) : 0,
            hrMax: bpm.length ? Math.round(Math.max(...bpm)) : 0,
            hrMin: bpm.length ? Math.round(Math.min(...bpm)) : 0,
            activeKcal: Math.round(w.activeKcal || 0),
            totalKcal: Math.round(w.totalKcal || 0),
            hrRecovery1: 0,
            hrSeries: series.length ? series : null
        };
        if (w.distanceKm > 0) rec.distanceKm = Math.round(w.distanceKm * 100) / 100;
        return rec;
    });

    return { ok: true, v: 'healthkit', days, sleep, workouts };
}
// ─── GPHK-END

window.GPNative = (function () {
    const C = window.Capacitor;
    const isNative = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());
    const P = name => (isNative && C.Plugins && C.Plugins[name]) || null;
    const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { console.warn('GPNative:', e); return fallback; } };

    // ── HTTP נייטיב: מחליף את JSONP (הזרקת <script> מרוחק) בבקשה רגילה + JSON.parse ──
    async function httpGetJson(url, params, timeoutMs) {
        const http = P('CapacitorHttp');
        if (!http) throw new Error('CapacitorHttp לא זמין ב-build הזה');
        const res = await http.get({ url, params: params || {}, connectTimeout: timeoutMs || 30000,
                                     readTimeout: timeoutMs || 30000, responseType: 'text' });
        if (res.status < 200 || res.status >= 300) throw new Error('הגשר החזיר HTTP ' + res.status);
        const body = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
        try { return JSON.parse(body); }
        catch (e) { throw new Error('תשובת הגשר אינה JSON (' + body.slice(0, 60) + ')'); }
    }

    // ── Haptics — navigator.vibrate לא קיים ב-iOS ──
    function haptic(type) {
        const h = P('Haptics');
        if (!h) return;
        if (type === 'success') h.notification({ type: 'SUCCESS' }).catch(() => {});
        else if (type === 'warning') h.notification({ type: 'WARNING' }).catch(() => {});
        else h.impact({ style: type === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
    }

    // ── מסך דלוק ──
    function keepAwake(on) {
        const k = P('KeepAwake');
        if (!k) return;
        (on ? k.keepAwake() : k.allowSleep()).catch(() => {});
    }

    // ── התראת סיום מנוחה כשהאפליקציה ברקע (ב-foreground הצליל/רטט הקיימים) ──
    const REST_NOTIF_ID = 1001;
    async function scheduleRestEnd(atMs) {
        const n = P('LocalNotifications');
        if (!n || !(atMs > Date.now() + 1000)) return;
        await safe(async () => {
            const perm = await n.checkPermissions();
            if (perm.display !== 'granted') {
                const r = await n.requestPermissions();
                if (r.display !== 'granted') return;
            }
            await n.schedule({ notifications: [{ id: REST_NOTIF_ID, title: 'GymPro', body: 'המנוחה הסתיימה — לסט הבא',
                                                 schedule: { at: new Date(atMs), allowWhileIdle: true } }] });
        });
    }
    function cancelRestEnd() {
        const n = P('LocalNotifications');
        if (n) n.cancel({ notifications: [{ id: REST_NOTIF_ID }] }).catch(() => {});
    }

    // ── ווידג'ט: snapshot ל-App Group + רענון WidgetKit ──
    function widgetWrite(snapshot) {
        const g = P('GymProNative');
        if (!g || !snapshot) return Promise.resolve(false);
        return g.widgetWrite({ json: JSON.stringify(snapshot) }).then(() => true).catch(e => { console.warn('GPNative widget:', e); return false; });
    }

    // ── HealthKit — מחזיר את מבנה הגשר (gpHkToBridge) ──
    async function healthPull(daysBack) {
        const g = P('GymProNative');
        if (!g) throw new Error('פלאגין HealthKit לא זמין ב-build הזה');
        const raw = await g.healthQuery({ days: daysBack || 30 });
        return gpHkToBridge(raw);
    }

    // ── מראה עמידה ל-localStorage ──
    const MIRROR_FILE = 'gympro-mirror.json';
    let _flushTimer = null, _lastSecrets = {};
    function _secretKeys() {
        try { return (typeof StorageManager !== 'undefined' && StorageManager._connectionKeys) ? StorageManager._connectionKeys() : []; }
        catch (e) { return []; }
    }
    function _snapshotLS() {
        const out = {};
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); }
        BigStore.KEYS.forEach(k => { const v = BigStore.get(k); if (v !== null) out[k] = v; else delete out[k]; });   // זורק עד שהנתונים נטענו
        return out;
    }
    async function flushMirror() {
        _flushTimer = null;
        if (BigStore.state !== 'on' && BigStore.state !== 'off') return;   // מראה בלי הארכיון הייתה דורסת את הטובה
        const fs = P('Filesystem'), g = P('GymProNative');
        if (!fs) return;
        const { secrets, rest } = gpMirrorSplit(_snapshotLS(), _secretKeys());
        await safe(() => fs.writeFile({ path: MIRROR_FILE, directory: 'LIBRARY', encoding: 'utf8', data: JSON.stringify(rest) }));
        if (!g) return;
        for (const k of Object.keys(secrets)) {
            if (_lastSecrets[k] === secrets[k]) continue;
            const ok = await safe(() => g.keychainSet({ key: k, value: secrets[k] }).then(() => true), false);
            if (ok) _lastSecrets[k] = secrets[k];   // נחרת רק אחרי כתיבה מוצלחת
        }
        for (const k of Object.keys(_lastSecrets)) {
            if (k in secrets) continue;
            const ok = await safe(() => g.keychainRemove({ key: k }).then(() => true), false);
            if (ok) delete _lastSecrets[k];
        }
    }
    function scheduleFlush() {
        if (_flushTimer) clearTimeout(_flushTimer);
        _flushTimer = setTimeout(flushMirror, 2500);
    }
    async function restoreIfWiped() {
        await new Promise(res => document.addEventListener('DOMContentLoaded', () => BigStore.whenReady(res)));   // storage.js נטען אחרי הקובץ הזה
        const hasApp = Object.keys(_snapshotLS()).some(k => /^gympro_/.test(k));
        if (hasApp && !BigStore.lost.length) return 0;
        const fs = P('Filesystem'), g = P('GymProNative');
        const file = fs ? await safe(async () => JSON.parse((await fs.readFile({ path: MIRROR_FILE, directory: 'LIBRARY', encoding: 'utf8' })).data), {}) : {};
        const kc = g ? await safe(async () => (await g.keychainAll()).items || {}, {}) : {};
        const plan = gpMirrorRestorePlan(Object.keys(_snapshotLS()), file, kc);
        const keys = Object.keys(plan);
        keys.forEach(k => { try { StorageManager.setRaw(k, plan[k]); } catch (e) {} });
        await BigStore.flush();
        return keys.length;
    }

    if (isNative) {
        document.documentElement.classList.add('is-native');
        // שחזור (אם האחסון נמחק) → רענון יחיד; ואז מעקב כתיבות
        restoreIfWiped().then(n => {
            if (n > 0) { location.reload(); return; }
            ['setItem', 'removeItem', 'clear'].forEach(m => {
                const orig = Storage.prototype[m];
                Storage.prototype[m] = function () { const r = orig.apply(this, arguments); if (this === localStorage) scheduleFlush(); return r; };
            });
            scheduleFlush();   // _lastSecrets ריק → הכתיבה הראשונה מיישרת את ה-Keychain
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                if (_flushTimer) { clearTimeout(_flushTimer); flushMirror(); }
                // מנוחה פעילה → התראה למועד הסיום; חזרה לפרונט → ביטול
                try {
                    if (typeof state !== 'undefined' && state.timerInterval && state.startTime && state.restTarget) {
                        scheduleRestEnd(state.startTime + state.restTarget * 1000);
                    }
                } catch (e) {}
            } else {
                cancelRestEnd();
            }
        });
    }

    return { isNative, httpGetJson, haptic, keepAwake, scheduleRestEnd, cancelRestEnd, widgetWrite, healthPull, flushMirror };
})();
