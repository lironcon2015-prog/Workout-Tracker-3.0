/* ============================================================================
 * test/coach-memory.test.js — זיכרון המאמן (v19.23.7)
 * הרצה: node test/coach-memory.test.js   (ללא תלויות, ללא build)
 *
 * הבאג: "כמה הודעות חדשות" חושב כאורך ההיסטוריה פחות מונה. ההיסטוריה נחתכת ל-300 הודעות,
 * ולכן בתקרה, אחרי כל פתיחה של הצ'אט, יצא 300 פחות 300 — והזיכרון קפא בלי הודעה.
 * storage.js נטען כולו, וקוד הזיכרון ושכבת ה-one-shot נטענים מהמקור; רק הרשת, הענן ו-localStorage מדומים.
 * ==========================================================================*/
const { read, fn, fns, block } = require('./helpers/source');
const storage = read('storage.js'), core = read('workout-core.js');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }
const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 2));

const TPL = core.match(/const COACH_MEMORY_TPL =\n`[\s\S]*?`;/)[0];
// הקוד הישן (לפני הסמנים) נטען לפי שמות — כך הבדיקה רצה עליו ונכשלת מהסיבה הנכונה
const MEM = block(core, 'COACHMEM') || 'let _coachMemoryUpdating = false; const COACH_MEMORY_THRESHOLD = 20;' + fns(core, ['_maybeUpdateCoachMemory', '_updateCoachMemory']);
// fn סופר סוגריים מה-{ הראשון, ו-"opts = {}" בחתימה מטעה אותו — כאן עד הסוגר שבתחילת שורה
const whole = name => (core.match(new RegExp('\\n((?:async )?function ' + name + '\\([\\s\\S]*?\\n})\\n')) || [])[1];
const OPEN = fn(core, 'openAICoach').split('// סינון לפי cutoff')[0] + '}';

function makeCloud() {
    const C = { doc: null, offline: false };
    const put = (v, o) => { C.doc = o && o.merge ? { ...C.doc, ...clone(v) } : clone(v); };
    const snap = () => ({ exists: !!C.doc, data: () => clone(C.doc) });
    const ref = { set: async (v, o) => put(v, o), get: async () => snap() };
    C.db = {
        collection: () => ({ doc: () => ref }),
        runTransaction: async f => {
            if (C.offline) throw Object.assign(new Error('client is offline'), { code: 'unavailable' });
            return f({ get: async () => snap(), set: (r, v, o) => put(v, o) });
        }
    };
    return C;
}

const reply = (text, finishReason = 'STOP') => ({ ok: true, status: 200, data: { candidates: [{ finishReason, content: { parts: [{ text }] } }] } });
function device({ api = () => reply('זיכרון חדש'), cloud = makeCloud() } = {}) {
    const m = new Map(), dev = { api, cloud, prompts: [], alerts: [], full: () => false };
    const ls = {
        get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.has(k) ? m.get(k) : null, removeItem: k => m.delete(k),
        setItem: (k, v) => { if (dev.full(k)) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); m.set(k, String(v)); }
    };
    dev.post = async (model, key, body) => { dev.prompts.push(body.contents[0].parts[0].text); return dev.api(dev.prompts.length, body); };
    Object.assign(dev, new Function('localStorage', 'dev', `
        const console = { error() {}, warn() {}, log() {} }, showAlert = t => dev.alerts.push(t), showConfirm = (t, yes) => yes();
        const window = { location: { reload() {} } }, document = { getElementById: () => ({}) }, navigator = {}, showCloudToast = () => {};
        ${storage}
        StorageManager.exportFullBackup = () => {}; StorageManager._afterFullRestore = () => {};
        StorageManager.getAIConfig = () => ({ apiKey: 'k', models: ['a', 'b'] });
        const _geminiPost = dev.post, _geminiOrderedModels = c => c.models, _geminiGenConfig = (n, b) => b;
        const _aiDiagWrap = (o, f, run) => run(null), _aiDiagTry = () => 0, _aiDiagAttempt = () => {};
        ${['_aiNetFail', '_callGeminiOneShot', '_callGeminiOneShotCore', '_fillTemplate'].map(whole).join('\n')}
        ${TPL}
        const _coachTpl = () => COACH_MEMORY_TPL;
        let aiChatHistory = [];
        ${MEM}
        ${OPEN}
        const exchange = (text, now) => {
            aiChatHistory.push({ role: 'user', text }, { role: 'model', text: 'תשובה' });
            StorageManager.appendAIMessage({ role: 'user', text, timestamp: now }); StorageManager.appendAIMessage({ role: 'model', text: 'תשובה', timestamp: now + 1 });
            _maybeUpdateCoachMemory();
        };
        return { SM: StorageManager, FM: FirebaseManager, open: openAICoach, exchange,
                 pending: () => typeof _coachMemoryPending === 'function' ? _coachMemoryPending(StorageManager.getCoachMemory()).length : 'אין' };`)(ls, dev));
    Object.assign(dev.FM, { _db: cloud.db, _ensureReady: async () => true, isConfigured: () => true, _isSyncArmed: () => true, WRITE_TIMEOUT_MS: 40 });
    dev.t = 1000;
    dev.seed = (n, mem) => {
        dev.SM.saveAIHistory(Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: 'ישן' + (dev.t + 1), timestamp: ++dev.t })));
        dev.SM.setCoachMemory({ text: 'ישן: TM 110', coveredLen: n, updatedAt: dev.t, ...mem });
    };
    dev.talk = async (times, text = 'שאלה') => { dev.open(); for (let i = 0; i < times; i++) { dev.exchange(text, dev.t += 10); await tick(); } };
    dev.mem = () => dev.SM.getCoachMemory();
    return dev;
}

