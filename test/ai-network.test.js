/* ============================================================================
 * test/ai-network.test.js — ניתוק רשת בקריאת AI (v19.23.3)
 * הרצה: node test/ai-network.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: כשבקשה נקטעת עוברים למודל הבא. הזיהוי התבסס על הנוסח של כרום ("Failed to fetch"),
 * ובאייפון הנוסח הוא "Load failed" — הקריאה נפלה אחרי המודל הראשון.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

const MODELS = ['a', 'b', 'c'];
async function call(fnName, args, reply) {
    const G = { tried: [], reply };
    const M = new Function('G', `const StorageManager = { getAIConfig: () => ({ apiKey: 'k' }) };
        const _geminiOrderedModels = () => ${JSON.stringify(MODELS)}, _geminiGenConfig = () => ({}), _geminiSetRest = () => {};
        const _aiDiagTry = () => 0, _aiDiagAttempt = () => {};
        const setTimeout = () => 0, clearTimeout = () => {};
        const fetch = async url => { const m = /models\\/(\\w+):/.exec(url)[1]; G.tried.push(m); return G.reply(m); };
        ${fns(read('workout-core.js'), ['_aiNetFail', '_geminiPost', '_geminiRequestCore', '_callGeminiOneShotCore'])}
        return { _geminiRequestCore, _callGeminiOneShotCore };`)(G);
    try { return { tried: G.tried, value: await M[fnName](...args) }; }
    catch (e) { return { tried: G.tried, error: e.message, details: e._details || '' }; }
}
const good = { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'שלום' }] } }] }) };
const LOOPS = [['_geminiRequestCore', [{ contents: [] }, {}, null], v => v && v.text], ['_callGeminiOneShotCore', ['?', { freeText: true }, null], v => v]];

(async () => {
    for (const [name, args, text] of LOOPS) {
        for (const msg of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'The network connection was lost.', 'The Internet connection appears to be offline.']) {
            const r = await call(name, args, m => { if (m === 'a') throw new TypeError(msg); return good; });
            ok(text(r.value) === 'שלום' && r.tried.join('') === 'ab', `${name}: "${msg}" במודל הראשון — השני עונה`, r);
        }
        const cut = await call(name, args, m => (m === 'a' ? { ok: true, json: async () => { throw new TypeError('Load failed'); } } : good));
        ok(text(cut.value) === 'שלום', `${name}: התשובה נקטעה באמצע — המודל הבא עונה`, cut);
        const off = await call(name, args, () => { throw new TypeError('Load failed'); });
        ok(off.error === 'ALL_MODELS_FAILED' && off.tried.length === 3 && /רשת/.test(off.details), `${name}: אין רשת בכלל — נוסו כולם, והסיבה בהודעה`, off);
        const bug = await call(name, args, () => { throw new TypeError("Cannot read properties of undefined (reading 'x')"); });
        ok(/Cannot read/.test(bug.error) && bug.tried.length === 1, `${name}: תקלה שאינה רשת לא מוסווית כתקלת רשת`, bug);
    }
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);
})();
