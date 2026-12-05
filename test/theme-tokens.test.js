/* ============================================================================
 * test/theme-tokens.test.js — ערכות צבעים: אין כחול קשיח מחוץ לטוקנים, וברירת המחדל לבנה
 * הרצה: node test/theme-tokens.test.js   (ללא תלויות, ללא build)
 *
 * הבאג (עד v19.19): כ-55 גוונים כחולים נכתבו ישירות ב-style.css במקום טוקנים. ערכה
 * אחרת החליפה את ה-accent, אבל "ELITE" בלוגו, הילת הכפתור הראשי וכרטיס שבוע 1 נשארו
 * כחולים — בלי שום שגיאה. כאן: גוון מותג כחול מותר רק כהגדרת טוקן (--x: ...) או בתוך
 * כלל של ערכה (:root / html[data-theme...]). צבעי מידע מסומנים ברשימת היתר.
 *
 * ובנוסף (v19.20): הלבן (chrome) הוא ברירת המחדל, ומי שאובסידיאן אצלו הוא רק ברירת
 * המחדל הישנה עובר אליו — אבל מי שבחר אובסידיאן אחרי השינוי נשאר. בלוק THEMEDEFAULT
 * ב-workout-core.js והסקריפט המוקדם ב-index.html חייבים להסכים.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

// ── 1. style.css: גווני מותג כחולים רק בטוקנים ──
const BRAND_BLUES = [
    /#0A84FF\b/i, /#aac7ff\b/i, /#8fb8ee\b/i, /#c5dcff\b/i, /#cfe3ff\b/i, /#79bbff\b/i,
    /#5DBAFF\b/i, /#5a91c9\b/i, /#3e90ff\b/i, /#4da3ff\b/i,
    /rgba\(\s*(62,\s*144,\s*255|170,\s*199,\s*255|127,\s*175,\s*255|93,\s*186,\s*255|10,\s*132,\s*255)\s*,/,
];
// צבעי מידע — נשארים כחולים בכל ערכה בכוונה
const DATA_COLOR_SELECTORS = [/\.nutri-log-dot--cut\b/, /\.bl-state-chip--cut\b/];

const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const offenders = [];
const stack = [];
let buf = '';
for (const ch of css) {
    if (ch === '{') { stack.push(buf.trim()); buf = ''; continue; }
    if (ch === '}') { checkDecls(buf); stack.pop(); buf = ''; continue; }
    if (ch === ';') { checkDecls(buf); buf = ''; continue; }
    buf += ch;
}
function checkDecls(text) {
    const decl = text.trim();
    if (!decl || !stack.length) return;
    if (decl.startsWith('--')) return;                                  // הגדרת טוקן
    const scoped = stack.some(sel => /^:root\b/.test(sel) || /(^|,)\s*html\[data-theme/.test(sel));
    if (scoped) return;
    const sel = stack[stack.length - 1];
    if (DATA_COLOR_SELECTORS.some(re => re.test(sel))) return;
    if (BRAND_BLUES.some(re => re.test(decl))) offenders.push(`${sel} { ${decl} }`);
}
ok(offenders.length === 0, 'style.css: אין גוון כחול של המותג מחוץ לטוקנים/ערכות',
   offenders.slice(0, 12).join('\n    ') + (offenders.length > 12 ? `\n    …ועוד ${offenders.length - 12}` : ''));

// כל טוקן שהוגדר ב-:root לגוונים שהיו קשיחים — מוגדר גם בבלוק הכללי וגם בכרום
const NEW_TOKENS = ['--primary-rgb', '--glow-rgb', '--accent-tint-rgb', '--accent-ink', '--accent-ink-hi',
    '--accent-ink-pale', '--accent-ink-2', '--secondary-action', '--secondary-action-rgb', '--brand-elite'];
const rawCss = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const blockOf = (selRe) => { const m = rawCss.match(selRe); return m ? m[1] : ''; };
const generic = blockOf(/\nhtml\[data-theme\]\s*\{([^}]*)\}/);
const chrome = blockOf(/\nhtml\[data-theme="chrome"\]\s*\{([^}]*)\}/);
const missingGeneric = NEW_TOKENS.filter(t => !new RegExp(`${t}\\s*:`).test(generic));
const missingChrome = NEW_TOKENS.filter(t => !new RegExp(`${t}\\s*:`).test(chrome));
ok(!missingGeneric.length, 'כל ערכה גוזרת את הטוקנים החדשים מה-accent (בלוק html[data-theme])', missingGeneric.join(', '));
ok(!missingChrome.length, 'ערכת chrome מגדירה את כל הטוקנים החדשים', missingChrome.join(', '));
ok(/--accent-text:\s*#0A0A0A/i.test(chrome), 'chrome: טקסט על accent כהה (לא לבן על לבן)');

// ── 2. JS: אין הילות כחולות קשיחות שעוקפות את הערכה ──
const core = fs.readFileSync(path.join(root, 'workout-core.js'), 'utf8');
ok(!/rgba\(\s*(62,\s*144,\s*255|10,\s*132,\s*255)\s*,/.test(core), 'workout-core.js: אין rgba כחול קשיח');

// ── 3. ברירת מחדל + מעבר חד-פעמי ──
const block = core.split('THEMEDEFAULT-START')[1]?.split('THEMEDEFAULT-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק THEMEDEFAULT לא נמצא ב-workout-core.js'); process.exit(1); }
const resolve = (prefs) => new Function('getAnalyticsPrefs', block + '\nreturn getStoredColorTheme();')(() => prefs);

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const early = (html.match(/<script>(\(function\(\)\{try\{var p=JSON\.parse\(localStorage\.getItem\('gympro_analytics_prefs'\)\)[\s\S]*?)<\/script>/) || [])[1];
ok(!!early, 'נמצא סקריפט ההחלה המוקדם ב-index.html');
const earlyResolve = (prefs) => {
    let attr = null;
    const document = { documentElement: { setAttribute: (k, v) => { if (k === 'data-theme') attr = v; } } };
    const localStorage = { getItem: () => (prefs == null ? null : JSON.stringify(prefs)) };
    new Function('document', 'localStorage', early)(document, localStorage);
    return attr || 'obsidian';   // בלי attribute = אובסידיאן
};

const cases = [
    [null, 'chrome', 'משתמש חדש (אין prefs)'],
    [{ colorTheme: 'obsidian' }, 'chrome', 'אובסידיאן ישן (בלי themeV) עובר ללבן'],
    [{}, 'chrome', 'prefs בלי ערכה'],
    [{ colorTheme: 'bronze' }, 'bronze', 'ערכה אחרת שנבחרה נשמרת'],
    [{ colorTheme: 'obsidian', themeV: 2 }, 'obsidian', 'אובסידיאן שנבחר אחרי השינוי נשאר'],
    [{ colorTheme: 'chrome', themeV: 2 }, 'chrome', 'כרום נשאר כרום'],
    [{ colorTheme: 'nonsense', themeV: 2 }, 'chrome', 'ערך לא מוכר → ברירת המחדל'],
];
for (const [prefs, want, name] of cases) {
    const got = resolve(prefs);
    ok(got === want, `ליבה: ${name}`, `קיבלתי ${got}, ציפיתי ${want}`);
    // הסקריפט המוקדם לא מסנן ערכים לא מוכרים (אין להם CSS — נראים כאובסידיאן עד שהליבה מתקנת)
    if (early && prefs?.colorTheme !== 'nonsense') {
        const g2 = earlyResolve(prefs);
        ok(g2 === want, `סקריפט מוקדם: ${name}`, `קיבלתי ${g2}, ציפיתי ${want}`);
    }
}

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
