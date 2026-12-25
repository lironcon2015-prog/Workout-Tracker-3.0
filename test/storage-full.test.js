/* ============================================================================
 * test/storage-full.test.js — אחסון מלא (v19.23.3)
 * הרצה: node test/storage-full.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: כשהאחסון במכשיר מלא, השמירה לארכיון נכשלה אבל "שמור וסגור" התעלם מזה: הודיע
 * "האימון נשמר!", מחק את הסשן וטען מחדש — והאימון אבד. גם לא הייתה שום אזהרה לפני כן.
 * ==========================================================================*/
const { read, fns, block } = require('./helpers/source');
const core = read('workout-core.js'), storage = read('storage.js');

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + info}`); }

(async () => {
    // ── 1. "שמור וסגור" (copyResult האמיתית) ─────────────────────────────────
    async function saveAndClose({ archiveOk, safe = true, chatPct = 0, confirm = false, freesSpace = false }) {
        const G = { alerts: [], confirms: [], cleared: 0, bridgeClosed: 0, cloud: 0, chatDeleted: 0, ok: archiveOk };
        const state = { type: 'A', week: 1, archivedTimestamp: 5, log: [], workoutStartTime: 1 };
        const SM = {
            KEY_AI_HISTORY: 'chat', getCopyIncludeCoach: () => false, getArchive: () => [], clearSessionState: () => { G.cleared++; },
            writeFailReason: () => 'האחסון במכשיר מלא', isQuotaFail: () => true, storageShares: () => [{ key: 'chat', pct: chatPct }],
            clearAIHistory: () => { G.chatDeleted++; if (freesSpace) G.ok = true; }
        };
        const run = new Function('G', 'state', 'StorageManager', `
            const document = { getElementById: () => null }, navigator = { clipboard: { writeText: async () => {} } }, window = { location: { reload() {} } };
            let _coachSummaryPromise = null, _coachSummaryText = null;
            const showAlert = m => G.alerts.push(m), showConfirm = (m, yes) => { G.confirms.push(m); if (${confirm}) yes(); };
            const BigStore = { safe: async () => ${safe} };
            const isCardioSession = () => false, haptic = () => {}, stopSessionTimer = () => {}, _minEndWorkout = () => {}, buildMetricsSummaryText = () => '';
            const _saveToArchive = () => G.ok, _saveCardioToArchive = () => G.ok, notifyCloudSaveFailure = () => {}, showCloudToast = () => {};
            const FirebaseManager = { isConfigured: () => true, saveArchiveToCloud: async () => { G.cloud++; return true; } };
            const WatchBridge = { finishSession: async () => { G.bridgeClosed++; } };
            ${fns(core, ['_archiveSaveFailed', 'copyResult'])}
            return copyResult();`);
        await run(G, state, SM);
        await new Promise(res => setTimeout(res, 5));
        return G;
    }
    let g = await saveAndClose({ archiveOk: true });
    ok(g.cleared === 1 && g.alerts.some(m => m.includes('האימון נשמר!')), 'שמירה שהצליחה: מודיע שנשמר וסוגר את הסשן');
    g = await saveAndClose({ archiveOk: false });
    ok(g.cleared === 0, 'שמירה שנכשלה: הסשן לא נמחק');
    ok(!g.alerts.some(m => m.includes('נשמר!')) && g.alerts.some(m => /לא נשמר.*האחסון במכשיר מלא/.test(m)), 'ולא מודיע שנשמר — ההודעה נושאת את הסיבה', g.alerts.join(' | '));
    const inMem = await saveAndClose({ archiveOk: true, safe: false });
    ok(inMem.cleared === 0 && inMem.cloud === 0 && !inMem.alerts.some(m => m.includes('נשמר!')), 'נשמר בזיכרון בלבד וההעברה נכשלה: הסשן לא נמחק');
    ok(g.cloud === 0 && g.bridgeClosed === 0, 'בלי גיבוי לענן ובלי סגירת גשר השעון');
    g = await saveAndClose({ archiveOk: false, chatPct: 20, confirm: true, freesSpace: true });
    ok(g.confirms.length === 1 && g.confirms[0].includes('20%') && g.chatDeleted === 1 && g.cleared === 1, 'פינוי באישור: מוחק שיחות, שומר שוב, ואז סוגר');
    g = await saveAndClose({ archiveOk: false, chatPct: 20, confirm: false });
    ok(g.chatDeleted === 0 && g.cleared === 0, 'בלי אישור — שום דבר לא נמחק');

    // ── 2. אזהרה מוקדמת (הבלוק STORAGEROOM האמיתי) ───────────────────────────
    const roomSrc = block(storage, 'STORAGEROOM');
    ok(!!roomSrc, 'בלוק STORAGEROOM קיים ב-storage.js');
    if (roomSrc) {
        const makeStore = (limit, init) => {
            const m = new Map(Object.entries(init)), size = () => [...m].reduce((s, [k, v]) => s + k.length + v.length, 0);
            return { writes: 0, get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.has(k) ? m.get(k) : null, removeItem: k => m.delete(k),
                setItem(k, v) { this.writes++; if (size() + k.length + v.length > limit) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } m.set(k, v); }, has: k => m.has(k) };
        };
        const mk = ls => new Function('localStorage', `return Object.assign({ STORAGE_LABELS: { gympro_archive: 'ארכיון אימונים' } }, { ${roomSrc} });`)(ls);
        const big = n => 'x'.repeat(n);
        let ls = makeStore(5e6, { gympro_archive: big(1e6) }), sm = mk(ls);
        ok(sm.isStorageLow() === false && ls.writes === 0, 'רחוק מהתקרה: בלי אזהרה, ובלי כתיבת בדיקה');
        ls = makeStore(5e6, { gympro_archive: big(3e6), gympro_food_db: big(1e6) }); sm = mk(ls);
        ok(sm.isStorageLow() === false && !ls.has(sm.ROOM_KEY), 'יש מרווח: בלי אזהרה, ומפתח הבדיקה נמחק');
        ls = makeStore(5e6, { gympro_archive: big(4.8e6) }); sm = mk(ls);
        ok(sm.isStorageLow() === true && !ls.has(sm.ROOM_KEY), 'כמעט מלא: אזהרה, ומפתח הבדיקה לא נשאר');
        ok(!sm.ROOM_KEY.startsWith('gympro'), 'מפתח הבדיקה לא נראה כדאטה של האפליקציה (גיבוי / מראת iOS)');
        ok(ls.getItem('gympro_archive').length === 4.8e6, 'והדאטה לא נגועה');
        const shares = mk(makeStore(1e9, { a: big(99), gympro_archive: big(286) })).storageShares();
        ok(shares[0].label === 'ארכיון אימונים' && shares[0].pct === 75 && shares[1].pct === 25, 'פירוט: מהגדול לקטן, באחוזים', JSON.stringify(shares));
        sm._lastWriteErr = 'QuotaExceededError';
        ok(sm.isQuotaFail() && sm.writeFailReason() === 'האחסון של האפליקציה מלא', 'סיבת הכשל: מלא');
        sm._lastWriteErr = 'SecurityError';
        ok(!sm.isQuotaFail() && sm.writeFailReason().includes('SecurityError'), 'סיבה אחרת לא מדווחת כ"מלא"');
    }

    if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
    console.log('\nכל הבדיקות עברו');
})();
