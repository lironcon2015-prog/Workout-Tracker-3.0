/* ============================================================================
 * test/cloud-restore.test.js — שחזור וגיבוי מול הענן (v19.23.3)
 * הרצה: node test/cloud-restore.test.js   (ללא תלויות, ללא build)
 *
 * הרקע — שלושה כשלים שקטים עד v19.23.2:
 *   1. שחזור שלא הצליח לכתוב את הארכיון למכשיר הפעיל את הסנכרון, והאימון הבא החליף את
 *      כל הגיבוי שבענן באימון אחד. מסמך חסר בענן החזיר חלק מהאימונים בלי אזהרה.
 *   2. ניתוק באמצע השחזור הודיע "הנתונים במכשיר לא השתנו" אחרי שהארכיון כבר הוחלף.
 *   3. אחרי גיבוי שלא אושר בזמן, הניסיון הבא דיווח "גובה" בלי שדבר הגיע לענן.
 * storage.js נטען כולו; רק Firestore ו-localStorage מדומים.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
const storage = read('storage.js'), core = read('workout-core.js');

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }
const clone = v => JSON.parse(JSON.stringify(v));

// Firestore מדומה: כתיבה שלא אושרה (ack=false) נשארת בתור, ו-get רואה אותה — כמו ב-SDK
function makeCloud() {
    const C = { server: {}, queue: {}, ack: true, offline: () => false };
    const write = ops => {
        const to = C.ack ? C.server : C.queue;
        ops.forEach(([id, v]) => { if (v === null && C.ack) delete to[id]; else to[id] = v === null ? null : clone(v); });
        return C.ack ? Promise.resolve() : new Promise(() => {});
    };
    const doc = id => ({
        id, set: (v, o) => write([[id, o && o.merge ? { ...(C.queue[id] || C.server[id]), ...v } : v]]),
        get: async () => {
            if (C.offline(id)) throw Object.assign(new Error('client is offline'), { code: 'unavailable' });
            const v = id in C.queue ? C.queue[id] : C.server[id];
            return { exists: v != null, data: () => clone(v), metadata: { hasPendingWrites: id in C.queue } };
        }
    });
    C.db = {
        collection: () => ({ doc }),
        batch: () => { const ops = []; return { set: (d, v) => ops.push([d.id, v]), delete: d => ops.push([d.id, null]), commit: () => write(ops) }; },
        waitForPendingWrites: () => Object.keys(C.queue).length ? new Promise(() => {}) : Promise.resolve()
    };
    C.flush = () => { Object.entries(C.queue).forEach(([id, v]) => { if (v === null) delete C.server[id]; else C.server[id] = v; }); C.queue = {}; C.ack = true; };
    return C;
}

function makeDevice(cloud, full = () => false) {
    const m = new Map(), dev = { alerts: [], confirms: [], answer: true, full };
    const ls = {
        get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.has(k) ? m.get(k) : null, removeItem: k => m.delete(k),
        setItem: (k, v) => { if (dev.full(k, String(v))) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); m.set(k, String(v)); }
    };
    const ui = `const console = { error() {}, warn() {}, log() {} }, showAlert = (t, then) => dev.alerts.push(t), showConfirm = (t, yes, no) => { dev.confirms.push(t); if (dev.answer) yes(); else if (no) no(); };
        const window = { location: { reload() {} } }, document = { getElementById: () => null }, navigator = {}, showCloudToast = () => {}, dismissCloudSyncBanner = () => {}, updateFirebaseStatus = () => {};`;
    Object.assign(dev, new Function('localStorage', 'dev', `${ui}\n${storage}\nStorageManager.exportFullBackup = () => {};
        ${fns(core, ['backupAllToCloud', '_confirmReplaceCloud', 'restoreAllFromCloud'])}
        return { SM: StorageManager, FM: FirebaseManager, backup: backupAllToCloud, restore: restoreAllFromCloud };`)(ls, dev));
    Object.assign(dev.FM, { _db: cloud.db, _ensureReady: async () => true, isConfigured: () => true, WRITE_TIMEOUT_MS: 40, FULL_WRITE_TIMEOUT_MS: 40 });
    dev.boot = () => dev.FM.armSyncOnBoot();
    dev.train = async ts => { dev.SM.saveToArchive(workout(ts)); await dev.FM.saveArchiveToCloud(); };
    dev.count = () => dev.SM.getArchive().length;
    return dev;
}
const workout = ts => ({ timestamp: ts, date: '01.01.26', type: 'A', details: {}, exOrder: [], summary: 'אימון ' + ts });
const days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), [{ id: 'e' + i, kcal: 100 }]]));

// ענן עם גיבוי מלא: 45 אימונים (3 מסמכים), 100 ימי יומן, קובץ MFP ושיחות
async function backedUp() {
    const cloud = makeCloud(), src = makeDevice(cloud), { SM, FM } = src;
    SM.saveData(SM.KEY_ARCHIVE, Array.from({ length: 45 }, (_, i) => workout(1000 + 45 - i)));
    SM.saveData(SM.KEY_FOOD_LOG, days(100));
    SM.saveData(SM.KEY_BODYLOG, [{ date: '2026-01-01', weight: 80 }]);
    SM.saveData(SM.KEY_NUTRITION_RAW, { header: ['a'], rows: [['a'], ['1']], dateIdx: 0 });
    SM.saveData(SM.KEY_AI_HISTORY, [{ role: 'user', content: 'היי' }]);
    FM._armSync();
    await FM.saveArchiveToCloud(); await FM.saveConfigToCloud(); await FM.saveNutritionRawToCloud(); await FM.saveAIHistoryToCloud();
    return { cloud, src };
}
const cloudTotal = cloud => (cloud.server.archive_meta || {}).total;
const restoreResult = dev => dev.FM.restoreAllFromCloud().then(res => ({ res }), e => ({ error: e.message }));

(async () => {
    // ── שחזור תקין ───────────────────────────────────────────────────────────
    let { cloud, src } = await backedUp();
    let dev = makeDevice(cloud);
    await restoreResult(dev);
    ok(JSON.stringify(dev.SM.getArchive()) === JSON.stringify(src.SM.getArchive()), 'שחזור מלא: אותם אימונים, באותו סדר', dev.count());
    ok(Object.keys(dev.SM.getFoodLog()).length === 100 && dev.SM.getNutritionRaw().rows.length === 2 && dev.SM.getAIHistory().length === 1 && dev.SM.getBodyLog().length === 1, 'וגם יומן, MFP, שיחות ושקילות');
    ok(dev.FM._isSyncArmed(), 'הסנכרון פעיל');
    await dev.train(9000);
    ok(cloudTotal(cloud) === 46, 'והאימון הבא נוסף לענן', cloudTotal(cloud));

    // ── הארכיון לא נכתב (אחסון מלא) ──────────────────────────────────────────
    ({ cloud } = await backedUp());
    dev = makeDevice(cloud, (k, v) => k === 'gympro_archive' && v.length > 1000);
    let r = await restoreResult(dev);
    ok(!dev.FM._isSyncArmed(), 'הארכיון לא נכתב: הסנכרון לא מופעל');
    await dev.boot(); await dev.train(9000);
    ok(cloudTotal(cloud) === 45, 'וגם אחרי פתיחה מחדש ואימון חדש — הגיבוי שלם', cloudTotal(cloud));
    let text = dev.FM.describeRestore ? dev.FM.describeRestore(r.res) : '';
    ok(/לא הושלם/.test(text) && /ארכיון אימונים/.test(text) && /האחסון של האפליקציה מלא/.test(text), 'ההודעה אומרת מה לא נשמר ולמה', text);

    // ── חסר מסמך בענן ────────────────────────────────────────────────────────
    ({ cloud } = await backedUp());
    delete cloud.server.archive_1; delete cloud.server.food_log_0;
    dev = makeDevice(cloud);
    dev.SM.saveData(dev.SM.KEY_ARCHIVE, [workout(5000)]);
    dev.SM.saveData(dev.SM.KEY_FOOD_LOG, { '2026-01-02': [{ id: 'mine' }] });
    r = await restoreResult(dev);
    ok(dev.count() === 26 && dev.SM.getArchive()[0].timestamp === 5000, 'חסרים 20 אימונים בענן: מה שיש שוחזר, והאימון שהיה רק במכשיר נשאר', dev.count());
    ok(!!dev.SM.getFoodLog()['2026-01-02'], 'וגם יום יומן שהיה רק במכשיר');
    text = dev.FM.describeRestore ? dev.FM.describeRestore(r.res) : '';
    ok(/ארכיון אימונים \(נמצאו 25 מתוך 45\)/.test(text) && /יומן מזון \(נמצאו 10 מתוך 100\)/.test(text), 'ההודעה אומרת כמה חסר', text);
    await dev.boot(); await dev.train(9000);
    ok(cloudTotal(cloud) === 45, 'והענן לא נדרס', cloudTotal(cloud));

    // ── ניתוק באמצע ──────────────────────────────────────────────────────────
    for (const [id, what] of [['config', 'הקונפיג'], ['food_log_1', 'יומן המזון'], ['nutrition_raw_0', 'קובץ MFP'], ['ai_history', 'השיחות']]) {
        ({ cloud } = await backedUp());
        dev = makeDevice(cloud);
        dev.SM.saveData(dev.SM.KEY_ARCHIVE, [workout(5000)]);
        cloud.offline = x => x === id;
        await dev.restore();
        const msg = dev.alerts.join(' ');
        ok(dev.count() === 1 && /נכשל/.test(msg) && /אין חיבור לענן/.test(msg) && /לא השתנו/.test(msg), `ניתוק בקריאת ${what}: כשל עם סיבה, ובאמת שום דבר לא השתנה`, { count: dev.count(), msg });
    }

    // ── מכשיר חדש שהתאמנו בו לפני שחזור ───────────────────────────────────────
    ({ cloud } = await backedUp());
    dev = makeDevice(cloud);
    dev.SM.saveToArchive(workout(9000));
    await dev.boot(); await dev.train(9001);
    ok(cloudTotal(cloud) === 45, 'התאמנו לפני ששחזרו: הגיבוי שבענן לא מוחלף', cloudTotal(cloud));
    dev.answer = false; await dev.backup();
    ok(dev.confirms.some(t => /45 אימונים/.test(t) && /במכשיר יש 2/.test(t)) && cloudTotal(cloud) === 45, '"גבה" שואל קודם ומראה מה יש בכל צד; ביטול לא נוגע בענן', dev.confirms);
    dev.answer = true; await dev.backup();
    ok(cloudTotal(cloud) === 2 && dev.FM._isSyncArmed(), 'ובאישור — מחליף');

    dev = makeDevice(cloud = makeCloud());
    dev.SM.saveToArchive(workout(9000));
    await dev.boot(); await dev.train(9001);
    ok(cloudTotal(cloud) === 2, 'חיבור ראשון לענן ריק: הסנכרון מופעל לבד', cloudTotal(cloud));

    // ── גיבוי שלא אושר ───────────────────────────────────────────────────────
    cloud = makeCloud(); dev = makeDevice(cloud); dev.FM._armSync();
    dev.SM.saveToArchive(workout(1)); dev.SM.saveData(dev.SM.KEY_FOOD_LOG, days(3));
    cloud.ack = false;
    const first = await dev.FM.saveArchiveToCloud(), second = await dev.FM.saveArchiveToCloud();
    ok(first === false && second === false && dev.FM.getSyncStatus().archiveOk === false, 'גיבוי שלא אושר: גם הניסיון השני לא מדווח "גובה"', { first, second });
    const food = async () => { try { await dev.FM._saveFoodLogChunks(); return 'ok'; } catch (e) { return e.message; } };
    ok(await food() === 'LIVE_TIMEOUT' && await food() === 'LIVE_TIMEOUT', 'וכך גם יומן המזון');
    cloud.flush();
    ok(await dev.FM.saveArchiveToCloud() === true && await food() === 'ok' && dev.FM.getSyncStatus().archiveOk === true, 'אחרי שהשרת אישר — גובה');
    cloud.ack = false; dev.SM.saveToArchive(workout(2)); dev.alerts.length = 0;
    await dev.backup();
    ok(/ארכיון אימונים — הענן לא אישר בזמן/.test(dev.alerts.join(' ')), 'כשל בגיבוי ידני אומר מה לא גובה ולמה', dev.alerts);

    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);   // תקרות הזמן של הקריאה עוד פתוחות — לא ממתינים להן
})().catch(e => { console.error('✗ הבדיקה קרסה', e); process.exit(1); });
