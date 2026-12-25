/* ============================================================================
 * test/big-store.test.js — הנתונים הגדולים ב-IndexedDB (v19.23.5)
 * הרצה: node test/big-store.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: כל ההיסטוריה ישבה ב-localStorage, שתקרתו ב-Safari כ-5MB, והיא התמלאה.
 * הבדיקה מריצה את storage.js האמיתי. "מכשיר" = localStorage + IndexedDB ששורדים פתיחה מחדש.
 * ==========================================================================*/
const { read, block } = require('./helpers/source');
const storage = read('storage.js');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }
if (!block(storage, 'BIGSTORE')) { console.log('✗ אין אחסון גדול — הכל ב-localStorage'); process.exit(1); }

const wait = ms => new Promise(r => setTimeout(r, ms));
function phone(init = {}, limit = Infinity) {
    const P = { ls: new Map(Object.entries(init)), idb: new Map(), limit, idbDown: false, idbWrites: 0, commit: true };
    // פתיחה של האפליקציה: זיכרון חדש, אותו אחסון. page.dead = הדף נסגר, ומה שלא אושר לא נכתב
    P.open = async (settle = true) => {
        const page = { dead: false, alerts: [] };
        const size = () => [...P.ls].reduce((n, [k, v]) => n + k.length + v.length, 0);
        const localStorage = {
            get length() { return P.ls.size; }, key: i => [...P.ls.keys()][i], getItem: k => (P.ls.has(k) ? P.ls.get(k) : null),
            removeItem: k => { if (!page.dead) P.ls.delete(k); },
            setItem: (k, v) => {
                if (page.dead) return;
                v = String(v);
                if (size() - (P.ls.has(k) ? k.length + P.ls.get(k).length : 0) + k.length + v.length > P.limit) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
                P.ls.set(k, v);
            }
        };
        const later = f => setTimeout(() => { if (!page.dead) f(); }, 0);
        const indexedDB = { open() {
            const req = {};
            later(() => {
                if (P.idbDown) { req.error = Object.assign(new Error('x'), { name: 'UnknownError' }); req.onerror(); return; }
                req.result = { transaction(_, mode) {
                    const tx = {}, ops = [];
                    if (P.idbDown) throw Object.assign(new Error('lost'), { name: 'InvalidStateError' });
                    later(() => {
                        ops.forEach(f => f());
                        later(() => { if (!P.commit) { tx.error = Object.assign(new Error('x'), { name: 'AbortError' }); tx.onabort(); } else { if (mode === 'readwrite') P.idbWrites++; ops.commit && ops.commit.forEach(f => f()); tx.oncomplete(); } });
                    });
                    ops.commit = [];
                    tx.objectStore = () => ({
                        get: k => { const r = {}; ops.push(() => { r.result = P.idb.get(k); r.onsuccess(); }); return r; },
                        put: (v, k) => ops.commit.push(() => P.idb.set(k, v)), delete: k => ops.commit.push(() => P.idb.delete(k))
                    });
                    return tx;
                } };
                req.onsuccess();
            });
            return req;
        } };
        const listeners = {};
        const blocked = [];
        const document = { addEventListener() {}, getElementById: () => null, body: { appendChild: e => blocked.push(e) }, createElement: () => ({ querySelector: () => ({}) }) };
        const window = { addEventListener: (n, f) => { listeners[n] = f; }, location: { reload() {} } };
        const M = new Function('localStorage', 'indexedDB', 'window', 'document', 'showAlert', 'console',
            `${storage}\nreturn { SM: StorageManager, B: BigStore };`)(localStorage, indexedDB, window, document, m => page.alerts.push(m), { log() {}, warn() {}, error() {} });
        Object.assign(page, M, { listeners, blocked, kill: () => { page.dead = true; } });
        if (settle) { await new Promise(r => { M.B.whenReady(r); setTimeout(r, 60); }); if (M.B.state === 'on') await M.B.flush(); }
        return page;
    };
    return P;
}
const arch = n => JSON.stringify(Array.from({ length: n }, (_, i) => ({ timestamp: i + 1, note: 'אימון' })));
const A = 'gympro_archive';

