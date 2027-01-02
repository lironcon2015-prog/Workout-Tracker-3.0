/* ============================================================================
 * test/design-polish.test.js — ליטוש העיצוב החדש (v19.25.1): שתי תקלות שלא זורקות שגיאה
 * הרצה: node test/design-polish.test.js   (ללא תלויות, ללא build)
 *
 * 1. ל-.screen יש overflow-x:hidden, והדפדפן הופך אותו בגלל זה למיכל גלילה. כפתור
 *    sticky בתוכו נצמד אליו ולא לגלילה האמיתית, ומכסה שורות שאי אפשר להגיע אליהן.
 * 2. בשורה עברית "3×8–12" נקרא "12–8×3", ו-"52.5ms" שפוצל לא נכון נקרא "5 ms.52".
 * ==========================================================================*/
const { read, block } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

// ── 1. מסך שיש בו sticky חייב overflow:visible ──
const css = read('design-apple.css').replace(/\/\*[\s\S]*?\*\//g, ''), html = read('index.html');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
const open = new Set();
rules.filter(r => /overflow:visible/.test(r[1])).forEach(r => r[0].split(',').forEach(x => { const m = x.trim().match(/\] #(ui-[\w-]+)$/); if (m) open.add(m[1]); }));
ok(/\.screen \{[^}]*overflow-x: hidden/.test(read('style.css')), 'הבסיס: .screen חוסם גלישה לרוחב');
const need = new Set();
rules.filter(r => /position:sticky/.test(r[1])).forEach(r => [...r[0].matchAll(/#(ui-[\w-]+)/g)].forEach(m => need.add(m[1])));
// מחלקות sticky שאין שם מסך בסלקטור שלהן: המסך נמצא לפי ה-HTML
const screens = html.split(/(?=<div id="ui-)/).slice(1).map(x => [x.match(/id="(ui-[\w-]+)"/)[1], x]);
['sticky-header', 'ed-bar'].forEach(c => screens.forEach(([id, x]) => { if (new RegExp(`class="[^"]*\\b${c}\\b`).test(x)) need.add(id); }));
if (/\.cs-actions \{ position:sticky/.test(css)) need.add('ui-cardio-setup');
ok(need.size >= 4, 'נמצאו מסכים עם כפתור או חיפוש צף', [...need]);
// ed2-screen מסומן overflow-x:clip בבסיס, וזה לא יוצר מיכל גלילה
const clip = id => { const s = screens.find(x => x[0] === id); return s && /class="[^"]*\bed2-screen\b/.test(s[1].slice(0, 160)); };
[...need].forEach(id => ok(open.has(id) || clip(id), `#${id}: מה שצף בו נצמד למסך ולא מסתיר שורות`));

ok(/\] \.screen \{[^}]*box-sizing:border-box/.test(css), 'מסך קצר לא נגלל: הריפוד התחתון נכלל בגובה המסך');

// ── 2. הטקסט ──
const src = block(read('design-apple.js'), 'APTEXT');
ok(!!src, 'בלוק הטקסט מסומן בקוד');
if (src) {
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const ltr = s => `<bdi dir="ltr">${s}</bdi>`;
    let nodes = [];
    const document = { createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] || null }; } };
    const api = new Function('esc', 'ltr', 'document', 'NodeFilter', src + '; return { tidy, bidi, msVal };')(esc, ltr, document, { SHOW_TEXT: 4 });
    const run = list => {
        nodes = list.map(data => ({ data, parentElement: { closest: () => null } }));
        nodes.forEach((n, i) => { n.previousSibling = nodes[i - 1] || null; n.nextSibling = nodes[i + 1] || null; });
        api.tidy({}); return nodes.map(n => n.data);
    };
    for (const [inp, want] of [
        ['6 תרגילים · 19 סטים', '6 תרגילים, 19 סטים'], ['מאזן — מדידה', 'מאזן, מדידה'], ['—', '—'],
        ['81.6 ק"ג', '81.6 ק״ג'], ['כ-60 דק\' בסך הכול', 'כ-60 דק׳ בסך הכול'], ['לחץ על "משוך עכשיו"', 'לחץ על "משוך עכשיו"'],
        ['ז\'קט', 'ז\'קט'], ['2100 kcal', '2100 קק״ל'], ['80kg', '80 ק״ג'], ['Weighted Pull-Ups', 'Weighted Pull-Ups']]) {
        const got = run([inp])[0];
        ok(got === want, `"${inp}" ← "${want}"`, got);
        ok(run([got])[0] === got, `   וריצה שנייה לא משנה כלום`);
    }
    ok(run(['נפח', ' · ', 'זמן']).join('') === 'נפח, זמן', 'נקודה בין שני חלקים הופכת לפסיק');
    ok(run(['· 5 ימים'])[0] === '5 ימים', 'נקודה בתחילת שורה נעלמת');
    for (const [inp, want] of [
        ['3×8–12', ltr('3×8–12')], ['טווח 2,516–2,894', 'טווח ' + ltr('2,516–2,894')], ['ירד -2.5 ק״ג', 'ירד ' + ltr('−2.5') + ' ק״ג'],
        ['עלה +0.08', 'עלה ' + ltr('+0.08')], ['החל מ-06.12.2026', 'החל מ-06.12.2026'], ['כ-60 דק׳', 'כ-60 דק׳'], ['<img src=x>', '&lt;img src=x&gt;']]) {
        ok(api.bidi(inp) === want, `סדר קריאה: ${inp}`, api.bidi(inp));
    }
    ok(api.msVal('בסיס 52.5ms') === 'בסיס ' + ltr('52.5 ms'), 'ms מופרד מכל המספר, כולל הנקודה העשרונית', api.msVal('בסיס 52.5ms'));
}

console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
process.exit(failed ? 1 : 0);
