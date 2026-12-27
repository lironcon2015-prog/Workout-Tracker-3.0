/**
 * GymPro Elite - Storage Manager
 * (הגרסה הנוכחית: ראה version.json)
 * Handles all LocalStorage operations. No native alert/confirm.
 */

// ZEROVITAL-START — בלוק טהור, נבדק ב-test/zero-vitals.test.js (אל תסיר את הסמנים)
// ויטל לילי שערכו 0 (או שלילי/לא מספר) = לא נמדד. מוחק את השדה במקום, כך שהרשומה אומרת
// "חסר" — כמו שדות השינה (asleepMin וכו') שנמחקים באותו מצב. ערך חיובי מחוץ לטווח לא נוגעים
// בו: הוא אולי תקלה, אבל גם אולי אמיתי, ו-_validVital ממילא מסנן אותו מהציון. מחזיר כמה נמחקו.
const _ZERO_VITAL_KEYS = ['hrv', 'rhr', 'respRate', 'wristTempDev'];
function _stripZeroVitals(night) {
    let n = 0;
    _ZERO_VITAL_KEYS.forEach(k => {
        if (!(k in night)) return;
        const v = night[k];
        if (v === null || typeof v !== 'number' || !isFinite(v) || v <= 0) { delete night[k]; n++; }
    });
    return n;
}
// ZEROVITAL-END

// SIZEDIAG-START
// פירוט גודל מסמך לפי שדה — מה תופס מקום. מחזיר [[שדה, בייטים], ...] מהגדול לקטן.
// אורך UTF-8 של ה-JSON (עברית = 2 בייט לתו) — אותו קירוב של _estimateDocSize.
function _docSizeBreakdown(obj, limit) {
    const enc = (v) => { try { const j = JSON.stringify(v); return j ? unescape(encodeURIComponent(j)).length : 0; } catch (e) { return 0; } };
    return Object.keys(obj || {})
        .map(k => [k, enc(obj[k])])
        .filter(([, b]) => b > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit || 5);
}
// אזהרת הארכיון נמדדת על ה-chunk הגדול ביותר — מגבלת ה-1MB היא למסמך,
// לא לסכום ה-batch. הסכום הקודם הקפיץ אזהרה כוזבת בכל כתיבה מלאה.
function _archiveWarnBytes(chunkJsons, writeIdx) {
    let max = 0, idx = -1;
    (writeIdx || []).forEach(i => { const b = (chunkJsons[i] || '').length; if (b > max) { max = b; idx = i; } });
    return { bytes: max, idx };
}
// SIZEDIAG-END

// WMWEIGHT-START
// משקל אחרון לפי יחידה: { exName: { kg: 80, plates: 5 } }. המפה הישנה (gympro_weights,
// { exName: 80 }) נשמרה רק ביחידת ברירת המחדל של התרגיל — לכן היא משמשת fallback
// ליחידה הזו בלבד, ונשארת מעודכנת עבור הצרכנים הישנים (הצעות לשעון, איחוד שמות).
function _pickLastWeight(legacy, byMode, exName, mode, defaultMode) {
    if (mode) {
        const m = byMode && byMode[exName];
        if (m && m[mode] != null) return m[mode];
        if (mode !== defaultMode) return null;
    }
    return (legacy && legacy[exName]) || null;
}
// מחזיר את שתי המפות אחרי כתיבה (עותקים — לא משנה את הקלט). bw לא נשמר (אין משקל).
function _writeLastWeight(legacy, byMode, exName, weight, mode, defaultMode) {
    const m = mode || defaultMode;
    const outLegacy = Object.assign({}, legacy || {});
    const outByMode = Object.assign({}, byMode || {});
    if (m === 'bw') return { legacy: outLegacy, byMode: outByMode };
    outByMode[exName] = Object.assign({}, outByMode[exName] || {}, { [m]: weight });
    if (m === defaultMode) outLegacy[exName] = weight;
    return { legacy: outLegacy, byMode: outByMode };
}
// WMWEIGHT-END


// SESSIONWORKOUT-START
function _sessionIsWorkout(saved) {
    return !!(saved && saved.state && saved.state.workoutStartTime);
}
// SESSIONWORKOUT-END

// BIGSTORE-START — נבדק ב-test/big-store.test.js (אל תסיר את הסמנים)
// הנתונים הגדולים יושבים ב-IndexedDB: ל-localStorage יש ב-Safari תקרה קבועה של כ-5MB, בלי קשר למקום בטלפון.
// הקריאה נשארת סינכרונית, מעותק בזיכרון שנטען פעם אחת בעלייה (onAppReady ממתין לו).
// כתיבה: קודם localStorage — כדי שאימון שנשמר ישרוד סגירה מיידית — ואז העברה ל-IndexedDB, ורק אחרי
// שההעברה אושרה המפתח נמחק מ-localStorage. לכן ערך שנמצא שם בעלייה הוא תמיד החדש יותר, והוא הקובע.
const BigStore = {
    KEYS: ['gympro_archive', 'gympro_food_log', 'gympro_food_db', 'gympro_nutrition_raw', 'gympro_ai_history', 'gympro_watch_workouts'],
    DB: 'gympro-data', STORE: 'kv',
    MARK: '__gp_big',      // המפתחות שעברו. בלי קידומת gympro — שייך למכשיר, לא לגיבוי
    state: 'loading',      // loading · on · off (אין IndexedDB: הכל ב-localStorage כמו קודם) · blocked (הנתונים קיימים אבל לא נקראו)
    lost: [],              // מפתחות שסומנו כמועברים ולא נמצאו בשום מקום
    lastErr: '',
    _mem: {}, _dirty: new Set(), _direct: {}, _waiting: [], _db: null, _job: null, _timer: null,

    has(key) { return this.KEYS.includes(key); },

    // לפני שהנתונים נטענו — זורק. ערך ריק כאן היה נראה כמו "אין אימונים", נשמר מעל האמיתי ונדחף לענן.
    _check() { if (this.state === 'loading' || this.state === 'blocked') throw new Error('STORAGE_NOT_READY'); },

    get(key) {
        this._check();
        const v = this.state === 'off' ? localStorage.getItem(key) : this._mem[key];
        return v === undefined || v === 'null' ? null : v;
    },

    set(key, str) {
        this._check();
        if (this.state === 'off') { localStorage.setItem(key, str); return; }
        try {
            localStorage.setItem(key, str);
            delete this._direct[key];
        } catch (e) {
            // גדול מכל localStorage — ישר ל-IndexedDB. הערך הקודם נשמר בצד למקרה שגם הוא ידחה.
            if (this.lastErr || !/quota/i.test((e && e.name) || '')) throw e;
            if (!(key in this._direct)) this._direct[key] = this._mem[key];
        }
        this._mem[key] = str;
        this._dirty.add(key);
        this._schedule(300);
    },

    // 'null' ב-localStorage הוא סימן מחיקה: בלעדיו מחיקה שנקטעה הייתה מחזירה את הערך מ-IndexedDB
    remove(key) {
        this._check();
        if (typeof indexedDB === 'undefined') localStorage.removeItem(key); else this.set(key, 'null');
    },

    // ── טעינה ──
    async load() {
        let marks = [];
        try { marks = JSON.parse(localStorage.getItem(this.MARK)) || []; } catch (e) {}
        const here = {};
        this.KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) here[k] = v; });
        const needed = marks.filter(k => !(k in here));
        let saved = null;
        for (let i = 0; i < (needed.length ? 3 : 1) && !saved; i++) {
            try { saved = await this._readAll(); } catch (e) { this._fail(e); }
        }
        if (!saved && needed.length) { this.state = 'blocked'; this._showBlocked(); return; }
        if (saved) {
            this.lastErr = '';
            this.KEYS.forEach(k => { const v = k in here ? here[k] : saved[k]; if (v !== undefined) this._mem[k] = v; });
            this.lost = needed.filter(k => saved[k] === undefined);
            Object.keys(here).forEach(k => this._dirty.add(k));
        }
        this.state = saved ? 'on' : 'off';
        this._waiting.splice(0).forEach(fn => { try { fn(); } catch (e) { setTimeout(() => { throw e; }); } });
        if (this._dirty.size) this._schedule(1000);
    },
    whenReady(fn) { if (this.state === 'on' || this.state === 'off') fn(); else this._waiting.push(fn); },

    // ── העברה ל-IndexedDB ──
    _schedule(ms) {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.flush(), ms);
    },
    // flush — true כשהכל עבר ל-IndexedDB
    flush() {
        if (this.state !== 'on') return Promise.resolve(false);
        if (!this._job) this._job = this._drain().finally(() => { this._job = null; });
        return this._job;
    },
    async _drain() {
        while (this._dirty.size) {
            const keys = [...this._dirty];
            this._dirty.clear();
            try {
                await this._move(keys).catch(() => this._move(keys));   // iOS מנתק את החיבור ברקע — ניסיון שני פותח חדש
                this.lastErr = '';
            } catch (e) {
                this._fail(e);
                keys.forEach(k => {
                    if (!(k in this._direct)) { this._dirty.add(k); return; }   // עדיין שמור ב-localStorage, יעבור בפעם הבאה
                    this._mem[k] = this._direct[k];                             // לא נשמר בשום מקום — חוזרים לערך האמיתי
                    delete this._direct[k];
                    if (typeof showAlert === 'function') showAlert(`השינוי האחרון לא נשמר במכשיר (${this.lastErr}).`);
                });
                return false;
            }
        }
        return true;
    },
    async _move(keys) {
        const moved = {};
        await this._tx('readwrite', store => keys.forEach(k => {
            // קוראים עכשיו ולא בזמן השמירה: חלון נוסף של האפליקציה אולי כתב בינתיים, או כבר העביר
            const v = k in this._direct ? this._mem[k] : localStorage.getItem(k);
            if (v === null || v === undefined) return;
            moved[k] = v;
            if (v === 'null') store.delete(k); else store.put(v, k);
        }));
        const marks = new Set();
        try { (JSON.parse(localStorage.getItem(this.MARK)) || []).forEach(k => marks.add(k)); } catch (e) {}
        Object.keys(moved).forEach(k => {
            if (k in this._direct) {
                if (this._mem[k] !== moved[k]) return;
                delete this._direct[k];
                localStorage.removeItem(k);
            } else if (localStorage.getItem(k) === moved[k]) localStorage.removeItem(k);
            if (moved[k] === 'null') marks.delete(k); else marks.add(k);
        });
        localStorage.setItem(this.MARK, JSON.stringify([...marks]));
    },
    // safe — האם כל מה שנשמר נמצא על המכשיר ולא רק בזיכרון. נקרא לפני מחיקת הסשן ולפני טעינה מחדש.
    async safe() {
        const direct = Object.keys(this._direct);
        if (!direct.length) return true;
        await this.flush();
        return !this.lastErr;
    },
    forgetLost() {
        try { localStorage.setItem(this.MARK, JSON.stringify((JSON.parse(localStorage.getItem(this.MARK)) || []).filter(k => !this.lost.includes(k)))); } catch (e) {}
    },

    // ── IndexedDB ──
    _fail(e) { this.lastErr = (e && (e.name !== 'Error' && e.name || e.message)) || 'שגיאה לא ידועה'; console.error('GymPro: big store', e); },
    _open() {
        if (this._db) return Promise.resolve(this._db);
        return new Promise((res, rej) => {
            const req = indexedDB.open(this.DB, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(this.STORE);
            req.onerror = () => rej(req.error);
            req.onsuccess = () => {
                const db = this._db = req.result;
                db.onclose = () => { if (this._db === db) this._db = null; };
                res(db);
            };
        });
    },
    _tx(mode, work) {
        const run = this._open().then(db => new Promise((res, rej) => {
            const tx = db.transaction(this.STORE, mode, { durability: 'strict' });
            tx.oncomplete = () => res();
            tx.onerror = tx.onabort = () => rej(tx.error || new Error('הכתיבה נקטעה'));
            work(tx.objectStore(this.STORE));
        }));
        let timer;
        const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('אין תשובה מהאחסון')), mode === 'readonly' ? 4000 : 15000); });
        return Promise.race([run, limit]).catch(e => { this._db = null; throw e; }).finally(() => clearTimeout(timer));
    },
    async _readAll() {
        const out = {};
        await this._tx('readonly', store => this.KEYS.forEach(k => {
            const r = store.get(k);
            r.onsuccess = () => { if (typeof r.result === 'string') out[k] = r.result; };
        }));
        return out;
    },

    // הנתונים קיימים אבל לא נקראו. לא ממשיכים: אפליקציה "ריקה" הייתה שומרת מעליהם ודוחפת את הריק לענן.
    _showBlocked() {
        const show = () => {
            const el = document.createElement('div');
            el.id = 'storage-blocked';
            el.innerHTML = `<h2>הנתונים לא נטענו</h2><p>האימונים ויומן המזון שמורים במכשיר, אבל הדפדפן לא החזיר אותם. לא נמחק דבר.</p>
                <button type="button">נסה שוב</button><p class="sb-why">אם זה חוזר: סגור את האפליקציה לגמרי ופתח שוב.<br>סיבה: <bdi></bdi></p>`;
            el.querySelector('bdi').textContent = this.lastErr;
            el.querySelector('button').onclick = () => window.location.reload();
            document.body.appendChild(el);
        };
        if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
    }
};
if (typeof indexedDB === 'undefined') BigStore.state = 'off';
else {
    // חלון נוסף של האפליקציה שמר — הזיכרון כאן מתעדכן. מחיקה (null) היא ההעברה שלו, לא שינוי.
    window.addEventListener('storage', e => {
        if (e.key && e.newValue !== null && BigStore.has(e.key)) { BigStore._mem[e.key] = e.newValue; delete BigStore._direct[e.key]; }
    });
    BigStore.load();
}
// BIGSTORE-END

// onAppReady — במקום DOMContentLoaded בכל קוד עלייה שנוגע בנתונים: רץ אחרי שגם ה-DOM וגם BigStore מוכנים
function onAppReady(fn) { document.addEventListener('DOMContentLoaded', () => BigStore.whenReady(fn)); }
function reloadApp() { BigStore.safe().catch(() => {}).then(() => window.location.reload()); }