(async () => {
    // ── המעבר הראשון ──
    let P = phone({ [A]: arch(50), gympro_food_log: '{"2026-12-01":[1]}', gympro_bodylog: '[{"w":80}]' });
    let p = await P.open();
    ok(P.idb.get(A) === arch(50) && !P.ls.has(A) && !P.ls.has('gympro_food_log'), 'פתיחה ראשונה: הנתונים הגדולים עברו, ו-localStorage התפנה');
    ok(p.SM.getArchive().length === 50 && P.ls.has('gympro_bodylog'), 'והכל נקרא כרגיל');
    p = await P.open();
    ok(p.SM.getArchive().length === 50 && p.SM.getFoodLog()['2026-12-01'], 'פתיחה שנייה: נטען מ-IndexedDB');
    const all = p.SM.buildFullBackup().keys;
    ok(all[A] === arch(50) && all.gympro_food_log && all.gympro_bodylog && !Object.keys(all).some(k => k.startsWith('__')), 'הגיבוי המלא כולל את מה שעבר', Object.keys(all));

    // ── סגירה באמצע ──
    p.SM.saveData(A, JSON.parse(arch(51))); p.kill();
    p = await P.open();
    ok(p.SM.getArchive().length === 51, 'האפליקציה נסגרה מיד אחרי שמירת אימון — האימון קיים');
    p.SM.clearAIHistory(); p.SM.saveAIHistory([{ a: 1 }]); await p.B.flush();
    p.SM.clearAIHistory(); p.kill();
    p = await P.open();
    ok(p.SM.getAIHistory().length === 0 && !P.idb.has('gympro_ai_history'), 'מחיקה שנקטעה לא מחזירה את הנתונים');

    // ── IndexedDB לא עונה ──
    P.idbDown = true;
    p = await P.open();
    ok(p.B.state === 'blocked' && p.blocked.length === 1, 'הנתונים קיימים ולא נקראו: מסך חסימה', p.B.state);
    let threw = 0;
    try { p.SM.getArchive(); } catch (e) { threw++; }
    try { p.SM.saveData(A, []); } catch (e) { threw++; }
    ok(threw === 2 || !P.ls.has(A), 'ולא "ארכיון ריק" שאפשר לשמור מעליו', threw);
    P.idbDown = false;
    p = await P.open();
    ok(p.SM.getArchive().length === 51, 'בניסיון הבא הכל חוזר');
    p.SM.saveAIHistory([{ a: 1 }]); await p.B.flush(); P.idbDown = true; P.ls.delete('__gp_big');
    p = await P.open(); p.SM.clearAIHistory(); P.idbDown = false;
    ok((await P.open()).SM.getAIHistory().length === 0, 'מחיקה בזמן ש-IndexedDB לא זמין — לא חוזרת אחר כך');
    const N = phone({ [A]: arch(5) }); N.idbDown = true;
    p = await N.open();
    ok(p.B.state === 'off' && p.SM.getArchive().length === 5 && p.SM.saveData(A, JSON.parse(arch(6))) && JSON.parse(N.ls.get(A)).length === 6, 'IndexedDB לא זמין מההתחלה: עובד כמו קודם');

    // ── העברה שנכשלה ──
    const F = phone({ [A]: arch(5) });
    p = await F.open(false); await new Promise(r => p.B.whenReady(r)); F.commit = false;
    ok(await p.B.flush() === false && F.ls.get(A) === arch(5), 'הכתיבה ל-IndexedDB לא אושרה: המקור נשאר ב-localStorage');
    ok(p.B.lastErr === 'AbortError', 'והסיבה נשמרת', p.B.lastErr);

    // ── ארכיון שגדול מכל localStorage ──
    const big = arch(400), G = phone({ [A]: arch(10), gympro_bodylog: '[]' }, 6000);
    p = await G.open();
    ok(p.SM.saveData(A, JSON.parse(big)) === true && await p.B.safe() === true && G.idb.get(A) === big, 'ארכיון שגדול מהתקרה נשמר ישר ל-IndexedDB');
    ok((await G.open()).SM.getArchive().length === 400, 'ונקרא בפתיחה הבאה');
    p = await G.open(); G.commit = false;
    p.SM.saveData(A, JSON.parse(arch(401)));
    ok(await p.B.safe() === false && p.SM.getArchive().length === 400 && p.alerts.length === 1, 'גם זה נכשל: חוזרים לערך האמיתי ומודיעים', p.alerts);

    // ── נתונים שנעלמו, חלון שני ──
    const L = phone({ [A]: arch(5) }); await L.open(); L.idb.clear();
    p = await L.open();
    ok(p.B.state === 'on' && p.B.lost.join() === A, 'נתונים שסומנו כמועברים ונעלמו — מזוהים', p.B.lost);
    p.B.forgetLost();
    ok((await L.open()).B.lost.length === 0, 'ומדווחים פעם אחת');
    const T = phone({ [A]: arch(5) }), t1 = await T.open(), t2 = await T.open();
    t2.SM.saveData(A, JSON.parse(arch(6))); t1.listeners.storage({ key: A, newValue: T.ls.get(A) });
    await t2.B.flush(); t1.listeners.storage({ key: A, newValue: null });
    ok(t1.SM.getArchive().length === 6, 'חלון שני רואה את השמירה של הראשון');

    // ── שחזור מקובץ ──
    const R = phone({ [A]: arch(5), gympro_food_db: '[1]', gympro_x: '1' }); p = await R.open();
    p.SM.appKeys().forEach(k => p.SM.removeRaw(k)); p.SM.setRaw(A, arch(3)); await p.B.flush();
    ok(R.idb.get(A) === arch(3) && !R.idb.has('gympro_food_db') && !R.ls.has('gympro_x'), 'שחזור מקובץ מחליף הכל, בלי שאריות');
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);
})();
