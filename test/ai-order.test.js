/* ============================================================================
 * test/ai-order.test.js — סדר הניסיונות בין מודלי ה-AI וזמני ההמתנה (v19.23.4)
 * הרצה: node test/ai-order.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: המודל האחרון שענה נשמר כראשון. עומס רגעי במודל המהיר העביר את הראשות לגיבוי איטי, והקריאה
 * הבאה חיכתה לו 50 שניות.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

const src = read('workout-core.js');
const consts = (src.match(/^const GEMINI_\w+ *= .*$/gm) || []).join('\n');
const MIN = 60000;

// מכשיר עם שעון מדומה. reply(model) → 'ok' | סטטוס | 'net' | 'json' | 'hang' | 'body' (כותרות בלי גוף) | 'sleep'
function device(mem = {}, now = 1e12) {
    const D = { now, mem, tried: [], waits: {}, reply: () => 'ok' };
    const M = new Function('D', `
        const Date = { now: () => D.now };
        const localStorage = { getItem: k => (k in D.mem ? D.mem[k] : null), setItem: (k, v) => { D.mem[k] = String(v); }, removeItem: k => { delete D.mem[k]; } };
        const StorageManager = { getAIConfig: () => ({ apiKey: 'k', models: ['a', 'b', 'c'] }) };
        let fire = null, wait = 0;
        const setTimeout = (f, ms) => { fire = f; wait = ms; return 1; }, clearTimeout = () => { fire = null; };
        class AbortController { constructor() { this.signal = { on: null }; } abort() { this.signal.on && this.signal.on(); } }
        const fetch = (u, o) => {
            const m = /models\\/(\\w+):/.exec(u)[1], r = D.reply(m);
            D.tried.push(m); D.waits[m] = wait;
            const hang = extra => new Promise((res, rej) => {
                o.signal.on = () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }));
                if (!fire) return rej(new Error('אין טיימר — ההמתנה לא נגמרת'));
                D.now += wait + extra; fire();
            });
            if (r === 'net') return Promise.reject(new TypeError('Load failed'));
            if (r === 'hang') return hang(0);
            if (r === 'sleep') return hang(200000);
            if (typeof r === 'number') return Promise.resolve({ ok: false, status: r, json: async () => ({ error: { message: 'סיבה' } }) });
            if (r === 'body') return Promise.resolve({ ok: true, status: 200, json: () => hang(0) });
            const text = r === 'json' ? '{' : '{}';
            return Promise.resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }) });
        };
        const _aiDiagTry = () => 0, _aiDiagAttempt = () => {};
        ${consts}
        ${fns(src, ['_aiNetFail', '_geminiGenConfig', '_geminiResting', '_geminiSetRest', '_geminiOrderedModels', '_geminiMarkModelOk', '_geminiPost', '_geminiRequestCore', '_callGeminiOneShotCore'])}
        return { json: () => _geminiRequestCore({ contents: [] }, { json: true }, null), text: () => _callGeminiOneShotCore('?', { freeText: true }, null) };`)(D);
    D.call = async (which, reply) => {
        D.tried = []; D.waits = {}; D.reply = reply;
        try { await M[which](); D.error = ''; } catch (e) { D.error = e.message; }
        return D.tried.join('');
    };
    return D;
}
const only = (model, what) => m => (m === model ? what : 'ok');

(async () => {
    for (const which of ['json', 'text']) {
        for (const what of [503, 429, 404, 'hang', 'body']) {
            const d = device();
            ok(await d.call(which, only('a', what)) === 'ab', `${which}: "a" נכשל (${what}) — "b" עונה`, d);
            ok(await d.call(which, () => 'ok') === 'b', `${which}: מיד אחרי ${what} מדלגים על "a"`, d.tried);
            ok(await device({ ...d.mem }, d.now).call(which, () => 'ok') === 'b', `${which}: גם אחרי פתיחה מחדש של האפליקציה`);
            d.now += 6 * MIN;
            ok(await d.call(which, () => 'ok') === 'a', `${which}: אחרי 6 דקות "a" חוזר להיות ראשון`, d.tried);
        }
        for (const what of ['net', 'sleep']) {
            const d = device();
            await d.call(which, only('a', what));
            ok(await d.call(which, () => 'ok') === 'a', `${which}: ${what} אינו כשל של המודל — "a" נשאר ראשון`, d.tried);
        }
        const all = device();
        ok(await all.call(which, () => 503) === 'abc' && all.error === 'ALL_MODELS_FAILED', `${which}: כולם בעומס — נוסו כולם`, all);
        ok(await all.call(which, only('a', 503)) === 'ab', `${which}: כולם במנוחה — עדיין מנסים, לפי הסדר`, all.tried);
        ok(await all.call(which, () => 'ok') === 'b', `${which}: מי שענה יוצא מהמנוחה`, all.tried);

        const w = device();
        await w.call(which, m => (m === 'c' ? 'ok' : 'hang'));
        const full = which === 'text' ? 60000 : 30000;
        ok(w.waits.a === full * 2 / 3 && w.waits.b === full * 2 / 3 && w.waits.c === full, `${which}: המתנה מקוצרת, ולמודל האחרון מלאה`, w.waits);
        const err = device();
        await err.call(which, () => 500);
        ok(err.error === 'API_ERROR_500: סיבה', `${which}: הודעת השגיאה של גוגל נשמרת`, err.error);
    }
    const j = device();
    await j.call('json', only('a', 'json'));
    ok(await j.call('json', () => 'ok') === 'a', 'JSON שבור תלוי בתוכן — "a" נשאר ראשון', j.tried);
    ok(await device({ gympro_ai_pref_model: 'c' }).call('json', () => 'ok') === 'a', 'הזיכרון הישן שנשאר במכשיר כבר לא קובע');
    ok(await device({ gympro_ai_model_rest: 'זבל' }).call('json', () => 'ok') === 'a', 'ערך פגום באחסון לא חוסם');
    ok(await device({ gympro_ai_model_rest: '{"a":9e12}' }).call('json', () => 'ok') === 'a', 'שעה עתידית (שינוי שעון) לא משביתה מודל');
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);
})();