const StorageManager = {
    KEY_WEIGHTS:      'gympro_weights',
    KEY_WEIGHTS_MODE: 'gympro_weights_mode',  // { exName: { kg, plates } } — משקל אחרון לפי יחידה
    KEY_RM:           'gympro_rm',
    KEY_EXERCISE_TM:  'gympro_exercise_tm',   // TM קבוע לתרגילי מיין (מוגדר בהגדרות) — חוסך הזנת 1RM כל אימון
    KEY_EXERCISE_TM_AT: 'gympro_exercise_tm_at',  // { exName: epoch } — מתי עודכן ה-TM לאחרונה (תזכורת שבוע 1)
    KEY_ARCHIVE:      'gympro_archive',
    KEY_DB_EXERCISES: 'gympro_db_exercises',
    KEY_DB_WORKOUTS:  'gympro_db_workouts',
    KEY_META:         'gympro_workout_meta',
    KEY_SESSION:      'gympro_current_session',
    KEY_ANALYTICS:    'gympro_analytics_prefs',
    KEY_GEMINI_KEY:   'gympro_gemini_key',
    KEY_AI_MODELS:    'gympro_ai_models',
    KEY_AI_PERSONA:   'gympro_ai_persona',
    KEY_AI_HISTORY:   'gympro_ai_history',
    KEY_COACH_MEMORY: 'gympro_coach_memory',
    KEY_MEMORY_BOX:   'gympro_memory_box',            // תיבת זיכרון וניסיון — כללים מאושרים שהמאמן מבקש והמשתמש מאשר
    KEY_AI_DISPLAY_CUTOFF: 'gympro_ai_display_cutoff',
    KEY_NUTRITION:    'gympro_nutrition',
    KEY_NUTRITION_LOG: 'gympro_nutrition_log',
    KEY_NUTRITION_DAILY: 'gympro_nutrition_daily',   // ייבוא MFP — קלוריות/מאקרו לפי יום
    KEY_SLEEP_DAILY:     'gympro_sleep_daily',        // שינה + התאוששות לפי יום (Apple Health)
    KEY_VITAL_LOCK:      'gympro_vital_lock',         // קיבוע ויטלי הבוקר ליום הנוכחי (ראה _vitalLockApply)
    KEY_NUTRITION_NOTES: 'gympro_nutrition_notes',   // הערה חופשית לפי יום — עצמאי מ-NUTRITION_DAILY
    KEY_TARGET_HISTORY:  'gympro_target_history',     // לוג יעדי קלוריות/מאקרו אפקטיבי-מתאריך (v16.91)
    KEY_NUTRITION_RAW:   'gympro_nutrition_raw',      // הקובץ הגולמי המקורי (שורה לכל ארוחה)
    KEY_BODY_PROFILE:    'gympro_body_profile',        // מין/גיל/גובה/רמת פעילות — לחישוב TDEE
    KEY_PROFILE_REVIEW:  'gympro_profile_review',       // תזכורת בדיקת פרופיל AI: חותמת אישור + snapshot פאזה (מקומי, לא לסנכרון)
    KEY_MFP_BRIDGE_URL:   'gympro_mfp_bridge_url',    // Apps Script Web App URL
    KEY_MFP_BRIDGE_TOKEN: 'gympro_mfp_bridge_token',  // token סודי לגשר
    KEY_MFP_BRIDGE_ON:    'gympro_mfp_bridge_on',     // האם גשר MFP פעיל (ברירת מחדל: דלוק)
    KEY_HEALTH_BRIDGE_URL:   'gympro_health_bridge_url',    // גשר תזונה Apple Health
    KEY_HEALTH_BRIDGE_TOKEN: 'gympro_health_bridge_token',  // token סודי לגשר ה-Health
    KEY_HEALTH_BRIDGE_ON:    'gympro_health_bridge_on',     // האם גשר Health פעיל (ברירת מחדל: דלוק)
    KEY_HEALTH_PULL_NUTRITION: 'gympro_health_pull_nutrition', // משיכת תזונה מהגשר (כבוי כברירת מחדל; הגשר לשינה)
    KEY_HEALTH_PULL_WORKOUTS:  'gympro_health_pull_workouts',  // משיכת אימוני שעון מהגשר (דלוק כברירת מחדל)
    KEY_WATCH_WORKOUTS:      'gympro_watch_workouts',       // מאגר-ביניים של אימוני Apple Watch (טרם שויכו)
    KEY_HR_ZONES:            'gympro_hr_zones',             // גבולות אזורי דופק: אוטומטי מרזרבה, או ידני
    KEY_HEALTH_LAST_SYNC:    'gympro_health_last_sync',     // timestamp משיכה מוצלחת אחרונה מהגשר
    KEY_WATCH_BRIDGE_URL:   'gympro_watch_bridge_url',    // Apps Script proxy לגשר השעון
    KEY_WATCH_BRIDGE_TOKEN: 'gympro_watch_bridge_token',  // SECRET_TOKEN לגשר השעון
    KEY_WATCH_BRIDGE_ON:    'gympro_watch_bridge_on',     // האם גשר השעון פעיל (ברירת מחדל: כבוי)
    KEY_BODYLOG:      'gympro_bodylog',
    KEY_SOUND:        'gympro_sound_enabled',
    KEY_COPY_INCLUDE_COACH: 'gympro_copy_include_coach',
    KEY_ARCHIVE_COPY_COACH: 'gympro_archive_copy_coach',
    KEY_COACH_PROMPTS:      'gympro_coach_prompts',
    KEY_FOOD_LOG:     'gympro_food_log',     // יומן מזון פנימי — רשומות לפי יום
    KEY_FOOD_DB:      'gympro_food_db',        // מאגר מזון: קאש OFF + מותאמים + מועדפים
    KEY_USDA_KEY:     'gympro_usda_key',        // מפתח USDA FoodData Central (אופציונלי)
    KEY_BACKUP_BRIDGE_URL:   'gympro_backup_bridge_url',    // גשר גיבוי שבועי לאימייל (Apps Script)
    KEY_BACKUP_BRIDGE_TOKEN: 'gympro_backup_bridge_token',  // token סודי לגשר הגיבוי
    KEY_BACKUP_BRIDGE_ON:    'gympro_backup_bridge_on',     // האם גיבוי שבועי פעיל (ברירת מחדל: כבוי — דורש הקמת גשר)
    KEY_BACKUP_LAST:         'gympro_backup_last',          // timestamp שליחת גיבוי מוצלחת אחרונה
    KEY_CONN_FP:             'gympro_conn_fp',              // טביעת אצבע של מפתחות החיבור — לזיהוי שינוי
    KEY_CONN_FP_AT:          'gympro_conn_fp_at',           // timestamp גיבוי חיבורים אוטומטי אחרון
    KEY_WIDGET_BRIDGE_URL:   'gympro_widget_bridge_url',    // גשר ווידג'ט אייפון (Apps Script + Scriptable)
    KEY_WIDGET_BRIDGE_TOKEN: 'gympro_widget_bridge_token',  // token סודי לגשר הווידג'ט
    KEY_WIDGET_BRIDGE_ON:    'gympro_widget_bridge_on',     // האם דחיפת snapshot לווידג'ט פעילה (ברירת מחדל: כבוי)
    KEY_WIDGET_LAST_PUSH:    'gympro_widget_last_push',     // timestamp דחיפת snapshot מוצלחת אחרונה
    KEY_PHOTO_BRIDGE_URL:   'gympro_photo_bridge_url',    // גשר תמונות התקדמות — Google Drive (Apps Script)
    KEY_PHOTO_BRIDGE_TOKEN: 'gympro_photo_bridge_token',  // token סודי לגשר התמונות
    KEY_PHOTO_BRIDGE_ON:    'gympro_photo_bridge_on',     // האם גשר התמונות פעיל (ברירת מחדל: כבוי)
    KEY_PHOTO_INDEX:        'gympro_photo_index',         // אינדקס תמונות קל [{date, driveId, bytes}] — רוכב על config, בלי bytes של תמונות
    KEY_PHOTO_TREND:        'gympro_photo_trend',         // זיכרון ניתוח ה-AI המשורשר (JSON קטן) — רוכב על config
    KEY_CARDIO_PREFS:       'gympro_cardio_prefs',        // אירובי: ערכת צליל, עוצמת גונג, "עצור מוזיקה בגונג"
    KEY_CARDIO_SEEDED:      'gympro_cardio_seeded',       // דגל זריעת תוכניות האירובי (נחרת רק אחרי כתיבה מוצלחת)
    KEY_CARDIO_THUMBS:      'gympro_cardio_thumbs',       // דגל החלפת תמונות האירובי לתמונות המיועדות
    KEY_WT_SKIPS:           'gympro_wt_skips',            // דילוג ידני על אימון { key: timestamp } — מקומי, לא לסנכרון

    getUsdaKey() { return localStorage.getItem(this.KEY_USDA_KEY) || ''; },
    saveUsdaKey(k) { localStorage.setItem(this.KEY_USDA_KEY, (k || '').trim()); },

    // isDateKey — שומר-סף יחיד לכל דאטה שמפתחה יום ('YYYY-MM-DD'). כל הצרכנים
    // עושים date.split, ולכן מפתח לא-תקין אינו "רשומה חריגה" אלא חריגה שמפילה מסך.
    isDateKey(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); },
    _todayKey() { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; },

    // ── אירובי: העדפות צליל וזמן ──────────────────────────────────────────
    CARDIO_PREFS_DEFAULT: { soundPack: 'boxing', gongVolume: 0.7, soloDucking: false, soundOn: true },
    getCardioPrefs() {
        const p = this.getData(this.KEY_CARDIO_PREFS) || {};
        return Object.assign({}, this.CARDIO_PREFS_DEFAULT, p);
    },
    saveCardioPrefs(p) {
        const merged = Object.assign({}, this.getCardioPrefs(), p || {});
        merged.gongVolume = Math.max(0.1, Math.min(1, Number(merged.gongVolume) || 0.7));
        return this.saveData(this.KEY_CARDIO_PREFS, merged);
    },

    // גישה גולמית לכל מפתח, בלי לדעת איפה הוא יושב. קוד שעובר על "כל המפתחות" חייב לעבור כאן ולא ב-localStorage.
    getRaw(key) { return BigStore.has(key) ? BigStore.get(key) : localStorage.getItem(key); },
    setRaw(key, str) { if (BigStore.has(key)) BigStore.set(key, str); else localStorage.setItem(key, str); },
    removeRaw(key) { if (BigStore.has(key)) BigStore.remove(key); else localStorage.removeItem(key); },
    appKeys() {
        const keys = new Set();
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (this._isAppKey(k) && !BigStore.has(k)) keys.add(k); }
        BigStore.KEYS.forEach(k => { if (BigStore.get(k) !== null) keys.add(k); });
        return [...keys];
    },

    getData(key) {
        const raw = BigStore.has(key) ? BigStore.get(key) : undefined;   // מחוץ ל-try: "עוד לא נטען" אינו "ריק"
        try { return JSON.parse(raw === undefined ? localStorage.getItem(key) : raw); }
        catch(e) { console.error('GymPro: storage read error', key, e); return null; }
    },

    // quiet — הקורא מציג את הכשל בעצמו (למשל שמירת אימון), בלי ההודעה הכללית
    saveData(key, data, quiet) {
        try {
            this.setRaw(key, JSON.stringify(data));
            if (this._COACH_DRIVE_KEYS.includes(key)) this._coachDriveChanged();
            return true;
        } catch(e) {
            console.error('GymPro: storage write error', key, e);
            this._lastWriteErr = (e && e.name) || 'Error';
            if (this._writeFails) this._writeFails.push(key);
            else if (this.isQuotaFail() && !quiet) showAlert('האחסון של האפליקציה מלא, והשינוי האחרון לא נשמר. ' + this.FREE_SPACE_HOW);
            return false;
        }
    },

    // collectWriteFails — מריץ שלבי כתיבה [מפתח, פונקציה] ומחזיר את המפתחות שלא נכתבו, בלי הודעה
    // לכל אחד: שחזור מהענן כותב עשרות מפתחות, והקורא מציג תוצאה אחת. שלב שנפל אינו עוצר את הבאים.
    _writeFails: null,
    collectWriteFails(steps) {
        const fails = this._writeFails = [];
        try {
            steps.forEach(([key, write]) => {
                try { write(); }
                catch (e) { console.error('GymPro: restore write error', key, e); this._lastWriteErr = (e && e.name) || 'Error'; fails.push(key); }
            });
        } finally { this._writeFails = null; }
        return fails;
    },

    // ── מקום באחסון המקומי (v19.23.3) ─────────────────────────────────────────
    // עד v19.23.2 התקרה התגלתה רק כשאימון כבר לא נשמר. עכשיו: אזהרה מוקדמת בעלייה
    // (maybeShowStorageBanner), וכל כשל כתיבה נושא את סיבתו.
    FREE_SPACE_HOW: 'כדי לפנות מקום: הגדרות ← מאמן ← מחק היסטוריה (שיחות עם המאמן), ואז לסגור את האפליקציה ולפתוח אותה שוב. אין צורך למחוק אימונים.',
    STORAGE_LABELS: {
        gympro_archive: 'ארכיון אימונים', gympro_food_log: 'יומן מזון', gympro_food_db: 'מאגר מזון',
        gympro_nutrition_raw: 'קובץ MFP', gympro_nutrition_daily: 'סיכומי תזונה', gympro_sleep_daily: 'שינה והתאוששות',
        gympro_ai_history: 'שיחות עם המאמן', gympro_coach_memory: 'זיכרון המאמן', gympro_watch_workouts: 'אימוני שעון', gympro_db_workouts: 'תוכניות',
        gympro_db_exercises: 'מאגר תרגילים', gympro_bodylog: 'שקילות', gympro_current_session: 'אימון פתוח'
    },
    // STORAGEROOM-START — בלוק טהור, נבדק ב-test/storage-full.test.js (אל תסיר את הסמנים)
    _lastWriteErr: '',
    isQuotaFail() { return /quota/i.test(this._lastWriteErr); },
    writeFailReason() {
        return this.isQuotaFail() ? 'האחסון של האפליקציה מלא' : `הדפדפן דחה את הכתיבה (${this._lastWriteErr || 'סיבה לא ידועה'})`;
    },

    // storageShares — מה תופס מקום, מהגדול לקטן. באחוזים ולא ב-MB: תו עברי עולה כפול ב-Safari,
    // ולכן גודל מוחלט היה מטעה.
    storageShares() {
        const rows = [];
        let total = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            const chars = key.length + (localStorage.getItem(key) || '').length;
            total += chars;
            rows.push({ key, chars, label: this.STORAGE_LABELS[key] || key });
        }
        rows.forEach(x => { x.pct = total ? Math.round(x.chars / total * 100) : 0; });
        return rows.sort((a, b) => b.chars - a.chars);
    },

    // isStorageLow — אין API שמחזיר את התקרה של localStorage, והיא שונה בין דפדפנים. לכן בודקים
    // בפועל: כותבים מחרוזת עברית באורך המרווח הדרוש ומוחקים מיד. מתחת ל-ROOM_SKIP_CHARS רחוקים
    // מכל תקרה מוכרת, ולא כותבים כלל. המפתח בלי קידומת gympro — לא נכנס לגיבוי ולמראה של iOS.
    ROOM_KEY: '__gp_room',
    ROOM_SKIP_CHARS: 1500000,
    ROOM_MIN_CHARS: 300000,         // בערך חודש של אימונים עם סדרת דופק ויומן מזון
    isStorageLow() {
        try {
            localStorage.removeItem(this.ROOM_KEY);   // שארית מבדיקה שנקטעה
            if (this.storageShares().reduce((sum, x) => sum + x.chars, 0) < this.ROOM_SKIP_CHARS) return false;
            localStorage.setItem(this.ROOM_KEY, 'א'.repeat(this.ROOM_MIN_CHARS));
            return false;
        } catch (e) {
            return /quota/i.test((e && e.name) || '');
        } finally {
            try { localStorage.removeItem(this.ROOM_KEY); } catch (e) { /* אחסון חסום */ }
        }
    },
    // STORAGEROOM-END

    // דאטה שנכנסת לקבצי המאמן בדרייב (coach-drive-logic.js) — שמירה שלה מתזמנת סנכרון.
    // כל הכתיבות של המפתחות האלה עוברות ב-saveData, ולכן זו נקודת החיבור היחידה.
    _COACH_DRIVE_KEYS: ['gympro_archive', 'gympro_bodylog', 'gympro_nutrition_daily', 'gympro_food_log',
        'gympro_nutrition_raw', 'gympro_sleep_daily', 'gympro_vital_lock', 'gympro_memory_box'],
    _coachDriveChanged() {
        try { if (typeof CoachDrive !== 'undefined') CoachDrive.onDataChanged(); } catch (e) { /* לא קריטי */ }
    },

    // ── הגנת טעינה של התוכניות/התרגילים (v19.14.1) ─────────────────────────
    // עד v19.14.0: קריאה שנכשלה (getData מחזיר null על כל שגיאה) או ערך ריק נחשבו
    // "אין תוכניות", וברירות המחדל **נשמרו מעל** הדאטה האמיתית — ומשם נדחפו לענן
    // בסנכרון הבא (set מלא). כך נמחקו כל התוכניות והתרגילים ב-25.9 בלי שום התראה.
    // עכשיו: ברירות מחדל נכתבות רק בהתקנה טרייה באמת. בכל מצב חשוד — הדאטה לא
    // נדרסת, ערך פגום נשמר בצד, הסנכרון של הקונפיג לענן נחסם, והמשתמש מקבל סיבה.
    // DBGUARD-START — בלוק טהור, נבדק ב-test/db-guard.test.js (אל תסיר את הסמנים)
    // raw = המחרוזת הגולמית מ-localStorage (null = אין מפתח). parsed = אחרי JSON.parse
    // (undefined = הפענוח נכשל). kind: 'list' | 'map' | 'meta'. hasUserData = יש במכשיר
    // דאטה אחרת (ארכיון, או מפתחות אפליקציה רבים) — כלומר זו לא התקנה טרייה.
    _dbLoadDecision(raw, parsed, kind, hasUserData) {
        let valid;
        if (kind === 'list') valid = Array.isArray(parsed) && parsed.length > 0;
        else if (kind === 'meta') valid = !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
        else valid = !!parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0;
        if (valid) return { use: 'stored', persist: false, quarantine: false, suspicious: false };
        // יש ערך, אבל הוא לא קריא / ריק — לעולם לא דורסים. שומרים עותק בצד.
        if (raw !== null && raw !== undefined) return { use: 'defaults', persist: false, quarantine: true, suspicious: true };
        // המפתח חסר במכשיר שיש בו דאטה אחרת — חשוד (מחיקה/כשל), לא התקנה טרייה
        if (hasUserData) return { use: 'defaults', persist: false, quarantine: false, suspicious: true };
        return { use: 'defaults', persist: true, quarantine: false, suspicious: false };
    },
    // DBGUARD-END

    _dbSuspect: null,   // { keys: [...], quarantined: [...] } — לא null = הקונפיג לא נטען באמת

    // הסבר למשתמש — הסיבה עצמה, לא "שגיאה" (כלל 4 ב-CLAUDE.md)
    dbSuspectReason() {
        if (!this._dbSuspect) return '';
        const names = { [this.KEY_DB_WORKOUTS]: 'התוכניות', [this.KEY_DB_EXERCISES]: 'התרגילים', [this.KEY_META]: 'הגדרות התוכניות' };
        const what = this._dbSuspect.keys.map(k => names[k] || k).join(', ');
        return `${what} השמורים לא נקראו בפתיחת האפליקציה` +
               (this._dbSuspect.quarantined.length ? ' (הערך השמור פגום, ועותק שלו נשמר בצד)' : ' (הערך חסר במכשיר שיש בו נתונים)') +
               '. כדי לא למחוק אותם, לא נשמרו עליהם ברירות מחדל, והסנכרון שלהם לענן מושהה.';
    },

    _readRaw(key) {
        let raw = null, parsed;
        try { raw = localStorage.getItem(key); } catch (e) { raw = undefined; }
        if (raw === undefined) return { raw: '__unreadable__', parsed: undefined };   // עצם הגישה נכשלה = חשוד
        if (raw === null) return { raw: null, parsed: null };
        try { parsed = JSON.parse(raw); } catch (e) { parsed = undefined; }
        return { raw, parsed };
    },

    _deviceHasUserData() {
        try {
            const arch = this.getRaw(this.KEY_ARCHIVE);
            if (arch && arch.length > 2) return true;   // '[]' = ארכיון ריק
            return this.appKeys().length >= 12;   // התקנה טרייה מחזיקה רק קומץ מפתחות (ערכת צבעים וכד')
        } catch (e) { return true; }   // לא ניתן לבדוק — מניחים שיש דאטה (הצד הבטוח)
    },

    initDB() {
        const ex = this._readRaw(this.KEY_DB_EXERCISES);
        const wo = this._readRaw(this.KEY_DB_WORKOUTS);
        const mt = this._readRaw(this.KEY_META);
        const hasUser = this._deviceHasUserData()
            // מפתח DB אחר שנקרא תקין = המכשיר בשימוש, גם בלי ארכיון
            || (Array.isArray(ex.parsed) && ex.parsed.length > 0)
            || (wo.parsed && typeof wo.parsed === 'object' && Object.keys(wo.parsed).length > 0);
        const dEx = this._dbLoadDecision(ex.raw, ex.parsed, 'list', hasUser);
        const dWo = this._dbLoadDecision(wo.raw, wo.parsed, 'map', hasUser);
        const dMt = this._dbLoadDecision(mt.raw, mt.parsed, 'meta', hasUser);

        const suspect = { keys: [], quarantined: [] };
        // עותק בצד בשם קבוע — פתיחות חוזרות עם אותו ערך פגום לא ממלאות את האחסון
        const quarantine = (key, raw) => {
            const bk = key + '__bad';
            try { if (localStorage.getItem(bk) === null) localStorage.setItem(bk, String(raw)); suspect.quarantined.push(bk); }
            catch (e) { /* אין מקום — המקור עצמו לא נדרס בכל מקרה */ }
        };
        [[this.KEY_DB_EXERCISES, dEx, ex], [this.KEY_DB_WORKOUTS, dWo, wo], [this.KEY_META, dMt, mt]].forEach(([key, d, r]) => {
            if (d.suspicious) suspect.keys.push(key);
            if (d.quarantine) quarantine(key, r.raw);
        });
        this._dbSuspect = suspect.keys.length ? suspect : null;

        if (dEx.use === 'stored') {
            state.exercises = ex.parsed;
            const missing = defaultExercises.filter(def => !state.exercises.find(e => e.name === def.name));
            if (missing.length > 0) {
                state.exercises = [...state.exercises, ...missing];
                this.saveData(this.KEY_DB_EXERCISES, state.exercises);
            }
        } else {
            state.exercises = JSON.parse(JSON.stringify(defaultExercises));
            if (dEx.persist) this.saveData(this.KEY_DB_EXERCISES, state.exercises);
        }

        if (dWo.use === 'stored') {
            state.workouts = wo.parsed;
        } else {
            state.workouts = JSON.parse(JSON.stringify(defaultWorkouts));
            if (dWo.persist) this.saveData(this.KEY_DB_WORKOUTS, state.workouts);
        }

        if (dMt.use === 'stored') {
            state.workoutMeta = mt.parsed;
        } else {
            state.workoutMeta = {};
            if (dMt.persist) this.saveData(this.KEY_META, state.workoutMeta);
        }

        // זריעות/מיגרציות כותבות את התוכניות — לא על דאטה שלא נטענה באמת
        if (!this._dbSuspect) {
            this.seedCardioWorkouts();
            this.migrateCardioThumbs();
        }

        // ריפוי דאטה שנכתבה עם מפתח-יום פגום (v19.7.4) — לפני הרינדור הראשון
        this.sanitizeDayKeyedData();
    },

    // seedCardioWorkouts — זריעה חד-פעמית של תוכניות האירובי. נדרשת כי
    // defaultWorkouts נטען רק בהתקנה ראשונה, ולכן תוכנית חדשה שם לא מגיעה
    // למשתמש קיים. תוכנית שהמשתמש מחק לא חוזרת (הדגל נחרת פעם אחת), ותוכנית
    // בשם קיים לא נדרסת. הדגל נחרת **רק אחרי כתיבה מוצלחת** — אחרת הזריעה
    // נועלת את עצמה בלי שקרתה (כלל "דגל טופל" ב-CLAUDE.md).
    seedCardioWorkouts() {
        if (this.getData(this.KEY_CARDIO_SEEDED)) return;
        if (typeof defaultCardioWorkouts === 'undefined') return;
        const names = Object.keys(defaultCardioWorkouts).filter(n => !state.workouts[n]);
        if (!names.length) { this.saveData(this.KEY_CARDIO_SEEDED, 1); return; }
        names.forEach(name => {
            const def = defaultCardioWorkouts[name];
            state.workouts[name] = JSON.parse(JSON.stringify(def.plan));
            state.workoutMeta[name] = Object.assign({}, state.workoutMeta[name] || {},
                                                    JSON.parse(JSON.stringify(def.meta)));
        });
        const okWo = this.saveData(this.KEY_DB_WORKOUTS, state.workouts);
        const okMeta = this.saveData(this.KEY_META, state.workoutMeta);
        if (okWo && okMeta) this.saveData(this.KEY_CARDIO_SEEDED, 1);
    },

    // migrateCardioThumbs — הזריעה הראשונה (19.13.0) נתנה לתוכניות האירובי
    // תמונות של חדר כוח, כי לא היו תמונות אירובי בריפו. עכשיו יש, ולכן
    // התמונה מוחלפת — **אך ורק** לתוכנית שעדיין נושאת את התמונה שהזריעה נתנה
    // לה. בחירה של המשתמש בעורך גוברת ואינה נדרסת. הדגל נחרת רק אחרי כתיבה
    // מוצלחת, כדי שכשל אחסון לא ינעל את המיגרציה בלי שקרתה.
    // הדגל הוא **מספר גרסה**, לא בוליאני: תמונה שנוספת מאוחר יותר (ריצה, v2)
    // חייבת להגיע גם למי שכבר עבר את הסבב הקודם. דגל בוליאני היה נועל אותו.
    CARDIO_THUMB_VERSION: 2,
    CARDIO_THUMB_MIGRATION: {
        'שדו בוקסינג': { from: 11, to: 16, v: 1 },
        'אופניים':     { from: 12, to: 17, v: 1 },
        'הליכה':       { from: 14, to: 18, v: 1 },
        'ריצה':        { from: 13, to: 19, v: 2 }
    },
    migrateCardioThumbs() {
        const done = Number(this.getData(this.KEY_CARDIO_THUMBS)) || 0;
        if (done >= this.CARDIO_THUMB_VERSION) return;
        let changed = 0;
        Object.keys(this.CARDIO_THUMB_MIGRATION).forEach(name => {
            const map = this.CARDIO_THUMB_MIGRATION[name];
            if (map.v <= done) return;                 // הוחל כבר בסבב קודם
            const meta = state.workoutMeta && state.workoutMeta[name];
            if (!meta || meta.kind !== 'cardio') return;
            if (meta._thumbIdx !== map.from) return;   // המשתמש בחר תמונה — לא נוגעים
            meta._thumbIdx = map.to;
            changed++;
        });
        if (!changed) { this.saveData(this.KEY_CARDIO_THUMBS, this.CARDIO_THUMB_VERSION); return; }
        if (this.saveData(this.KEY_META, state.workoutMeta)) {
            this.saveData(this.KEY_CARDIO_THUMBS, this.CARDIO_THUMB_VERSION);
        }
    },

    // ── Session ──────────────────────────────────────────────────────────

    saveSessionState() {
        const sessionData = {
            state: JSON.parse(JSON.stringify(state)),
            managerState: JSON.parse(JSON.stringify(managerState)),
            timestamp: Date.now()
        };
        sessionData.state.timerInterval = null;
        const ok = this.saveData(this.KEY_SESSION, sessionData);
        // נקודת-חנק יחידה לפרסום אל גשר השעון (no-op כשהגשר כבוי / לא נטען)
        try { if (typeof WatchBridge !== 'undefined') WatchBridge.onStateSaved(); } catch (e) { /* הגנתי */ }
        return ok;   // המזעור נשען על זה: לא יוצאים מהאימון בלי שמירה שהצליחה
    },

    clearSessionState() {
        localStorage.removeItem(this.KEY_SESSION);
    },

    hasActiveSession() {
        return !!localStorage.getItem(this.KEY_SESSION);
    },

    // אימון שהתחיל בפועל — לא כל session שמור. העורך שומר session בלי workoutStartTime
    // (ראה checkRecovery), ולכן hasActiveSession לבדו חוסם פעולות גם מחוץ לאימון.
    hasWorkoutInProgress() {
        try { return _sessionIsWorkout(this.getSessionState()); } catch (e) { return false; }
    },

    getSessionState() {
        return this.getData(this.KEY_SESSION);
    },

    // ── Weights / RM ─────────────────────────────────────────────────────

    // יחידת ברירת המחדל של התרגיל במאגר — היחידה שבה נשמרה המפה הישנה
    _exDefaultWeightMode(exName) {
        const ex = ((typeof state !== 'undefined' && state.exercises) || []).find(e => e && e.name === exName);
        return ex ? (ex.weightMode || (ex.isBW ? 'bw' : 'kg')) : 'kg';
    },

    // mode — יחידה (kg/plates). בלי mode: המפה הישנה (ברירת המחדל של התרגיל)
    getLastWeight(exName, mode) {
        return _pickLastWeight(this.getData(this.KEY_WEIGHTS), this.getData(this.KEY_WEIGHTS_MODE),
            exName, mode, this._exDefaultWeightMode(exName));
    },

    saveWeight(exName, weight, mode) {
        if (state.week === 'deload') return;
        const r = _writeLastWeight(this.getData(this.KEY_WEIGHTS), this.getData(this.KEY_WEIGHTS_MODE),
            exName, weight, mode, this._exDefaultWeightMode(exName));
        this.saveData(this.KEY_WEIGHTS, r.legacy);
        this.saveData(this.KEY_WEIGHTS_MODE, r.byMode);
    },

    // שינוי שם תרגיל — מעתיק את המשקלים האחרונים בכל היחידות
    copyWeights(fromName, toName) {
        const legacy = this.getData(this.KEY_WEIGHTS) || {};
        const byMode = this.getData(this.KEY_WEIGHTS_MODE) || {};
        if (legacy[fromName]) { legacy[toName] = legacy[fromName]; this.saveData(this.KEY_WEIGHTS, legacy); }
        if (byMode[fromName]) { byMode[toName] = Object.assign({}, byMode[fromName]); this.saveData(this.KEY_WEIGHTS_MODE, byMode); }
    },

    getLastRM(exName) {
        const data = this.getData(this.KEY_RM) || {};
        return data[exName] || null;
    },

    saveRM(exName, rmVal) {
        const data = this.getData(this.KEY_RM) || {};
        data[exName] = rmVal;
        this.saveData(this.KEY_RM, data);
    },

    // TM קבוע לתרגיל-מיין (מוגדר ידנית בהגדרות) — null = לא מוגדר, חוזר לזרימת ה-1RM הידנית
    getExerciseTM(exName) {
        const data = this.getData(this.KEY_EXERCISE_TM) || {};
        return (data[exName] != null && data[exName] !== '') ? data[exName] : null;
    },

    getAllExerciseTMs() {
        return this.getData(this.KEY_EXERCISE_TM) || {};
    },

    /* חותמת העדכון האחרון של TM לתרגיל (epoch ms). נכתבת רק בעדכון יזום של
     * המשתמש — דרך saveExerciseTM — ולא בשחזור מענן/ייבוא, שכותבים ישירות
     * ל-KEY_EXERCISE_TM. null = מעולם לא עודכן במכשיר הזה. */
    getExerciseTMUpdatedAt(exName) {
        const at = (this.getData(this.KEY_EXERCISE_TM_AT) || {})[exName];
        return (typeof at === 'number' && at > 0) ? at : null;
    },

    saveExerciseTM(exName, tmVal) {
        const data = this.getData(this.KEY_EXERCISE_TM) || {};
        const stamps = this.getData(this.KEY_EXERCISE_TM_AT) || {};
        if (tmVal == null || tmVal === '') { delete data[exName]; delete stamps[exName]; }
        else { data[exName] = tmVal; stamps[exName] = Date.now(); }
        this.saveData(this.KEY_EXERCISE_TM, data);
        this.saveData(this.KEY_EXERCISE_TM_AT, stamps);
    },

    // ── Archive ──────────────────────────────────────────────────────────

    saveToArchive(workoutObj, quiet) {
        let history = this.getData(this.KEY_ARCHIVE) || [];
        history.unshift(workoutObj);
        return this.saveData(this.KEY_ARCHIVE, history, quiet);
    },

    getArchive() {
        return this.getData(this.KEY_ARCHIVE) || [];
    },

    deleteFromArchive(timestamp) {
        let history = this.getArchive();
        history = history.filter(h => h.timestamp !== timestamp);
        this.saveData(this.KEY_ARCHIVE, history);
    },

    updateArchiveEntry(timestamp, patch, quiet) {
        let history = this.getArchive();
        const idx = history.findIndex(h => h.timestamp === timestamp);
        if (idx === -1) return false;
        // מיזוג — תומך גם בהחלפה מלאה (אובייקט שלם) וגם ב-patch חלקי (למשל {aiSummary})
        history[idx] = Object.assign({}, history[idx], patch);
        return this.saveData(this.KEY_ARCHIVE, history, quiet);
    },

    // ── Analytics Prefs ─────────────────────────────────────────────────

    getAnalyticsPrefs() {
        return this.getData(this.KEY_ANALYTICS) || {
            heroMetrics: ['days', 'vol', 'total'],
            volumeRange: 4,
            muscleRange: '1m',
            consistencyRange: 8,
            microPoints: 6,
            microAxis: 'e1rm',
            microOrder: [],
            formula: 'epley',
            units: 'kg',
            name: '',
            workoutAliases: {},
            workoutAliasColors: {},
            homePRRange: 8,
            // Sprint 3 — Analytics Engine
            heatmapWeeks: 12,
            heatmapMuscle: 'all',
            plateauThreshold: 3,  // מינימום שבועות flat שמסומנים כ-plateau
            // Sprint 4 — Workout Live View
            liveMode: false,      // מצב fullscreen עם טיימר ענק וסוואייפ לרישום סט
            classicScreen: false, // מסך האימון הקלאסי מוסתר; Live נעול על פעיל עד שמחזירים אותו
            voiceBtn: false,      // כפתור הדיבור ב-Live — מוסתר כברירת מחדל
            // מסך הבית — 'today' (כרטיסי תזונה+גוף) או 'pr' (גרף שיאים).
            // משתמשים קיימים: ה-prefs השמורים לא עוברים merge — קוראים תמיד עם || 'today'
            homeCard: 'today',
            // יעד קלורי יומי (null = לא הוגדר, מספר ה"נותרו" בבית מוסתר)
            kcalTarget: null,
            // האם היעד הקלורי נדרס ידנית. false = מחושב אוטומטית מהמאקרו (P×4+C×4+F×9)
            kcalTargetManual: false,
            // נקודת פתיחה ידנית לחישוב ה-TDEE (null = אוטומטי: 28 ימים אחרונים)
            tdeeStartDate: null,
            // ערכת צבעים: chrome (ברירת מחדל, v19.20) | obsidian | bronze | midnight | crimson | emerald | purple
            colorTheme: 'chrome',
            themeV: 2,            // גרסת ברירת המחדל של הערכה — ראה COLOR_THEME_VERSION
            // יעדי מאקרו יומיים (גרם) ליומן המזון — null = לא הוגדר ("נותרו" מוסתר)
            proteinTarget: null,
            carbsTarget: null,
            fatTarget: null,
            // יעד סיבים יומי (גרם). מכוון: **אינו** נכנס לחישוב הקלוריות מהמאקרו —
            // הסיבים כבר נספרים בתוך הפחמימות, וספירה שנייה הייתה מנפחת את היעד.
            fiberTarget: null,
            // שמות ארוחות ליומן המזון (ניתן להוסיף ארוחות ביניים חופשיות)
            mealLabels: ['בוקר', 'צהריים', 'ערב', 'נשנוש']
            // consistencyGreen / consistencyOrange — נשמרים רק אם הוגדרו ידנית
        };
    },

    saveAnalyticsPrefs(prefs) {
        this.saveData(this.KEY_ANALYTICS, prefs);
    },

    // ── Nutritional State ───────────────────────────────────────────────
    // מצב תזונתי (maintenance/cut/surplus) משמש כ-context ל-AI Coach
    // כדי לייצר המלצות מותאמות לעומס הקלורי הנוכחי של המשתמש.

    // חלון חסד: החלפת מצב בתוך הזמן הזה נחשבת "משחק בכפתורים" ולא מעבר אמיתי
    NUTRITION_GRACE_MS: 10 * 60 * 1000,

    // תאריך מקומי — לא UTC (toISOString מחזיר את אתמול בין חצות ל-03:00 שעון ישראל)
    _todayStr() {
        const d = new Date(), p = x => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    },

    // המרת "YYYY-MM-DD" לחצות מקומית (ms) — עקבי עם _daysInState
    _dateStrToTs(dateStr) {
        const [y, m, d] = String(dateStr).split('-').map(Number);
        return (y && m && d) ? new Date(y, m - 1, d).getTime() : Date.now();
    },

    // getNutritionLog — ציר הזמן התזונתי (מהישן לחדש). ממגרר מהמפתח הישן בקריאה ראשונה.
    getNutritionLog() {
        const log = this.getData(this.KEY_NUTRITION_LOG);
        if (Array.isArray(log) && log.length) return log;
        // מיגרציה מ-gympro_nutrition הישן → רשומה ראשונה
        const old = this.getData(this.KEY_NUTRITION);
        if (old && old.state) {
            const startDate = old.startDate || this._todayStr();
            const seeded = [{ state: old.state, startDate, startTs: this._dateStrToTs(startDate) }];
            this.saveData(this.KEY_NUTRITION_LOG, seeded);
            return seeded;
        }
        return [];
    },

    getNutritionalState() {
        const log = this.getNutritionLog();
        if (log.length) {
            const last = log[log.length - 1];
            return { state: last.state, startDate: last.startDate };
        }
        return { state: 'maintenance', startDate: null };
    },

    // setNutritionalState — נקודת הכניסה היחידה לשינוי מצב תזונתי.
    //   startDate מפורש  = Override אמין (עורך את תאריך הפאזה הנוכחית, ללא חלון חסד).
    //   ללא startDate    = החלפה דרך pill — כפופה לחלון חסד + קיפול-חזרה כדי לסנן רעש.
    setNutritionalState(state, startDate) {
        const valid = ['maintenance', 'cut', 'surplus'];
        if (!valid.includes(state)) return false;
        const log = this.getNutritionLog();
        const now = Date.now();

        // אין היסטוריה — רשומה ראשונה
        if (!log.length) {
            const sd = startDate || this._todayStr();
            log.push({ state, startDate: sd, startTs: this._dateStrToTs(sd) });
            return this._commitNutritionLog(log);
        }

        const last = log[log.length - 1];

        // Override מפורש — עריכת תאריך הפאזה הנוכחית (או הוספה אם מצב שונה)
        if (startDate) {
            if (last.state === state) {
                last.startDate = startDate;
                last.startTs = this._dateStrToTs(startDate);
            } else {
                log.push({ state, startDate, startTs: this._dateStrToTs(startDate) });
            }
            return this._commitNutritionLog(log);
        }

        // אותו מצב, ללא Override — אין שינוי
        if (last.state === state) return true;

        const withinGrace = (now - last.startTs) < this.NUTRITION_GRACE_MS;
        const prev = log.length >= 2 ? log[log.length - 2] : null;

        if (withinGrace) {
            if (prev && prev.state === state) {
                log.pop(); // קיפול חזרה — חזרה למצב הקודם, מחיקת הרשומה הזמנית
            } else {
                last.state = state; // משחק בכפתורים — דריסת המצב, שמירת זמן ההתחלה
            }
        } else {
            // מעבר אמיתי — רשומה חדשה
            const sd = this._todayStr();
            log.push({ state, startDate: sd, startTs: now });
        }
        return this._commitNutritionLog(log);
    },

    // _commitNutritionLog — שומר את הלוג ומסנכרן את המפתח הישן (תאימות לאחור)
    _commitNutritionLog(log) {
        if (log.length > 50) log = log.slice(-50); // שמירת עד 50 מעברים אחרונים
        this.saveData(this.KEY_NUTRITION_LOG, log);
        const last = log[log.length - 1];
        if (last) this.saveData(this.KEY_NUTRITION, { state: last.state, startDate: last.startDate });
        return true;
    },

    // getNutritionStateOnDate — איזה מצב תזונתי היה פעיל בתאריך נתון, לפי לוג המעברים.
    // מחזיר null אם התאריך קודם לרשומה הראשונה בלוג (אין מידע).
    getNutritionStateOnDate(dateStr) {
        const log = this.getNutritionLog();
        if (!log.length || !dateStr) return null;
        const ts = this._dateStrToTs(dateStr) + 12 * 3600 * 1000; // אמצע היום — למניעת קצוות
        let active = null;
        for (const e of log) { if (e.startTs <= ts) active = e.state; else break; }
        return active;
    },

    // ── Body Log (שקילות: משקל + אחוז שומן) ─────────────────────────────────
    getBodyLog() { return this.getData(this.KEY_BODYLOG) || []; },

    // upsertBodyEntry — הוספה/דריסה לפי תאריך (אחת ליום). שומר ממוין מהישן לחדש.
    upsertBodyEntry(entry) {
        const log = this.getBodyLog();
        const idx = log.findIndex(e => e.date === entry.date);
        const rec = {
            date: entry.date,
            weight: Number(entry.weight),
            bodyFat: (entry.bodyFat === '' || entry.bodyFat == null) ? null : Number(entry.bodyFat),
            nutritionState: entry.nutritionState || null,
            note: entry.note || '',
            source: entry.source || 'manual',
            createdAt: idx >= 0 ? (log[idx].createdAt || Date.now()) : Date.now()
        };
        if (idx >= 0) log[idx] = rec; else log.push(rec);
        log.sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_BODYLOG, log);
        return rec;
    },

    deleteBodyEntry(date) {
        this.saveData(this.KEY_BODYLOG, this.getBodyLog().filter(e => e.date !== date));
    },

    // ── Backup / Restore ────────────────────────────────────────────────



    // ── Connections Export / Import (v15.97.2) ──────────────────────────
    // קובץ חיבורים: Firebase, Gemini, גשרי MFP/שעון והעדפות — לשחזור מערכת
    // מלא בלי הזנה ידנית. ⚠️ הקובץ מכיל סודות (API keys, tokens) — לשמור
    // במקום בטוח ולא לשתף.

    _connectionKeys() {
        return [
            'gympro_firebase_config',     // FirebaseManager.KEY_FIREBASE_CONFIG
            this.KEY_GEMINI_KEY,
            this.KEY_AI_MODELS,
            this.KEY_AI_PERSONA,
            this.KEY_COACH_PROMPTS,
            this.KEY_MEMORY_BOX,          // תיבת זיכרון — הגדרת מאמן, לא דאטה; חייבת גיבוי מיידי
            this.KEY_USDA_KEY,
            this.KEY_MFP_BRIDGE_URL,
            this.KEY_MFP_BRIDGE_TOKEN,
            this.KEY_MFP_BRIDGE_ON,
            this.KEY_HEALTH_BRIDGE_URL,
            this.KEY_HEALTH_BRIDGE_TOKEN,
            this.KEY_HEALTH_BRIDGE_ON,
            this.KEY_HEALTH_PULL_NUTRITION,
            this.KEY_HEALTH_PULL_WORKOUTS,
            this.KEY_HR_ZONES,
            this.KEY_WATCH_BRIDGE_URL,
            this.KEY_WATCH_BRIDGE_TOKEN,
            this.KEY_WATCH_BRIDGE_ON,
            this.KEY_BACKUP_BRIDGE_URL,
            this.KEY_BACKUP_BRIDGE_TOKEN,
            this.KEY_BACKUP_BRIDGE_ON,
            this.KEY_WIDGET_BRIDGE_URL,
            this.KEY_WIDGET_BRIDGE_TOKEN,
            this.KEY_WIDGET_BRIDGE_ON,
            this.KEY_PHOTO_BRIDGE_URL,
            this.KEY_PHOTO_BRIDGE_TOKEN,
            this.KEY_PHOTO_BRIDGE_ON,
            this.KEY_SOUND,
            this.KEY_CARDIO_PREFS,       // אירובי: ערכת צליל/עוצמה/עצירת מוזיקה — הגדרה, לא דאטה
            this.KEY_COPY_INCLUDE_COACH,
            this.KEY_ARCHIVE_COPY_COACH
        ];
    },

    // _connectionsPayload — גוף קובץ החיבורים. משותף לייצוא הידני ולגיבוי
    // האוטומטי לאימייל, כדי ששניהם יהיו זהים לבית האחרון.
    _connectionsPayload() {
        const data = {};
        this._connectionKeys().forEach(k => {
            // העתקה גולמית של הערך — בלי parse, עמיד לכל פורמט אחסון
            const raw = localStorage.getItem(k);
            if (raw !== null) data[k] = raw;
        });
        return { type: 'gympro_connections', date: new Date().toISOString(), data };
    },

    exportConnections() {
        const payload = this._connectionsPayload();
        if (!Object.keys(payload.data).length) {
            showAlert('אין עדיין חיבורים שמורים לייצוא.');
            return;
        }
        const json = JSON.stringify(payload, null, 2);
        const fileName = `gympro_connections_${new Date().toISOString().slice(0, 10)}.json`;

        // ב-iOS standalone הורדת blob דרך anchor מנווטת את ה-WebView ועלולה
        // להקפיץ/לאתחל את האפליקציה. לכן קודם Web Share API (שיתוף ← "שמור
        // בקבצים") — בלי שום ניווט; anchor נשאר fallback לדפדפן שולחני.
        try {
            const file = new File([json], fileName, { type: 'application/json' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                navigator.share({ files: [file] }).catch(() => { /* ביטול שיתוף אינו שגיאה */ });
                return;
            }
        } catch (e) { /* אין תמיכה — ממשיכים ל-fallback */ }

        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        showAlert('קובץ החיבורים ירד. שים לב: הוא מכיל מפתחות אישיים — שמור אותו במקום בטוח.');
    },

    importConnections(payload) {
        if (!payload || payload.type !== 'gympro_connections' || !payload.data || typeof payload.data !== 'object') {
            showAlert('שגיאה: זה לא קובץ חיבורים תקין.');
            return;
        }
        // רק מפתחות gympro_ וערכי מחרוזת — הגנה מקובץ זדוני/פגום
        const entries = Object.entries(payload.data)
            .filter(([k, v]) => k.indexOf('gympro_') === 0 && typeof v === 'string');
        if (!entries.length) {
            showAlert('הקובץ ריק — אין חיבורים לייבוא.');
            return;
        }
        showConfirm(`ייבוא ${entries.length} חיבורים והגדרות ידרוס את הקיימים. להמשיך?`, () => {
            try {
                entries.forEach(([k, v]) => this.setRaw(k, v));
            } catch (e) {
                showAlert('שגיאה בשמירת החיבורים.');
                return;
            }
            // Firebase מוגדר כעת? → משיכה אוטומטית של כל הנתונים מהענן
            // (ארכיון אימונים + תזונה + שקילה + יומן מזון + שיחות AI), ואז reload.
            if (FirebaseManager.isConfigured()) {
                if (typeof showCloudToast === 'function') showCloudToast('מסנכרן נתונים מהענן…', true);
                FirebaseManager.restoreAllFromCloud()
                    .then(res => 'החיבורים שוחזרו.\n' + FirebaseManager.describeRestore(res))
                    .catch(e => {
                        FirebaseManager._holdSync();   // הנתונים לא הגיעו — אסור שהמכשיר ידרוס את הענן
                        return `החיבורים שוחזרו, אבל משיכת הנתונים מהענן נכשלה: ${e.message}.\n${FirebaseManager.SYNC_HELD_TEXT}`;
                    })
                    .then(msg => showAlert(msg, () => { reloadApp(); }));
            } else {
                showAlert('החיבורים שוחזרו בהצלחה!', () => { reloadApp(); });
            }
        });
    },

    // ── Full Backup — צילום מלא של localStorage (v17.17) ─────────────────
    // כל מפתחות gympro_* כערכים גולמיים (מחרוזות, בלי parse) — שחזור מדויק
    // ביט-לביט של מצב האפליקציה, כולל סודות. עמיד לעתיד: מפתח חדש נכנס אוטומטית.
    // ⚠️ הקובץ מכיל את כל ה-API keys והטוקנים — לשמור במקום בטוח.

    // _isAppKey — שתי קידומות היסטוריות: 'gympro_' (רוב המפתחות) ו-'gympro-'
    // (בחירות רקע: gympro-bg-choices-v2). בלעדי המקף — בחירות הרקע אבדו בשחזור.
    _isAppKey(k) {
        return !!k && (k.indexOf('gympro_') === 0 || k.indexOf('gympro-') === 0);
    },

    // _backupManifest — מקרא קריא-לאדם בראש קובץ הגיבוי: אילו נתונים יש בו וכמה.
    _backupManifest() {
        const n = (arr) => Array.isArray(arr) ? arr.length : 0;
        let foodDays = 0;
        try { foodDays = Object.keys(this.getFoodLog() || {}).length; } catch (e) {}
        return {
            '_מקרא': 'GYMPRO ELITE — גיבוי מלא. הקובץ מכיל את כל נתוני האפליקציה וההגדרות. פירוט:',
            'אימונים בארכיון': n(this.getArchive()),
            'שקילות (משקל/שומן)': n(this.getBodyLog()),
            'ימי תזונה (סיכום יומי)': n(this.getNutritionDaily()),
            'לילות שינה והתאוששות': n(this.getSleepDaily()),
            'אימוני שעון שטרם שויכו': n(this.getWatchWorkouts().filter(w => w && !w.linkedTs)),
            'ימי יומן מזון': foodDays,
            'מצבים תזונתיים (היסטוריה)': n(this.getNutritionLog()),
            'כולל גם': 'פרופיל AI, פרומפטי מאמן, יעדים, פרופיל גוף, הגדרות, וחיבורי גשרים (URL/token)'
        };
    },

    buildFullBackup() {
        const keys = {};
        this.appKeys().forEach(k => { keys[k] = this.getRaw(k); });
        return {
            type: 'gympro_full_backup',
            version: (typeof window !== 'undefined' && window._gymproVersion) || 'unknown',
            date: new Date().toISOString(),
            manifest: this._backupManifest(),
            keyCount: Object.keys(keys).length,
            keys
        };
    },

    exportFullBackup() {
        const payload = this.buildFullBackup();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
        a.download = `gympro_full_backup_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        // פידבק — בלי זה הלחיצה נראית כמו "לא קרה כלום", והשורה הסמוכה בהגדרות
        // היא דווקא "שחזור גיבוי מלא".
        if (typeof showCloudToast === 'function') {
            showCloudToast(`גיבוי מלא הורד — ${payload.keyCount} מפתחות`, true);
        }
        // ההורדה עלולה לנווט את ה-webview החוצה ולבנות את טופס ההגדרות מחדש ריק.
        // ‏visibilitychange/pageshow מכסים את החזרה; זה מכסה את המקרה שבו לא היה ניווט.
        setTimeout(() => {
            if (typeof refreshAllBridgeStatus === 'function') refreshAllBridgeStatus();
        }, 1200);
    },

    restoreFullBackup(payload) {
        if (!payload || payload.type !== 'gympro_full_backup' || !payload.keys || typeof payload.keys !== 'object') {
            showAlert('שגיאה: זה אינו קובץ גיבוי מלא של GYMPRO.');
            return;
        }
        const count = Object.keys(payload.keys).length;
        if (!count) { showAlert('קובץ הגיבוי ריק.'); return; }
        const when = payload.date ? payload.date.slice(0, 10) : 'לא ידוע';

        // בדיקת שפיות: קובץ עם הרבה פחות מפתחות מהקיים במכשיר = חלקי/פגום.
        // בלי האזהרה הזו שחזור כזה מוחק הכל ומחזיר רק חלק — בשקט.
        const curCount = this.appKeys().length;
        const warn = (curCount > 10 && count < curCount * 0.7)
            ? `\n\nשים לב: הקובץ מכיל ${count} מפתחות בלבד, ובמכשיר יש ${curCount}. ייתכן שהוא חלקי או פגום.`
            : '';

        showConfirm(`שחזור גיבוי מלא מ-${when} (${count} מפתחות). כל הנתונים וההגדרות הנוכחיים יידרסו והאפליקציה תחזור למצב של מועד הגיבוי (זיכרון המאמן יוחלף רק אם זה שבקובץ חדש יותר).${warn}\n\nגיבוי של המצב הנוכחי יירד אוטומטית לפני כן. להמשיך?`, () => {
            // רשת ביטחון אוטומטית — צילום המצב הנוכחי לפני שדורסים אותו
            try { this.exportFullBackup(); } catch (e) { console.warn('GymPro: pre-restore backup failed', e); }
            // מחיקת כל מפתחות האפליקציה הקיימים — שחזור מדויק, בלי שאריות
            const curMemory = this.getCoachMemory();
            this.appKeys().forEach(k => this.removeRaw(k));
            try {
                Object.keys(payload.keys).forEach(k => {
                    if (this._isAppKey(k)) this.setRaw(k, String(payload.keys[k]));
                });
                // זיכרון המאמן: קובץ ישן לא מחליף זיכרון חדש ממנו
                if (this.newerCoachMemory(this.getCoachMemory(), curMemory) === curMemory) this.setCoachMemory(curMemory);
            } catch (e) {
                console.error('GymPro: full backup restore error', e);
                showAlert('שגיאה בכתיבת הגיבוי (ייתכן שהאחסון מלא). המצב עשוי להיות חלקי — טען את הקובץ שוב.');
                return;
            }
            this._afterFullRestore(payload);
        });
    },

    _fmtWhen(ts) {
        if (!ts) return 'תאריך לא ידוע';
        const d = new Date(ts);
        return d.toLocaleDateString('he-IL') + ' ' +
               d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    },

    // _afterFullRestore — קובץ הגיבוי המלא נושא **גם מפתחות וגם דאטה**. ברגע
    // שהמפתחות שוחזרו ייתכן שהחיבור לענן חי, ושהענן מעודכן יותר מהקובץ (למשל
    // גיבוי שבועי בן ימים). לכן שואלים מה למשוך, ומציגים את שני התאריכים כדי
    // שההחלטה תהיה מושכלת. בחירה ב"קובץ" משאירה את המכשיר עם נתוני הקובץ —
    // והשמירה הבאה לענן תדרוס אותו, וזו בדיוק משמעות הבחירה.
    _afterFullRestore(payload) {
        const done = (msg) => showAlert(msg, () => { reloadApp(); });
        if (typeof FirebaseManager === 'undefined') { done('הגיבוי שוחזר בהצלחה!'); return; }
        // מפתח הקונפיג הוחלף זה עתה — איפוס מצב המנהל, אחרת נעבוד מול חיבור ישן
        FirebaseManager._initialized = false;
        FirebaseManager._db = null;
        FirebaseManager._authReady = null;
        if (!FirebaseManager.isConfigured()) { done('הגיבוי שוחזר בהצלחה!'); return; }

        const fileWhen = this._fmtWhen(payload.date ? new Date(payload.date).getTime() : 0);
        FirebaseManager.cloudConfigUpdatedAt().then(cloudTs => {
            if (!cloudTs) { done('הגיבוי שוחזר מהקובץ בהצלחה!'); return; }
            showConfirm(
                `הגיבוי שוחזר מהקובץ (${fileWhen}).\nבענן יש נתונים מ-${this._fmtWhen(cloudTs)}.\n\n` +
                'למשוך את הנתונים העדכניים מהענן? ביטול = להישאר עם נתוני הקובץ.',
                () => {
                    FirebaseManager.restoreAllFromCloud()
                        .then(res => FirebaseManager.describeRestore(res))
                        .catch(e => {
                            FirebaseManager._holdSync();   // המכשיר עם נתוני הקובץ הישנים — לא ידרסו את הענן
                            return `המשיכה מהענן נכשלה: ${e.message}. במכשיר נמצאים נתוני הקובץ.\n${FirebaseManager.SYNC_HELD_TEXT}`;
                        })
                        .then(done);
                },
                () => done('הגיבוי שוחזר מהקובץ בהצלחה!')
            );
        }).catch(() => done('הגיבוי שוחזר מהקובץ בהצלחה!'));
    },

    // ── גשר גיבוי שבועי לאימייל (Apps Script) — כבוי כברירת מחדל ──────────

    // _cleanPastedSecret — מסיר תווים בלתי-נראים שהדבקה בהקשר RTL מזריקה
    // (תווי כיווניות: U+200E/F, U+202A-E, U+2066-9, zero-width, BOM) וכל רווח.
    // בלעדיו fetch נכשל ב-Safari עם "The string did not match the expected pattern".
    // בטוח ל-URL ול-token — לעולם אינם מכילים רווחים או תווי כיווניות לגיטימיים.
    _cleanPastedSecret(s) {
        return String(s || '').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]/g, '');
    },

    // הניקוי רץ גם בקריאה — מתקן ערכים שכבר נשמרו "מזוהמים", בלי הזנה מחדש
    getBackupBridge() {
        return {
            on:    localStorage.getItem(this.KEY_BACKUP_BRIDGE_ON) === '1',
            url:   this._cleanPastedSecret(localStorage.getItem(this.KEY_BACKUP_BRIDGE_URL)),
            token: this._cleanPastedSecret(localStorage.getItem(this.KEY_BACKUP_BRIDGE_TOKEN))
        };
    },
    saveBackupBridge(on, url, token) {
        localStorage.setItem(this.KEY_BACKUP_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_BACKUP_BRIDGE_URL, this._cleanPastedSecret(url));
        if (token !== undefined) localStorage.setItem(this.KEY_BACKUP_BRIDGE_TOKEN, this._cleanPastedSecret(token));
    },
    getBackupLast() {
        return parseInt(localStorage.getItem(this.KEY_BACKUP_LAST), 10) || 0;
    },

    // _bridgeJson — פענוח תשובת Apps Script עם שגיאה **קריאה** (v17.84).
    // ‏`r.json()` על תשובה שאינה JSON זורק הודעת דפדפן סתומה ("The string did
    // not match the expected pattern" ב-Safari) שמסתירה את הסיבה האמיתית: דף
    // התחברות של גוגל (הרשאת Anyone חסרה) או דף שגיאת סקריפט. כאן מחזירים את
    // תחילת הגוף בפועל, כדי שההודעה למשתמש תגיד מה באמת קרה.
    // v19.17.9: הסיבה לפי השרת שהחזיר את הדף. תשובת Apps Script מגיעה בשתי קפיצות —
    // script.google.com מריץ את הסקריפט ומפנה ל-script.googleusercontent.com, שמוסר את
    // התשובה. 404/5xx מהקפיצה השנייה = הסקריפט רץ והתשובה אבדה (29.9: 404 שהוצג כבעיית
    // "Who has access", בזמן שההעלאות הגיעו לדרייב). 404 מהראשונה = אין פריסה בכתובת.
    // ההודעה נושאת את שם השרת בלבד — לא את ה-URL (ב-GET הוא מכיל את ה-token).
    _bridgeJson(r) {
        return r.text().then(txt => {
            try { return JSON.parse(txt); }
            catch (e) {
                // דף HTML: הטקסט הנראה, לא תחילת הקוד (<!DOCTYPE><script nonce…> לא אומר כלום).
                // בדף השגיאה של Apps Script זה המקום שבו כתובה השגיאה ומספר השורה.
                const head = String(txt || '')
                    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
                    .replace(/\s+/g, ' ').trim().slice(0, 200);
                let host = '';
                try { host = new URL(r.url).host; } catch (x) { /* תשובה בלי url */ }
                const st = r.status;
                const hint = /accounts\.google\.com$/.test(host)
                    ? 'הגשר הפנה לדף התחברות של גוגל — ב-"Who has access" של הפריסה לא נבחר "Anyone".'
                    : /googleusercontent\.com$/.test(host) && (st === 404 || st >= 500)
                    ? 'הסקריפט רץ, אבל גוגל לא מסר את התשובה שלו (דף שגיאה בשלב ההפניה) — תקלה חולפת, והפעולה אולי בוצעה.'
                    : st === 404
                    ? 'גוגל לא מצא פריסה בכתובת הגשר (404) — אם זה חוזר, ה-URL אינו של הפריסה הפעילה (Deploy → Manage deployments).'
                    : st >= 500
                    ? 'שגיאה זמנית בשרתי גוגל.'
                    : /<!DOCTYPE|<html/i.test(txt)
                    ? 'הגשר החזיר דף HTML במקום JSON — כנראה שגיאה בסקריפט.'
                    : 'תשובה לא צפויה מהגשר.';
                throw new Error(`${hint} (HTTP ${st}${host ? ' · ' + host : ''}) ${head}`.trim());
            }
        });
    },

    // ── גיבוי חיבורים אוטומטי לאימייל (v17.81) ──────────────────────────
    // המפתחות הסודיים אינם בענן **במכוון** (אין להעלות טוקנים ל-Firestore), ולכן
    // בין שינוי מפתח לבין המייל השבועי הבא נפתח חלון שבו אין לו שום גיבוי.
    // הפתרון: טביעת אצבע על ערכי `_connectionKeys()`. כשהיא משתנה — נשלח קובץ
    // חיבורים לאימייל דרך גשר הגיבוי הקיים.
    //
    // למה טביעת אצבע ולא hook בכל נקודת שמירה: נקודות השמירה מתרבות (כל גשר חדש
    // מוסיף עוד אחת), ו-hook שנשכח = מפתח בלי גיבוי. בדיקה מרכזית תופסת **כל**
    // שינוי, כולל של מפתחות שיתווספו בעתיד.
    //
    // ה-hash אינו מכיל את הסודות עצמם — רק ערך נגזר ואורך.
    _connectionsFingerprint() {
        const s = this._connectionKeys()
            .map(k => k + '=' + (localStorage.getItem(k) || ''))
            .join('|');
        let h = 5381;
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
        return (h >>> 0) + '.' + s.length;
    },

    // תזמון השליחה הנגררת. טיימר בודד — עריכה נוספת בתוך החלון רק דוחה אותו.
    // ריענון דף מבטל את הטיימר, אבל טביעת האצבע לא התעדכנה ולכן הטריגר הבא
    // (פתיחה/יציאה) עדיין ישלח — אין מצב של שינוי שנשאר בלי גיבוי.
    _connFlushTimer: null,

    _scheduleConnBackupFlush(delayMs) {
        this._clearConnBackupFlush();
        this._connFlushTimer = setTimeout(() => {
            this._connFlushTimer = null;
            try { this.maybeBackupConnections(); } catch (e) { /* שקט — ינוסה בטריגר הבא */ }
        }, Math.max(1000, delayMs));
    },

    _clearConnBackupFlush() {
        if (this._connFlushTimer) { clearTimeout(this._connFlushTimer); this._connFlushTimer = null; }
    },

    // maybeBackupConnections — שולח קובץ חיבורים אם טביעת האצבע השתנתה.
    // שקט לחלוטין: כשל אינו מעדכן את טביעת האצבע, ולכן ינוסה שוב בטריגר הבא
    // (פתיחת אפליקציה / יציאה ממנה) — אין מצב של שינוי שנשאר בלי גיבוי.
    maybeBackupConnections(force) {
        const { on, url, token } = this.getBackupBridge();
        if (!on || !url) return Promise.resolve(false);   // גשר כבוי — אין לאן לשלוח
        const fp = this._connectionsFingerprint();
        if (!force && localStorage.getItem(this.KEY_CONN_FP) === fp) return Promise.resolve(false);
        // דיבאונס: שמירות רצופות (שינוי URL ואז token) לא יציפו את התיבה.
        // דיבאונס **נגרר** (trailing) — הדילוג מתזמן שליחה לסוף החלון במקום לזרוק
        // את השינוי. בלי זה עריכה של כמה כללים בתיבת הזיכרון ברצף הייתה שולחת קובץ
        // רק על הראשון, והשאר היו ממתינים לפתיחת האפליקציה הבאה בלי שום חיווי.
        const lastAt = Number(localStorage.getItem(this.KEY_CONN_FP_AT) || 0);
        const sinceLast = Date.now() - lastAt;
        if (!force && sinceLast < 120000) {
            this._scheduleConnBackupFlush(120000 - sinceLast + 500);
            return Promise.resolve(false);
        }
        this._clearConnBackupFlush();

        const payload = this._connectionsPayload();
        if (!Object.keys(payload.data).length) return Promise.resolve(false);
        const body = {
            token,
            filename: `gympro_connections_${new Date().toISOString().slice(0, 10)}.json`,
            backup: payload
        };
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
            .then(r => this._bridgeJson(r))
            .then(res => {
                if (!res || !res.ok) throw new Error((res && res.error) || 'BRIDGE_ERROR');
                localStorage.setItem(this.KEY_CONN_FP, fp);
                localStorage.setItem(this.KEY_CONN_FP_AT, String(Date.now()));
                if (typeof showCloudToast === 'function') showCloudToast('🔑 גיבוי חיבורים נשלח לאימייל', true);
                return true;
            })
            .catch(e => {
                console.warn('GymPro: connections backup failed', e);
                if (force && typeof showAlert === 'function') {
                    showAlert('שליחת גיבוי החיבורים נכשלה: ' + (e && e.message ? e.message : 'שגיאת רשת'));
                }
                return false;
            });
    },

    // maybeSendWeeklyBackup — נקרא בפתיחת האפליקציה (וידנית עם force).
    // שולח את הגיבוי המלא לגשר האימייל אם עברו ≥7 ימים מהשליחה האחרונה.
    // כשל שקט (רשת/גשר) — ינוסה שוב בפתיחה הבאה; force מציג שגיאות למשתמש.
    maybeSendWeeklyBackup(force) {
        // תוכניות שלא נטענו — גיבוי עכשיו היה נושא ברירות מחדל כ"גיבוי האחרון"
        if (this._dbSuspect) return;
        const WEEK_MS = 7 * 86400000;
        const { on, url, token } = this.getBackupBridge();
        if (!on || !url) {
            if (force) showAlert('גשר הגיבוי אינו מוגדר או כבוי. הגדר URL והפעל את המתג.');
            return Promise.resolve(false);
        }
        if (!force && Date.now() - this.getBackupLast() < WEEK_MS) return Promise.resolve(false);
        // אידמפוטנטיות: הגשר שולח את המייל גם כשהתגובה לא חוזרת ללקוח (סגירת
        // האפליקציה/מעבר לרקע באמצע ה-fetch). לכן החותמת נרשמת לפני השליחה,
        // ומגולגלת אחורה רק בכשל מאומת — כך כשל אמיתי עדיין ינוסה בפתיחה הבאה,
        // אבל תגובה שאבדה לא תגרור מייל כפול.
        const prevLast = this.getBackupLast();
        localStorage.setItem(this.KEY_BACKUP_LAST, String(Date.now()));
        const payload = this.buildFullBackup();
        const body = {
            token,
            filename: `gympro_full_backup_${new Date().toISOString().slice(0, 10)}.json`,
            backup: payload
        };
        // Content-Type: text/plain — בקשה "פשוטה" בלי preflight; GAS מחזיר CORS פתוח
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
            .then(r => this._bridgeJson(r))
            .then(res => {
                if (!res || !res.ok) throw new Error((res && res.error) || 'BRIDGE_ERROR');
                if (typeof showCloudToast === 'function') showCloudToast('📧 גיבוי שבועי נשלח לאימייל', true);
                if (force) showAlert('הגיבוי נשלח לאימייל בהצלחה!');
                return true;
            })
            .catch(e => {
                localStorage.setItem(this.KEY_BACKUP_LAST, String(prevLast));
                console.warn('GymPro: weekly backup send failed', e);
                if (force) showAlert('שליחת הגיבוי נכשלה: ' + (e && e.message ? e.message : 'שגיאת רשת') + '. בדוק את ה-URL, ה-token ופריסת הסקריפט.');
                return false;
            });
    },

    // ── גשר ווידג'ט אייפון (Apps Script + Scriptable) — כבוי כברירת מחדל ──
    // האפליקציה דוחפת snapshot קומפקטי (תזונה היום, משקל+מגמה, אימון אחרון);
    // ווידג'ט Scriptable מושך אותו ומרנדר על מסך הבית.

    getWidgetBridge() {
        return {
            on:    localStorage.getItem(this.KEY_WIDGET_BRIDGE_ON) === '1',
            url:   this._cleanPastedSecret(localStorage.getItem(this.KEY_WIDGET_BRIDGE_URL)),
            token: this._cleanPastedSecret(localStorage.getItem(this.KEY_WIDGET_BRIDGE_TOKEN))
        };
    },
    saveWidgetBridge(on, url, token) {
        localStorage.setItem(this.KEY_WIDGET_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_WIDGET_BRIDGE_URL, this._cleanPastedSecret(url));
        if (token !== undefined) localStorage.setItem(this.KEY_WIDGET_BRIDGE_TOKEN, this._cleanPastedSecret(token));
    },
    getWidgetLastPush() {
        return parseInt(localStorage.getItem(this.KEY_WIDGET_LAST_PUSH), 10) || 0;
    },

    // buildWidgetSnapshot — הנתונים שהווידג'ט מציג (פריסת "גרסה 2"):
    // תזונה היום + יעדים + מאקרו, משקל אחרון + מגמה שבועית + 7 נקודות, אימון אחרון.
    buildWidgetSnapshot() {
        const pad = n => String(n).padStart(2, '0');
        const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const today = localDate(new Date());
        const prefs = this.getAnalyticsPrefs();

        const day = (this.getNutritionDaily() || []).find(x => x && x.date === today) || null;
        const nutrition = {
            calories: day ? Math.round(day.calories || 0) : 0,
            protein:  day ? Math.round(day.protein  || 0) : 0,
            carbs:    day ? Math.round(day.carbs    || 0) : 0,
            fat:      day ? Math.round(day.fat      || 0) : 0,
            kcalTarget:    Math.round(Number(prefs.kcalTarget)    || 0),
            proteinTarget: Math.round(Number(prefs.proteinTarget) || 0),
            carbsTarget:   Math.round(Number(prefs.carbsTarget)   || 0),
            fatTarget:     Math.round(Number(prefs.fatTarget)     || 0),
            state: (this.getNutritionalState() || {}).state || 'maintenance'
        };

        let weight = null;
        const log = (this.getBodyLog() || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
        if (log.length) {
            const cur = log[log.length - 1];
            const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
            const cutoff = localDate(weekAgo);
            const ref = log.find(e => e.date >= cutoff) || log[0];
            weight = {
                current: cur.weight, date: cur.date,
                weekDelta: Math.round((cur.weight - ref.weight) * 10) / 10,
                points: log.slice(-7).map(e => e.weight)
            };
        }

        let workout = null;
        const arch = this.getArchive() || [];
        if (arch.length) {
            const last = arch.reduce((a, b) => ((a.timestamp || 0) > (b.timestamp || 0) ? a : b));
            let sets = 0, vol = 0;
            if (last.details) Object.values(last.details).forEach(ex => {
                sets += (ex.sets || []).length;
                vol  += Number(ex.vol) || 0;
            });
            workout = { type: last.type || 'אימון', timestamp: last.timestamp || 0, sets, volume: Math.round(vol) };
        }

        return { generated: new Date().toISOString(), nutrition, weight, workout };
    },

    // maybePushWidgetSnapshot — נקרא בפתיחה/חזרה-לפוקוס. throttle 10 דק'; כשל שקט.
    maybePushWidgetSnapshot(force) {
        const THROTTLE_MS = 10 * 60000;
        // iOS: ווידג'ט WidgetKit נייטיב — snapshot ל-App Group, בלי גשר ובלי throttle
        if (typeof GPNative !== 'undefined' && GPNative.isNative) {
            return GPNative.widgetWrite(this.buildWidgetSnapshot()).then(ok => {
                if (force) showAlert(ok ? 'הווידג\'ט עודכן.' : 'עדכון הווידג\'ט נכשל — ראה את יומן המכשיר (GPNative widget).');
                return ok;
            });
        }
        const { on, url, token } = this.getWidgetBridge();
        if (!on || !url) {
            if (force) showAlert('גשר הווידג\'ט אינו מוגדר או כבוי. הגדר URL והפעל את המתג.');
            return Promise.resolve(false);
        }
        if (!force && Date.now() - this.getWidgetLastPush() < THROTTLE_MS) return Promise.resolve(false);
        const body = { token, snapshot: this.buildWidgetSnapshot() };
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
            .then(r => this._bridgeJson(r))
            .then(res => {
                if (!res || !res.ok) throw new Error((res && res.error) || 'BRIDGE_ERROR');
                localStorage.setItem(this.KEY_WIDGET_LAST_PUSH, String(Date.now()));
                if (force) showAlert('ה-snapshot נדחף לגשר! הווידג\'ט יתעדכן ברענון הבא של iOS.');
                return true;
            })
            .catch(e => {
                console.warn('GymPro: widget snapshot push failed', e);
                if (force) showAlert('דחיפת ה-snapshot נכשלה: ' + (e && e.message ? e.message : 'שגיאת רשת') + '. בדוק את ה-URL, ה-token ופריסת הסקריפט.');
                return false;
            });
    },

    // pushWidgetSnapshotBeacon — ביציאה מהאפליקציה (visibilitychange→hidden):
    // sendBeacon שורד את סגירת הדף, בלי throttle — הווידג'ט מקבל את המצב הכי טרי.
    pushWidgetSnapshotBeacon() {
        if (typeof GPNative !== 'undefined' && GPNative.isNative) { GPNative.widgetWrite(this.buildWidgetSnapshot()); return; }
        const { on, url, token } = this.getWidgetBridge();
        if (!on || !url || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
        try {
            const body = JSON.stringify({ token, snapshot: this.buildWidgetSnapshot() });
            navigator.sendBeacon(url, new Blob([body], { type: 'text/plain;charset=utf-8' }));
        } catch (e) { /* beacon הוא best-effort */ }
    },

    // ── גשר תמונות התקדמות (Apps Script → Google Drive) — כבוי כברירת מחדל ──
    // התמונות המלאות נשמרות בדרייב (מקור אמת); IndexedDB הוא cache מקומי בלבד.
    // הלוגיקה עצמה ב-photos-logic.js — כאן רק ה-config וה-accessors.

    getPhotoBridge() {
        return {
            on:    localStorage.getItem(this.KEY_PHOTO_BRIDGE_ON) === '1',
            url:   this._cleanPastedSecret(localStorage.getItem(this.KEY_PHOTO_BRIDGE_URL)),
            token: this._cleanPastedSecret(localStorage.getItem(this.KEY_PHOTO_BRIDGE_TOKEN))
        };
    },
    savePhotoBridge(on, url, token) {
        localStorage.setItem(this.KEY_PHOTO_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_PHOTO_BRIDGE_URL, this._cleanPastedSecret(url));
        if (token !== undefined) localStorage.setItem(this.KEY_PHOTO_BRIDGE_TOKEN, this._cleanPastedSecret(token));
    },

    // אינדקס תמונות קל (בלי bytes של תמונות!) + זיכרון מגמת ה-AI — שניהם
    // רוכבים על מסמך ה-config בענן, ולכן חייבים להישאר קטנים.
    getPhotoIndex()      { return this.getData(this.KEY_PHOTO_INDEX) || []; },
    savePhotoIndex(idx)  { return this.saveData(this.KEY_PHOTO_INDEX, idx || []); },
    getPhotoTrend()      { return this.getData(this.KEY_PHOTO_TREND) || null; },
    savePhotoTrend(t)    { return this.saveData(this.KEY_PHOTO_TREND, t); },

    // ── Configuration Export / Import ────────────────────────────────────

    exportConfiguration() {
        const prefs = this.getAnalyticsPrefs();
        const configData = {
            type: 'config_only',
            version: (typeof window !== 'undefined' && window._gymproVersion) || 'unknown',
            date: new Date().toISOString(),
            workouts: this.getData(this.KEY_DB_WORKOUTS),
            exercises: this.getData(this.KEY_DB_EXERCISES),
            meta: this.getData(this.KEY_META),
            exerciseTM: this.getData(this.KEY_EXERCISE_TM) || {},
            exerciseTMAt: this.getData(this.KEY_EXERCISE_TM_AT) || {},
            lastWeights: this.getData(this.KEY_WEIGHTS) || {},
            lastWeightsByMode: this.getData(this.KEY_WEIGHTS_MODE) || {},
            rmHistory: this.getData(this.KEY_RM) || {},
            hiddenThumbs: this.getData('gympro_hidden_thumbs') || [],
            aliases: prefs.workoutAliases || {},
            nutrition: this.getNutritionalState(),
            nutritionLog: this.getNutritionLog(),
            nutritionDaily: this.getNutritionDaily(),
            sleepDaily: this.getSleepDaily(),
            vitalLock: this.getVitalLock(),
            watchWorkouts: this.getWatchWorkouts(),
            nutritionNotes: this.getNutritionNotes(),
            targetHistory: this.getTargetHistory(),
            nutritionRaw: this.getNutritionRaw(),
            foodLog: this.getFoodLog(),
            foodDb: this.getFoodDb(),
            bodyProfile: this.getBodyProfile(),
            bodylog: this.getBodyLog(),
            analyticsPrefs: {
                heroMetrics:        prefs.heroMetrics,
                volumeRange:        prefs.volumeRange,
                muscleRange:        prefs.muscleRange,
                consistencyRange:   prefs.consistencyRange,
                consistencyGreen:   prefs.consistencyGreen,
                consistencyOrange:  prefs.consistencyOrange,
                microPoints:        prefs.microPoints,
                microAxis:          prefs.microAxis,
                microOrder:         prefs.microOrder,
                formula:            prefs.formula,
                units:              prefs.units,
                name:               prefs.name,
                avatar:             prefs.avatar,
                homePRRange:        prefs.homePRRange,
                workoutAliasColors: prefs.workoutAliasColors || {},
                kcalTarget:         prefs.kcalTarget,
                kcalTargetManual:   prefs.kcalTargetManual,
                proteinTarget:      prefs.proteinTarget,
                carbsTarget:        prefs.carbsTarget,
                fatTarget:          prefs.fatTarget,
                mealLabels:         prefs.mealLabels
            }
        };
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(configData, null, 2)], { type: "application/json" }));
        a.download = `gympro_config_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
    },

    importConfiguration(data) {
        if (data.type !== 'config_only') {
            showAlert("שגיאה: קובץ תבנית לא תקין.");
            return;
        }
        showConfirm("פעולה זו תדרוס את התוכניות והתרגילים. האם להמשיך?", () => {
            this.saveData(this.KEY_DB_WORKOUTS, data.workouts);
            this.saveData(this.KEY_DB_EXERCISES, data.exercises);
            if (data.meta) this.saveData(this.KEY_META, data.meta);
            if (data.exerciseTM)   this.saveData(this.KEY_EXERCISE_TM, data.exerciseTM);
            if (data.exerciseTMAt) this.saveData(this.KEY_EXERCISE_TM_AT, data.exerciseTMAt);
            if (data.lastWeights)  this.saveData(this.KEY_WEIGHTS, data.lastWeights);
            if (data.lastWeightsByMode) this.saveData(this.KEY_WEIGHTS_MODE, data.lastWeightsByMode);
            if (data.rmHistory)    this.saveData(this.KEY_RM, data.rmHistory);
            if (data.hiddenThumbs) this.saveData('gympro_hidden_thumbs', data.hiddenThumbs);
            // מיזוג prefs — מעדכן שדות ספציפיים בלי לדרוס שדות שאינם בקובץ
            const prefs = this.getAnalyticsPrefs();
            if (data.aliases)        prefs.workoutAliases    = data.aliases;
            if (data.analyticsPrefs) {
                const ap = data.analyticsPrefs;
                ['heroMetrics','volumeRange','muscleRange','consistencyRange','consistencyGreen','consistencyOrange','microPoints','microAxis','microOrder','formula','units','name','avatar','homePRRange','workoutAliasColors','kcalTarget','kcalTargetManual','proteinTarget','carbsTarget','fatTarget','fiberTarget','mealLabels'].forEach(k => {
                    if (ap[k] !== undefined) prefs[k] = ap[k];
                });
            }
            this.saveAnalyticsPrefs(prefs);
            if (data.nutrition)      this.saveData(this.KEY_NUTRITION, data.nutrition);
            if (data.nutritionLog)   this.saveData(this.KEY_NUTRITION_LOG, data.nutritionLog);
            if (data.nutritionDaily) this.saveData(this.KEY_NUTRITION_DAILY, data.nutritionDaily);
            if (data.sleepDaily)     this.saveData(this.KEY_SLEEP_DAILY, data.sleepDaily);
            if (Array.isArray(data.vitalLock)) this.saveVitalLock(data.vitalLock);
            if (Array.isArray(data.watchWorkouts)) this.saveWatchWorkouts(data.watchWorkouts);
            if (data.nutritionNotes) this.saveData(this.KEY_NUTRITION_NOTES, data.nutritionNotes);
            if (data.targetHistory)  this.saveData(this.KEY_TARGET_HISTORY, data.targetHistory);
            if (data.nutritionRaw)   this.saveData(this.KEY_NUTRITION_RAW, data.nutritionRaw);
            if (data.foodLog)        this.saveData(this.KEY_FOOD_LOG, data.foodLog);
            if (data.foodDb)         this.saveData(this.KEY_FOOD_DB, data.foodDb);
            if (data.bodyProfile)    this.saveData(this.KEY_BODY_PROFILE, data.bodyProfile);
            if (data.bodylog)        this.saveData(this.KEY_BODYLOG, data.bodylog);
            showAlert("התבניות נטענו בהצלחה!", () => { reloadApp(); });
        });
    },

    // ── Factory Reset (confirmation handled in caller) ───────────────────

    resetToFactory() {
        localStorage.removeItem(this.KEY_DB_EXERCISES);
        localStorage.removeItem(this.KEY_DB_WORKOUTS);
        localStorage.removeItem(this.KEY_META);
        localStorage.removeItem(this.KEY_SESSION);
        // Analytics prefs, AI config & history kept intentionally
    },

    // ── AI Coach ─────────────────────────────────────────────────────────

    // AIMODELS-START
    // קודם הדגם המהיר: ביומן האבחון האמיתי הוא ענה ברוב הקריאות תוך 1–8 שניות, והגדולים נפלו על עומס וזמן.
    // אחריו הדגמים החזקים כגיבוי, ולבסוף הכינוי של גוגל לדגם ה-Flash האחרון — הוא ממשיך לעבוד גם אחרי שהשמות
    // שלפניו ייסגרו. מועדי הסגירה: aistudio.google.com/docs/deprecations (נבדק 25.12.2026).
    AI_MODELS: ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-flash-latest'],

    // ברירות המחדל של הגרסאות הקודמות. שדה המודלים בהגדרות מתמלא מעצמו, ולכן "שמור הגדרות" שמר גם אותן והן קפאו
    // במכשיר. רשימה ששווה לאחת מהן אינה בחירה של המשתמש. מחליפים את AI_MODELS? הקודמת עוברת לכאן.
    AI_MODELS_PAST: [
        ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
        ['gemini-3.1-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
        ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
        ['gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'],
        ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-3.6-flash', 'gemini-3.8-flash']   // הומלצה להדבקה לפני v19.23.4
    ],

    // _ownAiModels — הרשימה שהמשתמש הקליד בעצמו, או [] כשהשדה ריק או מכיל ברירת מחדל
    _ownAiModels(raw) {
        const list = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
        return [this.AI_MODELS, ...this.AI_MODELS_PAST].some(d => d.join() === list.join()) ? [] : list;
    },

    getAIConfig() {
        const key = localStorage.getItem(this.KEY_GEMINI_KEY) || '';
        const own = this._ownAiModels(localStorage.getItem(this.KEY_AI_MODELS));
        return { apiKey: key, models: own.length ? own : [...this.AI_MODELS] };
    },

    // ברירת מחדל נשמרת כריקה, כדי שהמכשיר יקבל גם את זו של הגרסאות הבאות
    saveAIConfig(apiKey, modelsString) {
        localStorage.setItem(this.KEY_GEMINI_KEY, apiKey.trim());
        localStorage.setItem(this.KEY_AI_MODELS, this._ownAiModels(modelsString).join(','));
        if (typeof _afterConnectionChange === 'function') _afterConnectionChange();
    },
    // AIMODELS-END

    // ── MyFitnessPal Nutrition (ייבוא מ-Gmail דרך Apps Script) ───────────
    // קריאה הגנתית (v19.7.4): רשומה בלי תאריך תקין מסוננת החוצה. היא נדחפת תמיד
    // לסוף המערך (השוואת מיון מול null/undefined תמיד false), ובדיוק על האיבר האחרון
    // עובדים כרטיס "תזונה היום" ו-_renderNutritionDaily — כך רשומה אחת פגומה מחקה
    // מהמסך את כל התזונה. הסינון כאן הוא קו ההגנה האחרון; המקור נחסם ב-addFoodEntry.
    getNutritionDaily() {
        const all = this.getData(this.KEY_NUTRITION_DAILY) || [];
        if (!Array.isArray(all)) return [];
        return all.filter(d => d && this.isDateKey(d.date));
    },

    // ── Sleep / Recovery (שינה + התאוששות מ-Apple Health) ─────────────────
    getSleepDaily() {
        return this.getData(this.KEY_SLEEP_DAILY) || [];
    },

    /* ── קיבוע ויטלי הבוקר ─────────────────────────────────────────────────
     * SLEEP_DAILY נשאר **טרי** בכוונה: אפל מזקקת RHR לאורך היום, ו-v19.7.5
     * קבע שהקפאתו שם מנציחה את הקריאה הפחות מדויקת ושוברת backfill.
     * הקיבוע יושב בשכבה נפרדת מעליו וחל **על היום הנוכחי בלבד**: כל מדד נחרת
     * בקריאה הראשונה התקינה שלו, כדי שציון המוכנות לא יזוז במהלך היום. הבסיס
     * (_recoveryBaseline) ממשיך להיגזר מ-SLEEP_DAILY הטרי, ולכן תיקוני היסטוריה
     * של אפל עדיין מתקנים את ה-z-score.
     * מבנה: [{ date:'YYYY-MM-DD', hrv, rhr, ... }] — מערך של אובייקטים שטוחים,
     * בלי undefined ובלי מערך בתוך מערך (גבול Firestore).
     */
    getVitalLock() {
        const v = this.getData(this.KEY_VITAL_LOCK);
        return Array.isArray(v) ? v : [];
    },
    saveVitalLock(arr) {
        this.saveData(this.KEY_VITAL_LOCK, Array.isArray(arr) ? arr : []);
    },
    saveSleepDaily(arr) {
        this.saveData(this.KEY_SLEEP_DAILY, arr || []);
    },
    // cleanZeroVitals — ניקוי רשומות שנשמרו לפני התיקון (rhr:0 ב-21.9 וב-27.9). אידמפוטנטי,
    // בלי דגל "בוצע": רץ בכל פתיחה, וכותב רק אם באמת נמצא אפס — כך גם אפס שחוזר משחזור
    // מהענן מתנקה בפתיחה הבאה.
    cleanZeroVitals() {
        const nights = this.getSleepDaily();
        let changed = 0;
        nights.forEach(n => { if (n && _stripZeroVitals(n)) changed++; });
        if (changed) this.saveSleepDaily(nights);
        return changed;
    },
    // mergeSleepDays — מיזוג לילות מגשר ה-Health (upsert לפי תאריך, src:'health').
    mergeSleepDays(nights) {
        const map = {};
        this.getSleepDaily().forEach(d => { if (d && d.date) map[d.date] = d; });
        let changed = 0;
        (nights || []).forEach(d => {
            if (!d || !d.date) return;
            // דלג על לילה ריק לחלוטין (לילה בלי שעון) — אחרת אפסים (asleep/hrv/rhr=0)
            // מרעילים את baseline ההתאוששות (0 נספר כערך אמיתי בחציון) ומציירים צלילה
            // מזויפת בגרף. צוואר בקבוק יחיד: מכסה גם ימי-אפס עתידיים מהסנכרון היומי,
            // לא רק את ה-backfill החד-פעמי. לילה חלקי (שינה בלי HRV וכד') כן נשמר.
            const _hasSleep  = (d.asleepMin > 0) || (d.inBedMin > 0) ||
                               (d.deepMin > 0) || (d.remMin > 0) || (d.coreMin > 0);
            const _hasVitals = (d.hrv > 0) || (d.rhr > 0) || (d.respRate > 0);
            if (!_hasSleep && !_hasVitals) return;
            const existing = map[d.date];
            const merged = Object.assign({}, existing, d, { src: 'health' });
            const _vitalOk = (k, v) => (typeof _validVital === 'function') ? _validVital(k, v) : (v > 0);
            // ── fill-only לשינה + ניקוי אפסים ──────────────────────────────
            // אפל מחשבת HRV/דופק לפני ששלבי השינה נכתבים, ולכן דחיפת בוקר/אמצע-יום
            // מגיעה עם asleepMin=0. בלי ההגנה כאן נופלים שני כשלים:
            //   1. האפס הנכנס **דורס** לילה אמיתי שכבר נקלט (בדיוק הבאג שתועד בטמפ').
            //   2. האפס **נשמר כערך**, וצרכן שקורא גולמי (פרומפט המאמן) מדווח "00:00"
            //      כעובדה — בעוד שכל שכבת התצוגה/הציון מסננת אותו דרך _validVital.
            // ערך תקין נכנס תמיד גובר. אפס רק ממלא מקום ריק, ואם אין מה למלא —
            // השדות נמחקים כדי שהמדד יהיה null ("חסר"), לא 0.
            const _inSleep = (d.asleepMin > 0) ? d.asleepMin
                           : ((d.coreMin || 0) + (d.deepMin || 0) + (d.remMin || 0));
            if (!_vitalOk('asleepMin', _inSleep)) {
                const SLEEP_FIELDS = ['asleepMin', 'inBedMin', 'awakeMin', 'deepMin', 'remMin', 'coreMin', 'efficiency'];
                if (existing && _vitalOk('asleepMin', existing.asleepMin)) {
                    SLEEP_FIELDS.forEach(k => { if (existing[k] != null) merged[k] = existing[k]; });
                } else {
                    SLEEP_FIELDS.forEach(k => { delete merged[k]; });
                }
            }
            // ── fill-only לוויטלים ליליים ──────────────────────────────────
            // HRV/נשימה הם דגימות ליליות. סנכרון במהלך היום מזהם אותם בערכי-ערוּת
            // (HRV נמוך, נשימה גבוהה) ומוריד את הציון שלא בצדק. לכן: **ערך תקין קיים גובר**
            // — סנכרון מאוחר רק **ממלא** מדד שהיה חסר בבוקר, ואינו דורס ערכי-שינה תקינים.
            //
            // ⚠️ RHR הוצא מהכלל הזה ב-v19.7.5, ובכוונה. הוא אינו דגימה גולמית אלא **מדד
            // מחושב ומסונן של אפל** ("דופק במנוחה"), שאפל מעדכנת לאורך היום ככל שמצטברים
            // נתוני מנוחה — ואין בו זיהום-ערוּת לחשוש ממנו. fill הקפיא את הקריאה המוקדמת
            // של הבוקר, ולכן המספר בגימפרו נשאר חלוק על Health לצמיתות. עכשיו: ערך נכנס
            // תקין גובר (כמו טמפ'), וערך חסר אינו מוחק ערך שנשמר. מזה גם נגזרת היכולת
            // לתקן היסטוריה — Manual Export מ-HAE על טווח ימים ידרוס ערכים שקפאו, וה-baseline
            // (חציון 28 לילות, מחושב בכל רינדור מ-SLEEP_DAILY) מתקן את עצמו מיד אחריו.
            if (existing) {
                ['hrv', 'respRate'].forEach(k => { if (_vitalOk(k, existing[k])) merged[k] = existing[k]; });
                if (!_vitalOk('rhr', d.rhr) && _vitalOk('rhr', existing.rhr)) merged.rhr = existing.rhr;
                // טמפ' — חוק הפוך ומכוון: ערך נכנס תקין **כן** גובר (הוא עדכני יותר), אבל
                // ערך חסר אסור שימחק ערך שכבר נקלט. הדגימה מגיעה מ-Apple באיחור ולא בכל
                // משיכה, והסנכרון רץ כל שעה — בלי ההגנה הזו לילה עם טמפ' נמחק בשקט
                // במשיכה הבאה (נצפה בפועל: ערך שנקלט נעלם למחרת).
                if (!_vitalOk('wristTempDev', d.wristTempDev) && _vitalOk('wristTempDev', existing.wristTempDev)) {
                    merged.wristTempDev = existing.wristTempDev;
                }
            }
            // ── ויטל חסר = אין שדה, לא 0 ──────────────────────────────────
            // הגשר שולח 0 כשאין מדידה (לילה בלי RHR). אחרי שכללי ה-fill למעלה לא מצאו ערך
            // קיים, ה-0 נשאר ברשומה — ובקובץ המאוחד ובדרייב המאמן קרא "rhr: 0" כמדידה.
            // הציון והבסיס מסננים אותו (_validVital), אבל הרשומה עצמה חייבת לומר "חסר".
            _stripZeroVitals(merged);
            // ── מודל שלבי שינה (Apple Health) ──────────────────────────────
            // הקיצור שולח פירוט שלבים (Deep/REM/Core) + סך כולל. אם יש שלבים:
            //   זמן שינה אמיתי = סכום השלבים · ערות = הסך הכולל − השינה · יעילות = שינה/כולל.
            // עובד בין אם הסך הכולל נשלח בשדה inbed ובין אם נשאר בשדה asleep.
            const _stages = (merged.coreMin || 0) + (merged.deepMin || 0) + (merged.remMin || 0);
            if (_stages > 0) {
                // הסך הכולל (זמן במיטה): מ-inBedMin, או מ-asleepMin אם הוא ≥ סכום השלבים
                let totalMin = merged.inBedMin;
                if ((!totalMin || totalMin < _stages) && merged.asleepMin && merged.asleepMin >= _stages) {
                    totalMin = merged.asleepMin;
                }
                merged.asleepMin = _stages;   // זמן שינה = סכום השלבים
                if (totalMin) {
                    merged.inBedMin  = totalMin;
                    merged.awakeMin  = Math.max(0, totalMin - _stages);
                    merged.efficiency = Math.round((_stages / totalMin) * 100) / 100;
                }
            } else if (merged.efficiency == null && merged.inBedMin > 0 && merged.asleepMin != null) {
                // ללא פירוט שלבים — יעילות בסיסית מ-asleep/inbed
                merged.efficiency = Math.round((merged.asleepMin / merged.inBedMin) * 100) / 100;
            }
            // ספירת שינוי רק אם באמת השתנה משהו — מונע "עדכון" בכל משיכה של אותו לילה
            if (existing && JSON.stringify(existing) === JSON.stringify(merged)) return;
            map[d.date] = merged;
            changed++;
        });
        if (!changed) return 0;
        const merged = Object.values(map).sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_SLEEP_DAILY, merged);
        return changed;
    },

    // ── Watch workouts (סיכומי אימון מ-Apple Watch דרך גשר ה-Health) ──────
    // מאגר-ביניים בלבד: הרשומה הקבועה של אימון שויּך יושבת בתוך רשומת הארכיון
    // (entry.watch). כאן נשמרים גם אימונים שלא שויכו (הליכות/קרדיו) לשיוך ידני
    // בדיעבד. מוגבל ל-WATCH_POOL_MAX, ו-hrSeries נגזרת מרשומה ששויכה כדי לא
    // לשמור את אותה סדרה פעמיים.
    WATCH_POOL_MAX: 40,

    getWatchWorkouts() {
        return this.getData(this.KEY_WATCH_WORKOUTS) || [];
    },
    saveWatchWorkouts(arr) {
        const list = (arr || []).slice().sort((a, b) => (a.start || 0) - (b.start || 0));
        this.saveData(this.KEY_WATCH_WORKOUTS, list.slice(-this.WATCH_POOL_MAX));
    },
    // mergeWatchWorkouts — upsert לפי id (חותמת ההתחלה). שדות שכבר קיימים ואינם
    // מגיעים בדחיפה החדשה נשמרים (הגשר עשוי לשלוח ייצוא חלקי), ושיוך קיים
    // (linkedTs) לעולם לא נמחק ע"י משיכה חוזרת.
    mergeWatchWorkouts(list) {
        if (!Array.isArray(list) || !list.length) return 0;
        const map = {};
        this.getWatchWorkouts().forEach(w => { if (w && w.id) map[w.id] = w; });
        let changed = 0;
        list.forEach(w => {
            if (!w || !w.id || !w.start) return;
            const prev = map[w.id];
            const merged = Object.assign({}, prev || {});
            Object.keys(w).forEach(k => { if (w[k] !== undefined && w[k] !== null) merged[k] = w[k]; });
            if (prev && prev.linkedTs) { merged.linkedTs = prev.linkedTs; merged.linkedBy = prev.linkedBy; }
            if (prev && JSON.stringify(prev) === JSON.stringify(merged)) return;
            map[w.id] = merged;
            changed++;
        });
        if (!changed) return 0;
        this.saveWatchWorkouts(Object.values(map));
        return changed;
    },
    // markWatchLinked — מסמן רשומה כמשויכת ומשחרר את הסדרה הכבדה ממנה
    // (היא כבר הועתקה במלואה לתוך רשומת הארכיון).
    markWatchLinked(id, archiveTs, by) {
        const list = this.getWatchWorkouts();
        const w = list.find(x => x && x.id === id);
        if (!w) return false;
        w.linkedTs = archiveTs;
        w.linkedBy = by || 'auto';
        delete w.hrSeries;
        this.saveWatchWorkouts(list);
        return true;
    },
    unmarkWatchLinked(archiveTs) {
        const list = this.getWatchWorkouts();
        let hit = false;
        list.forEach(w => { if (w && w.linkedTs === archiveTs) { delete w.linkedTs; delete w.linkedBy; hit = true; } });
        if (hit) this.saveWatchWorkouts(list);
        return hit;
    },

    // ── אזורי דופק ──────────────────────────────────────────────────────
    // auto=true (ברירת מחדל): הגבולות נגזרים מרזרבת הדופק (Karvonen) — 60/70/80/90%
    // בין דופק המנוחה (חציון הלילות מהגשר) לדופק המרבי (220 פחות הגיל מפרופיל הגוף).
    // auto=false: ארבעה ערכים ידניים, כפי שמופיעים במסך ה-Fitness.
    getHrZones() {
        const z = this.getData(this.KEY_HR_ZONES) || {};
        return {
            auto:   z.auto !== false,
            maxHr:  z.maxHr  != null ? z.maxHr  : null,   // דריסה ידנית של הדופק המרבי
            restHr: z.restHr != null ? z.restHr : null,   // דריסה ידנית של דופק המנוחה
            bounds: Array.isArray(z.bounds) && z.bounds.length === 4 ? z.bounds : null
        };
    },
    saveHrZones(z) {
        this.saveData(this.KEY_HR_ZONES, {
            auto:   z.auto !== false,
            maxHr:  z.maxHr  != null ? z.maxHr  : null,
            restHr: z.restHr != null ? z.restHr : null,
            bounds: Array.isArray(z.bounds) && z.bounds.length === 4 ? z.bounds : null
        });
    },

    // clearNutrition — מוחק את כל נתוני התזונה (סיכום יומי + קובץ גולמי).
    clearNutrition() {
        localStorage.removeItem(this.KEY_NUTRITION_DAILY);
        this.removeRaw(this.KEY_NUTRITION_RAW);
    },

    // הערה יומית — מפתח עצמאי מ-NUTRITION_DAILY כדי לא להידרס ע"י recompute/ייבוא MFP/Health,
    // ולאפשר הערה גם ביום בלי שום רשומת תזונה.
    getNutritionNotes() {
        return this.getData(this.KEY_NUTRITION_NOTES) || {};
    },
    getNutritionNote(date) {
        return this.getNutritionNotes()[date] || '';
    },
    setNutritionNote(date, note) {
        const notes = this.getNutritionNotes();
        const trimmed = (note || '').trim();
        if (trimmed) notes[date] = trimmed; else delete notes[date];
        this.saveData(this.KEY_NUTRITION_NOTES, notes);
    },

    // ── לוג יעדים אפקטיבי-מתאריך (v16.91) ────────────────────────────────
    // שינוי יעד קלוריות/מאקרו חל מהיום והלאה בלבד; ימי עבר מציגים את היעד
    // שהיה בתוקף בהם. מבנה: [{date:'YYYY-MM-DD', kcal, p, c, f}] ממוין עולה.
    getTargetHistory() { return this.getData(this.KEY_TARGET_HISTORY) || []; },

    // היעדים שהיו בתוקף בתאריך נתון.
    // היום ואילך → תמיד ההגדרות החיות (גם אחרי ייבוא/שחזור שעקף את הלוג).
    // עבר: הרשומה האחרונה שתאריכה ≤ התאריך; לוג ריק (טרם שונה יעד מאז v16.91) →
    // ההגדרות הנוכחיות (התנהגות עבר); לפני שהיו יעדים בכלל → ללא יעד.
    getTargetsForDate(date) {
        const live = () => {
            const p = this.getAnalyticsPrefs();
            return { kcal: p.kcalTarget || null, p: p.proteinTarget || null, c: p.carbsTarget || null, f: p.fatTarget || null, fb: p.fiberTarget || null };
        };
        if (!date || date >= this._todayStr()) return live();
        const hist = this.getTargetHistory();
        if (!hist.length) return live();
        let best = null;
        hist.forEach(h => { if (h.date <= date && (!best || h.date > best.date)) best = h; });
        return best || { kcal: null, p: null, c: null, f: null, fb: null };
    },

    TARGET_GRACE_MS: 10 * 60 * 1000,   // כמו NUTRITION_GRACE_MS — "משחק בכפתורים" לא מזהם את הלוג

    // נקרא אחרי כל שמירת יעד (saveKcalTarget/saveMacroTarget), עם snapshot מ-לפני השינוי.
    // בפעם הראשונה מקבע את הערך הישן כ"מאז ומתמיד" — כדי שימי העבר לא יידרסו רטרואקטיבית.
    // חלון חסד (v16.94, כמו מצב התזונה): שינוי בתוך 10 דק' מרשומת-היום דורס אותה במקום
    // להצטבר, וחזרה לערכים שלפניה מקפלת אותה לגמרי — שינוי שגוי/בדיקה לא משאיר עקבות.
    recordTargetChange(prev) {
        const p = this.getAnalyticsPrefs();
        const now = { kcal: p.kcalTarget || null, p: p.proteinTarget || null, c: p.carbsTarget || null, f: p.fatTarget || null, fb: p.fiberTarget || null };
        const same = (a, b) => !!a && !!b && ['kcal', 'p', 'c', 'f', 'fb'].every(k => (a[k] || null) === (b[k] || null));
        if (same(prev, now)) return;   // אין שינוי אפקטיבי
        const today = this._todayStr();
        const nowTs = Date.now();
        let hist = this.getTargetHistory();

        // חסד — רק על רשומת "היום" מהזרימה הראשית (לא על תיקוני עבר מהעורך הידני)
        const last = hist[hist.length - 1];
        if (last && last.date === today && (nowTs - (last.ts || 0)) < this.TARGET_GRACE_MS) {
            hist.pop();
            const tail = hist[hist.length - 1] || null;
            const emptyNow = !(now.kcal || now.p || now.c || now.f || now.fb);
            if (!(tail ? same(tail, now) : emptyNow)) {
                hist.push(Object.assign({ date: today, ts: last.ts || nowTs }, now));   // דריסה, שמירת ts המקורי
            }
            // ניקוי seed מיותם: נשאר רק "מאז ומתמיד" עם ערכים זהים לנוכחיים — הלוג מיותר
            if (hist.length === 1 && hist[0].date === '2000-01-01' && same(hist[0], now)) hist = [];
            this.saveData(this.KEY_TARGET_HISTORY, hist);
            return;
        }

        if (!hist.length && prev && (prev.kcal || prev.p || prev.c || prev.f || prev.fb)) {
            hist.push(Object.assign({ date: '2000-01-01' }, prev));
        }
        hist = hist.filter(h => h.date !== today);   // כמה שינויים אמיתיים באותו יום — האחרון קובע
        hist.push(Object.assign({ date: today, ts: nowTs }, now));
        hist.sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_TARGET_HISTORY, hist);
    },

    // עריכה ידנית של הלוג — עורך "יעדים לפי תאריך" בהגדרות (תיקוני עבר, v16.92)
    upsertTargetEntry(entry) {
        if (!entry || !entry.date) return false;
        const hist = this.getTargetHistory().filter(h => h.date !== entry.date);
        hist.push({ date: entry.date, kcal: entry.kcal || null, p: entry.p || null, c: entry.c || null, f: entry.f || null, fb: entry.fb || null });
        hist.sort((a, b) => a.date < b.date ? -1 : 1);
        return this.saveData(this.KEY_TARGET_HISTORY, hist);
    },
    deleteTargetEntry(date) {
        this.saveData(this.KEY_TARGET_HISTORY, this.getTargetHistory().filter(h => h.date !== date));
    },

    // saveNutritionDaily — upsert לפי תאריך (ייבוא חדש דורס יום קיים), ממוין מהישן לחדש.
    // נתיב הייבוא של MFP — דורס הכל, כולל ימים שמקורם ב-Health (MFP = מקור האמת).
    saveNutritionDaily(days) {
        const map = {};
        this.getNutritionDaily().forEach(d => { if (d && d.date) map[d.date] = d; });
        (days || []).forEach(d => { if (d && d.date) map[d.date] = d; });
        const merged = Object.values(map).sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_NUTRITION_DAILY, merged);
        return merged;
    },

    // mergeHealthNutritionDays — מיזוג ימי תזונה מגשר ה-Health. כללי עדיפות:
    // יום Health נכתב רק אם אין רשומה לאותו תאריך, או שהקיימת גם היא מ-Health
    // (src:'health'). יום MFP לעולם אינו נדרס. מחזיר את מספר הימים שהשתנו בפועל.
    mergeHealthNutritionDays(days) {
        const map = {};
        this.getNutritionDaily().forEach(d => { if (d && d.date) map[d.date] = d; });
        let changed = 0;
        (days || []).forEach(d => {
            if (!d || !d.date) return;
            const existing = map[d.date];
            if (existing && existing.src !== 'health') return; // יום MFP — לא נוגעים
            const next = {
                date: d.date,
                calories: Math.round(Number(d.calories) || 0),
                protein:  Math.round(Number(d.protein)  || 0),
                carbs:    Math.round(Number(d.carbs)    || 0),
                fat:      Math.round(Number(d.fat)      || 0),
                src: 'health'
            };
            if (existing &&
                existing.calories === next.calories && existing.protein === next.protein &&
                existing.carbs === next.carbs && existing.fat === next.fat) return; // ללא שינוי
            map[d.date] = next;
            changed++;
        });
        if (!changed) return 0;
        const merged = Object.values(map).sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_NUTRITION_DAILY, merged);
        return changed;
    },

    // ── הקובץ הגולמי של MFP (per-meal) ───────────────────────────────────
    getNutritionRaw() {
        return this.getData(this.KEY_NUTRITION_RAW) || null;
    },

    // saveNutritionRaw — ממזג קובץ גולמי חדש: לכל תאריך שמופיע בקובץ החדש,
    // השורות הישנות של אותו תאריך מוסרות ומוחלפות (העדכני מנצח). ללא כפילויות.
    saveNutritionRaw(incoming) {
        if (!incoming || !Array.isArray(incoming.rows) || !incoming.rows.length) return;
        const di = incoming.dateIdx != null ? incoming.dateIdx : 0;
        const cur = this.getNutritionRaw();
        const newDates = new Set(incoming.rows.map(r => String(r[di] || '').trim()));
        const curDi = (cur && cur.dateIdx != null) ? cur.dateIdx : di;
        const kept = (cur && Array.isArray(cur.rows) ? cur.rows : [])
            .filter(r => !newDates.has(String(r[curDi] || '').trim()));
        const merged = kept.concat(incoming.rows)
            .sort((a, b) => (String(a[di] || '') < String(b[di] || '') ? -1 : 1));
        this.saveData(this.KEY_NUTRITION_RAW, { header: incoming.header, rows: merged, dateIdx: di });
    },

    // ── יומן מזון פנימי (Food Diary) ─────────────────────────────────────
    // log = { "YYYY-MM-DD": [ {id, name, brand, source, barcode?, meal, time,
    //         qty, unit, gramsPerUnit?, per100:{kcal,p,c,f}, kcal,p,c,f}, ... ] }
    getFoodLog() { return this.getData(this.KEY_FOOD_LOG) || {}; },
    getFoodLogDay(date) { return this.getFoodLog()[date] || []; },
    _saveFoodLog(log) { this.saveData(this.KEY_FOOD_LOG, log); },

    // sanitizeDayKeyedData (v19.7.4) — ריפוי חד-פעמי ואידמפוטנטי של דאטה שנכתבה
    // עם מפתח-יום פגום לפני שהשומר-סף נוסף. שתי התנהגויות שונות בכוונה:
    //   • יומן המזון — דאטת משתמש: היום הפגום *מועבר* להיום הנוכחי, לא נמחק.
    //     הרשומות חוזרות להיות גלויות ביומן והמשתמש יכול לתקן/למחוק אותן.
    //   • NUTRITION_DAILY — דאטה נגזרת: רשומה בלי תאריך תקין נמחקת ומחושבת מחדש.
    // מחזיר true אם היה מה לתקן.
    sanitizeDayKeyedData() {
        let touched = false;
        const today = this._todayKey();
        try {
            const log = this.getFoodLog();
            const bad = Object.keys(log).filter(k => !this.isDateKey(k));
            if (bad.length) {
                bad.forEach(k => {
                    const entries = Array.isArray(log[k]) ? log[k] : [];
                    delete log[k];
                    if (!entries.length) return;
                    if (!Array.isArray(log[today])) log[today] = [];
                    entries.forEach(e => {
                        if (e && !log[today].some(x => x && x.id === e.id)) log[today].push(e);
                    });
                });
                this._saveFoodLog(log);
                touched = true;
            }
            const daily = this.getData(this.KEY_NUTRITION_DAILY);
            if (Array.isArray(daily) && daily.some(d => !d || !this.isDateKey(d.date))) {
                this.saveData(this.KEY_NUTRITION_DAILY, daily.filter(d => d && this.isDateKey(d.date)));
                touched = true;
            }
            if (touched) this.recomputeNutritionDay(today);
        } catch (e) { console.error('GymPro: sanitizeDayKeyedData failed', e); }
        return touched;
    },

    addFoodEntry(date, entry) {
        // שומר-סף (v19.7.4): יום לא תקין נרשם להיום. הנתיב שנפל בפועל — טופס מזון
        // שנפתח מצ'אט המאמן בלי שהיומן נפתח קודם (_fdDate עוד null) — יצר מפתח 'null'
        // ביומן ורשומת סיכום עם date:null. עדיף יום שגוי וגלוי מרשומה יתומה שמרעילה מסך.
        if (!this.isDateKey(date)) {
            console.warn('GymPro: addFoodEntry ללא תאריך תקין — נרשם להיום', date);
            date = this._todayKey();
        }
        const log = this.getFoodLog();
        if (!log[date]) log[date] = [];
        if (!entry.id) entry.id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        log[date].push(entry);
        this._saveFoodLog(log);
        this.recomputeNutritionDay(date);
        return entry;
    },

    // insertFoodEntry — החזרת רשומה שנמחקה (ביטול מחיקה ביומן) למקומה המקורי, עם אותו id.
    // addFoodEntry היה מוסיף אותה לסוף היום, והרשומה הייתה "קופצת" לסוף הארוחה.
    insertFoodEntry(date, entry, index) {
        if (!this.isDateKey(date) || !entry || !entry.id) return;
        const log = this.getFoodLog();
        const arr = log[date] || (log[date] = []);
        if (arr.some(e => e.id === entry.id)) return;   // כבר קיימת — ביטול כפול
        const i = (index >= 0 && index <= arr.length) ? index : arr.length;
        arr.splice(i, 0, entry);
        this._saveFoodLog(log);
        this.recomputeNutritionDay(date);
    },

    updateFoodEntry(date, id, patch) {
        if (!this.isDateKey(date)) return;
        const log = this.getFoodLog();
        const arr = log[date]; if (!arr) return;
        const i = arr.findIndex(e => e.id === id); if (i < 0) return;
        arr[i] = Object.assign({}, arr[i], patch);
        this._saveFoodLog(log);
        this.recomputeNutritionDay(date);
    },

    deleteFoodEntry(date, id) {
        if (!this.isDateKey(date)) return;
        const log = this.getFoodLog();
        const arr = log[date]; if (!arr) return;
        log[date] = arr.filter(e => e.id !== id);
        if (!log[date].length) delete log[date];
        this._saveFoodLog(log);
        this.recomputeNutritionDay(date);
    },

    // recomputeNutritionDay — מסכם את רשומות היום וכותב ל-NUTRITION_DAILY עם src:'app'.
    // עדיפות (אושר ע"י המשתמש): MFP מנצח — יום שמקורו MFP (src ריק/'mfp') לא נדרס.
    recomputeNutritionDay(date) {
        if (!this.isDateKey(date)) return;   // אין יום — אין מה לסכם (ובוודאי לא לכתוב רשומה בלי תאריך)
        const entries = this.getFoodLogDay(date);
        const daily = this.getNutritionDaily();
        const idx = daily.findIndex(d => d.date === date);
        const existing = idx >= 0 ? daily[idx] : null;
        const isMfpOwned = existing && (existing.src == null || existing.src === 'mfp');
        if (isMfpOwned) return;  // MFP מנצח — לא נוגעים בסיכום היומי
        if (!entries.length) {
            // אין רשומות פנימיות — הסר יום שמקורו 'app' (חזרה למצב ריק)
            if (existing && existing.src === 'app') {
                daily.splice(idx, 1);
                this.saveData(this.KEY_NUTRITION_DAILY, daily);
            }
            return;
        }
        const sum = entries.reduce((a, e) => {
            a.calories += Number(e.kcal) || 0;
            a.protein  += Number(e.p)    || 0;
            a.carbs    += Number(e.c)    || 0;
            a.fat      += Number(e.f)    || 0;
            return a;
        }, { calories: 0, protein: 0, carbs: 0, fat: 0 });
        // סיבים — נשמרים ליום רק כשקיים ולו ערך אחד, יחד עם מונה הכיסוי. חסר אינו
        // אפס: רשומה בלי fb אינה תורמת 0 אלא מקטינה את fiberKnown. הצרכן היחיד כרגע
        // הוא הייצוא המאוחד; מסכי הסיכום אינם מציגים סיבים (החלטת מוצר).
        let fbSum = 0, fbKnown = 0, fbAny = false;
        entries.forEach(e => {
            const v = (e && e.fb != null && isFinite(e.fb)) ? Number(e.fb) : null;
            if (v == null) return;
            fbSum += v; fbAny = true;
            if (!e.fbPartial) fbKnown++;
        });
        const rec = {
            date,
            calories: Math.round(sum.calories),
            protein:  Math.round(sum.protein),
            carbs:    Math.round(sum.carbs),
            fat:      Math.round(sum.fat),
            meals:    new Set(entries.map(e => e.meal)).size,
            src: 'app'
        };
        if (fbAny) {
            rec.fiber = Math.round(fbSum * 10) / 10;
            rec.fiberKnown = fbKnown;          // כמה רשומות נושאות נתון סיבים מלא
            rec.fiberEntries = entries.length; // מתוך כמה — fiberKnown < fiberEntries = תמונה חלקית
        }
        if (idx >= 0) daily[idx] = rec; else daily.push(rec);
        daily.sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_NUTRITION_DAILY, daily);
    },

    // ── מאגר מזון (קאש + מותאמים + מועדפים) ──────────────────────────────
    getFoodDb() { return this.getData(this.KEY_FOOD_DB) || []; },

    upsertFoodToDb(food) {
        const db = this.getFoodDb();
        const i = db.findIndex(f => f.id === food.id || (f.barcode && food.barcode && f.barcode === food.barcode));
        if (i >= 0) db[i] = Object.assign({}, db[i], food);
        else db.push(Object.assign({ useCount: 0, lastUsed: 0, favorite: false, mealUse: {}, createdAt: Date.now() }, food));
        this.saveData(this.KEY_FOOD_DB, db);
    },

    deleteFoodFromDb(id) {
        const db = this.getFoodDb().filter(f => f.id !== id);
        this.saveData(this.KEY_FOOD_DB, db);
    },

    // bumpFoodUsage — מעדכן שימוש גלובלי וגם שימוש לפי ארוחה (mealUse) לדירוג מותאם-ארוחה
    // setFoodLastPortion — הכמות והיחידה שבהן המזון תועד לאחרונה, לשחזור כברירת מחדל
    // בפתיחה הבאה של עורך הכמות. unitLabel נשמר (ולא רק האינדקס) כי רשימת ה-servings
    // עשויה להשתנות אחרי "עריכת ערכי המוצר" — אינדקס היה מצביע על מנה אחרת.
    // נכתב רק למזון שכבר במאגר; upsert על מזון שאינו שם היה יוצר רשומה חלקית ללא שם.
    setFoodLastPortion(id, portion) {
        if (!id || !portion) return;
        const db = this.getFoodDb();
        const f = db.find(x => x.id === id); if (!f) return;
        const qty = Number(portion.qty);
        if (!isFinite(qty) || qty <= 0) return;
        f.lastPortion = { qty, unit: portion.unit || 'g', unitLabel: portion.unitLabel || null };
        this.saveData(this.KEY_FOOD_DB, db);
    },
    getFoodLastPortion(id) {
        const f = this.getFoodDb().find(x => x.id === id);
        return (f && f.lastPortion && Number(f.lastPortion.qty) > 0) ? f.lastPortion : null;
    },

    bumpFoodUsage(id, meal) {
        const db = this.getFoodDb();
        const f = db.find(x => x.id === id); if (!f) return;
        const now = Date.now();
        f.useCount = (f.useCount || 0) + 1;
        f.lastUsed = now;
        if (meal) {
            if (!f.mealUse) f.mealUse = {};
            const mu = f.mealUse[meal] || { count: 0, lastUsed: 0 };
            mu.count++; mu.lastUsed = now;
            f.mealUse[meal] = mu;
        }
        this.saveData(this.KEY_FOOD_DB, db);
    },

    toggleFavoriteFood(id) {
        const db = this.getFoodDb();
        const f = db.find(x => x.id === id); if (!f) return false;
        f.favorite = !f.favorite;
        this.saveData(this.KEY_FOOD_DB, db);
        return f.favorite;
    },

    // דירוג מותאם-ארוחה: מזונות שנאכלו בארוחה הנתונה קודם (לפי lastUsed שלה), אחר כך הגלובלי
    _mealSort(meal) {
        return (a, b) => {
            if (meal) {
                const am = (a.mealUse && a.mealUse[meal]) ? a.mealUse[meal].lastUsed : 0;
                const bm = (b.mealUse && b.mealUse[meal]) ? b.mealUse[meal].lastUsed : 0;
                if (am !== bm) return bm - am;   // הארוחה הנוכחית מובילה
            }
            return (b.lastUsed || 0) - (a.lastUsed || 0);
        };
    },

    // עוטף לשימוש חוץ-קובץ (food-logic.js — חיפוש: דירוג תוצאות שתועדו בעבר)
    sortFoodsByMealUse(list, meal) {
        return list.slice().sort(this._mealSort(meal));
    },

    // מיון שכבות לתוצאות חיפוש של "המזונות שלך" (החלטת משתמש, v16.88):
    // (1) תועדו בארוחה הנוכחית — לפי שימוש אחרון בארוחה זו,
    // (2) מועדפים שלא תועדו בארוחה זו — לפי שימוש גלובלי,
    // (3) השאר (תועדו אי-פעם) — לפי שימוש גלובלי.
    sortUsedForSearch(list, meal) {
        const tier = f => {
            if (meal && f.mealUse && f.mealUse[meal] && f.mealUse[meal].lastUsed) return 0;
            if (f.favorite) return 1;
            return 2;
        };
        return list.slice().sort((a, b) => {
            const ta = tier(a), tb = tier(b);
            if (ta !== tb) return ta - tb;
            if (ta === 0) return b.mealUse[meal].lastUsed - a.mealUse[meal].lastUsed;
            return (b.lastUsed || 0) - (a.lastUsed || 0);
        });
    },

    // ניקוי חד-פעמי של זיהום cache חיפוש: עד v16.87 כל תוצאת חיפוש מהרשת נשמרה ל-DB
    // לצמיתות. מוחק רק רשומות רשת (off/usda/tzameret) ללא שום אות שימוש —
    // מותאמים / מועדפים / מתועדים / בעלי היסטוריית ארוחות לא נמחקים לעולם.
    pruneUnusedFoodCache() {
        const db = this.getFoodDb();
        const junk = f => ['off', 'usda', 'tzameret'].includes(f.source) &&
            !f.favorite && !(f.lastUsed > 0) && !((f.useCount || 0) > 0) &&
            !(f.mealUse && Object.keys(f.mealUse).length);
        const keep = db.filter(f => !junk(f));
        const removed = db.length - keep.length;
        if (removed > 0) this.saveData(this.KEY_FOOD_DB, keep);
        return removed;
    },

    recentFoods(n, meal) {
        return this.getFoodDb().filter(f => f.lastUsed)
            .sort(this._mealSort(meal)).slice(0, n || 20);
    },
    favoriteFoods(meal) {
        return this.getFoodDb().filter(f => f.favorite).sort(this._mealSort(meal));
    },
    // foodCreatedAt — מועד ההכנסה למאגר. createdAt נשמר מ-v19.3 ואילך; לרשומות ישנות
    // נגזר מחותמת הזמן שמקודדת ב-id (custom:/meal:/gemini: + base36), ורק כמוצא אחרון מ-lastUsed.
    foodCreatedAt(f) {
        if (f.createdAt) return f.createdAt;
        const m = /^(?:custom|meal|gemini):([0-9a-z]+)$/.exec(f.id || '');
        if (m) {
            const t = parseInt(m[1], 36);
            if (t > 1e12 && t < 4e12) return t;   // טווח שפוי של Date.now() במילישניות
        }
        return f.lastUsed || 0;
    },

    customFoods() {
        // מותאמים + ארוחות שמורות (meal) + מוצרים סרוקים (gemini) + מוצרים חיצוניים שנערכו ידנית (edited) — כולם ניתנים לעריכה
        // סדר (החלטת משתמש, v19.3): מועדפים קודם, ובתוך כל קבוצה לפי מועד ההכנסה (חדש → ישן)
        return this.getFoodDb().filter(f => f.source === 'custom' || f.source === 'meal' || f.source === 'gemini' || f.edited)
            .sort((a, b) => {
                if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
                return this.foodCreatedAt(b) - this.foodCreatedAt(a);
            });
    },

    // applyMfpDays — ייבוא ימי MFP עם בקרת דריסה. ימים חדשים (ללא רשומה) מיובאים תמיד;
    // ימי התנגשות (קיימת רשומה שונה) נדרסים רק אם התאריך ב-overwriteDates.
    // overwriteDates = Set של תאריכים שאושרו לדריסה (null = דרוס הכל — תאימות לאחור).
    applyMfpDays(days, overwriteDates) {
        const map = {};
        this.getNutritionDaily().forEach(d => { if (d && d.date) map[d.date] = d; });
        (days || []).forEach(d => {
            if (!d || !d.date) return;
            const existing = map[d.date];
            const isConflict = existing && (
                Math.round(existing.calories || 0) !== Math.round(d.calories || 0) ||
                Math.round(existing.protein || 0)  !== Math.round(d.protein || 0)  ||
                Math.round(existing.carbs || 0)    !== Math.round(d.carbs || 0)    ||
                Math.round(existing.fat || 0)      !== Math.round(d.fat || 0)
            );
            if (isConflict && overwriteDates && !overwriteDates.has(d.date)) return; // לא לדרוס
            map[d.date] = d;   // יום חדש או דריסה מאושרת
        });
        const merged = Object.values(map).sort((a, b) => a.date < b.date ? -1 : 1);
        this.saveData(this.KEY_NUTRITION_DAILY, merged);
        return merged;
    },

    // mfpConflicts — מחזיר רשימת ימי התנגשות (קיים שונה מהנכנס) לתצוגה בדיאלוג
    mfpConflicts(days) {
        const map = {};
        this.getNutritionDaily().forEach(d => { if (d && d.date) map[d.date] = d; });
        const out = [];
        (days || []).forEach(d => {
            if (!d || !d.date) return;
            const ex = map[d.date];
            if (!ex) return;
            const diff = Math.round(ex.calories || 0) !== Math.round(d.calories || 0) ||
                Math.round(ex.protein || 0) !== Math.round(d.protein || 0) ||
                Math.round(ex.carbs || 0)   !== Math.round(d.carbs || 0)   ||
                Math.round(ex.fat || 0)     !== Math.round(d.fat || 0);
            if (diff) out.push({ date: d.date, existing: ex, incoming: d });
        });
        return out.sort((a, b) => a.date < b.date ? 1 : -1);   // חדש→ישן
    },

    // ── פרופיל גוף (TDEE) ────────────────────────────────────────────────
    getBodyProfile() {
        return this.getData(this.KEY_BODY_PROFILE) || { sex: '', age: null, height: null, activity: 'moderate' };
    },

    saveBodyProfile(p) {
        const cur = this.getBodyProfile();
        this.saveData(this.KEY_BODY_PROFILE, Object.assign({}, cur, p));
    },

    // ברירת מחדל דלוק: רק '0' מפורש מכבה (לא לשבור משתמשים קיימים בלי מפתח שמור)
    getMfpBridge() {
        return {
            on:    localStorage.getItem(this.KEY_MFP_BRIDGE_ON) !== '0',
            url:   localStorage.getItem(this.KEY_MFP_BRIDGE_URL) || '',
            token: localStorage.getItem(this.KEY_MFP_BRIDGE_TOKEN) || ''
        };
    },

    saveMfpBridge(on, url, token) {
        localStorage.setItem(this.KEY_MFP_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_MFP_BRIDGE_URL, (url || '').trim());
        if (token !== undefined) localStorage.setItem(this.KEY_MFP_BRIDGE_TOKEN, (token || '').trim());
    },
    isMfpBridgeOn() {
        return localStorage.getItem(this.KEY_MFP_BRIDGE_ON) !== '0';
    },

    // ── Health Bridge (סנכרון תזונה מ-Apple Health דרך Shortcuts) ──────────
    getHealthBridge() {
        return {
            on:    localStorage.getItem(this.KEY_HEALTH_BRIDGE_ON) !== '0',
            url:   localStorage.getItem(this.KEY_HEALTH_BRIDGE_URL) || '',
            token: localStorage.getItem(this.KEY_HEALTH_BRIDGE_TOKEN) || ''
        };
    },

    saveHealthBridge(on, url, token) {
        localStorage.setItem(this.KEY_HEALTH_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_HEALTH_BRIDGE_URL, (url || '').trim());
        if (token !== undefined) localStorage.setItem(this.KEY_HEALTH_BRIDGE_TOKEN, (token || '').trim());
    },
    isHealthBridgeOn() {
        return localStorage.getItem(this.KEY_HEALTH_BRIDGE_ON) !== '0';
    },

    // משיכת תזונה מהגשר — כבוי כברירת מחדל (הגשר משמש כעת לשינה בלבד).
    // נשאר בקוד כדי שאפשר יהיה לחזור ל-MFP בקליק אחד ללא גשר שני.
    isHealthPullNutrition() {
        return localStorage.getItem(this.KEY_HEALTH_PULL_NUTRITION) === '1';
    },
    setHealthPullNutrition(on) {
        localStorage.setItem(this.KEY_HEALTH_PULL_NUTRITION, on ? '1' : '0');
    },

    // משיכת אימוני שעון מהגשר — דלוק כברירת מחדל (הגשר כבר מוגדר; חסרה רק
    // אוטומציית Workouts ב-HAE, ובלעדיה המשיכה פשוט מחזירה מערך ריק).
    isHealthPullWorkouts() {
        return localStorage.getItem(this.KEY_HEALTH_PULL_WORKOUTS) !== '0';
    },
    setHealthPullWorkouts(on) {
        localStorage.setItem(this.KEY_HEALTH_PULL_WORKOUTS, on ? '1' : '0');
    },

    getHealthLastSync() {
        return parseInt(localStorage.getItem(this.KEY_HEALTH_LAST_SYNC), 10) || 0;
    },
    setHealthLastSync(ts) {
        localStorage.setItem(this.KEY_HEALTH_LAST_SYNC, String(ts));
    },

    // ── Watch Bridge (גשר אפל-ווטש) — כבוי כברירת מחדל ──
    getWatchBridge() {
        return {
            on:    localStorage.getItem(this.KEY_WATCH_BRIDGE_ON) === '1',
            url:   localStorage.getItem(this.KEY_WATCH_BRIDGE_URL) || '',
            token: localStorage.getItem(this.KEY_WATCH_BRIDGE_TOKEN) || ''
        };
    },
    saveWatchBridge(on, url, token) {
        localStorage.setItem(this.KEY_WATCH_BRIDGE_ON, on ? '1' : '0');
        if (url !== undefined)   localStorage.setItem(this.KEY_WATCH_BRIDGE_URL, (url || '').trim());
        if (token !== undefined) localStorage.setItem(this.KEY_WATCH_BRIDGE_TOKEN, (token || '').trim());
    },
    isWatchBridgeOn() {
        return localStorage.getItem(this.KEY_WATCH_BRIDGE_ON) === '1';
    },

    getAIPersona() {
        return localStorage.getItem(this.KEY_AI_PERSONA) || '';
    },

    saveAIPersona(text) {
        localStorage.setItem(this.KEY_AI_PERSONA, text);
    },

    // ── תזכורת בדיקת פרופיל AI (ג4) ─────────────────────────────────────────
    // הטריגר ל-badge הוא "המוקדם מביניהם": מעבר פאזה תזונתית מאז האישור האחרון
    // (הסיבה העיקרית לבדיקה — סעיף היעד בפרופיל דורש רענון), או גבול עליון של 21 יום.
    PROFILE_REVIEW_MAX_DAYS: 21,

    getProfileReview() {
        return this.getData(this.KEY_PROFILE_REVIEW) || { checkedAt: 0, phase: null };
    },

    markProfileReviewed() {
        const phase = (this.getNutritionalState() || {}).state || null;
        this.saveData(this.KEY_PROFILE_REVIEW, { checkedAt: Date.now(), phase });
    },

    isProfileReviewDue() {
        const r = this.getProfileReview();
        if (!r.checkedAt) return true;                              // מעולם לא אושר
        const curPhase = (this.getNutritionalState() || {}).state || null;
        if (r.phase !== curPhase) return true;                      // מעבר פאזה — טריגר עיקרי
        return (Date.now() - r.checkedAt) / 86400000 >= this.PROFILE_REVIEW_MAX_DAYS;
    },

    daysSinceProfileReview() {
        const r = this.getProfileReview();
        if (!r.checkedAt) return null;
        return Math.floor((Date.now() - r.checkedAt) / 86400000);
    },

    // ── Coach Summary (סיכום מאמן אוטומטי) ──────────────────────────────────

    // מתג מסך הסיכום — האם לכלול את סיכום המאמן בהעתקה (נזכר בין אימונים)
    getCopyIncludeCoach() {
        return localStorage.getItem(this.KEY_COPY_INCLUDE_COACH) === '1';
    },
    setCopyIncludeCoach(on) {
        localStorage.setItem(this.KEY_COPY_INCLUDE_COACH, on ? '1' : '0');
    },

    // מתג הארכיון — האם לכלול סיכומי מאמן בהעתקות (ברירת מחדל: כבוי)
    getArchiveCopyCoach() {
        return localStorage.getItem(this.KEY_ARCHIVE_COPY_COACH) === '1';
    },
    setArchiveCopyCoach(on) {
        localStorage.setItem(this.KEY_ARCHIVE_COPY_COACH, on ? '1' : '0');
    },

    // פרומפטי ברירת מחדל לסיכום מאמן — ניתנים לעריכה ע"י המשתמש (override)
    // בלוק כללי אמינות — משותף לשלוש התבניות (סוגים 1-3 נשלחים ללא System Instruction,
    // ולכן חייבים להכיל את כללי האנטי-הזיה בגוף הפרומפט עצמו).
    COACH_RELIABILITY_BLOCK:
