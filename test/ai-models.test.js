/* ============================================================================
 * test/ai-models.test.js — רשימת מודלי ה-AI והתאמת הבקשה לדור המודל (v19.23.3)
 * הרצה: node test/ai-models.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: שמות מודלים נסגרים. הרשימה שבקוד התיישנה, וגם רשימה חדשה לא הייתה מגיעה למכשיר: "שמור הגדרות"
 * שמר את ברירת המחדל שהוצגה בשדה, והיא גברה על כל ברירת מחדל שבאה אחריה.
 * ==========================================================================*/
const { read, fn, block } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

const storageSrc = read('storage.js'), core = read('workout-core.js');

// ── הרשימה ──────────────────────────────────────────────────────────────────
// בקוד ישן אין סמנים: אותן שתי פונקציות נלקחות משם לפי שמן
const src = block(storageSrc, 'AIMODELS') || storageSrc.slice(storageSrc.indexOf('    getAIConfig() {'), storageSrc.indexOf('// ── MyFitnessPal Nutrition'));
function device(stored) {
    const mem = { k: 'key' };
    if (stored !== undefined) mem.m = stored;
    const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
    const S = new Function('localStorage', `return { KEY_GEMINI_KEY: 'k', KEY_AI_MODELS: 'm', ${src} };`)(localStorage);
    return { S, mem, models: () => S.getAIConfig().models };
}
const DEFAULT = device().models();

// נסגרו, מנותבים לדגם אחר, או בעלי מועד סגירה — לפי aistudio.google.com/docs/deprecations
const RETIRING = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.1-flash', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.7-flash'];
ok(DEFAULT.length >= 3 && new Set(DEFAULT).size === DEFAULT.length, 'יש לפחות שלושה מודלים, בלי כפילויות', DEFAULT);
ok(!DEFAULT.some(m => RETIRING.includes(m)), 'אין ברשימה מודל שנסגר, מנותב או מוחלף', DEFAULT.filter(m => RETIRING.includes(m)));
ok(DEFAULT[DEFAULT.length - 1] === 'gemini-flash-latest', 'האחרון הוא הכינוי שאינו מתיישן', DEFAULT);

const PAST = {
    'אפריל 2026': 'gemini-2.5-flash,gemini-2.5-flash-lite',
    'מאי 2026': 'gemini-3.1-flash,gemini-3.1-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite',
    'v19.23.2': 'gemini-3-flash-preview,gemini-3.1-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite',
    'v19.23.3': 'gemini-helium,gemini-3.8-flash,gemini-3.5-flash-lite,gemini-flash-latest'
};
for (const [when, list] of Object.entries(PAST)) {
    ok(device(list).models().join() === DEFAULT.join(), `ברירת המחדל של ${when} ששמורה במכשיר — מתחלפת בנוכחית`, device(list).models());
}
ok(device('').models().join() === DEFAULT.join(), 'שדה ריק — ברירת המחדל');
ok(device('my-model, gemini-2.5-flash').models().join() === 'my-model,gemini-2.5-flash', 'רשימה שהמשתמש הקליד — נשארת כמו שהיא', device('my-model, gemini-2.5-flash').models());

// בדיוק מה שמסך ההגדרות עושה: ממלא את השדה ב-join(', ') ושומר אותו
const d = device();
d.S.saveAIConfig(' key2 ', d.models().join(', '));
ok(d.mem.k === 'key2' && !d.mem.m, 'שמירת המפתח לא מקבעת את ברירת המחדל במכשיר', d.mem);
d.S.saveAIConfig('key2', ' x-1 ,, y-2 ');
ok(d.mem.m === 'x-1,y-2' && d.models().join() === 'x-1,y-2', 'רשימה שהוקלדה נשמרת נקייה', d.mem);
d.S.saveAIConfig('key2', '');
ok(d.models().join() === DEFAULT.join(), 'ריקון השדה מחזיר לברירת המחדל', d.models());
const before = d.models(); before.push('z');
ok(!d.models().includes('z'), 'מי שמשנה את הרשימה שקיבל לא משנה את ברירת המחדל');

const hint = /id="ai-models-input"[^>]*placeholder="([^"]*)"/.exec(read('index.html'));
ok(hint && hint[1] === DEFAULT.join(', '), 'הטקסט המנחה בשדה זהה לברירת המחדל', hint && hint[1]);

// ── הבקשה ───────────────────────────────────────────────────────────────────
// הבקשה האמיתית כפי שיצאה ל-fetch, משתי הלולאות
async function sent(model, which, arg) {
    let body;
    const room = (/const GEMINI_THINK_ROOM = \d+;/.exec(core) || [''])[0];
    const M = new Function('capture', `const StorageManager = { getAIConfig: () => ({ apiKey: 'k' }) };
        const _geminiOrderedModels = () => [${JSON.stringify(model)}], _geminiSetRest = () => {}, _aiDiagTry = () => 0, _aiDiagAttempt = () => {};
        const setTimeout = () => 0, clearTimeout = () => {};
        const fetch = async (u, o) => { capture(JSON.parse(o.body)); return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{}' }] } }] }) }; };
        ${room}
        ${['_aiNetFail', '_geminiThinkingConfig', '_geminiGenConfig', '_geminiPost', '_geminiRequestCore', '_callGeminiOneShotCore'].map(n => fn(core, n)).join('\n')}
        return { _geminiRequestCore, _callGeminiOneShotCore };`)(b => { body = b; });
    await (which === 'request' ? M._geminiRequestCore({ contents: [], generationConfig: arg }, {}, null) : M._callGeminiOneShotCore('?', arg, null));
    return body.generationConfig;
}
(async () => {
    const scan = { temperature: 0.1, maxOutputTokens: 120, responseMimeType: 'application/json' };
    for (const m of DEFAULT) {
        for (const [which, arg, cap] of [['request', scan, 120], ['oneShot', {}, 512], ['oneShot', { freeText: true, maxTokens: 700 }, 700]]) {
            const c = await sent(m, which, arg);
            ok(c.thinkingConfig.thinkingLevel === 'low' && !('thinkingBudget' in c.thinkingConfig), `${m}, תקרה ${cap}: חשיבה בפרמטר הנכון`, c);
            ok(c.maxOutputTokens >= cap + 1024, `${m}, תקרה ${cap}: יש מקום לחשיבה מעבר לתשובה`, c);
            ok(!('temperature' in c), `${m}, תקרה ${cap}: בלי הטמפרטורה שהוצאה משימוש`, c);
        }
    }
    const json = await sent(DEFAULT[0], 'request', scan);
    ok(json.responseMimeType === 'application/json' && scan.maxOutputTokens === 120 && scan.temperature === 0.1, 'שאר ההגדרות עוברות, והאובייקט של הקריאה לא משתנה', { json, scan });
    // רשימה ידנית עם מודלים ישנים ממשיכה לעבוד כמו קודם
    for (const m of ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemma-3-27b-it']) {
        const c = await sent(m, 'request', scan);
        ok(c.thinkingConfig.thinkingBudget === 0 && c.maxOutputTokens === 120 && c.temperature === 0.1, `${m} (רשימה ידנית): ללא שינוי`, c);
    }
    for (const m of ['gemini-3-flash-preview', 'gemini-3.1-flash-lite']) {
        const c = await sent(m, 'request', scan);
        ok(c.thinkingConfig.thinkingLevel === 'low' && c.temperature === 0.1, `${m} (רשימה ידנית): הטמפרטורה עדיין נתמכת ונשלחת`, c);
    }
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);
})();