const sections = [
async () => {
    console.log('\n── תקרת 300 הודעות');
    let d = device(); d.seed(300);
    await d.talk(1, 'הודעה חדשה');
    ok(d.pending() === 2, '300 הודעות ואז הודעה חדשה — שתי ההודעות נספרות כממתינות', d.pending());
    for (let i = 0; i < 4; i++) await d.talk(2, 'תיקון ' + i);
    ok(d.prompts.length === 0, 'פחות מ-20 ממתינות — עדיין אין עדכון', d.prompts.length);
    await d.talk(1, 'אחרונה');
    ok(d.prompts.length === 1 && d.mem().text === 'זיכרון חדש', 'סגירה ופתיחה בין ההודעות לא מאפסת — העדכון רץ בהודעה ה-20', [d.prompts.length, d.mem()]);
    ok(['הודעה חדשה', 'תיקון 0', 'אחרונה'].every(t => d.prompts[0].includes(t)) && !/: ישן\d/.test(d.prompts[0]), 'נשלחו כל ההודעות החדשות, ורק הן');
    ok(d.pending() === 0, 'אחרי העדכון אין ממתינות', d.pending());
},
async () => {
    console.log('\n── מנות מהישן לחדש');
    const d = device(); d.seed(100, { updatedAt: 1000 });
    await d.talk(1);
    const n = p => (p.match(/: (ישן|שאלה|תשובה)/g) || []).length;
    ok(d.prompts.length === 1 && n(d.prompts[0]) === 40, 'מנה אחת של 40 לכל תשובה', d.prompts.map(n));
    ok(d.prompts[0].includes('ישן1001') && d.prompts[0].includes('ישן1040') && !d.prompts[0].includes('ישן1041'), 'המנה הראשונה היא הישנה ביותר');
    ok(d.mem().coveredTs === 1040 && d.pending() === 62, 'הסמן עצר בסוף המנה, והשאר ממתין', [d.mem(), d.pending()]);
    await d.talk(1);
    ok(d.prompts[1].includes('ישן1041'), 'המנה הבאה ממשיכה בדיוק מאותה נקודה');

    const big = device(); big.t = 1000;
    big.SM.saveAIHistory(Array.from({ length: 30 }, (_, i) => ({ role: 'user', text: 'א'.repeat(i ? 5000 : 90000), timestamp: ++big.t })));
    await big.talk(1); await big.talk(1);
    ok(big.prompts.length === 2 && big.prompts.every(p => p.length < 27000), 'תקרת אורך: גם הודעה ענקית אחת לא מנפחת את הבקשה', big.prompts.map(p => p.length));

    const race = device(); race.seed(300);
    let release; race.api = () => new Promise(r => { release = () => r(reply('זיכרון חדש')); });
    await race.talk(10); race.exchange('נשלחה באמצע', race.t += 10); release(); await tick();
    ok(race.pending() === 2, 'הודעה שנשלחה בזמן העדכון נשארת ממתינה', race.pending());
},
async () => {
    console.log('\n── הודעות בלי חותמת זמן');
    const d = device();
    d.SM.saveAIHistory([{ role: 'user', text: 'א' }, { role: 'user', text: 'ב', timestamp: 500 }, { role: 'user', text: 'ג' }, { role: 'user', text: 'ד', timestamp: 600 }]);
    ok(d.pending() === 4, 'בלי זיכרון קודם כולן ממתינות', d.pending());
    d.SM.setCoachMemory({ text: 'x', coveredTs: 500, updatedAt: 700 });
    ok(d.pending() === 1, 'הודעה בלי חותמת מקבלת את זו שלפניה, ואינה מעובדת שוב', d.pending());
},
async () => {
    console.log('\n── כשל לא נוגע בזיכרון ובסמן');
    const cases = [
        ['שגיאת API', () => ({ ok: false, status: 400, data: { error: { message: 'bad' } } }), /API_ERROR_400/],
        ['מכסה בכל המודלים', () => ({ ok: false, status: 429, data: {} }), /429/],
        ['timeout', () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }, /timeout/],
        ['תשובה ריקה', () => reply(''), /ריקה/],
        ['תשובה חסומה', () => ({ ok: true, status: 200, data: { promptFeedback: { blockReason: 'SAFETY' } } }), /SAFETY/],
        ['קטועה — SAFETY', () => reply('חצי', 'SAFETY'), /נקטעה/],
        ['קטועה — אחרי כל סבבי ההמשך', () => reply('עוד', 'MAX_TOKENS'), /נקטעה/],
        ['ארוכה מדי', () => reply('א'.repeat(3000)), /ארוכה/]
    ];
    for (const [name, api, why] of cases) {
        const d = device({ api }); d.seed(300); const before = JSON.stringify(d.mem());
        await d.talk(10);
        const err = d.SM.getCoachMemoryError();
        ok(d.prompts.length > 0 && JSON.stringify(d.mem()) === before && d.pending() === 20 && err && why.test(err.msg), name + ' — הזיכרון והסמן לא זזו, והסיבה נרשמה', [d.mem(), err]);
        d.api = () => reply('זיכרון חדש'); await d.talk(1);
        ok(d.mem().text === 'זיכרון חדש' && d.pending() === 0 && !d.SM.getCoachMemoryError(), '   אחרי סגירה ופתיחה הניסיון חוזר ומצליח, והשגיאה נמחקת', d.mem());
    }
    const parts = device({ api: n => n === 1 ? reply('חלק א ', 'MAX_TOKENS') : reply('חלק ב') }); parts.seed(300); await parts.talk(10);
    ok(parts.mem().text === 'חלק א חלק ב', 'תשובה שהושלמה בסבב המשך נשמרת שלמה', parts.mem());
    const f = device(); f.seed(300); f.full = k => k === 'gympro_coach_memory'; await f.talk(10);
    ok(f.mem().text === 'ישן: TM 110' && f.pending() === 20 && /אחסון/.test((f.SM.getCoachMemoryError() || {}).msg), 'השמירה במכשיר נכשלה — הסמן לא זז', f.SM.getCoachMemoryError());
},
async () => {
    console.log('\n── עריכה ידנית');
    let d = device(); d.seed(300, { updatedAt: 1000 });
    ok(d.pending() === 300, 'לפני העריכה יש צבירה', d.pending());
    d.SM.setCoachMemoryByUser('העריכה שלי');
    ok(d.pending() === 0, 'אחרי העריכה שיחות ישנות אינן ממתינות', d.pending());
    d.t = Date.now() + 1000; await d.talk(10, 'אחרי');
    ok(d.prompts.length === 1 && d.prompts[0].includes('העריכה שלי') && !/: ישן\d/.test(d.prompts[0]), 'העדכון הבא נבנה על העריכה ומשיחות שאחריה בלבד', d.prompts.length);
    ok(d.mem().editedAt > 0, 'מועד העריכה נשמר גם אחרי עדכון אוטומטי');

    d = device(); d.seed(300);
    let release; d.api = () => new Promise(r => { release = () => r(reply('תוצאה מהזיכרון הישן')); });
    await d.talk(10); d.SM.setCoachMemoryByUser(''); release(); await tick();
    ok(d.mem().text === '' && d.prompts.length === 1, 'איפוס בזמן עדכון — התוצאה המאוחרת נזרקת', d.mem());
},
async () => {
    console.log('\n── סנכרון ושחזור');
    const NEW = { text: 'חדש', coveredTs: 5000, updatedAt: 5000 }, OLD = { text: 'ישן', updatedAt: 100 };
    const restore = (d, coachMemory) => d.FM._writeBackup({ ai: { messages: [], coachMemory } });
    let d = device(); d.SM.setCoachMemory(NEW); let r = restore(d, OLD);
    ok(d.mem().text === 'חדש' && r.memoryKept, 'שחזור מהענן: זיכרון ישן לא דורס חדש', d.mem());
    d = device(); d.SM.setCoachMemory(OLD); restore(d, NEW);
    ok(d.mem().text === 'חדש', 'שחזור מהענן: זיכרון חדש כן מחליף ישן', d.mem());
    d = device(); restore(d, OLD);
    ok(d.mem().text === 'ישן', 'מכשיר חדש מקבל את הזיכרון מהענן', d.mem());

    const cloud = makeCloud(), a = device({ cloud }), b = device({ cloud });
    a.SM.setCoachMemory(NEW); await a.FM.saveAIHistoryToCloud();
    b.SM.setCoachMemory(OLD); const pushed = await b.FM.saveAIHistoryToCloud();
    ok(pushed && cloud.doc.coachMemory.text === 'חדש' && b.mem().text === 'חדש', 'גיבוי ממכשיר ישן לא דורס את הענן, והמכשיר מקבל את החדש', [cloud.doc, b.mem()]);
    a.SM.setCoachMemory({ ...NEW, text: 'עריכה', editedAt: 6000, updatedAt: 6000 }); await a.FM.saveAIHistoryToCloud();
    b.SM.setCoachMemory({ ...NEW, text: 'אוטומטי', updatedAt: 9000 }); await b.FM.saveAIHistoryToCloud();
    ok(cloud.doc.coachMemory.text === 'עריכה' && b.mem().text === 'עריכה', 'עריכה ידנית גוברת על עדכון אוטומטי מאוחר ממכשיר שלא הכיר אותה', cloud.doc.coachMemory);
    a.SM.clearAIHistory(); await a.FM.saveAIHistoryToCloud();
    ok(cloud.doc.coachMemory.text === '' && a.mem().text === '', 'מחיקת היסטוריה מאפסת גם בענן, והזיכרון לא חוזר ממנו', cloud.doc.coachMemory);
    cloud.offline = true; a.SM.setCoachMemoryByUser('בלי רשת');
    ok(await a.FM.saveAIHistoryToCloud() === false && a.FM.getSyncStatus().aiPendingAt > 0 && a.mem().text === 'בלי רשת', 'בלי רשת: נשאר במכשיר ומסומן כממתין לגיבוי');

    const file = (mem) => ({ type: 'gympro_full_backup', date: '2026-01-01', keys: { gympro_x: '1', gympro_coach_memory: JSON.stringify(mem) } });
    d = device(); d.SM.setCoachMemory(NEW); d.SM.restoreFullBackup(file(OLD));
    ok(d.mem().text === 'חדש' && d.SM.getRaw('gympro_x') === '1', 'שחזור מקובץ: זיכרון ישן לא דורס חדש, ושאר הקובץ נטען', d.mem());
    d = device(); d.SM.setCoachMemory(OLD); d.SM.restoreFullBackup(file(NEW));
    ok(d.mem().text === 'חדש', 'שחזור מקובץ: זיכרון חדש יותר נטען', d.mem());
}
];
(async () => {
    for (const s of sections) { try { await s(); } catch (e) { ok(false, 'החלק נפל: ' + e.message); } }
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nהכל עבר');
    process.exit(failed ? 1 : 0);
})();