`# כללי אמינות (חובה)
- הסתמך אך ורק על הנתונים שבפרומפט זה. אל תמציא מספרים, מגמות, תאריכים או עובדות, ואל תסתמך על "ברו-סיינס". אם נדרש נתון שאינו מופיע — כתוב "הנתון לא זמין בסיכום זה", אל תנחש.
- המצב התזונתי הנוכחי הוא אך ורק השורה "מצב נוכחי" שבמקטע "מצב תזונתי". פאזה קודמת המופיעה שם הסתיימה — לעולם אל תתאר את המתאמן כנמצא בה. אל תשער פרטי קלוריות, גירעון/עודף או משקל שלא נמסרו.
- אם מקור אחר (פרופיל המתאמן, הערת אימון) סותר את מקטע "מצב תזונתי" — מקטע "מצב תזונתי" גובר. ציין את הסתירה בקצרה, אל תכריע מעבר לכך.
- אימוני עבר מתויגים בשורת [מצב תזונתי בזמן האימון: …] — נתח כל אימון עבר לפי התיוג שלו, ואת ההווה לפי "מצב נוכחי" בלבד.
- אל תשווה ביצועים בין ציוד שונה: מוט ≠ משקולות יד ≠ מכונה ≠ כבל, וציוד מזדמן (מלון/נסיעה) ≠ הציוד הקבוע. אם שני סשנים נבדלים בציוד — אל תסיק מהם מגמת כוח או רגרסיה; ציין שההשוואה אינה בת-תוקף. אך אל תעצור שם: השווה כל תרגיל לפעם הקודמת שהוא עצמו בוצע באותו ציוד. לתרגילים תחליפיים (Cable Row / Machine Row, Single Leg Curl / Seated Leg Curl) יש בייסליין נפרד לכל אחד — אל תשווה ביניהם, אך כן השווה כל אחד לבייסליין שלו. "אין השוואה תקפה" אינה תשובה מספקת כשקיים בייסליין לתרגיל.
- הערת סט/אימון שמסבירה אנומליה (שינוי זווית, ספסל, אחיזה, ציוד, מחלה) גוברת על חישוב הנפח. אל תפרש ירידת נפח כרגרסיה כאשר הערה מסבירה אותה — ציין את הסיבה שנמסרה.
- אל תמליץ על שינוי Training Max (העלאה, הורדה או איפוס). מותר לציין שביצוע מצביע על מרווח, בלי להציע מספר חדש.
- RIR המסומן "—" = לא תועד. אל תניח שהוא 0 ואל תמציא ערך; התעלם ממנו בניתוח איכות הסטים.

# מדד ההתאוששות — כללי פרשנות
- הציון מלווה תמיד ברצועה מפורשת (נמוך / בינוני / מוכן). השתמש אך ורק בתווית הרצועה שסופקה. אל תתאר ציון בינוני כ"נמוך" או "נמוך במיוחד", ואל תקרא את הציון כאחוז. ציון 36 ברצועה "בינוני" הוא בינוני.
- הכלל המנחה: **אין להחליף מדידה טובה באומדן גרוע.** ה-RIR בסט בפועל הוא מדידה ישירה של מצב המתאמן באותו רגע; ציון ההתאוששות הוא אומדן גס שחושב בבוקר. לכן:
  * **אסור** לגזור מהציון הנחיות לאימון: אל תמליץ להימנע מסט AMRAP, להעלות RIR, להוריד סטים, להפחית נפח או לדלג על אימון בגלל ציון ההתאוששות. ויסות המאמץ נעשה ע"י RIR בזמן אמת.
  * **מותר** להשתמש בציון כהסבר בדיעבד לביצוע חלש מהצפוי (readiness נמוך = אנומליה מוסברת, לא רגרסיה — כמו הערת "ספסל גבוה" או "מחלה"). זו אינה עילה לשינוי TM או תוכנית.
  * **מותר** לציין מגמה: ירידה מתמשכת של 7+ ימים מתחת ל-baseline היא קלט לגיטימי לשקילת דילואוד ברמת השבוע/בלוק — בניגוד לציון יומי בודד.
- חוב השינה המצטבר הוא נתון תצוגה עצמאי ואינו רכיב בציון ההתאוששות. אל תציג אותו כמניע של הציון ואל תגזור ממנו הנחיה. לניתוח אימון — משך השינה בלילה שלפני האימון הוא הרלוונטי, לא הממוצע השבועי.
- אם הציון מבוסס על חלק מהמדדים בלבד (מצוין במפורש) — ציין זאת בקצרה ואל תבנה עליו מסקנה משמעותית.`,

    // פרומפטי ברירת מחדל לסיכום מאמן — ניתנים לעריכה ע"י המשתמש (override).
    // {reliability} מוחלף בבלוק כללי האמינות למעלה בזמן בניית הפרומפט.
    COACH_PROMPT_DEFAULTS: {
        workout:
`אתה מאמן כוח מקצועי. נתח את האימון וכתוב סיכום מעמיק בעברית בפורמט Markdown, פותח בכותרת "## סיכום האימון".
התייחס ל: ביצוע מול היעד, חזרות ועומס מול הפעם הקודמת שכל תרגיל **עצמו** בוצע (רק כאשר הציוד זהה — אחרת ציין שאין השוואה תקפה, אך אם קיים בייסליין לאותו תרגיל עצמו, השווה אליו), איכות הסטים (RIR), נקודות חוזק, ונקודה אחת לשיפור בפעם הבאה. **אם אין ממצא ברמת מובהקות בינונית ומעלה — כתוב "אין נקודה לשיפור" ואל תייצר אחת.**
אם מדדי ההתאוששות בבוקר האימון היו נמוכים — שקלל זאת: אל תפרש ביצוע מופחת כירידת כוח אמיתית, וציין שההתאוששות היא ההסבר הסביר.

# כללי ניתוח נוספים
- **סשן המסומן Deload / "מופחת" / נפח מופחת אינו בר-השוואה לסשן רגיל כמגמת כוח.** ציין זאת במפורש, אל תסיק ממנו רגרסיה, ואל תמליץ על שינוי בעקבותיו. תגית השבוע מופיעה בשורת הכותרת של האימון (למשל "Deload"), והערת אימון שמצהירה על הפחתה מכוונת גוברת על כל חישוב נפח.
- **טונאז' הוא מדד עומס מצטבר, לא מדד כוח.** אל תסיק ממנו התקדמות או נסיגה כשהעומס, מספר החזרות או מספר הסטים/סבבים שונים. השוואת נפח תקפה רק במספר סטים או סבבים זהה.

{reliability}
{memoryBox}

=== האימון הנוכחי ===
{workoutText}
{recovery}
=== מצב תזונתי (מקור אמת יחיד) ===
{nutrition}

=== פרופיל המתאמן ===
{persona}

=== היסטוריית התרגילים באימון זה ===
{exerciseHistory}`,
        week:
`אתה מאמן כוח מקצועי. כתוב סיכום מעמיק בעברית בפורמט Markdown לסיום שבוע אימונים. כלול בדיוק את הכותרות הבאות:
"## סיכום האימון" — ניתוח האימון שהסתיים היום.
"## סיכום השבוע" — נפח כולל, עקביות, והתקדמות בתרגילי מפתח לאורך השבוע.
"## השוואה לבלוק הקודם" — השווה לשבוע/אימון המקביל בבלוק הקודם והדגש שיפור או נסיגה במספרים (רק בהשוואות בנות-תוקף מבחינת ציוד). **אם אין ממצא ברמת מובהקות בינונית ומעלה — כתוב "אין נקודה לשיפור" ואל תייצר אחת.**

# כללי ניתוח נוספים
- **סשן המסומן Deload / "מופחת" / נפח מופחת אינו בר-השוואה לסשן רגיל כמגמת כוח.** ציין זאת במפורש, אל תסיק ממנו רגרסיה, ואל תמליץ על שינוי בעקבותיו. תגית השבוע מופיעה בשורת הכותרת של האימון (למשל "Deload"), והערת אימון שמצהירה על הפחתה מכוונת גוברת על כל חישוב נפח.

{reliability}
{memoryBox}

=== האימון שהסתיים היום ===
{workoutText}
{recovery}
=== אימוני השבוע (הבלוק הנוכחי, ללא האימון של היום) ===
{weekWorkouts}

=== האימון המקביל בבלוק הקודם ===
{parallelWorkout}

=== היסטוריית התרגילים באימון זה ===
{exerciseHistory}

=== מצב תזונתי (מקור אמת יחיד) ===
{nutrition}

=== פרופיל המתאמן ===
{persona}`,
        block:
`אתה מאמן כוח מקצועי. כתוב סיכום מעמיק ומקיף בעברית בפורמט Markdown לסיום בלוק אימונים (מזוסייקל). כלול בדיוק את הכותרות הבאות:
"## סיכום האימון" — האימון שהסתיים היום.
"## סיכום השבוע" — שבוע 3 שהסתיים.
"## סיכום הבלוק" — התקדמות כוח ונפח לאורך 3 השבועות, תרגילים שהתקדמו או נתקעו, ומגמת העומס. אם הבלוק כלל יותר ממצב תזונתי אחד (לפי התיוגים) — נתח כל תקופה בהתאם למצבה.
"## המלצות לבלוק הבא" — 2-3 המלצות קונקרטיות לתכנון הבלוק הבא (ללא המלצות Training Max). **אם אין ממצא ברמת מובהקות בינונית ומעלה — כתוב "אין נקודה לשיפור" ואל תייצר אחת.**

# כללי ניתוח נוספים
- **סשן המסומן Deload / "מופחת" / נפח מופחת אינו בר-השוואה לסשן רגיל כמגמת כוח.** ציין זאת במפורש, אל תסיק ממנו רגרסיה, ואל תמליץ על שינוי בעקבותיו. תגית השבוע מופיעה בשורת הכותרת של האימון (למשל "Deload"), והערת אימון שמצהירה על הפחתה מכוונת גוברת על כל חישוב נפח.

{reliability}
{memoryBox}

=== האימון שהסתיים היום ===
{workoutText}
{recovery}
=== אימוני הבלוק הנוכחי (ללא האימון של היום) ===
{blockWorkouts}

=== היסטוריית התרגילים באימון זה ===
{exerciseHistory}

{analytics}

=== מצב תזונתי (מקור אמת יחיד) ===
{nutrition}

=== פרופיל המתאמן ===
{persona}`
    },

    getCoachPrompts() {
        const stored = this.getData(this.KEY_COACH_PROMPTS) || {};
        return {
            workout: stored.workout || this.COACH_PROMPT_DEFAULTS.workout,
            week:    stored.week    || this.COACH_PROMPT_DEFAULTS.week,
            block:   stored.block   || this.COACH_PROMPT_DEFAULTS.block
        };
    },

    getCoachPrompt(scope) {
        return this.getCoachPrompts()[scope] || this.COACH_PROMPT_DEFAULTS.workout;
    },

    saveCoachPrompts(obj) {
        this.saveData(this.KEY_COACH_PROMPTS, obj || {});
    },

    resetCoachPrompts() {
        localStorage.removeItem(this.KEY_COACH_PROMPTS);
    },

    getAIHistory() {
        try { return JSON.parse(this.getRaw(this.KEY_AI_HISTORY)) || []; }
        catch(e) { console.error('GymPro: AI history read error', e); return []; }
    },

    saveAIHistory(arr) {
        // שמור עד 300 הודעות אחרונות — מניעת גדילה בלתי מוגבלת
        const limited = arr.length > 300 ? arr.slice(-300) : arr;
        // v19.7.6: סימון "ממתין לגיבוי" כבר ברגע השינוי — לא בתחילת השמירה לענן.
        // למסלול ה-AI טריגר דחיפה יחיד וצר (closeAICoach), ולכן שיחה שהמודל שלה
        // לא נסגר בכפתור (יציאה מהאפליקציה / רענון / iOS ששחרר את ה-PWA) נשארה
        // על המכשיר בלבד עד הגיבוי הידני הבא. הדגל הופך אותה לגלויה ולניתנת
        // לדחיפה חוזרת — ב-visibilitychange, בעלייה, ובחזרת הרשת.
        this._markCloudDirty('ai');
        try {
            this.setRaw(this.KEY_AI_HISTORY, JSON.stringify(limited));
        } catch(e) {
            console.error('GymPro: AI history write error', e);
            if (e.name === 'QuotaExceededError') {
                // ניסיון חירום: שמור 100 אחרונות בלבד
                try { this.setRaw(this.KEY_AI_HISTORY, JSON.stringify(arr.slice(-100))); }
                catch { /* כשל מוחלט — ממשיכים ללא שמירה */ }
            }
        }
    },

    appendAIMessage(msg) {
        const history = this.getAIHistory();
        history.push(msg);
        this.saveAIHistory(history);
    },

    clearAIHistory() {
        this.removeRaw(this.KEY_AI_HISTORY);
        localStorage.removeItem(this.KEY_AI_DISPLAY_CUTOFF);
        // איפוס חתום ולא מחיקה: מפתח חסר היה מקבל בחזרה את הזיכרון הישן מהענן
        this.setCoachMemoryByUser('');
    },

    // ── Coach Memory — תקציר מתגלגל של תובנות מהשיחה (זיכרון ארוך-טווח למאמן) ──
    // { text, coveredTs, updatedAt, editedAt }. coveredTs = זמן ההודעה האחרונה שעובדה; ברשומה מלפני v19.23.7
    // הוא חסר, ו-updatedAt משמש במקומו. editedAt = העריכה או האיפוס האחרונים של המשתמש.
    COACH_MEMORY_MAX: 2000,
    KEY_COACH_MEMORY_ERR: 'gympro_coach_memory_err',   // { at, msg } — אבחון של המכשיר הזה, לא מסונכרן לענן
    getCoachMemory() {
        try { return JSON.parse(localStorage.getItem(this.KEY_COACH_MEMORY)) || { text: '', updatedAt: 0 }; }
        catch(e) { return { text: '', updatedAt: 0 }; }
    },
    // הטקסט והסמן נכתבים יחד, ולכן אין מצב שהסמן זז והזיכרון לא. מחזיר false כשהכתיבה נדחתה.
    setCoachMemory(mem) {
        if (!this.saveData(this.KEY_COACH_MEMORY, mem, true)) return false;
        this._markCloudDirty('ai');   // רוכב על מסמך ה-ai_history — אותו דגל המתנה
        return true;
    },
    // עריכה או איפוס ידניים: כל מה שנאמר עד עכשיו נחשב מכוסה, כדי ששיחה ישנה לא תחזיר מה שנמחק
    setCoachMemoryByUser(text) {
        const now = Date.now();
        const ok = this.setCoachMemory({ text, coveredTs: now, updatedAt: now, editedAt: now });
        if (ok) this.setCoachMemoryError(null);
        return ok;
    },
    // newerCoachMemory — מי משני עותקים קובע (מכשיר מול ענן או קובץ). עריכה ידנית גוברת על עדכון אוטומטי
    // מאוחר ממנה שלא הכיר אותה; עדכון שכן הכיר נושא את אותו editedAt, ואז קובע updatedAt.
    newerCoachMemory(a, b) {
        if (!a || !b) return a || b || null;
        const d = (b.editedAt || 0) - (a.editedAt || 0) || (b.updatedAt || 0) - (a.updatedAt || 0);
        return d > 0 ? b : a;
    },
    getCoachMemoryError() {
        try { return JSON.parse(localStorage.getItem(this.KEY_COACH_MEMORY_ERR)); } catch (e) { return null; }
    },
    setCoachMemoryError(msg) {
        try {
            if (msg) localStorage.setItem(this.KEY_COACH_MEMORY_ERR, JSON.stringify({ at: Date.now(), msg: String(msg).slice(0, 200) }));
            else localStorage.removeItem(this.KEY_COACH_MEMORY_ERR);
        } catch (e) { console.warn('GymPro: coach memory error log', e); }
    },

    // _markCloudDirty — גשר מ-StorageManager ל-FirebaseManager. עטוף כי StorageManager
    // נטען קודם ורץ גם כשאין Firebase מוגדר כלל.
    _markCloudDirty(store) {
        try {
            if (typeof FirebaseManager !== 'undefined' && FirebaseManager.isConfigured()) {
                FirebaseManager._markSyncPending(store);
            }
        } catch (e) { /* לא קריטי */ }
    },

    // ── תיבת זיכרון וניסיון (v17.86) ─────────────────────────────────────
    // כללים קבועים שהוסכמו: המאמן מציע דרך <propose-memory>, המשתמש מאשר,
    // הכלל מוזרק ל-system prompt של כל קריאה עתידית. שורד מחיקת היסטוריה.
    // תקרות כדי לא לנפח את הפרומפט: 30 רשומות או 3,000 תווים סה"כ.
    MEMORY_BOX_MAX_ENTRIES: 30,
    MEMORY_BOX_MAX_CHARS:   3000,
    MEMORY_BOX_CATEGORIES:  ['biomechanics', 'nutrition', 'preference', 'protocol', 'other'],

    getMemoryBox() {
        const arr = this.getData(this.KEY_MEMORY_BOX);
        return Array.isArray(arr) ? arr : [];
    },

    saveMemoryBox(arr) {
        this.saveData(this.KEY_MEMORY_BOX, Array.isArray(arr) ? arr : []);
        // תיבת הזיכרון היא חלק מקובץ החיבורים — כל שינוי בה מפעיל בדיקת גיבוי
        // (טביעת האצבע השתנתה). שקט ואידמפוטנטי: אם הגשר כבוי או בדיבאונס — לא קורה כלום.
        try { this.maybeBackupConnections(); } catch (e) { /* גיבוי לא חוסם שמירה */ }
    },

    // ── זיהוי כפילויות (v18.6) ──────────────────────────────────────────
    // הבאג: המאמן מציע שוב כללים שכבר בתיבה (הוא stateless, ולא תמיד מזהה
    // שהכלל כבר מוזרק לו). הנרמול מסיר ניקוד, סימני פיסוק, מקפים ורווחים
    // כפולים כדי שגם ניסוח כמעט-זהה ייתפס.
    _normalizeMemoryText(s) {
        return String(s || '')
            .toLowerCase()
            // סדר חשוב: קודם פיסוק→רווח (כולל מקף עברי U+05BE), רק אחר כך מחיקת ניקוד —
            // אחרת טווח הניקוד בולע את המקף ומדביק מילים ("ו־Leg" → "וleg").
            .replace(/["'`׳״־.,;:!?()\[\]{}\-–—_/\\]/g, ' ')
            .replace(/[֑-ׇ]/g, '')                 // ניקוד/טעמים
            .replace(/\s+/g, ' ')
            .trim();
    },

    // _memorySimilarity — יחס Jaccard על מילים (0..1). תופס ניסוח מחדש של אותו כלל.
    _memorySimilarity(a, b) {
        const wa = new Set(this._normalizeMemoryText(a).split(' ').filter(w => w.length > 1));
        const wb = new Set(this._normalizeMemoryText(b).split(' ').filter(w => w.length > 1));
        if (!wa.size || !wb.size) return 0;
        let inter = 0;
        wa.forEach(w => { if (wb.has(w)) inter++; });
        return inter / (wa.size + wb.size - inter);
    },

    // findDuplicateMemoryEntry — מחזיר את הרשומה הקיימת שזהה/דומה מאוד, או null.
    // הסף 0.82 נבחר שמרנית: כלל מנוסח מחדש ייתפס, כלל חדש באותו נושא לא ייחסם.
    findDuplicateMemoryEntry(text, box) {
        const t = this._normalizeMemoryText(text);
        if (!t) return null;
        const list = Array.isArray(box) ? box : this.getMemoryBox();
        for (const e of list) {
            if (!e || !e.text) continue;
            const n = this._normalizeMemoryText(e.text);
            if (n === t) return e;
            // הכלה נחשבת כפילות רק כשהקצר מהווה רוב מהארוך — אחרת כלל קצר וחדש
            // שבמקרה מופיע כביטוי בתוך כלל ארוך ייחסם בטעות.
            const [short, long] = t.length <= n.length ? [t, n] : [n, t];
            if (long.includes(short) && short.length >= long.length * 0.6) return e;
            if (this._memorySimilarity(t, n) >= 0.82) return e;
        }
        return null;
    },

    // addMemoryBoxEntry — מחזיר { ok, reason?, entry?, existing? }.
    // reason: 'full' מעל תקרה | 'duplicate' כלל זהה כבר בתיבה.
    addMemoryBoxEntry(text, category, source) {
        const t = String(text || '').trim();
        if (!t) return { ok: false, reason: 'empty' };
        const cat = this.MEMORY_BOX_CATEGORIES.includes(category) ? category : 'other';
        const src = (source === 'ai_proposed' || source === 'user_added') ? source : 'user_added';
        const box = this.getMemoryBox();
        const dup = this.findDuplicateMemoryEntry(t, box);
        if (dup) return { ok: false, reason: 'duplicate', existing: dup };
        const totalChars = box.reduce((s, e) => s + (e.text ? e.text.length : 0), 0);
        if (box.length >= this.MEMORY_BOX_MAX_ENTRIES || totalChars + t.length > this.MEMORY_BOX_MAX_CHARS) {
            return { ok: false, reason: 'full' };
        }
        const entry = {
            id: 'mb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            timestamp: Date.now(),
            category: cat,
            text: t,
            source: src
        };
        box.push(entry);
        this.saveMemoryBox(box);
        return { ok: true, entry };
    },

    updateMemoryBoxEntry(id, patch) {
        const box = this.getMemoryBox();
        const i = box.findIndex(e => e && e.id === id);
        if (i < 0) return false;
        if (patch.text != null)     box[i].text = String(patch.text).trim();
        if (patch.category != null && this.MEMORY_BOX_CATEGORIES.includes(patch.category)) {
            box[i].category = patch.category;
        }
        box[i].updatedAt = Date.now();
        this.saveMemoryBox(box);
        return true;
    },

    removeMemoryBoxEntry(id) {
        const box = this.getMemoryBox().filter(e => e && e.id !== id);
        this.saveMemoryBox(box);
    },

    resetMemoryBox() {
        localStorage.removeItem(this.KEY_MEMORY_BOX);
        try { this.maybeBackupConnections(); } catch (e) {}
    },

    // נקודת חיתוך לתצוגת AI Coach — הודעות עם timestamp לפני הערך הזה לא יוצגו
    getAIDisplayCutoff() {
        const v = localStorage.getItem(this.KEY_AI_DISPLAY_CUTOFF);
        return v ? parseInt(v, 10) : 0;
    },

    setAIDisplayCutoff(ts) {
        localStorage.setItem(this.KEY_AI_DISPLAY_CUTOFF, String(ts));
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// FirebaseManager — ניהול Firestore (סנכרון ענן)
// ─────────────────────────────────────────────────────────────────────────────

// FBINIT-START — בלוק טהור, נבדק ב-test/native-shell.test.js (אל תסיר את הסמנים)
// _fbInitConfig — הקונפיג שנמסר ל-initializeApp. בנייטיב (WKWebView, scheme מותאם) authDomain
// מוסר: איתו Auth מאתחל בעלייה את מנגנון ה-redirect (iframe מ-authDomain + gapi), שלא נועד
// ל-origin שאינו http(s), והכניסה האנונימית ממתינה לו עד 15ש' — מעבר לתקרת 12ש' של _ensureReady.
// כניסה אנונימית ו-Firestore לא צריכים authDomain. הקונפיג השמור לא משתנה (העתק בלבד).
function _fbInitConfig(cfg, isNative) {
    const out = Object.assign({}, cfg || {});
    if (isNative) delete out.authDomain;
    return out;
}
// FBINIT-END

const FirebaseManager = {
    KEY_FIREBASE_CONFIG: 'gympro_firebase_config',
    KEY_SYNC_STATUS: 'gympro_cloud_sync',  // מעקב הצלחת/כשל סנכרון פר-מסלול (archive/config/raw/ai)
    ARCHIVE_CHUNK_SIZE: 20,                 // אימונים לכל מסמך — שומר כל chunk הרבה מתחת ל-1MB
    NUTRITION_RAW_CHUNK_SIZE: 1000,         // שורות per-meal לכל מסמך (~150KB) — מניעה מוחלטת של חריגת 1MB
    FOOD_LOG_CHUNK_DAYS: 90,                // ימי יומן-מזון לכל מסמך (v17.15) — הוצא מ-config שגדל ללא גבול
    DOC_SIZE_WARN: 800 * 1024,              // סף אזהרה מקדימה לפני מחסום ה-1MB/doc של Firestore
    WRITE_TIMEOUT_MS: 15000,                // תקרת המתנה לכתיבה לענן — עם persistence פעיל
    // כתיבה מלאה (מיגרציה / סנכרון ראשון / רענון שבועי) שולחת את הכל ולכן זכאית
    // לזמן ארוך יותר. כתיבה מצטברת רגילה נשארת קצרה — היא אמורה להיות זעירה.
    FULL_WRITE_TIMEOUT_MS: 45000,
    CHUNK_FULL_REFRESH_MS: 7 * 86400000,    // רענון מלא כפוי אחת לשבוע
    ARCHIVE_SCHEMA: 2,                      // 2 = chunk 0 הוא הישן ביותר (ראה saveArchiveToCloud)
                                            // הבטחה של set/commit לא נדחית באופליין אלא נשארת
                                            // תלויה לנצח; בלי התקרה הגיבוי "נתקע" בלי הצלחה ובלי כשל
    READ_TIMEOUT_MS: 8000,                  // תקרת המתנה לקריאת meta (נסבל להיכשל — ברירת מחדל 0)
    RESTORE_TIMEOUT_MS: 120000,             // תקרה לקריאת כל הגיבוי בשחזור — בלעדיה ניתוק השאיר "משחזר…" לנצח
    _db: null,
    _initialized: false,
    _authReady: null,  // Promise שמסתיים כשה-Anonymous Auth הושלם (null = צריך לנסות שוב)

    // בודק אם Firebase מוגדר (יש config ב-LocalStorage)
    isConfigured() {
        const cfg = this.getFirebaseConfig();
        return !!(cfg && cfg.apiKey && cfg.projectId);
    },

    // ── הגנת דריסה (Sync Guard) ───────────────────────────────────────────────
    // מונע שמכשיר שאין בו את מה שבענן (התקנה מחדש, שחזור שלא הושלם) ידרוס את הגיבוי.
    // העלאות חסומות עד ש-"זויין": שחזור מלא, גיבוי יזום, או עלייה של מכשיר עם דאטה כשבענן אין גיבוי.
    // הערך: '1' = פעיל · 'hold' = מושהה, בענן יש גיבוי שלא שוחזר במלואו · אין מפתח = טרם נקבע.
    KEY_SYNC_ARMED: 'gympro_sync_armed',
    SYNC_HELD_TEXT: 'הסנכרון לענן מושהה, כדי לא לדרוס גיבוי שעוד לא שוחזר למכשיר הזה. עד אז אימונים חדשים נשמרים במכשיר בלבד. ' +
        'לחידוש: הגדרות ← חיבורים ← שחזר, או גבה (מחליף את מה שבענן).',
    _isSyncArmed() { return localStorage.getItem(this.KEY_SYNC_ARMED) === '1'; },
    _isSyncHeld() { return localStorage.getItem(this.KEY_SYNC_ARMED) === 'hold'; },
    _armSync() { try { localStorage.setItem(this.KEY_SYNC_ARMED, '1'); } catch (e) {} },
    _holdSync() {
        try { localStorage.setItem(this.KEY_SYNC_ARMED, 'hold'); }
        catch (e) { localStorage.removeItem(this.KEY_SYNC_ARMED); }   // אין מקום — לפחות לא חמוש; הבדיקה בעלייה תשלים
    },

    // נקרא פעם אחת בעליית האפליקציה, ונוגע רק במכשיר שטרם נקבע מצבו ויש בו דאטה.
    // עד v19.23.2 הוא סומן מיד כמקור האמת: אחרי שחזור שנכשל, האימון הראשון החליף את כל הגיבוי.
    async armSyncOnBoot() {
        try {
            if (this._isSyncArmed() || this._isSyncHeld() || !this.isConfigured()) return;
            const has = (StorageManager.getArchive().length > 0) ||
                        (StorageManager.getBodyLog().length > 0) ||
                        (StorageManager.getFoodDb().length > 0) ||
                        (StorageManager.getNutritionDaily().length > 0);
            if (!has) return;
            const cloud = await this._cloudBackupInfo();
            if (this._isSyncArmed()) return;   // המשתמש גיבה או שחזר בזמן הבדיקה
            if (cloud) this._holdSync(); else this._armSync();
        } catch (e) { console.warn('GymPro: cloud backup check failed — ננסה בפתיחה הבאה', e); }
    },

    // _cloudBackupInfo — הגיבוי שכבר יושב בענן: { workouts, at }, או null אם אין. זורק את הסיבה אם אין תשובה.
    async _cloudBackupInfo() {
        const [meta, config] = await this._readCloud(() => Promise.all([this._readDoc('archive_meta'), this._readDoc('config')]), this.WRITE_TIMEOUT_MS);
        if (!meta && !config) return null;
        return { workouts: (meta && meta.total) || 0, at: Math.max((meta && meta.updatedAt) || 0, (config && config.updatedAt) || 0) };
    },

    getFirebaseConfig() {
        try { return JSON.parse(localStorage.getItem(this.KEY_FIREBASE_CONFIG)); }
        catch { return null; }
    },

    saveFirebaseConfig(cfg) {
        localStorage.setItem(this.KEY_FIREBASE_CONFIG, JSON.stringify(cfg));
        this._dropHold();
    },
    // חיבור חדש — ההשהיה הייתה מול הענן הקודם. הבדיקה בעלייה תקבע מחדש.
    _dropHold() { if (this._isSyncHeld()) localStorage.removeItem(this.KEY_SYNC_ARMED); },

    clearFirebaseConfig() {
        localStorage.removeItem(this.KEY_FIREBASE_CONFIG);
        this._dropHold();
        this._db = null;
        this._initialized = false;
        this._authReady = null;
    },

    // אתחול Firestore — נקרא lazily לפני כל פעולת ענן
    init() {
        if (this._initialized && this._db) return true;
        if (typeof firebase === 'undefined') {
            console.warn('GymPro: Firebase SDK not loaded');
            return false;
        }
        const cfg = this.getFirebaseConfig();
        if (!cfg || !cfg.apiKey || !cfg.projectId) return false;
        try {
            if (!firebase.apps.length) {
                firebase.initializeApp(_fbInitConfig(cfg, typeof GPNative !== 'undefined' && GPNative.isNative));
            }
            this._db = firebase.firestore();
            // persistence — מאפשר ל-onSnapshot/קריאות לעבוד גם offline ולסגור פערי-סנכרון (R12)
            try { this._db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) { /* כבר מאותחל / לא נתמך */ }
            this._initialized = true;
            // כניסה אנונימית — נדרשת לכללי Firestore (request.auth != null)
            this._startAuth();
            return true;
        } catch(e) {
            console.error('GymPro Firebase init error:', e);
            return false;
        }
    },

    // _startAuth — כניסה אנונימית. כשל מאפס את _authReady ל-null כדי שהפעולה הבאה
    // תנסה שוב. עד v19.7.2 הכשל נבלע ב-catch שרק כתב ל-console, _ensureReady החזיר
    // true, וכל הכתיבות בסשן יצאו ללא אימות ונדחו — עד רענון הדף.
    _authErr: '',      // סיבת כשל ההזדהות האחרון (קוד Firebase) — נכנס להודעת הכשל
    _startAuth() {
        try {
            this._authReady = firebase.auth().signInAnonymously()
                .then(() => { this._authErr = ''; return true; })
                .catch(e => {
                    console.error('GymPro: anonymous auth failed', e);
                    this._authErr = (e && (e.code || e.message)) || 'auth';
                    this._authReady = null;
                    return false;
                });
        } catch (e) {
            console.error('GymPro: auth start failed', e);
            this._authErr = (e && (e.code || e.message)) || 'auth-start';
            this._authReady = null;
        }
        return this._authReady;
    },

    // ממתין לסיום האתחול ול-Auth לפני פעולות Firestore.
    // מחזיר false על כשל auth — הקורא רושם כשל אמיתי במקום לכתוב בלי הרשאה.
    // _authFailText — הסיבה האמיתית במקום "הזדהות או רשת": בנייטיב, מפתח API מוגבל
    // לדומיין (auth/requests-from-referer-...) נראה אחרת זהה לנפילת רשת.
    _authFailText() {
        if (typeof firebase === 'undefined') return 'ה-SDK של Firebase לא נטען';
        return this._authErr ? ('הזדהות נכשלה: ' + this._authErr) : 'הזדהות או רשת';
    },

    async _ensureReady() {
        // טעינת ה-SDK on-demand אם עוד לא נטען (lazy load מ-index.html)
        if (typeof firebase === 'undefined' && typeof window.loadFirebaseSDK === 'function') {
            try { await window.loadFirebaseSDK(); } catch (e) { return false; }
        }
        if (!this.init()) return false;
        if (!this._authReady) this._startAuth();          // ניסיון חוזר אחרי כשל קודם
        if (!this._authReady) return false;
        let ok;
        try { ok = await this._withTimeout(this._authReady, 12000); }
        catch (e) { this._authReady = null; this._authErr = 'ההזדהות לא הסתיימה תוך 12ש\''; return false; }   // timeout — ניסיון נקי בפעם הבאה
        return ok !== false;
    },

    // ── Live Session (גשר שעון⇄טלפון) ──────────────────────────────────────────
    // doc יחיד gympro_data/live_session — מקור-אמת חי של האימון הנוכחי.
    // נושא נתוני אימון בלבד (לא UI/טיימר/ניווט). כל הפעולות עטופות ב-timeout (R13)
    // כדי שלא יחסמו את ה-UI (offline-first).

    _withTimeout(promise, ms) {
        return Promise.race([
            promise,
            new Promise((_, rej) => setTimeout(() => rej(new Error('LIVE_TIMEOUT')), ms || 6000))
        ]);
    },

    // הייצוג ב-Firestore (Two-lane union, v15.92): { active: bool, data: "<json>", wlog: "<json>" }.
    //   data — מסלול הטלפון (metadata + סטי-טלפון 'p_'); נכתב רק ע"י ה-PWA.
    //   wlog — מסלול השעון (סטי-שעון 'w_' + מצביע-תרגיל); נכתב רק ע"י ה-proxy.
    // האיחוד נעשה כאן בקריאה: log ממוזג לפי setId, currentExName מהמסלול עם ה-currentTs
    // החדש יותר, setIdx נגזר מהלוג המאוחד. _wlogRev חושף ל-WatchBridge שינוי במסלול-השעון.
    _normLiveName(n) { return String(n || '').replace(/\s*\(Main\)\s*$/i, '').trim(); },
    _mergeLiveLog(a, b) {
        const seen = new Set(), out = [];
        [a, b].forEach(arr => (Array.isArray(arr) ? arr : []).forEach(e => {
            if (e && e.setId && !seen.has(e.setId)) { seen.add(e.setId); out.push(e); }
        }));
        return out;
    },
    _unwrapLive(d) {
        if (!d) return null;
        let dataObj = {}, wlogObj = {};
        try { dataObj = d.data ? JSON.parse(d.data) : {}; } catch (e) { dataObj = {}; }
        try { wlogObj = d.wlog ? JSON.parse(d.wlog) : {}; } catch (e) { wlogObj = {}; }
        const out = Object.assign({}, dataObj);
        out.log = this._mergeLiveLog(dataObj.log, wlogObj.log);
        const dTs = dataObj.currentTs || 0, wTs = wlogObj.currentTs || 0;
        if (wTs > dTs && wlogObj.currentExName) out.currentExName = wlogObj.currentExName;
        const curN = this._normLiveName(out.currentExName);
        out.setIdx = out.log.filter(e => e && !e.skip && this._normLiveName(e.exName) === curN).length;
        out.rev = Math.max(dataObj.rev || 0, wlogObj.rev || 0);
        out._wlogRev = wlogObj.rev || 0;
        if (typeof d.active === 'boolean') out.active = d.active;   // active ברמה-עליונה קובע
        return out;
    },

    // publishLiveSession — כותב את מסלול-הטלפון בלבד (merge ברמת-שדה משאיר את wlog).
    // resetWlog=true (בתחילת סשן) מאפס את מסלול-השעון כדי שלא יישארו סטים מסשן קודם.
    async publishLiveSession(obj, resetWlog) {
        try {
            if (!await this._withTimeout(this._ensureReady(), 6000)) return false;
            obj.lastUpdated = Date.now();
            const payload = { active: !!obj.active, data: JSON.stringify(obj), lastUpdated: obj.lastUpdated };
            if (resetWlog) payload.wlog = '{}';
            await this._withTimeout(
                this._db.collection('gympro_data').doc('live_session').set(payload, { merge: true }), 6000);
            return true;
        } catch (e) { console.warn('GymPro live publish skipped:', e && e.message); return false; }
    },

    async getLiveSession() {
        try {
            if (!await this._withTimeout(this._ensureReady(), 6000)) return null;
            const doc = await this._withTimeout(
                this._db.collection('gympro_data').doc('live_session').get(), 6000);
            return doc.exists ? this._unwrapLive(doc.data()) : null;
        } catch (e) { console.warn('GymPro live get skipped:', e && e.message); return null; }
    },

    // listenLiveSession — onSnapshot; מחזיר פונקציית unsubscribe (או no-op בכשל).
    // ה-SDK נטען lazily: אם עוד לא נטען, ההאזנה מתחברת לאחר הטעינה ברקע. חוזה ה-unsubscribe
    // הסינכרוני נשמר — מחזירים wrapper שמבטל גם אם החיבור עוד לא הושלם.
    listenLiveSession(cb) {
        const self = this;
        let realUnsub = null, cancelled = false;
        const attach = () => {
            try {
                if (cancelled || !self.init()) return;
                realUnsub = self._db.collection('gympro_data').doc('live_session')
                    .onSnapshot(
                        doc => { try { cb(doc.exists ? self._unwrapLive(doc.data()) : null); } catch (e) { /* cb הגנתי */ } },
                        err => console.warn('GymPro live listen error:', err && err.message)
                    );
            } catch (e) { console.warn('GymPro live listen skipped:', e && e.message); }
        };
        if (typeof firebase === 'undefined' && typeof window.loadFirebaseSDK === 'function') {
            window.loadFirebaseSDK().then(attach).catch(() => {});
        } else {
            attach();
        }
        return () => { cancelled = true; if (realUnsub) realUnsub(); };
    },

    // clearLiveSession — מאפס את שני המסלולים (data+wlog) כדי שסטים מסשן קודם לא
    // ידלפו לסשן הבא דרך האיחוד-בקריאה.
    async clearLiveSession() {
        try {
            if (!await this._withTimeout(this._ensureReady(), 6000)) return false;
            await this._withTimeout(
                this._db.collection('gympro_data').doc('live_session')
                    .set({ active: false, data: '{}', wlog: '{}', lastUpdated: Date.now() }, { merge: true }), 6000);
            return true;
        } catch (e) { console.warn('GymPro live clear skipped:', e && e.message); return false; }
    },

    // ── Sync Status (#3, הורחב ב-v17.15) ───────────────────────────────────────
    // מעקב אחר הצלחת הסנכרון האחרון של כל ארבעת המסלולים (archive/config/raw/ai).
    // מפתחות: <store>Ok, <store>At, <store>OkAt, <store>FailAt, <store>PendingAt,
    //         <store>Err ('size'/'other'), <store>Warn (bytes), <store>WarnTop ([[שדה, בייטים]]).
    // הבאנר בעליית האפליקציה ושורת הסטטוס בהגדרות נשענים על זה — כשל לעולם לא שקט.
    //
    // v19.7.6 — PendingAt: "יש שינוי מקומי שטרם נדחף". עד כאן הסטטוס ידע רק **מתי
    // נדחף לאחרונה**, ומזה נגזרה התצוגה — ולכן מסלול בלי טריגר שוטף (MFP נדחף רק
    // בייבוא) קיבע את שורת "הכל מגובה עד" על גיבוי ידני ישן, גם כשכל השאר סונכרן
    // לפני דקה. שני מצבים הפוכים נראו זהים: "אין מה לדחוף" מול "יש ולא נדחף".
    // PendingAt מפריד ביניהם — הוא הסיגנל האמיתי לחשיפת דאטה.

    PENDING_STALE_MS: 60000,   // מעליו PendingAt פתוח = כתיבה שנקטעה, לא כתיבה בתעופה

    getSyncStatus() {
        try { return JSON.parse(localStorage.getItem(this.KEY_SYNC_STATUS)) || {}; }
        catch { return {}; }
    },

    _recordSync(store, ok, errType, errMsg) {
        try {
            const s = this.getSyncStatus();
            s[store + 'Ok'] = ok;
            s[store + 'At'] = Date.now();
            // ErrMsg — ההודעה הגולמית של ה-SDK. בלעדיה כל כשל נראה זהה במסך
            // ("שגיאה בשמירה לענן"), וכל אבחון דרש לשחזר את התקלה מול קונסול.
            if (ok || !errMsg) delete s[store + 'ErrMsg'];
            else s[store + 'ErrMsg'] = String(errMsg).slice(0, 200);
            // OkAt — הסנכרון המוצלח האחרון של המסלול (בניגוד ל-At שהוא הניסיון האחרון).
            // FailAt — מתי הכשל *התחיל*; לא נדרס בכשלים חוזרים, כדי שה-UI יגיד "מאז מתי".
            if (ok) { s[store + 'OkAt'] = Date.now(); delete s[store + 'FailAt']; delete s[store + 'PendingAt']; }
            else if (!s[store + 'FailAt']) s[store + 'FailAt'] = Date.now();
            if (ok || !errType) delete s[store + 'Err']; else s[store + 'Err'] = errType;
            localStorage.setItem(this.KEY_SYNC_STATUS, JSON.stringify(s));
        } catch { /* מקרה קצה — אחסון מלא; לא קריטי */ }
    },

    // _markSyncPending — "יש כאן דאטה שטרם הגיעה לענן". נפתח בתחילת כל שמירה
    // (ולמסלול ה-AI גם ברגע שינוי הדאטה — ראה saveAIHistory), ונסגר רק בהצלחה.
    // לא נדרס: הזמן שנשמר הוא של השינוי **הראשון** שעדיין ממתין, כדי שה-UI יגיד
    // "מאז מתי" ולא "מאז הפעם האחרונה שניסינו".
    _markSyncPending(store) {
        try {
            const s = this.getSyncStatus();
            if (s[store + 'PendingAt']) return;
            s[store + 'PendingAt'] = Date.now();
            localStorage.setItem(this.KEY_SYNC_STATUS, JSON.stringify(s));
        } catch { /* לא קריטי */ }
    },

    // pendingSyncInfo — תמונת מצב לתצוגה: מי נכשל, מי ממתין, ומתי ההמתנה התחילה.
    pendingSyncInfo() {
        const s = this.getSyncStatus();
        const keys = Object.keys(this._SYNC_FNS);
        const failed  = keys.filter(k => s[k + 'Ok'] === false);
        const waiting = keys.filter(k => s[k + 'Ok'] !== false && s[k + 'PendingAt'] > 0);
        const since   = waiting.map(k => s[k + 'PendingAt']);
        return { failed, waiting, since: since.length ? Math.min(...since) : null };
    },

    // אזהרת גודל מקדימה: נרשמת כשהמסמך מעל DOC_SIZE_WARN, נמחקת כשחוזר מתחת לסף.
    // top — פירוט המסמך (_docSizeBreakdown), כדי שהאזהרה תגיד *מה* לפנות ולא רק כמה.
    _recordSizeWarn(store, bytes, top) {
        try {
            const s = this.getSyncStatus();
            if (bytes) s[store + 'Warn'] = bytes; else delete s[store + 'Warn'];
            if (bytes && top && top.length) s[store + 'WarnTop'] = top; else delete s[store + 'WarnTop'];
            localStorage.setItem(this.KEY_SYNC_STATUS, JSON.stringify(s));
        } catch { /* לא קריטי */ }
    },

    // גודל משוער של מסמך בבייטים (אורך ה-JSON — קירוב טוב למגבלת Firestore)
    _estimateDocSize(obj) {
        try { return new Blob([JSON.stringify(obj)]).size; }
        catch { try { return JSON.stringify(obj).length; } catch { return 0; } }
    },

    // SYNCERR-START — בלוק טהור, נבדק ב-test/sync-err.test.js (אל תסיר את הסמנים)
    // זיהוי שגיאת "מסמך גדול מדי" של Firestore (invalid-argument על חריגת ~1MB)
    _isDocTooLarge(e) {
        const msg = String((e && e.message) || e || '');
        return ((e && e.code === 'invalid-argument') && /size|bytes|exceeds|larger|1048487/i.test(msg)) ||
               /maximum allowed size|1048487/i.test(msg);
    },

    // זיהוי דחייה של ה-SDK על **מבנה** לא נתמך (מערך-בתוך-מערך, undefined).
    // דחייה כזו נזרקת מקומית עוד לפני יציאה לרשת, ולכן דיווח "בדוק חיבור רשת"
    // עליה היה מטעה: המשתמש רואה בעיית חיבור בזמן שהמסמך כלל לא נשלח.
    _isInvalidData(e) {
        const msg = String((e && e.message) || e || '');
        return /nested array|invalid data|unsupported field value/i.test(msg);
    },

    // ‏timeout: הכתיבה לא אושרה תוך WRITE_TIMEOUT_MS. זה **אינו** כשל רשת ואינו
    // ביטול — עם persistence הכתיבה נשארת בתור של ה-SDK ונשלחת כשהחיבור לענן חוזר.
    // ב-iOS זה קורה בעיקר אחרי חזרה מהרקע (ערוץ ה-WebChannel מת בזמן ההקפאה) או
    // כשהאפליקציה הוקפאה באמצע כתיבה. עד v19.22.2 סווג כ-'other' והוצג כ"בדוק חיבור
    // רשת" — אזעקת שווא, כי הכתיבה הושלמה לבד דקות אחר כך.
    _isTimeout(e) {
        return String((e && e.message) || e || '') === 'LIVE_TIMEOUT';
    },

    // סיווג כשל כתיבה אחד לכל המסלולים — 'size' | 'data' | 'timeout' | 'other'
    _syncErrType(e) {
        return this._isDocTooLarge(e) ? 'size' : this._isInvalidData(e) ? 'data'
             : this._isTimeout(e) ? 'timeout' : 'other';
    },

    // טקסט הסיבה לפי סוג הכשל — מקור אחד לטוסט ולהגדרות
    _describeErr(err, msg) {
        if (err === 'size') return 'המסמך חורג ממגבלת Firestore (1MB)';
        if (err === 'data') return 'הענן דחה את מבנה הנתונים — עדכן את האפליקציה';
        if (err === 'auth') return 'החיבור לענן לא נפתח' + (msg ? ' · ' + msg : ' — בדוק רשת');
        if (err === 'timeout') return 'הענן לא אישר בזמן — הכתיבה ממתינה בתור ותושלם כשהחיבור לענן יתחדש' + (msg ? ' · ' + msg : '');
        // כשל 'other' הוא הדלי שאין לו שם. ההודעה הגולמית היא כל מה שמפריד
        // בין "בדוק רשת" גנרי לבין אבחון אמיתי, ולכן היא מוצגת כמות שהיא.
        return msg ? ('בדוק חיבור רשת · ' + msg) : 'בדוק חיבור רשת';
    },
    // SYNCERR-END

    // ── כתיבת chunks מצטברת (v19.11.2) ───────────────────────────────────────
    // CHUNKSYNC-START — בלוק טהור, נבדק ב-test/chunk-plan.test.js (אל תסיר את הסמנים)
    // עד כאן כל שמירה שלחה את **כל** ה-chunks מחדש, גם כשהשתנה chunk אחד. עם 110
    // אימונים ונתוני שעון זה ~0.87MB ב-batch אטומי אחד — כ-0.46Mbps רציף במשך 15
    // שניות, מעל מה ש-4G חלש נותן. מכאן נכתבים רק chunks שתוכנם באמת השתנה.
    //
    // _chunkHash — FNV-1a 32-bit בבסיס 36. לא קריפטוגרפי; משמש רק לזיהוי "השתנה".
    _chunkHash(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return h.toString(36);
    },

    // _chunkPlan — אילו chunks צריך לכתוב בפועל.
    //   prev     — מסמך ה-meta הקודם, או null אם אין/הקריאה נכשלה
    //   payloads — מחרוזת אחת לכל chunk, בסדר הכתיבה
    //   schema   — גרסת המבנה; אי-התאמה מכריחה כתיבה מלאה
    // **בכל מצב של ספק כותבים הכל.** דילוג על chunk נשען על כך שה-meta מתאר נכון
    // את מה שיושב בענן; meta חסר, סכמה ישנה, או אורך לא תואם — אינם ראיה לכך.
    // ‏fullAt מכריח רענון מלא תקופתי, כדי שסטייה שנוצרה מחוץ לאפליקציה לא תישאר לנצח.
    _chunkPlan(prev, payloads, schema) {
        const hashes = payloads.map(p => this._chunkHash(p));
        const prevHashes = (prev && Array.isArray(prev.hashes)) ? prev.hashes : null;
        const stale = !prev || (prev.schema || 1) !== schema || !prevHashes ||
                      prevHashes.length !== (prev.chunkCount || 0) ||
                      !(prev.fullAt > Date.now() - this.CHUNK_FULL_REFRESH_MS);
        if (stale) return { write: hashes.map((_, i) => i), hashes, full: true };
        const write = [];
        for (let i = 0; i < hashes.length; i++) {
            if (i >= prevHashes.length || prevHashes[i] !== hashes[i]) write.push(i);
        }
        return { write, hashes, full: false };
    },

    // סדר הארכיון מול סדר ה-chunks. הארכיון המקומי שמור **חדש-ראשון**
    // (saveToArchive עושה unshift); ב-schema 2 chunk 0 הוא **הישן ביותר**, כדי
    // שאימון חדש ייגע רק ב-chunk האחרון. שתי הפונקציות הן היפוך זו של זו —
    // הכיוון נבדק בבדיקת הלוך-חזור, כי טעות בו הופכת את כל הארכיון בשקט.
    _toChunkOrder(archive) { return archive.slice().reverse(); },
    _fromChunkOrder(items, schema) { return (schema || 1) >= 2 ? items.slice().reverse() : items; },
    // CHUNKSYNC-END

    // _failDetail — הודעת הכשל + **המספרים שמכריעים**: כמה נשלח וכמה זמן זה לקח.
    // בלעדיהם 'LIVE_TIMEOUT' אינו מבדיל בין רשת חלשה לבין מטען גדול מדי, ואי אפשר
    // לדעת אם 15 השניות היו קצרות מדי או שהחיבור פשוט מת.
    _failDetail(e, bytes, t0) {
        const parts = [(e && e.message) || 'שגיאה'];
        if (bytes > 0) parts.push((bytes / 1048576).toFixed(2) + 'MB');
        if (t0) parts.push(Math.round((Date.now() - t0) / 100) / 10 + 'ש׳');
        return parts.join(' · ');
    },

    // CLOUDENC-START — בלוק טהור, נבדק ב-test/cloud-encode.test.js (אל תסיר את הסמנים)
    // ── תאימות Firestore: hrSeries הוא מערך-בתוך-מערך ─────────────────────────
    // סדרת הדופק של השעון נשמרת כ-[[שניות, min, avg, max], ...]. Firestore אוסר
    // מערך בתוך מערך, ולכן מרגע שאימון ראשון נשא סדרה — מסמך הארכיון ומסמך
    // הקונפיג (שנושא את מאגר-הביניים watchWorkouts) נדחו שניהם ב-invalid-argument,
    // וכל גיבוי לענן נכשל. הפתרון זהה ל-nutrition_raw: הסדרה נוסעת כמחרוזת JSON
    // (hrSeriesJson) ומפוענחת בקריאה. הדאטה המקומית לא משתנה — רק ייצוג הענן.
    _encodeWatch(w) {
        if (!w || !Array.isArray(w.hrSeries)) return w;
        const out = Object.assign({}, w);
        out.hrSeriesJson = JSON.stringify(w.hrSeries);
        delete out.hrSeries;
        return out;
    },
    _decodeWatch(w) {
        if (!w || typeof w.hrSeriesJson !== 'string') return w;
        const out = Object.assign({}, w);
        try { out.hrSeries = JSON.parse(w.hrSeriesJson); } catch { /* סדרה פגומה — הרשומה נשארת בלעדיה */ }
        delete out.hrSeriesJson;
        return out;
    },
    // רשומות ארכיון: הסדרה יושבת ב-entry.watch. שכפול רדוד — הרשומה המקומית לא נוגעת.
    _encodeArchiveItems(items) {
        return (items || []).map(e => (e && e.watch && Array.isArray(e.watch.hrSeries))
            ? Object.assign({}, e, { watch: this._encodeWatch(e.watch) }) : e);
    },
    _decodeArchiveItems(items) {
        return (items || []).map(e => (e && e.watch && typeof e.watch.hrSeriesJson === 'string')
            ? Object.assign({}, e, { watch: this._decodeWatch(e.watch) }) : e);
    },
    // CLOUDENC-END

    // ── ניסיון חוזר אוטומטי (v19.7.3) ────────────────────────────────────────
    // עד כאן כשל סנכרון היה סופי: הדגל נשאר false עד שפעולת-משתמש אקראית הפעילה
    // שמירה מוצלחת — ובינתיים הדאטה ישבה רק במכשיר, לפעמים ימים. עכשיו כל מסלול
    // שנכשל נדחף שוב אוטומטית: בעליית האפליקציה, בחזרה לפרונט, ובחזרת הרשת.
    _SYNC_FNS: { archive: 'saveArchiveToCloud', config: 'saveConfigToCloud',
                 raw: 'saveNutritionRawToCloud', ai: 'saveAIHistoryToCloud' },
    _retryRunning: false,

    // מסלולים שצריכים דחיפה חוזרת. סטטוס הסנכרון עצמו הוא התור — אין מבנה נפרד.
    // שני מקרים: (1) הניסיון האחרון נכשל. (2) v19.7.6 — PendingAt פתוח מעל
    // PENDING_STALE_MS, כלומר כתיבה שהתחילה ולא הסתיימה (הדף נסגר/נהרג באמצע).
    // בלי (2) כתיבה קטועה לא הייתה נסגרת לעולם: Ok נשאר true מהצלחה קודמת, ולכן
    // שום ניסיון חוזר לא נגע בה — והדאטה נשארה על המכשיר בשקט מוחלט.
    pendingSyncStores() {
        const s = this.getSyncStatus();
        const now = Date.now();
        return Object.keys(this._SYNC_FNS).filter(k =>
            s[k + 'Ok'] === false ||
            (s[k + 'PendingAt'] > 0 && now - s[k + 'PendingAt'] > this.PENDING_STALE_MS));
    },

    // retryFailedSyncs — דחיפה חוזרת שקטה. מחזיר כמה מסלולים נותרו כושלים
    // (0 = הכל נסגר, ‎-1 = לא רץ). סדרתי בכוונה — לא מציפים רשת סלולרית חלשה.
    async retryFailedSyncs() {
        if (this._retryRunning) return -1;
        if (!this.isConfigured() || !this._isSyncArmed()) return -1;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return -1;
        const stores = this.pendingSyncStores();
        if (!stores.length) return 0;
        this._retryRunning = true;
        try {
            for (const st of stores) {
                // כשל גודל (מחסום 1MB) לא ייפתר בניסיון חוזר — דילוג, לא שריפת רשת
                if (this.getSyncStatus()[st + 'Err'] === 'size') continue;
                try { await this[this._SYNC_FNS[st]](); } catch (e) { /* הסטטוס כבר נרשם */ }
            }
        } finally { this._retryRunning = false; }
        return this.pendingSyncStores().length;
    },

    // תיאור הכשל האחרון של מסלול — להודעות UI מדויקות במקום "בדוק חיבור" גנרי
    // תיאור אזהרת גודל: איזה מסמך, כמה אחוז, ומה תופס בו מקום.
    // מחזיר null כשאין אזהרה. full=false — שורה קצרה לבאנר.
    SIZE_STORE_LABELS: { archive: 'ארכיון אימונים', config: 'נתונים ותזונה', raw: 'קובץ MFP', ai: 'שיחות AI' },
    SIZE_FIELD_LABELS: {
        workouts: 'תוכניות', exercises: 'מאגר תרגילים', meta: 'הגדרות תוכניות', analyticsPrefs: 'העדפות',
        nutrition: 'מצב תזונתי', nutritionLog: 'יומן תזונה', nutritionDaily: 'תזונה יומית', sleepDaily: 'שינה',
        vitalLock: 'נעילת מדדים', watchWorkouts: 'אימוני שעון', hrZones: 'אזורי דופק', nutritionNotes: 'הערות תזונה',
        targetHistory: 'היסטוריית יעדים', foodDb: 'מאגר מזון', bodyProfile: 'פרופיל גוף', bodylog: 'שקילות',
        coachPrompts: 'פרומפטים למאמן', memoryBox: 'קופסת זיכרון', exerciseTM: 'TM', exerciseTMAt: 'תאריכי TM',
        lastWeights: 'משקלים אחרונים', lastWeightsByMode: 'משקלים לפי יחידה', rmHistory: 'היסטוריית 1RM',
        hiddenThumbs: 'תמונות מוסתרות', photoIndex: 'אינדקס תמונות', photoTrend: 'מגמת תמונות',
        messages: 'הודעות', coachMemory: 'זיכרון מאמן'
    },
    describeSizeWarn(full) {
        const st = this.getSyncStatus() || {};
        const stores = Object.keys(this.SIZE_STORE_LABELS).filter(k => st[k + 'Warn']);
        if (!stores.length) return null;
        const store = stores.reduce((a, b) => (st[b + 'Warn'] > st[a + 'Warn'] ? b : a));
        const pct = Math.round(st[store + 'Warn'] / 1048576 * 100);
        const head = `מסמך "${this.SIZE_STORE_LABELS[store]}" ב-${pct}% ממגבלת Firestore`;
        if (!full) return head;
        const kb = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.round(b / 1024) + 'KB';
        const top = (st[store + 'WarnTop'] || []).map(([k, b]) => {
            const m = /^archive_(\d+)$/.exec(k);
            const name = m ? `חלק ${+m[1] + 1} של הארכיון` : (this.SIZE_FIELD_LABELS[k] || k);
            return `${name} ${kb(b)}`;
        });
        return head + (top.length ? ' · הכבדים: ' + top.join(' · ') : '');
    },

    describeSyncFailure(store) {
        const st = this.getSyncStatus();
        return this._describeErr(st[store + 'Err'], st[store + 'ErrMsg']);
    },

    // refreshNetwork — חידוש יזום של החיבור ל-Firestore אחרי חזרה מהרקע.
    // ‏SDK 9.23 מחזיק ערוץ WebChannel פתוח; iOS הורג אותו בזמן ההקפאה וה-SDK מגלה
    // זאת רק אחרי timeout + backoff, כך שכתיבה ראשונה אחרי החזרה "נתקעת" 15ש'+.
    // disable→enable פותח ערוץ חדש מיד. כתיבות ממתינות **אינן** נדחות — נשארות
    // בתור ויוצאות עם ה-enable. אין _db (Firebase לא אותחל) = אין מה לחדש.
    refreshNetwork() {
        if (!this._initialized || !this._db) return Promise.resolve(false);
        try {
            return this._db.disableNetwork()
                .then(() => this._db.enableNetwork())
                .then(() => true)
                .catch(e => { console.warn('GymPro: firestore network refresh failed', e); return this._db.enableNetwork().then(() => false, () => false); });
        } catch (e) { return Promise.resolve(false); }
    },

    // ── Archive ──────────────────────────────────────────────────────────────
    // הארכיון מפוצל למספר מסמכים (chunks) בקולקציה gympro_data כדי לעקוף את מחסום
    // 1MB-למסמך של Firestore. מבנה: archive_meta + archive_0, archive_1, ...
    // הכתיבה אטומית (batch). מסמך הארכיון הישן (archive) ממוגרר אוטומטית ונמחק.

    // _awaitQueued — ה-meta שנקרא עשוי להיות כתיבה שלנו שעוד בתור: אחרי timeout היא לא מתבטלת,
    // ו-get מחזיר אותה כאילו היא בענן. "אין שינוי" מולה אינו גיבוי — ממתינים לאישור השרת, ובלעדיו
    // זה timeout ככל כתיבה. עד v19.23.2 הניסיון השני דיווח "גובה" בלי שדבר הגיע לענן.
    async _awaitQueued(metaDoc) {
        if (!metaDoc || !metaDoc.metadata || !metaDoc.metadata.hasPendingWrites) return;
        await this._withTimeout(this._db.waitForPendingWrites(), this.WRITE_TIMEOUT_MS);
    },

    async saveArchiveToCloud() {
        if (!this._isSyncArmed()) { console.warn('GymPro: sync not armed — דילוג על העלאת ארכיון (הגנת ענן)'); return false; }
        this._markSyncPending('archive');   // הדגל נסגר רק בהצלחה — ראה _recordSync
        if (!await this._ensureReady()) { this._recordSync('archive', false, 'auth', this._authFailText()); return false; }
        const _t0 = Date.now(); let _bytes = 0;
        try {
            const archive = StorageManager.getArchive();
            const col = this._db.collection('gympro_data');
            const size = this.ARCHIVE_CHUNK_SIZE;
            const chunkCount = Math.max(1, Math.ceil(archive.length / size));
            const now = Date.now();

            // schema 2: **chunk 0 הוא הישן ביותר.** הארכיון המקומי שמור חדש-ראשון
            // (saveToArchive עושה unshift), ולכן בסדר הישן — שבו chunk 0 החזיק את
            // החדשים — אימון חדש הזיז כל פריט בין ה-chunks וכולם נכתבו מחדש.
            // בסדר הזה אימון חדש נוגע רק ב-chunk האחרון. זהה ל-_saveFoodLogChunks.
            const ordered = this._toChunkOrder(archive);
            const chunks = [];
            for (let i = 0; i < chunkCount; i++) {
                const items = this._encodeArchiveItems(ordered.slice(i * size, (i + 1) * size));
                chunks.push({ items, json: JSON.stringify(items) });
            }

            let prevMeta = null, metaDoc = null;
            try {
                metaDoc = await this._withTimeout(col.doc('archive_meta').get(), this.READ_TIMEOUT_MS);
                if (metaDoc.exists) prevMeta = metaDoc.data();
            } catch { /* קריאת meta נכשלה — _chunkPlan יכתוב הכל, וזו ברירת המחדל הבטוחה */ }
            const prevCount = (prevMeta && prevMeta.chunkCount) || 0;
            const plan = this._chunkPlan(prevMeta, chunks.map(c => c.json), this.ARCHIVE_SCHEMA);

            // אזהרת גודל — על כל ה-chunks (גם אלה שלא נכתבים עכשיו): הם המסמכים שבענן.
            // נמדד לפני היציאה המוקדמת, כדי שאזהרה כוזבת ישנה (סכום ה-batch) תתנקה.
            const _aw = _archiveWarnBytes(chunks.map(c => c.json), chunks.map((c, i) => i));
            this._recordSizeWarn('archive', _aw.bytes > this.DOC_SIZE_WARN ? _aw.bytes : null,
                [['archive_' + _aw.idx, _aw.bytes]]);

            // שום שינוי בפועל — לא שולחים דבר. שמירה חוזרת של אותו ארכיון (למשל
            // סבב ניסיון חוזר) עלתה עד כה במלוא המטען, ועכשיו היא חינם.
            if (!plan.write.length && chunkCount === prevCount &&
                prevMeta && prevMeta.total === archive.length) {
                await this._awaitQueued(metaDoc);
                this._recordSync('archive', true);
                return true;
            }

            const batch = this._db.batch();
            plan.write.forEach(i => {
                _bytes += chunks[i].json.length;
                batch.set(col.doc(`archive_${i}`), { items: chunks[i].items, updatedAt: now });
            });
            // מחיקת chunks מיותרים (הארכיון התכווץ מאז הסנכרון הקודם)
            for (let i = chunkCount; i < prevCount; i++) {
                batch.delete(col.doc(`archive_${i}`));
            }
            batch.set(col.doc('archive_meta'), {
                chunkCount, total: archive.length, schema: this.ARCHIVE_SCHEMA,
                hashes: plan.hashes,
                fullAt: plan.full ? now : (prevMeta && prevMeta.fullAt) || now,
                updatedAt: now
            });
            // מסמך הארכיון הישן (מבנה single-doc) — נמחק רק בכתיבה מלאה; אין טעם
            // לשלוח מחיקה של מסמך שכבר אינו קיים בכל שמירה ושמירה.
            if (plan.full) batch.delete(col.doc('archive'));


            await this._withTimeout(batch.commit(),
                plan.full ? this.FULL_WRITE_TIMEOUT_MS : this.WRITE_TIMEOUT_MS);
            this._recordSync('archive', true);
            return true;
        } catch(e) {
            console.error('GymPro saveArchive error:', e);
            this._recordSync('archive', false, this._syncErrType(e), this._failDetail(e, _bytes, _t0));
            return false;
        }
    },

    // ── Nutrition Raw (קובץ MFP גולמי) ────────────────────────────────────────
    // מפוצל ל-chunks (nutrition_raw_meta + nutrition_raw_0/1/...) — מניעה מוחלטת
    // של חריגת 1MB-למסמך, בדיוק כמו הארכיון. ה-header/dateIdx נשמרים ב-meta.
    async saveNutritionRawToCloud() {
        if (!this._isSyncArmed()) { console.warn('GymPro: sync not armed — דילוג על העלאת raw (הגנת ענן)'); return false; }
        this._markSyncPending('raw');   // הדגל נסגר רק בהצלחה — ראה _recordSync
        if (!await this._ensureReady()) { this._recordSync('raw', false, 'auth', this._authFailText()); return false; }
        const _t0 = Date.now(); let _bytes = 0;
        try {
            const raw = StorageManager.getNutritionRaw();           // { header, rows, dateIdx } | null
            const rows = (raw && Array.isArray(raw.rows)) ? raw.rows : [];
            const col = this._db.collection('gympro_data');
            const size = this.NUTRITION_RAW_CHUNK_SIZE;
            const chunkCount = rows.length ? Math.ceil(rows.length / size) : 0;
            const now = Date.now();

            // Firestore אוסר מערך-בתוך-מערך; שורות ה-chunk נשמרות כמחרוזת JSON אחת
            const payloads = [];
            for (let i = 0; i < chunkCount; i++) payloads.push(JSON.stringify(rows.slice(i * size, (i + 1) * size)));

            let prevMeta = null;
            try {
                const metaDoc = await this._withTimeout(col.doc('nutrition_raw_meta').get(), this.READ_TIMEOUT_MS);
                if (metaDoc.exists) prevMeta = metaDoc.data();
            } catch { /* פעם ראשונה — _chunkPlan יכתוב הכל */ }
            const prevCount = (prevMeta && prevMeta.chunkCount) || 0;
            const plan = this._chunkPlan(prevMeta, payloads, 1);

            const batch = this._db.batch();
            plan.write.forEach(i => {
                _bytes += payloads[i].length;
                batch.set(col.doc(`nutrition_raw_${i}`), { rowsJson: payloads[i], updatedAt: now });
            });
            // מחיקת chunks מיותרים (הקובץ התכווץ מאז הסנכרון הקודם)
            for (let i = chunkCount; i < prevCount; i++) {
                batch.delete(col.doc(`nutrition_raw_${i}`));
            }
            batch.set(col.doc('nutrition_raw_meta'), {
                chunkCount,
                header:  raw ? raw.header : null,
                dateIdx: raw && raw.dateIdx != null ? raw.dateIdx : 0,
                total:   rows.length,
                hashes:  plan.hashes,
                fullAt:  plan.full ? now : (prevMeta && prevMeta.fullAt) || now,
                updatedAt: now
            });
            await this._withTimeout(batch.commit(),
                plan.full ? this.FULL_WRITE_TIMEOUT_MS : this.WRITE_TIMEOUT_MS);
            this._recordSync('raw', true);
            return true;
        } catch(e) {
            console.error('GymPro saveNutritionRaw error:', e);
            this._recordSync('raw', false, this._syncErrType(e), this._failDetail(e, _bytes, _t0));
            return false;
        }
    },

    // ── Config ───────────────────────────────────────────────────────────────

    async saveConfigToCloud() {
        if (!this._isSyncArmed()) { console.warn('GymPro: sync not armed — דילוג על העלאת קונפיג (הגנת ענן)'); return false; }
        // התוכניות/התרגילים לא נטענו באמת בעלייה (ראה initDB) — העלאה הייתה דורסת
        // בענן (set מלא) את העותק הטוב בברירות המחדל. דילוג מכוון, לא כשל.
        // מחזיר 'skipped' (truthy): הקוראים האוטומטיים לא מציגים "כשל", והקוראים הידניים
        // בודקים את dbSuspectReason() מראש ומציגים את הסיבה האמיתית.
        if (StorageManager._dbSuspect) { console.warn('GymPro: config not loaded (' + StorageManager._dbSuspect.keys.join(',') + ') — דילוג על העלאת קונפיג (הגנת ענן)'); return 'skipped'; }
        this._markSyncPending('config');   // הדגל נסגר רק בהצלחה — ראה _recordSync
        if (!await this._ensureReady()) { this._recordSync('config', false, 'auth', this._authFailText()); return false; }
        const _t0 = Date.now(); let _bytes = 0;
        try {
            const configData = {
                workouts:       StorageManager.getData(StorageManager.KEY_DB_WORKOUTS),
                exercises:      StorageManager.getData(StorageManager.KEY_DB_EXERCISES),
                meta:           StorageManager.getData(StorageManager.KEY_META),
                analyticsPrefs: StorageManager.getAnalyticsPrefs(),
                nutrition:      StorageManager.getNutritionalState(),
                nutritionLog:   StorageManager.getNutritionLog(),
                nutritionDaily: StorageManager.getNutritionDaily(),
                sleepDaily:     StorageManager.getSleepDaily(),
                vitalLock:      StorageManager.getVitalLock(),
                watchWorkouts:  StorageManager.getWatchWorkouts().map(w => this._encodeWatch(w)),
                hrZones:        StorageManager.getHrZones(),
                nutritionNotes: StorageManager.getNutritionNotes(),
                targetHistory:  StorageManager.getTargetHistory(),
                // v17.15: foodLog הוצא מכאן — גדל ללא גבול (רשומה ליום) והיה מוביל את
                // המסמך אל מחסום ה-1MB. מסונכרן ב-chunks נפרדים (_saveFoodLogChunks).
                foodDb:         StorageManager.getFoodDb(),
                bodyProfile:    StorageManager.getBodyProfile(),
                bodylog:        StorageManager.getBodyLog(),
                coachPrompts:   StorageManager.getData(StorageManager.KEY_COACH_PROMPTS) || {},
                memoryBox:      StorageManager.getMemoryBox(),
                // v17.12: TM/משקלים אחרונים/היסטוריית 1RM/תמונות מוסתרות — בלעדיהם שחזור
                // מכשיר מהענן איבד בשקט את ה-TM, ה-prefill והעדפות בוחר התמונות
                exerciseTM:     StorageManager.getData(StorageManager.KEY_EXERCISE_TM) || {},
                exerciseTMAt:   StorageManager.getData(StorageManager.KEY_EXERCISE_TM_AT) || {},
                lastWeights:    StorageManager.getData(StorageManager.KEY_WEIGHTS) || {},
                lastWeightsByMode: StorageManager.getData(StorageManager.KEY_WEIGHTS_MODE) || {},
                rmHistory:      StorageManager.getData(StorageManager.KEY_RM) || {},
                hiddenThumbs:   StorageManager.getData('gympro_hidden_thumbs') || [],
                // v17.24: תמונות התקדמות — אינדקס קל + זיכרון מגמת AI בלבד.
                // ה-bytes של התמונות לעולם לא כאן (Drive/IndexedDB בלבד — מחסום 1MB).
                photoIndex:     StorageManager.getPhotoIndex(),
                photoTrend:     StorageManager.getPhotoTrend() || {},
                updatedAt:      Date.now()
            };
            // אזהרה מקדימה על התקרבות למגבלת 1MB — כדי לדעת חודשים מראש, לא בדיעבד
            const bytes = this._estimateDocSize(configData);
            _bytes = bytes;
            this._recordSizeWarn('config', bytes > this.DOC_SIZE_WARN ? bytes : null,
                bytes > this.DOC_SIZE_WARN ? _docSizeBreakdown(configData, 5) : null);
            await this._withTimeout(
                this._db.collection('gympro_data').doc('config').set(configData), this.WRITE_TIMEOUT_MS);
            await this._saveFoodLogChunks();
            this._recordSync('config', true);
            return true;
        } catch(e) {
            console.error('GymPro saveConfig error:', e);
            this._recordSync('config', false, this._syncErrType(e), this._failDetail(e, _bytes, _t0));
            return false;
        }
    },

    // ── Food Log (יומן מזון מובנה) ────────────────────────────────────────────
    // v17.15: מפוצל ל-chunks של 90 ימים (food_log_meta + food_log_0/1/...) —
    // בדיוק כמו הארכיון ו-nutrition_raw. chunk 0 = הימים הישנים ביותר, כך שימים
    // חדשים משנים רק את ה-chunk האחרון. נכתב מתוך saveConfigToCloud; מניח _db מוכן.
    async _saveFoodLogChunks() {
        const log = StorageManager.getFoodLog() || {};
        const dates = Object.keys(log).sort();
        const col = this._db.collection('gympro_data');
        const size = this.FOOD_LOG_CHUNK_DAYS;
        const chunkCount = dates.length ? Math.ceil(dates.length / size) : 0;
        const now = Date.now();

        // כמו nutrition_raw: JSON אחד למסמך — עוקף את איסור מערך-בתוך-מערך של Firestore
        const payloads = [];
        for (let i = 0; i < chunkCount; i++) {
            const days = {};
            dates.slice(i * size, (i + 1) * size).forEach(d => { days[d] = log[d]; });
            payloads.push(JSON.stringify(days));
        }

        let prevMeta = null, metaDoc = null;
        try {
            metaDoc = await this._withTimeout(col.doc('food_log_meta').get(), this.READ_TIMEOUT_MS);
            if (metaDoc.exists) prevMeta = metaDoc.data();
        } catch { /* פעם ראשונה — _chunkPlan יכתוב הכל */ }
        const prevCount = (prevMeta && prevMeta.chunkCount) || 0;
        const plan = this._chunkPlan(prevMeta, payloads, 1);

        // אין שינוי ואין מה למחוק — הימנעות מ-commit ריק בתוך שמירת הקונפיג
        if (!plan.write.length && chunkCount === prevCount && prevMeta) { await this._awaitQueued(metaDoc); return; }

        const batch = this._db.batch();
        plan.write.forEach(i => batch.set(col.doc(`food_log_${i}`), { daysJson: payloads[i], updatedAt: now }));
        // מחיקת chunks מיותרים (היומן התכווץ מאז הסנכרון הקודם)
        for (let i = chunkCount; i < prevCount; i++) batch.delete(col.doc(`food_log_${i}`));
        batch.set(col.doc('food_log_meta'), {
            chunkCount, total: dates.length, hashes: plan.hashes,
            fullAt: plan.full ? now : (prevMeta && prevMeta.fullAt) || now, updatedAt: now
        });
        await this._withTimeout(batch.commit(),
            plan.full ? this.FULL_WRITE_TIMEOUT_MS : this.WRITE_TIMEOUT_MS);
    },

    // _applyConfigData — כותב את שדות מסמך ה-config ל-localStorage. לא דורס מפתח שחסר בענן.
    _applyConfigData(data) {
        if (!data) return;
        if (data.workouts)       StorageManager.saveData(StorageManager.KEY_DB_WORKOUTS, data.workouts);
        if (data.exercises)      StorageManager.saveData(StorageManager.KEY_DB_EXERCISES, data.exercises);
        if (data.meta)           StorageManager.saveData(StorageManager.KEY_META, data.meta);
        if (data.analyticsPrefs) StorageManager.saveAnalyticsPrefs(data.analyticsPrefs);
        if (data.nutrition)      StorageManager.saveData(StorageManager.KEY_NUTRITION, data.nutrition);
        if (data.nutritionLog)   StorageManager.saveData(StorageManager.KEY_NUTRITION_LOG, data.nutritionLog);
        if (data.nutritionDaily) StorageManager.saveData(StorageManager.KEY_NUTRITION_DAILY, data.nutritionDaily);
        if (data.sleepDaily)     StorageManager.saveData(StorageManager.KEY_SLEEP_DAILY, data.sleepDaily);
        if (Array.isArray(data.vitalLock)) StorageManager.saveVitalLock(data.vitalLock);
        if (Array.isArray(data.watchWorkouts)) StorageManager.saveWatchWorkouts(data.watchWorkouts.map(w => FirebaseManager._decodeWatch(w)));
        if (data.hrZones)        StorageManager.saveHrZones(data.hrZones);
        if (data.nutritionNotes) StorageManager.saveData(StorageManager.KEY_NUTRITION_NOTES, data.nutritionNotes);
        if (data.targetHistory)  StorageManager.saveData(StorageManager.KEY_TARGET_HISTORY, data.targetHistory);
        if (data.foodLog)        StorageManager.saveData(StorageManager.KEY_FOOD_LOG, data.foodLog);
        if (data.foodDb)         StorageManager.saveData(StorageManager.KEY_FOOD_DB, data.foodDb);
        if (data.bodyProfile)    StorageManager.saveData(StorageManager.KEY_BODY_PROFILE, data.bodyProfile);
        if (data.bodylog)        StorageManager.saveData(StorageManager.KEY_BODYLOG, data.bodylog);
        if (data.coachPrompts)   StorageManager.saveData(StorageManager.KEY_COACH_PROMPTS, data.coachPrompts);
        if (Array.isArray(data.memoryBox)) StorageManager.saveMemoryBox(data.memoryBox);
        if (data.exerciseTM)     StorageManager.saveData(StorageManager.KEY_EXERCISE_TM, data.exerciseTM);
        if (data.exerciseTMAt)   StorageManager.saveData(StorageManager.KEY_EXERCISE_TM_AT, data.exerciseTMAt);
        if (data.lastWeights)    StorageManager.saveData(StorageManager.KEY_WEIGHTS, data.lastWeights);
        if (data.lastWeightsByMode) StorageManager.saveData(StorageManager.KEY_WEIGHTS_MODE, data.lastWeightsByMode);
        if (data.rmHistory)      StorageManager.saveData(StorageManager.KEY_RM, data.rmHistory);
        if (data.hiddenThumbs)   StorageManager.saveData('gympro_hidden_thumbs', data.hiddenThumbs);
        if (data.photoIndex)     StorageManager.savePhotoIndex(data.photoIndex);
        if (data.photoTrend && Object.keys(data.photoTrend).length) StorageManager.savePhotoTrend(data.photoTrend);
        // הענן עלול לשאת עותק של הדאטה הפגומה שנוצרה לפני v19.7.4 — מרפאים אחרי הכתיבה
        StorageManager.sanitizeDayKeyedData();
    },


    // ── AI History ───────────────────────────────────────────────────────────

    async saveAIHistoryToCloud() {
        if (!this._isSyncArmed()) { console.warn('GymPro: sync not armed — דילוג על העלאת AI (הגנת ענן)'); return false; }
        this._markSyncPending('ai');   // הדגל נסגר רק בהצלחה — ראה _recordSync
        if (!await this._ensureReady()) { this._recordSync('ai', false, 'auth', this._authFailText()); return false; }
        const _t0 = Date.now(); let _bytes = 0;
        try {
            const payload = {
                messages: StorageManager.getAIHistory(),
                updatedAt: Date.now()
            };
            // 300 הודעות ארוכות + זיכרון מאמן יכולים להתקרב ל-1MB — אזהרה מקדימה
            const bytes = this._estimateDocSize(payload);
            _bytes = bytes;
            this._recordSizeWarn('ai', bytes > this.DOC_SIZE_WARN ? bytes : null,
                bytes > this.DOC_SIZE_WARN ? _docSizeBreakdown(payload, 5) : null);
            await this._withTimeout(
                this._db.collection('gympro_data').doc('ai_history').set(payload, { merge: true }), this.WRITE_TIMEOUT_MS);
            const pushed = await this._syncCoachMemory();
            this._recordSync('ai', true);
            // הזיכרון התעדכן בזמן הדחיפה — הגרסה החדשה עוד לא בענן
            if (StorageManager.getCoachMemory().updatedAt !== pushed) this._markSyncPending('ai');
            return true;
        } catch(e) {
            console.error('GymPro saveAIHistory error:', e);
            this._recordSync('ai', false, this._syncErrType(e), this._failDetail(e, _bytes, _t0));
            return false;
        }
    },

    // _syncCoachMemory — הזיכרון נכתב לענן בנפרד מההודעות ורק אם הוא החדש מבין השניים. עד v19.23.6 כל דחיפה
    // החליפה את המסמך כולו, ומכשיר שלא נפתח חודשים היה מחזיר לענן זיכרון ישן. ענן חדש יותר נשמר במכשיר.
    // טרנזקציה: הקריאה מהשרת, ואין כתיבה עיוורת בלי רשת. מחזיר את updatedAt של הגרסה שבענן.
    async _syncCoachMemory() {
        const SM = StorageManager, mine = SM.getCoachMemory();
        if (!mine.updatedAt) return mine.updatedAt;   // למכשיר הזה אין עדיין זיכרון — אין מה לדחוף
        const ref = this._db.collection('gympro_data').doc('ai_history');
        const cloud = await this._withTimeout(this._db.runTransaction(async tx => {
            const doc = await tx.get(ref);
            const theirs = (doc.exists && (doc.data() || {}).coachMemory) || null;
            if (SM.newerCoachMemory(mine, theirs) !== mine) return theirs;
            tx.set(ref, { coachMemory: mine }, { merge: true });
            return mine;
        }), this.WRITE_TIMEOUT_MS);
        const local = SM.getCoachMemory();   // אולי השתנה בזמן ההמתנה
        if (cloud !== mine && SM.newerCoachMemory(local, cloud) === cloud) SM.setCoachMemory(cloud);
        return cloud.updatedAt;
    },

    // ── שחזור מהענן ───────────────────────────────────────────────────────────
    // קודם קוראים את כל הגיבוי, ורק אחר כך כותבים למכשיר — כך שכשל קריאה באמת לא משנה כלום.
    // עד v19.23.2 הם היו שזורים: ניתוק באמצע החליף את הארכיון והודיע "הנתונים לא השתנו", וקריאה
    // שנכשלה ביומן המזון נבלעה ודווחה כהצלחה.

    // _readCloud — מריץ קריאה עם תקרת זמן. כשל נזרק כטקסט שאפשר להציג כמו שהוא.
    async _readCloud(read, ms) {
        if (!await this._ensureReady()) throw new Error(this._describeErr('auth', this._authFailText()));
        try { return await this._withTimeout(read(), ms); }
        catch (e) {
            console.error('GymPro: cloud read error', e);
            throw new Error(this._isTimeout(e) ? 'הענן לא ענה בזמן'
                : (e && e.code === 'unavailable') ? 'אין חיבור לענן' : (e && (e.code || e.message)) || 'שגיאה לא ידועה');
        }
    },
    // מהשרת בלבד: העותק המקומי של Firestore עלול להיות ישן, חלקי, או כתיבה שלא הגיעה
    async _readDoc(id) {
        const doc = await this._db.collection('gympro_data').doc(id).get({ source: 'server' });
        return doc.exists ? (doc.data() || {}) : null;
    },
    // _readParts — מאגר מפוצל: null אם אינו בענן, אחרת { data, got, total, partial }. חלק חסר או פגום
    // מתגלה מול meta.total (meta ישן בלי total — מול מספר המסמכים). collect מחזיר [data, כמה פריטים].
    async _readParts(name, collect) {
        const meta = await this._readDoc(name + '_meta');
        if (!meta || !meta.chunkCount) return null;
        const docs = await Promise.all(Array.from({ length: meta.chunkCount }, (_, i) => this._readDoc(`${name}_${i}`)));
        const [data, got] = collect(docs.filter(Boolean), meta);
        const total = typeof meta.total === 'number' ? meta.total : null;
        return { data, got, total, partial: total !== null ? got < total : docs.some(d => !d) };
    },
    async _readBackup() {
        const parse = json => { try { return JSON.parse(json); } catch (e) { return null; } };   // פגום = חסר
        const [parts, foodLog, raw, config, ai] = await Promise.all([
            this._readParts('archive', (docs, meta) => {
                const items = [].concat(...docs.map(d => d.items || []));
                return [this._decodeArchiveItems(this._fromChunkOrder(items, meta.schema)), items.length];
            }),
            this._readParts('food_log', docs => {
                const log = Object.assign({}, ...docs.map(d => parse(d.daysJson)));
                return [log, Object.keys(log).length];
            }),
            this._readParts('nutrition_raw', (docs, meta) => {
                const rows = [].concat(...docs.map(d => (d.rowsJson ? parse(d.rowsJson) : d.rows) || []));
                return [{ header: meta.header || rows[0] || [], rows, dateIdx: meta.dateIdx != null ? meta.dateIdx : 0 }, rows.length];
            }),
            this._readDoc('config'),
            this._readDoc('ai_history')
        ]);
        let archive = parts;
        if (!archive) {   // מבנה ישן: מסמך archive יחיד, לפני הפיצול
            const old = await this._readDoc('archive');
            if (old && old.items) archive = { data: this._decodeArchiveItems(old.items), got: old.items.length, total: null, partial: false };
        }
        return { archive, foodLog, raw, config, ai: ai && ai.messages ? ai : null };
    },

    // _writeBackup — כותב למכשיר את מה שנקרא, ומחזיר מה באמת קרה. מה שאינו בענן אינו נדרס;
    // ומאגר שבענן חסר ממנו חלק — מתמזג עם מה שבמכשיר, כדי ששחזור לא ימחק אימונים או ימים.
    _writeBackup({ archive, foodLog, raw, config, ai }) {
        const SM = StorageManager, steps = [];
        const localMemory = SM.getCoachMemory();
        const keepMemory = !!localMemory.updatedAt && !!ai && SM.newerCoachMemory(localMemory, ai.coachMemory) === localMemory;
        if (archive && archive.got) steps.push([SM.KEY_ARCHIVE, () => {
            const have = new Set(archive.data.map(e => e.timestamp));
            const local = archive.partial ? SM.getArchive().filter(e => !have.has(e.timestamp)) : [];
            SM.saveData(SM.KEY_ARCHIVE, local.length ? archive.data.concat(local).sort((a, b) => b.timestamp - a.timestamp) : archive.data);
        }]);
        if (config) steps.push(['config', () => this._applyConfigData(config)]);
        if (foodLog) steps.push([SM.KEY_FOOD_LOG, () => {   // אחרי הקונפיג: קונפיג ישן נושא יומן משלו, והמבנה המפוצל גובר
            SM.saveData(SM.KEY_FOOD_LOG, foodLog.partial ? Object.assign({}, SM.getFoodLog(), foodLog.data) : foodLog.data);
            SM.sanitizeDayKeyedData();   // יומן מהענן עלול לשאת יום עם מפתח פגום
        }]);
        if (raw && !(raw.partial && ((SM.getNutritionRaw() || {}).rows || []).length >= raw.got)) {
            steps.push([SM.KEY_NUTRITION_RAW, () => SM.saveData(SM.KEY_NUTRITION_RAW, raw.data)]);
        }
        if (ai) steps.push([SM.KEY_AI_HISTORY, () => {
            SM.saveData(SM.KEY_AI_HISTORY, ai.messages);
            if (ai.coachMemory && !keepMemory) SM.saveData(SM.KEY_COACH_MEMORY, ai.coachMemory);
        }]);
        const fails = SM.collectWriteFails(steps);
        const name = k => SM.STORAGE_LABELS[k] || 'הגדרות';
        const res = {
            archive: archive && !fails.includes(SM.KEY_ARCHIVE) ? archive.got : 0,
            config: !!config,
            memoryKept: keepMemory && localMemory.updatedAt !== (ai.coachMemory || {}).updatedAt,
            ai: !!ai && !fails.includes(SM.KEY_AI_HISTORY) && !fails.includes(SM.KEY_COACH_MEMORY),
            failed: [...new Set(fails.map(name))],
            missing: [[archive, SM.KEY_ARCHIVE], [foodLog, SM.KEY_FOOD_LOG], [raw, SM.KEY_NUTRITION_RAW]]
                .filter(([p]) => p && p.partial)
                .map(([p, k]) => name(k) + (p.total !== null ? ` (נמצאו ${p.got} מתוך ${p.total})` : ''))
        };
        res.complete = !res.failed.length && !res.missing.length;
        return res;
    },

    // restoreAllFromCloud — בלי UI. זורק רק לפני שנכתב משהו; אחרי הכתיבה מחזיר את התוצאה, גם חלקית.
    // הסנכרון מופעל רק אחרי שחזור מלא. אחרת הוא מושהה: מכשיר חלקי שמעלה היה דורס את הגיבוי.
    async restoreAllFromCloud() {
        const res = this._writeBackup(await this._readCloud(() => this._readBackup(), this.RESTORE_TIMEOUT_MS));
        if (res.complete) this._armSync(); else this._holdSync();
        if (res.ai) this._recordSync('ai', true);   // הגיע מהענן — אין מה לדחוף חזרה
        if (res.memoryKept) this._markSyncPending('ai');   // חוץ מזיכרון מאמן חדש יותר, שנשאר במכשיר
        return res;
    },

    // describeRestore — התוצאה במילים, זהה בכל המסכים שמשחזרים
    describeRestore(res) {
        const got = [res.archive && `${res.archive} אימונים`, res.config && 'תזונה, שינה ושקילה', res.ai && 'שיחות AI'].filter(Boolean);
        if (res.complete) return got.length ? `הנתונים שוחזרו מהענן (${got.join(', ')})!` : 'לא נמצא גיבוי בענן. הנתונים במכשיר לא השתנו.';
        return ['השחזור מהענן לא הושלם.',
            res.failed.length && `לא נשמרו במכשיר: ${res.failed.join(', ')}. הסיבה: ${StorageManager.writeFailReason()}.`,
            res.missing.length && `חסרים בענן: ${res.missing.join(', ')}.`,
            got.length && 'כל השאר שוחזר.', this.SYNC_HELD_TEXT].filter(Boolean).join('\n');
    },

    // חותמת העדכון של מסמך הקונפיג בענן — להשוואה מול תאריך קובץ גיבוי מלא.
    // מחזיר null בכל תקלה (אין חיבור/אין מסמך), והקורא נופל לנתוני הקובץ.
    async cloudConfigUpdatedAt() {
        try {
            if (!await this._ensureReady()) return null;
            const doc = await this._db.collection('gympro_data').doc('config').get();
            const d = (doc && doc.exists) ? doc.data() : null;
            return (d && d.updatedAt) || null;
        } catch (e) { return null; }
    }
};
